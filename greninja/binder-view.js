(function(root){
 'use strict';
 root.GreninjaBinderView={create(options){
  const {layout,getOwned,getMotion=()=>true,escape:esc,image,applyImages,onToggle,onBrowse,onExport}=options;
  const $=selector=>document.querySelector(selector);
  const mobile=matchMedia('(max-width:700px)');
  let firstPage=1,opened=false,active=false,selected=null,turning=false,detailId=null,lifecycleBusy=false;
  const zipper=window.GreninjaZipper.create({route:$('#binder-zip-route'),openMask:$('#binder-zip-open-mask'),pull:$('#cover-zip-pull')});
  const step=()=>mobile.matches?1:2;
  const align=page=>mobile.matches?page:page-(page-1)%2;
  const place=entry=>'Page '+entry.page+' · Pocket '+entry.pocket;
  function pocket(entry,index,page){
   const pocketNumber=index+1;
   if(!entry)return '<div class="binder-pocket unassigned" aria-label="Unassigned pocket '+pocketNumber+'"><span class="pocket-number">'+pocketNumber+'</span><span class="pocket-empty">Room to grow</span></div>';
   const c=entry.card,collected=getOwned().has(c.id);
   return '<button class="binder-pocket '+(collected?'filled':'empty')+(String(selected)===String(c.id)?' selected':'')+'" data-binder-card="'+esc(c.id)+'" aria-label="'+esc(place(entry)+': '+c.name+', '+c.set+' '+c.number+', '+c.finish+', '+(collected?'collected':'not collected'))+'"><span class="pocket-number">'+pocketNumber+'</span><span class="pocket-window">'+(collected?image(c,'loading="eager"'):'<span class="empty-mark" aria-hidden="true">✧</span><span class="empty-status">NOT COLLECTED</span>')+'</span><span class="pocket-label"><strong>'+esc(c.name)+'</strong><span>'+esc(c.number+' · '+c.finish)+'</span><small>'+esc(c.set)+'</small></span>'+(collected?'<span class="pocket-check" aria-hidden="true">✓</span>':'')+'</button>';
  }
  function page(number){
   const entries=layout.page(number),count=entries.filter(e=>e&&getOwned().has(e.card.id)).length;
   return '<section class="binder-leaf" aria-label="Binder page '+number+'"><div class="leaf-heading"><span>THE SHADOW COLLECTION</span><span>'+count+' / '+entries.filter(Boolean).length+' collected</span></div><div class="pocket-grid">'+entries.map((e,i)=>pocket(e,i,number)).join('')+'</div><div class="leaf-footer"><span>9 POCKETS · SIDE LOADING</span><span>PAGE '+String(number).padStart(2,'0')+'</span></div></section>';
  }
  function render({force=false}={}){
   if(lifecycleBusy&&!force)return;
   const count=layout.entries.filter(e=>getOwned().has(e.card.id)).length;
   $('#binder-count').textContent=count+' / '+layout.entries.length+' collected';
   $('#binder-progress').value=count;$('#binder-progress').max=layout.entries.length;
   $('#binder-percent').textContent=Math.round(count/layout.entries.length*100)+'% complete';
   $('#binder-cover-count').textContent=count+' cards in your binder';
   $('#binder-cover').hidden=opened;$('#binder-open').hidden=!opened;$('#binder-unzip').setAttribute('aria-expanded',String(opened));if(!lifecycleBusy){zipper.position(opened?1:0);setPhase(opened?'open':'closed')}
   $('#binder-pages').innerHTML=page(firstPage)+(mobile.matches?'':page(firstPage+1));
   $('#binder-position').textContent=(mobile.matches?'Page '+firstPage:'Pages '+firstPage+'–'+(firstPage+1))+' of '+layout.pageCount;
   $('#binder-page-select').innerHTML=Array.from({length:layout.pageCount},(_,i)=>'<option value="'+(i+1)+'" '+(i+1===firstPage?'selected':'')+'>Page '+(i+1)+'</option>').join('');
   $('#binder-previous').disabled=lifecycleBusy||turning||firstPage===1;
   $('#binder-next').disabled=lifecycleBusy||turning||firstPage+step()>layout.pageCount;
   applyImages($('#binder-pages'));
  }
  function setView(isBinder){
   if(lifecycleBusy)return;
   active=isBinder;$('#catalog-view').hidden=isBinder;$('#binder-view').hidden=!isBinder;
   history.replaceState(null,'',location.pathname+location.search+(isBinder?'#binder':''));
   $('#binder-tab').setAttribute('aria-pressed',String(isBinder));
   $('#catalog-tab').setAttribute('aria-pressed',String(!isBinder));
   if(isBinder)render();
  }
  function show(id){
   if(lifecycleBusy)return;
   const entry=layout.locate(id);
   if(entry){selected=entry.card.id;firstPage=align(entry.page);opened=true}
   setView(true);
  }
  function detail(id){
   if(lifecycleBusy)return;
   const entry=layout.locate(id);if(!entry)return;
   detailId=entry.card.id;const c=entry.card,collected=getOwned().has(c.id);
   $('#binder-detail-body').innerHTML='<div class="binder-detail-art">'+image(c,'loading="eager"')+'</div><div><p class="eyebrow">'+place(entry)+' · Slot '+entry.slot+'</p><h2 id="binder-detail-title">'+esc(c.name)+'</h2><p>'+esc(c.set+' · '+c.number)+'</p><p class="finish-badge">'+esc(c.finish)+'</p><p class="binder-detail-state">'+(collected?'In your binder':'Empty pocket · still to collect')+'</p><button id="binder-detail-toggle" class="binder-action">'+(collected?'Remove from collection':'Mark as collected')+'</button><button id="binder-detail-browse" class="binder-text-action">View illustration &amp; price →</button></div>';
   applyImages($('#binder-detail-body'));
   $('#binder-detail-toggle').onclick=()=>{onToggle(c.id);detail(c.id);$('#binder-detail-toggle').focus()};
   $('#binder-detail-browse').onclick=()=>{$('#binder-card-dialog').close();setView(false);onBrowse(c)};
   if(!$('#binder-card-dialog').open)$('#binder-card-dialog').showModal();
  }
  async function turn(direction){
   const target=firstPage+direction*step();if(lifecycleBusy||turning||target<1||target>layout.pageCount)return;
   turning=true;$('#binder-previous').disabled=true;$('#binder-next').disabled=true;
   const pages=$('#binder-pages');
   if(getMotion()){
    try{await pages.animate([{opacity:1,transform:'perspective(1400px) rotateY(0deg)'},{opacity:.15,transform:'perspective(1400px) rotateY('+(-direction*9)+'deg)'}],{duration:180,easing:'ease-in'}).finished}catch{}
   }
   firstPage=target;selected=null;turning=false;render();
   if(getMotion())pages.animate([{opacity:.15,transform:'perspective(1400px) rotateY('+(direction*9)+'deg)'},{opacity:1,transform:'perspective(1400px) rotateY(0deg)'}],{duration:240,easing:'ease-out'});
   $('#binder-announcement').textContent=$('#binder-position').textContent;
  }
  $('#binder-tab').onclick=()=>show();$('#catalog-tab').onclick=()=>setView(false);
  function setPhase(phase){
   $('#binder-view').dataset.binderPhase=phase;
   const messages={unzipping:'Unzipping the binder…',opening:'Opening the binder…',closing:'Closing the binder…',zipping:'Zipping the binder closed…'};
   $('#binder-motion-status').textContent=messages[phase]||'';
   $('#binder-unzip').textContent=phase==='unzipping'?'Unzipping…':phase==='opening'?'Opening…':phase==='zipping'?'Zipping closed…':'Unzip my binder →';
   $('#binder-zip').textContent=phase==='closing'?'Closing…':'Zip binder ↗';
  }
  async function play(element,frames,duration,reduced){
   if(reduced)return;
   const animation=element.animate(frames,{duration,easing:'cubic-bezier(.22,.61,.36,1)',fill:'forwards'});
   try{await animation.finished}catch{}return animation;
  }
  async function changeBinder(wantOpen){
   if(lifecycleBusy||turning||opened===wantOpen)return;
   lifecycleBusy=true;
   const scene=$('#binder-scene'),cover=$('#binder-cover'),panel=$('#binder-open');
   const reduced=!getMotion();
   const controls=['#binder-tab','#catalog-tab','#index-button','#binder-unzip','#binder-zip','#binder-previous','#binder-next','#binder-page-select','#binder-backup','#motion-button','#binder-replay'].map(selector=>$(selector));
   const disabled=controls.map(control=>control.disabled);
   controls.forEach(control=>control.disabled=true);scene.inert=true;scene.setAttribute('aria-busy','true');
   scene.style.minHeight=scene.offsetHeight+'px';
   const coverFrames=[
    {transform:'perspective(1600px) rotateZ(-2deg) rotateY(0deg)',opacity:1,filter:'brightness(1)'},
    {transform:'perspective(1600px) rotateZ(-2deg) rotateY(-72deg)',opacity:1,filter:'brightness(.72)',offset:.68},
    {transform:'perspective(1600px) rotateZ(-2deg) rotateY(-110deg)',opacity:0,filter:'brightness(.55)'}
   ];
   const pageFrames=[{transform:'perspective(1600px) rotateY(10deg) scaleX(.72)',opacity:0},{transform:'perspective(1600px) rotateY(0deg) scaleX(1)',opacity:1}];
   let coverAnimation,pageAnimation;
   try{
    if(wantOpen){
     setPhase('unzipping');cover.scrollIntoView({block:'center',behavior:reduced?'instant':'smooth'});
     await zipper.travel(0,1,{reduced});
     setPhase('opening');coverAnimation=await play(cover,coverFrames,620,reduced);
     opened=true;render({force:true});coverAnimation?.cancel();
     pageAnimation=await play(panel,pageFrames,380,reduced);pageAnimation?.cancel();
    }else{
     setPhase('closing');
     pageAnimation=await play(panel,[...pageFrames].reverse(),380,reduced);
     opened=false;render({force:true});pageAnimation?.cancel();
     cover.scrollIntoView({block:'center',behavior:reduced?'instant':'smooth'});
     coverAnimation=await play(cover,[...coverFrames].reverse().map((frame,i)=>({...frame,offset:i===0?0:i===1?.32:1})),620,reduced);coverAnimation?.cancel();
     setPhase('zipping');await zipper.travel(1,0,{reduced});
    }
   }catch(error){opened=wantOpen;console.warn('Binder motion interrupted; showing the requested view.',error)}
   finally{
    coverAnimation?.cancel();pageAnimation?.cancel();lifecycleBusy=false;
    scene.inert=false;scene.setAttribute('aria-busy','false');scene.style.minHeight='';
    controls.forEach((control,i)=>control.disabled=disabled[i]);render();
    $('#binder-announcement').textContent=opened?'Binder unzipped and open.':'Binder closed and zipped.';
    if(!document.querySelector('dialog[open]'))$(opened?'#binder-zip':'#binder-unzip').focus({preventScroll:true});
   }
  }
  $('#binder-replay').onclick=async()=>{
   if(lifecycleBusy||turning)return;
   if(!getMotion())$('#motion-button').click();
   if(opened)await changeBinder(false);
   await changeBinder(true);
  };
  $('#binder-unzip').onclick=()=>changeBinder(true);
  $('#binder-zip').onclick=()=>changeBinder(false);
  $('#binder-previous').onclick=()=>turn(-1);$('#binder-next').onclick=()=>turn(1);
  $('#binder-page-select').onchange=e=>{firstPage=align(Number(e.target.value));selected=null;render()};
  $('#binder-backup').onclick=onExport;
  $('#binder-pages').onclick=e=>{const button=e.target.closest('[data-binder-card]');if(button)detail(button.dataset.binderCard)};
  $('#binder-card-close').onclick=()=>{$('#binder-card-dialog').close();const target=[...$('#binder-pages').querySelectorAll('[data-binder-card]')].find(b=>String(b.dataset.binderCard)===String(detailId));target?.focus()};
  document.addEventListener('keydown',e=>{if(lifecycleBusy||!active||!opened||document.querySelector('dialog[open]')||e.target.matches('input,select,textarea'))return;if(e.key==='ArrowRight'){e.preventDefault();turn(1)}else if(e.key==='ArrowLeft'){e.preventDefault();turn(-1)}});
  mobile.addEventListener('change',()=>{firstPage=align(firstPage);if(active)render()});
  return {show,refresh(){if(active)render()},isActive:()=>active,place:id=>{const e=layout.locate(id);return e?place(e):''}};
 }};
})(window);
