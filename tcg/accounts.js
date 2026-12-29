'use strict';
// Passwords and the short-lived session live only in this page. Local
// collection, pending changes and thumbnails are partitioned by account ID.
globalThis.Account=(()=>{
  const endpoint='https://aa-card-vault.tritle-aaron.workers.dev';
  const legacyKey='holostack.v1';
  let email='',token='',uid='',revision=0,ready=false,baseline='',dirty=false;
  let timer,job,problem='',starting,legacy=null,closed=false;
  const messages={
    credentials:'Check your email and password or recovery code.',
    register:'Could not create that account. Try signing in or using your recovery code.',
    expired:'Sign in again to finish syncing. Your changes are saved on this device.',
    conflict:'There are newer changes on another device. Sign in again to compare versions.',
    limit:'Too many attempts. Please wait a minute and try again.',
    input:'Use a valid email and a password of 15 to 256 characters.',
    size:'Your collection exceeds the sync limit. Your local changes are still here.',
    snapshot:'Some cards could not be synced. Check your saved entries.',
    storage:'Local storage is unavailable. Keep this page open until sync finishes.',
    profileLink:'Use a public Rare Candy profile or Collectr Showcase link.',
    collectrPrivate:'Collectr shows no public portfolio at this link. Open it in a private tab to check what visitors see. You can still import a file or paste rows below.',
    collectrError:'Could not read this public Showcase. Try again later or use a file.',
    profilePrivate:'That Rare Candy profile is private or unavailable. Check the link and sharing settings.',
    profileError:'Could not read the full public collection. Try again later or use a file.',
    unavailable:'Cannot reach Card Vault. Check your connection and try again.'
  };
  let renewing;
  async function api(action,body={},retry=true) {
    let result;
    try{
      if(bridge){
        result=JSON.parse(await bridge.postMessage({action:'account',route:action,data:JSON.stringify(body),token}));
      }else{
        const response=await fetch(endpoint+'/v1/'+action,{method:'POST',credentials:'omit',redirect:'error',
          signal:AbortSignal.timeout(22000),cache:'no-store',referrerPolicy:'no-referrer',
          headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
          body:JSON.stringify(body)});
        result=await response.json();
        if(!response.ok&&!result.error)throw Error();
      }
    }catch{result={error:'unavailable'};}
    // An iPhone can leave a tab suspended longer than its access session.
    // Renew the token without replacing unsynced edits or their base revision.
    if(result.error==='expired'&&retry&&ready&&!closed&&DeviceLogin.enabled()&&
       ['load','save','password','sales','profile'].includes(action)){
      renewing??=DeviceLogin.restore(api).finally(()=>{renewing=null;});
      const {auth}=await renewing;
      if(auth.uid===uid&&ready&&!closed){
        token=auth.token;
        return api(action,body,false);
      }
    }
    if(result.error)throw Object.assign(Error(messages[result.error]||messages.unavailable),{kind:result.error});
    return result;
  }
  const btn=(id,text,cls='link')=>`<button type="button" class="${cls}" data-account="${id}">${text}</button>`;
  const pass=(name,label,newPass=false)=>`<label>${label}<span class="access-input"><input name="${name}" type="password" autocomplete="${newPass?'new-password':'current-password'}" minlength="15" maxlength="256" required><button type="button" data-account="reveal" aria-label="Show password">${icon('Eye',19)}</button></span></label>`;
  const errorArea='<p class="access-error" role="alert"></p>';
  function frame(title,sub,inside){
    document.body.classList.add('signed-out');
    $('#page').innerHTML=`<section class="access"><div class="access-brand"><img src="icon.png?v=silver1" alt="">A&amp;A Card Vault</div>
      <div class="access-panel">${title==='Sign in'?'<div class="access-art" aria-hidden="true"><img src="art/sv03.5-166.webp" alt=""><img src="art/sv03.5-199.webp" alt=""><img src="art/sv08-238.webp" alt=""></div>':''}<h1>${title}</h1><p class="access-intro">${sub}</p>
      ${inside}</div></section>`;
  }
  function show(mode='login'){
    const create=mode==='signup',reset=mode==='recover';
    const title=create?'Create account':reset?'Reset password':'Sign in';
    const sub=create?'Keep your collection, wishlist and batch progress together across devices.':reset?
      'Enter the recovery code you saved when you created your account.':'Open your collection and pick up where you left off.';
    frame(title,sub,`<form class="access-form" data-task="${mode}" method="post">
      <label>Email address<input required name="email" value="${esc(email)}" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="you@example.com"></label>
      ${reset?'<label>Recovery code<input name="code" required autocomplete="off" autocapitalize="none" spellcheck="false"></label>':''}
      ${pass('password',reset?'New password':'Password',create||reset)}
      <label class="remember"><input type="checkbox" name="remember" checked>Stay signed in on this device</label>
      ${create||reset?'<small>Use at least 15 characters. A passphrase works well.</small>'+pass('confirm','Confirm password',true):btn('recover','Forgot password?')}
      ${create?'<small>Your email is your login ID. We don’t send verification or reset emails. Save the recovery code shown next. Card details sync to Cloudflare. Photos stay on this device.</small>':''}
      ${errorArea}<button type="submit" class="primary">${title}${icon('ArrowRight',19)}</button>
      <div class="access-divider">${mode==='login'?'New to Card Vault?':'Already have an account?'}
      ${mode==='login'?btn('signup','Create account'):btn('login','Sign in')}</div></form>`);
  }
  async function begin(callback){
    starting=callback;
    if(!DeviceLogin.enabled()){show();return;}
    frame('Opening your vault','Checking this device…','');
    let saved;
    try{saved=await DeviceLogin.restore(api);}
    catch(error){
      if(error.kind==='expired')await DeviceLogin.clear();
      show();
      $('.access-error').textContent=error.kind==='expired'?'Please sign in again.':'Couldn’t reconnect. Refresh to retry or sign in below.';
      return;
    }
    email=saved.email;
    try{await enter(saved.auth);}
    catch(error){frame('Couldn’t open your vault',esc(error.message),btn('restart','Try again','primary'));}
  }
  function decision(title,text,yes,no){
    return new Promise(resolve=>{
      frame(title,text,`<div class="access-form"><button class="primary" id="yes">${yes}</button>${no?'<button class="secondary" id="no">'+no+'</button>':''}</div>`);
      $('#yes').onclick=()=>resolve(true);
      if(no)$('#no').onclick=()=>resolve(false);
    });
  }
  async function recovery(code) {
    await decision('Save your recovery code',`You’ll need this code to reset your password. Keep it in your password manager. It won’t be shown again.<code class="recovery-code">${esc(code)}</code>`,'I saved my code');
  }
  function status(){
    return problem?messages[problem]||messages.unavailable:dirty?'Syncing changes…':'Saved to account';
  }
  function paint(){
    for(const el of document.querySelectorAll('[data-sync-status]')){
      el.textContent=status();
      el.classList.toggle('warning',!!problem);
    }
    const banner=$('#sync-warning');
    if(banner){
      banner.hidden=!problem;
      banner.textContent=problem?status():'';
    }
  }
  function meta() {
    localStorage.setItem(storeKey+'.sync',JSON.stringify({rev:revision,dirty}));
  }
  function snapshot(){
    const draft=Drafts.read();
    const saved=draft?.id!==state.lastBatch?draft:null;
    const rows=(saved?.items||[]).filter(i=>!i.pending).map(i=>({
      key:i.key,id:i.id,qty:i.qty,condition:i.condition,variant:i.variant,title:i.title,
      confirmed:!!i.confirmed,manualFinish:i.finishSource==='manual'||undefined,manualCondition:i.manualCondition||undefined,
      // Preserve the scan mode separately from the resolved printing in older draft schemas.
      candidateIDs:[...(i.autoLanguage?['language-auto']:[]),
        ...(i.language&&i.language!=='en'&&i.language!=='auto'&&!i.id?['language-'+i.language]:i.candidates||[])].slice(0,12)
    }));
    return {entries:state.entries,wishlist:state.wishlist,hidden:!!state.hidden,
      scanMode:state.scanMode||'holder',autoScan:state.autoScan!==false,batchScan:state.batchScan!==false,
      lastBatch:state.lastBatch||null,draft:rows.length?{id:saved.id,items:rows}:null,binders:state.binders};
  }
  // Keep bulk imports within the account worker's save request limit.
  function fits(entries,binders=state.binders){
    const body={rev:revision,value:{...snapshot(),entries,binders}};
    return new TextEncoder().encode(JSON.stringify(body)).length<=1800000;
  }
  function changed() {
    if(!ready||closed)return;
    if(!dirty&&JSON.stringify(snapshot())===baseline)return;
    dirty=true;
    try{meta();}catch{problem='storage';}
    paint();
    clearTimeout(timer);
    timer=setTimeout(flush,250);
  }
  async function flush() {
    clearTimeout(timer);
    if(!ready||closed)return false;
    if(job){await job;return !dirty||(!problem&&flush());}
    if(!dirty)return true;
    job=(async()=>{
      try{
        await writes;
        const value=snapshot(),json=JSON.stringify(value);
        if(json!==baseline){
          const result=await api('save',{rev:revision,value});
          revision=result.rev;
          baseline=json;
        }
        dirty=JSON.stringify(snapshot())!==baseline;
        problem='';
        meta();
      }catch(err){
        problem=err.kind||'storage';
        if(problem==='unavailable')timer=setTimeout(flush,15000);
      }finally{paint();}
    })();
    await job;
    job=null;
    return !dirty||(!problem&&flush());
  }
  function parseData(raw){
    if(!raw)return null;
    const data=JSON.parse(raw);
    if(data.binders!==undefined&&(!Array.isArray(data.binders)||data.binders.some(b=>
      !b||typeof b.id!=='string'||typeof b.name!=='string'||!Array.isArray(b.pages)||!b.pages.length||
      (b.size!==undefined&&![4,9,12,16].includes(b.size))||
      b.pages.some(page=>!Array.isArray(page)||page.length!==(b.size??9)||page.some(p=>
        p!==null&&typeof p!=='string'&&!(typeof p?.id==='string'&&typeof p.variant==='string'))))))
      throw Error('Unable to read these binders. The saved copy has been kept.');
    if(!Array.isArray(data.entries)||!Array.isArray(data.wishlist)||data.entries.some(e=>!byID.has(e.id))||
       data.wishlist.some(id=>!byID.has(id)))throw Error('Unable to read this collection. The saved copy has been kept.');
    return data;
  }
  async function readState(owner=''){
    return parseData(bridge?await bridge.postMessage({action:'load',owner}):localStorage.getItem(owner?storeKey:legacyKey));
  }
  function unpack(value,prices={}){
    const {draft,...settings}=value;
    const data=parseData(JSON.stringify({...settings,prices}));
    return {data,draft:draft&&{id:draft.id,items:draft.items.map(({candidateIDs,manualFinish,...fields})=>({
      ...fields,pending:false,finishSource:manualFinish?'manual':undefined,autoLanguage:!!candidateIDs?.includes('language-auto'),
      language:byID.get(fields.id)?.language||candidateIDs?.find(x=>/^language-(ja|zh-cn|zh-tw)$/.test(x))?.slice(9)||'en',
      candidates:candidateIDs?.filter(id=>byID.has(id))||[]
    }))}};
  }
  async function localImport(){
    if(localStorage.getItem('cardvault.imported.v1'))return null;
    const data=await readState();
    const draft=Drafts.read();
    if(!data?.entries.length&&!data?.wishlist.length&&!draft?.items?.length)return null;
    const accept=await decision('Bring in this device’s cards?',
      `Before sign-in, this device saved ${count(data?.entries.reduce((n,e)=>n+e.qty,0)||0,'card')}, ${count(data?.wishlist.length||0,'wishlist item')} and ${count(draft?.items?.length||0,'scan')}. Import only if they’re yours.<br><br>They’ll be combined with <b>${esc(email)}</b>. Matching quantities keep the larger count.`,
      'Import into my account','Leave on this device');
    if(!accept)return null;
    const shots=await Promise.all((draft?.items||[]).map(item=>Drafts.photo(draft.id,item.key)));
    return {data,draft,shots};
  }
  async function enter(auth) {
    if(!auth.token||!auth.uid)throw Error('The account service did not respond. Try again.');
    token=auth.token;uid=auth.uid;revision=auth.rev;
    storeKey='cardvault.user.'+uid;
    if(auth.code)await recovery(auth.code);
    legacy=await localImport();
    Drafts.scope(uid);
    HolderLearning.scope(uid);
    const cache=await readState(uid);
    const m=JSON.parse(localStorage.getItem(storeKey+'.sync')||'null');
    let useServer=!!auth.value&&(!cache||!m||m.rev!==auth.rev);
    const previous=Drafts.read();
    let draft=previous;
    const pending=draft?.items.some(i=>i.pending);
    if(useServer&&(m?.dirty||pending)&&cache) {
      const localCount=cache.entries.reduce((n,e)=>n+e.qty,0);
      const remoteCount=auth.value.entries.reduce((n,e)=>n+e.qty,0);
      useServer=await decision('Choose a saved version',
        `This device has unsynced changes and the account has newer edits. The version you choose will replace the other collection, binders, wishlist and batch.<br><br>Account · ${count(remoteCount,'card')} · ${count(auth.value.binders?.length||0,'binder')} · ${count(auth.value.draft?.items.length||0,'scan')}<br>This device · ${count(localCount,'card')} · ${count(cache.binders?.length||0,'binder')} · ${count(draft?.items.length||0,'scan')}`,
        'Use account version','Use this device’s version');
    }
    let value=cache||{entries:[],prices:{},wishlist:[],hidden:false};
    if(useServer) {
      const latest=unpack(auth.value,cache?.prices);
      value=latest.data;
      draft=latest.draft;
    }
    if(legacy) {
      if(legacy.data) {
        const source=legacy.data;
        if(!auth.value&&!cache)value={...source,entries:[]};
        for(const e of source.entries) {
          const existing=value.entries.find(x=>keyOf(e)===keyOf(x));
          if(existing)existing.qty=Math.max(e.qty,existing.qty);
          else value.entries.push({...e});
        }
        value.wishlist=[...new Set([...value.wishlist,...source.wishlist])];
        value.prices={...source.prices,...value.prices};
      }
      if(legacy.draft&&legacy.draft.id!==value.lastBatch){
        if(!draft)draft={id:legacy.draft.id,items:[]};
        let key=draft.items.reduce((n,i)=>Math.max(n,i.key),0);
        for(const [i,row] of legacy.draft.items.entries()) {
          if(draft.id===legacy.draft.id&&draft.items.some(v=>v.key===row.key))continue;
          const item={...row,key:++key,thumb:legacy.shots[i]};
          if(item.thumb)Drafts.stash(draft.id,item,()=>{});
          draft.items.push(item);
        }
      }
    }
    const draftUpdated=Binder.normalizeFinishes(value,draft);
    state=value;
    await writeState(state);
    if(useServer||legacy||draftUpdated)Drafts.save(draft?.id,draft?.items||[]);
    // Remove obsolete photos only after the incoming version is saved locally.
    if(useServer&&previous){
      const retained=new Set(draft?.id===previous.id?draft.items.map(i=>i.key):[]);
      const removed=previous.items.map(i=>i.key).filter(k=>!retained.has(k));
      if(removed.length)Drafts.remove(previous.id,removed);
    }
    baseline=auth.value?JSON.stringify(auth.value):'';
    dirty=JSON.stringify(snapshot())!==baseline;
    meta();
    if(legacy)localStorage.setItem('cardvault.imported.v1',uid);
    legacy=null;ready=true;
    document.body.classList.remove('signed-out');
    $('#page').replaceChildren();
    await starting();
    if(dirty)changed();
    paint();
  }
  function settingsBlock() {
    return `<button class="account-row" data-account="manage"><span>${esc(email)}<small data-sync-status>${esc(status())}</small></span>${icon('ChevronRight',18)}</button>`;
  }
  function manage() {
    openSheet(titlebar('Your account')+`<div class="options account-menu">
      <strong>${esc(email)}</strong><small data-sync-status>${esc(status())}</small>
      <small>${DeviceLogin.enabled()?'Staying signed in on this device · Sign out to forget it.':'Signed in for this session only.'}</small>
      <button data-account="sync">Sync now ${icon('RefreshCw',19)}</button>
      <button data-account="password">Change password ${icon('ChevronRight',19)}</button>
      <button data-account="logout">Sign out ${icon('ArrowRight',19)}</button>
      <p>Cards, wishlist, scanner preferences and recognized batch progress sync to your account. Camera images stay on this device.</p>
      <button class="danger" data-account="delete">Delete account</button>${errorArea}</div>`);
    paint();
  }
  function sensitive(mode) {
    const del=mode==='delete';
    openSheet(titlebar(del?'Delete account?':'Change password')+`<form method="post" class="access-form account-form" data-task="${mode}">
      <p class="note">${del?'This permanently deletes your account and synced cards. It cannot be undone.':'Choose a new passphrase of at least 15 characters. Other sessions will be signed out.'}</p>
      ${pass('password','Current password')}
      ${del?'<label>Type DELETE to confirm<input name="confirm" autocomplete="off" required pattern="DELETE"></label>':pass('next','New password',true)+pass('confirm','Confirm password',true)}
      ${errorArea}<button type="submit" class="primary ${del?'destructive':''}">${del?'Permanently delete':'Update password'}</button></form>`);
  }
  function restart(){
    closed=true;ready=false;token='';
    Scanner.stop();
    document.body.replaceChildren();
    location.reload();
  }
  async function signout(){
    await writes;
    if(!await flush()&&!confirm('Some edits are only on this device. Sign out and sync them the next time you sign in?'))return;
    await DeviceLogin.clear();
    try{await api('logout');}catch{}
    restart();
  }
  document.addEventListener('submit',async e=>{
    const form=e.target,mode=form.dataset.task;
    if(!mode)return;
    e.preventDefault();
    const data=Object.fromEntries(new FormData(form));
    const message=form.querySelector('.access-error'),button=form.querySelector('[type=submit]');
    if(button.disabled)return;
    message.textContent='';
    button.disabled=true;
    try {
      if(mode!=='delete'&&data.confirm!==undefined&&data.confirm!==(data.next||data.password))
        throw Error('Passwords don’t match.');
      if(mode==='delete'){
        if(data.confirm!=='DELETE')throw Error('Type DELETE to confirm.');
        closed=true;
        await api('delete',{password:data.password});
        await DeviceLogin.clear();
        const draft=Drafts.read();
        if(draft)Drafts.remove(draft.id,draft.items.map(i=>i.key));
        Drafts.save(null,[]);
        HolderLearning.erase();
        localStorage.removeItem(storeKey);
        localStorage.removeItem(storeKey+'.sync');
        if(bridge)await bridge.postMessage({action:'save',owner:uid,data:''});
        restart();
      }else if(mode==='password'){
        const result=await api(mode,{password:data.password,next:data.next});
        openSheet(titlebar('New recovery code')+`<div class="options"><p>Store this code in your password manager. Your previous code no longer works.</p><code class="recovery-code">${esc(result.code)}</code></div>`);
      }else {
        email=data.email.trim().toLowerCase();
        const keys=data.remember?await DeviceLogin.generate():null;
        const result=await api(mode,{email,password:data.password,code:data.code,publicKey:keys?.publicKey});
        const saved=await DeviceLogin.save(email,result.device,keys);
        form.reset();
        await enter(result);
        if(data.remember&&!saved)notify('Signed in for this session only. Device storage is unavailable.',true);
      }
    }catch(error){
      if(mode==='delete')closed=false;
      if(form.isConnected)message.textContent=error.message;
      else frame('Couldn’t open your vault',esc(error.message),btn('restart','Try again','primary'));
    }finally{button.disabled=false;}
  });
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-account]');
    if(!b)return;
    const mode=b.dataset.account;
    if(mode==='reveal'){
      const input=b.previousElementSibling,visible=input.type==='text';
      input.type=visible?'password':'text';
      b.setAttribute('aria-label',visible?'Show password':'Hide password');
      b.innerHTML=icon(visible?'Eye':'EyeOff',19);
    }else if(mode==='logout')await signout();
    else if(mode==='restart')restart();
    else if(mode==='manage')manage();
    else if(mode==='sync'){
      b.disabled=true;
      try{
        if(await flush()){
          const result=await api('load');
          if(result.rev!==revision) {
            if(confirm('Account updates are available. Reload to sync?'))restart();
          }else b.textContent='Up to date';
        }else if(['expired','conflict'].includes(problem)&&confirm(status()))restart();
      }catch(error){sheet.querySelector('.access-error').textContent=error.message;}
      finally{b.disabled=false;}
    }else if(['delete','password'].includes(mode))sensitive(mode);
    else show(mode);
  });
  addEventListener('online',flush);
  document.addEventListener('visibilitychange',()=>{if(ready)flush();});
  return {begin,changed,fits,settingsBlock,profile:(username,cursor,source,byId)=>api('profile',{username,cursor,source,byId}),sales:product=>api('sales',{product}),
    get owner(){return uid;},get active(){return ready&&!closed;},flush};
})();
