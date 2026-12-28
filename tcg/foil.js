'use strict';
// Estimate a finish only after identification. The camera stays fixed and
// no extra exposures, torch access, remote recognition or raw frames are needed.
globalThis.CardFinish=(()=>{
  let enabled=true;
  try{enabled=localStorage.getItem('cardvault.foil')!=='off';}catch{}
  function toggle(){
    enabled=!enabled;
    try{localStorage.setItem('cardvault.foil',enabled?'on':'off');}catch{}
  }
  const templates=new Map();
  for(const [set,bits] of Object.entries(globalThis.FoilCodes||{})){
    const v=Float32Array.from(atob(bits),s=>s.charCodeAt(0));
    const avg=v.reduce((n,x)=>n+x,0)/v.length;
    let ss=0;
    for(let k=0;k<v.length;k++){v[k]-=avg;ss+=v[k]*v[k];}
    const norm=Math.sqrt(ss);
    templates.set(set,v.map(x=>x/norm));
  }
  // Compare the actual letter strokes, allowing the printed box to move
  // relative to the bottom-left of the aligned card. Signed correlation
  // distinguishes white ink on black from black on white in uneven light.
  function readCode(image,set,verifySet=false){
    const ref=templates.get(set);
    if(!ref||!image?.width||image.width<200)return null;
    const canvas=document.createElement('canvas'),w=68,h=54;
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,-41,-772,600,840);
    const p=ctx.getImageData(0,0,w,h).data;
    canvas.width=canvas.height=0;
    const values=new Float32Array(w*h);
    for(let i=0;i<values.length;i++)values[i]=(p[4*i]+2*p[4*i+1]+p[4*i+2])/4;
    for(let i=0;i<values.length-w-1;i++)values[i]=(values[i]+values[i+1]+values[i+w]+values[i+w+1])*.25;
    let light=0,dark=0,peak;
    for(let y=2;y<=36;y++)for(let x=2;x<=32;x++){
      let sum=0,sq=0,dot=0,k=0;
      for(let j=0;j<16;j+=2){
        const start=(y+j)*w+x;
        for(let i=0;i<34;i+=2){
          const v=values[start+i];sum+=v;sq+=v*v;dot+=v*ref[k++];
        }
      }
      const contrast=sq-sum*sum/k;
      if(contrast<k*11*11)continue;
      const score=dot/Math.sqrt(contrast);
      const penalty=.002*(Math.abs(x-17)+Math.abs(y-19));
      if(verifySet&&Math.abs(score)-penalty>Math.max(light,dark))peak={x,y,score,contrast};
      light=Math.max(light,-score-penalty);
      dark=Math.max(dark,score-penalty);
    }
    const decisive=Math.max(light,dark)>.57&&Math.abs(light-dark)>.115;
    const result={light,dark,side:decisive?(light>dark?'reverse':'regular'):null};
    // An ambiguous artwork match needs evidence for the actual set, not
    // just a light or dark rectangle. Compare the same strokes with the
    // other code templates at the winning position.
    if(verifySet&&decisive&&Math.max(light,dark)>.72&&Math.abs(light-dark)>.25){
      const {x,y,score,contrast}=peak;
      let other=0;
      for(const candidate of templates.values()){
        if(candidate===ref)continue;
        let dot=0,k=0;
        for(let j=0;j<16;j+=2)for(let i=0;i<34;i+=2)
          dot+=values[(y+j)*w+x+i]*candidate[k++];
        other=Math.max(other,Math.abs(dot));
      }
      result.setMargin=Math.abs(score)-other/Math.sqrt(contrast);
      result.setConfirmed=result.setMargin>.05;
    }
    return result;
  }
  // Sparse 12 x 16 RGB grid. Average a small patch in every cell to
  // suppress pixel noise, fine print and subpixel tracking jitter.
  const cols=12,rows=16,n=cols*rows;
  function sample(p,w,h){
    const v=new Uint8Array(n*3);
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const x=Math.floor((.1+(i+.5)*.8/cols)*w);
      const y=Math.floor((.14+(j+.5)*.75/rows)*h);
      let r=0,g=0,b=0;
      for(let dy=-10;dy<=10;dy+=4)for(let dx=-10;dx<=10;dx+=4){
        const k=((y+dy)*w+x+dx)*4;
        r+=p[k];g+=p[k+1];b+=p[k+2];
      }
      const t=(j*cols+i)*3;
      v[t]=r/36;v[t+1]=g/36;v[t+2]=b/36;
    }
    return v;
  }
  function compare(a,b){
    // Compensate for white-balance changes per channel. Flat illumination,
    // sleeve glare and neutral shadows alone are not evidence of foil.
    const changes=new Int16Array(n*3),channel=new Int16Array(n);
    let brightness=0;
    for(let c=0;c<3;c++){
      for(let i=0;i<n;i++)channel[i]=b[3*i+c]-a[3*i+c];
      channel.sort();
      const offset=channel[n/2];
      if(Math.abs(offset)>42)return null;
      for(let i=0;i<n;i++)changes[3*i+c]=b[3*i+c]-a[3*i+c]-offset;
    }
    const zones=Array.from({length:2},()=>({active:0,blocks:0,positive:0,negative:0,coherent:0}));
    for(let i=0;i<n;i++){
      const j=i*3,y=Math.floor(i/cols);
      const r=changes[j],g=changes[j+1],blue=changes[j+2];
      brightness+=Math.abs((r+2*g+blue)/4);
      if(y===7||y===8||i%cols===0)continue;
      const zone=zones[y<7?0:1];
      // Moving iridescence changes hue across neighboring patches. Require
      // agreement in direction and changes across several rows and columns.
      const u=r-g,v=blue-g;
      const left=changes[j-3]-changes[j-2],right=changes[j-1]-changes[j-2];
      if(Math.hypot(u,v)<17||u*left+v*right<175)continue;
      zone.active++;
      // A shifted printed edge can move two adjacent cells together.
      // Require support in the next dimension and opposing color changes
      // that cannot be explained by a simple change in brightness.
      if(y!==0&&y!==9&&Math.min(r,g,blue)<-4&&Math.max(r,g,blue)>4){
        const k=j-cols*3;
        if(u*(changes[k]-changes[k+1])+v*(changes[k+2]-changes[k+1])>160)zone.coherent++;
      }
      zone.blocks|=1<<Math.floor((i%cols)/3);
      zone.blocks|=16<<Math.floor(y/2);
      if(u-v>6)zone.positive++;
      if(v-u>6)zone.negative++;
    }
    if(brightness/n>17)return null;
    const [art,body]=zones;
    const main=art.active>body.active?art:body,other=main===art?body:art;
    if(main.coherent<4||main.active<8||main.active<4*other.active+3||Math.min(main.positive,main.negative)<2)return null;
    const multiple=mask=>!!(mask&(mask-1));
    if(!multiple(main.blocks&15)||!multiple(main.blocks>>4))return null;
    return main===art?'holofoil':'reverse-holofoil';
  }
  class Trail{
    constructor(){this.reset();}
    reset(){this.frames=[];}
    offer(id,at,patch){
      if(!id||!patch){this.reset();return;}
      // Keep the insertion as well as the settled view. On a fixed stand
      // a reflection may be visible only on the first frame of the drop.
      this.frames=this.frames.filter(f=>f.id===id&&at>f.at&&at-f.at<400).slice(-6);
      this.frames.push({id,at,patch});
    }
    evidence(){
      if(this.frames.length<2)return null;
      const mask=Binder.mask(this.frames[0].id);
      if(mask&&!(mask&(mask-1)))return null;
      const votes=[];
      const end=this.frames.length-1;
      for(let i=1;i<=end;i++)for(let j=0;j<i;j++){
        if(j!==0&&i!==end)continue;
        const vote=compare(this.frames[j].patch,this.frames[i].patch);
        if(vote)votes.push(vote);
      }
      return votes.length&&votes.every(v=>v===votes[0])?{id:this.frames[0].id,variant:votes[0]}:null;
    }
  }
  // Use catalog availability as a constraint, never a price ranking.
  // A regular code alone cannot separate a normal print from a holo.
  function decide(id,q,evidence){
    if(Stack.holoOnly(id))return {variant:'holofoil',title:Stack.label('holofoil'),source:'catalog'};
    const options=Binder.variants(id,q);
    const unknown={variant:'unknown',title:'Unspecified',source:'review'};
    if(!evidence||(!Binder.mask(id)&&!Object.keys(q?.variants||{}).some(k=>k!=='unknown')))return unknown;
    const {code,reflection,stamp}=evidence;
    const slots=globalThis.Prints?.options(id);
    const logos=globalThis.Stamps?.choices(id)||[];
    if(logos.length){
      if(stamp===true){
        const choices=logos.length===1?logos:logos.filter(t=>code==='reverse'?t.kind==='reverse-holofoil':
          code==='regular'?t.kind!=='reverse-holofoil':false);
        if(choices.length!==1)return unknown;
        const {key:variant,title}=choices[0];
        return {variant,title,source:'stamp'};
      }
    }
    const kinds=new Map();
    for(const [variant,{title}] of Object.entries(options)){
      const meta=slots?.[variant];
      if(meta?.jumbo||meta?.staff||meta?.logo&&stamp===false)continue;
      const type=Binder.kind({variant,title});
      if(type)kinds.set(type,[...(kinds.get(type)||[]),variant]);
    }
    const select=(type,source)=>{
      const keys=kinds.get(type)||[];
      // A reverse set box alone cannot identify the pattern on the foil.
      if(keys.length>1&&keys.some(k=>/^(poke|master)ball$/.test(slots?.[k]?.foil)))return unknown;
      if(stamp==null&&keys.some(k=>slots?.[k]?.logo)){
        if(keys.length!==1||!['code','reflection'].includes(source))return unknown;
        return {variant:keys[0],title:options[keys[0]].title,source};
      }
      const key={1:'normal',2:'holofoil',4:'reverse-holofoil'}[type];
      const variant=keys.includes(key)?key:keys.find(k=>k==='unlimited'||k==='unlimited-holofoil');
      if(variant)return {variant,title:options[variant].title,source};
      // A sole explicit tinsel treatment can be resolved by a reliable
      // holo reading. Other patterns need manual confirmation.
      if(keys.length===1&&slots?.[keys[0]]?.foil==='tinsel')
        return {variant:keys[0],title:options[keys[0]].title,source};
      return unknown;
    };
    if(kinds.size===1)return select(kinds.keys().next().value,'catalog');
    if(code==='reverse'){
      if(reflection==='holofoil')return unknown;
      return select(4,'code');
    }
    if(code==='regular'){
      if(reflection==='reverse-holofoil')return unknown;
      kinds.delete(4);
      if(kinds.size===1)return select(kinds.keys().next().value,'code');
    }
    if(reflection==='reverse-holofoil')return select(4,'reflection');
    if(reflection==='holofoil')return select(2,'reflection');
    return unknown;
  }
  // A reverse and a regular copy can have identical artwork. Require two
  // strong readings of the opposite box before releasing the duplicate lock.
  function opposite(last,sample,at){
    if(globalThis.Stamps?.changed(last,sample,at))return true;
    if(!last?.set||at-last.at<90)return false;
    const m=readCode(sample,last.set);
    last.hits=m?.side&&m.side!==last.side&&Math.max(m.light,m.dark)>.68&&
      Math.abs(m.light-m.dark)>.19?(at-last.at<240?last.hits+1:1):0;
    last.at=at;
    return last.hits>=2;
  }
  // The reverse box also appears on other treatments. Check for the
  // repeating pattern in the attack panel, allowing sideways registration
  // shifts, dark reflections and alternating large and small balls.
  function ballPattern(image){
    const c=document.createElement('canvas'),w=c.width=200,h=c.height=125;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,-126,w,280);
    const data=ctx.getImageData(0,0,w,h).data;
    c.width=c.height=0;
    const luma=new Float32Array(w*h),detail=new Float32Array(w*h);
    for(let i=0;i<luma.length;i++)luma[i]=(data[4*i]+data[4*i+1]*2+data[4*i+2])/4;
    // Suppress broad shadows and clip strong edges from text and borders.
    for(let i=4*w+4;i<luma.length-4*w-4;i++){
      const v=luma[i]-(luma[i-4]+luma[i+4]+luma[i-w*4]+luma[i+w*4])*.25;
      detail[i]=Math.max(-20,Math.min(20,v));
    }
    const scoreAt=r=>{
      // Match the center button, bars, solid upper dome and lower rim.
      const ink=(x,y)=>{
        const d=Math.sqrt(x*x+y*y);
        if(d>r*1.04)return 0;
        return +(d<r*.33&&d>=r*.20||d>r*.5&&Math.abs(y)<r*.06||
          d>=r*.44&&d<=r*.54||d>=r*.49&&y<=-r*.175||d>=r*.96&&y>=r*.18);
      };
      const offsets=[],weights=[];
      let energy=0;
      const step=r>12?2:1,extent=Math.ceil(r);
      for(let y=-extent;y<=extent;y+=step)for(let x=-extent;x<=extent;x+=step){
        const weight=ink(x,y)-(ink(x-4,y)+ink(x+4,y)+ink(x,y-4)+ink(x,y+4))*.25;
        if(!weight)continue;
        offsets.push(y*w+x);weights.push(weight);energy+=weight*weight;
      }
      return i=>{
        let dot=0,norm=0;
        for(let k=0;k<offsets.length;k++){
          const a=detail[i+offsets[k]];
          dot+=a*weights[k];norm+=a*a;
        }
        return norm>offsets.length*2?dot/Math.sqrt(norm*energy):0;
      };
    };
    // Require one large motif and two adjacent smaller ones on the
    // same grid. A single round Energy icon or foil spot is insufficient.
    const large=scoreAt(16.7),small=scoreAt(10);
    for(let y=21;y<h-21;y++)for(let x=25;x<w-25;x++){
      const center=large(y*w+x);
      if(Math.abs(center)<.37)continue;
      let matches=0;
      for(const [dx,dy] of [[-40,0],[40,0],[0,-42],[0,42]]){
        const u=x+dx,v=y+dy;
        if(u<21||u>=w-21||v<17||v>=h-17)continue;
        let peak=0;
        for(let py=v-2;py<=v+2;py++)for(let px=u-2;px<=u+2;px++)
          peak=Math.max(peak,Math.sign(center)*small(py*w+px));
        if(peak>.39&&++matches===2)return true;
      }
    }
    return false;
  }
  function inspect(image,card,confirmed){
    if(!confirmed||!card)return null;
    const reading=(Binder.mask(card.id)&4)?readCode(image,card.set.id):null;
    const code=reading?.side||null;
    if(code&&image.finishRecord&&
        Math.max(reading.light,reading.dark)>.65&&Math.abs(reading.light-reading.dark)>.17){
      Object.assign(image.finishRecord,{set:card.set.id,side:code,hits:0,at:performance.now()});
    }
    const reflection=image.glint?.id===card.id?image.glint.variant:null;
    const stamp=globalThis.Stamps?.detect(image,card.id);
    if(stamp!=null&&image.finishRecord)Object.assign(image.finishRecord,{
      stampID:card.id,stamped:stamp,stampHits:0,stampTime:performance.now()
    });
    const evidence=stamp==null?{code,reflection}:{code,reflection,stamp};
    // This grid is specific to BLK/WHT. Similar reverse patterns need
    // confirmation before assigning a catalog variant or a price.
    if(code==='reverse'&&reflection!=='holofoil'&&stamp!==true&&
        ['sv10.5b','sv10.5w'].includes(card.set.id)&&
        Object.values(globalThis.Prints?.options(card.id)||{}).some(p=>p.foil==='pokeball')&&
        ballPattern(image))evidence.pattern='pokeball';
    return evidence;
  }
  return {toggle,get enabled(){return enabled;},sample,compare,Trail,readCode,ballPattern,decide,inspect,opposite};
})();
