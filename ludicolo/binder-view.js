(function(root){
 'use strict';
 root.LudicoloBinderView={create(options){
  const {layout,getOwned,getMotion=()=>true,renderCameo=()=>'',escape:esc,image,applyImages,onToggle,onBrowse,onExport}=options;
  const $=selector=>document.querySelector(selector);
  const mobile=matchMedia('(max-width:700px)');
  let firstPage=1,opened=false,active=false,selected=null,turning=false,detailId=null,lifecycleBusy=false;
  const zipper=window.LudicoloZipper.create({route:$('#binder-zip-route'),openMask:$('#binder-zip-open-mask'),pull:$('#cover-zip-pull')});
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
   return '<section class="binder-leaf" aria-label="Binder page '+number+'"><div class="leaf-heading"><span>THE LILY PAD COLLECTION</span><span>'+count+' / '+entries.filter(Boolean).length+' collected</span></div><div class="pocket-grid">'+entries.map((e,i)=>pocket(e,i,number)).join('')+'</div><div class="leaf-footer"><span>9 POCKETS · SIDE LOADING</span><span>PAGE '+String(number).padStart(2,'0')+'</span></div></section>';
  }
  function render({force=false}={}){
   if((lifecycleBusy||turning)&&!force)return;
   const count=layout.entries.filter(e=>getOwned().has(e.card.id)).length;
   $('#binder-count').textContent=count+' / '+layout.entries.length+' collected';
   $('#binder-progress').value=count;$('#binder-progress').max=layout.entries.length;
   $('#binder-percent').textContent=Math.round(count/layout.entries.length*100)+'% complete';
   $('#binder-cover-count').textContent=count+' card'+(count===1?'':'s')+' in your binder';
   $('#binder-cover').hidden=opened;$('#binder-open').hidden=!opened;$('#binder-unzip').setAttribute('aria-expanded',String(opened));if(!lifecycleBusy){zipper.position(opened?1:0);setPhase(opened?'open':'closed')}
   $('#binder-pages').innerHTML=page(firstPage)+(mobile.matches?'':page(firstPage+1));
   $('#binder-position').textContent=(mobile.matches?'Page '+firstPage:'Pages '+firstPage+'–'+(firstPage+1))+' of '+layout.pageCount;
   $('#binder-page-select').innerHTML=Array.from({length:layout.pageCount},(_,i)=>'<option value="'+(i+1)+'" '+(i+1===firstPage?'selected':'')+'>Page '+(i+1)+'</option>').join('');
   $('#binder-previous').disabled=lifecycleBusy||turning||firstPage===1;
   $('#binder-next').disabled=lifecycleBusy||turning||firstPage+step()>layout.pageCount;
   applyImages($('#binder-pages'));
  }
  function setView(isBinder){
   if(lifecycleBusy||turning)return;
   active=isBinder;$('#catalog-view').hidden=isBinder;$('#binder-view').hidden=!isBinder;
   history.replaceState(null,'',location.pathname+location.search+(isBinder?'#binder':''));
   $('#binder-tab').setAttribute('aria-pressed',String(isBinder));
   $('#catalog-tab').setAttribute('aria-pressed',String(!isBinder));
   if(isBinder)render();
  }
  function show(id){
   if(lifecycleBusy||turning)return;
   const entry=layout.locate(id);
   if(entry){selected=entry.card.id;firstPage=align(entry.page);opened=true}
   setView(true);
  }
  function detail(id){
   if(lifecycleBusy||turning)return;
   const entry=layout.locate(id);if(!entry)return;
   detailId=entry.card.id;const c=entry.card,collected=getOwned().has(c.id);
   $('#binder-detail-body').innerHTML='<div class="binder-detail-art">'+image(c,'loading="eager"')+'</div><div><p class="eyebrow">'+place(entry)+' · Slot '+entry.slot+'</p><h2 id="binder-detail-title">'+esc(c.name)+'</h2><p>'+esc(c.set+' · '+c.number)+'</p><p class="finish-badge">'+esc(c.finish)+'</p><p class="binder-detail-state">'+(collected?'In your binder':'Empty pocket · still to collect')+'</p><button id="binder-detail-toggle" class="binder-action">'+(collected?'Remove from collection':'Mark as collected')+'</button><button id="binder-detail-browse" class="binder-text-action">View illustration &amp; price →</button>'+renderCameo(c)+window.LudicoloSources.render(c)+'</div>';
   applyImages($('#binder-detail-body'));
   $('#binder-detail-toggle').onclick=()=>{onToggle(c.id);detail(c.id);$('#binder-detail-toggle').focus()};
   $('#binder-detail-browse').onclick=()=>{$('#binder-card-dialog').close();setView(false);onBrowse(c)};
   if(!$('#binder-card-dialog').open)$('#binder-card-dialog').showModal();
  }
  async function turn(direction,targetPage){
   const target=targetPage??firstPage+direction*step();
   if(lifecycleBusy||turning||target<1||target>layout.pageCount)return;
   if(target===firstPage){$('#binder-page-select').value=String(firstPage);return}
   if(!getMotion()){firstPage=target;selected=null;render();$('#binder-announcement').textContent=$('#binder-position').textContent;return}
   turning=true;
   const pages=$('#binder-pages'),single=mobile.matches,forward=target>firstPage;
   const controls=['#binder-previous','#binder-next','#binder-page-select','#binder-zip','#binder-replay','#catalog-tab','#binder-tab','#index-button','#motion-button'].map(selector=>$(selector));
   const disabled=controls.map(control=>control.disabled);
   controls.forEach(control=>control.disabled=true);
   pages.setAttribute('aria-busy','true');pages.inert=true;pages.dataset.turnDirection=forward?'forward':'backward';
   pages.style.height=pages.offsetHeight+'px';
   const gutter=single?0:(parseFloat(getComputedStyle(pages).columnGap)||20)/2;
   const sheet=document.createElement('div');
   sheet.className='binder-turn-sheet '+(single?'single ':'' )+(forward?'forward':'backward');
   sheet.setAttribute('aria-hidden','true');sheet.inert=true;sheet.style.setProperty('--turn-gutter',gutter+'px');
   let front,back,startAngle,endAngle;
   if(single){
    front=page(forward?firstPage:target);back=page(forward?target:firstPage);
    startAngle=forward?0:-180;endAngle=forward?-180:0;
    if(forward)pages.innerHTML=page(target);
   }else{
    front=page(forward?firstPage+1:firstPage);back=page(forward?target:target+1);
    startAngle=0;endAngle=forward?-180:180;
    const leaves=pages.querySelectorAll(':scope > .binder-leaf');
    leaves[forward?1:0].outerHTML=page(forward?target+1:target);
   }
   sheet.innerHTML='<div class="binder-turn-face front">'+front+'<span class="binder-turn-light"></span></div><div class="binder-turn-face back">'+back+'<span class="binder-turn-light"></span></div>';
   pages.append(sheet);applyImages(pages);
   const duration=single?950:1100;
   let animation;const lights=[];
   try{
    animation=sheet.animate([
     {transform:'rotateY('+startAngle+'deg)'},
     {transform:'rotateY('+(startAngle+endAngle)/2+'deg)',offset:.5},
     {transform:'rotateY('+endAngle+'deg)'}
    ],{duration,easing:'cubic-bezier(.35,.12,.24,1)',fill:'forwards'});
    sheet.querySelectorAll('.binder-turn-light').forEach(light=>lights.push(light.animate([{opacity:0},{opacity:.7,offset:.45},{opacity:0}],{duration,easing:'ease-in-out',fill:'forwards'})));
    await animation.finished;
   }catch(error){console.warn('Page turn interrupted; showing the requested page.',error)}
   finally{
    firstPage=align(target);selected=null;turning=false;
    animation?.cancel();lights.forEach(light=>light.cancel());sheet.remove();
    pages.style.height='';pages.inert=false;pages.removeAttribute('aria-busy');delete pages.dataset.turnDirection;
    controls.forEach((control,i)=>control.disabled=disabled[i]);render();
    $('#binder-announcement').textContent=$('#binder-position').textContent;
   }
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
  $('#binder-page-select').onchange=e=>{const target=align(Number(e.target.value));turn(target>firstPage?1:-1,target)};
  $('#binder-backup').onclick=onExport;
  $('#binder-pages').onclick=e=>{const button=e.target.closest('[data-binder-card]');if(button)detail(button.dataset.binderCard)};
  $('#binder-card-close').onclick=()=>{$('#binder-card-dialog').close();const target=[...$('#binder-pages').querySelectorAll('[data-binder-card]')].find(b=>String(b.dataset.binderCard)===String(detailId));target?.focus()};
  document.addEventListener('keydown',e=>{if(lifecycleBusy||!active||!opened||document.querySelector('dialog[open]')||e.target.matches('input,select,textarea'))return;if(e.key==='ArrowRight'){e.preventDefault();turn(1)}else if(e.key==='ArrowLeft'){e.preventDefault();turn(-1)}});
  mobile.addEventListener('change',()=>{firstPage=align(firstPage);if(active)render()});
  return {show,refresh(){if(active)render()},isActive:()=>active,place:id=>{const e=layout.locate(id);return e?place(e):''}};
 }};
})(window);
