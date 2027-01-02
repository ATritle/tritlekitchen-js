'use strict';
const { all,sets,byID,bySet,search,quote,preferred,conditions,keyOf,upsert,totals,sorted }=Stack;
const bridge=window.webkit?.messageHandlers?.stack;
const $=s=>document.querySelector(s);
const icon=(name,size=22,fill='none')=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="${fill}" aria-hidden="true">${icons[name]}</svg>`;
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const currency=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const money=n=>n==null?'—':currency.format(n/100);
const count=(n,singular,plural=singular+'s')=>n.toLocaleString('en-US')+' '+(n===1?singular:plural);
const copyCount=n=>count(n,'copy','copies');
const round=(action,title,symbol,extra='')=>`<button class="round ${extra}" data-do="${action}" aria-label="${title}">${icon(symbol)}</button>`;
const section=(title,action,label='View all')=>`<div class="section"><h2>${title}</h2>${action?`<button class="link" data-do="${action}">${label}${icon('ChevronRight',16)}</button>`:''}</div>`;
const primary=(action,title,symbol)=>`<button class="primary" data-do="${action}">${symbol?icon(symbol,21):''}${title}</button>`;
const badge=(title,kind='')=>`<span class="badge ${kind}">${esc(title)}</span>`;
const check=(on)=>on?icon('Check',19):'';
const spotlight=Object.keys(catalog.spotlight);
const featuredSets=['sv03.5','swsh7','sv08.5','sv08','me01','sv10'];
const sortOptions={recent:'Recently added',price:'Highest price',value:'Highest total value',name:'Name A–Z',number:'Card number',quantity:'Most copies'};
const searchOrders={match:'Best match',newest:'Newest to oldest',oldest:'Oldest to newest',set:'Set A–Z',language:'Language',rarity:'Rarity · High to low'};
function searchSortInfo(c,order){
  const info=order==='rarity'?c.rarity||'Rarity unavailable':
    order==='newest'||order==='oldest'?setDate(c.set):'';
  return info?'<small class="sort-info">'+esc(info)+'</small>':'';
}
function searchOrderControl(order='match',id='search-order'){
  return `<label class="chip search-order">${icon('ArrowUpDown',16)}<span>${searchOrders[order]}</span>${icon('ChevronDown',14)}
    <select id="${id}" aria-label="Sort card results">${Object.entries(searchOrders).map(([key,name])=>
      `<option value="${key}" ${order===key?'selected':''}>${name}</option>`).join('')}</select></label>`;
}
// The legacy key is read only during a user-approved import.
let storeKey;
const seedPrices=Object.fromEntries(spotlight.map(id=>[id,quote(catalog.spotlight[id])]));
let state={entries:[],wishlist:[],prices:{},hidden:false};
let route={page:'home',tab:'home'}, historyStack=[], overlay=null, toastTimer;
let sort='recent', grouped=true, rows=false, updating=false, filter='all', readOnly=false;
const sheet=$('#sheet');
let writes=Promise.resolve();
function writeState(value) {
  const data=JSON.stringify(value);
  if(bridge)return bridge.postMessage({action:'save',owner:Account.owner,data});
  try{localStorage.setItem(storeKey,data);}
  catch(error){
    if(error.name!=='QuotaExceededError')throw error;
    // Quotes can be fetched again. Keep the holdings and the original import.
    localStorage.setItem(storeKey,JSON.stringify({...value,prices:{}}));
  }
}
function save() {
  if (readOnly || !Account.active) return;
  writes=writes.then(()=>writeState(state)).then(()=>Account.changed())
    .catch(()=>notify('Storage unavailable. Your latest changes may be lost.',true));
}
// Queue a single atomic write behind any in-flight preferences or prices.
// Never mutate live holdings if the device cannot store the entire batch.
function persistBatch(values,batchID) {
  const task=writes.then(async()=>{
    if(readOnly||!Account.active)throw Error('Storage unavailable');
    let entries=state.entries;
    for(const value of values) {
      entries=upsert(entries,value);
      if(!byID.get(value.id)?.language&&!state.prices[value.id]&&priceFor(value.id))state.prices[value.id]=priceFor(value.id);
    }
    await writeState({...state,entries,lastBatch:batchID});
    state.lastBatch=batchID;
    state.entries=entries;
    Account.changed();
    // A quote may have arrived while native storage was writing.
    for(const id of new Set(values.filter(v=>v.variant==='auto').map(v=>v.id)))resolvePrinting(id);
  });
  writes=task.catch(()=>{});
  return task;
}
async function start() {
  if(!bridge)Visual.warm();
  try {await Batch.restore();}
  catch {notify('Could not open the draft on this device. Check available storage.',true);}
  render();
  if(location.hash==='#import'&&!bridge){
    history.replaceState(history.state,'',location.pathname+location.search);
    ImportSheet.start();
  }
  refresh([...new Set([...state.entries.map(e=>e.id),...state.wishlist,...spotlight.slice(0,6)])],false);
}
function notify(text,warning=false) {
  const msg=$('#message');
  clearTimeout(toastTimer);
  msg.innerHTML=icon(warning?'CircleAlert':'CircleCheck',19)+esc(text);
  msg.className='visible'+(warning?' warning':'');
  toastTimer=setTimeout(()=>msg.className='',warning?6000:2500);
}
function navigate(next,tab=false) {
  closeSheet();
  if (tab) historyStack=[];
  else historyStack.push({...route,y:scrollY});
  route={tab:route.tab,...next};
  render();
  window.scrollTo(0,next.y||0);
}
function back() {
  const prev=historyStack.pop()||{page:route.tab,tab:route.tab};
  closeSheet();
  route=prev;
  render();
  window.scrollTo(0,prev.y||0);
}
function tabTo(tab){ navigate({page:tab,tab},true); }
function openSheet(html,options={}) {
  sheet.className=options.kind||'';
  sheet.innerHTML=html;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop=0;
  document.body.classList.add('modal');
}
function closeSheet() {
  Market.stop();
  Scanner.stop();
  if (sheet.open) sheet.close();
  document.body.classList.remove('modal');
  overlay=null;
  sheet.innerHTML='';
}
const titlebar=(title)=>`<div class="bar"><h2>${title}</h2>${round('close','Close','X')}</div>`;
function empty(title,subtitle,symbol,action,label) {
  return `<div class="empty"><span>${icon(symbol,34)}</span><h2>${title}</h2><p>${subtitle}</p>${action?primary(action,label):''}</div>`;
}
function heart(id,extra='') {
  const liked=state.wishlist.includes(id);
  return `<button data-do="heart" data-id="${esc(id)}" class="round heart ${extra} ${liked?'liked':''}" aria-pressed="${liked}" aria-label="${liked?'Remove from':'Add to'} wishlist">${icon('Heart',20,liked?'currentColor':'none')}</button>`;
}
function cardImage(c,large=false) {
  const [src,...rest]=Stack.displayImages(c,large);
  const backup=rest.length?`data-backup="${esc(rest.join(' '))}"`:'';
  return `<span class="art"><span>${icon('Layers3',25)}${esc(c.name)}</span>${src?`<img alt="${esc(c.name)}" ${large?'':'loading="lazy"'} ${backup} src="${esc(src)}">`:''}</span>`;
}
// Keep catalog abbreviations searchable even when the physical card uses a symbol.
function displayCode(s){if(s.language)return Regional.labels[s.language]+' '+s.code;return globalThis.SetSymbols?.[s.id]?'':s.code||'';}
function setLabel(s){return displayCode(s)||s.name;}
function setLogo(s){
  const logoID=({sme19:'sm9',sshe20:'swsh1'})[s.id]||s.id;
  const src=globalThis.SetLogos?.[logoID]||(s.logo.startsWith('art/')?s.logo:'');
  const fallback=s.series==='seasonal'?'’'+esc(s.releaseDate.slice(2,4)):icon('Layers3',22);
  return `<span class="logo logo-${s.series}"><b>${fallback}</b>${src?`<img loading="lazy" alt="" src="${esc(src)}">`:''}</span>`;
}
const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
function setDate(s){return s.releaseDate?dateFormat.format(new Date(s.releaseDate+'T00:00:00Z')):'';}
function setTitle(s){
  return `<span class="set-title"><strong>${esc(s.name)}</strong></span>`;
}
function setMark(s){
  const symbol=globalThis.SetSymbols?.[s.id];
  if(symbol)return `<img class="set-symbol${['bw1','2012bw','2021swsh'].includes(s.id)?' invert-mark':''}" src="${symbol}" alt="${esc(s.name)} set symbol" width="28" height="28">`;
  return s.code?'<b class="setcode">'+esc(s.code)+'</b>':'';
}
function setDateLabel(s){
  return s.releaseDate?'<time datetime="'+esc(s.releaseDate)+'">'+esc(setDate(s))+'</time>':'';
}
function setMeta(s) {
  return '<span class="set-meta">'+setMark(s)+setDateLabel(s)+'</span>';
}
function number(c) {
  if(c.language)return '#'+c.num+'/'+String(c.den).padStart(c.num.includes(' ')?2:3,'0');
  if(c.unnumbered)return 'Unnumbered';
  const digits=['me','sv','swsh'].includes(c.set.series)&&/^\d{3}$/.test(c.num)?3:1;
  const total=String(c.set.official).padStart(digits,'0');
  return '#' + decodeURIComponent(c.num)+(c.set.official && !['sve','mee'].includes(c.set.id) && !c.set.name.includes('Promo')?'/'+total:'');
}
const priceFor=id=>byID.get(id)?.language?byID.get(id).snapshot:state.prices[id]||seedPrices[id]||byID.get(id)?.snapshot||Prints.join(id);
const quoteFor=(id,key)=>priceFor(id)?.variants[key||preferred(priceFor(id))];
const owned=id=>state.entries.reduce((n,e)=>n+(e.id===id?e.qty:0),0);
function tile(c,e,showHeart=false,missing,results=false) {
  const held=state.entries.filter(entry=>entry.id===c.id);
  const selected=e?.variant||(held.length===1?held[0].variant:'');
  const p=quoteFor(c.id,selected);
  const qty=held.reduce((sum,t)=>sum+t.qty,0);
  const quick=e&&held.length===1;
  const control=quick?`<div class="tile-qty"><button data-do="copy-less" data-id="${esc(c.id)}" aria-label="Decrease ${esc(c.name)} quantity">${icon('Minus',16)}</button><output>${qty}</output><button data-do="copy-more" data-id="${esc(c.id)}" aria-label="Increase ${esc(c.name)} quantity">${icon('Plus',16)}</button></div>`:e?`<button class="edit-copies" data-do="card" data-id="${esc(c.id)}">${icon('Pencil',13)} Edit copies</button>`:'';
  const front=held.length>1;
  const variant=e?(p?.title||e.title||Stack.label(e.variant)):'';
  return `<article class="tile ${!qty&&route.page==='set'?'missing-card':''}">
    <button class="card" data-do="card" data-id="${esc(c.id)}" ${e?`data-edit="${esc(keyOf(e))}"`:''}>
      <span class="cover">${cardImage(c)}${qty?badge(String(qty),'owned')+'<span class="finishes">'+Binder.badges(held)+'</span>':''}</span>
      <span class="cardinfo"><strong>${esc(c.name)}</strong>
      ${!e&&route.page!=='set'?'<small>'+esc(c.set.name)+'</small>':''}
      <small class="print-ref">${displayCode(c.set)?esc(displayCode(c.set))+' ':''}${esc(number(c))}</small>
      ${results?searchSortInfo(c,route.order):''}
      ${missing?missing.map(([,v])=>'<small class="missing-print">'+esc(v.title)+'</small>').join(''):''}
      ${route.q&&c.illustrator?'<small class="artist-credit">'+esc(c.illustrator)+'</small>':''}
      ${e?front?`<small>${count(held.length,'entry','entries')} · ${copyCount(qty)}</small>`:`<small>${esc(variant)}</small><small>${esc(e.condition)}</small>`:''}
      ${front?`<b class="unit">${held.every(v=>quoteFor(v.id,v.variant)?.market!=null)?money(totals(held,state.prices).value)+' total':'—'}</b>`:p?.ask!=null?'<b class="unit">Ask '+money(p.ask)+'</b>':p?.market!=null||e||showHeart?`<b class="unit" data-price="${esc(c.id)}" data-key="${esc(selected)}">${money(p?.market)}</b>`:''}</span>
      ${e&&!front&&e.qty>1?`<span class="subtotal">${money(p?.market==null?null:p.market*e.qty)}<small>${copyCount(e.qty)}</small></span>`:''}
    </button>${control}${showHeart?heart(c.id,'tileheart'):''}${results?MyBinders.addButton(c):''}
    </article>`;
}
function grid(cards,kind='',hearts=false,missing,results=false) {
  return `<div class="grid ${kind}${results?' search-grid':''}">${cards.map(c=>tile(c,null,hearts,missing?.get(c.id),results)).join('')}</div>`;
}
function setRow(s,unique) {
  const n=s.cards.filter(c=>unique.has(c.id)).length;
  return `<button class="set" data-do="set" data-id="${s.id}">
    ${setLogo(s)}<span class="set-info">${setTitle(s)}
    <small>${esc(Binder.era(s))}</small><span class="set-meta">${setDateLabel(s)}</span>
    <span class="progress"><i style="width:${100*n/s.cards.length}%"></i></span></span>
    <span class="set-count">${setMark(s)}<span class="progress-count">${n} / ${s.cards.length}</span></span>${icon('ChevronRight',17)}</button>`;
}
function setList(groups) {
  const unique=new Set(state.entries.map(e=>e.id));
  return `<div class="setlist">${groups.map(s=>setRow(s,unique)).join('')}</div>`;
}
function summary() {
  const t=totals(state.entries,state.prices);
  const amount=state.hidden?'••••••':t.qty>0&&t.missing===t.qty?'—':money(t.value);
  const cards=['sv03.5-199','sv03.5-200','sv08-238'];
  const sparkles=[[52,19,16],[88,9,10],[46,72,9],[97,63,14],[64,88,13],[38,12,6],[93,79,6],[57,7,5]];
  return `<section class="hero">
    <div class="sparkles" aria-hidden="true">${sparkles.map(([x,y,r])=>`<i style="left:${x}%;top:${y}%;width:${r}px"></i>`).join('')}</div>
    <div class="fan" aria-hidden="true">${cards.map(id=>cardImage(byID.get(id),true)).join('')}</div>
    <button class="value-label" data-do="hide" aria-label="${state.hidden?'Show':'Hide'} collection value">Collection value ${icon(state.hidden?'EyeOff':'Eye',17)}</button>
    <div class="amount ${amount.length>7?'long':''}">${amount}</div>
    <div class="stats">${count(t.qty,'card')}<i></i>${count(t.sets,'set')}</div>
    <button class="hero-cta" data-do="scan">${icon('ScanLine',21)} Scan card</button>
  </section>${t.missing?`<p class="note">${copyCount(t.missing)} without a market price excluded from value.</p>`:''}`;
}
function home() {
  const recent=[...new Set(sorted(state.entries,state.prices,'recent').map(e=>e.id))].slice(0,9);
  return Batch.resumeButton()+summary()+(recent.length?section('Recently added','owned-cards')+grid(recent.map(id=>byID.get(id)),'strip'):'')+
    section('Card spotlight','spotlight')+grid(spotlight.slice(0,8).map(id=>byID.get(id)),'strip',true)+
    section('Popular sets','tab-sets')+setList(featuredSets.map(id=>bySet.get(id)))+
    '<p class="credits">Market value includes available USD quotes only. Retail asks are shown separately.</p>';
}
const navItems=[['home','House','Home'],['binders','Album','My Binders'],['scan','ScanLine','Scan'],['sets','LibraryBig','Sets'],['wishlist','Heart','Wishlist']];
function render() {
  $('#tabs').innerHTML=navItems.map(([key,symbol,name])=>`<button class="${key===route.tab?'selected ':''}${key}" data-do="${key==='scan'?'scan':'tab-'+key}" ${key===route.tab?'aria-current="page"':''}><span>${icon(symbol,key==='scan'?28:23)}</span>${name}</button>`).join('');
  const titles={binders:'My Binders',collection:'Owned cards',wishlist:'Wishlist',sets:'Browse sets',set:bySet.get(route.id)?.name,
    search:'Find a card',spotlight:'Card spotlight',results:'Scan results'};
  $('#header').innerHTML=`<div class="top">
    ${historyStack.length?round('back','Back','ChevronLeft'):''}
    ${route.page==='home'?'<h1 class="brand"><img src="icon.png?v=silver1" alt="">A&amp;A Card Vault</h1>':`<h1>${esc(titles[route.page])}</h1>`}
    ${route.page==='collection'||route.page==='wishlist'?round('refresh','Refresh prices','RefreshCw',updating?'rotating':''):''}
    ${route.page==='home'?round('find','Search cards','Search'):''}
    ${route.page==='binders'?MyBinders.header():''}
    ${route.page!=='search'?round('settings','Settings','Settings'):''}
    </div>`;
  const searchBox=(placeholder='Pokémon, number, set or illustrator')=>`<label class="search">${icon('Search',20)}<input id="query" type="search" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="off" placeholder="${placeholder}" aria-label="${placeholder}" value="${esc(route.q)}"></label>`;
  let prefix='';
  if (route.page==='home') { $('#page').innerHTML=home(); return; }
  if (route.page==='binders') { $('#page').innerHTML=MyBinders.view(); return; }
  if (route.page==='sets') prefix=`<button data-do="owned-cards" class="owned-link">${icon('Layers3',19)} Owned cards <small>${totals(state.entries,state.prices).qty.toLocaleString('en-US')}</small>${icon('ChevronRight',17)}</button>`;
  if (route.page==='set') {
    const s=bySet.get(route.id);
    prefix=`<div class="sethero">${setLogo(s)}<div>${setTitle(s)}<small>${esc(Binder.era(s))}</small><span class="set-meta">${setDateLabel(s)}</span>
      ${bridge||s.series==='seasonal'?'':'<button class="link scan-set" data-do="scan-set" data-id="'+esc(s.id)+'">'+icon('ScanLine',17)+' Scan this set</button>'}</div>${setMark(s)}${Binder.checklist(s,state.entries)}</div>`+
      `<div class="set-actions"><button data-do="binder-plan" class="link">${icon('Album',17)} Create binder</button></div>
       <div class="segmented set-subsets">${['All','Owned','Missing','Missing variants'].map(t=>`<button data-do="subset" data-id="${t}" class="${t===(route.subset||'All')?'on':''}">${t}</button>`).join('')}</div>`;
  }
  if (route.page==='collection') {
    const t=totals(state.entries,state.prices);
    prefix=`<div class="totals"><div><small>Market value</small><strong>${state.hidden?'••••':t.missing&&t.qty===t.missing?'—':money(t.value)}</strong></div><div><small>Cards</small><strong>${t.qty}</strong></div><div><small>Unique</small><strong>${t.unique}</strong></div><div><small>Sets</small><strong>${t.sets}</strong></div></div>`+
      (t.missing?`<p class="note">${copyCount(t.missing)} unpriced and excluded from value.</p>`:'');
  }
  if (route.page==='results') prefix=`<div class="hint">${icon('ScanSearch',24)}<p>${route.ids.length?'Check the artwork, number and set before adding.':'No clear match. Try a closer photo or search by name and number.'}</p><button class="link" data-do="scan">${route.ids.length?'Scan next':'Retry'}</button></div>`;
  if (route.page==='spotlight') prefix='<p class="note">Featured prints · TCGplayer market prices in USD</p>';
  if(route.page==='search'&&Stack.illustrators.length){
    prefix+='<div class="segmented search-modes" role="group" aria-label="Search by">'+
      ['Cards','Illustrator'].map((name,i)=>`<button data-do="search-mode" data-id="${i}" aria-pressed="${i===Number(!!route.artist)}" class="${i===Number(!!route.artist)?'on':''}">${name}</button>`).join('')+'</div>';
  }
  if(route.page==='search')prefix+=`<div class="row era-picker"><label class="chip">${esc(SetReader.languages[route.language]||'All languages')}${icon('ChevronDown',15)}
    <select id="card-language" aria-label="Card search language"><option value="">All languages</option>${languageOptions(route.language)}</select></label></div>`;
  if (route.page!=='spotlight') prefix+=searchBox(route.page==='sets'?'Search sets, codes, cards or numbers':route.page==='results'?'Search all cards instead':route.artist?'Search by illustrator name':route.page==='search'?undefined:'Card, number, set or illustrator');
  $('#page').innerHTML=prefix+'<div id="contents"></div>';
  renderContents();
}
function renderContents(){
  const p=route.page, q=(route.q||'').trim(), noResults=empty('No matches',route.artist?'Try part of the illustrator’s name.':'Try another name or card number.','Search');
  const searching=!!q||p==='search'&&route.language&&route.language!=='en';
  let body='';
  if(route.artist&&!q){
    const artists=route.language?Stack.illustrators.map(a=>({name:a.name,cards:a.cards.filter(c=>(c.language||'en')===route.language)})).filter(a=>a.cards.length):Stack.illustrators;
    body=`<div class="row controls"><small>${count(artists.length,'illustrator')}</small></div><div class="artist-list">`+
      artists.map(a=>`<button data-do="artist" data-id="${esc(a.name)}"><span>${esc(a.name)}</span><small>${count(a.cards.length,'card')}</small>${icon('ChevronRight',15)}</button>`).join('')+'</div>';
  } else if (p==='sets') {
    // Browse English by default. A typed query searches all catalogs unless
    // the user has explicitly chosen a language.
    const selected=route.language??(q?'':'en');
    const source=selected==='en'?sets:selected?Regional.sets.filter(s=>s.language===selected):sets.concat(Regional.sets);
    const pool=route.era?source.filter(s=>Binder.era(s)===route.era):source;
    const key=Stack.clean(q);
    const exact=pool.filter(s=>s.code&&s.code.toLowerCase()===key);
    const results=Binder.order(exact.length||Stack.printedCode(key)?exact:pool.filter(s=>s.key.includes(key)||Stack.clean(Binder.era(s)).includes(key)));
    const cards=q&&!results.length?search(q,pool.flatMap(s=>s.cards)):[];
    body=`<div class="row era-picker"><label class="chip">${icon('ListFilter',16)} ${esc(route.era||'All eras')}${icon('ChevronDown',15)}
      <select id="era" aria-label="Filter sets by era"><option value="">All eras</option>${Binder.eras.map(name=>`<option ${route.era===name?'selected':''}>${esc(name)}</option>`).join('')}</select>
    </label><label class="chip">${esc(SetReader.languages[selected]||'All languages')}${icon('ChevronDown',15)}
      <select id="set-language" aria-label="Set language"><option value="">All languages</option>${languageOptions(selected)}</select>
    </label><small>${cards.length?count(cards.length,'card'):count(results.length,'set')}</small></div>`;
    if(!results.length)body+=cards.length?`<div class="row controls">${searchOrderControl(route.order)}${layoutButton()}</div>`+cardResults(cards,false,null,true):noResults;
    for (const era of Binder.eras) {
      const subset=results.filter(s=>Binder.era(s)===era);
      if(subset.length)body+=section(esc(era))+setList(subset);
    }
  } else if (p==='collection') body=collection(q);
  else if (p==='wishlist'&&!state.wishlist.length) body=empty('Start a wishlist','Tap a heart on any card to keep it here.','Heart','find','Explore cards');
  else {
    let cards;
    const missing=p==='set'&&route.subset==='Missing variants'?Binder.missing(bySet.get(route.id),state.entries):null;
    if(missing)cards=bySet.get(route.id).cards.filter(c=>missing.has(c.id));
    else if (p==='set') cards=bySet.get(route.id).cards.filter(c=>route.subset==='Owned'?owned(c.id):route.subset==='Missing'?!owned(c.id):true);
    else if (p==='results'&&!q) cards=route.ids.map(id=>byID.get(id));
    else if (p==='wishlist') cards=state.wishlist.map(id=>byID.get(id));
    else if(p==='search'&&!q&&route.language&&route.language!=='en')cards=Regional.pool(route.language);
    else if (p==='spotlight'||p==='search'&&!q) cards=spotlight.map(id=>byID.get(id));
    if(q&&route.language&&!cards&&route.page!=='sets')cards=Regional.pool(route.language);
    if (q) cards=route.artist?Stack.mixLanguages(Stack.artistSearch(q,cards,route.exactArtist)):search(q,cards);
    if (p==='search'&&!q&&(!route.language||route.language==='en')) body+=section('Card spotlight');
    else if (p==='results'&&!q && cards.length) {
      const c=cards.shift(), price=quoteFor(c.id,route.finish);
      body+=section('Closest match')+`<button class="match" data-do="card" data-id="${esc(c.id)}">
        ${cardImage(c,true)}<span><strong>${esc(c.name)}</strong><small>${esc(c.set.name)} · ${number(c)}</small>
        <b data-price="${esc(c.id)}" data-key="${esc(route.finish||'')}">${money(price?.market??price?.ask)}</b>
        <small>${price?.ask?'Shop asking price':c.language&&!price?.market?'No market quote':'TCGplayer'} · ${esc(price?.title||'Market price')}</small>
        <span class="link">Review card ${icon('ChevronRight',16)}</span></span></button>`;
      if(cards.length) body+=section('Other possible matches');
    }
    else if(missing){
      const total=cards.reduce((n,c)=>n+missing.get(c.id).length,0);
      body+=`<div class="row controls"><small>${count(total,'variant')} missing</small>
        ${total?'<button class="link" data-do="missing-export">Export CSV</button>':''}${layoutButton()}</div>`;
      if(q&&total)body+='<div class="row controls">'+searchOrderControl(route.order)+'</div>';
    }
    else body+=`<div class="row controls"><small>${count(cards.length,'card')}</small>${searching&&cards.length?searchOrderControl(route.order):''}${layoutButton()}</div>`;
    if (!cards.length) body+=missing&&!q?empty('Checklist complete','No catalog variants left to collect.','Check'):p==='results'&&!q?'':noResults;
    else body+=cardResults(cards,p==='wishlist'||p==='spotlight'||p==='search'&&!q,missing,searching);
  }
  $('#contents').innerHTML=body||noResults;
}
function cardResults(cards,hearts=false,missing,searching=false){
  const limit=route.limit||48;
  if(searching)cards=Stack.sortResults(cards,route.order);
  return grid(cards.slice(0,limit),rows?'rows':'',hearts,missing,searching)+
    (cards.length>limit?'<button class="secondary more" data-do="more">Show more cards</button>':'');
}
function layoutButton(){
  return round('layout',rows?'Show grid':'Show list',rows?'LayoutGrid':'Rows3','plain');
}
function collection(q) {
  if (!state.entries.length) return empty('Your first card goes here','Scan a card or search the catalog to start your collection.','Layers3','scan','Scan a card')+'<button data-do="find" class="link center">Search manually</button>';
  const groups=Binder.order(sets.concat(Regional.sets).filter(s=>state.entries.some(e=>byID.get(e.id).set.id===s.id)));
  if (!groups.some(s=>s.id===filter)) filter='all';
  const entries=state.entries.filter(e=>filter==='all'||byID.get(e.id).set.id===filter);
  const found=new Set(search(q,entries.map(e=>byID.get(e.id))));
  const items=sorted(entries.filter(e=>found.has(byID.get(e.id))),state.prices,sort);
  let body=`<div class="row controls"><button class="chip" data-do="sort">${icon('ArrowUpDown',16)}${sortOptions[sort]}</button>
    <label class="chip">${icon('ListFilter',17)}<span>${filter==='all'?'All sets':esc(setLabel(bySet.get(filter)))}</span>
    <select id="filter" aria-label="Filter by set"><option value="all">All sets</option>${groups.map(s=>`<option value="${s.id}" ${filter===s.id?'selected':''}>${esc([displayCode(s),s.name,setDate(s)].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>${layoutButton()}</div>`;
  if (!items.length) return body+empty('No matches','Try a different search or set.','Search');
  const list=entries=>{
    const cards=new Map();
    for(const row of entries)if(!cards.has(row.id))cards.set(row.id,row);
    return `<div class="grid binder-grid ${rows?'rows':''}">${[...cards.values()].map(e=>tile(byID.get(e.id),e)).join('')}</div>`;
  };
  if (!grouped) return body+(filter!=='all'?setMeta(bySet.get(filter)):'')+list(items);
  for(const era of Binder.eras){
    const g=groups.filter(s=>Binder.era(s)===era&&items.some(v=>byID.get(v.id).set===s));
    if(!g.length)continue;
    body+=section(esc(era));
    for(const set of g){
      const group=items.filter(e=>byID.get(e.id).set===set);
      body+=`<button class="subgroup" data-do="set" data-id="${set.id}">${setLogo(set)}<span>${setTitle(set)}<span class="set-meta">${setDateLabel(set)}</span></span><span class="group-mark">${setMark(set)}${icon('ChevronRight',16)}</span>${Binder.checklist(set,state.entries)}</button>`+list(group);
    }
  }
  return body;
}

// A failed refresh keeps the previous, dated quote. Absent variant prices never use a different finish.
const pending=new Map();
const priceURL='https://api.tcgdex.net/v2/en/cards/';
// When the user leaves an unpriced scan on Auto, resolve its finish once
// metadata arrives. An explicit finish always wins, even if it has no quote.
function resolvePrinting(id) {
  const q=state.prices[id],variant=preferred(q);
  if(variant==='unknown')return;
  const rows=state.entries.filter(e=>e.id===id && e.variant==='auto');
  if(!rows.length)return;
  for(const e of rows) {
    const resolved={...e,variant,title:q.variants[variant].title};
    state.entries=upsert(state.entries,resolved,keyOf(e));
    if(overlay?.id===id&&!overlay.adding){
      // A delayed batch price can identify an "auto" copy mid-edit.
      // Merge its draft quantity, including any user edits, just once.
      const copies=overlay.copies;
      const row=copies.find(t=>t.variant==='auto'&&t.added===e.added&&t.condition===e.condition)
        ||copies.find(t=>t.variant==='auto'&&t.added===e.added);
      if(row){
        const target=copies.find(t=>t.variant===variant&&t.condition===row.condition);
        if(target){
          target.qty+=row.qty;
          target.added=target.added||row.added;
          copies.splice(copies.indexOf(row),1);
        }else{row.variant=variant;row.title=resolved.title;}
        if(overlay.variant==='auto')overlay.variant=variant;
      }
    }
  }
  save();
  if(!sheet.open && !$('#query')?.matches(':focus'))renderKeepingScroll();
}
function fetchPrice(id) {
  if(byID.get(id)?.language)return Promise.resolve(byID.get(id).snapshot);
  if(byID.get(id)?.snapshot)return Promise.resolve(byID.get(id).snapshot);
  if (pending.has(id)) return pending.get(id);
  const task=(async()=>{
    let data;
    if (bridge) data=JSON.parse(await bridge.postMessage({action:'price',id}));
    else {
      const res=await fetch(priceURL+id,{signal:AbortSignal.timeout(12000)});
      if (!res.ok) throw Error('No pricing response');
      data=await res.json();
    }
    if (data.id!==id || !data.name) throw Error('Mismatched card');
    const result={...quote(data),checked:Date.now()};
    state.prices[id]=result;
    resolvePrinting(id);
    for (const el of document.querySelectorAll('[data-price]')) {
      if (el.dataset.price===id) el.textContent=money(quoteFor(id,el.dataset.key)?.market);
    }
    return result;
  })().finally(()=>pending.delete(id));
  pending.set(id,task);
  return task;
}
async function refresh(ids,manual=true){
  if (updating && manual) return notify('Price update in progress');
  const queue=ids.filter(id=>!byID.get(id)?.language&&(manual || Date.now()-(state.prices[id]?.checked||0)>6*3600000));
  if(manual&&ids.length&&!queue.length)return notify('Regional prices use dated catalog snapshots.');
  if (!queue.length) return manual?notify('Add a card first'):undefined;
  if (manual) {
    updating=true;
    document.querySelector('[data-do="refresh"]')?.classList.add('rotating');
  }
  let failed=0;
  async function run(){
    while (queue.length) {
      try {await fetchPrice(queue.shift());} catch {failed++;}
      if (queue.length) await new Promise(resolve=>setTimeout(resolve,200));
    }
  }
  await Promise.all([run(),run()]);
  if(manual) updating=false;
  save();
  // Binder pockets have no prices. Replacing them when background quotes
  // finish can detach a card partway through a long press or swipe.
  if (route.page!=='binders' && !$('#query')?.matches(':focus') && !sheet.open) renderKeepingScroll();
  if (manual) notify(failed?count(failed,'price')+' couldn’t refresh. Kept saved data.':'Prices refreshed',!!failed);
}
function renderKeepingScroll(){
  const strips=[...document.querySelectorAll('.strip')].map(el=>el.scrollLeft);
  render();
  document.querySelectorAll('.strip').forEach((el,i)=>el.scrollLeft=strips[i]||0);
}
function syncVariants(ctx){
  const q=priceFor(ctx.id);
  const keep=ctx.copies.filter(e=>e.added||e.qty>0||ctx.dirty);
  const choices=Binder.variants(ctx.id,q,keep);
  const prior=ctx.copies;
  ctx.copies=[];
  for(const [variant,{title}] of Object.entries(choices)){
    const copies=prior.filter(e=>e.variant===variant);
    if(!copies.length)copies.push({variant,condition:conditions[0],qty:0});
    for(const row of copies){
      row.title=title;
      ctx.copies.push(row);
    }
  }
  if(ctx.variant&&!choices[ctx.variant]){
    const match=Object.keys(choices).find(k=>Prints.slot(ctx.id,k)===Prints.slot(ctx.id,ctx.variant));
    if(match)ctx.variant=match;
  }
  if(!choices[ctx.variant])ctx.variant=choices[preferred(q)]?preferred(q):ctx.copies[0].variant;
}
function detail(id,editing,expanded=false,printing) {
  const existing=state.entries.filter(e=>e.id===id);
  const adding=route.page==='results';
  const copies=adding?[]:existing.map(e=>({...e}));
  const selected=copies.find(e=>keyOf(e)===editing)||copies[0];
  const ctx=overlay={id,adding,copies,variant:printing||selected?.variant,dirty:false,expanded};
  if(adding&&route.ids[0]===id&&route.finish)ctx.variant=route.finish;
  syncVariants(ctx);
  // A single scan adds a new copy. Browsing a set shows the actual counts.
  if(adding)ctx.copies.find(e=>e.variant===ctx.variant).qty=1;
  showDetail();
  updateDetail(ctx);
}
async function updateDetail(ctx) {
  if(byID.get(ctx.id)?.language)return;
  if (Date.now()-(state.prices[ctx.id]?.checked||0)<60000 && !ctx.failed && !ctx.retry) return;
  ctx.loading=true;
  ctx.failed=false;
  paintPrice();
  try {await fetchPrice(ctx.id);save();}
  catch {ctx.failed=true;}
  if (ctx===overlay) {
    ctx.loading=false;
    paintPrice();
    renderKeepingScroll();
  }
}
function showDetail() {
  const {id}=overlay;
  const c=byID.get(id),list=c.set.cards,index=list.indexOf(c);
  const nav=(step,next)=>`<button class="round step-card ${step<0?'prev':'next'}" data-do="step-card" data-id="${step}" aria-label="${step<0?'Previous':'Next'} card" ${next?'':'disabled'}>${icon(step<0?'ChevronLeft':'ChevronRight',21)}</button>`;
  openSheet(`<div class="detail-head"><div class="bar">${round('close','Close','X')}${heart(id)}</div>
      ${nav(-1,list[index-1])}<button class="enlarge" aria-label="Enlarge card" data-do="zoom" aria-expanded="${!!overlay.expanded}" aria-describedby="turn-help">
        <span class="turn-card">${cardImage(c,true)}<img class="card-back" draggable="false" alt="" src="art/card-back.jpg"></span>
      </button>${nav(1,list[index+1])}
      <div class="detail-caption"><span class="position">${index+1} of ${list.length}</span><span id="finish-preview" aria-live="polite"></span>
        <button class="flip" data-do="flip" aria-pressed="false" aria-label="Show card back">Flip</button>
      </div><span hidden id="turn-help">Hold and drag to turn the card. Swipe to change cards.</span></div>
    <div class="detail-body"><h2>${esc(c.name)}</h2>
      <button class="link setlink" data-do="set" data-id="${c.set.id}">${esc(c.set.name)} · ${number(c)} ${icon('ChevronRight',15)}</button>${setMeta(c.set)}
      ${c.illustrator?`<button class="link artist-link" data-do="artist" data-id="${esc(c.illustrator)}"><span>Illustrated by ${esc(c.illustrator)}</span>${icon('ChevronRight',15)}</button>`:''}
      <div id="book-location"></div>
      ${!overlay.adding&&route.page!=='binders'?MyBinders.addButton(c,true):''}
      <section class="variants" aria-labelledby="variant-heading">
        <div class="variant-heading"><h3 id="variant-heading">Variants</h3><span id="entry-status" role="status"></span><small id="variant-total" aria-live="polite"></small></div>
        <div id="variant-list"></div>
      </section>
      <div id="quote"></div>
      <div id="market"></div>
      <p class="note">${c.language?(c.language==='ja'?'Dated TCGplayer Japan prices via TCGCSV. Check the finish before adding.':'Retail asking prices are shown separately and excluded from market totals.'):'TCGplayer prices in USD via '+(c.seasonal||c.unnumbered?'TCGCSV':'TCGdex and dated TCGCSV snapshots')+'.'} A dash means no price for this variant.</p>
    </div>
    ${overlay.adding?`<div class="savebar">${primary('save','Add to collection','Plus')}</div>`:''}`,{kind:overlay.expanded?'detail expanded':'detail'});
  paintPrice();
}
function printingOptions(q,key,title) {
  const variants={...q?.variants};
  if (!q || variants.unknown) {
    for (const k of ['normal','holofoil','reverse-holofoil','1st-edition','1st-edition-holofoil']) variants[k]={title:Stack.label(k)};
  }
  if (!variants[key]) variants[key]={title:title||Stack.label(key)};
  return variants;
}
function conditionOptions(row){
  const used=overlay.copies.filter(e=>e!==row&&e.variant===row.variant&&e.qty>0).map(e=>e.condition);
  const options=conditions.map(s=>`<option ${s===row.condition?'selected':''} ${used.includes(s)?'disabled':''}>${s}</option>`).join('');
  return row.qty>0&&used.length<conditions.length-1?options+'<option value="split">+ Add another condition</option>':options;
}
function variantRows(){
  const {copies,variant}=overlay;
  return copies.map((row,i)=>{
    const {title,qty,condition}=row;
    const symbol=Binder.badges([{id:overlay.id,variant:row.variant,title}]);
    const label=esc(title);
    return `<div class="variant-row" data-variant="${esc(row.variant)}" data-row="${i}">
      <div class="variant-label">
        <button class="variant-price" data-do="variant-price" data-id="${i}" aria-pressed="${variant===row.variant}" aria-label="Preview ${label} and view prices">
          ${symbol}<span>${label}</span></button>
        <label class="variant-condition"><span>${esc(condition)}</span>${icon('ChevronDown',13)}
          <select data-condition="${i}" aria-label="Condition for ${label}">${conditionOptions(row)}</select>
        </label>
      </div>
      <div class="stepper">
        <button data-do="minus" data-id="${i}" aria-label="Decrease ${label} quantity" ${qty===0?'disabled':''}>${icon('Minus',17)}</button>
        <input type="number" data-qty="${i}" min="0" max="${Binder.maxQty}" step="1" inputmode="numeric" aria-label="${label} quantity" value="${Number.isFinite(qty)?qty:''}">
        <button data-do="plus" data-id="${i}" aria-label="Increase ${label} quantity" ${qty===Binder.maxQty?'disabled':''}>${icon('Plus',17)}</button>
      </div>
    </div>`;
  }).join('');
}
function variantTotal(){
  const {copies,adding}=overlay;
  const total=copies.reduce((n,e)=>n+e.qty,0);
  const valid=copies.every(e=>Number.isSafeInteger(e.qty)&&e.qty>=0&&e.qty<=Binder.maxQty);
  const button=sheet.querySelector('[data-do="save"]');
  $('#variant-total').textContent=!valid?'Check quantity':adding?copyCount(total)+' to add':copyCount(total);
  if(button)button.disabled=readOnly||!valid||!total||!!overlay.pending;
  for(const el of sheet.querySelectorAll('.variant-row')){
    const row=copies[el.dataset.row];
    el.classList.toggle('collected',row.qty>0);
    el.querySelector('[data-do=minus]').disabled=row.qty===0;
    el.querySelector('[data-do=plus]').disabled=row.qty>=Binder.maxQty;
  }
}
function selectVariant(i){
  const row=overlay.copies[i];
  if(row.variant===overlay.variant)return;
  overlay.variant=row.variant;
  sheet.querySelectorAll('.variant-price').forEach(btn=>btn.setAttribute('aria-pressed',overlay.copies[btn.dataset.id].variant===row.variant));
  paintQuote();
}
function setQuantity(i,qty){
  const row=overlay.copies[i];
  const changed=(row.qty>0)!==(qty>0);
  row.qty=qty;
  const el=sheet.querySelector('[data-row="'+i+'"]');
  const input=el.querySelector('[data-qty]');
  if(input.valueAsNumber!==qty&&Number.isFinite(qty))input.value=qty;
  if(changed){
    // Refresh condition choices without replacing the input under the keyboard.
    for(const select of sheet.querySelectorAll('[data-condition]')){
      const entry=overlay.copies[select.dataset.condition];
      if(entry.variant===row.variant)select.innerHTML=conditionOptions(entry);
    }
  }
  selectVariant(i);
  variantTotal();
  editEntry();
}
function setCondition(i,value){
  const {copies}=overlay,row=copies[i];
  selectVariant(i);
  if(value==='split'){
    const used=copies.filter(e=>e.variant===row.variant&&e.qty>0).map(e=>e.condition);
    const condition=conditions.find(s=>!used.includes(s));
    if(!condition)return;
    const empty=copies.find(e=>e!==row&&e.variant===row.variant&&e.qty===0);
    if(empty){empty.condition=condition;empty.qty=1;}
    else copies.splice(+i+1,0,{variant:row.variant,title:row.title,qty:1,condition});
  }else if(conditions.includes(value))row.condition=value;
  paintVariants();
  editEntry();
}
function paintVariants(){
  $('#variant-list').innerHTML=variantRows();
  variantTotal();
}
function paintPrice(){
  if(!$('#quote')||!overlay)return;
  const focus=sheet.querySelector('[data-qty]:focus');
  const row=focus&&overlay.copies[focus.dataset.qty];
  syncVariants(overlay);
  paintVariants();
  if(row)sheet.querySelector('[data-qty="'+overlay.copies.indexOf(row)+'"]')?.focus({preventScroll:true});
  paintQuote();
}
// Product photographs are useful only when a listing actually distinguishes
// this finish. Most finishes share one picture, so preview their reflectivity.
function paintFinish(card,key,title,q){
  const art=sheet.querySelector('.enlarge .art'),img=art?.querySelector('img');
  const label=$('#finish-preview');
  if(!img||!label)return;
  const kind=Binder.kind({variant:key,title});
  const product=q?.variants[key]?.product;
  const others=Object.entries(q?.variants||{}).filter(([k,v])=>k!==key&&v.product);
  const separate=Number.isSafeInteger(product)&&product>0&&others.length&&
    others.every(([,v])=>v.product!==product);
  img.dataset.base??=img.getAttribute('src');
  const src=separate?'https://tcgplayer-cdn.tcgplayer.com/product/'+product+'_400w.jpg':img.dataset.base;
  const photo=separate&&src!==img.dataset.failed;
  const next=photo?src:img.dataset.base;
  if(img.getAttribute('src')!==next)img.setAttribute('src',next);
  const full=card.set.official&&Number(card.num)>card.set.official||
    / (ex|gx|v|max|vmax|vstar|v-union|prism star)$/i.test(card.name)||
    /illustration|full art|secret|special art|hyper rare/i.test(q?.rarity||'');
  const layout=kind===4?'reverse':kind===2?(full?'full':'holo'):'plain';
  art.dataset.finish=layout;
  art.dataset.frame=['base','gym','neo','ecard','lc'].includes(card.set.series)?'early':'standard';
  const finish=Prints.badge({id:card.id,variant:key,title})?title:kind===4?'Reverse holofoil':kind===2?'Holofoil':kind===1?'Normal':title;
  label.textContent=finish+(kind===2||kind===4?' preview':photo?' · Listing image':'');
  label.title=title+(photo?' · TCGplayer listing image':'');
  img.alt=card.name+' · '+label.textContent;
  labelViewer();
}
function paintQuote(){
  const target=$('#quote');
  const {id,loading,failed,variant:key}=overlay,q=priceFor(id);
  const p=q?.variants[key],title=overlay.copies.find(e=>e.variant===key).title;
  paintFinish(byID.get(id),key,title,q);
  $('#book-location').textContent=MyBinders.find(id,key).map(MyBinders.locationText).join('  •  ');
  const date=p?.updated?dateFormat.format(new Date(p.updated)):null;
  const c=byID.get(id);
  if(c.language){
    const sold=Regional.sold(c,key);
    const action=(url,label)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('ArrowUpRight',14)}</a>`;
    const source=p?.ask?action(p.link,p.store):p?.product?action('https://www.tcgplayer.com/product/'+p.product,'TCGplayer Japan'):'';
    const hkd=p?.hkd?`HK$${(p.hkd/100).toFixed(2)} · Approx. USD via <a href="https://www.exchangerate-api.com/" target="_blank" rel="noopener">ExchangeRate-API</a> (${esc(new Date(p.rateDate).toLocaleDateString())})`:'';
    target.innerHTML=`<div class="variant-heading price-heading"><h3>Prices · ${esc(title)}</h3><small>${esc(c.set.code)}</small></div>
      ${p?.ask?`<div class="prices"><div><small>Retail ask · USD</small><strong>${money(p.ask)}</strong></div></div><p class="note">${hkd}</p>`:
      p?.market!=null?`<div class="prices"><div><small>Market</small><strong>${money(p.market)}</strong></div><div><small>Low</small><strong>${money(p.low)}</strong></div><div><small>Mid</small><strong>${money(p.mid)}</strong></div></div>`:''}
      <p class="note">${date?'Snapshot · '+esc(date):'No verified price for this printing'}</p>
      <div class="markets">${source}${action(sold,'eBay sold listings')}</div>`;
    $('#market').replaceChildren();
    return;
  }
  const status=loading?'Checking prices…':p?.snapshot?'TCGplayer snapshot · '+date:failed?(date?'Saved price · '+date:'Price unavailable · Retry'):date?'Updated '+date:p?.market!=null?'Price date unavailable':'No quote for this variant';
  const link=p?.product?'https://www.tcgplayer.com/product/'+p.product:'https://www.tcgplayer.com/search/pokemon/product?productLineName=pokemon&q='+encodeURIComponent(byID.get(id).name+' '+byID.get(id).num+' '+byID.get(id).set.name+' '+title);
  target.innerHTML=`<div class="variant-heading price-heading"><h3>Prices · ${esc(title)}</h3><small>${esc(q?.rarity)}</small></div><div class="prices">
    <div><small>Market</small><strong>${money(p?.market)}</strong></div><div><small>Low</small><strong>${money(p?.low)}</strong></div><div><small>Mid</small><strong>${money(p?.mid)}</strong></div>
    </div><button class="date" data-do="retry-price">${icon('RefreshCw',13)} ${esc(status)}</button>
    <div class="markets"><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">TCGplayer ${icon('ArrowUpRight',14)}</a>
      <a href="${esc(Market.ebay(byID.get(id),title))}" target="_blank" rel="noopener noreferrer">eBay <span id="ebay-value">Sold listings</span> ${icon('ArrowUpRight',14)}</a></div>`;
  const shared=p?.product?Object.entries(q.variants).filter(([k,v])=>k!==key&&v.product===p.product):[];
  const ambiguous=shared.some(([variant,v])=>Binder.kind({variant,title:v.title})===Binder.kind({variant:key,title}));
  Market.mount(overlay,p?.product,key,title,shared.length>0,ambiguous);
}
function adjustCopy(id,delta){
  const entries=state.entries.filter(e=>e.id===id);
  if(entries.length!==1||readOnly)return;
  const row=entries[0],n=row.qty+delta;
  if(n===0){
    detail(id,keyOf(row));
    setQuantity(overlay.copies.findIndex(e=>e.variant===row.variant&&e.condition===row.condition),0);
    return;
  }
  if(n<0||n>Binder.maxQty)return;
  row.qty=n;
  save();renderKeepingScroll();
}
function stepCard(step){
  const c=byID.get(overlay?.id);
  if(!c||!sheet.classList.contains('detail'))return;
  const next=c.set.cards[c.set.cards.indexOf(c)+step];
  const expanded=overlay.expanded;
  if(next)leaveEntry(()=>{
    detail(next.id,undefined,expanded);
    sheet.querySelector('.enlarge').focus({preventScroll:true});
  });
}
function saveStatus(ctx,text,warning=false){
  if(ctx!==overlay||!$('#entry-status'))return;
  const status=$('#entry-status');
  status.textContent=text;
  status.classList.toggle('warning',warning);
}
function editEntry(){
  const ctx=overlay;
  ctx.dirty=true;
  if(ctx.adding)return;
  saveEntry();
}
async function leaveEntry(next){
  const ctx=overlay;
  if(!ctx||!sheet.classList.contains('detail'))return next();
  if(ctx.pending)await ctx.pending;
  if(ctx!==overlay||!sheet.classList.contains('detail'))return;
  if(!ctx.dirty)return next();
  const canSave=ctx.adding?!sheet.querySelector('[data-do="save"]').disabled:ctx.failedWrite;
  Market.stop();
  openSheet(titlebar(ctx.adding?'Add this scan?':'Unsaved change')+`<div class="options">
    <p>${ctx.adding?'Add '+esc(byID.get(ctx.id).name)+' to your collection?':ctx.failedWrite?'The last change could not be saved on this device.':'Enter a whole quantity from 0 to '+Binder.maxQty+'. The previous quantity is still saved.'}</p>
    ${canSave?'<button class="link" data-keep>'+(ctx.adding?'Add to collection':'Retry')+'</button>':''}
    <button class="danger" data-discard>Discard changes</button>
    <button data-stay>Keep editing</button></div>`,{kind:'edit-prompt'});
  sheet.querySelector('[data-keep]')?.addEventListener('click',()=>{showDetail();saveEntry();});
  sheet.querySelector('[data-discard]').onclick=next;
  sheet.querySelector('[data-stay]').onclick=showDetail;
}
function saveEntry(){
  const ctx=overlay;
  const {id,copies,adding}=ctx;
  if(adding&&(ctx.pending||sheet.querySelector('[data-do="save"]').disabled))return false;
  const revision=ctx.revision=(ctx.revision||0)+1;
  ctx.failedWrite=false;
  if(copies.some(e=>!Number.isSafeInteger(e.qty)||e.qty<0||e.qty>Binder.maxQty)){
    saveStatus(ctx,'');
    return false;
  }
  // Treat collection fields as absolute amounts. A single scan adds to the
  // collection once, then becomes a normal card with its full saved totals.
  for(const row of copies)if(row.qty&&!row.added)row.added=Date.now();
  const rows=copies.map(e=>({...e}));
  const owner=Account.owner;
  saveStatus(ctx,'Saving…');
  if(adding){
    $('#variant-list').inert=true;
    sheet.querySelector('[data-do="save"]').disabled=true;
  }
  const task=writes.then(async()=>{
    if(readOnly||!Account.active||owner!==Account.owner)throw Error('Storage unavailable');
    const empty=!adding&&!owned(id)&&rows.every(e=>!e.qty);
    if(empty)return;
    const entries=Binder.applyVariants(state.entries,id,rows,adding);
    if(!entries)throw RangeError('Quantity limit');
    if(!byID.get(id)?.language&&!state.prices[id]&&priceFor(id))state.prices[id]=priceFor(id);
    await writeState({...state,entries});
    state.entries=entries;
    Account.changed();
    if(rows.some(e=>e.variant==='auto'))resolvePrinting(id);
  });
  writes=task.catch(()=>{});
  const pending=task.then(()=>{
    if(ctx.revision!==revision||overlay!==ctx)return true;
    ctx.dirty=false;
    if(adding){
      const example=route.example;
      if(example&&route.ids[0]!==id&&HolderLearning.active){
        notify(HolderLearning.teach(example.source,id,example.pair)?'Learned on this device':'Could not learn from this image');
      }
      delete route.example;
      ctx.adding=false;
      ctx.copies=state.entries.filter(e=>e.id===id).map(e=>({...e}));
      $('#variant-list').inert=false;
      sheet.querySelector('.savebar')?.remove();
      paintPrice();
      if(bridge)bridge.postMessage({action:'success'}).catch(()=>{});
    }
    saveStatus(ctx,'✓ Saved');
    renderKeepingScroll();
    return true;
  },error=>{
    if(ctx.revision!==revision||overlay!==ctx)return false;
    ctx.dirty=true;
    ctx.failedWrite=true;
    if(adding){$('#variant-list').inert=false;sheet.querySelector('[data-do="save"]').disabled=false;}
    saveStatus(ctx,error instanceof RangeError?'Check quantity':'Save failed',true);
    if(adding)notify(error instanceof RangeError?'Check the quantity for each variant.':'Could not save on this device.',true);
    return false;
  }).finally(()=>{if(ctx.pending===pending)ctx.pending=null;});
  ctx.pending=pending;
  return pending;
}
function showSort() {
  openSheet(titlebar('Sort collection')+`<div class="options">${Object.entries(sortOptions).map(([id,label])=>`<button data-do="order" data-id="${id}">${label}${check(sort===id)}</button>`).join('')}
  <button class="separate" data-do="group">Group by series and set <span class="switch ${grouped?'active':''}"></span></button></div>`);
}
function showLearning(error=''){
  const rows=HolderLearning.history;
  openSheet(titlebar('Holder corrections')+`<div class="options">
    <button data-do="learn-toggle" role="switch" aria-checked="${HolderLearning.active}">Learn from corrections <span class="switch ${HolderLearning.active?'active':''}"></span></button>
    <p>Correct a match in Review batch, or save a different card from a single scan. The scanner learns from that image in Fixed mode.</p>
    <p>Only numerical patterns and card IDs are kept for learning. They stay with this account in this browser. Switching learning off also pauses use of existing examples.</p>
    ${error||HolderLearning.unavailable?'<p role="alert">Storage unavailable. Your collection is unaffected.</p>':''}
    <h3>${count(rows.length,'saved example')}</h3>
    ${rows.length?`<p>Forget an incorrect example below. The scanner keeps your latest 384 examples, up to three per card.</p>
    <button class="danger" data-do="learn-clear">Clear all examples</button>
    ${rows.map(({id,source})=>{
      const c=byID.get(id);
      return `<button data-do="learn-forget" data-id="${esc(source)}"><span>${esc(c.name)}<br><small>${esc(setLabel(c.set))} · ${esc(number(c))}</small></span><span class="link">Forget</span></button>`;
    }).join('')}`:'<p>Corrections from this device will appear here.</p>'}
    <button data-do="settings" class="link">Back to Settings</button>
  </div>`);
}
function settings() {
  openSheet(titlebar('Settings')+`<div class="options">${Account.settingsBlock()}
    <button data-do="hide">Hide collection value <span class="switch ${state.hidden?'active':''}"></span></button>
    <button data-do="refresh">Refresh saved prices ${icon('RefreshCw',18)}</button>
    <button data-do="import">Import collection ${icon('ArrowUp',19)}</button>
    <button data-do="export" ${state.entries.length?'':'disabled'}>Export collection as CSV ${icon('FileDown',19)}</button>
    <h3>Card scanner</h3>
    ${bridge?'':`<button data-do="learn-settings">Holder corrections <span>${HolderLearning.active?count(HolderLearning.count,'example'):'Off'} ${icon('ChevronRight',16)}</span></button>`}
    ${bridge?'':`<button data-do="foil-toggle" role="switch" aria-checked="${CardFinish.enabled}">Detect finishes in holder · Beta <span class="switch ${CardFinish.enabled?'active':''}"></span></button>
    <p>Checks printed set codes, artwork stamps and foil reflections. T = Tinsel, S = Stamped, PB = Poké Ball and MB = Master Ball. Confirm patterns and uncertain finishes in Review.</p>`}
    <button data-do="sound" role="switch" aria-checked="${ScanSound.enabled}">Scan sounds <span class="switch ${ScanSound.enabled?'active':''}"></span></button>
    ${bridge?'':'<p>A click means the card matched. Two descending beeps mean the scan needs review.</p>'}
    ${bridge?'':'<p class="permit-note">To keep camera access on iPhone, open this site in Safari. Tap the Page Menu, then Website Settings → Camera → Allow.</p>'}
    <p>Leave Batch and Auto scan on to scan a stack. Auto-detect checks each card for English, Japanese, Simplified Chinese or Traditional Chinese. Keep the set mark and number visible. To correct the language, tap a scan in Review and choose the language above the search box.</p>
    <p>Swap cards when the count goes up. For identical copies, clear the holder briefly between cards. Draft scans and their cropped images save on this device until added or discarded. Tap Scan to resume, then Review to check matches. Use Handheld for a wider view.</p>
    <h3>Pricing &amp; privacy</h3>
    <p>Recognition runs on this device. Photos stay here. Card IDs are used to request pricing and artwork from TCGdex and TCGplayer. For recent sales, the server sends the TCGplayer product number to PokeInvest. Your collection and recognized batch progress sync to your account.</p>
    <p>TCGplayer market prices in USD are estimates for ungraded cards. Missing prices are excluded from totals. Open a card to check the price date.</p>
    <p>${Regional.cards.length.toLocaleString('en-US')} Japanese and Chinese cards. <a href="regional-notices.txt" target="_blank" rel="noopener">Regional data and pricing sources</a>.</p>
    <p>English catalog · ${all.length.toLocaleString('en-US')} cards · ${sets.length} sets · ${catalog.date}. Data and images via <a href="https://tcgdex.dev/" target="_blank" rel="noopener">TCGdex</a>. A&amp;A Card Vault is an independent app unaffiliated with Pokémon or TCGplayer.</p>
    </div>`);
}
async function exportCSV(){
  const records=[['Series','Set','Number','Name','Printing','Condition','Quantity','Market USD','Price date','Card ID','Retail ask USD','Price source']];
  for (const e of state.entries) {
    const c=byID.get(e.id), p=quoteFor(e.id,e.variant);
    records.push([c.set.seriesName,c.set.name,c.unnumbered?'':c.num,c.name,p?.title||e.title,e.condition,e.qty,p?.market==null?'':(p.market/100).toFixed(2),p?.updated||'',e.id,p?.ask==null?'':(p.ask/100).toFixed(2),p?.store||(p?.market!=null?'TCGplayer':'')]);
  }
  return downloadCSV(records,'A&A Card Vault.csv');
}
function exportMissing(){
  const set=bySet.get(route.id),missing=Binder.missing(set,state.entries);
  let cards=set.cards.filter(c=>missing.has(c.id));
  if(route.q?.trim())cards=search(route.q.trim(),cards);
  const records=[['Set','Number','Name','Missing variant','Card ID','Variant ID','Language']];
  for(const c of cards)for(const [key,v] of missing.get(c.id)){
    records.push([set.name,number(c),c.name,v.title,c.id,key,c.language||'en']);
  }
  return downloadCSV(records,set.id+'-missing-variants.csv');
}
async function downloadCSV(records,filename){
  const csv='\uFEFF'+records.map(row=>row.map(v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
  if(bridge) {
    try{await bridge.postMessage({action:'share',data:csv});}catch{notify('Could not export collection',true);}
  } else {
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.download=filename; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
}
// Keep the sound and flash together in the view that initiated the scan.
function flashScan(target,confirmed,fresh=false){
  if(!target?.isConnected||document.hidden)return;
  clearTimeout(target.flashTimer);
  const effect=confirmed?'scan-confirmed':'scan-review';
  // Consecutive matches can arrive before the previous pulse has finished.
  // Restart the animation only on a result, never during frame analysis.
  if(target.classList.contains('scan-confirmed')||target.classList.contains('scan-review')){
    target.classList.remove('scan-confirmed','scan-review');
    void target.offsetWidth;
  }
  target.classList.toggle('scan-new',confirmed&&fresh);
  target.classList.add(effect);
  target.flashTimer=setTimeout(()=>target.classList.remove(effect,'scan-new'),confirmed?540:900);
  ScanSound.play(confirmed?'match':'review');
}
function flashMatch(target,fresh=false){flashScan(target,true,fresh);}
function scanStatus(status) {
  const view=$('#viewfinder');
  if(!view || !$('#scan-status'))return;
  const found=status!=='waiting'&&status!=='busy';
  view.classList.toggle('detected',found);
  const label=status==='busy'&&Regional.labels[scanLanguage()]?'Reading the set code…':
    status==='busy'?(Batch.saved()?'Processing scans… leave the next card in place':'Review batch to retry autosave'):
    status==='reading'?'Reading the card…':
    status==='retry'?'Trying again · Hold still':
    status==='adjust'?'Still checking · Tap the card to capture':
    status==='swap'?(!Regional.labels[scanLanguage()]?'Captured · Swap cards now':'Swap cards or tap the preview to retry'):found?(state.autoScan===false?'Card detected · Tap to capture':'Hold still while the card is identified'):
    (state.scanMode==='handheld'?'Fit card in frame · Tap to capture':'Place card in holder · Tap to capture');
  if($('#scan-status').textContent!==label) $('#scan-status').textContent=label;
}
const scanLanguage=()=>$('#scan-language')?.value||bySet.get(scanHint)?.language||'en';
function languageOptions(selected){
  return Object.entries(SetReader.languages).map(([code,name])=>`<option value="${code}" ${code===selected?'selected':''}>${name}</option>`).join('');
}
function scannerHeader(){
  // Only an explicit set preference should narrow a new camera session.
  const selected=bySet.get(scanHint)?.language||'auto';
  const choices=`<option value="auto" ${selected==='auto'?'selected':''}>Auto-detect</option>`+languageOptions(selected);
  // Keep dialog focus off the native language picker when opening on iOS.
  return `<div class="bar"><h2 tabindex="-1" autofocus>Scan cards</h2><select id="scan-language" autocomplete="off" aria-label="Card language">${choices}</select>${round('close','Close','X')}</div>`;
}
function setMode(){
  const language=scanLanguage(),panel=$('#set-lookup');
  panel.hidden=!Regional.labels[language];
  sheet.classList.toggle('mixed-reader',language==='auto');
  sheet.classList.toggle('set-reader',!panel.hidden);
  if(!panel.hidden){
    const options=Regional.sets.filter(s=>s.language===language).sort((a,b)=>a.code.localeCompare(b.code,'en',{numeric:true}));
    panel.innerHTML=`<select id="set-code" aria-label="Limit scan to a set"><option value="">Auto-detect set · Keep number visible</option>
      ${options.map(s=>`<option value="${esc(s.code)}" ${scanHint===s.id?'selected':''}>${esc(s.code)} · ${esc(s.name)}</option>`).join('')}</select>`;
  }else panel.replaceChildren();
  cameraPreferences();
}
function cameraReady(){return Batch.hasRoom();}
function cameraPreferences() {
  const mode=state.scanMode||'holder',auto=state.autoScan!==false;
  for(const b of sheet.querySelectorAll('[data-do="mode"]')){
    b.classList.toggle('on',b.dataset.id===mode);
    b.setAttribute('aria-pressed',String(b.dataset.id===mode));
  }
  $('#auto-scan').setAttribute('aria-checked',String(auto));
  $('#auto-scan .switch').classList.toggle('active',auto);
  Batch.controls();
  const language=scanLanguage();
  Scanner.configure(mode,auto,Batch.enabled(),language);
}
let scanHint=null;
function captured(image) {
  if (!image) return;
  image.language=scanLanguage();
  image.setHint=scanHint;
  if(Batch.enabled()) Batch.capture(image);
  else readCard('capture',image);
}
async function regionalPhoto(file){
  const view=$('#viewfinder'),language=scanLanguage();
  try{
    const image=await createImageBitmap(file);
    if(!view?.isConnected||scanLanguage()!==language){image.close();return;}
    const cv=document.createElement('canvas'),scale=Math.min(1,1550/Math.max(image.width,image.height));
    cv.width=Math.round(scale*image.width);cv.height=Math.round(scale*image.height);
    cv.getContext('2d').drawImage(image,0,0,cv.width,cv.height);image.close();
    if(!Batch.enabled())Scanner.stop();
    if(Batch.enabled()&&!Batch.hasRoom())return notify('Wait for the current scans to finish.',true);
    captured(cv);
  }catch{notify('Could not read that photo. Try another image.',true);}
}
function scan(resume=false,preferredSet=resume?scanHint:null) {
  ScanSound.prepare();
  if(!resume && Batch.hasItems()) {Batch.review();return;}
  Batch.prepare();
  scanHint=preferredSet;
  closeSheet();
  if (bridge) { readCard('camera');return; }
  const target=bySet.get(scanHint);
  const header=target&&!target.language?`<div class="bar"><button class="link clear-hint" data-do="clear-hint" aria-label="Stop preferring ${esc(target.name)}">Prefer ${esc(setLabel(target))} ${icon('X',17)}</button>${round('close','Close','X')}</div>`:scannerHeader();
  openSheet(header+`<div class="scanbody">
    <div class="segmented" aria-label="Camera framing">
      <button data-do="mode" data-id="holder">Fixed · 2.55×</button>
      <button data-do="mode" data-id="handheld">Handheld · 1×</button>
    </div>
    <div id="viewfinder"><video muted autoplay playsinline></video><div class="guide"></div><p>Starting camera…</p>
      <button type="button" id="tap-capture" aria-label="Capture card from preview" disabled></button>
    </div>
    <p class="note" id="scan-status" role="status">Starting camera…</p>
    <div id="set-lookup" hidden></div>
    <div class="scan-toggles">
      <button role="switch" id="auto-scan" data-do="auto">Auto scan<span class="switch"></span></button>
      <button role="switch" id="batch-mode" data-do="batch-toggle">Batch<span class="switch"></span></button>
    </div>
    <div class="camera-bottom">
    <button hidden id="batch-review" data-do="batch-review" aria-live="polite"></button>
    <div class="scan-actions">${primary('capture','Capture now','Camera')}
    <button data-do="photo" class="secondary">${icon('Images',20)}Choose photo</button></div>
    <button class="link center" id="scan-links" data-do="find">Search manually</button>
    <small id="draft-state" role="status"></small></div></div>`,{kind:'scanner'});
  const view=$('#viewfinder');
  const shutter=sheet.querySelector('[data-do="capture"]');
  shutter.disabled=true;
  // A tap can land just as automatic capture finishes. Ignore that tap
  // or a double tap without delaying automatic scans of the next card.
  let tapAfter=0;
  $('#tap-capture').addEventListener('click',()=>{
    if(shutter.disabled||performance.now()<tapAfter||!cameraReady())return;
    tapAfter=performance.now()+350;
    shutter.click();
  });
  setMode();
  Scanner.start(view.querySelector('video'),{
    mode:state.scanMode||'holder',auto:state.autoScan!==false,status:scanStatus,
    batch:Batch.enabled(),language:scanLanguage(),canCapture:cameraReady,
    onCapture:image=>{
      if(!view.isConnected)return;
      tapAfter=performance.now()+350;
      captured(image);
    }
  }).then(()=>{
    if (!view.isConnected) return;
    view.querySelector('p').remove();
    view.classList.add('live');
    cameraPreferences();
  }).catch(error=>{
    if(!view.isConnected) return;
    Scanner.stop();
    view.className='unavailable';
    const denied=error?.name==='NotAllowedError';
    view.innerHTML=icon('Camera',32)+'<p class="camera-help">'+(denied?'Camera access is off. In Safari, tap Page Menu → Website Settings → Camera → Allow, then try again.':'Camera unavailable. Close other camera apps or choose a photo.')+'</p><button class="link" data-do="retry-camera">Try camera again</button>';
    shutter.remove();
    sheet.querySelector('.scan-toggles').hidden=true;
    $('#scan-status').remove();
    sheet.querySelector('.segmented').remove();
  });
}
async function readCard(source,input) {
  const current=overlay={source};
  openSheet(`<div class="reading">${icon('ScanLine',48)}<h2>Reading card…</h2><p>Looking for the name and number</p><button class="link" data-do="close">Cancel</button></div>`);
  try {
    let matches,checked=false,language;
    if(bridge){
      const text=await bridge.postMessage({action:source,resume:Batch.hasItems()?'yes':'no'});
      if (current!==overlay) return;
      if (Array.isArray(text)) {Batch.native(text);return;}
      if (text===null) {if(Batch.hasItems())Batch.review();else closeSheet();return;}
      matches=Stack.recognize(text).slice(0,120);
    }else{
      ({matches,checked,language}=await Scanner.identify(input,()=>current===overlay));
      if(current!==overlay)return;
    }
    if(matches.length&&bridge)ScanSound.play();
    if(route.page==='results') back();
    const pair=source==='capture'&&input?.wideTray&&language==='en'?Scanner.lesson(input):null;
    const example=pair?{source:crypto.randomUUID(),pair}:null;
    let finish;
    if(language==='en'&&checked&&input?.tight&&CardFinish.enabled&&matches[0]&&Stamps.choices(matches[0].id).length){
      const evidence=CardFinish.inspect(input,matches[0],true);
      const pick=CardFinish.decide(matches[0].id,priceFor(matches[0].id),evidence);
      if(pick.variant!=='unknown')finish=pick.variant;
    }
    navigate({page:'results',language:input?.language==='auto'?undefined:input?.language,ids:matches.map(c=>c.id),example,finish});
    if(checked&&matches.length){
      const verdict=Binder.tracker(state.entries).record({id:matches[0].id,variant:finish,confirmed:true,qty:1});
      flashMatch($('#page'),verdict.fresh);
    }
    else if(matches.length&&!bridge)flashScan($('#page'),false);
    if (matches.length) refresh([matches[0].id],false);
  } catch {
    if (current!==overlay) return;
    openSheet(titlebar('Scan a card')+`<div class="scanbody">${empty('Couldn’t read this card',bridge?'Allow camera access in Settings or try a photo.':'Use a clear card photo in the local preview.','Camera','scan','Retry camera')}
      <button data-do="photo" class="secondary">Choose photo</button><button class="link center" data-do="find">Search manually</button></div>`);
  }
}
document.addEventListener('click',event=>{
  const b=event.target.closest('[data-do]');
  if (!b) return;
  const {do:action,id,edit}=b.dataset;
  if (action.startsWith('tab-')) return tabTo(action.slice(4));
  if (action.startsWith('binder-')) return MyBinders.action(action,id);
  switch(action) {
    case 'owned-cards':filter='all';navigate({page:'collection',tab:'sets'});break;
    case 'back':back();break;
    case 'close':dismissDetail();break;
    case 'settings':settings();break;
    case 'foil-toggle':CardFinish.toggle();settings();break;
    case 'sound':ScanSound.toggle();settings();break;
    case 'learn-settings':showLearning();break;
    case 'learn-toggle':showLearning(!HolderLearning.toggle());break;
    case 'learn-forget':showLearning(!HolderLearning.forget(id));break;
    case 'learn-clear':
      openSheet(titlebar('Clear holder corrections?')+`<div class="options"><p>This removes all learned examples for this account on this device. Your collection and drafts stay unchanged.</p>
        <button class="danger" data-do="learn-confirm">Clear examples</button><button data-do="learn-settings">Keep examples</button></div>`);break;
    case 'learn-confirm':showLearning(!HolderLearning.clear());break;
    case 'retry-camera':scan(true);break;
    case 'import':ImportSheet.start();break;
    case 'missing-export':exportMissing();break;
    case 'export':exportCSV();break;
    case 'find':navigate({page:'search',language:$('#viewfinder')&&scanLanguage()!=='auto'?scanLanguage():undefined});$('#query').focus();break;
    case 'search-mode':
      if(!!route.artist!==(id==='1')){
        Object.assign(route,{artist:id==='1',exactArtist:false,q:'',limit:48});
        render();
      }
      $('#query').focus();break;
    case 'artist':{
      const open=()=>navigate({page:'search',artist:true,exactArtist:true,q:id,language:route.artist?route.language:undefined,order:route.order});
      if(sheet.open)leaveEntry(open);else open();
      break;
    }
    case 'scan':scan();break;
    case 'scan-set':if(Batch.hasItems())Batch.review();else scan(true,id);break;
    case 'clear-hint':scanHint=null;sheet.querySelector('.bar').outerHTML=scannerHeader();setMode();break;
    case 'photo':if(bridge)readCard('photo');else $('#upload').click();break;
    case 'mode':state.scanMode=id;cameraPreferences();save();break;
    case 'auto':state.autoScan=state.autoScan===false;cameraPreferences();save();break;
    case 'capture':{
      const image=Scanner.capture();
      captured(image);
      break;
    }
    case 'spotlight':navigate({page:'spotlight'});refresh(spotlight,false);break;
    case 'set':leaveEntry(()=>navigate({page:'set',id}));break;
    case 'subset':route.subset=id;route.limit=48;render();break;
    case 'layout':rows=!rows;renderContents();break;
    case 'more':route.limit=(route.limit||48)+96;renderContents();break;
    case 'card':detail(id,edit);break;
    case 'step-card':stepCard(+id);break;
    case 'variant-price':selectVariant(id);break;
    case 'copy-more':case 'copy-less':adjustCopy(id,action==='copy-more'?1:-1);break;
    case 'zoom':
      overlay.expanded=sheet.classList.toggle('expanded');
      labelViewer();
      break;
    case 'flip':flipViewer();break;
    case 'retry-price':if(!overlay.loading){overlay.retry=true;updateDetail(overlay);}break;
    case 'hide':state.hidden=!state.hidden;save();renderKeepingScroll();if(sheet.open)settings();break;
    case 'sort':showSort();break;
    case 'group':grouped=!grouped;showSort();renderContents();break;
    case 'order':sort=id;closeSheet();renderContents();break;
    case 'plus':case 'minus':{
      const n=overlay.copies[id].qty||0;
      setQuantity(id,Math.max(0,Math.min(Binder.maxQty,n+(action==='plus'?1:-1))));
      break;
    }
    case 'save':saveEntry();break;
    case 'refresh':closeSheet();refresh([...new Set([...state.entries.map(e=>e.id),...state.wishlist])]);break;
    case 'heart':{
      const had=state.wishlist.includes(id);
      state.wishlist=had?state.wishlist.filter(x=>x!==id):[id,...state.wishlist];
      save();renderKeepingScroll();
      if (sheet.open) b.outerHTML=heart(id);
      if (!had&&!state.prices[id]?.checked&&!seedPrices[id]&&!byID.get(id)?.snapshot) fetchPrice(id).then(()=>{save();renderKeepingScroll();}).catch(()=>{});
      if (!sheet.open) notify(had?'Removed from wishlist':'Added to wishlist');
      break;
    }
  }
});
document.addEventListener('input',event=>{
  if(event.target.matches('[data-qty]')&&overlay)setQuantity(event.target.dataset.qty,event.target.valueAsNumber);
  if(event.target.id==='query') {
    route.q=event.target.value; route.limit=48;route.exactArtist=false;renderContents();
  }
});
document.addEventListener('change',event=>{
  const el=event.target;
  if(el.matches('[data-condition]')&&overlay)return setCondition(el.dataset.condition,el.value);
  switch(el.id) {
    case 'search-order':route.order=el.value;route.limit=48;renderContents();break;
    case 'card-language':route.language=el.value;route.limit=48;render();break;
    case 'set-language':route.language=el.value;route.limit=48;renderContents();break;
    case 'era':route.era=el.value;renderContents();break;
    case 'filter':filter=el.value;renderContents();break;
    case 'scan-language':scanHint=null;setMode();break;
    case 'set-code':
      scanHint=el.value?Regional.lookup(scanLanguage(),el.value)?.id:null;
      break;
    case 'upload':
      if(el.files[0]){
        if(scanLanguage()!=='en')regionalPhoto(el.files[0]);
        else{Scanner.stop();readCard('photo',el.files[0]);}
        el.value='';
      }
      break;
  }
});
document.addEventListener('load',event=>{
  const img=event.target;
  if(img.tagName==='IMG'&&img.parentElement?.classList.contains('art')){
    img.classList.toggle('sideways',img.naturalWidth>img.naturalHeight);
  }
},true);
document.addEventListener('error',event=>{
  const img=event.target;
  if(img.tagName!=='IMG')return;
  if(img.dataset.base&&img.getAttribute('src')!==img.dataset.base&&img.closest('.enlarge')&&overlay){
    img.dataset.failed=img.getAttribute('src');
    const {id,variant,copies}=overlay;
    paintFinish(byID.get(id),variant,copies.find(e=>e.variant===variant).title,priceFor(id));
    return;
  }
  if(img.dataset.backup){
    const [next,...rest]=img.dataset.backup.split(' ');
    img.dataset.backup=rest.join(' ');
    if(img.dataset.base)img.dataset.base=next;
    img.src=next;
    return;
  }
  if(img.closest('.enlarge')&&$('#finish-preview'))$('#finish-preview').textContent='Image unavailable';
  img.remove();
},true);
function dismissDetail(){
  if(sheet.classList.contains('import-sheet'))return ImportSheet.dismiss();
  if(sheet.classList.contains('edit-prompt'))return showDetail();
  if(sheet.classList.contains('detail'))return leaveEntry(closeSheet);
  Batch.dismiss();
}
function labelViewer(){
  const button=sheet.querySelector('.enlarge');
  if(!button)return;
  const back=button.classList.contains('back-up');
  const name=back?'card back':button.querySelector('.art img')?.alt||'card';
  button.setAttribute('aria-expanded',String(!!overlay.expanded));
  button.setAttribute('aria-label',(overlay.expanded?'Shrink ':'Enlarge ')+name);
  const flip=sheet.querySelector('.flip');
  flip.textContent=back?'Front':'Flip';
  flip.setAttribute('aria-pressed',String(back));
  flip.setAttribute('aria-label',back?'Show card front':'Show card back');
}
// Switch the visible surface exactly at edge-on. Some WebKit compositors
// flatten the two faces of a transformed image inside a button.
function turnTo(button,angle,tilt=0,scale=1){
  const halfTurns=Math.round(angle/180);
  button.classList.toggle('back-up',halfTurns%2!==0);
  button.querySelector('.turn-card').style.transform='rotateX('+tilt+'deg) rotateY('+(angle-halfTurns*180)+'deg) scale('+scale+')';
  button.viewAngle=angle;
}
function flipViewer(angle){
  const button=sheet.querySelector('.enlarge');
  if(!button)return;
  const prior=Number(button.dataset.angle||0),start=button.viewAngle||0;
  const end=angle??(prior%360?prior-180:prior+180);
  button.dataset.angle=end;
  button.classList.remove('turning');
  cancelAnimationFrame(button.motion);
  const began=performance.now();
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:Math.min(330,Math.abs(end-start)*2);
  function rotate(now){
    if(!button.isConnected)return;
    const t=duration?Math.max(0,Math.min(1,(now-began)/duration)):1;
    turnTo(button,start+(end-start)*(.5-.5*Math.cos(Math.PI*t)));
    if(t<1)button.motion=requestAnimationFrame(rotate);
    else labelViewer();
  }
  rotate(began);
}
// A swipe starts moving immediately. A stationary press reserves the
// horizontal gesture for the card itself, even when it turns edge-on.
let swipe,turn,ignoreTapUntil=0;
function finishTurn(cancel=false){
  const t=turn;
  if(!t)return;
  clearTimeout(t.timer);
  turn=null;
  if(t.button.isConnected&&t.held){
    swipe=null;
    ignoreTapUntil=performance.now()+500;
    flipViewer(cancel?t.start:Math.abs(t.dx)<8?t.start+180:Math.round(t.angle/180)*180);
  }
}
sheet.addEventListener('pointerdown',e=>{
  finishTurn(true);
  const button=e.target.closest('.enlarge');
  if(!button||!e.isPrimary||e.button!==0)return;
  ignoreTapUntil=0;
  const start=Number(button.dataset.angle||0);
  const t=turn={button,id:e.pointerId,x:e.clientX,y:e.clientY,start,angle:start,dx:0,dy:0};
  button.setPointerCapture?.(e.pointerId);
  t.timer=setTimeout(()=>{
    if(!button.isConnected||turn!==t)return;
    swipe=null;t.held=true;
    button.classList.add('turning');
    cancelAnimationFrame(button.motion);
    turnTo(button,start+14,0,.97);
  },320);
});
sheet.addEventListener('pointermove',e=>{
  const t=turn;
  if(!t||t.id!==e.pointerId)return;
  t.dx=e.clientX-t.x;t.dy=e.clientY-t.y;
  if(!t.held){
    if(Math.hypot(t.dx,t.dy)>9)clearTimeout(t.timer);
    return;
  }
  t.angle=t.start+Math.max(-360,Math.min(360,280*t.dx/t.button.clientWidth));
  const tilt=Math.max(-22,Math.min(22,-t.dy*.28));
  turnTo(t.button,t.angle,tilt,.97);
});
sheet.addEventListener('pointerup',e=>{
  const t=turn;
  if(!t||t.id!==e.pointerId)return;
  finishTurn();
  if(!t.held&&e.pointerType!=='touch'&&Math.abs(t.dx)>=49&&Math.abs(t.dx)>Math.abs(t.dy)*1.45){
    ignoreTapUntil=performance.now()+500;
    stepCard(t.dx<0?1:-1);
  }
});
for(const name of ['pointercancel','lostpointercapture'])sheet.addEventListener(name,e=>{
  if(turn?.id===e.pointerId)finishTurn(true);
});
sheet.addEventListener('contextmenu',e=>{if(e.target.closest('.enlarge'))e.preventDefault();});
sheet.addEventListener('click',e=>{
  if(e.detail&&performance.now()<ignoreTapUntil&&e.target.closest('.enlarge')){
    e.preventDefault();e.stopPropagation();
  }
},true);
sheet.addEventListener('touchstart',e=>{
  swipe=null;
  if(!sheet.classList.contains('detail')||e.touches.length!==1||e.target.closest('.plot,select,input,.variants,.flip'))return;
  const t=e.touches[0];swipe={x:t.clientX,y:t.clientY,card:overlay};
},{passive:true});
sheet.addEventListener('touchcancel',()=>swipe=null);
sheet.addEventListener('touchend',e=>{
  const start=swipe;swipe=null;
  if(!start||start.card!==overlay||e.touches.length||!e.changedTouches.length)return;
  const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;
  if(Math.abs(dx)<49||Math.abs(dx)<Math.abs(dy)*1.45)return;
  if(e.cancelable)e.preventDefault();
  stepCard(dx<0?1:-1);
},{passive:false});
sheet.addEventListener('keydown',e=>{
  if(e.target.closest('input,select,.plot')||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  stepCard(e.key==='ArrowLeft'?-1:1);
});
sheet.addEventListener('cancel',e=>{e.preventDefault();dismissDetail();});
sheet.addEventListener('click',e=>{
  if(e.target===sheet) {
    const r=sheet.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismissDetail();
  }
});
Account.begin(start);
