(function(root){
 'use strict';
 root.GreninjaZipper={create({route,openMask,pull}){
  const length=route.getTotalLength();
  function position(progress){
   const t=Math.max(0,Math.min(1,progress));
   const point=route.getPointAtLength(length*t);
   const before=route.getPointAtLength(Math.max(0,length*t-2));
   const after=route.getPointAtLength(Math.min(length,length*t+2));
   const angle=Math.atan2(after.y-before.y,after.x-before.x)*180/Math.PI-90;
   pull.style.left=point.x/10+'%';pull.style.top=point.y/1333.333*100+'%';
   pull.style.transform='translate(-50%,-50%) rotate('+angle+'deg)';
   openMask.style.strokeDasharray=length+' '+length;
   openMask.style.strokeDashoffset=String(length*(1-t));
  }
  async function travel(from,to,{reduced=false,duration=1400}={}){
   position(from);
   if(reduced){position(to);return}
   await new Promise(resolve=>{
    const start=performance.now();
    function frame(now){
     const elapsed=Math.min(1,(now-start)/duration);
     const eased=elapsed<.5?2*elapsed*elapsed:1-Math.pow(-2*elapsed+2,2)/2;
     position(from+(to-from)*eased);
     if(elapsed<1)requestAnimationFrame(frame);else resolve();
    }
    requestAnimationFrame(frame);
   });
  }
  position(0);
  return {position,travel};
 }};
})(window);
