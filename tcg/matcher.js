'use strict';
// Common inference path for the camera worker and individual photos.
// The catalog lookup stays cheap. Only the shortlist passes through the network.
globalThis.CardMatcher=(()=>{
  const width=220,limit=48;
  function decode(params){
    if(!params||params.width!==80)return null;
    const bytes=Uint8Array.from(atob(params.weights),ch=>ch.charCodeAt(0));
    if(bytes.length!==params.width*width*4)return null;
    return new Float32Array(bytes.buffer);
  }
  function create(vectors,params){
    const weights=decode(params),memo=new Map();
    // A vertical reflection on the holder's left side can hide enough of
    // a card that it drops out of the usual shortlist. Subtract each
    // column's mean and compare the unobscured eight columns across the
    // catalog. Cache one inverse length per reference, not another index.
    const lengths=new Map();
    function centered(data,start,out,skip){
      let ss=0;
      // A horizontal band of light changes an entire row together. Compare
      // the contrast within that row, independently of the lighting.
      if(skip===-1){
        for(let i=start;i<start+180;i+=10){
          let mean=0;
          for(let j=i;j<i+10;j++)mean+=data[j]/10;
          for(let j=i;j<i+10;j++){
            const v=data[j]-mean;
            ss+=v*v;
            if(out)out[j-start]=v;
          }
        }
        return ss>1e-8?1/Math.sqrt(ss):0;
      }
      for(let ch=start;ch<start+180;ch+=60)for(let i=ch+skip;i<ch+10;i++){
        let mean=0;
        for(let j=i;j<i+60;j+=10)mean+=data[j]/6;
        for(let j=i;j<i+60;j+=10){
          const v=data[j]-mean;
          ss+=v*v;
          if(out)out[j-start]=v;
        }
      }
      return ss>1e-8?1/Math.sqrt(ss):0;
    }
    function glareCandidate(target,skip=2){
      const q=new Float32Array(180),scale=centered(target,0,q,skip);
      if(!scale)return null;
      let norms=lengths.get(skip);
      if(!norms){
        norms=new Float32Array(vectors.length/width);
        for(let i=0;i<norms.length;i++)norms[i]=centered(vectors,i*width,null,skip);
        lengths.set(skip,norms);
      }
      let winner,first=0,second=0;
      for(let i=0,k=0;i<norms.length;i++,k+=width){
        let dot=0;
        // The query sums to zero per column, so the reference column
        // means cancel in this dot product.
        for(let j=0;j<180;j++)dot+=vectors[k+j]*q[j];
        const score=dot*scale*norms[i];
        if(score>first){second=first;first=score;winner=i;}
        else if(score>second)second=score;
      }
      const minimum=skip ? .87 : .71;
      return first>=minimum&&first-second>=.14?{i:winner,score:first}:null;
    }
    function embedding(x,start){
      const out=new Float32Array(params.width);
      let norm=0,k=0;
      for(let i=0;i<out.length;i++){
        let v=0;
        for(let j=0;j<width;j++)v+=x[start+j]*weights[k++];
        const h=Math.tanh(v);
        out[i]=h;
        norm+=h*h;
      }
      const scale=1/Math.max(1e-6,Math.sqrt(norm));
      for(let j=0;j<out.length;j++)out[j]*=scale;
      return out;
    }
    function cached(i){
      if(memo.has(i))return memo.get(i);
      const value=embedding(vectors,i*width);
      if(memo.size>=512)memo.delete(memo.keys().next().value);
      memo.set(i,value);
      return value;
    }
    function rank(target,stripe=false,holder=false){
      const top=[];
      for(let i=0,k=0;k<vectors.length;i++,k+=width){
        let score=0;
        for(let j=0;j<width;j++)score+=vectors[k+j]*target[j];
        if(top.length>=limit&&score<=top[limit-1].score)continue;
        let pos=top.length;
        while(pos>0&&score>top[pos-1].score)pos--;
        top.splice(pos,0,{i,score});
        if(top.length>limit)top.pop();
      }
      if(weights){
        const q=embedding(target,0);
        for(const hit of top){
          const ref=cached(hit.i);
          let similarity=0;
          for(let j=0;j<q.length;j++)similarity+=q[j]*ref[j];
          hit.similarity=similarity;
          hit.combined=(1-params.weight)*hit.score+params.weight*similarity;
        }
        top.sort((a,b)=>b.combined-a.combined);
        // Two editions can share the illustration and layout. One extra
        // comparison of the finalists avoids a higher threshold for all cards.
        if(top[1]&&top[0].combined-top[1].combined<.16){
          const a=top[0].i*width,b=top[1].i*width;
          let overlap=0;
          for(let j=0;j<width;j++)overlap+=vectors[a+j]*vectors[b+j];
          if(overlap>=.90)top[0].similarPrint=true;
        }
      }
      if(top.length&&!certain(top,params)){
        if(stripe&&top[0].combined<.62)top[0].glare=glareCandidate(target);
        // Full-bleed cards have no illustration panel. Check all columns
        // for a reflection before OCR, only for uncertain holder frames.
        // This is a candidate, never a confirmation by itself.
        if(holder&&!top[0].glare&&(!top[0].similarPrint||top[0].combined<.57))
          top[0].fullArt=glareCandidate(target,0);
      }
      if(holder&&top.length&&!top[0].similarPrint&&top[0].combined<.82)
        top[0].band=glareCandidate(target,-1);
      // Retain the true runner-up for the ambiguity check even on weak frames.
      // A Trainer Kit can contain a dozen copies of the same Energy.
      // Include close artwork ties so the number reader can test every copy.
      let count=10;
      if(top[0]?.similarPrint)while(count<top.length&&top[0].combined-top[count].combined<.09)count++;
      return top.slice(0,count);
    }
    return rank;
  }
  // The worker only knows the reference vectors. Once card identities are
  // attached, a second printing with the same title also needs a clear lead.
  function needsPrint(hits){
    const [best,next]=hits;
    return !!best?.similarPrint||!!(best?.card?.key&&best.card.key===next?.card?.key&&
      best.combined-next.combined<.16&&!(best.score>=.9&&best.combined>=.9));
  }
  function certain(hits,params){
    const best=hits[0],next=hits[1];
    if(!best||needsPrint(hits))return false;
    if(!params||best.combined===undefined)
      return best.score>=.89&&best.score-(next?.score||0)>=.085;
    return best.score>=.57&&best.similarity>=.65&&best.combined>=params.minimum&&
      best.combined-(next?.combined||0)>=params.margin;
  }
  return {create,certain,needsPrint};
})();

// Only one request is in flight. Do not build a backlog of stale video frames.
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  let rank;
  self.onmessage=({data})=>{
    if(data.vectors)rank=CardMatcher.create(data.vectors,data.params);
    else self.postMessage(rank(data.target,data.stripe,data.holder));
  };
}
