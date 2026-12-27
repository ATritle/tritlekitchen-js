'use strict';
// A short mechanical click, generated once. Unlock audio in the Scan tap
// so iOS can play it later when an automatic scan completes.
globalThis.ScanSound=(()=>{
  let ctx,buffer,enabled=true;
  try{enabled=localStorage.getItem('cardvault.sound')!=='off';}catch{}
  function prepare(){
    if(!enabled)return;
    try{
      if(!ctx){
        ctx=new (window.AudioContext||window.webkitAudioContext)();
        buffer=ctx.createBuffer(1,Math.round(ctx.sampleRate*.072),ctx.sampleRate);
        const wave=buffer.getChannelData(0);
        for(let i=0;i<wave.length;i++){
          const t=i/ctx.sampleRate;
          const impulse=(delay,f)=>{
            const d=t-delay;
            if(d<0)return 0;
            return (.55*Math.sin(2*Math.PI*f*d)+.33*(2*Math.random()-1)+.12*Math.sin(2*Math.PI*3400*d))
              *Math.exp(-d*126)*Math.min(1,d*2600);
          };
          wave[i]=impulse(0,1280)+.64*impulse(.024,850);
        }
      }
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
    }catch{}
  }
  function play(){
    if(!enabled||!ctx||!buffer||document.hidden)return;
    try{
      const source=ctx.createBufferSource();
      source.buffer=buffer;
      source.connect(ctx.destination);
      source.start();
      source.onended=()=>source.disconnect();
    }catch{}
  }
  function toggle(){
    enabled=!enabled;
    try{localStorage.setItem('cardvault.sound',enabled?'on':'off');}catch{}
    if(enabled){prepare();play();}
  }
  return {prepare,play,toggle,get enabled(){return enabled;}};
})();
