'use strict';
// Write a small batch manifest synchronously after every change. A new crop
// has a temporary copy in local storage until its IndexedDB transaction commits.
// Closing the page mid-recognition can therefore resume the job from the crop.
globalThis.Drafts=(()=>{
  let key='cardvault.draft.v1';
  function scope(owner){key='cardvault.draft.v1.'+owner;}
  const slot=(id,index)=>key+'.'+id+'.'+index;
  let database;
  function photos() {
    if(!database)database=new Promise((resolve,reject)=>{
      const r=indexedDB.open('cardvault-drafts',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('crops');
      r.onerror=r.onblocked=()=>reject(Error('Cannot open crop store'));
      r.onsuccess=()=>{
        r.result.onversionchange=()=>{r.result.close();database=null;};
        resolve(r.result);
      };
    });
    return database;
  }
  async function transaction(mode,action) {
    const db=await photos();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('crops',mode);
      const req=action(tx.objectStore('crops'));
      tx.oncomplete=()=>resolve(req?.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function stash(id,item,onStored) {
    const name=slot(id,item.key);
    let staged=false;
    try {localStorage.setItem(name,item.thumb);staged=true;}catch{}
    transaction('readwrite',store=>store.put(item.thumb,name))
      .then(()=>{if(staged)localStorage.removeItem(name);else onStored();})
      .catch(()=>{});
    return staged;
  }
  async function photo(id,key) {
    const name=slot(id,key);
    try {
      const value=localStorage.getItem(name) || await transaction('readonly',store=>store.get(name));
      if(typeof value==='string' && /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(value))return value;
    }catch{}
    return '';
  }
  function remove(id,keys) {
    const names=keys.map(k=>slot(id,k));
    for(const name of names)try{localStorage.removeItem(name);}catch{}
    transaction('readwrite',store=>{for(const name of names)store.delete(name);}).catch(()=>{});
  }
  function read() {
    return JSON.parse(localStorage.getItem(key)||'null');
  }
  function save(id,items) {
    const value=items.map(({thumb,pricing,candidates,...fields})=>({...fields,candidates:candidates?.slice(0,60)}));
    if(value.length)localStorage.setItem(key,JSON.stringify({id,items:value}));
    else localStorage.removeItem(key);
    Account.changed();
  }
  return {scope,read,save,photo,stash,remove};
})();
