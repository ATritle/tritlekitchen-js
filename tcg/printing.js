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
  // A cheap coarse check skips most of the 14 x 14 comparisons. Keep
  // the full resolution for similar marks such as the numbered POP discs.
  function coarse(v){
    const grid=new Float32Array(49);
    for(let i=0;i<49;i++){
      const p=28*Math.floor(i/7)+2*(i%7);
      grid[i]=(v[p]+v[p+1]+v[p+14]+v[p+15])*.5;
    }
    return grid;
  }
  // Some galleries reuse the parent mark. Treat these as a single visual
  // candidate until artwork or a printed number distinguishes the print.
  const families=new Map();
  for(const ids of [
    ['swsh12.5','swsh12.5gg'],['swsh12','swsh12tg'],['swsh11','swsh11tg'],
    ['swsh10','swsh10tg'],['swsh9','swsh9tg'],['swsh4.5','swsh4.5sv'],
    ['swshp','smp'],['xyp','bwp','dpp','hgssp']
  ])for(const id of ids)families.set(id,ids);
  const symbols=new Map(),digits=[],codes=[];
  const library=globalThis.PrintedSymbols||{};
  for(const [set,[locations,...templates]] of Object.entries(library)){
    const refs=[];
    for(const data of templates){
      const v=normalize(decode(data));
      const smooth=v&&soft(v);
      if(smooth)refs.push({set:families.get(set)?.[0]||set,v:smooth,raw:v,grid:coarse(smooth),center:middle(smooth)});
    }
    for(const [x,y] of locations){
      const key=x+'/'+y;
      if(!symbols.has(key))symbols.set(key,{x:Math.round(x/2)-7,y:Math.round(y/2)-7,refs:[]});
      symbols.get(key).refs.push(...refs);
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
  function symbol(img,expected,artConfirmed=false,allowed=null){
    // On the fast path the artwork already identifies the layout. For
    // uncertain artwork compare all layouts, including the vintage art band.
    const positions=artConfirmed&&library[expected]?.[0];
    const layouts=[];
    for(const {x,y,refs} of symbols.values()){
      // A reissue can move a footer mark up to an anniversary stamp.
      if(positions&&y>=300&&!positions.some(([px,py])=>(x<150)===(px<300)&&py>=600))continue;
      const usable=allowed?refs.filter(ref=>(families.get(ref.set)||[ref.set]).some(id=>allowed.has(id))):refs;
      if(usable.length)layouts.push({x,y,refs:usable});
    }
    const top=Math.min(...layouts.map(l=>l.y))-6;
    if(!Number.isFinite(top))return null;
    const read=strip(img,300,413,top);
    const scores=new Map();
    for(const {x,y,refs} of layouts){
      for(let i=x-5;i<=x+5;i++)for(let j=y-6;j<=y+6;j++){
        const patch=read(i,j,14,14);
        if(!patch)continue;
        const smooth=soft(patch);
        if(!smooth)continue;
        const center=middle(smooth),grid=coarse(smooth);
        for(const ref of refs){
          if(dot(ref.grid,grid)<.20)continue;
          const full=dot(ref.v,smooth);
          const shape=center&&ref.center?dot(ref.center,center):full;
          const similarity=.46*full+.54*shape;
          if(similarity>.40)record(scores,ref.set,.78*similarity+.22*dot(ref.raw,patch),i,j);
        }
      }
    }
    const found=best(scores);
    if(!found)return null;
    const suggested=scores.get(families.get(expected)?.[0]||expected);
    // A near tie can corroborate matching artwork but must never overturn it.
    if(suggested&&suggested.name!==found.name&&suggested.score>=.62&&found.score-suggested.score<.045)
      return {...suggested,id:expected,ids:families.get(expected)||[expected],left:suggested.x<150,gap:0};
    const ids=(families.get(found.name)||[found.name]).filter(id=>!allowed||allowed.has(id));
    const supported=ids.includes(expected);
    if(found.score<(supported ? .54 : .63)||found.gap<.045&&!supported)return null;
    const id=supported?expected:ids.length===1?ids[0]:null;
    return {...found,id,ids,left:found.x<150};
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
    const cards=(mark.ids||[mark.id]).flatMap(id=>Stack.bySet.get(id)?.cards||[]);
    const keys=new Set(matches.map(c=>c.key));
    const prefixed=new Set([...text.toLowerCase().matchAll(/\b(swsh|hgss|dp|bw|xy|sm)\s*0*(\d{1,3})\b/g)]
      .map(([,prefix,n])=>prefix+Number(n)));
    const normalized=text.toUpperCase().replace(/\b(TG|GG|SV|RC)\s+(?=\d)/g,'$1');
    const printed=cards.filter(c=>keys.has(c.key)&&
      (prefixed.has(c.digits)||Stack.exactPrint(c.name+'\n'+normalized,c)));
    return printed.length===1?printed[0]:null;
  }
  // Limit fuzzy title recovery to long names and a strong symbol. OCR
  // occasionally misreads two strokes on textured gallery backgrounds.
  function similarTitle(a,b){
    if(Math.abs(a.length-b.length)>2)return false;
    let prev=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){
      const next=[i];
      for(let j=1;j<=b.length;j++)next.push(Math.min(prev[j]+1,next[j-1]+1,
        prev[j-1]+Number(a[i-1]!==b[j-1])));
      prev=next;
    }
    return prev[b.length]<=2;
  }
  // Promo reprints often share the original artwork and have no thumbnail
  // in the art index. Only suggest a same-name printing for manual review.
  function byTitle(mark,text,alternatives=[]){
    if(!mark||mark.score<.66||mark.gap<.045)return null;
    const lines=new Set(text.split(/[\r\n]/).map(s=>Stack.clean(s).replaceAll(' ','')));
    const cards=(mark.ids||[mark.id]).flatMap(id=>Stack.bySet.get(id)?.cards||[]);
    let plausible=cards.filter(c=>c.key.length>=3&&lines.has(c.key));
    if(!plausible.length&&mark.score>=.72){
      const names=new Set(alternatives.map(c=>c.key));
      plausible=cards.filter(c=>names.has(c.key));
    }
    if(!plausible.length&&mark.score>=.80&&mark.gap>=.08){
      const long=[...lines].filter(line=>line.length>=8);
      plausible=cards.filter(c=>c.key.length>=8&&long.some(line=>similarTitle(line,c.key)));
    }
    if(plausible.length>1){
      // A partial fraction may help order the gallery and regular versions
      // of the same Pokémon. Never confirm it without the complete number.
      const nums=[...text.matchAll(/(\d{1,3})\s*\//g)].map(m=>Number(m[1]));
      const numbered=plausible.filter(c=>nums.includes(Number(c.num.replace(/^\D+/,''))));
      if(numbered.length===1)return numbered[0];
    }
    return plausible.length===1?plausible[0]:null;
  }
  return {symbol,footer,fromMark,byTitle,normalize,decode,dot};
})();
