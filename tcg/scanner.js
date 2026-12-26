'use strict';
// Browser companion only. The iPhone target uses Vision directly and never loads Tesseract.
globalThis.Scanner = (() => {
  let stream, video, generation=0, ready;
  function stop() {
    generation++;
    stream?.getTracks().forEach(t=>t.stop());
    stream=null;
    video=null;
  }
  async function start(element) {
    stop();
    const token=generation;
    const input=await navigator.mediaDevices.getUserMedia({video:{
      facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}
    }});
    if(token!==generation) {input.getTracks().forEach(t=>t.stop());return;}
    stream=input;
    video=element;
    video.srcObject=input;
    await element.play();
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
    const canvas=document.createElement('canvas');
    const w=video.videoWidth, h=video.videoHeight;
    const ratio=video.offsetWidth/video.offsetHeight;
    canvas.width=Math.min(w,h*ratio);
    canvas.height=Math.min(h,w/ratio);
    canvas.getContext('2d').drawImage(video,(w-canvas.width)/2,(h-canvas.height)/2,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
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
  async function read(input) {
    const img=input instanceof Blob?await createImageBitmap(input):input;
    try {
      if (img.width<100 || img.height<100 || img.height>img.width*4) throw Error('Invalid card dimensions');
      const worker=await (ready??=engine().catch(err=>{ready=null;throw err;}));
      const lines=[];
      async function region(...args) {
        const r=await worker.recognize(crop(img,...args));
        lines.push(r.data.text);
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
      return lines.join('\n');
    } finally {img.close?.();}
  }
  return {start,stop,capture,read};
})();
