'use strict';
// Browser companion only. The iPhone target uses Vision directly and never loads Tesseract.
globalThis.Scanner = (() => {
  let stream, video, generation=0, ready, timer, active;
  const recognized=new WeakMap();
  function stop() {
    generation++;
    clearInterval(timer);
    if(active?.frameHandle!=null)video?.cancelVideoFrameCallback?.(active.frameHandle);
    active?.matcher.close();
    stream?.getTracks().forEach(t=>t.stop());
    if(video) video.srcObject=null;
    stream=null;
    video=null;
    active=null;
  }
  // The holder preview and the captured pixels always use the same preset.
  function transform(box) {
    const {scale,dx,dy}=Framing.zoom(box);
    return 'translate('+100*dx+'%,'+100*dy+'%) scale('+scale+')';
  }
  function configure(mode,auto,batch=false) {
    if(!active) return;
    const changed=active.mode!==mode || active.batch!==batch;
    Object.assign(active,{mode,auto,batch,box:null,current:null});
    active.tracker.hold.fixed=mode==='holder';
    if(changed) active.tracker.reset();
    else active.tracker.hold.reset();
    video.style.transform=transform(Framing.presets[mode]);
    active.status('waiting');
  }
  async function start(element,{mode,auto,batch,status,onCapture,canCapture=()=>true}) {
    stop();
    const token=generation;
    element.style.transform=transform(Framing.presets[mode]);
    Visual.warm();
    warm().catch(()=>{}); // Prepare the text fallback while the camera opens.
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
    const tracker=new Framing.BatchTracker();
    const sample=document.createElement('canvas');
    sample.width=Framing.W; sample.height=Framing.H;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    let lastTime=-1,misses=0;
    const matcher=Visual.live(),vote=new Framing.LiveMatch();
    active={tracker,status,matcher};
    configure(mode,auto,batch);
    // The playback clock can advance even if the camera is repeating its
    // last frame. Where available, count only frames presented by the video.
    let presented=0;
    function presentedFrame(){
      if(token!==generation)return;
      presented++;
      active.frameHandle=element.requestVideoFrameCallback(presentedFrame);
    }
    if(typeof element.requestVideoFrameCallback==='function')
      active.frameHandle=element.requestVideoFrameCallback(presentedFrame);
    // Sample while the card settles, without advancing the batch or saving
    // speculative frames. A slow worker skips frames instead of queuing them.
    function matchLive(at){
      const hold=tracker.hold,anchor=hold.first,frames=hold.frames;
      if(!anchor||!matcher.available)return;
      const frame=grab();
      if(!frame)return;
      const img=aligned(frame);
      const job=matcher.query(img);
      if(img!==frame)img.width=img.height=0;
      if(!job){frame.width=frame.height=0;return;}
      job.then(hits=>{
        if(token!==generation||anchor!==hold.first||!element.isConnected||document.hidden||
          element.paused||!active.auto||performance.now()-at>180||(active.batch&&!canCapture()))return;
        const id=Visual.certain(hits)?hits[0].card.id:null;
        if(!vote.vote(hold,anchor,id,at,frames))return;
        recognized.set(frame,hits);
        status('swap');
        onCapture(commit(frame));
      }).finally(()=>{
        if(!recognized.has(frame))frame.width=frame.height=0;
      });
    }
    function check(){
      if(token!==generation || !element.isConnected) return;
      if(document.hidden || element.paused || element.readyState<2 || !element.videoWidth){
        tracker.hold.reset();
        return;
      }
      const sampleTime=active.frameHandle==null?element.currentTime:presented;
      if(lastTime===sampleTime) return;
      lastTime=sampleTime;
      const w=sample.width,h=sample.height;
      const holder=active.mode==='holder';
      const area=holder?Framing.cropRect(element.videoWidth,element.videoHeight,Framing.presets.holder)
                       :Framing.viewport(element.videoWidth,element.videoHeight);
      ctx.drawImage(element,...area,0,0,w,h);
      const pixels=ctx.getImageData(0,0,w,h).data;
      const result=holder?Framing.inspectHolder(pixels):Framing.detect(pixels,'handheld');
      if(result?.uncertain) {
        // Blur or glare interrupts the hold, but is not proof of card removal.
        tracker.hold.reset();
        status(tracker.waitingForSwap?'swap':'waiting');
        return;
      }
      active.current=result;
      if(!holder) {
        if(result) {
          misses=0;
          active.box=result.box;
          video.style.transform=transform(result.box);
        } else if(++misses>=3 && active.box) {
          active.box=null;
          video.style.transform=transform(Framing.presets.handheld);
        }
      }
      if(active.batch && !canCapture()) {
        tracker.hold.reset();
        status('busy');
        return;
      }
      const at=performance.now();
      if(active.auto && tracker.update(result,at)) {
        status('swap');
        onCapture(capture());
        return;
      }
      status(active.auto && tracker.waitingForSwap?'swap':result?'steady':'waiting');
      if(holder&&active.auto&&result)matchLive(at);
    }
    timer=setInterval(check,60);
    check();
  }
  function crop(image,x,y,width,height,threshold,resolution=width<.2?2500:1800) {
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(resolution*width);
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
  function grab() {
    if(!video?.videoWidth || !active) return null;
    const canvas=document.createElement('canvas');
    const w=video.videoWidth, h=video.videoHeight;
    const rect=active.mode==='holder'?Framing.presets.tray:active.box;
    canvas.wideTray=active.mode==='holder';
    const source=rect?Framing.cropRect(w,h,rect):Framing.viewport(w,h);
    canvas.width=Math.round(source[2]);
    canvas.height=Math.round(source[3]);
    canvas.getContext('2d').drawImage(video,...source,0,0,canvas.width,canvas.height);
    return canvas;
  }
  function capture(){return commit(grab());}
  function commit(canvas){
    if(!canvas)return null;
    if(active.batch) active.tracker.captured(active.current);
    else stop();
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
  function warm() {
    return ready??=engine().catch(err=>{ready=null;throw err;});
  }
  async function readImage(input,hits) {
    const img=input instanceof Blob?await createImageBitmap(input):input;
    try {
      if (img.width<100 || img.height<100 || img.height>img.width*4) throw Error('Invalid card dimensions');
      const worker=await warm();
      const lines=[];
      async function region(...args) {
        const piece=crop(img,...args);
        try { lines.push((await worker.recognize(piece)).data.text); }
        finally {piece.width=piece.height=0;}
      }
      const hasNumber=()=>/\d{1,3}\s*\/\s*\d{2,3}/.test(lines.join(' '));
      if(!(input instanceof Blob)) {
        // Read only the title and number bands on camera crops. Detailed
        // artwork and the attacks are expensive and tend to add noise.
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});
        await region(.18,.03,.45,.055,70);
        if(Visual.titleMatch(hits,lines[0]))return lines[0];
        if(!Stack.hasTitle(lines[0])) await region(.17,.023,.54,.071,100);
        if(!lines.some(Stack.hasTitle)) {
          await worker.setParameters({tessedit_pageseg_mode:'11'});
          await region(0,0,1,.115,110,1300);
          if(!lines.some(Stack.hasTitle)) await region(0,.025,1,.137,0,1250);
        }
        if(Visual.titleMatch(hits,lines.join('\n')))return lines.join('\n');
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789/'});
        await region(.16,.942,.12,.028);
        if(!hasNumber()) await region(.16,.942,.12,.028,120);
        if(!hasNumber()) {
          await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
          await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/ '});
          await region(.032,.93,.31,.046,0,1850);
          await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
          if(!hasNumber())await region(.02,.9,.4,.08,85,1300);
          if(!hasNumber()) await region(.68,.915,.29,.065,0,1500);
          if(!hasNumber() && !lines.some(Stack.hasTitle)) await region(0,.87,1,.117,0,1300);
        }
        return lines.join('\n');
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
  // Cancel and reopen can overlap. Never mix two cards' settings on the same worker.
  let queue=Promise.resolve();
  function read(input,valid=()=>true,hits=[]){
    const job=queue.then(()=>valid()?readImage(input,hits):'');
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
  // Reuse compact artwork fingerprints across a stack of cards. Keep the cache
  // bounded and never retain a camera frame or send one to the image service.
  const prints=new Map();
  function fingerprint(card) {
    const cached=prints.get(card.id);
    if(cached) return cached;
    const img=new Image();
    img.crossOrigin='anonymous';
    img.src=card.image.startsWith('https:')?card.image+'/low.webp':card.image;
    const job=img.decode().then(()=>signature(img)).catch(()=>null);
    if(prints.size>=256) prints.delete(prints.keys().next().value);
    prints.set(card.id,job);
    return job;
  }
  async function comparePrintings(input,cards,text) {
    const n=cards[0];
    if(n && /\d{1,3}\s*\/\s*\d{2,3}/.test(text) && Stack.clean(text).replaceAll(' ','').includes(n.key)
       && new RegExp('\\b0*'+n.digits+'\\s*/\\s*'+n.set.official+'\\b','i').test(text)) return true;
    const sample=signature(input);
    const scores=[];
    async function compare(card) {
      const ref=await fingerprint(card);
      if(ref) scores.push({card,score:ref.reduce((s,v,i)=>s+v*sample[i],0)/sample.length});
    }
    function promote(threshold) {
      scores.sort((a,b)=>b.score-a.score);
      if(!scores[0] || scores[0].score<threshold || scores[0].score-(scores[1]?.score||0)<.08) return false;
      const card=scores[0].card,index=cards.indexOf(card);
      if(index>0) cards.splice(index,1);
      if(index!==0) cards.unshift(card);
      return true;
    }
    const timeout=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    await Promise.race([Promise.all(Object.keys(catalog.spotlight).map(id=>compare(Stack.byID.get(id)))),timeout(250)]);
    if(promote(.93))return true;
    if(!n)return false;
    const stem=k=>k.replace(/(?:ex|gx|vmax|vstar|v)$/,'');
    const candidates=cards.filter(c=>c.image.startsWith('https:') && stem(c.key)===stem(n.key)).slice(0,12);
    const lookups=candidates.map(compare);
    await Promise.race([Promise.allSettled(lookups),timeout(650)]);
    return promote(.75);
  }
  function aligned(image){
    if(!image.wideTray)return image;
    const ctx=image.getContext('2d',{willReadFrequently:true});
    const w=image.width,h=image.height;
    const [x,y,width,height]=Framing.alignTray(ctx.getImageData(0,0,w,h).data,w,h);
    return crop(image,x/w,y/h,width/w,height/h,0,w);
  }
  async function rankCard(input,valid){
    const live=recognized.get(input);
    if(live&&valid())return {matches:Visual.choices(live),checked:true};
    const photo=input instanceof Blob;
    const img=photo?await createImageBitmap(input):aligned(input);
    const empty={matches:[],checked:false};
    try{
      if(!valid())return empty;
      const normalShape=Math.abs(img.width/img.height-63/88)<.075;
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      if(normalShape&&!Visual.ready)await Promise.race([Visual.warm(),wait(180)]);
      let hits=normalShape?Visual.rank(img):[];
      if(!valid())return empty;
      if(Visual.certain(hits))return {matches:Visual.choices(hits),checked:true};
      const text=await read(photo?input:img,valid,hits).catch(()=>'');
      if(!valid())return empty;
      if(!hits.length&&normalShape&&Visual.ready)hits=Visual.rank(img);
      let matches=Stack.recognize(text).slice(0,120);
      const first=matches[0],winner=hits[0];
      const pair=first&&Stack.exactPrint(text,first);
      if(pair)return {matches,checked:true};
      const titled=Visual.titleMatch(hits,text);
      if(titled&&!/\d\s*\/\s*\d/.test(text)){
        matches=[...new Set([titled.card,...matches,...Visual.choices(hits)])].slice(0,120);
        return {matches,checked:true};
      }
      // Break close artwork ties with the title or collector number when possible.
      if(winner){
        const gap=winner.score-(hits[1]?.score||0);
        const supported=matches.find(c=>c===winner.card);
        const tie=hits.find(h=>h.card===first&&h.score>=winner.score-.045);
        const strong=Visual.certain(hits)||(winner.score>=.8&&gap>.072&&supported);
        const tentative=winner.score>=.76&&gap>.06&&(!first||winner.card.key===first.key);
        if(!tie&&(strong||tentative)){
          matches=[...new Set([winner.card,...matches,...Visual.choices(hits)])].slice(0,120);
        }else if(winner.score>.7){
          matches=[...new Set([...matches.slice(0,1),...hits.filter(h=>h.score>.68).map(h=>h.card),...matches])].slice(0,120);
        }
        if(strong||tie||tentative)return {matches,checked:!!strong&&matches[0]===winner.card,text};
      }
      const checked=!!matches.length&&matches.slice(0,12).some(c=>c.image&&!Visual.has(c.id))
        &&await comparePrintings(img,matches,text);
      return {matches,checked,text};
    } finally{
      if(photo)img.close?.();
      else if(img!==input)img.width=img.height=0;
    }
  }
  async function identify(input,valid=()=>true){
    const {matches,checked,text=''}=await rankCard(input,valid);
    if(!checked&&input.setHint)Stack.prioritizeSet(matches,input.setHint,text);
    return {matches,checked};
  }
  return {start,stop,capture,read,configure,comparePrintings,identify,aligned};
})();
