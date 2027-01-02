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
  const emptyList=[];
  const books=()=>state.binders||emptyList;
  const current=()=>books().find(b=>b.id===state.binderView?.id)||books()[0];
  const pageOf=b=>b&&b.id===state.binderView?.id?Math.max(0,Math.min(state.binderView.page||0,b.pages.length-1)):0;
  const fresh=(name,size=9,theme='sapphire',set,mode)=>({id:crypto.randomUUID(),name,size,theme,pages:layout(set,mode,size)});
  const holdings=()=>Binder.inventory(state.entries).cards;
  let saving=false,slot=0,limit=36;
  let selection=null;
  function selected(){
    if(selection&&(selection.route!==route||selection.book!==current()||selection.page!==pageOf(selection.book)))selection=null;
    return selection?.slots;
  }
  function startSelection(index){
    const book=current(),page=pageOf(book);
    if(!book||saving||sheet.open||route.page!=='binders')return;
    selection={route,book,page,slots:new Set(index===undefined?[]:[index])};
    renderKeepingScroll();
  }
  function toggleSlot(i){
    const slots=selected();
    if(!slots||!selection.book.pages[selection.page][i])return;
    if(slots.has(i))slots.delete(i);else slots.add(i);
    updateSelection();
  }
  // Keep the same buttons, keyboard focus and artwork while selecting cards.
  function updateSelection(){
    const {slots}=selection,filled=root.querySelectorAll('.pocket.filled');
    for(const button of filled){
      const on=slots.has(Number(button.dataset.id));
      if(button.getAttribute('aria-pressed')===String(on))continue;
      button.setAttribute('aria-pressed',String(on));
      button.querySelector('.pocket-check').innerHTML=check(on);
    }
    root.querySelector('.selecting strong').textContent=slots.size+' selected';
    root.querySelector('[data-do=binder-select-all]').textContent=slots.size===filled.length?'Clear':'Select all';
    root.querySelector('[data-do=binder-move]').disabled=!slots.size;
  }
  function header(){
    if(selected())return '<button class="link new-book" data-do="binder-cancel">Cancel</button>';
    return books().length?'<button class="link new-book" data-do="binder-new" aria-label="New binder">'+icon('Plus',17)+' New<span> binder</span></button>':'';
  }
  function status(n){
    return n?'Owned'+(n>1?' ×'+n:''):'Not owned';
  }
  function badgeFor(n,compact=false){
    return `<span class="pocket-state ${n?'in-vault':''}">${n?icon('Check',13):'<i></i>'}${compact&&n>9?'Owned':status(n)}</span>`;
  }
  function view(page=pageOf(current())){
    const book=current(),total=book?.pages.length||1;
    const pockets=book?.pages[page]||blank(),held=Binder.inventory(state.entries),size=pockets.length;
    const columns=size===4?2:size===9?3:4;
    const used=pockets.filter(Boolean).length,have=pockets.filter(p=>quantity(held,p)>0).length;
    const slots=selected();
    const name=book?`<button data-do="binder-list" class="book-choice" aria-label="Switch binder, ${esc(book.name)}"><strong>${esc(book.name)}</strong>${icon('ChevronDown',19)}</button>`:
      '<strong>My first binder</strong>';
    const heading=slots?`<div class="book-head selecting">
        <div><strong aria-live="polite">${slots.size} selected</strong><small>Page ${page+1} of ${total}</small></div>
        <button class="link" data-do="binder-select-all">${slots.size===used?'Clear':'Select all'}</button>
        <button class="primary" data-do="binder-move" ${slots.size?'':'disabled'}>Move ${icon('ArrowRight',17)}</button>
      </div>`:`<div class="book-head"><div>${name}
        <small>${used?`${have} of ${used} owned · ${size-used} empty`:'Tap a pocket to choose a card'}</small></div>
        ${used?'<button class="link select-cards" data-do="binder-start">Select</button>':''}
        ${book?round('binder-edit','Edit binder','Pencil'):'<button class="link save-book" data-do="binder-new">Save binder</button>'}
      </div>`;
    return `<section class="binder-view" aria-label="Card binder">
      ${heading}
      <div class="binder-stage">
        <button class="page-arrow" data-do="binder-prev" aria-label="Previous page" ${slots||page===0?'disabled':''}>${icon('ChevronLeft',26)}</button>
        <div class="binder-page" role="group" data-theme="${themeOf(book)}" data-size="${size}" style="--cols:${columns}" aria-label="Page ${page+1} of ${total}">
          <div class="binding" aria-hidden="true"><i></i><i></i><i></i></div>
          ${pockets.map((p,i)=>{
            const id=idOf(p),card=byID.get(id),n=quantity(held,p),title=titleOf(p);
            const mark=title?'<span class="planned-mark">'+Binder.badges([{id,variant:p.variant,title}])+'</span>':'';
            const label=card?[card.name,card.set.name,number(card),title,status(n)].filter(Boolean).join(', '):id?'Unavailable card':'Add a card';
            const pressed=slots&&id?'aria-pressed="'+slots.has(i)+'"':slots?'disabled':'';
            return `<button class="pocket ${id?'filled':''}" data-do="binder-slot" data-id="${i}" ${pressed} aria-label="Pocket ${i+1}, ${esc(label)}">
              ${card?cardImage(card)+mark+badgeFor(n,true):id?'<span>Unavailable</span>':`<span class="slot-number">${i+1}</span><span class="slot-plus">${icon('Plus',21)}</span>`}
              ${slots&&id?'<span class="pocket-check">'+check(slots.has(i))+'</span>':''}
            </button>`;
          }).join('')}
        </div>
        <button class="page-arrow" data-do="binder-next" aria-label="Next page" ${slots||page+1===total?'disabled':''}>${icon('ChevronRight',26)}</button>
      </div>
      ${slots?'<p class="note binder-help select-help">Tap cards on this page, then tap Move.</p>':`<div class="book-pages">
        <label class="jump-page">Page ${page+1} <small>of ${total}</small>${total>1?icon('ChevronDown',14)+
          '<select id="jump-page" aria-label="Go to binder page">'+book.pages.map((_,i)=>`<option value="${i}" ${page===i?'selected':''}>Page ${i+1}</option>`).join('')+'</select>':''}</label>
        <button data-do="binder-add-page" class="link" title="Insert a blank page after page ${page+1}">${icon('Plus',17)} Add page</button>
      </div>
      <p class="note binder-help">${used?'Hold a card, then drag to move or swap. '+(total>1?'Hold at an edge to keep turning pages. ':'')+'Release without dragging to select.':'Adding a card here won’t change your owned count.'}</p>`}
    </section>`;
  }
  // Quick finger movements are page swipes or scrolling. After a brief
  // pause, movement drags the card. A stationary hold selects on release.
  const root=document.getElementById('page');
  let swipe,hold,heldUntil=0;
  function stopHold(keepPage=false){
    if(!hold)return;
    clearTimeout(hold.lift);
    clearTimeout(hold.select);
    clearEdge(hold);
    if(!keepPage&&hold.otherBoard&&hold.board.isConnected)previewPage(hold,hold.page);
    hold.board.removeEventListener('touchmove',touchMove);
    hold.pocket.classList.remove('lifted','held','drag-source');
    hold.target?.classList.remove('drop-target');
    hold.preview?.remove();
    if(hold.preview||hold.selecting)heldUntil=performance.now()+800;
    hold=null;
  }
  function beginHold(target,point,touch=false){
    stopHold();
    heldUntil=0;
    const pocket=target.closest('.pocket.filled');
    if(!pocket||saving||sheet.open||selected())return;
    const book=current(),board=pocket.closest('.binder-page'),page=pageOf(book);
    const h=hold={pocket,board,book,page,visible:page,from:Number(pocket.dataset.id),
      x:point.clientX,y:point.clientY,touch,id:touch?point.identifier:point.pointerId};
    if(touch){
      board.addEventListener('touchmove',touchMove,{passive:false});
      h.lift=setTimeout(()=>{h.ready=true;pocket.classList.add('lifted');},190);
    }
    h.select=setTimeout(()=>{
      if(!pocket.isConnected||saving||sheet.open)return stopHold();
      swipe=null;
      h.selecting=true;
      pocket.classList.add('held');
    },480);
  }
  // Keep the original touch target attached. iOS sends the rest of this
  // gesture to it even after a different grid is visible under the finger.
  function previewPage(h,page){
    const host=h.board.closest('.binder-view');
    const parts=['.book-head','.book-pages'];
    if(!h.controls)h.controls=parts.map(selector=>host.querySelector(selector));
    let controls=h.controls;
    h.otherBoard?.remove();
    h.board.classList.toggle('drag-origin',page!==h.page);
    h.otherBoard=null;
    if(page!==h.page){
      const template=document.createElement('template');
      template.innerHTML=view(page);
      controls=parts.map(selector=>template.content.querySelector(selector));
      h.otherBoard=template.content.querySelector('.binder-page');
      h.otherBoard.dataset.turn=page>h.visible?'next':'prev';
      h.board.after(h.otherBoard);
    }
    parts.forEach((selector,i)=>host.querySelector(selector).replaceWith(controls[i]));
    host.querySelector('[data-do=binder-prev]').disabled=page===0;
    host.querySelector('[data-do=binder-next]').disabled=page===h.book.pages.length-1;
    h.visible=page;
  }
  function clearEdge(h){
    clearTimeout(h.turn);
    h.arrow?.parentElement?.style.removeProperty('--turn-time');
    h.arrow?.classList.remove('turn-pending');
    h.arrow=null;
    h.edge=0;
  }
  function edgeAt(h,point){
    const {clientX:x,clientY:y}=point,box=h.board.getBoundingClientRect();
    if(y<box.top||y>box.bottom)return 0;
    const stage=h.board.parentElement.getBoundingClientRect();
    if(x<stage.left||x>stage.right)return 0;
    return x<=box.left+14?-1:x>=box.right-14?1:0;
  }
  function trackEdge(h,edge){
    if(h.edge===edge)return;
    clearEdge(h);
    if(!edge)return;
    h.edge=edge;
    if(!h.book.pages[h.visible+edge])return;
    h.arrow=h.board.parentElement.querySelector(edge<0?'[data-do=binder-prev]':'[data-do=binder-next]');
    h.arrow.classList.add('turn-pending');
    // A stationary finger generates no more move events. Schedule just
    // one turn at a time, leaving a longer pause to pick a destination.
    function schedule(delay){
      h.board.parentElement.style.setProperty('--turn-time',delay+'ms');
      h.turn=setTimeout(turn,delay);
    }
    function turn(){
      if(hold!==h||h.edge!==edge)return;
      if(document.hidden||!h.board.isConnected||saving||sheet.open||h.book!==current()||h.page!==pageOf(h.book))return stopHold();
      if(edgeAt(h,h.point)!==edge)return clearEdge(h);
      previewPage(h,h.visible+edge);
      if(h.book.pages[h.visible+edge])schedule(800);
      else clearEdge(h);
    }
    schedule(500);
  }
  function dropTarget(h,point){
    const target=document.elementFromPoint(point.clientX,point.clientY)?.closest('.pocket');
    return target&&target!==h.pocket&&(h.otherBoard||h.board).contains(target)?target:null;
  }
  function trackHold(point){
    const h=hold;
    if(!h||!h.pocket.isConnected||sheet.open)return stopHold();
    if(!h.preview){
      if(Math.hypot(point.clientX-h.x,point.clientY-h.y)<(h.touch?9:5))return;
      if(h.touch&&!h.ready)return stopHold();
      swipe=null;
      clearTimeout(h.select);
      const box=h.pocket.getBoundingClientRect();
      h.offsetX=h.touch?box.width/2:h.x-box.left;
      h.offsetY=h.touch?box.height*.72:h.y-box.top;
      h.preview=document.createElement('div');
      h.preview.className='binder-drag';
      h.preview.setAttribute('aria-hidden','true');
      h.preview.style.width=box.width+'px';
      h.preview.innerHTML=h.pocket.innerHTML;
      const image=h.preview.querySelector('img');
      if(image)image.loading='eager';
      h.pocket.classList.remove('lifted','held');
      h.pocket.classList.add('drag-source');
      root.append(h.preview);
    }
    h.preview.style.transform='translate3d('+(point.clientX-h.offsetX)+'px,'+(point.clientY-h.offsetY)+'px,0)';
    h.point={clientX:point.clientX,clientY:point.clientY};
    const edge=edgeAt(h,point);
    trackEdge(h,edge);
    const target=edge?null:dropTarget(h,point);
    if(h.target===target)return;
    h.target?.classList.remove('drop-target');
    h.target=target;
    if(target){
      target.classList.add('drop-target');
      h.preview.dataset.drop=target.classList.contains('filled')?'Swap':'Move';
    }else delete h.preview.dataset.drop;
  }
  function touchMove(e){
    if(!hold?.touch||e.touches.length!==1)return stopHold();
    if(hold.ready&&e.cancelable)e.preventDefault();
    trackHold(e.touches[0]);
  }
  function release(point){
    const h=hold;
    if(!h||!point||!h.pocket.isConnected||saving||sheet.open||selected()||
        h.book!==current()||h.page!==pageOf(h.book))return stopHold();
    if(!h.preview){
      stopHold();
      if(h.selecting)startSelection(h.from);
      return;
    }
    const target=edgeAt(h,point)?null:dropTarget(h,point);
    if(!target)return stopHold();
    const book=Binder.swapPockets(h.book,h.page,h.from,Number(target.dataset.id),h.visible);
    if(book===h.book)return stopHold();
    const original=books();
    // Leave the destination visible during the write. On success commit
    // renders the saved page. On failure put the original controls back.
    stopHold(true);
    commit(original.map(b=>b===h.book?book:b),book,h.visible,original,{keepScroll:true}).then(saved=>{
      if(!saved&&h.otherBoard&&h.board.isConnected)previewPage(h,h.page);
    });
  }
  // Suppress only the compatibility click from the hold. The next physical
  // touch or mouse press resets this even when the user selects cards rapidly.
  root.addEventListener('click',e=>{
    if(e.detail&&performance.now()<heldUntil&&e.target.closest('.pocket')){
      e.preventDefault();e.stopPropagation();
    }
  },true);
  root.addEventListener('contextmenu',e=>{
    if(e.target.closest('.pocket.filled'))e.preventDefault();
  });
  root.addEventListener('dragstart',e=>{
    if(e.target.closest('.pocket'))e.preventDefault();
  });
  root.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'&&e.button===0)beginHold(e.target,e);
  });
  const samePointer=e=>hold&&!hold.touch&&hold.id===e.pointerId;
  window.addEventListener('pointermove',e=>{if(samePointer(e))trackHold(e);},{passive:true});
  window.addEventListener('pointerup',e=>{if(samePointer(e))release(e);});
  window.addEventListener('pointercancel',e=>{if(samePointer(e))stopHold();});
  function cancelGesture(){stopHold();swipe=null;}
  window.addEventListener('blur',cancelGesture);
  window.addEventListener('keydown',e=>{if(e.key==='Escape')cancelGesture();});
  root.addEventListener('touchstart',e=>{
    stopHold();
    swipe=null;
    const page=e.target.closest('.binder-page');
    if(!page||saving||sheet.open||e.touches.length!==1)return;
    const t=e.touches[0];
    beginHold(e.target,t,true);
    swipe={page,x:t.clientX,y:t.clientY,id:t.identifier};
  },{passive:true});
  root.addEventListener('touchcancel',cancelGesture,{passive:true});
  root.addEventListener('touchend',e=>{
    const t=e.changedTouches[0];
    if(hold?.touch){
      if(e.touches.length||!t||t.identifier!==hold.id)return cancelGesture();
      release(t);
    }
    if(performance.now()<heldUntil&&e.cancelable)e.preventDefault();
    const start=swipe;
    swipe=null;
    if(!start||!start.page.isConnected||sheet.open||e.touches.length)return;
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
    if(selected()||!book?.pages[page])return;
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
  async function commit(list,book,page,expected,{keepScroll=false,stay=false}={}){
    if(saving)return;
    saving=true;
    const view={id:book?.id,page};
    const task=writes.then(async()=>{
      if(readOnly||!Account.active)throw Error('Storage unavailable');
      if(expected&&expected!==books())throw Error('Changed');
      if(!Account.fits(state.entries,list))throw Error('Capacity');
      await writeState({...state,binders:list,binderView:view});
      state.binders=list;
      state.binderView=view;
      Account.changed();
    });
    writes=task.catch(()=>{});
    try{
      await task;
      if(stay)return true;
      if(route.page==='binders')show(book,page,keepScroll);
      else if(route.page==='set')navigate({page:'binders',tab:'binders'});
      return true;
    }catch(e){
      const warning=e.message==='Changed'?'Your binders changed. Close this window and select the cards again.':
        e.message==='Capacity'?'This layout exceeds account storage. Try a smaller set or fewer pages.':'Couldn’t save the binder. Check device storage and try again.';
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
  const moveBack='<button type="button" class="link move-back" data-do="binder-move">Back to move options</button>';
  function moveOptions(){
    const slots=selected();
    if(!slots?.size)return;
    const choice=(action,symbol,label,disabled=false)=>`<button data-do="binder-move-${action}" ${disabled?'disabled':''}>
      ${icon(symbol)}<span>${label}${disabled?'<small>No other binders yet</small>':''}</span>${icon('ChevronRight',18)}</button>`;
    openSheet(titlebar('Move '+count(slots.size,'card'))+`<div class="book-dialog move-options">
      ${choice('page','BookOpen','Move to another page')}
      ${choice('new','Plus','Create and move to a new binder')}
      ${choice('existing','Album','Move to an existing binder',books().length<2)}
      <p class="note">Your owned quantities stay the same.</p></div>`);
  }
  async function moveCards(move,target,to,create=false){
    if(saving)return;
    const list=books(),alert=sheet.querySelector('.book-error');
    if(!selected()?.size||move!==selection||!create&&!list.includes(target)){
      alert.textContent='Your binders changed. Close this window and select the cards again.';
      return;
    }
    let result;
    try{result=Binder.movePockets(move.book,move.page,move.slots,target,to);}
    catch(e){alert.textContent=e.message;return;}
    const updated=list.map(b=>b===move.book?result.source:b===target?result.target:b);
    if(create)updated.unshift(result.target);
    if(await commit(updated,result.target,result.page,list)){
      selection=null;
      const place=target===move.book?'page '+(result.page+1):target.name+' · Page '+(result.page+1);
      notify('Moved '+count(move.slots.size,'card')+' to '+place);
    }
  }
  function destination(other){
    if(!selected()?.size)return;
    const move=selection,n=move.slots.size;
    const choices=other?books().filter(b=>b!==move.book):[move.book];
    if(!choices.length)return;
    openSheet(titlebar(other?'Move to a binder':'Move to another page')+`<form id="move-form" class="book-dialog">
      ${other?`<label>Binder<select id="move-book">${choices.map((b,i)=>`<option value="${i}">${esc(b.name)} · ${b.size||9} pockets</option>`).join('')}</select></label>`:''}
      <label>Destination page<select id="move-page"></select></label>
      <p class="note" id="move-summary" role="status"></p>${error}
      <button class="primary" type="submit">Move ${count(n,'card')}</button>${moveBack}</form>`);
    const form=$('#move-form'),page=$('#move-page'),book=$('#move-book');
    const target=()=>choices[book?Number(book.value):0];
    function describe(){
      const b=target();
      if(page.value==='new'){
        const extra=Math.ceil(n/(b.size||9)),after=other?b.pages.length:move.page+1;
        $('#move-summary').textContent='Insert '+count(extra,'new page')+' after page '+after+' and keep the cards in pocket order.';
      }else{
        const open=b.pages[Number(page.value)].flatMap((p,i)=>p===null?[i+1]:[]).slice(0,n);
        $('#move-summary').textContent='Fill '+(n===1?'pocket ':'pockets ')+open.join(', ')+' in the original card order.';
      }
    }
    function pages(){
      const b=target(),extra=Math.ceil(n/(b.size||9));
      page.innerHTML=b.pages.map((p,i)=>{
        if(!other&&i===move.page)return '';
        const free=p.filter(c=>c===null).length;
        return `<option value="${i}" ${free<n?'disabled':''}>Page ${i+1} · ${free?count(free,'open pocket'):'Full'}</option>`;
      }).join('')+`<option value="new">${extra===1?'New page':extra+' new pages'} ${other?'at the end':'after page '+(move.page+1)}</option>`;
      page.value=page.querySelector('option:enabled').value;
      describe();
    }
    if(book)book.onchange=pages;
    page.onchange=describe;
    pages();
    form.onsubmit=e=>{
      e.preventDefault();
      moveCards(move,target(),page.value==='new'?null:Number(page.value));
    };
  }
  function addButton(c,detail=false){
    const saved=find(c.id).length>0;
    return `<button type="button" class="add-binder${saved?' in-book':''}" data-do="binder-add" data-id="${esc(c.id)}"
      aria-label="Add ${esc(c.name)} ${esc(number(c))} to a binder">${icon(saved?'Check':'Album',16)}
      ${saved&&!detail?'In binder':'Add to binder'}</button>`;
  }
  function cardSummary(c){
    return `<div class="pocket-detail add-summary">${cardImage(c)}<div><strong>${esc(c.name)}</strong>
      <small>${pocketRef(c)}</small>${badgeFor(owned(c.id))}</div></div>`;
  }
  async function savePocket(form,c,book,page,i,create=false){
    if(saving)return;
    const original=books();
    if(!create&&!original.includes(book)){
      form.querySelector('.book-error').textContent='This binder changed. Reopen the picker to see the latest pockets.';
      return;
    }
    const pages=book.pages.slice();
    if(page===pages.length)pages.push(blank(book.size||9));
    if(pages[page]?.[i]!==null){
      form.querySelector('.book-error').textContent='Choose an empty pocket.';
      return;
    }
    pages[page]=pages[page].slice();
    pages[page][i]=c.id;
    const updated={...book,pages};
    const list=create?[updated,...original]:original.map(b=>b===book?updated:b);
    if(await commit(list,updated,page,original,{stay:true})&&form.isConnected){
      closeSheet();
      for(const button of root.querySelectorAll('[data-do=binder-add]')){
        if(button.dataset.id===c.id)button.outerHTML=addButton(c);
      }
      notify('Added to '+locationText({book:book.name,page:page+1,pocket:i+1}));
    }
  }
  function addCard(c){
    const choices=books(),preferred=current();
    if(!choices.length)return edit(null,null,null,c);
    openSheet(titlebar('Add to binder')+`<form id="add-form" class="book-dialog">
      ${cardSummary(c)}
      <div class="row"><label for="add-book">Binder</label>
        <button type="button" class="link" id="add-new">${icon('Plus',16)} New binder</button></div>
      <select id="add-book">${choices.map((b,i)=>`<option value="${i}" ${b===preferred?'selected':''}>${esc(b.name)}</option>`).join('')}</select>
      <div class="add-target"><label>Page<select id="add-page"></select></label>
        <label>Pocket<select id="add-pocket"></select></label></div>
      <p class="note" role="status" id="add-note"></p>${error}
      <button class="primary" type="submit">${icon('Album',18)} Add to binder</button>
    </form>`);
    const form=$('#add-form'),book=$('#add-book'),page=$('#add-page'),pocket=$('#add-pocket');
    const target=()=>choices[Number(book.value)];
    function pockets(){
      const b=target(),row=b.pages[Number(page.value)]||blank(b.size||9);
      pocket.innerHTML=row.map((p,i)=>p===null?`<option value="${i}">${i+1}</option>`:'').join('');
    }
    function pages(){
      const b=target(),here=pageOf(b);
      let prior;
      page.innerHTML=b.pages.map((row,i)=>{
        const n=row.filter(p=>p===null).length;
        const index=row.findIndex(p=>idOf(p)===c.id);
        if(index>=0&&!prior)prior='Already on page '+(i+1)+', pocket '+(index+1)+'. This adds another copy.';
        return `<option value="${i}" ${n?'':'disabled'}>Page ${i+1} · ${n?n+' open':'Full'}</option>`;
      }).join('')+`<option value="${b.pages.length}">New page · ${b.pages.length+1}</option>`;
      page.value=b.pages[here].includes(null)?String(here):page.querySelector('option:enabled').value;
      $('#add-note').textContent=prior||'Only empty pockets are available. Your owned count stays the same.';
      pockets();
    }
    $('#add-new').onclick=()=>edit(null,null,null,c);
    book.onchange=pages;
    page.onchange=pockets;
    pages();
    form.onsubmit=e=>{
      e.preventDefault();
      savePocket(form,c,target(),Number(page.value),Number(pocket.value));
    };
  }
  function edit(book,preset,move=null,card=null){
    const title=book?'Edit binder':move?'Create and move':'New binder';
    const sizes=[4,9,12,16];
    const picks=(name,items,chosen)=>items.map(([key,label])=>`<label data-theme="${name==='theme'?key:''}">
      <input type="radio" name="${name}" value="${key}" ${chosen===key?'checked':''}>
      <span>${label}</span></label>`).join('');
    openSheet(titlebar(title)+`<form id="book-form" class="book-dialog">
      ${card?cardSummary(card):''}
      <label>Binder name<input id="book-name" type="text" autocomplete="off" maxlength="64" required placeholder="e.g. Favorite Pokémon" value="${esc(book?.name||preset?.name||'')}"></label>
      ${book?'':`<fieldset><legend>Pockets per page</legend>
        <div class="book-picks sizes">${picks('size',sizes.map((n,i)=>[n,n+'<small>'+['2 × 2','3 × 3','4 × 3','4 × 4'][i]+'</small>']),move?.book.size||9)}</div></fieldset>`}
      <fieldset><legend>Color theme</legend><div class="book-picks colors">${picks('theme',Object.entries(themes),themeOf(book))}</div></fieldset>
      ${book?'':card?'<p class="note">Your card will go on page 1, pocket 1.</p>':move?'<p class="note" id="book-summary" role="status"></p>':`<label>Layout<select id="book-mode">
        <option value="blank">Blank pages</option>
        <option value="number" ${preset?'selected':''}>One pocket per card number</option>
        <option value="master">One pocket per variant</option>
      </select></label><label id="book-source" hidden>Set<select id="book-set"></select></label>
      <p class="note" id="book-summary" role="status"></p>`}
      ${error}<button type="submit" class="primary">${card?'Create binder and add card':move?'Create binder and move '+count(move.slots.size,'card'):'Save binder'}</button>
      ${move?moveBack:''}
      ${book?.pages.length>1?`<button type="button" class="book-danger" data-do="binder-drop-page">Delete page ${pageOf(book)+1}</button>`:''}
      ${book?'<button type="button" class="book-danger" data-do="binder-drop">Delete binder</button>':''}
    </form>`);
    const input=$('#book-name'),form=$('#book-form');
    const size=()=>Number(form.elements.size.value);
    if(move){
      form.onchange=()=>{
        $('#book-summary').textContent=count(move.slots.size,'card')+' · '+count(Math.ceil(move.slots.size/size()),'page')+' in pocket order';
      };
      form.onchange();
    }else if(!book&&!card){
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
      if(card)return savePocket(form,card,fresh(name,size(),theme),0,0,true);
      if(move)return moveCards(move,{...fresh(name,size(),theme),pages:[]},null,true);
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
      ${searchOrderControl('match','pocket-order')}${error}</div><div class="pick-results" id="pocket-results"></div>`,{kind:'book-picker'});
    $('#pocket-query').oninput=$('#pocket-set').onchange=$('#pocket-order').onchange=()=>{limit=36;results();};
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
    const order=$('#pocket-order').value;
    $('#pocket-order').closest('label').querySelector('span').textContent=searchOrders[order];
    pool=Stack.sortResults(pool,order);
    const root=$('#pocket-results');
    root.innerHTML=`<small class="pick-count" role="status">Pocket ${slot+1} · ${count(pool.length,'card')}</small>`+
      pool.slice(0,limit).map(c=>`<button data-do="binder-place" data-id="${esc(c.id)}">
        ${cardImage(c)}<span><strong>${esc(c.name)}</strong><small>${pocketRef(c)}</small>${searchSortInfo(c,order)}
        ${q&&c.illustrator?'<small>'+esc(c.illustrator)+'</small>':''}${badgeFor(qty.get(c.id))}</span>
        ${icon('Plus',20)}</button>`).join('')+
      (pool.length>limit?'<button data-do="binder-more" class="secondary">Show more cards</button>':'')+
      (pool.length?'':'<p class="note">No cards found. Try another search or change the filters.</p>');
    if(limit===36)root.scrollTop=0;
  }
  function action(action,id){
    if(!saving&&action==='binder-add'&&byID.has(id))return leaveEntry(()=>{
      if(sheet.open)closeSheet();
      addCard(byID.get(id));
    });
    if(!saving&&action==='binder-plan'&&route.page==='set')return edit(null,bySet.get(route.id));
    if(saving||route.page!=='binders')return;
    const book=current(),page=pageOf(book);
    const slots=selected();
    if(slots){
      switch(action){
        case 'binder-cancel':selection=null;return renderKeepingScroll();
        case 'binder-slot':return toggleSlot(Number(id));
        case 'binder-select-all':{
          const filled=book.pages[page].flatMap((p,i)=>p?[i]:[]);
          selection.slots=new Set(slots.size===filled.length?[]:filled);
          return updateSelection();
        }
        case 'binder-move':return moveOptions();
        case 'binder-move-page':return destination(false);
        case 'binder-move-existing':return destination(true);
        case 'binder-move-new':return edit(null,null,selection);
      }
      return;
    }
    switch(action){
      case 'binder-start':return startSelection();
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
  return {header,view,action,index,find,locationText,layout,addButton};
})();
