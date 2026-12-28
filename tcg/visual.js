'use strict';
// Each reference is 110 bytes of quantized contrast, keyed by TCGdex ID.
// The top artwork and lower layout are compared separately so a dark tray
// doesn't bias ranking toward dark cards. No camera pixels leave this page.
globalThis.Visual=(()=>{
  const size=220;
  let vectors,loading,rankFeatures;
  const cards=[],covered=new Map();
  function normalize(a,start,end,weight){
    let mean=0,sum=0;
    for(let i=start;i<end;i++)mean+=a[i];
    mean/=end-start;
    for(let i=start;i<end;i++)sum+=(a[i]-mean)**2;
    const scale=weight/Math.sqrt(Math.max(1,sum));
    for(let i=start;i<end;i++)a[i]=(a[i]-mean)*scale;
  }
  function balance(a,i=0){
    for(let k=0;k<3;k++)normalize(a,i+k*60,i+(k+1)*60,Math.sqrt(.28));
    normalize(a,i+180,i+220,.4);
  }
  async function unpack(){
    const source=globalThis.artIndex;
    if(!source?.length)throw Error('Artwork index unavailable');
    source.push(...(globalThis.PrintDetails?.extra||[]));
    const data=new Float32Array(source.length*size);
    for(let i=0;i<source.length;i++){
      const [id,encoded]=source[i],card=Stack.byID.get(id);
      if(!card||encoded.length!==148)continue;
      const bytes=atob(encoded),offset=cards.length*size;
      if(bytes.length!==size/2)continue;
      for(let j=0;j<bytes.length;j++){
        const byte=bytes.charCodeAt(j);
        data[offset+2*j]=(byte>>4)-8;
        data[offset+2*j+1]=(byte&15)-8;
      }
      balance(data,offset);
      covered.set(id,cards.length);cards.push(card);
      if(i%1600===1599)await new Promise(resolve=>setTimeout(resolve,0));
    }
    globalThis.artIndex=null;
    vectors=data.subarray(0,cards.length*size);
    rankFeatures=CardMatcher.create(vectors,globalThis.CardModel);
    HolderLearning.fit();
  }
  function warm(){
    const load=src=>new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=src;script.async=true;
      script.onload=resolve;script.onerror=reject;document.head.append(script);
    });
    return loading??=Promise.all([load('art-index.js?v=gallery2'),load('print-index.js?v=digits1')])
      .then(unpack).catch(()=>{loading=null;});
  }
  function reference(id){
    const i=covered.get(id);
    if(i===undefined||!vectors)return null;
    return vectors.subarray(i*size,(i+1)*size);
  }
  function sample(image,area){
    const w=160,h=224,canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    if(area)ctx.drawImage(image,...area,0,0,w,h);
    else ctx.drawImage(image,0,0,w,h);
    const pixels=ctx.getImageData(0,0,w,h).data;
    canvas.width=canvas.height=0;
    const a=new Float32Array(size);
    function region(y0,height,rows,art){
      for(let y=0;y<rows;y++)for(let x=0;x<10;x++){
        const y1=Math.round((y0+y*height/rows)*h),y2=Math.round((y0+(y+1)*height/rows)*h);
        const x1=Math.round((.075+x*.085)*w),x2=Math.round((.075+(x+1)*.085)*w);
        let r=0,g=0,b=0;
        for(let j=y1;j<y2;j++)for(let k=x1;k<x2;k++){
          const i=(j*w+k)*4;
          r+=pixels[i];g+=pixels[i+1];b+=pixels[i+2];
        }
        const idx=y*10+x,n=(x2-x1)*(y2-y1);
        if(art){a[idx]=r/n;a[60+idx]=g/n;a[120+idx]=b/n;}
        else a[180+idx]=(.3*r+.6*g+.1*b)/n;
      }
    }
    region(.11,.41,6,true);region(.54,.36,4,false);
    if(image.panel){
      let stripe=0;
      for(let i=0;i<180;i++)stripe+=a[i]*(i%10<2?1/36:-1/144);
      a.stripe=stripe>32;
    }
    let contrast=0;
    for(let i=0;i<180;i++)contrast+=Math.abs(a[i]-a[i%60<30?i+30:i-30]);
    balance(a);
    a.detail=contrast/180;
    return a;
  }
  function hits(rows,image){
    const band=rows?.[0]?.band;
    if(band&&image?.tight&&image.width){
      const card=cards[band.i],candidate=rows.find(r=>r.i===band.i);
      // Require support from the layout or the original match. A row
      // comparison alone cannot distinguish printings with identical art.
      if(!Energy.type(card)&&!globalThis.PrintDetails?.peers[card.id]&&
          (candidate===rows[0]||band.score>.90&&columnContrast(sample(image),reference(card.id),180,40)>.48)){
        const first={card,score:band.score,combined:band.score,glareVerified:true};
        return [first,...rows.filter(r=>r.i!==band.i).map(r=>({...r,card:cards[r.i]}))];
      }
    }
    const alternate=rows?.[0]?.glare;
    const full=rows?.[0]?.fullArt||alternate;
    if(full&&image?.tight&&image.width){
      const card=cards[full.i];
      if(/ ex$/i.test(card.name)){
        // Test a disjoint region below the illustration. Require a strong
        // margin over the entire catalog and agreement with the layout.
        const frame=sample(image),ref=reference(card.id);
        const body=columnContrast(frame,ref,180,40);
        const art=alternate?columnContrast(frame,ref):full.score;
        if((art>=.86&&body>=.72)||(art>=.71&&body>=.61&&
            globalThis.Stamps?.corroborates(image,card.id))){
          const first={card,score:art,combined:art,glareVerified:true};
          return [first,...rows.filter(r=>r.i!==full.i).map(r=>({...r,card:cards[r.i]}))];
        }
      }
    }
    if(alternate&&image?.panel&&image.width){
      const card=cards[alternate.i];
      const code=CardFinish.readCode(image,card.set.id,true);
      if(code?.side&&Math.max(code.light,code.dark)>.61&&Math.abs(code.light-code.dark)>.26&&
        !Energy.type(card)&&columnContrast(sample(image),reference(card.id))>=.65){
        const first={card,score:alternate.score,combined:alternate.score,glareVerified:true};
        return [first,...rows.filter(row=>row.i!==alternate.i).map(row=>({...row,card:cards[row.i]}))];
      }
    }
    if(!rows?.length||(rows[0].score<.48&&!(rows[0].combined>.58)))return [];
    const ranked=rows.map(row=>({...row,card:cards[row.i]}));
    const [best,next]=ranked;
    // With glare and no panel, a common Trainer layout can overwhelm the
    // artwork. Require agreement inside the rows of the illustration.
    if(image?.tight&&!image.panel&&best.combined<.79&&next&&best.combined-next.combined<.18&&
        CardMatcher.certain(ranked,globalThis.CardModel)&&!band){
      const frame=sample(image),ref=reference(best.card.id);
      let dot=0,aa=0,bb=0;
      for(let i=0;i<180;i+=10){
        let x=0,y=0;
        for(let j=i;j<i+10;j++){x+=frame[j]/10;y+=ref[j]/10;}
        for(let j=i;j<i+10;j++){
          const a=frame[j]-x,b=ref[j]-y;
          dot+=a*b;aa+=a*a;bb+=b*b;
        }
      }
      if(dot<.58*Math.sqrt(aa*bb))best.conflict=true;
    }
    if(image?.tight&&image.panel&&next&&best.card.key===next.card.key&&
       best.combined-next.combined<.04&&next.combined>=.76&&next.score>=.7&&
       best.combined-(ranked[2]?.combined||0)>.08&&numbers.has(best.card.id)&&numbers.has(next.card.id)){
      const choice=resolvePair(image,best.card,next.card);
      if(choice){
        if(choice===next.card)[ranked[0],ranked[1]]=[next,best];
        ranked[0].printVerified=true;
      }
      // An obscured or contradictory number must not fall through to
      // confirmation by the set box alone.
      return ranked;
    }
    globalThis.PrintMatch?.resolve(image,ranked);
    if(!ranked[0].printVerified&&CardMatcher.needsPrint(ranked))
      globalThis.Collector?.resolve(image,ranked);
    if(ranked[0].detailVerified||ranked[0].checkStamp)return ranked;
    // Reused illustrations can be too close for visual confirmation. Check
    // the printed set box on the same frame, only for strong cross-set ties.
    if(image?.width&&next&&best.card.key===next.card.key&&CardMatcher.needsPrint(ranked)&&
       best.score>=.90&&best.combined>=.90&&best.score-next.score>.006&&best.combined-next.combined>.01&&
       !ranked.slice(1).some(h=>h.card.set===best.card.set&&best.combined-h.combined<.16)){
      const code=CardFinish.readCode(image,best.card.set.id,true);
      if(code?.setConfirmed||(code?.setMargin>.025&&Math.max(code.light,code.dark)>.78&&best.score>.95))
        best.printVerified=true;
    }
    return ranked;
  }
  function trainingPair(image,wide){
    const aligned=sample(image),fixed=sample(wide);
    if(aligned.detail<5||fixed.detail<4)return null;
    return {aligned,fixed};
  }
  function queryData(image,wide){
    if(!wide||!HolderLearning.active||!HolderLearning.count)return {target:sample(image)};
    const pair=trainingPair(image,wide);
    if(!pair)return {target:sample(image)};
    return {target:HolderLearning.calibrated(pair.aligned),personal:HolderLearning.predict(pair)};
  }
  function rank(image,wide){
    const {target,personal}=queryData(image,wide);
    return HolderLearning.combine(vectors?hits(rankFeatures(target,target.stripe&&!personal,image.tight&&!personal),image):[],personal);
  }
  // A sleeve edge or internal frame can win the border search. Try a small
  // set of plausible crops before invoking OCR on a low-confidence capture.
  async function refine(wide,rows,valid){
    if(!wide||!vectors||certain(rows)||rows[0]?.personal>.88||rows[0]?.combined>.8)return rows;
    const pool=new Map(rows.map(hit=>[hit.card.id,hit]));
    const w=wide.width,h=wide.height;
    const scales=[[0,0,.895],[0,0,.845],[0,0,.956],[0,-.043,.895],[0,.043,.895],[-.043,0,.895],[.043,0,.895]];
    for(const [dx,dy,s] of scales){
      if(!valid())return [];
      const target=sample(wide,[w*((1-s)/2+dx),h*((1-s)/2+dy),w*s,h*s]);
      for(const hit of hits(rankFeatures(target))){
        const old=pool.get(hit.card.id);
        if(!old||hit.combined>old.combined)pool.set(hit.card.id,{...hit,extraCrop:true});
      }
      if(pool.size&&[...pool.values()].some(h=>h.combined>.89))break;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    return [...pool.values()].sort((a,b)=>b.combined-a.combined).slice(0,12);
  }
  function certain(rows){
    if(rows[0]?.learned)return true;
    if(rows[0]?.extraCrop&&rows[0].combined<.78)return false;
    if(rows[0]?.conflict||rows[0]?.checkStamp)return false;
    if(rows[0]?.glareVerified||rows[0]?.printVerified)return true;
    return CardMatcher.certain(rows,globalThis.CardModel);
  }
  // The holder can cast a vertical shadow or a stripe of glare. Compare
  // changes down each column of the RGB illustration or the separate
  // grayscale text layout, removing the average cast per channel.
  function columnContrast(a,b,start=0,span=60){
    if(!a||!b)return 0;
    let dot=0,aa=0,bb=0;
    const end=start+span*(start===0?3:1);
    for(let ch=start;ch<end;ch+=span)for(let i=ch;i<ch+10;i++){
      let x=0,y=0;
      for(let k=i;k<i+span;k+=10){x+=a[k];y+=b[k];}
      for(let k=i;k<i+span;k+=10){
        const u=a[k]-x/(span/10),v=b[k]-y/(span/10);
        dot+=u*v;aa+=u*u;bb+=v*v;
      }
    }
    return dot/Math.sqrt(Math.max(1e-8,aa*bb));
  }
  // Check the printed Ancient/Future lettering only for catalog entries
  // whose public image has the same panel. These are not variant stamps.
  const traits=new Map(),numbers=new Map();
  function normalized(bits){
    const ref=Float32Array.from(atob(bits),s=>s.charCodeAt(0));
    const mean=ref.reduce((a,b)=>a+b,0)/ref.length;
    const norm=Math.sqrt(ref.reduce((n,x)=>n+(x-mean)**2,0));
    for(let i=0;i<ref.length;i++)ref[i]=(ref[i]-mean)/norm;
    return ref;
  }
  for(const {ids,bits,numbers:prints} of Object.values(globalThis.TraitLogos||{})){
    const ref=normalized(bits);
    for(const id of ids)traits.set(id,ref);
    for(const [id,code] of Object.entries(prints))numbers.set(id,normalized(code));
  }
  function traitScore(image,id){
    const ref=traits.get(id);
    if(!ref)return 0;
    const canvas=document.createElement('canvas'),w=canvas.width=49,h=canvas.height=19;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,-106,-19,160,224);
    const p=ctx.getImageData(0,0,w,h).data;
    canvas.width=canvas.height=0;
    const gray=new Float32Array(w*h);
    for(let i=0;i<gray.length;i++)gray[i]=(p[4*i]+2*p[4*i+1]+p[4*i+2])*.25;
    let best=0;
    // At holder resolution half a pixel can move a whole letter stroke.
    for(let y=0;y<=8;y+=.5)for(let x=0;x<=8;x+=.5){
      let sum=0,sq=0,dot=0,k=0;
      const first=Math.floor(y)*w+Math.floor(x),dx=Number(x%1!==0),dy=y%1?w:0;
      for(let j=0;j<11;j++)for(let i=0;i<41;i++){
        const at=first+j*w+i;
        const v=(gray[at]+gray[at+dx]+gray[at+dy]+gray[at+dx+dy])*.25;
        sum+=v;sq+=v*v;dot+=ref[k++]*v;
      }
      best=Math.max(best,dot/Math.sqrt(Math.max(k*100,sq-sum*sum/k)));
    }
    return best;
  }
  // A few Prismatic Evolutions reprints reuse both illustration and logo.
  // Resolve only a clear two-card tie. Require the set lettering and the
  // complete printed fraction to agree on the same candidate.
  function resolvePair(image,a,b){
    if(a.set===b.set||traits.get(a.id)!==traits.get(b.id)||traitScore(image,a.id)<.62)return;
    const canvas=document.createElement('canvas'),w=canvas.width=70,h=canvas.height=34;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,-53,-518,400,560);
    const p=ctx.getImageData(0,0,w,h).data;
    canvas.width=canvas.height=0;
    const gray=new Float32Array(w*h);
    for(let i=0;i<gray.length;i++)gray[i]=(p[4*i]+2*p[4*i+1]+p[4*i+2])*.25;
    for(let i=0;i<gray.length-w-1;i++)gray[i]=(gray[i]+gray[i+1]+gray[i+w]+gray[i+w+1])*.25;
    function match(card){
      const ref=numbers.get(card.id);
      let best=0;
      for(let y=0;y<=20;y++)for(let x=0;x<=20;x++){
        let sum=0,sq=0,dot=0,k=0;
        for(let j=0;j<14;j+=2)for(let i=0;i<50;i+=2){
          const v=gray[(y+j)*w+x+i];
          sum+=v;sq+=v*v;dot+=v*ref[k++];
        }
        best=Math.max(best,dot/Math.sqrt(Math.max(k*100,sq-sum*sum/k)));
      }
      return best;
    }
    const first=match(a),second=match(b);
    const best=Math.max(first,second),gap=Math.abs(first-second);
    // The dark strip above outlined digits is the same on both prints.
    // For near-exact fractions compare the residual error as well as the
    // raw margin, and require a wider lead from the set box below.
    const outlined=best>.91&&gap>.035&&gap>.52*(1-best);
    if(best<.71||(!outlined&&gap<.085))return;
    const selected=first>second?a:b,other=first>second?b:a;
    const code=CardFinish.readCode(image,selected.set.id,true);
    const alternate=CardFinish.readCode(image,other.set.id);
    if(!(code?.setMargin>.01)||!alternate)return;
    const lead=Math.max(code.light,code.dark)-Math.max(alternate.light,alternate.dark);
    if(lead>(gap<.085 ? .075 : .05))return selected;
  }
  // Only corroborate the leading candidate on a tracked standard layout.
  // Require the same winner under both comparisons and a distinct set code.
  function panelMatch(image,rows){
    const best=rows[0];
    if(!image.panel||!best||best.conflict||best.checkStamp||best.personal||best.extraCrop||
       (CardMatcher.needsPrint(rows)&&best.card.set.id===rows[1]?.card.set.id)||
       !rows[1]||!['sv','me'].includes(best.card.set.series)||Energy.type(best.card))return false;
    const gap=best.combined-rows[1].combined;
    const standard=best.score>=.55&&best.combined>=.62&&gap>=.12;
    const trait=traits.has(best.card.id)&&best.score>=.49&&best.combined>=.58&&gap>=.10&&
      !CardMatcher.needsPrint(rows);
    if(!standard&&!trait)return false;
    const target=sample(image);
    const score=columnContrast(target,reference(best.card.id));
    if(score<.72)return false;
    const lead=score-Math.max(...rows.slice(1).map(r=>columnContrast(target,reference(r.card.id))));
    if(lead<.10)return false;
    const code=CardFinish.readCode(image,best.card.set.id,true);
    // At reduced resolution similar codes lose separation. Only accept a
    // closer runner-up if the artwork independently clears a higher bar.
    if(standard&&(code?.setConfirmed||(code?.setMargin>.025&&score>=.90&&
       best.combined>=.67&&gap>=.20)))return true;
    // Foil can hide part of the artwork. Require strong agreement on the
    // remaining illustration, a distinct set code and the expected logo.
    return trait&&score>=.78&&lead>=.14&&code?.setMargin>.035&&
      Math.max(code.light,code.dark)>.75&&traitScore(image,best.card.id)>=.62;
  }
  // One worker per open viewfinder. Photos and restored drafts can still be
  // recognized independently. A worker failure falls back to the local ranker.
  function live(){
    let worker,pending,timeout,personal,source,closed=false;
    function finish(rows){
      clearTimeout(timeout);
      const resolve=pending;
      pending=null;
      resolve?.(HolderLearning.combine(hits(rows,source),personal));
      personal=source=null;
    }
    function dispose(){
      worker?.terminate();
      worker=null;
      finish([]);
    }
    warm().then(()=>{
      if(!vectors||closed||typeof Worker==='undefined')return;
      try{
      worker=new Worker('matcher.js?v=digits1');
        worker.onmessage=e=>finish(e.data);
        worker.onerror=e=>{e.preventDefault();dispose();};
        worker.postMessage({vectors,params:globalThis.CardModel});
      }catch{dispose();}
    });
    return {
      query(image,wide){
        if(closed||pending||!vectors)return null;
        const data=queryData(image,wide);
        const {target}=data;
        personal=data.personal;
        const stripe=!!target.stripe&&!personal,holder=!!image.tight&&!personal;
        if(!worker)return Promise.resolve(HolderLearning.combine(hits(rankFeatures(target,stripe,holder),image),personal));
        source=image;
        return new Promise(resolve=>{
          pending=resolve;
          timeout=setTimeout(dispose,1200);
          try{worker.postMessage({target,stripe,holder},[target.buffer]);}
          catch{dispose();}
        });
      },
      get available(){return !closed&&!pending&&!!vectors;},
      close(){closed=true;dispose();}
    };
  }
  // A strong title plus a distinctive illustration can resolve reflections
  // without reading tiny numbers. A near-tied reprint still needs its number.
  function titleMatch(hits,text,image){
    if(!hits.length||!text||hits[0]?.conflict||hits[0]?.checkStamp)return null;
    const names=[];
    for(const line of text.split(/\r?\n/)){
      const words=Stack.clean(line).split(' '),last=words.at(-1);
      names.push(words.join(''));
      // The HP icon just after the name often produces a short, stray token.
      // Keep meaningful printing suffixes such as ex and V intact.
      if(words.length>1&&last.length<=3&&!/^(?:ex|gx|v|max|lv|tag|vstar|vmax)$/.test(last)){
        const prefix=words.slice(0,-1).join('');
        if(prefix.length>=5)names.push(prefix);
      }
    }
    // A rainbow can obscure most of a holo illustration. A complete OCR
    // title, a verified set box and a unique printing in that set can
    // support the leading match without guessing a collector number.
    const lead=hits[0],card=lead.card;
    if(image?.panel&&lead.score>=.52&&card.key.length>=5&&
       Stack.clean(text).replaceAll(' ','')===card.key&&
       card.set.cards.filter(c=>c.key===card.key).length===1&&
       CardFinish.readCode(image,card.set.id,true)?.setConfirmed)return lead;
    const hit=hits.find(h=>h.score>=.64&&h.score>=hits[0].score-.04&&names.includes(h.card.key));
    if(!hit||hit.card.key.length<4||
       (CardMatcher.needsPrint(hits)&&hits[1]?.card.key===card.key))return null;
    const stem=k=>k.replace(/(?:ex|gx|vmax|vstar|v)$/,'');
    if(hits.some(h=>h!==hit&&h.score>hit.score-.10&&stem(h.card.key)===stem(hit.card.key)))return null;
    return hit;
  }
  function choices(hits){
    const best=hits[0].card;
    return [...new Set([best,...hits.slice(1).filter(x=>x.score>.7).map(x=>x.card),
      ...Stack.all.filter(c=>c.key===best.key),...hits.map(x=>x.card)])].slice(0,120);
  }
  return {warm,live,rank,refine,certain,panelMatch,titleMatch,choices,trainingPair,reference,has:id=>covered.has(id),get ready(){return !!vectors;}};
})();
