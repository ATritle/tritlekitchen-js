'use strict';
// Coordinates are fractions of the *visible*, unzoomed 63:88 view, independent of sensor resolution.
globalThis.Framing=(()=>{
  const W=378, H=528;
  const presets={
    holder: {x:.409,y:.589,width:.317,height:.317},
    tray: {x:.409,y:.589,width:.354,height:.354},
    search: {x:.409,y:.561,width:.58,height:.60},
    handheld:{x:.5,y:.5,width:.89,height:.89}
  };
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  function viewport(w,h) {
    const width=Math.min(w,h*W/H),height=Math.min(h,w*H/W);
    return [(w-width)/2,(h-height)/2,width,height];
  }
  function cropRect(w,h,box) {
    const [left,top,width,height]=viewport(w,h);
    return [left+width*(box.x-box.width/2),top+height*(box.y-box.height/2),width*box.width,height*box.height];
  }
  function zoom(box) {
    const scale=box===presets.holder?2.55:Math.max(1,.89/Math.max(box.width,box.height));
    const offset=v=>clamp((.5-v)*scale,(1-scale)/2,(scale-1)/2);
    return {scale,dx:offset(box.x),dy:offset(box.y)};
  }
  // Search for four long, near-parallel boundaries. Capped contrast prevents an
  // isolated specular highlight or a few strong letters from winning a whole side.
  function edgePeaks(luma,anchor,vertical,side) {
    const dim=vertical?W:H, step=vertical?1:W, across=vertical?W:1;
    const center=dim*(vertical?anchor.x:anchor.y);
    const span=dim*anchor.width;
    const m=(vertical?H:W)*(vertical?anchor.y:anchor.x);
    const d=(vertical?H:W)*anchor.width*.24;
    const a=Math.ceil(m-d), b=Math.floor(m+d);
    const peaks=[];
    for(let distance=Math.floor(span*.17);distance<=span*.99;distance++) {
      const k=Math.round(center)+side*distance;
      if (k<5 || k>=dim-5) continue;
      let pos=0,neg=0;
      for(let j=a;j<=b;j+=2) {
        const i=k*step+j*across;
        const diff=luma[i+step]-luma[i-step];
        if(diff>0) pos+=Math.min(diff,45);
        else neg+=Math.min(-diff,45);
      }
      const score=(Math.max(pos,neg)+Math.min(pos,neg)*.45)*2/(b-a);
      if(score>9) peaks.push({k,score});
    }
    peaks.sort((a,b)=>b.score-a.score);
    const keep=[];
    for(const p of peaks) {
      if(!keep.some(t=>Math.abs(t.k-p.k)<4)) keep.push(p);
      if(keep.length===7) break;
    }
    return keep;
  }
  function spans(luma,anchor,vertical) {
    const dim=vertical?W:H, origin=vertical?anchor.x:anchor.y;
    const start=edgePeaks(luma,anchor,vertical,-1);
    const end=edgePeaks(luma,anchor,vertical,1);
    const pairs=[];
    for (const a of start) for(const b of end) {
      const length=(b.k-a.k)/dim, middle=(a.k+b.k+1)/(2*dim);
      if(length<anchor.width*.70 || length>anchor.width*1.54 ||
         Math.abs(middle-origin)>anchor.width*.38) continue;
      pairs.push({a:a.k,b:b.k,length,middle,strength:a.score+b.score});
    }
    return pairs;
  }
  // Check the entire perimeter including corners, prefer quiet surroundings.
  function edgeScore(luma,edge,start,end,vertical,sign) {
    const step=vertical?1:W, across=vertical?W:1;
    let hits=0,outer=0;
    for(let n=0;n<30;n++) {
      const i=edge*step+Math.round(start+(end-start)*(.05+.9*n/29))*across;
      const contrast=Math.max(Math.abs(luma[i-2*step]-luma[i+step]),
        Math.abs(luma[i-step]-luma[i+2*step]));
      if(contrast>=13) hits++;
      outer+=Math.min(30,Math.abs(luma[i+sign*2*step]-luma[i+sign*4*step]));
    }
    return hits<12?-Infinity:hits-outer/45;
  }
  // Silver borders can blend into the tray. If the detected boundary is the
  // inner border, look one border-width farther for the outside silhouette.
  function outside(luma,edge,start,end,vertical,sign,width) {
    const step=vertical?1:W, across=vertical?W:1, limit=vertical?W:H;
    if((sign===-1?edge:limit-edge)<width*.049) return sign===-1?0:limit;
    let best=0, result=edge+.5;
    for(let d=Math.max(3,Math.floor(width*.022));d<=width*.061;d++){
      const k=edge+sign*d;
      if(k<3 || k>=limit-3) continue;
      let support=0;
      for(let n=0;n<28;n++){
        const i=k*step+Math.round(start+(end-start)*(.07+.86*n/27))*across;
        const change=Math.abs(luma[i+step]-luma[i-step]);
        const noise=Math.abs(luma[i+2*step*sign]-luma[i+3*step*sign]);
        if(change>7 && change>noise*2) support+=1+Math.min(1,change/45);
      }
      if(support>23 && support>best){best=support;result=k+.5;}
    }
    return result;
  }
  function detect(rgba,mode) {
    const anchor=presets[mode],luma=new Uint8Array(W*H);
    for(let i=0,j=0;i<luma.length;i++,j+=4)
      luma[i]=(rgba[j]*3+rgba[j+1]*6+rgba[j+2])*.1;
    const xs=spans(luma,anchor,true),ys=spans(luma,anchor,false);
    let best=0, edges;
    for(const x of xs) for(const y of ys) {
      const shape=Math.abs(x.length/y.length-1);
      if(shape>.095) continue;
      const sides=edgeScore(luma,x.a,y.a,y.b,true,-1)+edgeScore(luma,x.b,y.a,y.b,true,1)+
        edgeScore(luma,y.a,x.a,x.b,false,-1)+edgeScore(luma,y.b,x.a,x.b,false,1);
      if(sides<77) continue;
      const center=Math.hypot(x.middle-anchor.x,y.middle-anchor.y)/anchor.width;
      const score=sides+(x.strength+y.strength)*.32-190*shape-40*center+18*x.length/anchor.width;
      if(score>best) {
        best=score;
        edges={x,y};
      }
    }
    if(!edges) return null;
    const {x,y}=edges;
    const left=outside(luma,x.a,y.a,y.b,true,-1,x.b-x.a);
    const right=outside(luma,x.b,y.a,y.b,true,1,x.b-x.a);
    let top=outside(luma,y.a,x.a,x.b,false,-1,x.b-x.a);
    let bottom=outside(luma,y.b,x.a,x.b,false,1,x.b-x.a);
    // If only one horizontal border is visible outside a full-art frame,
    // use the measured width and standard aspect to recover the opposite edge.
    const missing=(right-left)*H/W-(bottom-top);
    if(missing>3 && missing<(right-left)*.07) {
      if(bottom>y.b+2 && top>=y.a) top=Math.max(0,top-missing);
      else if(top<y.a-2 && bottom<=y.b+1) bottom=Math.min(H,bottom+missing);
    }
    const winner={x:(left+right)/2/W,y:(top+bottom)/2/H,width:(right-left)/W,height:(bottom-top)/H};
    const sample=new Uint8Array(20*28);
    let sum=0,sq=0,detail=0,titleDetail=0;
    for(let j=0;j<28;j++) for(let k=0;k<20;k++) {
      const i=Math.round((winner.x+((k+.5)/20-.5)*winner.width*.9)*W)+
        W*Math.round((winner.y+((j+.5)/28-.5)*winner.height*.94)*H);
      const v=sample[j*20+k]=luma[i];
      sum+=v;sq+=v*v;
      if(Math.abs(luma[i-1]-luma[i+1])+Math.abs(luma[i-W]-luma[i+W])>23){
        detail++;if(j<6) titleDetail++;
      }
    }
    // A blank tray, a shadow and a featureless card-sized rectangle are not cards.
    if(sq/sample.length-(sum/sample.length)**2<185 || detail<36 || titleDetail<6) return null;
    return {box:winner,sample};
  }
  // The tray has known geometry. Inspect only its interior, even if the border
  // blends into a sleeve. Look for print at multiple heights and use local
  // contrast so a shadow, an empty holder or a partial insertion isn't enough.
  function inspectHolder(rgba,lookForEnergy=false) {
    const sample=new Uint8Array(20*28);
    const gray=i=>(rgba[i]*3+rgba[i+1]*6+rgba[i+2])*.1;
    let sum=0,sq=0,detail=0,top=0,bottom=0,left=0,right=0;
    for(let y=0;y<28;y++) for(let x=0;x<20;x++) {
      const cx=Math.round((.05+(x+.5)*.045)*W);
      const cy=Math.round((.035+(y+.5)*.93/28)*H);
      let mean=0,edges=0;
      for(let dy=-4;dy<=4;dy+=4)for(let dx=-4;dx<=4;dx+=4) {
        const i=4*((cy+dy)*W+cx+dx);
        const value=gray(i);
        mean+=value;sum+=value;sq+=value*value;
        if(Math.abs(gray(i-12)-gray(i+12))+Math.abs(gray(i-12*W)-gray(i+12*W))>25)edges++;
      }
      sample[20*y+x]=Math.round(mean/9);
      detail+=edges;
      if(y<6)top+=edges;
      if(y>=21)bottom+=edges;
      if(x<7)left+=edges;
      if(x>=13)right+=edges;
    }
    if(lookForEnergy&&detail>=25){
      const energy=Energy.inspect(rgba,W,H);
      if(energy)return {box:presets.holder,sample,energy};
    }
    if(detail<50)return null;
    const n=sample.length*9;
    if(sq/n-(sum/n)**2<130 || detail<142 || top<22 || bottom<17 || left<25 || right<25)
      return {uncertain:true};
    return {box:presets.holder,sample};
  }
  // A taller stack shifts the top card and increases its apparent size.
  // Fit the current card to the calibrated aspect without moving the preview.
  function trackTray(rgba,w,h,previousWidth){
    const {search,holder}=presets;
    const cw=w*holder.width/search.width,ch=h*holder.height/search.height;
    const ox=w*(.5+(holder.x-search.x)/search.width),oy=h*(.5+(holder.y-search.y)/search.height);
    const gx=new Uint8Array(w*h),gy=new Uint8Array(w*h);
    // Capped RGB contrast keeps a bright rim from drowning out a dim border.
    for(let j=w+1;j<w*(h-1)-1;j++){
      const i=j*4,d=w*4;
      const x=Math.abs(rgba[i+4]-rgba[i-4])+Math.abs(rgba[i+5]-rgba[i-3])+Math.abs(rgba[i+6]-rgba[i-2]);
      const y=Math.abs(rgba[i+d]-rgba[i-d])+Math.abs(rgba[i+1+d]-rgba[i+1-d])+Math.abs(rgba[i+2+d]-rgba[i+2-d]);
      gx[j]=Math.min(90,x*1.45);gy[j]=Math.min(90,y*1.45);
    }
    // Project each side only once per angle. All candidate card sizes share
    // the line profiles, so a deep stack costs the same as a single card.
    const offsets=new Int32Array(36),length=2*h+1;
    const energy=new Float32Array(length),sides=new Float32Array(4*length);
    const silhouette=new Float32Array(4*length);
    const expected=previousWidth?clamp(previousWidth/holder.width,1,1.24):0;
    const minScale=.993,maxScale=1.24;
    // Horizontal edge strength at each row relative to the holder center.
    const lines=new Float32Array(length);
    function profile(side,c,s,along,refine,outerOnly=false){
      const horizontal=side>=2,sign=side%2?1:-1;
      const size=horizontal?ch:cw,span=horizontal?cw:ch;
      const data=horizontal?gy:gx;
      const ux=horizontal?-s:c,uy=horizontal?c:s;
      const vx=horizontal?c:-s,vy=horizontal?s:c;
      const n=refine?36:17;
      for(let i=0;i<n;i++){
        const t=along+(i/(n-1)-.5)*span*(refine?.83:.54);
        offsets[i]=Math.round(t*vx)+Math.round(t*vy)*w;
      }
      const lo=Math.floor(size*(horizontal?.10:.245)),hi=Math.ceil(size*(horizontal?.99:.85));
      for(let k=horizontal?0:lo-10;k<=hi+14;k++){
        const x=ox+ux*sign*k,y=oy+uy*sign*k;
        const p=Math.floor(x)+Math.floor(y)*w;
        let mass=0;
        for(let i=0;i<n;i++)mass+=data[p+offsets[i]]||0;
        energy[k]=mass/n;
        if(horizontal)lines[h+sign*k]=energy[k];
      }
      const base=side*length;
      for(let k=lo;k<=hi;k++){
        if(outerOnly){
          sides[base+k]=energy[k]-.65*(energy[k+3]+energy[k+6]+energy[k+9]);
          continue;
        }
        // When two silver borders touch, the inside edge of the printed
        // frame can be much clearer than the outer silhouette. Expect a
        // quiet band between them, roughly 3.7% of the card width.
        const outside=energy[k],rim=(energy[k-2]+energy[k-3]+energy[k-4])/3;
        if(expected){
          const quiet=Math.max(0,outside-.6*(energy[k+3]+energy[k+6]+energy[k+9]));
          silhouette[base+k]=outside-.36*rim-.075*(energy[k+4]+energy[k+8])+quiet*.42;
        }
        const inside=Math.max(energy[k-5]*.84,energy[k-6],energy[k-7],energy[k-8]*.86);
        sides[base+k]=outside*.98+inside*.86-rim*1.13+Math.max(0, outside-55)*.55;
        // The sidewalls outside the bottom edge are quieter than printing
        // inside the card. Reject inner lines that truncate the footer.
        if(side===3)sides[base+k]-=.135*(energy[k+4]+energy[k+8]+energy[k+13]);
      }
    }
    const fitX={},fitY={};
    function pair(out,horizontal,size,center,radius,profile=sides){
      const offset=(horizontal?2:0)*length;
      const half=size*.5;
      let best=-Infinity;
      const start=Math.round(half+center-radius),end=Math.round(half+center+radius);
      for(let r=start;r<=end;r++){
        const l=size-r;
        const a=profile[offset+l],b=profile[offset+length+r];
        const weak=Math.min(a,b);
        const score=(horizontal?.73*a+1.27*b:a+b)+weak*.46-Math.abs(r-half)*.21;
        if(score>best){best=score;out.pos=r-half;out.weak=weak;}
      }
      out.score=best;
    }
    // On a stack, exposed rims can form a larger rectangle than the top
    // card. A standard printed panel has several independent long rules
    // between the title and the footer. Fit them as a group, using the
    // same edge projections as the outer border search.
    let panel;
    function fitPanel(deg,refine){
      const angle=deg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      const from=refine?Math.round(refine.scale*ch)-5:Math.round(ch*.93);
      const to=refine?from+10:Math.round(ch*maxScale);
      const start=refine?Math.round(refine.v)-5:Math.round(-ch*.32);
      const end=refine?start+10:Math.round(ch*.21);
      for(let height=from;height<=to;height+=refine?1:2){
        const width=Math.round(height*cw/ch),half=Math.round(height/2);
        const rim=Math.round(.029*height),header=Math.round(.097*height);
        const picture=Math.round(.475*height),footer=Math.round(.858*height);
        const bar=Math.round(.89*height),gap=Math.round(.535*height),blank=Math.round(.83*height);
        const quiet=Math.round(.014*height);
        let vertical=0,v=0;
        for(let center=start;center<=end;center++){
          const y=h+center-half,b=y+height;
          const art=lines[y+header]+lines[y+picture]+lines[y+half];
          if(art<181)continue;
          const body=lines[y+footer]+lines[y+bar]-lines[y+blank]-lines[y+gap];
          if(body<55)continue;
          const edges=lines[y+rim]+lines[b-rim]-lines[y+quiet]-lines[b-quiet];
          if(edges<34)continue;
          // Reject coincidental artwork stripes and the different spacing
          // of vintage cards, even if the outside edge is very clear.
          if(refine&&(art<195||lines[y+footer]+lines[y+bar]<105||lines[y+rim]+lines[b-rim]<90))continue;
          const score=art+body+edges+.38*(lines[y]+lines[b]);
          if(score>vertical){vertical=score;v=center+(height*.5-half);}
        }
        if(vertical<(refine?450:345))continue;
        const pos=refine?refine.u:0;
        // The coarse pass can land on the inside of the silver rim. Its
        // outside edge can be more than six pixels away on a tall stack.
        // Include a full rim and rounding error when refining the panel.
        pair(fitX,false,width,pos,refine?Math.ceil(width*.055):cw*.225);
        if(fitX.weak<35)continue;
        const scale=height/ch;
        const support=vertical+fitX.score*.52;
        if(refine&&support<595)continue;
        const score=support-Math.abs(deg)*.85-
          (expected?Math.min(36,Math.abs(scale-expected)*850):120*Math.abs(scale-1));
        if(!panel||score>panel.score)panel={score,scale,u:fitX.pos,v,angle,c,s,deg};
      }
    }
    let best,stack;
    const angles=[];
    // When the last card's size is known, look for all four edges of the
    // next card at a common angle. A second card showing through at the top
    // or side should not pull the new card back to its own rotation.
    function fitStack(deg,seed){
      const angle=deg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      if(seed)for(let side=0;side<4;side++)profile(side,c,s,side>=2?seed.u:seed.v,seed);
      let local;
      for(let t=Math.max(minScale,expected-.019);t<Math.min(maxScale,expected+.032);t+=seed?.003:.006){
        pair(fitX,false,Math.round(cw*t),seed?.u||0,seed?6:cw*.225,silhouette);
        pair(fitY,true,Math.round(ch*t),seed?.v||0,seed?6:ch*.25,silhouette);
        const weak=Math.min(fitX.weak,fitY.weak);
        const score=fitX.score+fitY.score+weak-Math.abs(t-expected)*490;
        if(!local||score>local.score)local={score,weak,deg,c,s,angle,u:fitX.pos,v:fitY.pos,scale:t};
      }
      if(!seed)angles.push(local);
      else if(!stack||local.score>stack.score)stack=local;
    }
    function fit(deg,refine){
      const angle=deg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      for(let side=0;side<4;side++)profile(side,c,s,refine?(side>=2?refine.u:refine.v):0,refine);
      if(!refine)fitPanel(deg);
      if(!refine&&expected)fitStack(deg);
      const from=Math.max(minScale,refine?refine.scale-.03:minScale);
      const to=Math.min(maxScale,refine?refine.scale+.03:maxScale);
      for(let t=from;t<=to+.0001;t+=refine?.002:.007){
        const width=Math.round(cw*t),height=Math.round(ch*t);
        pair(fitX,false,width,refine?.u||0,refine?6:cw*.225);
        pair(fitY,true,height,refine?.v??(-ch*.065),refine?6:ch*.31);
        const weak=Math.min(fitX.weak,fitY.weak),pairScore=Math.min(fitX.score,fitY.score);
        const score=fitX.score+fitY.score+.35*pairScore-.8*Math.abs(deg)-(expected?Math.min(120,Math.abs(t-expected)*2450):195*Math.abs(t-1))-Math.max(0,-fitY.pos)*.8;
        if(!best||score>best.score)best={score,deg,angle,c,s,u:fitX.pos,v:fitY.pos,weak,pair:pairScore,
          scale:(width/cw+height/ch)*.5};
      }
    }
    for(let a=-12;a<=12;a+=1.5)fit(a);
    if(best.score<156||best.pair<48)return holder;
    const coarse=best;
    best=null;
    for(let i=-4;i<=4;i++)fit(coarse.deg+i*.375,coarse);
    if(best.weak<5||best.pair<55||best.score<185)return holder;
    // Trainer and Energy frames can be stronger than the actual silhouette.
    // Recheck all four outer edges at the measured angle, including when a
    // stack has raised the card. Require clear space beyond every edge.
    let outer;
    for(const d of [-.375,0,.375]){
      const angle=best.angle+d*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      for(let side=0;side<4;side++)profile(side,c,s,side>=2?best.u:best.v,true,true);
      const start=Math.max(minScale,best.scale-.075),end=Math.min(maxScale,best.scale+.088);
      for(let t=start;t<=end;t+=.003){
        if(expected&&Math.abs(t-expected)>.045)continue;
        pair(fitX,false,Math.round(cw*t),best.u,10);
        pair(fitY,true,Math.round(ch*t),best.v,10);
        const weak=Math.min(fitX.weak,fitY.weak);
        if(weak<59)continue;
        const score=fitX.score+fitY.score+weak-Math.abs(t-(expected||best.scale))*90;
        if(!outer||outer.score<score)outer={score,angle,c,s,scale:t,u:fitX.pos,v:fitY.pos};
      }
    }
    if(panel){
      const seed=panel;
      panel=null;
      for(let i=-3;i<=3;i++){
        const deg=seed.deg+i*.375,angle=deg*Math.PI/180;
        for(let side=0;side<4;side++)profile(side,Math.cos(angle),Math.sin(angle),side>=2?seed.u:seed.v,seed);
        fitPanel(deg,seed);
      }
      if(panel)best=panel;
    }
    // In a pile the next card can form a perfect rectangle around the
    // top one. Keep a supported panel unless it is below the holder size.
    const jump=expected&&!panel&&best.scale>expected+.032&&best.weak>150;
    if(!jump&&outer&&(!panel||panel.scale<.979||outer.scale<1.10&&
        Math.abs(outer.angle-panel.angle)<.028&&Math.abs(outer.scale-panel.scale)<.085&&
        Math.hypot(outer.u-panel.u,outer.v-panel.v)>4))best=outer;
    // A sudden increase in pile height can put all four outer edges
    // beyond the narrow previous-width search. Trust an isolated, strong
    // outline over a partial match against its inner rim in that case.
    if(angles.length&&!jump&&(!panel||Math.abs(panel.scale-expected)>.022||panel.scale<expected-.01)){
      angles.sort((a,b)=>b.score-a.score);
      const first=angles[0],other=angles.find(a=>Math.abs(a.deg-first.deg)>1.5);
      for(const seed of [first,other]){
        if(!seed||seed.score<first.score-110)continue;
        for(let i=-2;i<=2;i++)fitStack(seed.deg+i*.375,seed);
      }
      if(stack?.weak>32&&stack.score>351&&(!panel||panel.scale<expected-.01||
          Math.abs(stack.scale-panel.scale)>.024&&stack.score>440))best=stack;
    }
    const {u,v,c,s,angle}=best;
    const dx=(u*c-v*s)/cw,dy=(u*s+v*c)/ch;
    if(Math.abs(dx)>.225||dy<-.38||dy>.246)return holder;
    const scale=Math.abs(best.scale-1)<.007?1:best.scale;
    const quad=corners(gx,gy,w,h,ox+dx*cw,oy+dy*ch,cw*scale,ch*scale,c,s,best===panel);
    return {width:holder.width*scale,height:holder.height*scale,x:holder.x+dx*holder.width,y:holder.y+dy*holder.height,
      dx,dy,tracked:true,angle,quad,panel:best===panel};
  }
  // Look for convergence of opposite borders in a narrow band around
  // the calibrated rectangle. Fit only long lines supported at both ends.
  // A sleeve seam, inner artwork edge or missing side is insufficient.
  function corners(gx,gy,w,h,cx,cy,cw,ch,c,s,printed){
    function edge(horizontal,sign){
      const data=horizontal?gy:gx,size=horizontal?ch:cw,span=horizontal?cw:ch;
      const radius=Math.ceil(.06*size),length=2*radius+1;
      // Score whole candidate lines. A single scanline often has a stronger
      // edge at the inner artwork frame than at the actual outside border.
      const samples=new Float32Array(21*length);
      for(let k=-10;k<=10;k++){
        const along=.042*k*span;
        for(let j=-radius;j<=radius;j++){
          const cross=sign*size*.5+j,u=horizontal?along:cross,v=horizontal?cross:along;
          const x=Math.floor(cx+c*u-s*v),y=Math.floor(cy+s*u+c*v);
          if(x<1||x>=w-1||y<1||y>=h-1)continue;
          const i=x+w*y,step=horizontal?w:1;
          samples[(k+10)*length+j+radius]=data[i]+.25*(data[i+step]+data[i-step]);
        }
      }
      let best=0,base=0,slope=0;
      // Bias toward the calibrated plane, allowing modest trapezoidal skew.
      for(let d=-12;d<=12;d++)for(let a=-4;a<=4;a++){
        if(Math.abs(a)+Math.abs(d)*.5>radius)continue;
        let total=0,good=0;
        for(let k=-10;k<=10;k++){
          const val=samples[(k+10)*length+radius+a+Math.round(d*.042*k)];
          total+=Math.min(105,val);if(val>35)good++;
        }
        const score=total-63*Math.abs(a)-5*Math.abs(d)+12*sign*a;
        if(good>=16&&score>best){best=score;base=a;slope=d;}
      }
      if(!best)return null;
      let sx=0,sxx=0,sy=0,sxy=0,n=0;
      for(let k=-10;k<=10;k++){
        const t=k*.042,p=base+t*slope;
        let mass=0,weighted=0;
        for(let j=Math.ceil(p-1.6);j<=p+1.6;j++){
          if(Math.abs(j)>radius)continue;
          const val=samples[(k+10)*length+radius+j];
          mass+=val;weighted+=j*val;
        }
        if(mass<45)continue;
        n++;sx+=t;sxx+=t*t;sy+=weighted/mass;sxy+=t*weighted/mass;
      }
      if(n<16)return null;
      slope=(n*sxy-sx*sy)/(n*sxx-sx*sx);
      base=(sy-slope*sx)/n;
      if(Math.abs(base)+Math.abs(slope)*.5>.06*size)return null;
      return [sign*.5+base/size,slope/size];
    }
    const left=edge(false,-1),right=edge(false,1);
    if(!left||!right)return null;
    const top=edge(true,-1),bottom=edge(true,1);
    if(!top||!bottom)return null;
    const skew=Math.max(Math.abs(left[1]-right[1]),Math.abs(top[1]-bottom[1]));
    if(skew<.028||skew>.115||Math.abs(right[0]-left[0]-1)>.04||Math.abs(bottom[0]-top[0]-1)>.04)return null;
    // After rotation correction the two edges should fan out together.
    // A lone slanted line is often the illustration above an Energy footer.
    if(Math.abs(left[1]+right[1])>.032||Math.abs(top[1]+bottom[1])>.032)return null;
    // When the printed rules already line up, avoid pulling a single
    // lower corner onto an exposed edge of the card underneath.
    if(printed&&Math.abs(left[1]+right[1])+Math.abs(top[1]+bottom[1])>.024)return null;
    function cross(a,b){
      const u=(a[0]+a[1]*b[0])/(1-a[1]*b[1]);
      return [u+.5,b[0]+u*b[1]+.5];
    }
    return [cross(left,top),cross(right,top),cross(right,bottom),cross(left,bottom)];
  }
  // Inverse projective map from a 63:88 destination to four detected corners.
  // Use an overscan margin for the true corners and bilinear sampling to
  // retain digit strokes. The common straight-card path never executes this.
  function flatten(ctx,source,quad,pad){
    const {width,height}=ctx.canvas;
    const [a,b,c,d]=quad,rx=a[0]-b[0]+c[0]-d[0],ry=a[1]-b[1]+c[1]-d[1];
    const bx=b[0]-c[0],by=b[1]-c[1],dx=d[0]-c[0],dy=d[1]-c[1];
    const det=bx*dy-dx*by,g=(rx*dy-dx*ry)/det,k=(bx*ry-rx*by)/det;
    const ux=b[0]*(1+g)-a[0],uy=b[1]*(1+g)-a[1];
    const vx=d[0]*(1+k)-a[0],vy=d[1]*(1+k)-a[1];
    const stride=source.canvas.width;
    const pixels=source.getImageData(0,0,stride,source.canvas.height).data;
    const result=ctx.createImageData(width,height),out=result.data;
    for(let y=0,o=0;y<height;y++){
      const v=(y+.5)/height;
      for(let x=0;x<width;x++,o+=4){
        const u=(x+.5)/width,t=1/(1+g*u+k*v);
        const px=pad-.5+(a[0]+u*ux+v*vx)*width*t;
        const py=pad-.5+(a[1]+u*uy+v*vy)*height*t;
        const i=Math.floor(px),j=Math.floor(py),fx=px-i,fy=py-j;
        const p=4*(j*stride+i),q=p+4*stride;
        for(let m=0;m<3;m++){
          out[o+m]=(1-fy)*((1-fx)*pixels[p+m]+fx*pixels[p+4+m])+
            fy*((1-fx)*pixels[q+m]+fx*pixels[q+4+m]);
        }
        out[o+3]=255;
      }
    }
    ctx.putImageData(result,0,0);
  }
  // Draw directly from the video pixels, including the corners of a tilted
  // card. The samples, saved photo and footer reader all share this transform.
  function drawTray(ctx,source,box,correct=true){
    const w=source.videoWidth||source.width,h=source.videoHeight||source.height;
    const [x,y,cw,ch]=cropRect(w,h,box);
    const {width,height}=ctx.canvas;
    const dest=ctx,pad=correct&&box.quad?Math.ceil(height*.068)+2:0;
    if(pad){
      const tmp=document.createElement('canvas');
      tmp.width=width+2*pad;tmp.height=height+2*pad;
      ctx=tmp.getContext('2d',{willReadFrequently:true});
    }
    ctx.save();
    ctx.translate(width/2+pad,height/2+pad);
    ctx.scale(width/cw,height/ch);
    ctx.rotate(-(box.angle||0));
    ctx.drawImage(source,-x-cw/2,-y-ch/2,w,h);
    ctx.restore();
    if(pad){
      flatten(dest,ctx,box.quad,pad);
      ctx.canvas.width=ctx.canvas.height=0;
    }
  }
  // Recent lateral travel matters even at the instant a moving card
  // reverses direction. This guard is independent of vertical movement.
  class SideMotion {
    reset(){this.last=null;this.until=0;}
    moving(box,time){
      if(!box){this.reset();return false;}
      if(this.last&&time-this.at<230&&Math.abs(box.x-this.last.x)>.043*presets.holder.width)
        this.until=time+240;
      this.last=box;
      this.at=time;
      return time<this.until;
    }
  }
  // A rapid downward insertion can change the stability anchor on every
  // frame. Require the same clear ID at two fully tracked positions, movement
  // into the tray, and very little side-to-side movement.
  class DropMatch {
    reset(){this.previous=null;this.older=null;}
    vote(box,id,time){
      if(!id||!box?.tracked){this.reset();return false;}
      const prev=this.previous,older=this.older;
      this.older=prev;
      this.previous={box,id,time};
      if(!prev||prev.id!==id||time<=prev.time||time-prev.time>180)return false;
      const dy=box.dy-prev.box.dy;
      if(prev.box.dy<-.045&&dy>=.028&&dy<.3&&box.dy>=-.12&&box.dy<=.035&&
          Math.abs(box.dx-prev.box.dx)<.05&&Math.abs(box.dx)<.13)return true;
      // Let strong, consistent identity survive a small wobble near the
      // center even if moving edges restart the ordinary pixel stability test.
      return !!older&&older.id===id&&time-older.time>=110&&time-older.time<=300&&
        Math.abs(box.dx)<.085&&Math.abs(box.dy)<.10&&[prev,older].every(p=>
          Math.abs(p.box.dx-box.dx)<.042&&Math.abs(p.box.dy-box.dy)<.042);
    }
  }
  // Locate opposing borders within the wider saved crop. Only the recognition
  // image is aligned. Neither the live view nor the original scan can move.
  function alignTray(rgba,w,h){
    const expected=presets.holder.width/presets.tray.width;
    const gray=i=>(rgba[i]*3+rgba[i+1]*6+rgba[i+2])*.1;
    function axis(size,stride,across,other){
      const extent=Math.round(size*expected),pad=(size-extent)/2;
      function peaks(sign){
        const scores=[];
        for(let d=2;d<Math.ceil(pad*2.4);d++){
          const k=sign>0?d:size-d;
          let hits=0,strength=0;
          for(let n=0;n<48;n++){
            const i=4*(k*stride+Math.round(other*(.16+.68*n/47))*across);
            const edge=Math.abs(gray(i-8*stride)-gray(i+4*stride));
            if(edge>=8){hits++;strength+=Math.min(edge,45);}
          }
          if(hits>=26)scores.push({k,score:hits+strength/60-Math.abs(d-pad)*32/size});
        }
        return scores;
      }
      const near=peaks(1),far=peaks(-1);
      let best=0,start=pad,end=size-pad;
      for(const l of near)for(const r of far){
        const deviation=Math.abs(r.k-l.k-extent)/size;
        if(deviation>.022)continue;
        const score=l.score+r.score-deviation*900;
        if(score>best){best=score;start=l.k;end=r.k;}
      }
      if(!best){
        const l=near.sort((a,b)=>b.score-a.score)[0],r=far.sort((a,b)=>b.score-a.score)[0];
        const shift=(l?.score||0)>(r?.score||0)?l.k-pad:r?r.k-size+pad:0;
        // A lone line may be a printed border inset from the card edge.
        start+=clamp(shift,-.008*size,.008*size);end=start+extent;
      }
      const span=end-start;
      const center=clamp((end+start)/2,.485*size,.515*size);
      return [Math.round(center-span/2),Math.round(span)];
    }
    const [x,width]=axis(w,1,w,h),[y,height]=axis(h,w,1,w);
    // Use one 63:88 rectangle. Never grow the crop vertically to include a
    // strip of the next card, even if its border has stronger contrast.
    const span=Math.min(width,height*W/H,w*expected);
    const tall=span*H/W;
    return [clamp(x+(width-span)/2,0,w-span),clamp(y+height-tall,0,h-tall),span,tall];
  }
  class SteadyCard {
    constructor(fixed=false){this.fixed=fixed;this.reset();}
    reset(){this.first=null;this.fired=false;}
    update(frame,time) {
      if(this.fired) return false;
      if(!frame){this.reset();return false;}
      const first=this.first;
      let changed=!first || time-this.last>420;
      if(!changed){
        const a=first.box,b=frame.box;
        let diff=0,lighting=0;
        if(this.fixed){
          for(let i=0;i<frame.sample.length;i++)lighting+=first.sample[i]-frame.sample[i];
          lighting=clamp(lighting/frame.sample.length,-18,18);
        }
        for(let i=0;i<frame.sample.length;i++) diff+=Math.abs(first.sample[i]-frame.sample[i]-lighting);
        changed=diff/frame.sample.length>(this.fixed?5.5:12) || Math.hypot(a.x-b.x,a.y-b.y)>a.width*(this.fixed?.009:.022) ||
          Math.abs(a.width-b.width)+Math.abs(a.height-b.height)>a.width*.06;
      }
      if(changed){this.first=frame;this.since=time;this.frames=0;}
      this.last=time;
      this.frames++;
      this.fired=this.fixed?this.frames>=4&&time-this.since>=310:this.frames>=6&&time-this.since>=800;
      return this.fired;
    }
  }
  // A short detection dropout (e.g. glare) must not release a captured card.
  // Compare a blurred, brightness-independent view of the artwork so a direct
  // swap can rearm the scanner even when the tray never looks empty.
  function appearance(sample) {
    const values=[];
    let mean=0;
    for(let y=2;y<15;y+=3) for(let x=1;x<19;x+=3) {
      let sum=0;
      for(let r=0;r<3;r++)for(let k=0;k<3;k++)sum+=sample[20*(y+r)+x+k];
      values.push(sum/9);mean+=sum/9;
    }
    return values.map(v=>v-mean/values.length);
  }
  // A vote belongs to one uninterrupted hold. A changed crop, uncertain
  // match or lost frame starts the evidence for this card over again.
  class LiveMatch {
    vote(hold,anchor,id,at,frameNumber,unanimous=false){
      if(!anchor||anchor!==hold.first)return false;
      const agree=!!id&&anchor===this.anchor&&id===this.id&&at>this.at&&at-this.at<=220;
      this.anchor=anchor;
      this.id=id;
      this.at=at;
      return agree&&hold.fixed&&frameNumber>=3&&at-hold.since>=(unanimous?82:115);
    }
  }
  class BatchTracker {
    constructor(){this.hold=new SteadyCard();this.reset();}
    reset(){this.previous=null;this.previousWidth=undefined;this.previousEnergy=null;this.previousPrint=null;this.missing=0;this.hold.reset();}
    captured(frame) {
      this.previous=frame?appearance(frame.sample):null;
      this.previousWidth=frame?.box?.tracked?frame.box.width:undefined;
      this.previousEnergy=frame?.energy?.type;
      this.previousPrint=frame?.energy?.print||frame?.energy?.art?.id;
      this.missing=0;
      this.hold.reset();
    }
    update(frame,time,defer=false) {
      if(!frame) {
        this.hold.reset();
        if(++this.missing>=3) this.previous=null;
        return false;
      }
      this.missing=0;
      // Two different Basic Energy types can have identical grayscale layouts.
      const switched=this.previousEnergy&&frame.energy&&(this.previousEnergy!==frame.energy.type||
        (this.previousPrint&&frame.energy.print&&this.previousPrint!==frame.energy.print));
      if(this.previous&&!switched) {
        const a=appearance(frame.sample),b=this.previous;
        let dot=0,aa=0,bb=0;
        for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2;}
        if(dot>=.85*Math.sqrt(aa*bb)){
          this.hold.reset();
          return false;
        }
      }
      if(!this.hold.update(frame,time)) return false;
      if(defer)this.hold.fired=false;
      else this.captured(frame);
      return true;
    }
    get waitingForSwap(){return !!this.previous && !this.hold.first;}
  }
  return {W,H,presets,viewport,cropRect,zoom,detect,inspectHolder,trackTray,drawTray,DropMatch,SideMotion,alignTray,SteadyCard,BatchTracker,LiveMatch};
})();

