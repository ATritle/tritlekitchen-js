'use strict';
// Pockets point at catalog IDs. Only the inventory defines what is owned.
globalThis.MyBinders=(()=>{
  const themes={sapphire:'Sapphire',ember:'Ember',jade:'Jade',orchid:'Orchid',graphite:'Graphite',gold:'Gold'};
  const themeOf=b=>Object.hasOwn(themes,b?.theme)?b.theme:'sapphire';
  const blank=(size=9)=>Array(size).fill(null);
  const idOf=p=>p?.id||p;
  const titleOf=p=>p?.variant?(Binder.options(p.id)[p.variant]?.title||Stack.label(p.variant)):'';
  const quantity=(held,p)=>held.qty(idOf(p),p?.variant);
  // Freeze the ordered slots on creation so later catalog edits cannot move cards.
  function layout(set,mode,size){
    const pages=[blank(size)];
    let pos=0;
    function place(p){
      if(pos===size){pages.push(blank(size));pos=0;}
      pages.at(-1)[pos++]=p;
    }
    if(set&&mode!=='blank')for(const c of set.cards){
      const keys=mode==='master'?Object.keys(Binder.plan(c)):[];
      if(!keys.length)place(c.id);
      else for(const variant of keys)place(variant?{id:c.id,variant}:c.id);
    }
    return pages;
  }
  let cachedBooks,locations;
  function index(){
    if(cachedBooks===state.binders&&locations)return;
    locations=new Map();
    cachedBooks=state.binders;
    for(const b of books())b.pages.forEach((page,i)=>page.forEach((p,j)=>{
      if(!p)return;
      const key=idOf(p)+'/'+(p.variant||'');
      if(!locations.has(key))locations.set(key,[]);
      locations.get(key).push({book:b.name,page:i+1,pocket:j+1});
    }));
  }
  function find(id,variant){
    index();
    const exact=variant?locations.get(id+'/'+Prints.slot(id,variant)):null;
    return [...(exact||[]),...(locations.get(id+'/')||[])];
  }
  const locationText=l=>l.book+' · Page '+l.page+' · Pocket '+l.pocket;
  const books=()=>state.binders||[];
  const current=()=>books().find(b=>b.id===state.binderView?.id)||books()[0];
  const pageOf=b=>b&&b.id===state.binderView?.id?Math.max(0,Math.min(state.binderView.page||0,b.pages.length-1)):0;
  const fresh=(name,size=9,theme='sapphire',set,mode)=>({id:crypto.randomUUID(),name,size,theme,pages:layout(set,mode,size)});
  const holdings=()=>Binder.inventory(state.entries).cards;
  let saving=false,slot=0,limit=36;
  function header(){
    return books().length?'<button class="link new-book" data-do="binder-new" aria-label="New binder">'+icon('Plus',17)+' New<span> binder</span></button>':'';
  }
  function status(n){
    return n?'Owned'+(n>1?' ×'+n:''):'Not owned';
  }
  function badgeFor(n,compact=false){
    return `<span class="pocket-state ${n?'in-vault':''}">${n?icon('Check',13):'<i></i>'}${compact&&n>9?'Owned':status(n)}</span>`;
  }
  function view(){
    const book=current(),page=pageOf(book),total=book?.pages.length||1;
    const pockets=book?.pages[page]||blank(),held=Binder.inventory(state.entries),size=pockets.length;
    const columns=size===4?2:size===9?3:4;
    const used=pockets.filter(Boolean).length,have=pockets.filter(p=>quantity(held,p)>0).length;
    const name=book?`<button data-do="binder-list" class="book-choice" aria-label="Switch binder, ${esc(book.name)}"><strong>${esc(book.name)}</strong>${icon('ChevronDown',19)}</button>`:
      '<strong>My first binder</strong>';
    return `<section class="binder-view" aria-label="Card binder">
      <div class="book-head"><div>${name}
        <small>${used?`${have} of ${used} owned · ${size-used} empty`:'Tap a pocket to choose a card'}</small></div>
        ${book?round('binder-edit','Edit binder','Pencil'):'<button class="link save-book" data-do="binder-new">Save binder</button>'}
      </div>
      <div class="binder-stage">
        <button class="page-arrow" data-do="binder-prev" aria-label="Previous page" ${page===0?'disabled':''}>${icon('ChevronLeft',26)}</button>
        <div class="binder-page" role="group" data-theme="${themeOf(book)}" data-size="${size}" style="--cols:${columns}" aria-label="Page ${page+1} of ${total}">
          <div class="binding" aria-hidden="true"><i></i><i></i><i></i></div>
          ${pockets.map((p,i)=>{
            const id=idOf(p),card=byID.get(id),n=quantity(held,p),title=titleOf(p);
            const mark=title?'<span class="planned-mark">'+Binder.badges([{id,variant:p.variant,title}])+'</span>':'';
            const label=card?[card.name,card.set.name,number(card),title,status(n)].filter(Boolean).join(', '):id?'Unavailable card':'Add a card';
            return `<button class="pocket ${id?'filled':''}" data-do="binder-slot" data-id="${i}" aria-label="Pocket ${i+1}, ${esc(label)}">
              ${card?cardImage(card)+mark+badgeFor(n,true):id?'<span>Unavailable</span>':`<span class="slot-number">${i+1}</span><span class="slot-plus">${icon('Plus',21)}</span>`}
            </button>`;
          }).join('')}
        </div>
        <button class="page-arrow" data-do="binder-next" aria-label="Next page" ${page+1===total?'disabled':''}>${icon('ChevronRight',26)}</button>
      </div>
      <div class="book-pages">
        <label class="jump-page">Page ${page+1} <small>of ${total}</small>${total>1?icon('ChevronDown',14)+
          '<select id="jump-page" aria-label="Go to binder page">'+book.pages.map((_,i)=>`<option value="${i}" ${page===i?'selected':''}>Page ${i+1}</option>`).join('')+'</select>':''}</label>
        <button data-do="binder-add-page" class="link" title="Insert a blank page after page ${page+1}">${icon('Plus',17)} Add page</button>
      </div>
      <p class="note binder-help">${book?'Pages save automatically. ':''}Adding a card here won’t change your owned count.</p>
    </section>`;
  }
  // Start on the page itself, including a filled or empty pocket. A tap
  // still opens that pocket, and vertical motion stays with the browser.
  const root=document.getElementById('page');
  let swipe;
  root.addEventListener('touchstart',e=>{
    swipe=null;
    const page=e.target.closest('.binder-page');
    if(!page||saving||sheet.open||e.touches.length!==1)return;
    const t=e.touches[0];
    swipe={page,x:t.clientX,y:t.clientY,id:t.identifier};
  },{passive:true});
  root.addEventListener('touchcancel',()=>{swipe=null;},{passive:true});
  root.addEventListener('touchend',e=>{
    const start=swipe;
    swipe=null;
    if(!start||!start.page.isConnected||sheet.open||e.touches.length)return;
    const t=e.changedTouches[0];
    if(!t||t.identifier!==start.id)return;
    const dx=t.clientX-start.x,dy=t.clientY-start.y;
    if(Math.abs(dx)<42||Math.abs(dx)<Math.abs(dy)*1.5)return;
    if(e.cancelable)e.preventDefault();
    action(dx<0?'binder-next':'binder-prev');
  },{passive:false});
  document.addEventListener('change',e=>{
    if(e.target.id==='jump-page'&&!saving)turnTo(Number(e.target.value));
  });
  function turnTo(page){
    const book=current();
    if(!book?.pages[page])return;
    const direction=page>pageOf(book)?'next':'prev';
    const focus=document.activeElement?.closest('.page-arrow,#jump-page');
    show(book,page,true);
    root.querySelector('.binder-page').dataset.turn=direction;
    if(focus){
      const target=focus.id?null:root.querySelector('.page-arrow[data-do="'+focus.dataset.do+'"]:enabled');
      (target||root.querySelector('#jump-page'))?.focus({preventScroll:true});
    }
  }
  function show(book,page,keepScroll=false){
    if(state.binderView?.id!==book?.id||state.binderView?.page!==page){
      state.binderView={id:book?.id,page};
      save();
    }
    closeSheet();
    render();
    if(!keepScroll)window.scrollTo(0,0);
  }
  // Use the same serialized device writes as card edits. A failed write
  // leaves the previous layout in place and the editor open for a retry.
  async function commit(list,book,page){
    if(saving)return;
    saving=true;
    const view={id:book?.id,page};
    const task=writes.then(async()=>{
      if(readOnly||!Account.active)throw Error('Storage unavailable');
      if(!Account.fits(state.entries,list))throw Error('Capacity');
      await writeState({...state,binders:list,binderView:view});
      state.binders=list;
      state.binderView=view;
      Account.changed();
    });
    writes=task.catch(()=>{});
    try{
      await task;
      if(route.page==='binders')show(book,page);
      else if(route.page==='set')navigate({page:'binders',tab:'binders'});
    }catch(e){
      const warning=e.message==='Capacity'?'This layout exceeds account storage. Try a smaller set or fewer pages.':'Couldn’t save the binder. Check device storage and try again.';
      if(sheet.open&&sheet.querySelector('.book-error'))sheet.querySelector('.book-error').textContent=warning;
      else notify(warning,true);
    }finally{saving=false;}
  }
  function store(book,page=0){
    const list=books().some(b=>b.id===book.id)?books().map(b=>b.id===book.id?book:b):[book,...books()];
    return commit(list,book,page);
  }
  function choose(){
    const held=Binder.inventory(state.entries);
    openSheet(titlebar('My Binders')+`<div class="book-dialog book-list">${books().map(b=>{
      const ids=b.pages.flat().filter(Boolean),cover=byID.get(idOf(ids[0])),selected=b===current();
      return `<button data-do="binder-select" data-id="${esc(b.id)}" aria-pressed="${selected}">
        ${cover?cardImage(cover):icon('Album',28)}
        <span><strong><i class="theme-dot" data-theme="${themeOf(b)}"></i>${esc(b.name)}</strong><small>${b.size||9} pocket · ${count(b.pages.length,'page')} · ${ids.filter(p=>quantity(held,p)>0).length} of ${ids.length} owned</small></span>
        ${selected?icon('Check',20):icon('ChevronRight',18)}</button>`;
    }).join('')}${primary('binder-new','New binder','Plus')}</div>`);
  }
  const error='<p class="book-error" role="alert"></p>';
  function edit(book,preset){
    const title=book?'Edit binder':'New binder';
    const sizes=[4,9,12,16];
    const picks=(name,items,chosen)=>items.map(([key,label])=>`<label data-theme="${name==='theme'?key:''}">
      <input type="radio" name="${name}" value="${key}" ${chosen===key?'checked':''}>
      <span>${label}</span></label>`).join('');
    openSheet(titlebar(title)+`<form id="book-form" class="book-dialog">
      <label>Binder name<input id="book-name" type="text" autocomplete="off" maxlength="64" required placeholder="e.g. Favorite Pokémon" value="${esc(book?.name||preset?.name||'')}"></label>
      ${book?'':`<fieldset><legend>Pockets per page</legend>
        <div class="book-picks sizes">${picks('size',sizes.map((n,i)=>[n,n+'<small>'+['2 × 2','3 × 3','4 × 3','4 × 4'][i]+'</small>']),9)}</div></fieldset>`}
      <fieldset><legend>Color theme</legend><div class="book-picks colors">${picks('theme',Object.entries(themes),themeOf(book))}</div></fieldset>
      ${book?'':`<label>Layout<select id="book-mode">
        <option value="blank">Blank pages</option>
        <option value="number" ${preset?'selected':''}>One pocket per card number</option>
        <option value="master">One pocket per variant</option>
      </select></label><label id="book-source" hidden>Set<select id="book-set"></select></label>
      <p class="note" id="book-summary" role="status"></p>`}
      ${error}<button type="submit" class="primary">Save binder</button>
      ${book?.pages.length>1?`<button type="button" class="book-danger" data-do="binder-drop-page">Delete page ${pageOf(book)+1}</button>`:''}
      ${book?'<button type="button" class="book-danger" data-do="binder-drop">Delete binder</button>':''}
    </form>`);
    const input=$('#book-name'),form=$('#book-form');
    const size=()=>Number(form.elements.size.value);
    if(!book){
      const mode=$('#book-mode'),source=$('#book-set');
      let suggested=input.value;
      form.onchange=()=>{
        const blank=mode.value==='blank';
        $('#book-source').hidden=blank;
        if(!blank&&!source.options.length){
          source.innerHTML=sets.concat(Regional.sets).sort((a,b)=>a.name.localeCompare(b.name)).map(s=>
            `<option value="${esc(s.id)}">${esc(s.name)}${displayCode(s)?' · '+esc(displayCode(s)):''}</option>`).join('');
          if(preset)source.value=preset.id;
        }
        const set=blank?null:bySet.get(source.value);
        if(!input.value.trim()||input.value===suggested)input.value=suggested=(set?.name||'').slice(0,64);
        const pages=layout(set,mode.value,size());
        $('#book-summary').textContent=blank?'Choose cards from any set. Add pages anytime.':
          count(pages.length,'page')+' · '+count(pages.flat().filter(Boolean).length,'reserved pocket')+'. Your owned counts stay the same.';
      };
      form.onchange();
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim(),theme=form.elements.theme.value;
      if(!name){sheet.querySelector('.book-error').textContent='Enter a name for this binder.';return;}
      store(book?{...book,name,theme}:fresh(name,size(),theme,bySet.get($('#book-set').value),$('#book-mode').value),pageOf(book));
    };
  }
  function confirmDrop(pageOnly){
    const b=current(),i=pageOf(b);
    const label=pageOnly?'page '+(i+1):'binder';
    openSheet(titlebar('Delete '+label+'?')+`<div class="book-dialog">
      <p>${pageOnly?'This removes the current page from':'This removes all pages in'} <strong>${esc(b.name)}</strong>. Your owned cards stay in Sets.</p>
      ${error}<button class="primary destructive" data-do="${pageOnly?'binder-delete-page':'binder-delete'}">Delete ${label}</button>
      <button class="secondary" data-do="close">Cancel</button></div>`);
  }
  function pocketRef(c){
    return esc(c.set.name)+' · '+(c.language?esc(c.set.code)+' ':'')+number(c);
  }
  function pocket(i){
    slot=i;
    const book=current(),p=book?.pages[pageOf(book)][i],id=idOf(p);
    if(!id)return picker();
    const card=byID.get(id);
    openSheet(titlebar('Pocket '+(i+1))+`<div class="book-dialog">
      ${card?`<div class="pocket-detail">${cardImage(card,true)}<div><h2>${esc(card.name)}</h2>
        <small>${pocketRef(card)}</small>${p.variant?'<small>'+esc(titleOf(p))+'</small>':''}${badgeFor(quantity(Binder.inventory(state.entries),p))}</div></div>
        ${primary('binder-detail','View card details','Info')}`:''}
      ${error}<button class="secondary" data-do="binder-replace">${icon('RefreshCw',18)} Replace card</button>
      <button class="book-danger" data-do="binder-clear">Remove from binder</button></div>`);
  }
  function place(id){
    const book=current()||fresh('My first binder'),page=pageOf(book);
    const pages=book.pages.slice();
    pages[page]=pages[page].slice();
    pages[page][slot]=id;
    return store({...book,pages},page);
  }
  function picker(){
    limit=36;
    const options=sets.concat(Regional.sets).sort((a,b)=>a.name.localeCompare(b.name)).map(s=>
      `<option value="${esc(s.id)}">${esc(s.name)}${displayCode(s)?' · '+esc(displayCode(s)):''}</option>`);
    openSheet(titlebar('Choose a card')+`<div class="book-dialog pick-tools">
      <label class="search">${icon('Search',19)}<input type="search" id="pocket-query" autocomplete="off" autocapitalize="off" aria-label="Search cards" placeholder="Name, set, number or illustrator"></label>
      <div class="row"><label class="chip"><span id="pocket-set-label">All sets</span>${icon('ChevronDown',15)}
        <select id="pocket-set" aria-label="Choose a set"><option value="">All sets</option>${options.join('')}</select></label>
        <button class="chip" data-do="binder-owned" aria-pressed="false">${icon('Check',15)} Owned only</button></div>
      ${error}</div><div class="pick-results" id="pocket-results"></div>`,{kind:'book-picker'});
    $('#pocket-query').oninput=$('#pocket-set').onchange=()=>{limit=36;results();};
    results();
  }
  function results(){
    const q=$('#pocket-query').value.trim(),set=bySet.get($('#pocket-set').value);
    const qty=holdings(),only=sheet.querySelector('[data-do=binder-owned]').getAttribute('aria-pressed')==='true';
    $('#pocket-set-label').textContent=set?.name||'All sets';
    let pool=set?set.cards:Regional.pool();
    if(only)pool=pool.filter(c=>qty.has(c.id));
    if(q)pool=search(q,pool);
    else if(!set&&!only){
      const pinned=[...new Set([...state.entries.slice(-9).map(e=>e.id),...spotlight])].map(id=>byID.get(id)).filter(Boolean);
      pool=pinned.concat(pool.filter(c=>!pinned.includes(c)));
    }
    const root=$('#pocket-results');
    root.innerHTML=`<small class="pick-count" role="status">Pocket ${slot+1} · ${count(pool.length,'card')}</small>`+
      pool.slice(0,limit).map(c=>`<button data-do="binder-place" data-id="${esc(c.id)}">
        ${cardImage(c)}<span><strong>${esc(c.name)}</strong><small>${pocketRef(c)}</small>${q&&c.illustrator?'<small>'+esc(c.illustrator)+'</small>':''}${badgeFor(qty.get(c.id))}</span>
        ${icon('Plus',20)}</button>`).join('')+
      (pool.length>limit?'<button data-do="binder-more" class="secondary">Show more cards</button>':'')+
      (pool.length?'':'<p class="note">No cards found. Try another search or change the filters.</p>');
    if(limit===36)root.scrollTop=0;
  }
  function action(action,id){
    if(!saving&&action==='binder-plan'&&route.page==='set')return edit(null,bySet.get(route.id));
    if(saving||route.page!=='binders')return;
    const book=current(),page=pageOf(book);
    switch(action){
      case 'binder-new':return edit();
      case 'binder-edit':return edit(book);
      case 'binder-list':return choose();
      case 'binder-select':return show(books().find(b=>b.id===id),0);
      case 'binder-prev':return turnTo(page-1);
      case 'binder-next':return turnTo(page+1);
      case 'binder-add-page':{
        const b=book||fresh('My first binder');
        const pages=b.pages.slice(),next=page+1;
        pages.splice(next,0,blank(b.size));
        return store({...b,pages},next);
      }
      case 'binder-drop':case 'binder-drop-page':return confirmDrop(action==='binder-drop-page');
      case 'binder-delete-page':{
        if(book.pages.length===1)return;
        const pages=book.pages.filter((_,i)=>i!==page);
        return store({...book,pages},Math.min(page,pages.length-1));
      }
      case 'binder-delete':{
        const list=books().filter(b=>b!==book);
        return commit(list,list[0],0);
      }
      case 'binder-slot':return pocket(Number(id));
      case 'binder-replace':return picker();
      case 'binder-clear':return place(null);
      case 'binder-detail':{
        const p=book.pages[page][slot];
        return detail(idOf(p),null,false,p.variant);
      }
      case 'binder-place':if(byID.has(id))return place(id);return;
      case 'binder-more':limit+=36;return results();
      case 'binder-owned':{
        const b=sheet.querySelector('[data-do=binder-owned]');
        b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
        limit=36;return results();
      }
    }
  }
  return {header,view,action,index,find,locationText,layout};
})();
