'use strict';
// Browser companion only. The iPhone target uses Vision directly and never loads Tesseract.
globalThis.Scanner = (() => {
  let stream, video, generation=0, ready, timer, active;
  const recognized=new WeakMap(),verified=new WeakMap();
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
    active.drop.reset();
    active.side.reset();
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
    const matcher=Visual.live(),vote=new Framing.LiveMatch(),drop=new Framing.DropMatch();
    const search=document.createElement('canvas');
    search.width=240;search.height=377;
    const searchCtx=search.getContext('2d',{willReadFrequently:true});
    const track=()=>{
      const rect=Framing.cropRect(element.videoWidth,element.videoHeight,Framing.presets.search);
      searchCtx.drawImage(element,...rect,0,0,search.width,search.height);
      return Framing.trackTray(searchCtx.getImageData(0,0,search.width,search.height).data,search.width,search.height);
    };
    active={tracker,status,matcher,drop,side:new Framing.SideMotion()};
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
      const observed=active.current;
      const frame=grab();
      if(!frame)return;
      const img=aligned(frame);
      const job=matcher.query(img,frame);
      if(img!==frame)img.width=img.height=0;
      if(!job){frame.width=frame.height=0;return;}
      job.then(hits=>{
        if(token!==generation||anchor!==hold.first||!element.isConnected||document.hidden||
          element.paused||!active.auto||performance.now()-at>180||(active.batch&&!canCapture()))return;
        const top=hits[0];
        // Two independent confident matches can tolerate one missing border.
        const proof=top?.learned||observed.box.tracked||(top?.combined??top?.score)>=.81;
        const id=proof&&Visual.certain(hits)&&(!Energy.type(top.card)||top.learned)&&
          (!observed.energy||Energy.type(top.card)===observed.energy.type)?top.card.id:null;
        const arriving=drop.vote(observed.box,id,at);
        const stable=vote.vote(hold,anchor,id,at,frames);
        if(!stable&&!arriving)return;
        recognized.set(frame,hits);
        status('swap');
        onCapture(commit(frame));
      }).finally(()=>{
        if(!recognized.has(frame))frame.width=frame.height=0;
      });
    }
    // A stable picture is only permission to try identification. It must
    // never, by itself, add a photo to the batch or play the success sound.
    let verifying=false,lastProbe=null;
    async function verify(){
      const anchor=tracker.hold.first;
      if(!anchor||lastProbe===anchor||verifying)return;
      const valid=()=>token===generation&&active.auto&&anchor===tracker.hold.first&&
        element.isConnected&&!document.hidden&&!element.paused&&(!active.batch||canCapture());
      // When two stacked cards expose competing top edges, use the
      // calibrated landing position for the settled card. The live matcher
      // still follows clean moving cards on their way into the holder.
      const box=active.current?.box;
      const frame=grab(active.mode==='holder'&&Math.abs(box?.dy||0)>.026);
      if(!frame)return;
      lastProbe=anchor;
      verifying=true;
      try{
        const match=await rankCard(frame,valid,true);
        if(!valid()||!match.matches.length)return;
        const bounded=active.mode!=='holder'||active.current?.box?.tracked;
        if(!match.learned&&!match.printed&&!match.clear&&!(bounded&&(match.checked||match.plausible||match.energy)))return;
        verified.set(frame,match);
        status('swap');
        onCapture(commit(frame));
      }catch{ /* A manual capture remains available if recognition fails. */ }
      finally{
        if(!verified.has(frame))frame.width=frame.height=0;
        verifying=false;
      }
    }
    function check(){
      if(token!==generation || !element.isConnected) return;
      if(document.hidden || element.paused || element.readyState<2 || !element.videoWidth){
        drop.reset();
        tracker.hold.reset();
        return;
      }
      const sampleTime=active.frameHandle==null?element.currentTime:presented;
      if(lastTime===sampleTime) return;
      lastTime=sampleTime;
      const w=sample.width,h=sample.height;
      const holder=active.mode==='holder';
      const tracked=holder?track():null;
      const area=holder?Framing.cropRect(element.videoWidth,element.videoHeight,tracked)
                       :Framing.viewport(element.videoWidth,element.videoHeight);
      ctx.drawImage(element,...area,0,0,w,h);
      const pixels=ctx.getImageData(0,0,w,h).data;
      const result=holder?Framing.inspectHolder(pixels,!!tracked.tracked):Framing.detect(pixels,'handheld');
      if(!result||result.uncertain)drop.reset();
      if(holder&&result?.box)result.box=tracked;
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
        drop.reset();
        tracker.hold.reset();
        status('busy');
        return;
      }
      const at=performance.now();
      if(holder&&active.auto&&active.side.moving(result?.box,at)){
        tracker.hold.reset();
        drop.reset();
        status('steady');
        return;
      }
      if(active.auto && tracker.update(result,at,true)) {
        if(holder&&tracked.tracked&&result.energy&&tracker.hold.first.energy?.type===result.energy.type){
          const frame=grab();
          const symbol=frame&&Energy.detect(frame);
          if(symbol?.type===result.energy.type){
            frame.energy=symbol;
            status('swap');
            onCapture(commit(frame));
            return;
          }
          if(frame)frame.width=frame.height=0;
        }
        verify();
      }
      const candidate=result&&(!active.auto||(!holder||tracked.tracked)&&lastProbe!==tracker.hold.first);
      status(active.auto && tracker.waitingForSwap?'swap':candidate?'steady':'waiting');
      if(holder&&active.auto&&result&&lastProbe!==tracker.hold.first)matchLive(at);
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
  function grab(atRest=false) {
    if(!video?.videoWidth || !active) return null;
    const canvas=document.createElement('canvas');
    const w=video.videoWidth, h=video.videoHeight;
    const {tray,holder}=Framing.presets;
    const current=active.current?.box||holder;
    const box=atRest?{...current,y:holder.y}:current;
    const scale=box.width/holder.width;
    const rect=active.mode==='holder'?{x:box.x,y:box.y,width:tray.width*scale,height:tray.height*scale}:active.box;
    canvas.wideTray=active.mode==='holder';
    const source=rect?Framing.cropRect(w,h,rect):Framing.viewport(w,h);
    canvas.width=Math.round(source[2]);
    canvas.height=Math.round(source[3]);
    canvas.getContext('2d').drawImage(video,...source,0,0,canvas.width,canvas.height);
    if(!canvas.wideTray)return canvas;
    const card=aligned(canvas);
    canvas.width=canvas.height=0;
    return card;
  }
  function capture(){return commit(grab());}
  function commit(canvas){
    if(!canvas)return null;
    active.drop.reset();
    active.side.reset();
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
      if(input.energy){
        // The symbol already identifies the type. Read just the printed
        // collector code, so sparse Energy cards don't queue a dozen OCR jobs.
        const ref=Stack.byID.get(input.energy.id);
        const modern=['me','sv','swsh'].includes(ref?.set.series);
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:modern?'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/ ':'0123456789/'});
        if(modern)await region(.026,.925,.33,.055,0,1800);
        else await region(.755,.922,.22,.052,0,2200);
        return lines[0];
      }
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
    if(!image.wideTray||image.tight)return image;
    const ctx=image.getContext('2d',{willReadFrequently:true});
    const w=image.width,h=image.height;
    const [x,y,width,height]=Framing.alignTray(ctx.getImageData(0,0,w,h).data,w,h);
    const card=document.createElement('canvas');
    const k=Math.max(1,Math.round(width/63));
    card.width=k*63;card.height=k*88;
    card.wideTray=true;card.tight=true;
    card.getContext('2d',{willReadFrequently:true}).drawImage(image,x,y,width,height,0,0,card.width,card.height);
    return card;
  }
  function lesson(input){
    if(!input?.wideTray||!HolderLearning.active)return null;
    let img;
    try{
      img=aligned(input);
      return Visual.trainingPair(img,input);
    }catch{return null;}
    finally{if(img&&img!==input)img.width=img.height=0;}
  }
  async function fromThumbnail(src,tight=false){
    const image=new Image();
    const canvas=document.createElement('canvas');
    try{
      image.src=src;
      await image.decode();
      canvas.width=image.naturalWidth;
      canvas.height=image.naturalHeight;
      canvas.wideTray=true;
      canvas.tight=tight;
      canvas.getContext('2d').drawImage(image,0,0);
      return lesson(canvas);
    }catch{return null;}
    finally{canvas.width=canvas.height=0;}
  }
  async function rankCard(input,valid,probe=false){
    if(verified.has(input)&&valid())return verified.get(input);
    const live=recognized.get(input);
    if(live&&valid())return {matches:Visual.choices(live),checked:true,learned:!!live[0].learned};
    const photo=input instanceof Blob;
    const img=photo?await createImageBitmap(input):aligned(input);
    const empty={matches:[],checked:false};
    try{
      if(!valid())return empty;
      const normalShape=Math.abs(img.width/img.height-63/88)<.075;
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      if(normalShape&&!Visual.ready)await Promise.race([Visual.warm(),wait(180)]);
      const tray=input.wideTray?input:null;
      let hits=normalShape?Visual.rank(img,tray):[];
      if(tray&&!input.tight&&!Visual.certain(hits))hits=await Visual.refine(tray,hits,valid);
      if(!valid())return empty;
      const symbol=normalShape&&!hits[0]?.learned&&(input.energy||Energy.detect(img));
      if(symbol){
        if(probe)return {...Energy.choices(symbol,hits,input.setHint),symbol,hits};
        img.energy=symbol;
        const text=await read(img,valid,[]).catch(()=>'');
        return Energy.choices(symbol,hits,input.setHint,text);
      }
      if(Visual.certain(hits)&&(!Energy.type(hits[0].card)||hits[0].learned))
        return {matches:Visual.choices(hits),checked:true,learned:!!hits[0].learned,clear:(hits[0].combined??hits[0].score)>=.81};
      // Avoid repeatedly running text recognition on texture or desk clutter.
      if(probe&&tray&&!hits.length&&!active?.current?.box?.tracked)return empty;
      const text=await read(photo?input:img,valid,hits).catch(()=>'');
      if(!valid())return empty;
      if(!hits.length&&normalShape&&Visual.ready)hits=Visual.rank(img,tray);
      let matches=Stack.recognize(text).slice(0,120);
      const first=matches[0],winner=hits[0];
      const pair=first&&Stack.exactPrint(text,first);
      if(pair)return {matches,checked:true,printed:true};
      const titled=Visual.titleMatch(hits,text);
      if(titled&&!/\d\s*\/\s*\d/.test(text)){
        matches=[...new Set([titled.card,...matches,...Visual.choices(hits)])].slice(0,120);
        return {matches,checked:true};
      }
      // Raw contrast and trained similarity have different ranges. Keep
      // credible artwork candidates even if OCR produces no words at all.
      if(winner){
        const score=winner.combined??winner.score;
        const gap=score-(hits[1]?.combined??hits[1]?.score??0);
        const supported=matches.includes(winner.card);
        const corrected=winner.personal>=.88&&winner.personalMargin>=.075;
        const strong=!winner.conflict&&(Visual.certain(hits)||
          (score>=.72&&gap>.07&&supported&&winner.score>=.57));
        const usable=score>=.6&&winner.score>=.46;
        const printed=/\d\s*\/\s*\d/.test(text);
        const tied=first&&hits.find(h=>h.card===first&&
          (h.combined??h.score)>=score-.055);
        const head=corrected&&!printed?winner.card:tied?first:
          strong||usable&&(!first||(!printed&&(winner.card.key===first.key||gap>.09)))?winner.card:first;
        const alternatives=hits.filter(h=>h.personal>=.76||(h.combined??h.score)>.56).map(h=>h.card);
        if(head||alternatives.length){
          matches=[...new Set([head,...alternatives,...matches].filter(Boolean))].slice(0,120);
          if(strong||corrected||usable||!first)
            return {matches,checked:!!strong&&matches[0]===winner.card,plausible:score>=.75&&winner.score>=.61,text};
        }
      }
      if(probe)return {matches,checked:false,text};
      const checked=!!matches.length&&matches.slice(0,12).some(c=>c.image&&!Visual.has(c.id))
        &&await comparePrintings(img,matches,text);
      return {matches,checked,text};
    } finally{
      if(photo)img.close?.();
      else if(img!==input)img.width=img.height=0;
    }
  }
  async function identify(input,valid=()=>true){
    const result=await rankCard(input,valid);
    if(result.symbol)return Energy.choices(result.symbol,result.hits,input.setHint);
    const {matches,checked,text='',learned=false}=result;
    if(!checked&&input.setHint)Stack.prioritizeSet(matches,input.setHint,text);
    return {matches,checked,learned};
  }
  return {start,stop,capture,read,configure,comparePrintings,identify,aligned,lesson,fromThumbnail};
})();
