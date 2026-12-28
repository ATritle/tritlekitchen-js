'use strict';
// Distinguish identical illustrations by comparing the ink in the set mark
// and the collector fraction separately. This is only a tie-breaker between
// already plausible cards. It never searches unrelated titles.
globalThis.Collector=(()=>{
  const width=256,height=356;
  // [collector number x, y, width, set symbol/code x, y, width].
  // The early sets have a symbol near the lower edge of the illustration.
  function layout(card){
    const {id,series}=card.set;
    if(/^tk-(xy|bw)-/.test(id))return [207,335,22,229,334,14];
    if(/^tk-hs-/.test(id))return [212,333,18,230,332,14];
    if(/^tk-sm-/.test(id))return [29,334,24,9,332,18];
    if(['me','sv'].includes(series)||/^20\d\dsv$/.test(id))return [42,332,29,21,331,21];
    if(['sm','swsh'].includes(series)||/^20\d\d(?:sm|swsh)$/.test(id))return [26,330,32,10,329,16];
    if(['col','hgss'].includes(series))return [204,338,28,232,336,14];
    if(['base','gym','neo','lc'].includes(series))return [214,335,26,227,190,16];
    if(['bw','xy'].includes(series))return [195,333,31,228,332,16];
    if(series==='ecard')return [191,314,32,227,314,16];
    if(series==='ex'&&/^ex[1-3]$/.test(id))return [198,332,31,229,331,14];
    return [200,333,31,232,332,14];
  }
  // Center-surround contrast, weighted toward horizontal differences.
  // Long horizontal edges (the border, text box and foil) carry little ID.
  function ink(src,x,y){
    const i=x+y*width;
    return src[i]-.39*(src[i-2]+src[i+2])-.11*(src[i-2*width]+src[i+2*width]);
  }
  const rows=12;
  function pack(data,card){
    const box=layout(card);
    let result='';
    for(const f of [0,3]){
      const [x,y,w]=box.slice(f),values=[];
      let sum=0;
      for(let j=0;j<rows;j++)for(let i=0;i<w;i++){
        const p=ink(data,x+i,y+j);
        values.push(p);sum+=p*p;
      }
      const scale=2.8/Math.max(4,Math.sqrt(sum/values.length));
      const q=v=>Math.min(15,Math.max(1,Math.round((v||0)*scale)+8));
      for(let i=0;i<values.length;i+=2)result+=String.fromCharCode(16*q(values[i])+q(values[i+1]));
    }
    return btoa(result);
  }
  function reference(card,text){
    const box=layout(card),raw=atob(text);
    const v=new Int8Array(2*raw.length);
    for(let i=0;i<raw.length;i++){
      const b=raw.charCodeAt(i);v[i*2]=(b>>4)-8;v[i*2+1]=(b&15)-8;
    }
    return [0,3].map(f=>{
      const [x,y,w]=box.slice(f);
      const a=f?v.subarray(box[2]*rows):v.subarray(0,box[2]*rows);
      let n=0;for(const p of a)n+=p*p;
      return {x,y,w,a,n};
    });
  }
  // Cache the ink map once per frame. Searching each field separately
  // tolerates small perspective errors between the two printed locations.
  function pixels(image,top){
    const cv=document.createElement('canvas');
    cv.width=width;cv.height=height-top;
    const ctx=cv.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,-top,width,height);
    const rgb=ctx.getImageData(0,0,width,cv.height).data;
    cv.width=cv.height=0;
    const src=new Uint8Array(rgb.length/4),map=new Float32Array(src.length);
    for(let i=0;i<src.length;i++)src[i]=(rgb[i*4]*3+rgb[i*4+1]*6+rgb[i*4+2])*.1;
    for(let y=2;y<src.length/width-2;y++)for(let x=3;x<width-3;x++)map[y*width+x]=ink(src,x,y);
    const hue=(x,y)=>{
      let total=0;
      for(let j=0;j<7;j++)for(let i=0;i<7;i++){
        const k=4*((y-top+j)*width+x+i);
        total+=rgb[k]-rgb[k+2];
      }
      return total/49;
    };
    return {map,hue};
  }
  function locate(frame,top,field){
    const {x,y,w,a,n}=field;
    let best=0,dx=0,dy=0;
    if(n<1)return {score:0,dx,dy};
    const low=(y-top)*width+x;
    const end=Math.min(7,height-rows-y-3);
    for(let v=-7;v<=end;v++)for(let u=-5;u<=5;u++){
      let k=0,dot=0,ss=0;
      for(let j=0;j<rows;j++){
        let q=low+(v+j)*width+u;
        for(let i=0;i<w;i++){
          const p=frame[q++];ss+=p*p;dot+=a[k++]*p;
        }
      }
      const score=dot/Math.sqrt(n*Math.max(ss,w*rows*16));
      if(score>best){best=score;dx=u;dy=v;}
    }
    if(best>.39){
      const start=low+dy*width+dx;
      for(const d of [-width-1,-width,1-width,-1,1,width-1,width,width+1]){
        let k=0,dot=0,ss=0;
        for(let j=0;j<rows;j++){
          const q=start+j*width;
          for(let i=0;i<w;i++){
            const p=frame[q+i]+frame[q+i+d];ss+=p*p;dot+=a[k++]*p;
          }
        }
        best=Math.max(best,dot/Math.sqrt(n*Math.max(ss,w*rows*64)));
      }
    }
    return {score:best,dx,dy};
  }
  // For multiple copies in one 30-card kit the set logo and "/30"
  // are identical. Recheck the first digits at a higher sampling density.
  // Keep the denominator in the window for registration, with less weight.
  function kitScores(image,scored,index){
    const first=scored[0];
    if(!index.digits?.[first.card.id]||first.mark.score<.53||first.number.score<.55)return;
    const copies=scored.filter(r=>r.card.set===first.card.set);
    if(copies.length<2||copies.some(r=>!index.digits[r.card.id]))return;
    const set=first.card.set.id,x=set.startsWith('tk-sm-')?37:set.startsWith('tk-hs-')?316:311;
    const cv=document.createElement('canvas');
    cv.width=60;cv.height=52;
    const ctx=cv.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,12-x,-485,384,534);
    const rgb=ctx.getImageData(0,0,60,52).data;
    cv.width=cv.height=0;
    const gray=new Float32Array(60*52);
    for(let i=0;i<gray.length;i++)gray[i]=(rgb[4*i]*3+rgb[4*i+1]*6+rgb[4*i+2])*.1;
    const edge=(v,i,w)=>v[i]-.4*(v[i-3]+v[i+3])-.1*(v[i-3*w]+v[i+3*w]);
    const data=new Float32Array(gray.length);
    for(let i=180;i<gray.length-180;i++)data[i]=edge(gray,i,60);
    const isSm=set.startsWith('tk-sm-'),isHs=set.startsWith('tk-hs-');
    const weights=new Float32Array(30);
    for(let i=0;i<30;i++)weights[i]=i<(isHs?14:isSm?22:15)?1:.22;
    for(const r of copies){
      const src=Uint8Array.from(atob(index.digits[r.card.id]),c=>c.charCodeAt(0));
      const ref=new Float32Array(30*17);
      let norm=0,k=0;
      for(let j=3;j<20;j++)for(let i=3;i<33;i++){
        const v=edge(src,j*36+i,36);
        ref[k++]=v*weights[i-3];norm+=v*v*weights[i-3];
      }
      const start=(17+Math.round(r.number.dy*1.5))*60+15+Math.round(r.number.dx*1.5);
      let best=0,pk=start;
      function similarity(p,d){
        let dot=0,ss=0,t=0;
        for(let j=0;j<17;j++)for(let i=0;i<30;i++){
          const a=p+j*60+i,v=data[a]+data[a+d];
          dot+=v*ref[t++];ss+=v*v*weights[i];
        }
        return dot/Math.sqrt(norm*Math.max(ss,30000));
      }
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
        const z=start+60*dy+dx,score=similarity(z,0);
        if(score>best){best=score;pk=z;}
      }
      for(const d of [-61,-60,-59,-1,1,59,60,61])best=Math.max(best,similarity(pk,d));
      r.digit=best;
      r.score=.75*best+.15*r.number.score+.10*r.mark.score;
    }
    copies.sort((a,b)=>b.score-a.score);
    const winner=copies[0];
    winner.digitGap=winner.digit-Math.max(...copies.slice(1).map(r=>r.digit));
    if(first!==winner)scored.unshift(...scored.splice(scored.indexOf(winner),1));
  }
  function read(image,hits){
    const lead=hits[0],card=lead?.card,index=globalThis.PrintDetails;
    if(!card||!image?.tight||!image.width||lead.conflict||lead.learned||lead.detailVerified||(lead.checkStamp&&!lead.plainArtwork)||
      !index?.fields?.[card.id]||lead.combined<.68)return;
    const group=[card.id,...index.peers[card.id]];
    const ids=lead.plainArtwork?group.filter(id=>!Stack.byID.get(id).seasonal):group;
    if(ids.length<2||ids.some(id=>!index.fields[id]||(index.stamps[id]&&!lead.plainArtwork)))return;
    if(hits.some(h=>lead.combined-h.combined<.056&&!group.includes(h.card.id)))return;
    const refs=ids.map(id=>{
      const c=Stack.byID.get(id);
      return {card:c,fields:reference(c,index.fields[id])};
    });
    const top=refs.some(r=>r.fields[1].y<300)?176:301;
    const data=pixels(image,top);
    const scored=refs.map(({card,fields})=>{
      const number=locate(data.map,top,fields[0]),mark=locate(data.map,top,fields[1]);
      const color=index.hues?.[card.id];
      if(Math.abs(color)>55){
        const observed=data.hue(232+mark.dx,337+mark.dy);
        if(Math.abs(observed)>38&&observed*color<0)mark.score*=.61;
      }
      const coherent=Math.abs(number.dx-mark.dx)<=2&&Math.abs(number.dy-mark.dy)<=2;
      const score=.67*number.score+.33*mark.score;
      return {card,number,mark,score,coherent};
    });
    scored.sort((a,b)=>b.score-a.score);
    kitScores(image,scored,index);
    const best=scored[0],pos=hits.findIndex(h=>h.card===best.card);
    const others=scored.slice(1);
    const numberGap=best.number.score-Math.max(...others.map(r=>r.number.score));
    const markGap=best.mark.score-Math.max(0,...others.filter(r=>r.card.set!==best.card.set).map(r=>r.mark.score));
    const same=others.some(r=>r.card.set===best.card.set);
    const gap=best.score-Math.max(...others.map(r=>r.score));
    return {best,numberGap,markGap,same,gap,pos};
  }
  function resolve(image,hits){
    const r=read(image,hits);
    if(!r)return;
    const {best,numberGap,markGap,gap,pos}=r;
    if(pos<0||hits[pos].combined<.67||hits[0].combined-hits[pos].combined>(best.digit>.95?.085:.065))return;
    if(!best.coherent||best.number.score<.72||best.mark.score<.63)return;
    const modern=['sv','me'].includes(best.card.set.series);
    const distinct=modern&&numberGap>.13&&best.number.score>.84&&best.mark.score>.82;
    if(markGap<(distinct?.012:.04))return;
    if(best.digit!=null){
      // Compare the lead with the remaining mismatch. Two near-perfect
      // readings can be separated by only a single ink stroke.
      const fine=best.digit>.974&&best.digitGap>.8*(1-best.digit)&&numberGap>.006;
      const clearKit=markGap>.25&&best.mark.score>.88&&best.digitGap>.06;
      if(Math.abs(best.number.dx)>=5||Math.abs(best.number.dy)>=7||
         best.digit<.90||(!fine&&best.digitGap<.030)||numberGap<(clearKit?-.12:-.035))return;
    }else if(gap<.035||numberGap<.05){
      // A repeated number in two decks is resolved only by a distinct
      // emblem, with both fractions still agreeing closely.
      if(best.card.set.series!=='tk'||r.same||markGap<.14||numberGap<-.013||best.number.score<.83)return;
    }
    // Letter-suffixed catalog IDs can share the same physical number.
    const base=c=>c.num.replace(/[a-z]$/i,'');
    if(PrintDetails.peers[best.card.id].some(id=>{
      const other=Stack.byID.get(id);
      return best.card.set===other.set&&base(best.card)===base(other);
    }))return;
    if(pos)hits.unshift(...hits.splice(pos,1));
    if(hits[0].plainArtwork)hits[0].checkStamp=false;
    hits[0].printVerified=true;
    hits[0].detailVerified='fraction';
  }
  return {pack,read,resolve,width,height};
})();
