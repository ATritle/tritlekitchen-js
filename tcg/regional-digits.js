'use strict';
// Compare the whole fraction in one coordinate system. Position is relative
// to the set mark. A digit cannot slide over to match its neighbor.
globalThis.RegionalDigits=(()=>{
  const W=144,H=76,centers=[35,46,57,67,77,88,99],cy=40;
  function normalize(v){
    let mean=0,sum=0;
    for(const x of v)mean+=x;
    mean/=v.length;
    for(let i=0;i<v.length;i++){v[i]-=mean;sum+=v[i]*v[i];}
    if(sum<3600)return v.fill(0);
    const k=1/Math.sqrt(sum);
    for(let i=0;i<v.length;i++)v[i]*=k;
    return v;
  }
  function patch(src,x,y,v=new Float32Array(176)){
    let i=0;
    for(let j=-8;j<8;j++)for(let k=-5;k<=5;k++)v[i++]=src[(y+j)*W+x+k-Math.round(.27*j)];
    return normalize(v);
  }
  function dot(v,w){
    let n=0;
    for(let i=0;i<v.length;i++)n+=v[i]*w[i];
    return n;
  }
  function decode(src,total,dx,dy,refs){
    const den='/'+String(total).padStart(3,'0');
    const v=new Float32Array(176);
    let best=0,answer=null;
    for(let y=cy+dy-4;y<=cy+dy+4;y++)for(let x=dx-6;x<=dx+6;x++){
      let denScore=0;
      for(let i=0;i<4;i++)denScore+=dot(patch(src,centers[i+3]+x,y,v),refs[den[i]]);
      const polarity=Math.sign(denScore);
      denScore=Math.abs(denScore)/4;
      if(denScore<.38)continue;
      for(let skew=-2;skew<=2;skew++){
        let score=denScore*4,num=0,gap=1,min=1;
        for(let i=0;i<3;i++){
          patch(src,centers[i]+x+skew,y,v);
          let first=-1,second=-1,digit=0;
          for(let n=0;n<10;n++){
            const value=dot(v,refs[n])*polarity;
            if(value>first){second=first;first=value;digit=n;}
            else if(value>second)second=value;
          }
          score+=first;num=num*10+digit;min=Math.min(min,first);gap=Math.min(gap,first-second);
        }
        score=score/7-.009*Math.abs(skew);
        if(score>best){best=score;answer={num,total,score,min,gap,denScore};}
      }
    }
    return answer;
  }
  let refs;
  function read(card,total,loc,right=false){
    if(!total||total>999)return;
    refs??=Object.fromEntries(Object.entries(RegionalGlyphs).map(([k,b])=>[k,normalize(Float32Array.from(atob(b),c=>c.charCodeAt(0)-128))]));
    const canvas=document.createElement('canvas');
    canvas.width=W;canvas.height=H;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(card,right?-555:-100,right?-990:-986,768,1072);
    const data=ctx.getImageData(0,0,W,H).data,pixels=new Uint8Array(W*H);
    for(let i=0;i<pixels.length;i++)pixels[i]=.3*data[4*i]+.6*data[4*i+1]+.1*data[4*i+2];
    const y=Math.round(loc/128),x=loc-y*128;
    return decode(pixels,total,x*2,y*2,refs);
  }
  return {read,patch,dot,normalize,centers,cy,W,H,decode};
})();
