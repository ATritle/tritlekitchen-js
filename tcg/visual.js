'use strict';
// Each reference is 110 bytes of quantized contrast, keyed by TCGdex ID.
// The top artwork and lower layout are compared separately so a dark tray
// doesn't bias ranking toward dark cards. No camera pixels leave this page.
globalThis.Visual=(()=>{
  const size=220;
  let vectors,loading;
  const cards=[],covered=new Set();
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
      cards.push(card);covered.add(id);
      if(i%1600===1599)await new Promise(resolve=>setTimeout(resolve,0));
    }
    globalThis.artIndex=null;
    vectors=data;
  }
  function warm(){
    return loading??=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='art-index.js?v=tray3';script.async=true;
      script.onload=resolve;script.onerror=reject;document.head.append(script);
    }).then(unpack).catch(()=>{loading=null;});
  }
  function sample(image){
    const w=160,h=224,canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,w,h);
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
    balance(a);
    return a;
  }
  function rank(image){
    if(!vectors)return [];
    const target=sample(image),top=[];
    for(let i=0,k=0;i<cards.length;i++,k+=size){
      let score=0;
      for(let j=0;j<size;j++)score+=vectors[k+j]*target[j];
      if(score<.48||(top.length>=10&&score<=top[9].score))continue;
      let index=top.length;
      while(index>0&&score>top[index-1].score)index--;
      top.splice(index,0,{card:cards[i],score});
      if(top.length>10)top.pop();
    }
    return top;
  }
  function certain(hits){
    return !!hits[0]&&hits[0].score>=.89&&hits[0].score-(hits[1]?.score||0)>=.085;
  }
  // A strong title plus a distinctive illustration can resolve reflections
  // without reading tiny numbers. A near-tied reprint still needs its number.
  function titleMatch(hits,text){
    if(!hits.length||!text)return null;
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
    const hit=hits.find(h=>h.score>=.64&&h.score>=hits[0].score-.04&&names.includes(h.card.key));
    if(!hit||hit.card.key.length<4)return null;
    const stem=k=>k.replace(/(?:ex|gx|vmax|vstar|v)$/,'');
    if(hits.some(h=>h!==hit&&h.score>hit.score-.10&&stem(h.card.key)===stem(hit.card.key)))return null;
    return hit;
  }
  function choices(hits){
    const best=hits[0].card;
    return [...new Set([best,...hits.slice(1).filter(x=>x.score>.7).map(x=>x.card),
      ...Stack.all.filter(c=>c.key===best.key),...hits.map(x=>x.card)])].slice(0,120);
  }
  return {warm,rank,certain,titleMatch,choices,has:id=>covered.has(id),get ready(){return !!vectors;}};
})();
