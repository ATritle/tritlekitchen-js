'use strict';
// Browser companion only. The iPhone target uses Vision directly and never loads Tesseract.
globalThis.Scanner = (() => {
  let stream, video, generation=0, ready, timer, active;
  function stop() {
    generation++;
    clearInterval(timer);
    stream?.getTracks().forEach(t=>t.stop());
    if(video) video.srcObject=null;
    stream=null;
    video=null;
    active=null;
  }
  // The preview zoom is digital. Keep the sensor wide for edge detection and
  // take the OCR image directly from its original pixels at the detected box.
  function frame(box) {
    const {scale,dx,dy}=Framing.zoom(box);
    video.style.transform='translate('+100*dx+'%,'+100*dy+'%) scale('+scale+')';
  }
  function configure(mode,auto) {
    if(!active) return;
    Object.assign(active,{mode,auto,box:null});
    active.tracker.reset();
    frame(Framing.presets[mode]);
    active.status('waiting');
  }
  async function start(element,{mode,auto,status,onCapture}) {
    stop();
    const token=generation;
    // Use the same lens and field of view as the original holder calibration.
    const input=await navigator.mediaDevices.getUserMedia({video:{
      facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}
    }});
    if(token!==generation) {input.getTracks().forEach(t=>t.stop());return;}
    stream=input;
    video=element;
    video.srcObject=input;
    try {await element.play();} catch(error) {
      if(token===generation) stop();
      throw error;
    }
    if(token!==generation) return;
    const tracker=new Framing.SteadyCard();
    const sample=document.createElement('canvas');
    sample.width=Framing.W; sample.height=Framing.H;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    let lastTime=-1,misses=0;
    active={tracker,status};
    configure(mode,auto);
    function check(){
      if(token!==generation || !element.isConnected) return;
      if(document.hidden || element.paused || element.readyState<2 || !element.videoWidth){
        tracker.reset();
        return;
      }
      if(lastTime===element.currentTime) return;
      lastTime=element.currentTime;
      const w=sample.width,h=sample.height;
      ctx.drawImage(element,...Framing.viewport(element.videoWidth,element.videoHeight),0,0,w,h);
      const result=Framing.detect(ctx.getImageData(0,0,w,h).data,active.mode);
      if(result) {
        misses=0;
        active.box=result.box;
        frame(result.box);
        status('steady');
      } else {
        status('waiting');
        if(++misses>=3 && active.box){
          active.box=null;
          frame(Framing.presets[active.mode]);
        }
      }
      if(active.auto && tracker.update(result,performance.now())) onCapture(capture());
    }
    timer=setInterval(check,125);
    check();
  }
  function crop(image,x,y,width,height,threshold) {
    const canvas=document.createElement('canvas');
    canvas.width=Math.round((width<.2?2500:1800)*width);
    canvas.height=Math.round(canvas.width*image.height*height/(image.width*width));
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,image.width*x,image.height*y,image.width*width,image.height*height,0,0,canvas.width,canvas.height);
    if (threshold) {
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      const d=pixels.data;
      for(let i=0;i<d.length;i+=4) {
        d[i]=d[i+1]=d[i+2]=(.3*d[i]+.6*d[i+1]+.1*d[i+2]>threshold)?255:0;
      }
      ctx.putImageData(pixels,0,0);
    }
    return canvas;
  }
  function capture() {
    if(!video?.videoWidth || !active) return null;
    const canvas=document.createElement('canvas');
    const w=video.videoWidth, h=video.videoHeight;
    const rect=active.box || (active.mode==='holder'? Framing.presets.holder:null);
    const source=rect?Framing.cropRect(w,h,rect):Framing.viewport(w,h);
    canvas.width=Math.round(source[2]);
    canvas.height=Math.round(source[3]);
    canvas.getContext('2d').drawImage(video,...source,0,0,canvas.width,canvas.height);
    stop();
    return canvas;
  }
  async function engine() {
    const base=new URL('ocr',document.baseURI).href;
    if(!globalThis.Tesseract) await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=base+'/tesseract.min.js'; script.onload=resolve;script.onerror=reject;
      document.head.append(script);
    });
    const worker=await Tesseract.createWorker('eng',1,{workerPath:base+'/worker.min.js',corePath:base+'/tesseract-core-lstm.wasm.js',langPath:base,workerBlobURL:false});
    await worker.setParameters({tessedit_pageseg_mode:'11'});
    return worker;
  }
  async function readImage(input) {
    const img=input instanceof Blob?await createImageBitmap(input):input;
    try {
      if (img.width<100 || img.height<100 || img.height>img.width*4) throw Error('Invalid card dimensions');
      const worker=await (ready??=engine().catch(err=>{ready=null;throw err;}));
      const lines=[];
      async function region(...args) {
        const r=await worker.recognize(crop(img,...args));
        lines.push(r.data.text);
      }
      if(!(input instanceof Blob)) {
        // A single line of dark title text often survives shadows better than
        // a whole-frame read. Limit the focused passes to live camera frames.
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});
        await region(.18,.03,.45,.055,70);
        await region(.17,.023,.54,.071,100);
      }
      await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
      await region(0,0,1,.115,110);
      await region(0,0,1,.25);
      await region(.02,.9,.4,.08,85);
      await region(0,.78,1,.22);
      if (!/\d\s*\/\s*\d/.test(lines.join(' '))) await region(.6,.9,.36,.087);
      await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789/'});
      await region(.16,.942,.12,.028);
      await region(.16,.942,.12,.028,120);
      if(!(input instanceof Blob) && !/\d+\s*\/\s*\d+/.test(lines.join(' '))) {
        await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
        await region(.06,.50,.90,.36);
      }
      return lines.join('\n');
    } finally {img.close?.();}
  }
  // Cancel and reopen can overlap. Never mix two cards' settings on the same worker.
  let queue=Promise.resolve();
  function read(input){
    const job=queue.then(()=>readImage(input));
    queue=job.catch(()=>{});
    return job;
  }
  // Compare the artwork when several printings share an OCR name. Normalize
  // each channel independently so that dim holder lighting has less influence.
  // Only public catalog thumbnails are requested. The capture stays on device.
  function signature(image){
    const canvas=document.createElement('canvas');
    canvas.width=14;canvas.height=12;
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,.085*image.width,.11*image.height,.83*image.width,.41*image.height,0,0,14,12);
    const pixels=ctx.getImageData(0,0,14,12).data;
    const values=[];
    for(let c=0;c<3;c++) {
      let sum=0,sq=0;
      for(let i=c;i<pixels.length;i+=4) {sum+=pixels[i];sq+=pixels[i]**2;}
      const mean=sum/168,sd=Math.max(5,Math.sqrt(sq/168-mean*mean));
      for(let i=c;i<pixels.length;i+=4) values.push((pixels[i]-mean)/sd);
    }
    return values;
  }
  async function comparePrintings(input,cards,text) {
    if(!cards.length || /\d{1,3}\s*\/\s*\d{2,3}/.test(text)) return;
    const candidates=cards.filter(c=>c.key===cards[0].key && c.image).slice(0,12);
    if(candidates.length<2) return;
    const sample=signature(input);
    const scores=[];
    const lookups=candidates.map(async card=>{
      const img=new Image();
      img.crossOrigin='anonymous';
      img.src=card.image.startsWith('https:')?card.image+'/low.webp':card.image;
      await img.decode();
      const reference=signature(img);
      const score=reference.reduce((total,v,i)=>total+v*sample[i],0)/sample.length;
      scores.push({card,score});
    });
    await Promise.race([Promise.allSettled(lookups),new Promise(resolve=>setTimeout(resolve,1400))]);
    scores.sort((a,b)=>b.score-a.score);
    if(scores[0]?.score>.75 && scores[0].score-(scores[1]?.score||0)>.08){
      const index=cards.indexOf(scores[0].card);
      if(index>0) cards.unshift(...cards.splice(index,1));
    }
  }
  return {start,stop,capture,read,configure,comparePrintings};
})();
