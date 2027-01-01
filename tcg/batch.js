'use strict';
// Camera jobs are independent of the current sheet. Keep a small thumbnail
// until the user saves or discards. Never put photos into collection storage.
globalThis.Batch=(()=>{
  const sheet=document.querySelector('#sheet');
  const items=[];
  let serial=0,busy=false,editing,reviewY=0,lesson;
  const source=item=>batchID+'/'+item.key;
  const notes=new WeakMap();
  const enabled=()=>items.length>0 || state.batchScan!==false;
  const waiting=()=>items.filter(x=>x.pending).length;
  const hasRoom=()=>saved() && waiting()<8;
  const current=item=>items.includes(item);
  const languageOf=item=>item?.language||byID.get(item?.id)?.language||'en';
  const variantOf=item=>byID.get(item.id)?.language?item.variant||Regional.defaultVariant(byID.get(item.id)):Stack.holoOnly(item.id)?'holofoil':item.variant || (priceFor(item.id)?preferred(priceFor(item.id)):'auto');
  const qty=()=>items.reduce((n,e)=>n+e.qty,0);
  let batchID=null,saveError=false;
  const missingPhotos=new Set();
  const deferredFeedback=new WeakMap();
  const verdicts=new WeakMap(),selected=new Set();
  let tally,reference,reviewOnly=false,bulk=false,undo=[],message='';
  const needsCheck=i=>!i.pending&&(!i.confirmed||!i.id||i.variant==='unknown'||verdicts.get(i)?.label==='Uncertain');
  // Prepare once before the camera starts. Rebuild in capture order when
  // opening review or editing. No inventory or page walks in Scanner.
  function prepare(){
    reference=state.entries;
    tally=Binder.tracker(reference);
    MyBinders.index();
    for(const i of items)if(!i.pending)verdicts.set(i,tally.record(i));
  }
  function location(i){
    if(!i.confirmed||!i.id)return '';
    const first=MyBinders.find(i.id,verdicts.get(i)?.finish)[0];
    return first?MyBinders.locationText(first):'';
  }
  function report(i){
    const v=verdicts.get(i);
    if(!v||i.pending)return '';
    const reason=!i.id?'Find a match':!i.confirmed?'Check match':i.variant==='unknown'?'Check finish':
      v.label==='Uncertain'?'Verify variant':'';
    const stats=[reason,v.owned&&v.owned+' owned',v.earlier&&v.earlier+' earlier in batch',
      v.fresh&&i.qty>1&&v.finish&&count(i.qty-1,'extra')].filter(Boolean);
    const where=location(i);
    return `<span class="scan-verdict ${v.fresh?'fresh':reason?'uncertain':''}">${v.label}</span>${stats.length?' · '+stats.join(' · '):''}${where?'<small>'+esc(where)+'</small>':''}`;
  }
  function signal(item,guide){
    if(!guide?.isConnected||!current(item)||saveError)return;
    // A device short on local storage can finish identification before
    // the photo has been written to IndexedDB. Signal once it is safe.
    if(missingPhotos.has(item)){deferredFeedback.set(item,guide);return;}
    const needsReview=item.variant==='unknown'&&Object.values(Prints.options(item.id)||{}).some(
      v=>v.logo||v.foil==='pokeball'||v.foil==='masterball');
    if(item.id&&item.confirmed&&!needsReview)flashMatch(guide,verdicts.get(item)?.fresh);
    else flashScan(guide,false);
  }
  function saved() {return !saveError&&!missingPhotos.size;}
  function saveStatus(){
    const el=$('#draft-state');
    if(el){
      el.classList.toggle('warning',!saved());
      el.textContent=saved()?'Saved on this device':'Autosave failed · Review before closing';
    }
    const status=$('#draft-note');
    if(status){
      status.classList.toggle('warning',!saved());
      status.textContent=saved()?'Saved on this device. Check the set, number and printing before adding.':
        'Some changes could not be saved on this device. Keep this screen open and retry.';
    }
    const retry=$('#draft-retry');
    if(retry)retry.hidden=saved();
  }
  function checkpoint() {
    try {Drafts.save(batchID,items);saveError=false;}
    catch {saveError=true;}
    saveStatus();
  }
  function storePhoto(item) {
    const done=()=>{
      missingPhotos.delete(item);
      saveStatus();
      const guide=deferredFeedback.get(item);
      if(guide){
        deferredFeedback.delete(item);
        signal(item,guide);
      }
      if($('#viewfinder')&&current(item))controls();
    };
    if(!Drafts.stash(batchID,item,done))missingPhotos.add(item);
    else done();
    saveStatus();
  }
  function clearBatch(committed=false){
    const keys=items.map(item=>item.key);
    try{Drafts.save(batchID,[]);}
    catch{if(!committed){saveError=true;review();return false;}}
    Drafts.remove(batchID,keys);
    items.length=0;
    selected.clear();undo=[];message='';reviewOnly=bulk=false;
    tally=reference=null;
    batchID=null;
    saveError=false;
    missingPhotos.clear();
    return true;
  }
  async function recover(item) {
    if(!item.thumb)return resolved(item,[],false);
    try {
      if(bridge) {
        const text=await bridge.postMessage({action:'reread',data:item.thumb.split(',')[1]});
        resolved(item,Stack.recognize(text).slice(0,120),false);
        return;
      }
      const img=new Image();
      img.src=item.thumb;
      await img.decode();
      if(!current(item))return;
      const image=document.createElement('canvas');
      image.wideTray=item.wideTray;
      image.tight=item.tight;
      image.setHint=item.setHint;
      image.language=languageOf(item);
      image.width=img.width;image.height=img.height;
      image.getContext('2d').drawImage(img,0,0);
      await identify(item,image,false);
    }catch{resolved(item,[],false);}
  }
  async function restore() {
    const draft=Drafts.read();
    if(!draft)return;
    if(!draft.id || !Array.isArray(draft.items))throw Error('Invalid draft');
    if(draft.id===state.lastBatch){
      Drafts.save(draft.id,[]);
      Drafts.remove(draft.id,draft.items.map(item=>item.key));
      return;
    }
    batchID=draft.id;
    for(const item of draft.items){
      if(!Number.isSafeInteger(item.key)||!Number.isSafeInteger(item.qty)||item.qty<1)throw Error('Invalid scan');
      serial=Math.max(serial,item.key);
      item.candidates=(item.candidates||[]).filter(id=>byID.has(id));
      if(!byID.has(item.id))item.id=undefined;
      items.push(item);
    }
    prepare();
    await Promise.all(items.map(async item=>{item.thumb=await Drafts.photo(batchID,item.key);}));
    for(const item of items)if(item.pending)recover(item);
  }
  function resumeButton(){
    if(!items.length)return '';
    return `<button class="resume-batch" data-do="scan">${icon('Layers3',22)}
      <span>Resume batch<small>${count(items.length,'scan')} · ${saved()?'Saved on this device':'Check autosave'}</small></span>${icon('ChevronRight',19)}</button>`;
  }
  function preview(image) {
    const small=document.createElement('canvas');
    small.width=Math.min(image.tight?378:380,image.width);small.height=Math.round(image.height*small.width/image.width);
    small.getContext('2d').drawImage(image,0,0,small.width,small.height);
    const data=small.toDataURL('image/jpeg',.92);
    small.width=small.height=0;
    return data;
  }
  // Store only the verdict and its small evidence flags with the local
  // draft. The existing account sync carries the selected variant.
  const origins={stamp:'Logo detected',catalog:'Only finish listed',code:'Set code',reflection:'Reflections',review:'Check finish'};
  function estimate(item){
    if(!Stack.holoOnly(item.id)&&(!item.inspectFinish||!item.id||['manual','bulk'].includes(item.finishSource)))return;
    const pick=CardFinish.decide(item.id,priceFor(item.id),item.finishEvidence);
    item.variant=pick.variant;
    item.title=pick.title;
    item.finishSource=pick.source;
  }
  function ballSuggestion(item){
    if(!item?.confirmed||item.variant!=='unknown'||item.finishEvidence?.pattern!=='pokeball')return;
    return Object.values(Prints.options(item.id)||{}).find(p=>p.foil==='pokeball'&&!p.logo&&!p.jumbo&&!p.staff);
  }
  function finishNote(item){
    if(!item.id||item.pending)return '';
    if(item.variant==='unknown')return ballSuggestion(item)?'Possible Poké Ball · Check finish':'Check finish';
    const origin=origins[item.finishSource];
    return origin?origin+' · '+item.title:'';
  }
  function controls(){
    const btn=$('#batch-review');
    if(!btn) return;
    const last=items.at(-1);
    // Each queued crop retains its language, even if the next card is different.
    btn.hidden=!last;
    if(last) {
      const n=waiting();
      const finish=last.finishSource?(last.variant==='unknown'?finishNote(last):last.title):'';
      const info=last.id?[last.autoLanguage&&(Regional.labels[languageOf(last)]||'EN'),byID.get(last.id).name,last.confirmed?finish:'Check match'].filter(Boolean).join(' · '):'Match needed';
      const v=verdicts.get(last),where=!n&&location(last);
      const label=!n&&v?`<em>${v.label}</em>`:'';
      btn.innerHTML=`${last.thumb?`<img src="${last.thumb}" alt="">`:icon("Layers3")}<span>${count(items.length,'scan')} ${label}<small>${n?n+' processing':esc(info)}</small>${where?'<small>'+esc(where)+'</small>':''}</span>
      <b>Review ${icon('ChevronRight',17)}</b>`;
    }
    const toggle=$('#batch-mode');
    toggle.disabled=!!last;
    toggle.setAttribute('aria-checked',String(enabled()));
    toggle.querySelector('.switch').classList.toggle('active',enabled());
    if($('#viewfinder.live')){
      const disabled=!hasRoom();
      sheet.querySelector('[data-do=capture]').disabled=disabled;
      $('#tap-capture').disabled=disabled;
    }
    sheet.classList.toggle('has-batch',!!last);
    const links=$('#scan-links');
    if(links) links.hidden=!!last;
    saveStatus();
  }
  function update(item) {
    if(!current(item))return;
    controls();
    const row=$('#scan-'+item.key);
    if(row){
      row.outerHTML=reviewRow(item);
      refreshReview();
    }
    footer();
  }
  function requestPrice(item) {
    const id=item.id;
    if(!id || Date.now()-(state.prices[id]?.checked||0)<6*3600000)return;
    item.pricing=true;
    fetchPrice(id).catch(()=>{}).finally(()=>{
      if(!current(item)||id!==item.id)return;
      item.pricing=false;
      if(item.inspectFinish&&!['manual','bulk'].includes(item.finishSource)){
        const prior=item.variant;
        estimate(item);
        if(item.variant!==prior){
          checkpoint();
          prepare();
        }
      }
      update(item);
    });
  }
  function create(thumb,token,wideTray=false,setHint=null,tight=false,inspectFinish=false,language='en') {
    if(!batchID)batchID=crypto.randomUUID();
    const item={key:++serial,thumb,token,language,autoLanguage:language==='auto',wideTray,setHint,tight,inspectFinish,pending:true,condition:conditions[0],qty:1};
    items.push(item);
    storePhoto(item);
    checkpoint();
    controls();
    return item;
  }
  function resolved(item,matches,confirmed) {
    if(!current(item))return;
    item.pending=false;
    item.candidates=matches.map(c=>c.id);
    item.id=item.candidates[0];
    item.confirmed=confirmed;
    estimate(item);
    if(!tally||reference!==state.entries)prepare();
    else verdicts.set(item,tally.record(item));
    checkpoint();
    requestPrice(item);
    update(item);
  }
  async function capture(image) {
    if(!image || !hasRoom())return;
    const item=create(preview(image),undefined,!!image.wideTray,image.setHint,!!image.tight,!!image.inspectFinish,image.language);
    return identify(item,image);
  }
  async function identify(item,image,live=true) {
    const guide=live&&$('#viewfinder .guide');
    try {
      const {matches,checked,learned,evidence,set,language}=await Scanner.identify(image,()=>current(item));
      if(!current(item))return;
      if(item.autoLanguage&&language)item.language=language;
      if(languageOf(item)!=='en')item.inspectFinish=false;
      if(set)item.suggested=set;
      if(learned)notes.set(item,'Matched from your corrections');
      else if(evidence)notes.set(item,evidence);
      if(item.inspectFinish){
        try{item.finishEvidence=CardFinish.inspect(image,matches[0],checked);}
        catch{item.finishEvidence=null;} // Still keep the identified card.
      }
      resolved(item,matches,checked);
    } catch {resolved(item,[],false);}
    finally {image.width=image.height=0;}
    if(guide)signal(item,guide);
  }
  function nativeScan({token,thumb,text}) {
    const found=token&&items.find(i=>i.token===token);
    const item=found||create('data:image/jpeg;base64,'+thumb,token);
    if(text!==undefined && item.pending){
      resolved(item,Stack.recognize(text).slice(0,120),false);
      if(item.id&&saved())ScanSound.play();
    }
  }
  function native(results) {
    for(const result of results)nativeScan(result);
    if(items.length)review();
    else closeSheet();
  }
  function reviewRow(item) {
    const {key,id,thumb,pending,condition,qty}=item;
    const c=byID.get(id),q=priceFor(id),k=variantOf(item);
    const p=q?.variants[k],variants=c?.language?Regional.options(c):Stack.holoOnly(id)?Binder.options(id):Prints.options(id)?
      {...Binder.variants(id,q,item.variant?[item]:[]),...(['auto','unknown'].includes(k)?{[k]:{title:k==='auto'?'Auto':'Check finish'}}:{})}:
      {...Binder.options(id),...printingOptions(q,k,k==='auto'?'Auto':item.title)};
    const finish=finishNote(item);
    const meta=c?esc([item.autoLanguage&&!c.language&&'English',displayCode(c.set),number(c),c.set.name].filter(Boolean).join(' · ')):pending?'You can keep scanning':'Search by name or number';
    const action=pending?'':`data-do="batch-match" data-id="${key}"`;
    return `<article class="batch-row" id="scan-${key}" data-key="${key}">
      <div class="row scan-class"><div class="scan-report">${report(item)}</div>
        ${bulk&&c&&!pending?`<label class="pick-scan"><input type="checkbox" aria-label="Select scan ${key}" data-select="${key}" ${selected.has(key)?'checked':''}> Select</label>`:''}
      </div>
      <div class="row"><button ${action} class="batch-match" ${pending?'disabled':''}>
        ${thumb?`<img class="shot" src="${thumb}" alt="Your scan">`:'' }
        ${c?cardImage(c):''}
        <span class="batch-info"><strong>${c?esc(c.name):pending?'Reading card…':'Find a match'}</strong>
        <small>${meta}</small>
        ${finish?`<small class="finish-note ${item.variant==='unknown'?'check':''}">${esc(finish)}</small>`:''}
        ${notes.has(item)?`<small role="status">${esc(notes.get(item))}</small>`:''}
        ${!pending?`<span class="link">${c?(item.confirmed?'Change match':'Check match'):'Search'} ${icon('ChevronRight',13)}</span>`:''}</span>
      </button>
      <div class="batch-side"><button class="round plain" data-do="batch-remove" data-id="${key}" aria-label="Remove scan">${icon('Trash2',18)}</button>
      <b>${p?.ask?'Ask '+money(p.ask*qty):p?.market!=null?money(p.market*qty):item.pricing?'…':'—'}</b></div></div>
      ${ballSuggestion(item)?`<button class="link" data-do="batch-ball" data-id="${key}">Use Poké Ball</button>`:''}
      ${c?`<div class="batch-fields">
        <select aria-label="Variant" data-field="variant">${Object.entries(variants).map(([v,o])=>`<option value="${esc(v)}" ${v===k?'selected':''}>${esc(o.title)}</option>`).join('')}</select>
        <select aria-label="Condition" data-field="condition">${conditions.map(s=>`<option ${s===condition?'selected':''}>${s}</option>`).join('')}</select>
        <div class="stepper"><button data-id="${key}" data-do="batch-minus" aria-label="Decrease quantity" ${qty===1?'disabled':''}>${icon('Minus',15)}</button>
        <output>${qty}</output><button data-id="${key}" data-do="batch-plus" aria-label="Increase quantity">${icon('Plus',15)}</button></div>
      </div>`:''}</article>`;
  }
  const needsMatch=item=>!item.id||((item.autoLanguage||languageOf(item)!=='en')&&!item.confirmed);
  function footer() {
    const target=$('#batch-footer');
    if(!target || busy)return;
    const loading=waiting(),unresolved=items.filter(i=>needsMatch(i)&&!i.pending).length;
    const checks=items.filter(i=>i.id&&i.variant==='unknown'&&i.finishSource!=='manual').length;
    let amount=0,priced=0;
    for(const i of items){
      const value=quoteFor(i.id,variantOf(i))?.market;
      if(value!=null){priced+=i.qty;amount+=value*i.qty;}
    }
    const status=readOnly?'Collection storage unavailable':loading?'Reading '+count(loading,'scan')+'…':unresolved?'Match or remove '+count(unresolved,'scan'):
      (priced?money(amount)+' market value':'No market quotes')+(priced<qty()?' · '+(qty()-priced)+' without market quotes':'');
    const review=checks&&!loading&&!unresolved?` · <button data-do="batch-finish">Check ${count(checks,'finish','finishes')}</button>`:'';
    target.innerHTML=`<p role="status">${status}${review}</p>`+primary('batch-save',(reviewOnly?'Add all ':'Add ')+count(qty(),'card')+' to collection','Layers3');
    target.querySelector('[data-do=batch-save]').disabled=!!(readOnly||loading||unresolved||!items.length);
  }
  function review(y=0) {
    Scanner.stop();
    editing=null;
    lesson=null;
    if(!items.length) {closeSheet();return;}
    prepare();
    openSheet(titlebar('Review batch')+`<div class="batch-body">
      <div class="row batch-tools"><button class="link" data-do="batch-more">${icon('ScanLine',17)}Scan more</button>
        <button class="link" data-do="batch-clear">Discard batch</button></div>
      <small id="draft-note"></small><button class="link" id="draft-retry" data-do="batch-retry" hidden>Retry autosave</button>
      <div class="row review-tools"><button class="chip" data-do="batch-filter" aria-pressed="${reviewOnly}"></button>
        <button class="chip" data-do="batch-bulk" aria-pressed="${bulk}">${bulk?'Done':'Bulk edit'}</button></div>
      <div id="bulk-panel" ${bulk?'':'hidden'}>
        <div class="row"><button class="link" data-do="batch-select">Select visible</button><small id="selected-count"></small></div>
        <div class="bulk-fields">
          <select aria-label="Bulk condition" id="bulk-condition"><option value="">Keep condition</option>
            ${conditions.map(c=>`<option>${c}</option>`).join('')}</select>
          <select aria-label="Bulk variant" id="bulk-variant"><option value="">Keep variant</option>
            <option value="normal">Normal</option><option value="holofoil">Holofoil</option><option value="reverse-holofoil">Reverse holofoil</option></select>
        </div>
        <small>Skips incompatible variants and individual edits.</small>
        <button class="secondary" data-do="batch-apply" disabled>Apply to selected</button>
      </div>
      <div id="bulk-result" role="status"><span>${esc(message)}</span>${undo.length?'<button class="link" data-do="batch-undo">Undo</button>':''}</div>
      <p class="note" id="review-empty" hidden>No scans need review. Turn off Review only to see the whole batch.</p>
      <div id="batch-list">${items.map(reviewRow).join('')}</div></div>
      <div class="savebar" id="batch-footer"></div>`,{kind:'batch-sheet'});
    refreshReview();
    saveStatus();
    for(const i of items)if(i.id&&!i.pricing&&!priceFor(i.id))requestPrice(i);
    footer();
    sheet.scrollTop=y;
  }
  function refreshReview(){
    if(!$('#batch-list'))return;
    let checks=0;
    for(const i of items){
      const row=$('#scan-'+i.key);
      if(!row)continue;
      const show=needsCheck(i);
      if(show)checks++;
      row.hidden=reviewOnly&&!show;
      if(row.hidden)selected.delete(i.key);
      const box=row.querySelector('[data-select]');
      if(box)box.checked=selected.has(i.key);
      const tag=row.querySelector('.scan-report'),html=report(i);
      if(tag.innerHTML!==html)tag.innerHTML=html;
    }
    $('#review-empty').hidden=!reviewOnly||!!checks;
    sheet.querySelector('[data-do=batch-filter]').textContent='Review only · '+checks;
    bulkCount();
  }
  const selectable=()=>items.filter(i=>i.id&&!i.pending&&(!reviewOnly||needsCheck(i)));
  function bulkCount(){
    if(!bulk||!$('#bulk-panel'))return;
    $('#selected-count').textContent=selected.size+' selected';
    sheet.querySelector('[data-do=batch-select]').textContent=selected.size&&selected.size===selectable().length?'Clear selection':'Select visible';
    sheet.querySelector('[data-do=batch-apply]').disabled=!selected.size||!($('#bulk-condition').value||$('#bulk-variant').value);
  }
  function editMany(){
    const variant=$('#bulk-variant').value,condition=$('#bulk-condition').value;
    const changes=[];
    let skipped=0;
    for(const i of selectable()){
      if(!selected.has(i.key))continue;
      const before={};
      let skip=false;
      if(condition&&condition!==i.condition){
        if(i.manualCondition)skip=true;
        else {before.condition=i.condition;i.condition=condition;}
      }
      if(variant){
        const options=Binder.plan(byID.get(i.id));
        // Do not turn a general preset into a stamp or another special print.
        const target=Object.keys(options).find(k=>Prints.alias(k)===variant);
        if(i.finishSource==='manual'||!target||!i.confirmed)skip=true;
        else {
          const key=Object.keys(Binder.variants(i.id,priceFor(i.id))).find(k=>Prints.alias(k)===variant)||target;
          Object.assign(before,{variant:i.variant,title:i.title,finishSource:i.finishSource,finishEvidence:i.finishEvidence});
          Object.assign(i,{variant:key,title:options[target].title,finishSource:'bulk',finishEvidence:undefined});
        }
      }
      if(skip)skipped++;
      if(Object.keys(before).length)changes.push({i,before});
    }
    if(changes.length){undo=changes;checkpoint();}
    message=count(changes.length,'scan')+' updated'+(skipped?' · '+skipped+' with skipped edits':'');
    selected.clear();
    review(sheet.scrollTop);
  }
  function undoMany(){
    for(const {i,before} of undo)if(current(i))Object.assign(i,before);
    undo=[];message='Bulk edit undone';selected.clear();checkpoint();review(sheet.scrollTop);
  }
  // A later single-row correction always wins, including after an undo.
  function protect(i,field){
    const change=undo.find(c=>c.i===i);
    if(!change)return;
    if(field==='condition')delete change.before.condition;
    else for(const k of ['variant','title','finishSource','finishEvidence'])delete change.before[k];
  }
  function choices() {
    const query=$('#batch-query').value.trim();
    const language=$('#match-language')?.value??languageOf(editing);
    const set=bySet.get(editing.setHint||editing.suggested||byID.get(editing.id)?.set.id);
    const candidates=editing.candidates.map(id=>byID.get(id)).filter(c=>c&&(!language||(c.language||'en')===language));
    const sameSet=set&&(set.language||'en')===language;
    const byNumber=/^\d{1,3}(?:\/\d{1,3})?$/.test(query)&&sameSet&&set.language;
    const list=query?search(query,byNumber?set.cards:Regional.pool(language)):candidates.length?candidates:
      sameSet&&set.language?set.cards:[];
    $('#batch-options').innerHTML=list.slice(0,60).map(c=>`<button data-do="batch-pick" data-id="${esc(c.id)}">
      ${cardImage(c)}<span>${esc(c.name)}<small>${esc(c.set.name)} · ${esc(number(c))}</small>${query&&c.illustrator?'<small>'+esc(c.illustrator)+'</small>':''}</span>${check(c.id===editing.id)}
      </button>`).join('')||`<p class="note">${query?'No matches. Try another number or name.':'Search the catalog for this card.'}</p>`;
  }
  function change(item) {
    reviewY=sheet.scrollTop;
    editing=item;
    lesson=languageOf(item)==='en'&&HolderLearning.active&&item.thumb&&item.wideTray?Scanner.fromThumbnail(item.thumb,item.tight):null;
    openSheet(`<div class="bar">${round('batch-back','Back to batch','ChevronLeft')}<h2>Choose match</h2></div>
      <div class="batch-body">${item.thumb?`<img class="compare-shot" src="${item.thumb}" alt="Your scan">`:''}
      ${lesson?'<p class="note">Choosing a different English match teaches the scanner on this device.</p>':''}
      ${item.autoLanguage?`<select id="match-language" aria-label="Match language"><option value="">All languages</option>${languageOptions(item.id||item.suggested?languageOf(item):'')}</select>`:''}
      <label class="search">${icon('Search',19)}<input type="search" id="batch-query" placeholder="${esc(item.autoLanguage?'Name, set code or number':languageOf(item)==='en'?'Card, number or illustrator':SetReader.languages[languageOf(item)]+' · Set code or number')}" autocomplete="off"></label>
      ${!item.autoLanguage&&languageOf(item)!=='en'?'<p class="note">Search by printed code and number, e.g. '+esc(({ja:'SV2a 091','zh-cn':'151C 018','zh-tw':'SV2a 009'})[languageOf(item)])+'.</p>':''}
      <div id="batch-options"></div></div>`,{kind:'batch-choices'});
    choices();
  }
  function correct(item,id){
    const key=source(item),pair=byID.get(id)?.language?null:lesson;
    notes.delete(item);
    if(!pair){
      if(HolderLearning.history.some(e=>e.source===key))HolderLearning.forget(key);
      return;
    }
    pair.then(data=>{
      if(!current(item)||item.id!==id||source(item)!==key||!HolderLearning.active)return;
      const learned=HolderLearning.teach(key,id,data);
      notes.set(item,learned?'Learned on this device':data?'Match saved. Could not store the example.':'Match saved. Scan too unclear to learn.');
      update(item);
    });
  }
  async function commit(){
    if(busy || !items.length || items.some(i=>needsMatch(i) || i.pending) || readOnly)return;
    busy=true;
    const total=qty();
    const target=$('#batch-footer');
    target.innerHTML='<p role="status">Saving cards…</p>';
    sheet.inert=true;
    try {
      await persistBatch(items.map(i=>{
        const variant=variantOf(i);
        return {id:i.id,variant,condition:i.condition,qty:i.qty,added:Date.now(),
          title:variant==='auto'?'Auto · awaiting price':quoteFor(i.id,variant)?.title||i.title||Binder.options(i.id)?.[variant]?.title||Stack.label(variant)};
      }),batchID);
      clearBatch(true);
    } catch {
      target.innerHTML='<p role="alert">Couldn’t save. Your batch is still here.</p>'+primary('batch-save','Try again');
      return;
    } finally {busy=false;sheet.inert=false;}
    filter='all';
    navigate({page:'collection',tab:'sets'},true);
    notify(count(total,'card')+' added to collection');
    if(bridge)bridge.postMessage({action:'success'}).catch(()=>{});
  }
  function dismiss(){
    if(busy)return;
    if(editing){review(reviewY);return;}
    if($('#batch-discard') || ($('#viewfinder')&&items.length)) {review();return;}
    closeSheet();
    if(route.page==='home')renderKeepingScroll();
    if(items.length)notify(saved()?'Batch saved. Tap Scan to resume.':'Autosave unavailable. Review before closing.',!saved());
  }
  sheet.addEventListener('change',e=>{if(e.target.id==='match-language')choices();});
  sheet.addEventListener('input',e=>{if(e.target.id==='batch-query') choices();});
  function chooseFinish(item,key,title){
    protect(item,'variant');
    item.variant=key;
    item.title=title;
    item.finishSource='manual';
    delete item.finishEvidence;
    prepare();
    checkpoint();
    update(item);
  }
  sheet.addEventListener('change',e=>{
    if(e.target.dataset.select){
      const key=Number(e.target.dataset.select);
      if(e.target.checked)selected.add(key);else selected.delete(key);
      return bulkCount();
    }
    if(e.target.id==='bulk-condition'||e.target.id==='bulk-variant')return bulkCount();
    const field=e.target.dataset.field;
    if(!field)return;
    const item=items.find(x=>x.key===+e.target.closest('.batch-row').dataset.key);
    if(field==='variant')return chooseFinish(item,e.target.value,e.target.selectedOptions[0].text);
    protect(item,field);
    if(field==='condition')item.manualCondition=true;
    item[field]=e.target.value;
    checkpoint();
    update(item);
  });
  sheet.addEventListener('click',e=>{
    const b=e.target.closest('[data-do^="batch-"]');
    if(!b || busy)return;
    const {do:action,id}=b.dataset;
    const item=items.find(x=>x.key===+id);
    switch(action) {
      case 'batch-filter':
        reviewOnly=!reviewOnly;selected.clear();b.setAttribute('aria-pressed',String(reviewOnly));
        refreshReview();footer();break;
      case 'batch-bulk':
        bulk=!bulk;selected.clear();review(sheet.scrollTop);break;
      case 'batch-select':{
        const list=selectable(),all=selected.size===list.length;
        selected.clear();
        if(!all)for(const i of list)selected.add(i.key);
        refreshReview();break;
      }
      case 'batch-apply':editMany();break;
      case 'batch-undo':undoMany();break;
      case 'batch-toggle':state.batchScan=!enabled();cameraPreferences();save();break;
      case 'batch-review':case 'batch-keep':review();break;
      case 'batch-more':scan(true);break;
      case 'batch-retry':
        for(const entry of [...missingPhotos])storePhoto(entry);
        checkpoint();break;
      case 'batch-ball':{
        const suggestion=ballSuggestion(item);
        if(suggestion)chooseFinish(item,suggestion.key,suggestion.title);
        break;
      }
      case 'batch-finish':{
        const next=items.find(i=>i.id&&i.variant==='unknown'&&i.finishSource!=='manual');
        const field=next&&sheet.querySelector('#scan-'+next.key+' [data-field=variant]');
        field?.scrollIntoView({block:'center'});
        field?.focus({preventScroll:true});
        break;
      }
      case 'batch-save':commit();break;
      case 'batch-clear':
        openSheet(titlebar('Discard this batch?')+`<div id="batch-discard" class="options">
          <p>This removes ${count(items.length,'scan')}. Your collection stays unchanged.</p>
          <button class="danger" data-do="batch-confirm">Discard batch</button><button data-do="batch-keep">Keep reviewing</button></div>`);break;
      case 'batch-confirm':if(clearBatch()){closeSheet();renderKeepingScroll();}break;
      case 'batch-remove':
        if(items.length===1){if(clearBatch()){closeSheet();renderKeepingScroll();}break;}
        items.splice(items.indexOf(item),1);
        missingPhotos.delete(item);
        checkpoint();
        if(!saveError)Drafts.remove(batchID,[item.key]);
        if(route.page==='home')renderKeepingScroll();
        selected.delete(item.key);undo=undo.filter(c=>c.i!==item);
        $('#scan-'+id).remove();prepare();refreshReview();footer();break;
      case 'batch-match':change(item);break;
      case 'batch-back':review(reviewY);break;
      case 'batch-pick':
        if(editing.id!==id) {
          protect(editing,'variant');
          correct(editing,id);
          editing.id=id;
          editing.language=byID.get(id).language||'en';
          editing.suggested=undefined;
          if(editing.language!=='en')editing.inspectFinish=false;
          editing.variant=editing.title=undefined;
          editing.finishSource=undefined;
          // No evidence from the old identity can follow a correction.
          editing.finishEvidence={};
          estimate(editing);
          if(!editing.candidates.includes(id))editing.candidates.unshift(id);
          editing.pricing=false;
          requestPrice(editing);
        }
        editing.confirmed=true;
        checkpoint();
        review(reviewY);break;
      case 'batch-plus':item.qty++;prepare();checkpoint();update(item);break;
      case 'batch-minus':item.qty=Math.max(1,item.qty-1);prepare();checkpoint();update(item);break;
    }
  });
  return {prepare,language:()=>items.at(-1)?.autoLanguage?'auto':items.length?languageOf(items.at(-1)):null,enabled,controls,hasRoom,capture,native,nativeScan,restore,saved,resumeButton,review,dismiss,hasItems:()=>items.length>0};
})();
