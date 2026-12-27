'use strict';
// Tiny local templates for the actual printed marks. A catalog abbreviation
// (e.g. UNB) is not evidence that the letters appear on a physical card.
globalThis.Printing=(()=>{
  function normalize(v,min=7){
    let sum=0,sq=0;
    for(let i=0;i<v.length;i++){sum+=v[i];sq+=v[i]*v[i];}
    const avg=sum/v.length,dev=Math.sqrt(Math.max(0,sq-avg*sum));
    if(dev<min*Math.sqrt(v.length))return null;
    for(let i=0;i<v.length;i++)v[i]=(v[i]-avg)/dev;
    return v;
  }
  const decode=text=>Float32Array.from(atob(text),ch=>ch.charCodeAt(0));
  function dot(a,b){
    let v=0;
    for(let i=0;i<a.length;i++)v+=a[i]*b[i];
    return v;
  }
  function strip(img,width,height,top){
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height-top;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,0,-top,width,height);
    const data=ctx.getImageData(0,0,width,height-top).data;
    const values=new Float32Array(data.length/4);
    for(let i=0;i<values.length;i++)values[i]=.3*data[4*i]+.6*data[4*i+1]+.1*data[4*i+2];
    canvas.width=canvas.height=0;
    return (x,y,w,h)=>{
      const part=new Float32Array(w*h);
      for(let j=0;j<h;j++){
        const p=(y-top+j)*width+x;
        for(let i=0;i<w;i++)part[j*w+i]=values[p+i];
      }
      return normalize(part,14);
    };
  }
  // The silver footer has a strong vertical brightness gradient. Remove
  // each row's baseline so matching compares digit strokes, not that gradient.
  function ink(input,w,letters=false){
    const out=[];
    for(let y=letters?3:2;y<(letters?14:13);y++){
      const row=[];
      for(let x=letters?3:0;x<(letters?19:21);x++){
        const i=y*w+x;
        row.push((input[i]*4+input[i-w]+(input[i+w]??input[i])+
          (x?input[i-1]:input[i])+(x===w-1?input[i]:input[i+1]))/8);
      }
      const mean=row.reduce((v,n)=>v+n,0)/row.length;
      for(const v of row)out.push(v-mean);
    }
    return normalize(Float32Array.from(out),.001);
  }
  function soft(v){
    const out=new Float32Array(v.length);
    for(let i=0;i<196;i++){
      const x=i%14;
      out[i]=(v[i]*4+(x?v[i-1]:v[i])+(x<13?v[i+1]:v[i])+(v[i+14]??v[i])+(v[i-14]??v[i]))/8;
    }
    return normalize(out,.0001);
  }
  const symbols=new Map(),digits=[],codes=[];
  for(const [set,[x,y,...templates]] of Object.entries(globalThis.PrintedSymbols||{}))for(const data of templates){
    const key=[x,y].join('/');
    if(!symbols.has(key))symbols.set(key,{x:Math.round(x/2)-7,y:Math.round(y/2)-7,refs:[]});
    const v=normalize(decode(data));
    if(v){
      const smooth=soft(v);
      // The same black-and-white mark is printed on light and dark card
      // stock. Retain the small interior strokes as a second comparison.
      symbols.get(key).refs.push({set,v:smooth,center:middle(smooth)});
    }
  }
  for(const [id,,,footer] of globalThis.EnergyPrints||[]){
    if(!footer)continue;
    const [set,num]=id.split('-');
    digits.push({num,set,id,v:ink(decode(footer[1]),21)});
    if(['001','009','017'].includes(num))codes.push({set,v:normalize(decode(footer[0])),shape:ink(decode(footer[0]),27,true)});
  }
  function best(scores){
    const [winner,second]=[...scores.values()].sort((a,b)=>b.score-a.score);
    return winner?{...winner,gap:winner.score-(second?.score||0)}:null;
  }
  function record(scores,name,score,x,y){
    if(score>(scores.get(name)?.score||0))scores.set(name,{name,score,x,y});
  }
  function middle(v){
    const inner=new Float32Array(100);
    for(let y=0;y<10;y++)for(let x=0;x<10;x++)inner[10*y+x]=v[(y+2)*14+x+2];
    return normalize(inner,.0001);
  }
  function symbol(img,expected){
    const read=strip(img,300,413,352);
    const scores=new Map();
    const series=Stack.bySet.get(expected)?.series;
    if(series&&['base','me','sv','gym','neo','ecard'].includes(series))return null;
    for(const {x,y,refs} of symbols.values()){
      if(series&&(['swsh','sm'].includes(series)!==(x<150)))continue;
      for(let i=x-5;i<=x+5;i++)for(let j=y-6;j<=y+6;j++){
        const patch=read(i,j,14,14);
        if(!patch)continue;
        const smooth=soft(patch);
        if(!smooth)continue;
        const center=middle(smooth);
        for(const ref of refs){
          const full=dot(ref.v,smooth);
          const shape=center&&ref.center?dot(ref.center,center):full;
          record(scores,ref.set,.46*full+.54*shape,i,j);
        }
      }
    }
    const found=best(scores);
    if(!found||found.score<(found.name===expected ? .54 : .63)||found.gap<.045&&found.name!==expected)return null;
    return {...found,id:found.name,left:found.x<150};
  }
  // Locate the boxed SVE / MEE mark before reading the tiny number. These
  // two fields have independent scores so a shared number cannot select a set.
  function footer(img,type){
    if(!codes.length)return null;
    const read=strip(img,400,560,490);
    const tags=new Map(),nums=new Map();
    for(let x=25;x<=46;x++)for(let y=512;y<=535;y++){
      const patch=read(x,y,27,16);
      if(!patch)continue;
      for(const ref of codes)record(tags,ref.set,dot(ref.v,patch),x,y);
    }
    const code=best(tags);
    if(!code||code.score<.61)return null;
    const letters=new Map();
    for(let x=code.x-1;x<=code.x+1;x++)for(let y=code.y-1;y<=code.y+1;y++){
      const patch=read(x,y,27,16);
      const strokes=patch&&ink(patch,27,true);
      if(strokes)for(const ref of codes)record(letters,ref.set,dot(strokes,ref.shape),x,y);
    }
    const tag=best(letters);
    for(let x=code.x+26;x<=code.x+30;x++)for(let y=code.y+1;y<=code.y+5;y++){
      const patch=read(x,y,21,13);
      if(!patch)continue;
      const strokes=ink(patch,21);
      if(!strokes)continue;
      for(const ref of digits){
        if(type&&Energy.type(Stack.byID.get(ref.id))!==type)continue;
        record(nums,ref.num,dot(ref.v,strokes),x,y);
      }
    }
    const number=best(nums);
    const set=tag?.score>.48&&tag.gap>.04?tag.name:null;
    const num=number?.score>=.56&&(number.gap>.045||number.score>=.75&&number.gap>.012)?number.name:null;
    return {code:tag,anchor:code,number,set,num,id:set&&num&&Stack.byID.has(set+'-'+num)?set+'-'+num:null};
  }
  function fromMark(matches,mark,text=''){
    if(!mark)return null;
    const set=Stack.bySet.get(mark.id);
    if(!set)return null;
    const printed=set.cards.filter(c=>Stack.exactPrint(c.name+'\n'+text,c));
    if(printed.length===1&&matches.some(c=>c.key===printed[0].key||c===printed[0]))return printed[0];
    return null;
  }
  return {symbol,footer,fromMark,normalize,decode,dot};
})();
