'use strict';
// Build both cues on the Scan tap so iOS can play them on later captures.
globalThis.ScanSound=(()=>{
  let ctx,buffer,review,enabled=true;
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
        // Two descending beeps in one buffer. The gap stays audible even
        // when the next scan is already processing on the main thread.
        review=ctx.createBuffer(1,Math.round(ctx.sampleRate*.17),ctx.sampleRate);
        const tones=review.getChannelData(0);
        for(let i=0;i<tones.length;i++){
          const t=i/ctx.sampleRate,second=t>=.096;
          const elapsed=second?t-.096:t;
          const gain=Math.max(0,Math.min(1,elapsed/.004,(.074-elapsed)/.022));
          const phase=2*Math.PI*(second?660:990)*elapsed;
          tones[i]=gain*(.24*Math.sin(phase)+.04*Math.sin(2*phase));
        }
      }
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
    }catch{}
  }
  function play(kind='match'){
    const cue=kind==='review'?review:buffer;
    if(!enabled||!ctx||!cue||document.hidden)return;
    try{
      const source=ctx.createBufferSource();
      source.buffer=cue;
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
