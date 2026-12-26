'use strict';
// Camera jobs are independent of the current sheet. Keep a small thumbnail
// until the user saves or discards. Never put photos into collection storage.
globalThis.Batch=(()=>{
  const sheet=document.querySelector('#sheet');
  const items=[];
  let serial=0,busy=false,editing,reviewY=0;
  const enabled=()=>items.length>0 || state.batchScan!==false;
  const waiting=()=>items.filter(x=>x.pending).length;
  const hasRoom=()=>waiting()<8;
  const current=item=>items.includes(item);
  const variantOf=item=>item.variant || (priceFor(item.id)?preferred(priceFor(item.id)):'auto');
  const qty=()=>items.reduce((n,e)=>n+e.qty,0);
  function preview(image) {
    const small=document.createElement('canvas');
    small.width=225;small.height=Math.round(image.height*225/image.width);
    small.getContext('2d').drawImage(image,0,0,small.width,small.height);
    const data=small.toDataURL('image/jpeg',.84);
    small.width=small.height=0;
    return data;
  }
  function controls(){
    const btn=$('#batch-review');
    if(!btn) return;
    const last=items.at(-1);
    btn.hidden=!last;
    if(last) {
      const n=waiting();
      btn.innerHTML=`<img src="${last.thumb}" alt=""><span>${count(items.length,'scan')}<small>${n?n+' processing':last.id?esc(byID.get(last.id).name):'Match needed'}</small></span>
      <b>Review ${icon('ChevronRight',17)}</b>`;
    }
    const toggle=$('#batch-mode');
    toggle.disabled=!!last;
    toggle.setAttribute('aria-checked',String(enabled()));
    toggle.querySelector('.switch').classList.toggle('active',enabled());
    const capture=sheet.querySelector('[data-do=capture]');
    if(capture && $('#viewfinder video')?.videoWidth) capture.disabled=!hasRoom();
    sheet.classList.toggle('has-batch',!!last);
    const links=$('#scan-links');
    if(links) links.hidden=!!last;
  }
  function update(item) {
    if(!current(item))return;
    controls();
    const row=$('#scan-'+item.key);
    if(row) row.outerHTML=reviewRow(item);
    footer();
  }
  function requestPrice(item) {
    const id=item.id;
    if(!id || Date.now()-(state.prices[id]?.checked||0)<6*3600000)return;
    item.pricing=true;
    fetchPrice(id).catch(()=>{}).finally(()=>{
      if(!current(item)||id!==item.id)return;
      item.pricing=false;
      update(item);
    });
  }
  function create(thumb) {
    const item={key:++serial,thumb,pending:true,condition:conditions[0],qty:1};
    items.push(item);
    controls();
    return item;
  }
  function resolved(item,matches,confirmed) {
    if(!current(item))return;
    item.pending=false;
    item.candidates=matches.map(c=>c.id);
    item.id=item.candidates[0];
    item.confirmed=confirmed;
    requestPrice(item);
    update(item);
  }
  async function capture(image) {
    if(!image || !hasRoom())return;
    const item=create(preview(image));
    try {
      const text=await Scanner.read(image,()=>current(item));
      if(!current(item)) return;
      const matches=Stack.recognize(text).slice(0,120);
      const checked=await Scanner.comparePrintings(image,matches,text);
      resolved(item,matches,checked);
    } catch {resolved(item,[],false);}
    finally {image.width=image.height=0;}
  }
  function native(results) {
    for(const {thumb,text} of results) {
      const matches=Stack.recognize(text).slice(0,120);
      resolved(create('data:image/jpeg;base64,'+thumb),matches,false);
    }
    if(items.length)review();
    else closeSheet();
  }
  function reviewRow(item) {
    const {key,id,thumb,pending,condition,qty}=item;
    const c=byID.get(id),q=priceFor(id),k=variantOf(item);
    const p=q?.variants[k],variants=printingOptions(q,k,k==='auto'?'Auto':item.title);
    const meta=c?esc(c.set.name)+' · '+esc(number(c)):pending?'You can keep scanning':'Search by name or number';
    const action=pending?'':`data-do="batch-match" data-id="${key}"`;
    return `<article class="batch-row" id="scan-${key}" data-key="${key}">
      <div class="row"><button ${action} class="batch-match" ${pending?'disabled':''}>
        <img class="shot" src="${thumb}" alt="Your scan">
        ${c?cardImage(c):''}
        <span class="batch-info"><strong>${c?esc(c.name):pending?'Reading card…':'Find a match'}</strong>
        <small>${meta}</small>
        ${!pending?`<span class="link">${c?(item.confirmed?'Change match':'Check match'):'Search'} ${icon('ChevronRight',13)}</span>`:''}</span>
      </button>
      <div class="batch-side"><button class="round plain" data-do="batch-remove" data-id="${key}" aria-label="Remove scan">${icon('Trash2',18)}</button>
      <b>${p?.market!=null?money(p.market*qty):item.pricing?'…':'—'}</b></div></div>
      ${c?`<div class="batch-fields">
        <select aria-label="Printing" data-field="variant">${Object.entries(variants).map(([v,o])=>`<option value="${esc(v)}" ${v===k?'selected':''}>${esc(o.title)}</option>`).join('')}</select>
        <select aria-label="Condition" data-field="condition">${conditions.map(s=>`<option ${s===condition?'selected':''}>${s}</option>`).join('')}</select>
        <div class="stepper"><button data-id="${key}" data-do="batch-minus" aria-label="Decrease quantity" ${qty===1?'disabled':''}>${icon('Minus',15)}</button>
        <output>${qty}</output><button data-id="${key}" data-do="batch-plus" aria-label="Increase quantity">${icon('Plus',15)}</button></div>
      </div>`:''}</article>`;
  }
  function footer() {
    const target=$('#batch-footer');
    if(!target || busy)return;
    const loading=waiting(),unresolved=items.filter(i=>!i.id&&!i.pending).length;
    let amount=0,priced=0;
    for(const i of items){
      const value=quoteFor(i.id,variantOf(i))?.market;
      if(value!=null){priced+=i.qty;amount+=value*i.qty;}
    }
    const status=readOnly?'Collection storage unavailable':loading?'Reading '+count(loading,'scan')+'…':unresolved?'Match or remove '+count(unresolved,'scan'):
      (priced?money(amount)+' market value':'No prices yet')+(priced<qty()?' · '+(qty()-priced)+' unpriced':'');
    target.innerHTML=`<p role="status">${status}</p>`+primary('batch-save','Add '+count(qty(),'card')+' to collection','Layers3');
    target.querySelector('button').disabled=!!(readOnly||loading||unresolved||!items.length);
  }
  function review(y=0) {
    Scanner.stop();
    editing=null;
    if(!items.length) {closeSheet();return;}
    openSheet(titlebar('Review batch')+`<div class="batch-body">
      <div class="row batch-tools"><button class="link" data-do="batch-more">${icon('ScanLine',17)}Scan more</button>
        <button class="link" data-do="batch-clear">Discard batch</button></div>
      <small>Compare each scan with its match. Check the set, number and printing before adding.</small>
      <div id="batch-list">${items.map(reviewRow).join('')}</div></div>
      <div class="savebar" id="batch-footer"></div>`,{kind:'batch-sheet'});
    footer();
    sheet.scrollTop=y;
  }
  function choices() {
    const query=$('#batch-query').value.trim();
    const list=query?search(query):editing.candidates.map(id=>byID.get(id));
    $('#batch-options').innerHTML=list.slice(0,60).map(c=>`<button data-do="batch-pick" data-id="${esc(c.id)}">
      ${cardImage(c)}<span>${esc(c.name)}<small>${esc(c.set.name)} · ${esc(number(c))}</small></span>${check(c.id===editing.id)}
      </button>`).join('')||`<p class="note">${query?'No matches. Try another number or name.':'Search the catalog for this card.'}</p>`;
  }
  function change(item) {
    reviewY=sheet.scrollTop;
    editing=item;
    openSheet(`<div class="bar">${round('batch-back','Back to batch','ChevronLeft')}<h2>Choose match</h2></div>
      <div class="batch-body"><img class="compare-shot" src="${item.thumb}" alt="Your scan">
      <label class="search">${icon('Search',19)}<input type="search" id="batch-query" placeholder="Card name or number" autocomplete="off"></label>
      <div id="batch-options"></div></div>`,{kind:'batch-choices'});
    choices();
  }
  async function commit(){
    if(busy || !items.length || items.some(i=>!i.id || i.pending) || readOnly)return;
    busy=true;
    const total=qty();
    const target=$('#batch-footer');
    target.innerHTML='<p role="status">Saving cards…</p>';
    sheet.inert=true;
    try {
      await persistBatch(items.map(i=>{
        const variant=variantOf(i);
        return {id:i.id,variant,condition:i.condition,qty:i.qty,added:Date.now(),
          title:variant==='auto'?'Auto · awaiting price':quoteFor(i.id,variant)?.title||i.title||Stack.label(variant)};
      }));
      items.length=0;
    } catch {
      target.innerHTML='<p role="alert">Couldn’t save. Your batch is still here.</p>'+primary('batch-save','Try again');
      return;
    } finally {busy=false;sheet.inert=false;}
    filter='all';
    tabTo('collection');
    notify(count(total,'card')+' added to collection');
    if(bridge)bridge.postMessage({action:'success'}).catch(()=>{});
  }
  function dismiss(){
    if(busy)return;
    if(editing){review(reviewY);return;}
    if($('#batch-discard') || ($('#viewfinder')&&items.length)) {review();return;}
    closeSheet();
    if(items.length)notify('Batch kept until you reload. Tap Scan to review.');
  }
  sheet.addEventListener('input',e=>{if(e.target.id==='batch-query') choices();});
  sheet.addEventListener('change',e=>{
    const field=e.target.dataset.field;
    if(!field)return;
    const item=items.find(x=>x.key===+e.target.closest('.batch-row').dataset.key);
    item[field]=e.target.value;
    if(field==='variant') item.title=e.target.selectedOptions[0].text;
    update(item);
  });
  sheet.addEventListener('click',e=>{
    const b=e.target.closest('[data-do^="batch-"]');
    if(!b || busy)return;
    const {do:action,id}=b.dataset;
    const item=items.find(x=>x.key===+id);
    switch(action) {
      case 'batch-toggle':state.batchScan=!enabled();cameraPreferences();save();break;
      case 'batch-review':case 'batch-keep':review();break;
      case 'batch-more':scan(true);break;
      case 'batch-save':commit();break;
      case 'batch-clear':
        openSheet(titlebar('Discard this batch?')+`<div id="batch-discard" class="options">
          <p>This removes ${count(items.length,'unsaved scan')}. Your collection stays unchanged.</p>
          <button class="danger" data-do="batch-confirm">Discard batch</button><button data-do="batch-keep">Keep reviewing</button></div>`);break;
      case 'batch-confirm':items.length=0;closeSheet();break;
      case 'batch-remove':
        items.splice(items.indexOf(item),1);
        if(!items.length){closeSheet();break;}
        $('#scan-'+id).remove();footer();break;
      case 'batch-match':change(item);break;
      case 'batch-back':review(reviewY);break;
      case 'batch-pick':
        if(editing.id!==id) {
          editing.id=id;
          editing.variant=editing.title=undefined;
          if(!editing.candidates.includes(id))editing.candidates.unshift(id);
          editing.pricing=false;
          requestPrice(editing);
        }
        editing.confirmed=true;
        review(reviewY);break;
      case 'batch-plus':item.qty++;update(item);break;
      case 'batch-minus':item.qty=Math.max(1,item.qty-1);update(item);break;
    }
  });
  return {enabled,controls,hasRoom,capture,native,review,dismiss,hasItems:()=>items.length>0};
})();
