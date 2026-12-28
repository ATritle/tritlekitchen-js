'use strict';
// Compare ink details only between plausible matches. The same luminance
// filter generates the reference index and reads the camera frame.
globalThis.PrintMatch=(()=>{
  const zones={left:[9,261,42,10],right:[151,261,42,10],stamp:[150,100,44,44]};
  function patch(data,key,dx=0,dy=0,result){
    const [left,top,w,h]=zones[key],step=key==='stamp'?2:1,d=step*2;
    result??=new Float32Array(w*h/(step*step));
    let i=0,norm=0;
    for(let y=0;y<h;y+=step){
      let p=(top+dy+y)*200+left+dx;
      for(let x=0;x<w;x+=step,p+=step){
        const v=data[p]-(data[p-d]+data[p+d]+data[p-d*200]+data[p+d*200])*.25;
        result[i++]=v;norm+=v*v;
      }
    }
    result.norm=Math.sqrt(norm);
    return result;
  }
  function pack(data,key){
    const values=patch(data,key),scale=3*Math.sqrt(values.length)/Math.max(values.norm,1);
    const bytes=new Uint8Array(values.length/2);
    const quantize=v=>Math.min(15,Math.max(1,Math.round(v*scale)+8));
    for(let i=0;i<bytes.length;i++)bytes[i]=16*quantize(values[2*i])+quantize(values[2*i+1]);
    return btoa(String.fromCharCode(...bytes));
  }
  function unpack(text){
    const raw=atob(text),v=new Int8Array(raw.length*2);
    let norm=0;
    for(let i=0;i<raw.length;i++){
      const b=raw.charCodeAt(i),x=(b>>4)-8,y=(b&15)-8;
      v[2*i]=x;v[2*i+1]=y;norm+=x*x+y*y;
    }
    v.norm=Math.sqrt(norm);
    return v;
  }
  function compare(data,key,entries){
    const refs=entries.map(([id,text])=>({id,v:unpack(text),score:0}));
    const radius=key==='stamp'?2:4,vertical=key==='stamp'?2:6;
    const p=patch(data,key);
    for(let y=-vertical;y<=vertical;y++)for(let x=-radius;x<=radius;x++){
      patch(data,key,x,y,p);
      if(p.norm<Math.sqrt(p.length)*6)continue;
      for(const ref of refs){
        if(!ref.v.norm)continue;
        let dot=0;
        for(let j=0;j<p.length;j++)dot+=p[j]*ref.v[j];
        const score=dot/(p.norm*ref.v.norm);
        if(score>ref.score){ref.score=score;ref.x=x;ref.y=y;}
      }
    }
    // At thumbnail resolution one pixel can be half a stroke. Refine the
    // peak in half-pixel steps rather than accepting a softer wrong digit.
    if(key!=='stamp')for(const ref of refs){
      if(ref.score<.39)continue;
      const origin=patch(data,key,ref.x,ref.y);
      for(const dx of [-1,0,1])for(const dy of [-1,0,1]){
        if(!dx&&!dy)continue;
        patch(data,key,ref.x+dx,ref.y+dy,p);
        let dot=0,ss=0;
        for(let j=0;j<p.length;j++){
          const v=origin[j]+p[j];
          dot+=v*ref.v[j];ss+=v*v;
        }
        if(ss)ref.score=Math.max(ref.score,dot/(Math.sqrt(ss)*ref.v.norm));
      }
    }
    return refs;
  }
  function resolve(image,hits){
    const index=globalThis.PrintDetails,lead=hits[0],id=lead.card.id;
    const group=index?.peers[id];
    if(!group||lead.combined<.57||lead.conflict||!image?.tight||!image.width)return;
    const stamp=!!index.stamps[id],energy=!!Energy.type(lead.card);
    if(!stamp&&!energy&&lead.combined-(hits[1]?.combined||0)>.17)return;
    const candidates=[id,...group];
    const cv=document.createElement('canvas');cv.width=200;cv.height=280;
    const ctx=cv.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,200,280);
    const rgba=ctx.getImageData(0,0,200,280).data,data=new Uint8Array(56000);
    cv.width=cv.height=0;
    for(let i=0;i<data.length;i++)data[i]=(rgba[i*4]*3+rgba[i*4+1]*6+rgba[i*4+2])/10;
    const results=[];
    for(const side of stamp?['stamp']:['left','right']){
      const refs=[];
      for(const k of candidates){
        const text=stamp?index.stamps[k]:index.footers[k];
        if(stamp?!!text:text?.startsWith(side[0]))refs.push([k,stamp?text:text.slice(1)]);
      }
      if(refs.length)results.push(...compare(data,side,refs));
    }
    const [best,next]=results.sort((a,b)=>b.score-a.score);
    if(!best||!next&&(!energy||best.id!==id||lead.combined<.90||lead.combined-hits[1]?.combined<.10))return;
    const pos=hits.findIndex(h=>h.card.id===best.id);
    const valid=pos>=0&&hits[pos].combined>=.55&&lead.combined-hits[pos].combined<(stamp?.105:.012)&&
      !hits.some(h=>lead.combined-h.combined<.065&&!results.some(r=>r.id===h.card.id));
    // Near-identical kit copies may differ by one small digit. Use the
    // highest bar for these, especially when the peak is at the edge of
    // the search window where the actual number may be out of view.
    const sameSet=next&&Stack.byID.get(best.id).set===Stack.byID.get(next.id).set;
    const edge=Math.abs(best.x)===4||Math.abs(best.y)>=5;
    const strict=sameSet||energy||edge;
    const gap=stamp?.085:strict?.16:pos>0?.13:.095;
    const strong=stamp||hits[pos]?.combined>=(strict?.90:.74);
    if(valid&&strong&&best.score>=(stamp?.48:strict?.75:.68)&&best.score-(next?.score||0)>=gap){
      if(pos>0)hits.unshift(...hits.splice(pos,1));
      hits[0].printVerified=true;
      hits[0].detailVerified=stamp?'stamp':'number';
    }else if(stamp){
      lead.checkStamp=true;
      // The plain illustration can tie with several ordinary reprints.
      // Only compare their different footers when the unstamped artwork
      // clearly beats every seasonal stamp in the same area.
      const stamped=results.filter(r=>Stack.byID.get(r.id).seasonal);
      if(stamped.length&&best.score>.66&&best.score-stamped[0].score>.12&&
        results.every(r=>Stack.byID.get(r.id).seasonal||index.fields?.[r.id]))
        lead.plainArtwork=true;
    }
  }
  return {pack,resolve};
})();
