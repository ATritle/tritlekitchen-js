'use strict';
// Compare the logo corner of the illustration with this printing's own reference.
// Scores are normalized for exposure and tolerate a small change of alignment.
globalThis.Stamps=(()=>{
  const cache=new Map();
  const catalog=id=>globalThis.Prints?.options(id);
  const choices=id=>Object.values(catalog(id)||{}).filter(t=>t.logo&&!t.jumbo&&!t.staff);
  function patch(key){
    const code=globalThis.StampIndex?.[key];
    if(!code)return null;
    if(!cache.has(key)){
      const bytes=atob(code),p=new Float32Array(bytes.length*2);
      for(let i=0;i<bytes.length;i++){
        const v=bytes.charCodeAt(i);
        p[2*i]=(v&240)+8;p[2*i+1]=(v&15)*16+8;
      }
      cache.set(key,p);
    }
    return cache.get(key);
  }
  function compare(ref,gray){
    if(!ref)return null;
    let best=-1,above=-1;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      for(let part=0;part<2;part++){
        let a=0,b=0,aa=0,bb=0,ab=0,n=0;
        const top=part?1:7,bottom=part?7:19;
        for(let y=top;y<bottom;y++)for(let x=4;x<26;x++){
          const u=ref[y*28+x],v=gray[(y+2+dy)*32+2+x+dx];
          a+=u;b+=v;aa+=u*u;bb+=v*v;ab+=u*v;n++;
        }
        const score=(ab-a*b/n)/Math.sqrt(Math.max(n*36,aa-a*a/n)*Math.max(n*36,bb-b*b/n))-.017*(Math.abs(dx)+Math.abs(dy));
        if(part)above=Math.max(above,score);else best=Math.max(best,score);
      }
    }
    return {best,above};
  }
  function measure(image,id){
    const plain=patch(id),printed=patch(id+'+');
    if(!image?.width||(!plain&&!printed)||!choices(id).length)return null;
    const canvas=document.createElement('canvas');
    canvas.width=32;canvas.height=26;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    const left=globalThis.StampLeft?.has(id);
    ctx.drawImage(image,left?1:-47,-31,80,112);
    const pixels=ctx.getImageData(0,0,32,26).data;
    canvas.width=canvas.height=0;
    const p=new Float32Array(32*26);
    let edges=0,peaks=0,white=0;
    for(let i=0;i<p.length;i++){
      p[i]=(.25*pixels[4*i]+.6*pixels[4*i+1]+.15*pixels[4*i+2]);
      const x=i%32,y=Math.floor(i/32);
      if(x<7||x>27||y<10||y>20)continue;
      const h=Math.abs(p[i]-p[i-1]),v=Math.abs(p[i]-p[i-32]);
      if(h>27&&v>21)edges++;
      if(h>48||v>48)peaks++;
      if(p[i]>242)white++;
    }
    const raw=compare(plain,p),logo=compare(printed,p);
    return {raw,logo,edges,peaks,white,pixels:p};
  }
  // A foil stripe may run directly through the logo. Subtract each
  // column's mean from the logo and the print immediately above it.
  function contrast(p,w){
    const out=new Float32Array(p.length);
    for(let x=0;x<w;x++){
      let sum=0;
      for(let i=x;i<p.length;i+=w)sum+=p[i];
      const mean=sum*w/p.length;
      for(let i=x;i<p.length;i+=w)out[i]=p[i]-mean;
    }
    return out;
  }
  function corroborates(image,id){
    const m=measure(image,id);
    if(!m?.raw||!m.logo||m.white>45)return false;
    const best=m.raw.best>m.logo.best?m.raw:m.logo;
    return best.best>.7&&best.above>.55&&Math.abs(m.raw.best-m.logo.best)>.2;
  }
  function detect(image,id){
    const sample=measure(image,id);
    if(!sample)return null;
    const {raw,logo,edges,peaks,white}=sample;
    if(white>45)return null;
    // With two similar references, a near-exact crop can still resolve
    // the logo when its correlation error is well below the alternative.
    if(raw&&logo){
      const closer=logo.best>raw.best?logo:raw;
      if(closer.best>.9&&closer.above>.82&&Math.abs(raw.best-logo.best)>Math.max(.08,1-closer.best))return closer===logo;
    }
    if(logo&&logo.best>.54&&logo.best-(raw?.best||0)>.17&&(!raw||logo.above>.35||raw.above>.35))
      return true;
    const threshold=logo&&raw?.above>.55 ? .46 : .58;
    if(raw&&raw.best>threshold&&raw.best-(logo?.best||0)>.15)return false;
    if(raw&&logo&&globalThis.StampLeft?.has(id)){
      const p=contrast(sample.pixels,32);
      const a=compare(contrast(patch(id),28),p),b=compare(contrast(patch(id+'+'),28),p);
      const best=a.best>b.best?a:b;
      if(best.best>.59&&best.above>.43&&Math.abs(a.best-b.best)>.2)return best===b;
    }
    // When the listing has no separate stamped picture, require localized
    // new lettering with a strong match immediately above it. Reflections
    // across the whole image or a wrong crop must not count as a stamp.
    if(!logo&&raw?.above>.74&&raw.best<.18&&edges>=22&&peaks>=52&&white<15)return true;
    return null;
  }
  function changed(last,image,now){
    if(!last?.stampID||now-last.stampTime<100)return false;
    const verdict=detect(image,last.stampID);
    last.stampHits=verdict!=null&&verdict!==last.stamped?
      (now-last.stampTime<350?last.stampHits+1:1):0;
    last.stampTime=now;
    return last.stampHits>=2;
  }
  return {choices,measure,detect,changed,corroborates};
})();
