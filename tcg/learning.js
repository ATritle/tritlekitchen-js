'use strict';
// A supervised, per-account nearest-neighbor classifier. It learns from
// deliberate corrections only. Never put these private vectors in a sync payload.
globalThis.HolderLearning=(()=>{
  const maxExamples=384,maxPerCard=3,n=220;
  let key='',enabled=true,examples=[],offset=null,unavailable=false;
  const clamp=x=>Math.max(-127,Math.min(127,x));
  function pack(v){
    const bytes=Uint8Array.from(v,x=>clamp(Math.round(x*280))+128);
    return btoa(String.fromCharCode(...bytes));
  }
  function unpack(s){
    if(typeof s!=='string'||s.length!==296)return null;
    const bytes=atob(s);
    if(bytes.length!==n)return null;
    const v=Float32Array.from(bytes,c=>(c.charCodeAt(0)-128)/280);
    const norm=Math.sqrt(dot(v,v));
    if(norm<.65||norm>1.1)return null;
    for(let i=0;i<n;i++)v[i]/=norm;
    return v;
  }
  function dot(a,b){
    let sum=0;
    for(let i=0;i<n;i++)sum+=a[i]*b[i];
    return sum;
  }
  function expand(row){
    if(!Stack.byID.has(row.id)||typeof row.source!=='string')return null;
    const aligned=unpack(row.a),fixed=unpack(row.f);
    if(!aligned||!fixed)return null;
    return {row,aligned,fixed};
  }
  // Fit an additive correction from paired examples and catalog features.
  // Each distinct printing gets one vote. Shrink towards zero with sparse
  // labels and omit badly misaligned or conflicting pairs from this fit.
  function fit(){
    offset=null;
    if(!enabled||!Visual.ready)return;
    const used=new Set(),sum=new Float32Array(n);
    for(const {row,aligned} of examples){
      if(used.has(row.id))continue;
      const ref=Visual.reference(row.id);
      if(!ref||dot(ref,aligned)<.52)continue;
      used.add(row.id);
      for(let j=0;j<n;j++)sum[j]+=ref[j]-aligned[j];
    }
    if(used.size<3)return;
    const scale=Math.min(1/(used.size+4),.22/Math.max(.001,Math.sqrt(dot(sum,sum))));
    offset=sum.map(v=>v*scale);
  }
  function calibrated(input){
    if(!offset||!enabled)return input;
    const target=input.map((v,j)=>v+offset[j]);
    const norm=Math.sqrt(dot(target,target));
    for(let i=0;i<n;i++)target[i]/=norm;
    return target;
  }
  function scope(owner){
    key=owner?'cardvault.holder.v1.'+owner:'';
    enabled=true;examples=[];offset=null;unavailable=false;
    if(!key)return;
    try{
      const data=JSON.parse(localStorage.getItem(key)||'null');
      enabled=data?.enabled!==false;
      if(Array.isArray(data?.rows)){
        for(const row of data.rows.slice(0,maxExamples)){
          try{const e=expand(row);if(e)examples.push(e);}catch{}
        }
      }
    }catch{unavailable=true;enabled=false;}
    fit();
  }
  function persist(rows,on=enabled){
    if(!key)return false;
    try{
      if(rows.length||!on)localStorage.setItem(key,JSON.stringify({enabled:on,rows:rows.map(e=>e.row)}));
      else localStorage.removeItem(key);
    }catch{return false;}
    examples=rows;
    enabled=on;
    unavailable=false;
    fit();
    return true;
  }
  function teach(source,id,pair){
    if(!key||!enabled||!pair||!Stack.byID.has(id))return false;
    const example=expand({source,id,a:pack(pair.aligned),f:pack(pair.fixed)});
    if(!example)return false;
    // Re-editing this scan replaces its old label. Separate scans whose
    // labels disagree stay separate, so neither can win on a near tie.
    let count=1;
    const next=examples.filter(e=>{
      if(e.row.source===source)return false;
      if(e.row.id!==id)return true;
      return ++count<=maxPerCard;
    });
    return persist([example,...next].slice(0,maxExamples));
  }
  function forget(source){
    return persist(examples.filter(e=>e.row.source!==source));
  }
  function erase(){
    const ok=persist([],true);
    examples=[];offset=null;
    return ok;
  }
  function predict(pair){
    if(!pair||!enabled||!examples.length)return null;
    let best=null,second=-1;
    for(const {aligned,fixed,row} of examples){
      const a=dot(pair.aligned,aligned),b=dot(pair.fixed,fixed);
      // Keep a second view at fixed coordinates in case edge alignment fails.
      const score=Math.max(a,b)*.82+Math.min(a,b)*.18;
      if(!best||score>best.score){
        if(best&&best.id!==row.id)second=Math.max(second,best.score);
        best={id:row.id,score};
      }else if(row.id!==best.id)second=Math.max(second,score);
    }
    if(!best||best.score<.76)return null;
    return {...best,margin:best.score-second,confident:best.score>=.885&&best.score-second>=.085};
  }
  function combine(hits,personal){
    if(!personal)return hits;
    const {id,score,margin,confident}=personal;
    const best=hits[0],card=Stack.byID.get(id);
    if(!card)return hits;
    const same=best?.card===card;
    const strongCatalog=CardMatcher.certain(hits,globalThis.CardModel);
    const existing=hits.find(h=>h.card===card);
    const match={...existing,card,personal:score,personalMargin:margin,
      score:existing?.score??0,combined:existing?.combined??0};
    // If two labels share artwork, keep both and ask the text reader.
    // Never use a learned identity as proof of a specific foil treatment.
    const reprint=hits.some(h=>h.card!==card&&h.card.key===card.key&&
      h.combined>=.6&&h.combined>=(existing?.combined??0)-.075);
    const conflict=(!same&&strongCatalog)||reprint;
    match.conflict=!!conflict;
    match.learned=confident&&!conflict;
    const promote=same||(!strongCatalog&&margin>=.04&&(confident||score>(best?.combined||0)+.08))||
      (score>.96&&margin>.09);
    const others=hits.filter(h=>h.card!==card);
    if(promote)return [match,...others];
    // Keep the two leading catalog scores intact for the confidence margin.
    if(existing)return hits;
    others.splice(Math.min(2,others.length),0,match);
    return others;
  }
  return {scope,fit,teach,predict,combine,calibrated,forget,erase,
    toggle:()=>persist(examples,!enabled),clear:()=>persist([]),
    get active(){return !!key&&enabled;},get unavailable(){return unavailable;},
    get count(){return examples.length;},get calibratedReady(){return !!offset;},
    get history(){return examples.map(e=>({source:e.row.source,id:e.row.id}));}};
})();
