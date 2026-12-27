'use strict';
// Evaluate a sparse grid on the existing alignment preview. The same features
// are used offline by Tools/train-holder.cjs. No extra camera readback.
globalThis.HolderFrames=(()=>{
  const regions=[[.12,.025,.79,.105,3],[.085,.14,.915,.53,7],[.04,.913,.35,.985,2],[.65,.913,.96,.985,2]];
  function features(p,w,h,region){
    const [x1,y1,x2,y2,step]=regions[region];
    const stride=w*4;
    let edge=0,fine=0,sharp=0,white=0,black=0,flat=0,sum=0,sq=0,count=0;
    for(let y=Math.floor(y1*h);y<y2*h;y+=step){
      for(let x=Math.floor(x1*w);x<x2*w;x+=step){
        const i=y*stride+x*4+1;
        const v=p[i],l=p[i-4],r=p[i+4],t=p[i-stride],b=p[i+stride];
        const lap=Math.abs(4*v-l-r-t-b);
        const contrast=Math.abs(r-l)+Math.abs(t-b);
        edge+=Math.min(100,contrast);
        fine+=Math.min(120,lap);
        if(lap>42)sharp++;
        if(contrast+lap<5)flat++;
        if(v>244&&p[i-1]>240&&p[i+1]>240)white++;
        if(v<12)black++;
        sum+=v;sq+=v*v;count++;
      }
    }
    const sd=Math.sqrt(Math.max(0,sq/count-(sum/count)**2));
    // When an exposed title above the front card shifts the crop, the
    // outside rim at its lower edge is usually replaced by interior text.
    let rim=0,mismatch=0,samples=0;
    if(region>=2){
      for(let x=Math.floor(.10*w);x<.9*w;x+=5){
        const k=4*(Math.floor(h*.985)*w+x),top=4*(Math.floor(h*.015)*w+x);
        for(let c=0;c<3;c++){
          rim+=Math.min(80,Math.abs(p[k+c-8]-p[k+c+8]));
          mismatch+=Math.abs(p[k+c]-p[top+c]);samples++;
        }
      }
    }
    return [edge/count,fine/count,fine/(edge+count),sharp/count,white/count,black/count,flat/count,sd,
      rim/(samples||1),mismatch/(samples||1)];
  }
  function measure(p,w,h){
    const weights=globalThis.HolderWeights;
    const scores=regions.map((_,i)=>{
      const f=features(p,w,h,i);
      let v=0;
      for(let j=0;j<f.length;j++)v+=f[j]*weights[j];
      return v;
    });
    const [title,art,left,right]=scores;
    return {title,art,left,right};
  }
  function quality(scores,card,energy){
    const series=card?.set.series;
    const number=energy||['sv','me','swsh','sm'].includes(series)?scores.left:
      series?scores.right:Math.max(scores.left,scores.right);
    return energy ? .8*number+.2*scores.art:.43*number+.29*scores.title+.28*scores.art;
  }
  // Second-pass number crops only. Subtract local illumination and sharpen
  // dark strokes without flipping the polarity when a shadow crosses them.
  function enhance(p,w,h){
    const a=new Float32Array(w*h),stride=w+1,sum=new Float64Array(stride*(h+1));
    for(let y=0;y<h;y++){
      let row=0;
      for(let x=0;x<w;x++){
        const k=y*w+x,i=4*k;
        const v=a[k]=.3*p[i]+.6*p[i+1]+.1*p[i+2];
        row+=v;
        sum[(y+1)*stride+x+1]=row+sum[y*stride+x+1];
      }
    }
    const radius=Math.max(6,Math.min(18,Math.round(h*.27)));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const k=y*w+x,v=a[k];
      const left=Math.max(0,x-radius),right=Math.min(w,x+radius+1);
      const top=Math.max(0,y-radius),bottom=Math.min(h,y+radius+1);
      const mean=(sum[bottom*stride+right]-sum[top*stride+right]-sum[bottom*stride+left]+
        sum[top*stride+left])/((right-left)*(bottom-top));
      const lap=4*v-(a[k-w]??v)-(a[k+w]??v)-(x?a[k-1]:v)-(x+1<w?a[k+1]:v);
      p[4*k]=p[4*k+1]=p[4*k+2]=213+3.9*(v-mean)+1.3*lap;
    }
  }
  const score=h=>h?.combined??h?.score??0;
  // A narrow crop can include one digit of noise from a set mark or rarity
  // icon, and OCR often reads the slash as 7. Require all six printed
  // digits and a single plausible artwork match. For review suggestions only.
  function recoverNumber(lines,hits){
    if(!hits.length||hits[0].learned||hits[0].conflict)return null;
    const readings=lines.map(s=>s.replace(/\s/g,''));
    const exact=readings.filter(s=>/^\d{1,3}\/\d{1,3}$/.test(s));
    const choices=hits.slice(0,3).filter(h=>{
      const {num,set}=h.card;
      if(h.conflict||score(h)<Math.max(.60,score(hits[0])-.06)||
         !['sv','me'].includes(set.series)||!/^\d{1,3}$/.test(num)||
         !set.official||!/^\d{1,3}$/.test(set.official))return false;
      const number=String(num).padStart(3,'0'),count=String(set.official).padStart(3,'0');
      if(exact.some(s=>s!==number+'/'+count))return false;
      const pattern=new RegExp('^\\d?'+number+'[7/]'+count+'\\d?$');
      return readings.some(s=>pattern.test(s));
    });
    return choices.length===1?choices[0].card:null;
  }
  // Retain just one full-resolution crop and at most three tiny shortlists.
  // Release the pixels on every new hold, never mix two different cards.
  class RecentFrames {
    constructor(){this.reset();}
    reset(){
      this.anchor=null;
      this.discard();
    }
    discard(){
      if(this.best)this.best.frame.width=this.best.frame.height=0;
      this.best=null;
      this.votes=[];
    }
    sync(anchor,at){
      if(anchor!==this.anchor||at-this.last>220)this.reset();
      this.anchor=anchor;
      this.last=at;
      if(this.best&&at-this.best.at>270){
        this.best.frame.width=this.best.frame.height=0;
        this.best=null;
      }
      this.votes=this.votes.filter(v=>at-v.at<=270);
    }
    // A well-tracked print with repeated, unambiguous votes can finish on
    // the third distinct frame. Uncertain IDs still take the usual route.
    offer(frame,at,hits,clear,metrics,energy=null){
      const top=hits[0],id=energy||top?.card.id;
      if(!id||top?.conflict||(!energy&&!clear&&score(top)<.59)){
        this.discard();
        return;
      }
      if(this.best&&this.best.energy!==!!energy)this.discard();
      const strong=!!clear&&score(top)>=.83&&score(top)-score(hits[1])>=.10;
      this.votes.push({id,at,strong,hits});
      if(this.votes.length>3)this.votes.shift();
      const q=quality(metrics,top?.card,energy);
      const old=this.best;
      if(old&&old.id===id){
        if(old.clear&&!clear)return;
        if(old.clear===!!clear&&old.q>q+.15&&score(old.hits[0])>=score(top)-.065)return;
      }
      if(old)old.frame.width=old.frame.height=0;
      this.best={frame,id,at,q,hits,energy:!!energy,clear:!!clear};
    }
    energyID(energy){
      const print=energy?.print||(energy?.art?.score>.89&&energy.art.id);
      return print?energy.type+'/'+print:null;
    }
    reliable(id){
      return this.votes.length===3&&this.votes.every(v=>v.id===id&&v.strong);
    }
    take(current,id,metrics,requireClear=false,energy=false){
      const best=this.best;
      if(!best||best.id!==id||requireClear&&!best.clear||
         this.votes.filter(v=>v.id===id).length<2)return null;
      // For the fallback, compare with the new frame at the instant of capture.
      if(metrics&&best.q<=quality(metrics,best.hits[0]?.card,energy)+.35)return null;
      this.best=null;
      if(current!==best.frame)current.width=current.height=0;
      return best;
    }
    // Break close artwork ties for review only. Do not modify confirmation
    // thresholds or let repeated frames override a correction or printed ID.
    suggestion(hits){
      if(this.votes.length<2||!hits.length||hits[0].learned||hits[0].conflict)return null;
      const options=hits.slice(0,3).filter(h=>score(h)>=score(hits[0])-.055);
      let best=null;
      for(const option of options){
        const id=option.card.id;
        if(this.votes.filter(v=>v.id===id).length<2)continue;
        let total=score(option);
        for(const v of this.votes)total+=score(v.hits.find(h=>h.card.id===id));
        if(!best||total>best.total)best={total,card:option.card};
      }
      return best?.card;
    }
  }
  return {features,measure,quality,enhance,recoverNumber,RecentFrames};
})();
