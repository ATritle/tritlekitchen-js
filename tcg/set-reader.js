'use strict';
// Language-specific printed set lookup. No English card IDs or prices
// are implied by an identical illustration or a shared set abbreviation.
globalThis.SetReader=(()=>{
  const width=384,height=536,top=488,sampleWidth=128;
  const boxes=[[23,502,38,15],[89,505,15,13]];
  // Before Scarlet & Violet, the regulation letter follows the set
  // mark. Compare the lettering inside the box as well as the outline.
  function inside(code,language){
    const modern=language==='zh-cn'?/^(?:CSV|CBB|30th|151)/i.test(code):/^(SV|M)/i.test(code);
    return [modern?38:26,505,19,9];
  }
  const languages={en:'English',ja:'Japanese','zh-cn':'Simplified Chinese','zh-tw':'Traditional Chinese'};
  function ink(pixels,stride){
    const out=new Int16Array(pixels.length);
    for(let i=2*stride+2;i<out.length-2*stride-2;i++){
      out[i]=pixels[i]-(pixels[i-2]+pixels[i+2]+pixels[i-stride*2]+pixels[i+stride*2])/4;
    }
    return out;
  }
  const right=(language,code)=>language==='ja'&&/^(BW|XY|CP|SC$)/i.test(code);
  function regions(language,code){
    return right(language,code)?[[84,504,24,16],[55,508,16,14],[88,507,16,11]]:[...boxes,inside(code,language)];
  }
  function signature(pixels,code,language){
    const values=ink(pixels,width);
    let bytes='';
    for(const [x,y,w,h] of regions(language,code)){
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const v=values[(y+j)*width+x+i+(right(language,code)?width-sampleWidth:0)];
        bytes+=String.fromCharCode(Math.min(255,Math.max(0,128+Math.round(v*.8))));
      }
    }
    return btoa(bytes);
  }
  let catalog;
  function entries(){
    return catalog??=SetReadings.map(([language,code,name,total,encoded])=>{
      let offset=0;
      const raw=encoded?atob(encoded):'';
      const patches=encoded?regions(language,code).map(([x,y,w,h])=>{
        const vector=new Float32Array(w*h);
        let size=0;
        for(let i=0;i<vector.length;i++){
          vector[i]=raw.charCodeAt(offset++)-128;
          size+=vector[i]**2;
        }
        for(let i=0;i<vector.length;i++)vector[i]/=Math.sqrt(size||1);
        return {start:(y-top)*sampleWidth+x,w,h,vector};
      }):null;
      return {language,code,name,total,patches};
    });
  }
  function compare(patch,data,at){
    const {start,w,h,vector}=patch;
    let sum=0,size=0,i=0;
    for(let j=0;j<h;j++){
      const row=at+start+j*sampleWidth;
      for(let x=0;x<w;x++){
        const v=data[row+x];
        sum+=v*vector[i++];size+=v*v;
      }
    }
    return size<10000?0:sum/Math.sqrt(size);
  }
  function measure(pixels,language,reverse=false){
    const data=ink(pixels,sampleWidth),scores=[];
    for(const set of entries()){
      if(!set.patches||set.language!==language||right(language,set.code)!==reverse)continue;
      const [mark,number]=set.patches;
      let best=0,loc=0;
      for(let y=-10;y<=10;y+=2)for(let x=-8;x<=8;x+=2){
        const at=y*sampleWidth+x,score=compare(mark,data,at);
        if(score>best){best=score;loc=at;}
      }
      const peak=loc;
      for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
        const at=peak+j*sampleWidth+i,score=compare(mark,data,at);
        if(score>best){best=score;loc=at;}
      }
      let fraction=0;
      for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++)
        fraction=Math.max(fraction,compare(number,data,loc+j*sampleWidth+i));
      scores.push({set,mark:best,fraction,loc,score:.77*best+.23*fraction});
    }
    if(scores.length<2)return null;
    const anchor=scores.reduce((a,b)=>a.score>b.score?a:b).loc;
    for(const r of scores){
      const [mark,,letters]=r.set.patches;
      let best=0;
      for(const peak of [r.loc,anchor]){
        for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
          const at=peak+j*sampleWidth+i;
          const outline=compare(mark,data,at),text=compare(letters,data,at);
          const score=.44*outline+.56*text;
          if(score>best){best=score;r.text=text;r.mark=outline;r.loc=at;}
        }
      }
      r.score=.82*best+.18*r.fraction;
    }
    scores.sort((a,b)=>b.score-a.score);
    const [a,b]=scores;
    if(!a)return null;
    const gap=a.score-b.score;
    // Several mainland deck codes differ by one tiny glyph. A close
    // candidate also needs strong agreement on the printed set size.
    const clearFraction=a.mark>.70&&a.text>.69&&a.fraction>.70&&gap>.07&&
      (language!=='zh-cn'||gap>.145||a.fraction>.89);
    // Some Japanese layouts shift the number further to the right.
    // A clear, distinctive set mark can still identify the expansion.
    const distinctCode=language==='ja'&&a.mark>.62&&a.text>.78&&a.fraction>.28&&gap>.10;
    // The paired BW / XY releases can have identical marks and totals.
    const pair=reverse&&/^(BW|XY)\d+[ab]$/i.test(a.set.code);
    const checked=!pair&&(clearFraction||!reverse&&distinctCode);
    return {...a,gap,checked};
  }
  function fromFrame(img,language){
    const canvas=document.createElement('canvas');
    canvas.width=sampleWidth;canvas.height=height-top;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    function side(reverse){
      ctx.drawImage(img,reverse?sampleWidth-width:0,-top,width,height);
      const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const pixels=new Uint8Array(rgba.length/4);
      for(let i=0;i<pixels.length;i++)pixels[i]=.3*rgba[i*4]+.6*rgba[i*4+1]+.1*rgba[i*4+2];
      return measure(pixels,language,reverse);
    }
    const left=side(false);
    if(language!=='ja'||left?.checked)return left;
    const other=side(true);
    return other?.score>left?.score?other:left;
  }
  function lookup(language,input){
    const token=input.trim().toUpperCase().replace(/\s/g,'');
    const options=entries().filter(s=>s.language===language);
    const exact=options.find(s=>s.code.toUpperCase()===token);
    if(exact)return exact;
    if(language==='zh-tw'&&token.endsWith('F'))return options.find(s=>s.code.toUpperCase()===token.slice(0,-1));
  }
  // Restrict text fallback to complete codes next to a consistent fraction.
  function parse(language,text){
    const line=text.toUpperCase().replace(/\s+/g,' ').trim();
    const digits=line.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
    if(!digits||!Number(digits[1]))return;
    const prefix=line.slice(0,digits.index).replace(/[^A-Z0-9.+ -]/g,' ').trim();
    const words=prefix.split(' ');
    const tokens=[words.at(-1),words.slice(-2).join('')].filter(Boolean);
    if(language==='zh-tw'&&words.at(-1)==='F'&&words.length>1)tokens.push(words.at(-2));
    const options=new Set(tokens.map(t=>lookup(language,t)).filter(s=>s&&s.total===Number(digits[2])));
    if(options.size===1)return [...options][0];
  }
  async function identify(input,language,read,valid){
    const photo=input instanceof Blob;
    const image=photo?await createImageBitmap(input):input;
    try{
      if(!valid())return;
      let card=image;
      if(photo||!image.tight){
        const sample=document.createElement('canvas');
        sample.width=Framing.W;sample.height=Framing.H;
        const ctx=sample.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(image,...Framing.viewport(image.width,image.height),0,0,sample.width,sample.height);
        const edge=Framing.detect(ctx.getImageData(0,0,sample.width,sample.height).data,'handheld');
        if(edge){
          card=document.createElement('canvas');
          card.width=630;card.height=880;
          card.getContext('2d').drawImage(image,...Framing.cropRect(image.width,image.height,edge.box),0,0,630,880);
        }
      }
      const first=fromFrame(image,language);
      if(first?.checked)return first;
      const result=card===image?first:fromFrame(card,language);
      if(result?.checked)return result;
      const text=await read(card,valid);
      const set=parse(language,text);
      if(set)return {set,checked:false};
      const leading=first?.score>result?.score?first:result;
      if(leading?.mark>.6&&leading.text>.6&&leading.gap>.018)return {set:leading.set,checked:false};
    }finally{if(photo)image.close?.();}
  }
  return {right,width,height,top,sampleWidth,languages,signature,entries,measure,fromFrame,identify,lookup,parse};
})();
