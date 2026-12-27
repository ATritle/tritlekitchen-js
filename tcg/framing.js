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
  // Fit the calibrated card as a rigid rectangle. Vote for its rotation and
  // translation using pairs of long edges. No camera or preview zoom changes.
  function trackTray(rgba,w,h){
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
    const offsets=new Int32Array(38);
    function axis(horizontal,c,s,center,along,radius,n){
      const size=horizontal?ch:cw,span=horizontal?cw:ch;
      const data=horizontal?gy:gx;
      const ux=horizontal?-s:c,uy=horizontal?c:s;
      const vx=horizontal?c:-s,vy=horizontal?s:c;
      for(let i=0;i<n;i++){
        const t=along+(i/(n-1)-.5)*span*(n>24?.86:.54);
        offsets[i]=Math.round(t*vx)+Math.round(t*vy)*w;
      }
      const x=ox+ux*center+vx*along,y=oy+uy*center+vy*along;
      const bias=horizontal?(y-oy)/ch:(x-ox)/cw;
      // A tray lip and the top edge of a second card can both form a
      // plausible pair with a line inside the card. Prefer the ends of
      // the two detected side borders where the contrast actually stops.
      function ends(pos){
        let total=0;
        for(const side of [-1,1]){
          const u=along+side*cw*.5;
          for(const end of [-1,1])for(const d of [4,9,15]){
            const v=pos+end*ch*.5;
            const px=ox+u*c-v*s,py=oy+u*s+v*c;
            const du=4*c,dv=4*s;
            const diff=t=>{
              const x=px-t*s,y=py+t*c;
              const i=4*(Math.floor(x-du)+Math.floor(y-dv)*w);
              const j=4*(Math.floor(x+du)+Math.floor(y+dv)*w);
              if(i<0||j<0||i+2>=rgba.length||j+2>=rgba.length)return 0;
              return Math.min(120,Math.abs(rgba[i]-rgba[j])+Math.abs(rgba[i+1]-rgba[j+1])+Math.abs(rgba[i+2]-rgba[j+2]));
            };
            // In this top-loading tray, an exposed title belongs to the
            // card behind. Its bottom edge is hidden by the front card.
            total+=(end>0?1.65:.35)*(diff(-d*end)-diff(d*end));
          }
        }
        return total/9;
      }
      let best=0,at=center,weak=0;
      const half=size*.5;
      const start=Math.ceil(-radius),end=Math.floor(radius*(horizontal&&n<25?.67:1));
      for(let delta=start;delta<=end;delta++){
        const pos=center+delta;
        const a=Math.floor(ox+ux*(pos-half))+w*Math.floor(oy+uy*(pos-half));
        const b=Math.floor(ox+ux*(pos+half))+w*Math.floor(oy+uy*(pos+half));
        let lo=0,hi=0;
        for(let i=0;i<n;i++){
          const k=offsets[i];
          lo+=data[a+k]||0;
          hi+=data[b+k]||0;
        }
        const weakSide=Math.min(lo,hi)/n;
        const support=horizontal&&weakSide>12?ends(pos):0;
        const value=(horizontal?lo*.7+hi*1.3:lo+hi)/n+weakSide*.8-Math.abs(bias+delta/size)*36+support;
        if(value>best){best=value;at=pos;weak=weakSide;}
      }
      return {at,score:best,weak};
    }
    let best;
    function fit(deg,refine){
      const angle=deg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      const x=axis(false,c,s,refine?.u||0,refine?.v||0,refine?5:cw*.23,refine?38:19);
      const y=axis(true,c,s,refine?.v||0,x.at,refine?5:ch*.39,refine?38:19);
      const score=x.score+y.score+Math.min(x.score,y.score)*.36-Math.abs(deg)*.6;
      if(!best||score>best.score)best={score,deg,angle,c,s,u:x.at,v:y.at,weak:Math.min(x.weak,y.weak),pair:Math.min(x.score,y.score)};
    }
    for(let a=-12;a<=12;a+=1.5)fit(a);
    if(best.score<158||best.pair<53)return holder;
    const coarse=best;
    best=null;
    for(let i=-4;i<=4;i++)fit(coarse.deg+i*.375,coarse);
    if(best.weak<13||best.pair<64||best.score<195)return holder;
    const {u,v,c,s,angle}=best;
    const dx=(u*c-v*s)/cw,dy=(u*s+v*c)/ch;
    if(Math.abs(dx)>.225||dy<-.38||dy>.246)return holder;
    const quad=corners(gx,gy,w,h,ox+dx*cw,oy+dy*ch,cw,ch,c,s);
    return {...holder,x:holder.x+dx*holder.width,y:holder.y+dy*holder.height,
      dx,dy,tracked:true,angle,quad};
  }
  // Look for convergence of opposite borders in a narrow band around
  // the calibrated rectangle. Fit only long lines supported at both ends.
  // A sleeve seam, inner artwork edge or missing side is insufficient.
  function corners(gx,gy,w,h,cx,cy,cw,ch,c,s){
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
    reset(){this.previous=null;this.previousEnergy=null;this.previousPrint=null;this.missing=0;this.hold.reset();}
    captured(frame) {
      this.previous=frame?appearance(frame.sample):null;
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

