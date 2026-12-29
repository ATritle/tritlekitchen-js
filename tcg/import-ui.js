'use strict';
globalThis.ImportSheet=(()=>{
  let session;
  const labels={id:'Card ID',name:'Card name',set:'Set name',code:'Set code',num:'Card number',qty:'Quantity',finish:'Variant',
    language:'Language',condition:'Condition',group:'Portfolio or folder',grade:'Grade',wish:'Watchlist',game:'Game',edition:'Edition'};
  const tabs={ready:'Ready',review:'Review',skip:'Skipped'};
  const size=30;
  const option=(v,title,on)=>`<option value="${esc(v)}" ${on?'selected':''}>${esc(title)}</option>`;
  const btn=(action,label,kind='link')=>`<button class="${kind}" data-import="${action}">${label}</button>`;
  const desc=c=>esc([c.set.name,number(c)].join(' · '));
  const label=r=>[r.name,r.set||r.code,r.num,r.finish,r.language,r.condition,r.grade].filter(Boolean).join(' · ')||r.id||'No card details';
  const alert=msg=>{
    const el=$('#import-alert');
    if(el){el.textContent=msg;el.hidden=false;el.scrollIntoView({block:'nearest'});}
  };
  const show=(title,body,actions='')=>{
    openSheet(titlebar(title)+`<div class="imp-body">${body}</div>${actions?'<div class="savebar">'+actions+'</div>':''}`,
      {kind:'import-sheet'});
  };
  const error='<p id="import-alert" class="imp-error" role="alert" hidden></p>';
  function start(){
    session={owner:Account.owner,group:'',lang:'',add:false,tab:'ready',page:0};
    show('Import collection',`
      <div class="imp-intro">${icon('Layers3',32)}<div><strong>Bring your cards with you</strong>
      <p>Paste a public Rare Candy or Collectr link, or choose a CSV or TSV export from DEX, Collectr or another tracker.</p></div></div>
      <label>Public profile link<input type="url" id="imp-profile" placeholder="https://rarecandy.com/profile/…" autocapitalize="none" autocomplete="off" spellcheck="false"></label>
      ${error}${btn('profile','Preview public collection','primary')}
      <p id="imp-progress" role="status">For Collectr, copy the link from Portfolio Sharing. Both profile IDs and @usernames work. Only public Pokémon singles are included.</p>
      <div class="imp-divider">Or import a file</div>
      <input id="import-file" type="file" hidden accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain">
      ${btn('file',icon('ArrowUp',20)+'Choose a file','secondary')}
      <details><summary>Paste spreadsheet data</summary><textarea id="import-paste" aria-label="Paste rows with headers" placeholder="Set,Number,Name,Quantity" rows="4"></textarea>
      ${btn('paste','Preview pasted rows','secondary')}</details>
      <details><summary>Which columns do I need?</summary>
      <p>Include a header row. Use set name or code with the card number or name, or a Card Vault ID. Include quantity, condition, language and variant when available.</p>
      ${btn('template','Download CSV template')}</details>
      <p class="imp-foot">Your file is read on this device. Only the cards you confirm are saved and synced. Prices come from Card Vault. Notes, grades, purchase costs and folders stay in the source file.</p>`);
  }
  async function shared(){
    const s=session,link=VaultImport.profileLink($('#imp-profile').value);
    if(!link)return alert('Paste a public Rare Candy profile or Collectr Showcase link.');
    if(!Account.active||s.owner!==Account.owner)return alert('Sign in to Card Vault first.');
    $('#import-alert').hidden=true;
    const progress=$('#imp-progress');
    progress.textContent='Reading public cards…';
    sheet.querySelectorAll('button[data-import],input,textarea').forEach(el=>el.disabled=true);
    try{
      const table=await VaultImport.profile(link,Account.profile,(loaded,total)=>{
        if(session!==s||!progress.isConnected)return false;
        progress.textContent='Reading '+loaded+' of '+total+' public listings…';
        return true;
      });
      if(!table||session!==s||!progress.isConnected)return;
      s.table=table;s.file='@'+table.handle;s.map=table.map;s.shared=link.source;
      build();
    }catch(e){
      if(session!==s||!progress.isConnected)return;
      progress.textContent='No cards have been imported.';
      sheet.querySelectorAll('button[data-import],input,textarea').forEach(el=>el.disabled=false);
      alert(e.message);
    }
  }
  function load(text,name){
    const s=session;
    s.table=VaultImport.parse(text);
    s.file=name;s.map={...s.table.map};s.rows=null;
    if(!['id','name','num'].some(k=>s.map[k]>=0))return mapping();
    build();
  }
  async function file(input){
    const s=session,f=input.files?.[0];if(!f)return;
    input.value='';
    try{
      if(f.size>VaultImport.limit)throw Error('Choose a file under 12 MB.');
      const bytes=await f.arrayBuffer();
      if(session===s&&input.isConnected)load(VaultImport.decode(new Uint8Array(bytes)),f.name);
    }catch(e){if(session===s)alert(e.message);}
  }
  function build(){
    const s=session;
    s.rows=VaultImport.review(s.table,s.map,s.lang,priceFor);
    s.groups=[...new Set(s.rows.map(r=>r.source.group).filter(Boolean))];
    s.group='';s.page=0;s.tab=s.rows.some(r=>r.status==='review')?'review':'ready';
    review();
  }
  function mapping(){
    const s=session,t=s.table;
    show('Match columns',`<p>${esc(s.file)} · ${count(t.records.length,'row')}</p>
      <p>Choose the matching headers. The first row is shown as an example. ${s.edited?'Applying a new mapping resets your row edits.':''}</p>
      <div class="imp-grid">${Object.entries(labels).map(([field,title])=>`
        <label>${title}<select data-column="${field}">${option(-1,'Ignore',s.map[field]<0)}
        ${t.headers.map((h,i)=>option(i,(h||'Column '+(i+1))+' · '+(t.records[0][i]||'').slice(0,38),s.map[field]===i)).join('')}</select></label>`).join('')}</div>
      <label>Language if missing<select id="import-lang">${option('','Match by set',!s.lang)}${languageOptions(s.lang)}</select></label>`,
      error+btn('apply','Preview rows','primary')+btn(s.rows?'cancel-map':'start','Back'));
  }
  function review(y=0){
    const s=session,p=s.plan=VaultImport.plan(s.rows,state.entries,s.add,s.group);
    if(!p.lines[s.tab].length)s.tab=Object.keys(tabs).find(k=>p.lines[k].length)||'ready';
    const list=p.lines[s.tab];
    s.page=Math.min(s.page,Math.max(0,Math.ceil(list.length/size)-1));
    const offset=s.page*size;
    const status=p.invalid?'Quantity exceeds the collection limit. Edit the affected rows.':
      p.overlap?(s.add?'Includes '+copyCount(p.overlap)+' already owned.':'Excludes '+copyCount(p.overlap)+' already owned.'):'';
    const missing=p.lines.review.length+p.lines.skip.length;
    show('Review import',`
      <div class="imp-file"><span>${badge(s.table.source)} ${esc(s.file)}</span>${s.shared?btn('start','Change link'):btn('map','Match columns')}</div>
      ${s.groups.length?`<label>Portfolio or folder<select id="import-group">${option('','All groups',!s.group)}${s.groups.map(g=>option(g,g,g===s.group)).join('')}</select></label>`:''}
      <label>When you already own a card<select id="import-policy">
        ${option('missing','Only add missing copies',!s.add)}${option('add','Add all copies',s.add)}</select></label>
      <p>${s.add?'All file quantities will be added to your current quantities.':'Keep the higher quantity for each card, variant and condition.'}
      ${status?' '+esc(status):''}</p>
      ${s.shared?`<p>Confirm this is your collection. ${s.shared==='collectr'?'Only the public Showcase listings are included. Collectr may show just the first 30. Check variants and condition.':'Rare Candy shares totals by card. Check the suggested variants and Near mint condition before importing.'}${s.table.excluded?' '+count(s.table.excluded,'other listing')+' excluded.':''}</p>`:'<p>Missing fields default to one copy, Near mint and the standard available variant. Tap a row to check or edit it.</p>'}
      <div class="imp-tabs">${Object.entries(tabs).map(([tab,text])=>`<button data-import="tab" data-tab="${tab}" aria-pressed="${s.tab===tab}">${text} <b>${p.lines[tab].length}</b></button>`).join('')}</div>
      <div id="import-list">${list.slice(offset,offset+size).map(row=>{
        const c=byID.get(row.id);
        const subtitle=row.status==='ready'?esc(row.title+' · '+row.condition):esc(row.reason);
        const body=`<span class="imp-info"><strong>${esc(c?.name||row.source.name||row.source.id||'Row '+row.line)}</strong>
        <small>${c?desc(c):esc(label(row.source))}</small>
        <small class="imp-${row.status}">${subtitle}</small></span>
        <b>${Number.isSafeInteger(row.qty)?'×'+row.qty:''}</b>`;
        if(row.status==='skip'&&!row.manual)return `<div class="imp-row">${body}</div>`;
        return `<button class="imp-row" data-import="edit" data-line="${row.line}">${body}${icon('ChevronRight',16)}</button>`;
      }).join('')}</div>
      ${list.length>size?`<div class="row">${s.page?btn('prev','Previous'):''}<p>${offset+1}–${Math.min(offset+size,list.length)} of ${list.length}</p>${offset+size<list.length?btn('next','Next'):''}</div>`:''}
      ${btn('start',s.shared?'Use another link or file':'Choose another file')}`,
      error+`<p>${missing?count(missing,'row')+' left out. ':''}${p.added?count(p.changes.size,'printing')+' to update':p.invalid?'Check quantities':'No new copies to add'}</p>
      <button class="primary" data-import="save" ${!p.added||p.invalid||readOnly?'disabled':''}>${icon('Plus',19)}Import ${copyCount(p.added)}</button>`);
    sheet.scrollTop=y;
  }

  function edit(row){
    const s=session;
    s.y=sheet.scrollTop;s.row=row;
    const r=row.source;
    show('Check card',`
      <div class="imp-source"><b>Row ${row.line}${r.group?' · '+esc(r.group):''}</b><p>${esc(label(r))} ${esc(r.id)}</p>
      ${row.reason?`<p class="imp-review">${esc(row.reason)}</p>`:''}</div>
      <label>Find a card<input type="search" id="imp-query" placeholder="Set code, number or name" autocomplete="off"></label>
      <div id="imp-hits"></div><div id="imp-card"></div>
      <div class="imp-grid"><label>Condition<select id="imp-condition">${conditions.map(v=>option(v,v,row.condition===v)).join('')}</select></label>
      <label>Copies<input type="number" id="imp-qty" inputmode="numeric" min="1" max="${Binder.maxQty}" value="${Number.isSafeInteger(row.qty)?row.qty:1}"></label></div>`,
      error+btn('accept','Use this card','primary')+`<div class="row">${btn('back','Cancel')}${btn('skip','Skip row')}</div>`);
    pick(row.id);
    if(row.choices)hits(row.choices.map(id=>byID.get(id)));
  }
  function pick(id){
    const s=session,c=byID.get(id);s.pick=c;
    const options=c?VaultImport.variants(c,priceFor):{};
    $('#imp-card').innerHTML=c?`<div class="imp-item">${cardImage(c)}<div><strong>${esc(c.name)}</strong><p>${desc(c)}</p></div></div>
      <label>Variant<select id="imp-variant">${Object.entries(options).map(([k,v])=>option(k,v.title,id===s.row.id&&k===s.row.variant)).join('')}</select></label>`:'';
    sheet.querySelector('[data-import="accept"]').disabled=!c;
    $('#imp-hits').replaceChildren();
  }
  function hits(cards){
    $('#imp-hits').innerHTML=cards.slice(0,40).map(c=>`<button class="imp-row" data-import="pick" data-id="${esc(c.id)}">
      <span class="imp-info"><strong>${esc(c.name)}</strong><small>${desc(c)}</small></span>${icon('Plus',16)}</button>`).join('')||'<p>No matches. Try a set code and number.</p>';
  }
  function applyRow(skip){
    const s=session,row=s.row;
    if(skip){
      row.manual=true;row.status='skip';row.reason='Skipped by you';
    }else{
      const qty=Number($('#imp-qty').value);
      if(!Number.isSafeInteger(qty)||qty<1||qty>Binder.maxQty)return alert('Enter a whole number of copies between 1 and '+Binder.maxQty.toLocaleString()+'.');
      const variant=$('#imp-variant').value;
      const title=VaultImport.variants(s.pick,priceFor)[variant]?.title;
      if(!title)return alert('Choose a variant.');
      Object.assign(row,{id:s.pick.id,qty,variant,title,condition:$('#imp-condition').value,status:'ready',reason:'',choices:null});
    }
    s.edited=true;review(s.y);
  }
  function template(){
    const file='Set,Number,Name,Quantity,Variant,Condition,Language\r\n';
    if(bridge)return bridge.postMessage({action:'share',data:file}).catch(()=>alert('Unable to share the template.'));
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([file],{type:'text/csv;charset=utf-8'}));
    link.download='Card Vault import.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  }
  async function save(){
    const s=session;
    if(!s||s.saving||!s.plan?.added||s.plan.invalid)return;
    s.saving=true;
    const button=sheet.querySelector('[data-import="save"]');
    button.textContent='Saving…';button.disabled=true;
    const task=writes.then(async()=>{
      if(session!==s||!Account.active||s.owner!==Account.owner||readOnly)throw Error('Your account changed. Reopen the import.');
      const p=VaultImport.plan(s.rows,state.entries,s.add,s.group);
      if(p.invalid||p.added!==s.plan.added||[...p.changes].some(([k,e])=>s.plan.changes.get(k)?.qty!==e.qty)){
        review();throw Error('The collection changed. Check the updated totals and try again.');
      }
      if(!Account.fits(p.entries))throw Error('That would exceed the account storage limit. Try a smaller selection.');
      const prices={...state.prices},ids=new Set();
      for(const {id} of p.changes.values())if(!byID.get(id).language){
        ids.add(id);
        if(!prices[id]&&priceFor(id))prices[id]=priceFor(id);
      }
      await writeState({...state,entries:p.entries,prices});
      state.entries=p.entries;
      for(const id of ids)if(!state.prices[id]&&prices[id])state.prices[id]=prices[id];
      Account.changed();
      return [...ids];
    });
    writes=task.catch(()=>{});
    try{
      const ids=await task;
      const left=s.plan.lines.review.length+s.plan.lines.skip.length;
      session=null;
      closeSheet();renderKeepingScroll();
      notify('Imported '+copyCount(s.plan.added)+(left?' · '+count(left,'row')+' left out':''));
      refresh(ids,false);
    }catch(e){
      s.saving=false;button.textContent='Retry import';button.disabled=false;
      alert(e.name==='Error'?e.message:'This device couldn’t save the import. Check your storage and retry.');
    }
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-import]'),s=session;
    if(!b||!s||s.saving)return;
    const action=b.dataset.import;
    try{
      switch(action){
        case 'profile':shared();break;
        case 'file':$('#import-file').click();break;
        case 'paste':load($('#import-paste').value,'Pasted rows');break;
        case 'template':template();break;
        case 'start':start();break;
        case 'map':mapping();break;
        case 'cancel-map':review();break;
        case 'apply':
          s.map=Object.fromEntries([...sheet.querySelectorAll('[data-column]')].map(el=>[el.dataset.column,+el.value]));
          s.lang=$('#import-lang').value;s.edited=false;build();break;
        case 'tab':s.tab=b.dataset.tab;s.page=0;review();break;
        case 'prev':case 'next':s.page+=action==='next'?1:-1;review();break;
        case 'edit':edit(s.rows[+b.dataset.line-2]);break;
        case 'pick':pick(b.dataset.id);$('#imp-query').value='';break;
        case 'back':review(s.y);break;
        case 'accept':case 'skip':applyRow(action==='skip');break;
        case 'save':save();break;
      }
    }catch(e){alert(e.message);}
  });
  document.addEventListener('change',e=>{
    const s=session;if(!s||s.saving)return;
    const el=e.target;
    if(el.id==='import-file')file(el);
    if(el.id==='import-policy'){s.add=el.value==='add';review();}
    if(el.id==='import-group'){s.group=el.value;s.page=0;review();}
  });
  document.addEventListener('input',e=>{
    const el=e.target;
    if(el.id!=='imp-query'||!session)return;
    clearTimeout(session.timer);
    session.timer=setTimeout(()=>{
      if(!el.isConnected)return;
      if(el.value.trim())hits(search(el.value.trim()));
      else $('#imp-hits').replaceChildren();
    },180);
  });
  function dismiss(){
    if(!session?.saving){session=null;closeSheet();}
  }
  return {start,dismiss};
})();
