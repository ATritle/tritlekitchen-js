'use strict';
// A device proves possession of its non-exportable private key on each launch.
// Neither the password nor a reusable session token is persisted in web storage.
globalThis.DeviceLogin=(()=>{
  const flag='cardvault.remembered.v1';
  const encode=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const enabled=()=>{try{return localStorage.getItem(flag)==='yes';}catch{return false;}};
  function storage(op,value){
    return new Promise((resolve,reject)=>{
      const open=indexedDB.open('cardvault-device',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('credentials');
      open.onerror=open.onblocked=()=>reject(Error('Device storage unavailable'));
      open.onsuccess=()=>{
        const db=open.result;
        try{
          const tx=db.transaction('credentials',op==='read'?'readonly':'readwrite');
          const store=tx.objectStore('credentials');
          const request=op==='write'?store.put(value,'current'):op==='clear'?store.delete('current'):store.get('current');
          tx.oncomplete=()=>resolve(request.result);
          tx.onabort=()=>reject(tx.error);
        }catch(error){reject(error);}
        finally{db.close();}
      };
    });
  }
  async function generate(){
    try{
      const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
      return {privateKey:pair.privateKey,publicKey:encode(await crypto.subtle.exportKey('raw',pair.publicKey))};
    }catch{return null;}
  }
  async function clear(){
    try{localStorage.removeItem(flag);}catch{}
    try{await storage('clear');}catch{}
  }
  async function save(email,device,pair){
    if(device&&pair)try{
      await storage('write',{email,device,key:pair.privateKey});
      localStorage.setItem(flag,'yes');
      return true;
    }catch{}
    if(enabled())await clear();
    return false;
  }
  async function restore(api){
    const item=await storage('read');
    if(!item?.key||item.key.extractable||!item.device)throw Object.assign(Error(),{kind:'expired'});
    const {device,key,email}=item;
    const {nonce}=await api('challenge',{device});
    const payload=new TextEncoder().encode('A&A Card Vault v1:'+nonce);
    const signature=encode(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,payload));
    const auth=await api('resume',{device,nonce,signature});
    return {auth,email};
  }
  return {enabled,clear,generate,save,restore};
})();

