'use strict';
// Pockets point at catalog IDs. Only the inventory defines what is owned.
globalThis.MyBinders=(()=>{
  const blank=()=>Array(9).fill(null);
  const books=()=>state.binders||[];
  const current=()=>books().find(b=>b.id===state.binderView?.id)||books()[0];
  const pageOf=b=>b&&b.id===state.binderView?.id?Math.max(0,Math.min(state.binderView.page||0,b.pages.length-1)):0;
  const fresh=name=>({id:crypto.randomUUID(),name,pages:[blank()]});
  const holdings=()=>{
    const qty=new Map();
    for(const e of state.entries)qty.set(e.id,(qty.get(e.id)||0)+e.qty);
    return qty;
  };
  let saving=false,slot=0,limit=36;
  function header(){
    return books().length?'<button class="link new-book" data-do="binder-new">'+icon('Plus',17)+' New binder</button>':'';
  }
  function status(n){
    return n?'Owned'+(n>1?' ×'+n:''):'Not owned';
  }
  function badgeFor(n,compact=false){
    return `<span class="pocket-state ${n?'in-vault':''}">${n?icon('Check',13):'<i></i>'}${compact&&n>9?'Owned':status(n)}</span>`;
  }
  function view(){
    const book=current(),page=pageOf(book),total=book?.pages.length||1;
    const pockets=book?.pages[page]||blank(),qty=holdings();
    const used=pockets.filter(Boolean).length,have=pockets.filter(id=>qty.get(id)>0).length;
    const name=book?`<button data-do="binder-list" class="book-choice" aria-label="Switch binder, ${esc(book.name)}"><strong>${esc(book.name)}</strong>${icon('ChevronDown',19)}</button>`:
      '<strong>My first binder</strong>';
    return `<section class="binder-view" aria-label="Card binder">
      <div class="book-head"><div>${name}
        <small>${used?`${have} of ${used} owned · ${9-used} empty`:'Tap a pocket to choose a card'}</small></div>
        ${book?round('binder-edit','Edit binder','Pencil'):'<button class="link save-book" data-do="binder-new">Save binder</button>'}
      </div>
      <div class="binder-page" aria-label="Page ${page+1} of ${total}">
        <div class="binding" aria-hidden="true"><i></i><i></i><i></i></div>
        ${pockets.map((id,i)=>{
          const card=byID.get(id),n=qty.get(id)||0;
          const label=card?[card.name,card.set.name,number(card),status(n)].join(', '):id?'Unavailable card':'Add a card';
          return `<button class="pocket ${id?'filled':''}" data-do="binder-slot" data-id="${i}" aria-label="Pocket ${i+1}, ${esc(label)}">
            ${card?cardImage(card)+badgeFor(n,true):id?'<span>Unavailable</span>':`<span class="slot-number">${i+1}</span><span class="slot-plus">${icon('Plus',21)}</span>`}
          </button>`;
        }).join('')}
      </div>
      <div class="book-pages">
        <button data-do="binder-prev" aria-label="Previous page" ${page===0?'disabled':''}>${icon('ChevronLeft',20)}</button>
        <span aria-live="polite">Page ${page+1} <small>of ${total}</small></span>
        <button data-do="binder-next" aria-label="Next page" ${page+1===total?'disabled':''}>${icon('ChevronRight',20)}</button>
        <button data-do="binder-add-page" class="link">${icon('Plus',17)} Add page</button>
      </div>
      <p class="note binder-help">${book?'Pages save automatically. ':''}Adding a card here won’t change your owned count.</p>
    </section>`;
  }
  function show(book,page){
    if(state.binderView?.id!==book?.id||state.binderView?.page!==page){
      state.binderView={id:book?.id,page};
      save();
    }
    closeSheet();
    render();
    window.scrollTo(0,0);
  }
  // Use the same serialized device writes as card edits. A failed write
  // leaves the previous layout in place and the editor open for a retry.
  async function commit(list,book,page){
    if(saving)return;
    saving=true;
    const view={id:book?.id,page};
    const task=writes.then(async()=>{
      if(readOnly||!Account.active)throw Error('Storage unavailable');
      await writeState({...state,binders:list,binderView:view});
      state.binders=list;
      state.binderView=view;
      Account.changed();
    });
    writes=task.catch(()=>{});
    try{
      await task;
      if(route.page==='binders')show(book,page);
    }catch{
      const warning='Couldn’t save the binder. Check device storage and try again.';
      if(sheet.open&&sheet.querySelector('.book-error'))sheet.querySelector('.book-error').textContent=warning;
      else notify(warning,true);
    }finally{saving=false;}
  }
  function store(book,page=0){
    const list=books().some(b=>b.id===book.id)?books().map(b=>b.id===book.id?book:b):[book,...books()];
    return commit(list,book,page);
  }
  function choose(){
    const qty=holdings();
    openSheet(titlebar('My Binders')+`<div class="book-dialog book-list">${books().map(b=>{
      const ids=b.pages.flat().filter(Boolean),cover=byID.get(ids[0]),selected=b===current();
      return `<button data-do="binder-select" data-id="${esc(b.id)}" aria-pressed="${selected}">
        ${cover?cardImage(cover):icon('Album',28)}
        <span><strong>${esc(b.name)}</strong><small>${count(b.pages.length,'page')} · ${ids.filter(id=>qty.get(id)>0).length} of ${ids.length} owned</small></span>
        ${selected?icon('Check',20):icon('ChevronRight',18)}</button>`;
    }).join('')}${primary('binder-new','New binder','Plus')}</div>`);
  }
  const error='<p class="book-error" role="alert"></p>';
  function edit(book){
    const title=book?'Edit binder':'New binder';
    openSheet(titlebar(title)+`<form id="book-form" class="book-dialog">
      <label>Binder name<input id="book-name" type="text" autocomplete="off" maxlength="64" required placeholder="e.g. Favorite Pokémon" value="${esc(book?.name||'')}"></label>
      ${error}<button type="submit" class="primary">Save binder</button>
      ${book?.pages.length>1?`<button type="button" class="book-danger" data-do="binder-drop-page">Delete page ${pageOf(book)+1}</button>`:''}
      ${book?'<button type="button" class="book-danger" data-do="binder-drop">Delete binder</button>':''}
    </form>`);
    const input=$('#book-name');
    input.focus();input.select();
    $('#book-form').onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if(!name){sheet.querySelector('.book-error').textContent='Enter a name for this binder.';return;}
      store(book?{...book,name}:fresh(name),pageOf(book));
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
  function pocket(i){
    slot=i;
    const book=current(),id=book?.pages[pageOf(book)][i];
    if(!id)return picker();
    const card=byID.get(id);
    openSheet(titlebar('Pocket '+(i+1))+`<div class="book-dialog">
      ${card?`<div class="pocket-detail">${cardImage(card,true)}<div><h2>${esc(card.name)}</h2>
        <small>${esc(card.set.name)} · ${number(card)}</small>${badgeFor(owned(id))}</div></div>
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
        ${cardImage(c)}<span><strong>${esc(c.name)}</strong><small>${esc(c.set.name)} · ${number(c)}</small>${q&&c.illustrator?'<small>'+esc(c.illustrator)+'</small>':''}${badgeFor(qty.get(c.id))}</span>
        ${icon('Plus',20)}</button>`).join('')+
      (pool.length>limit?'<button data-do="binder-more" class="secondary">Show more cards</button>':'')+
      (pool.length?'':'<p class="note">No cards found. Try another search or change the filters.</p>');
    if(limit===36)root.scrollTop=0;
  }
  function action(action,id){
    if(saving||route.page!=='binders')return;
    const book=current(),page=pageOf(book);
    switch(action){
      case 'binder-new':return edit();
      case 'binder-edit':return edit(book);
      case 'binder-list':return choose();
      case 'binder-select':return show(books().find(b=>b.id===id),0);
      case 'binder-prev':if(page>0)show(book,page-1);return;
      case 'binder-next':if(page+1<book?.pages.length)show(book,page+1);return;
      case 'binder-add-page':{
        const b=book||fresh('My first binder');
        return store({...b,pages:[...b.pages,blank()]},b.pages.length);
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
      case 'binder-detail':return detail(book.pages[page][slot]);
      case 'binder-place':if(byID.has(id))return place(id);return;
      case 'binder-more':limit+=36;return results();
      case 'binder-owned':{
        const b=sheet.querySelector('[data-do=binder-owned]');
        b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
        limit=36;return results();
      }
    }
  }
  return {header,view,action};
})();
