'use strict';
// Browser companion only. The iPhone target uses Vision directly and never loads Tesseract.
globalThis.Scanner = (() => {
  let stream, video, generation=0, ready, timer, active;
  const recognized=new WeakMap(),verified=new WeakMap();
  function stop() {
    generation++;
    clearTimeout(timer);
    active?.recent.reset();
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
  function configure(mode,auto,batch=false,language='en') {
    if(!active) return;
    const changed=active.mode!==mode || active.batch!==batch||active.language!==language;
    Object.assign(active,{mode,auto,batch,language,current:null});
    active.drop.reset();
    active.recent.reset();
    active.foil.reset();
    active.finishRecord=null;
    active.side.reset();
    active.tracker.hold.fixed=mode==='holder';
    if(changed){active.tracker.reset();active.lastLanguage=null;}
    if(changed||!auto)active.printRecord=null;
    else active.tracker.hold.reset();
    video.style.transform=transform(Framing.presets[mode]);
    active.status('waiting');
  }
  async function start(element,{mode,auto,batch,status,onCapture,canCapture=()=>true,language='en'}) {
    stop();
    const token=generation;
    element.style.transform=transform(Framing.presets[mode]);
    Visual.warm();
    warm().catch(()=>{}); // Prepare the text fallback while the camera opens.
    // Use the same lens and field of view as the original holder calibration.
    const input=await navigator.mediaDevices.getUserMedia({video:{
      facingMode:{ideal:'environment'},width:{ideal:3264},height:{ideal:2448},aspectRatio:{ideal:4/3}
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
    let lastTime=-1;
    const matcher=Visual.live(),vote=new Framing.LiveMatch(),drop=new Framing.DropMatch();
    const search=document.createElement('canvas');
    search.width=290;search.height=419;
    const searchCtx=search.getContext('2d',{willReadFrequently:true});
    const track=()=>{
      const rect=Framing.cropRect(element.videoWidth,element.videoHeight,Framing.presets.search);
      searchCtx.drawImage(element,...rect,0,0,search.width,search.height);
      // A bare Energy can expose the previous card's border. Measure the
      // new silhouette independently before checking its central symbol.
      const previousWidth=tracker.previous&&!tracker.previousEnergy?tracker.previousWidth:undefined;
      return Framing.trackTray(searchCtx.getImageData(0,0,search.width,search.height).data,search.width,search.height,previousWidth);
    };
    const recent=new HolderFrames.RecentFrames();
    const foil=new CardFinish.Trail();
    active={tracker,status,matcher,drop,recent,foil,side:new Framing.SideMotion()};
    configure(mode,auto,batch,language);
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
    function metrics(){return HolderFrames.measure(pixelsForFrame,Framing.W,Framing.H);}
    let pixelsForFrame;
    // A moving reflection can change coarse appearance enough to look like
    // a swap. An emptied tray or two confident opposite finish readings
    // have already released tracker.previous and permit a new copy.
    function samePrinting(image,card){
      if(active.language==='auto'&&active.finishRecord?.stampID&&RegionalScan.detect(image).language!=='en')return false;
      const last=active.finishRecord;
      if(!active.batch||!tracker.previous||!last?.stampID||last.stampID!==card?.id||
         !active.current?.sample||Stamps.detect(image,card.id)!==last.stamped)return false;
      const side=last.set&&CardFinish.readCode(image,last.set)?.side;
      if(side&&side!==last.side)return false;
      tracker.captured(active.current);
      recent.reset();drop.reset();foil.reset();
      status('swap');
      return true;
    }
    // An adjacent copy can have identical artwork at the duplicate
    // detector's resolution. While waiting for a swap, ask the existing
    // worker occasionally, and require two fresh reads of a different
    // set mark + fraction. Never run OCR or queue camera frames here.
    function checkReprint(at){
      const last=active.printRecord,peers=globalThis.PrintDetails?.peers[last?.id];
      if(!last?.id||!peers?.length||at<last.next||!matcher.available)return;
      const frame=grab();
      if(!frame)return;
      last.next=at+165;
      const job=matcher.query(frame,frame);
      if(!job){frame.width=frame.height=0;return;}
      const current=()=>token===generation&&active?.printRecord===last&&active.auto&&active.batch&&
        tracker.waitingForSwap&&active.current?.box?.tracked&&!document.hidden&&element.isConnected&&
        !element.paused&&performance.now()-at<200&&canCapture();
      job.then(hits=>{
        if(!current())return;
        const top=hits[0],id=top?.card.id;
        if(!id||!peers.includes(id)||top.detailVerified!=='fraction'||top.conflict||!Visual.certain(hits)){
          last.candidate=null;
          return;
        }
        const prior=last.candidate;
        last.candidate={id,at};
        if(prior?.id!==id||at-prior.at>420)return;
        const type=Energy.type(top.card),symbol=Energy.detect(frame);
        if(symbol&&symbol.type!==type)return;
        let match;
        if(symbol){
          const footer=Printing.footer(frame,symbol.type);
          const mark=footer?null:Printing.symbol(frame,top.card.set.id,false,Energy.setsFor(symbol.type));
          match=Energy.choices(symbol,hits,null,'',footer,mark);
        }else match=byArtwork(frame,hits);
        if(!match.checked||match.matches[0]?.id!==id||!current())return;
        verified.set(frame,match);
        status('swap');
        onCapture(commit(frame));
      }).finally(()=>{if(!verified.has(frame))frame.width=frame.height=0;});
    }
    // A number shared by two translations can look identical to the
    // low-resolution duplicate filter. Require two fresh, consistent
    // reads of the new printing before rearming the normal stability test.
    function checkTranslation(at){
      const last=active.lastLanguage;
      if(!last||at<last.next)return;
      last.next=at+260;
      const frame=grab();
      if(!frame)return;
      try{
        const {language,clear,mark}=RegionalScan.detect(frame);
        // Distinguishing languages needs less evidence than confirming
        // the exact set. Similar set codes still go through review.
        const distinct=language!=='en'&&mark?.languageGap>.12&&mark.text>.54&&mark.fraction>.5;
        if((!clear&&!distinct)||language===last.language){last.vote=null;return;}
        let key;
        if(language==='en'){
          // Loss of the original set mark in glare is not a swap.
          const hits=Visual.rank(frame,frame.wideTray?frame:null),top=hits[0];
          if(top&&Visual.certain(hits)){
            const id=top.card.set.id;
            if(top.detailVerified||top.printVerified||CardFinish.readCode(frame,id,true)?.setConfirmed||
               Printing.symbol(frame,id,true)?.id===id)key=top.card.id;
          }
        }else if(mark?.checked||distinct)key=language+'-'+mark.set.code;
        if(key&&key===last.vote?.key&&at-last.vote.at<600){
          tracker.reset();
          active.lastLanguage=active.finishRecord=active.printRecord=null;
          recent.reset();foil.reset();drop.reset();
        }else{
          last.vote=key?{key,at}:null;
          if(key)last.next=at+100;
        }
      }finally{frame.width=frame.height=0;}
    }
    function matchLive(at){
      const hold=tracker.hold,anchor=hold.first,frames=hold.frames;
      if(!anchor||!matcher.available)return;
      const observed=active.current;
      const frame=grab();
      if(!frame)return;
      if(observed.energy){
        foil.reset();
        // Skip the catalog search on frames already classified as Energy.
        const key=recent.energyID(observed.energy);
        if(key)recent.offer(frame,at,[],false,metrics(),key);
        else recent.discard();
        if(recent.best?.frame!==frame)frame.width=frame.height=0;
        return;
      }
      const img=aligned(frame);
      const job=matcher.query(img,frame);
      if(img!==frame)img.width=img.height=0;
      if(!job){frame.width=frame.height=0;return;}
      const quality=metrics();
      const patch=active.batch&&CardFinish.enabled&&observed.box.tracked?
        CardFinish.sample(pixelsForFrame,Framing.W,Framing.H):null;
      active.quick=active.batch&&observed.box.tracked&&frames<3;
      job.then(hits=>{
        if(token!==generation||anchor!==hold.first||!element.isConnected||document.hidden||
          element.paused||!active.auto||performance.now()-at>180||(active.batch&&!canCapture()))return;
        const top=hits[0];
        // Two independent confident matches can tolerate one missing border.
        const proof=top?.learned||observed.box.tracked||(top?.combined??top?.score)>=.81;
        const id=proof&&(Visual.certain(hits)||Visual.panelMatch(frame,hits))&&
          (!Energy.type(top.card)||Energy.verifiedPrint(top))&&!observed.energy?top.card.id:null;
        // Store color changes separately from identity votes. Require a
        // consistent visual candidate and confirm its identity at save time.
        const candidate=top&&!top.conflict&&(top.combined??top.score)>=.63?top.card.id:null;
        foil.offer(id||candidate,at,patch);
        recent.offer(frame,at,hits,id,quality);
        const arriving=drop.vote(observed.box,id,at);
        const stable=vote.vote(hold,anchor,id,at,frames,observed.box.tracked&&recent.reliable(id));
        if(!stable&&!arriving)return;
        const best=recent.take(frame,id,null,true);
        const selected=best?.frame||frame;
        if(samePrinting(selected,(best?.hits||hits)[0].card)){
          selected.width=selected.height=0;
          return;
        }
        // A drop can span two stability anchors. Never reuse pixels from
        // an earlier hold, even for the same print.
        if(recent.best?.frame===selected)recent.best=null;
        recognized.set(selected,best?.hits||hits);
        status('swap');
        onCapture(commit(selected));
      }).finally(()=>{
        if(!recognized.has(frame)&&recent.best?.frame!==frame)frame.width=frame.height=0;
      });
    }
    // A stable picture is only permission to try identification. It must
    // never, by itself, add a photo to the batch or play the success sound.
    // A failed read must not permanently block the same stationary card.
    // Back off expensive text reads, but keep watching for a clear frame.
    let probing=null,lastProbe=null,attempts=0,retryAt=0,nextLook=0;
    const maxProbes=3;
    async function verify(){
      const anchor=tracker.hold.first;
      if(!anchor||probing)return;
      if(anchor!==lastProbe)attempts=0;
      else if(attempts>=maxProbes||performance.now()<retryAt)return;
      if(attempts&&active.mode==='holder'&&!active.current?.box?.tracked)return;
      const valid=()=>token===generation&&active.auto&&anchor===tracker.hold.first&&
        element.isConnected&&!document.hidden&&!element.paused&&(!active.batch||canCapture());
      let frame=grab();
      if(!frame)return;
      const selected=!attempts&&!active.current?.energy&&recent.best?.hits.length&&recent.take(frame,recent.best.id,metrics());
      if(selected)frame=selected.frame;
      probing=lastProbe=anchor;
      attempts++;
      try{
        if(active.language==='auto'&&!frame.guideOnly&&(active.mode!=='holder'||active.current?.box?.tracked)&&
          RegionalScan.detect(frame).language!=='en'){
          if(valid()){status('swap');onCapture(commit(frame));frame=null;}
          return;
        }
        const match=await rankCard(frame,valid,true,selected?.hits,recent);
        if(frame.guideOnly&&!match.checked)return;
        if(!valid()||!match.matches.length)return;
        const bounded=active.mode!=='holder'||active.current?.box?.tracked;
        if(!match.learned&&!match.printed&&!match.clear&&!(bounded&&(match.checked||match.plausible||match.energy)))return;
        if(match.checked&&samePrinting(frame,match.matches[0]))return;
        verified.set(frame,match);
        status('swap');
        onCapture(commit(frame));
      }catch{ /* A manual capture remains available if recognition fails. */ }
      finally{
        if(frame&&!verified.has(frame)){
          frame.width=frame.height=0;
          retryAt=performance.now()+(attempts===1?400:1000);
          nextLook=0;
        }
        probing=null;
      }
    }
    function resetHold(){
      tracker.hold.reset();
      recent.reset();
      foil.reset();
    }
    function check(){
      if(token!==generation || !element.isConnected) return;
      if(document.hidden || element.paused || element.readyState<2 || !element.videoWidth){
        drop.reset();
        resetHold();
        return;
      }
      const sampleTime=active.frameHandle==null?element.currentTime:presented;
      if(lastTime===sampleTime) return;
      lastTime=sampleTime;
      const w=sample.width,h=sample.height;
      const holder=active.mode==='holder';
      const tracked=holder?track():null;
      if(holder)Framing.drawTray(ctx,element,tracked,false);
      else ctx.drawImage(element,...Framing.viewport(element.videoWidth,element.videoHeight),0,0,w,h);
      const pixels=pixelsForFrame=ctx.getImageData(0,0,w,h).data;
      let result=holder?Framing.inspectHolder(pixels,!!tracked.tracked):Framing.detect(pixels,'handheld');
      // The preview never follows the detector. If the outer edge blends
      // into the background, test the fixed guide against the catalog.
      if(!holder&&!result&&active.auto){
        ctx.drawImage(element,...Framing.cropRect(element.videoWidth,element.videoHeight,Framing.presets.handheld),0,0,w,h);
        result=Framing.inspectHolder(ctx.getImageData(0,0,w,h).data);
        if(result)Object.assign(result,{box:Framing.presets.handheld,guideOnly:true});
      }
      if(!result||result.uncertain){drop.reset();foil.reset();}
      if(holder&&result?.box)result.box=tracked;
      if(result?.uncertain) {
        if(!holder)active.current=null;
        // Blur or glare interrupts the hold, but is not proof of card removal.
        resetHold();
        status(tracker.waitingForSwap?'swap':'waiting');
        return;
      }
      active.current=result;
      if(active.batch && !canCapture()) {
        drop.reset();
        resetHold();
        status('busy');
        return;
      }
      const at=performance.now();
      if(holder&&active.auto&&active.side.moving(result?.box,at)){
        resetHold();
        drop.reset();
        status('steady');
        return;
      }
      // Similar designs can look identical at the duplicate detector's
      // resolution. Re-arm only if the printed ID confirms the change.
      const energy=result?.energy;
      if(holder&&active.auto&&tracker.previous&&energy?.type===tracker.previousEnergy&&
         energy?.art?.score>.9&&tracker.previousPrint!==energy.art.id){
        const footer=Printing.footer(sample,energy.type);
        if(footer?.id===energy.art.id)energy.print=footer.id;
      }
      const settled=active.auto&&tracker.update(result,at,true);
      if(active.language==='auto'&&active.auto&&active.batch&&tracker.waitingForSwap&&result&&
        (holder?tracked.tracked:!result.guideOnly))checkTranslation(at);
      if(active.language!=='en'&&active.language!=='auto'){
        if(settled&&(!holder||tracked.tracked)){
          const frame=grab();
          if(frame)onCapture(commit(frame));
        }else status(tracker.waitingForSwap?'swap':result?'steady':'waiting');
        return;
      }
      if(holder&&active.auto&&active.batch&&tracked.tracked&&result&&tracker.waitingForSwap&&
        CardFinish.enabled&&CardFinish.opposite(active.finishRecord,sample,at)){
        tracker.previous=null;
        active.finishRecord=null;
        tracker.update(result,at,true);
      }
      if(holder&&active.auto&&active.batch&&tracked.tracked&&result&&tracker.waitingForSwap)
        checkReprint(at);
      recent.sync(tracker.hold.first,at);
      if(settled) {
        if(holder&&tracked.tracked&&result.energy&&tracker.hold.first.energy?.type===result.energy.type){
          const frame=grab();
          const symbol=frame&&Energy.detect(frame);
          if(symbol?.type===result.energy.type){
            if(result.energy.print&&tracker.hold.first.energy?.print!==result.energy.print){
              frame.width=frame.height=0;
              resetHold();
              return;
            }
            const key=recent.energyID(symbol);
            const best=key&&recent.take(frame,key,metrics(),false,true);
            const chosen=best?.frame||frame;
            chosen.energy=best?Energy.detect(chosen):symbol;
            status('swap');
            onCapture(commit(chosen));
            return;
          }
          if(frame)frame.width=frame.height=0;
        }
        verify();
        if(token!==generation||!active)return;
      }
      const anchor=tracker.hold.first;
      const pending=anchor&&probing===anchor;
      const retrying=anchor&&lastProbe===anchor&&!pending;
      const candidate=result&&(!active.auto||!holder||tracked.tracked);
      status(active.auto&&tracker.waitingForSwap?'swap':pending?'reading':
        retrying?(attempts>=maxProbes?'adjust':'retry'):candidate?'steady':'waiting');
      if(holder&&active.auto&&result&&anchor&&!pending&&(!retrying||at>=nextLook)){
        if(retrying)nextLook=at+(attempts>=maxProbes?175:100);
        matchLive(at);
      }
    }
    function tick(){
      if(token!==generation)return;
      const start=performance.now();
      active.quick=false;
      try{check();}
      finally{
        // Only sample faster during the first two live batch queries. A
        // busy worker skips frames and never builds a processing backlog.
        if(token===generation){
          const period=active.quick?46:60;
          timer=setTimeout(tick,Math.max(18,Math.ceil(period-(performance.now()-start))));
        }
      }
    }
    tick();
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
      if(threshold==='digits')HolderFrames.enhance(d,canvas.width,canvas.height);
      else for(let i=0;i<d.length;i+=4) {
        d[i]=d[i+1]=d[i+2]=(.3*d[i]+.6*d[i+1]+.1*d[i+2]>threshold)?255:0;
      }
      ctx.putImageData(pixels,0,0);
    }
    return canvas;
  }
  function grab() {
    if(!video?.videoWidth||!active)return null;
    const canvas=document.createElement('canvas');
    const w=video.videoWidth,h=video.videoHeight;
    if(active.mode==='holder'){
      const box=active.current?.box||Framing.presets.holder;
      const k=Math.max(1,Math.ceil(Framing.cropRect(w,h,box)[2]/63));
      canvas.width=63*k;canvas.height=88*k;
      canvas.wideTray=canvas.tight=true;
      canvas.panel=box.panel;
      Framing.drawTray(canvas.getContext('2d',{willReadFrequently:true}),video,box);
    }else{
      const box=active.current?.box;
      const source=box?Framing.cropRect(w,h,box):Framing.viewport(w,h);
      canvas.guideOnly=!!active.current?.guideOnly;
      canvas.tight=!!box;
      canvas.width=Math.round(source[2]);canvas.height=Math.round(source[3]);
      canvas.getContext('2d').drawImage(video,...source,0,0,canvas.width,canvas.height);
    }
    return canvas;
  }
  function capture(){return commit(grab());}
  function commit(canvas){
    if(!canvas)return null;
    // Each scan owns a fresh record. A slow result cannot unlock a later card.
    active.finishRecord=null;
    canvas.language=active.language;
    const automatic=active.language==='auto';
    const decision=automatic?RegionalScan.detect(canvas):null;
    const language=decision?.language||active.language;
    active.lastLanguage=automatic&&active.batch?{language,next:performance.now()+260}:null;
    active.printRecord=null;
    if(language==='en'&&active.batch&&active.mode==='holder')
      canvas.printRecord=active.printRecord={next:performance.now()+230};
    if(language==='en'&&active.batch&&active.mode==='holder'&&CardFinish.enabled){
      canvas.finishRecord=active.finishRecord={};
      canvas.inspectFinish=true;
      canvas.glint=active.foil.evidence();
    }
    active.foil.reset();
    active.drop.reset();
    active.recent.reset();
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
      const hasNumber=()=>/\d{1,3}\s*\/\s*(?:TG|GG|SV|RC)?\d{2,3}/i.test(lines.join(' '));
      if(input.energy){
        const ref=hits.find(h=>Energy.type(h.card)===input.energy.type)?.card||Stack.byID.get(input.energy.id);
        const mark=input.printedSymbol;
        const modern=input.footer||['me','sv'].includes(ref?.set.series);
        const left=mark?mark.left:['sm','swsh'].includes(ref?.set.series);
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789/'});
        if(modern){
          // The SVE/MEE box uses reversed lettering. Separate it from
          // the three digits instead of treating both as one text line.
          const anchor=input.footer?.anchor;
          if(anchor){
            await region((anchor.x+27)/400,(anchor.y+6)/560,22/400,12/560,0,3600);
            const number=lines[0].trim();
            if(input.footer.set&&/^\d{3}$/.test(number))return input.footer.set.toUpperCase()+' EN '+number;
          }
          await worker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/ '});
          await region(.068,.919,.254,.058,0,2300);
        }else{
          if(left)await region(.114,.927,.156,.045,0,2500);
          else await region(.739,.931,.156,.045,0,2500);
          if(!hasNumber()){
            if(left)await region(.104,.916,.182,.06,'digits',2300);
            else await region(.718,.92,.2,.06,'digits',2300);
          }
        }
        return lines.join('\n');
      }
      if(!(input instanceof Blob)) {
        // Read only the title and number bands on camera crops. Detailed
        // artwork and the attacks are expensive and tend to add noise.
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});
        await region(.18,.03,.45,.055,70);
        const mark=input.printedSymbol;
        // A shared logo needs its prefix (TG, GG, SV or a promo number).
        // Read the appropriate corner before accepting the artwork title.
        if(mark?.ids.length>1){
          await worker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/ '});
          if(mark.left)await region(.11,.925,.20,.05,0,2500);
          else await region(.733,.935,.18,.05,0,2500);
          await worker.setParameters({tessedit_char_whitelist:''});
          if(hasNumber()||/\b(SWSH|SM|XY|BW|HGSS|DP)\s*\d/i.test(lines[1]))return lines.join('\n');
        }
        if(Visual.titleMatch(hits,lines[0],img))return lines[0];
        if(!Stack.hasTitle(lines[0])) await region(.17,.023,.54,.071,100);
        if(!lines.some(Stack.hasTitle)) {
          await worker.setParameters({tessedit_pageseg_mode:'11'});
          await region(0,0,1,.115,110,1300);
          if(!lines.some(Stack.hasTitle)) await region(0,.025,1,.137,0,1250);
        }
        if(Visual.titleMatch(hits,lines.join('\n'),img))return lines.join('\n');
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789/'});
        const ref=Stack.bySet.get(mark?.id)||hits[0]?.card.set;
        // A base-era number sits further right than the later XY layout.
        const vintage=ref&&['base','gym','neo','lc'].includes(ref.series);
        const digits=mark&&!mark.left?(vintage?[.823,.936,.156,.045]:[.716,.917,.182,.062]):
          mark?.left?[.114,.926,.17,.048]:[.16,.942,.12,.028];
        const start=lines.length;
        await region(...digits);
        if(!hasNumber())await region(...digits,'digits');
        if(!mark)input.numberGuess=HolderFrames.recoverNumber(lines.slice(start),hits);
        if(!hasNumber()&&!input.numberGuess) {
          await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/ '});
          if(mark&&!mark.left)await region(.68,.915,.29,.065,0,1850);
          else await region(.032,.93,.31,.046,0,1850);
          await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
          if(!hasNumber())await region(.02,.9,.4,.08,85,1300);
          if(!hasNumber()&&(!mark||mark.left))await region(.68,.915,.29,.065,0,1500);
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
  function readSetLine(card,valid,loc=null,right=false){
    const job=queue.then(async()=>{
      if(!valid())return '';
      const worker=await warm();
      if(!valid())return '';
      const y=Math.round((loc||0)/128),x=(loc||0)-128*y;
      const patch=loc==null?crop(card,.042,.928,.28,.051,0,2700):
        crop(card,((right?289:61)+x)/384,((right?507:505)+y)/536,44/384,16/536,0,3600);
      try{
        await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:loc==null?'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.+-/ ':'0123456789/'});
        return (await worker.recognize(patch)).data.text;
      }finally{
        patch.width=patch.height=0;
        await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
      }
    });
    return queue=job.catch(()=>'');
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
    img.src=!card.energyProduct&&card.image.startsWith('https:')?card.image+'/low.webp':card.image;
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
  function byArtwork(img,hits){
    const first=hits[0],matches=Visual.choices(hits);
    if(first.detailVerified)return {matches,checked:true,clear:true,
      evidence:first.detailVerified==='stamp'?'Artwork and stamp area matched':
        first.detailVerified==='fraction'?'Set mark and collector number matched':'Artwork and collector number matched'};
    const mark=!['sv','me'].includes(first.card.set.series)&&Printing.symbol(img,first.card.set.id,true);
    if(mark&&!mark.ids.includes(first.card.set.id)&&!first.learned){
      const reprint=Printing.byTitle(mark,'',[first.card]);
      if(reprint)return {matches:[reprint,...matches.filter(c=>c!==reprint)],checked:false,plausible:true,
        evidence:reprint.set.name+' symbol · Check printing'};
    }
    if(mark?.id&&first.card.set.id!==mark.id&&!first.learned){
      // A mark can break a near tie between the same artwork. Never let a
      // tiny patch invent an unrelated card or override a learned correction.
      const alt=hits.find(h=>h.card.set.id===mark.id&&h.card.key===first.card.key&&h.score>=first.score-.09);
      if(alt){
        const index=matches.indexOf(alt.card);
        if(index>=0)matches.splice(index,1);
        matches.unshift(alt.card);
      }
    }
    const evidence=mark&&matches[0].set.id===mark.id?matches[0].set.name+' symbol detected':'';
    return {matches,checked:matches[0]===first.card,learned:!!first.learned,evidence,clear:(first.combined??first.score)>=.81};
  }
  async function resolveEnergy(img,symbol,hits,hint,valid){
    const footer=Printing.footer(img,symbol.type);
    const mark=footer?null:Printing.symbol(img,hits[0]?.card.set.id,false,Energy.setsFor(symbol.type));
    const initial=Energy.choices(symbol,hits,hint,'',footer,mark);
    if(initial.checked&&(initial.matches[0]?.unnumbered||footer?.id===initial.matches[0]?.id||hits[0]?.detailVerified))return initial;
    img.energy=symbol;
    img.footer=footer;
    img.printedSymbol=mark;
    const text=await read(img,valid,hits).catch(()=>'');
    return Energy.choices(symbol,hits,hint,text,footer,mark);
  }
  async function rankCard(input,valid,probe=false,previousHits=null,recent=null){
    if(verified.has(input)&&valid())return verified.get(input);
    const live=recognized.get(input);
    if(live&&valid())return byArtwork(input,live);
    const photo=input instanceof Blob;
    const img=photo?await createImageBitmap(input):aligned(input);
    const empty={matches:[],checked:false};
    try{
      if(!valid())return empty;
      const normalShape=Math.abs(img.width/img.height-63/88)<.075;
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      if(normalShape&&!Visual.ready)await Promise.race([Visual.warm(),wait(180)]);
      const tray=input.wideTray?input:null;
      let hits=previousHits?.length?previousHits:normalShape?Visual.rank(img,tray):[];
      if(tray&&!input.tight&&!Visual.certain(hits))hits=await Visual.refine(tray,hits,valid);
      if(!valid())return empty;
      const symbol=normalShape&&(input.energy||Energy.detect(img));
      if(symbol){
        if(probe)return {...Energy.choices(symbol,hits,input.setHint),symbol,hits};
        return await resolveEnergy(img,symbol,hits,input.setHint,valid);
      }
      if((Visual.certain(hits)||Visual.panelMatch(img,hits))&&(!Energy.type(hits[0].card)||hits[0].learned||Energy.verifiedPrint(hits[0])))
        return byArtwork(img,hits);
      // Avoid repeatedly running text recognition on texture or desk clutter.
      if(probe&&tray&&!hits.length&&!active?.current?.box?.tracked)return empty;
      if(probe&&input.guideOnly)return empty;
      const mark=normalShape&&Printing.symbol(img,hits[0]?.card.set.id);
      if(!photo)img.printedSymbol=mark;
      const text=await read(photo?input:img,valid,hits).catch(()=>'');
      if(!valid())return empty;
      if(!hits.length&&normalShape&&Visual.ready)hits=Visual.rank(img,tray);
      let matches=Stack.recognize(text).slice(0,120);
      // A seasonal copy can have exactly the original number and set code.
      if(hits[0]?.checkStamp)return {matches:Visual.choices(hits),checked:false,plausible:true,
        evidence:'Check the seasonal stamp',text};
      const printed=Printing.fromMark([...matches,...hits.map(h=>h.card)],mark,text);
      if(printed)return {matches:[...new Set([printed,...matches])],checked:true,printed:true,evidence:printed.set.name+' symbol and number detected'};
      const first=matches[0],winner=hits[0];
      const pair=first&&Stack.exactPrint(text,first);
      if(pair)return {matches,checked:true,printed:true};
      if(img.numberGuess&&!mark)return {matches:[...new Set([img.numberGuess,...matches,...hits.map(h=>h.card)])].slice(0,120),
        checked:false,plausible:true,evidence:'Artwork and possible collector number · Check number',text};
      const titled=Visual.titleMatch(hits,text,img);
      const related=[...matches.slice(0,4),...hits.filter(h=>h.score>=.62&&h.score>=hits[0].score-.04).map(h=>h.card)];
      const suggestion=Printing.byTitle(mark,text,related);
      if(suggestion&&suggestion!==titled?.card)return {matches:[...new Set([suggestion,...matches,...hits.map(h=>h.card)])].slice(0,120),
        checked:false,plausible:true,evidence:suggestion.set.name+' symbol and title · Check number',text};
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
          (!CardMatcher.needsPrint(hits)&&score>=.72&&gap>.07&&supported&&winner.score>=.57));
        const usable=score>=.6&&winner.score>=.46;
        const printed=/\d\s*\/\s*\d/.test(text);
        const tied=first&&hits.find(h=>h.card===first&&
          (h.combined??h.score)>=score-.055);
        const repeated=!strong&&!corrected&&!printed&&usable&&recent?.suggestion(hits);
        const head=repeated||(corrected&&!printed?winner.card:tied?first:
          strong||usable&&(!first||(!printed&&(winner.card.key===first.key||gap>.09)))?winner.card:first);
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
    const auto=input.language==='auto'?RegionalScan.detect(input):null;
    const language=auto?.language||input.language||'en';
    if(language!=='en'){
      const result=await RegionalScan.identify(input,valid,readSetLine,auto);
      if(auto&&!auto.clear)return {...result,language,checked:false,evidence:'Check language and set'};
      return {...result,language};
    }
    const result=await identifyEnglish(input,valid);
    if(auto&&!auto.clear)return {...result,language,checked:false,evidence:'Check language and set'};
    return {...result,language};
  }
  async function identifyEnglish(input,valid){
    const result=await rankCard(input,valid);
    if(result.symbol){
      const print=await resolveEnergy(input,result.symbol,result.hits,input.setHint,valid);
      if(input.printRecord&&print.checked)input.printRecord.id=print.matches[0]?.id;
      return print;
    }
    const {matches,checked,text='',learned=false}=result;
    if(input.printRecord&&checked)input.printRecord.id=matches[0]?.id;
    if(!checked&&input.setHint&&!result.energy&&!result.evidence)Stack.prioritizeSet(matches,input.setHint,text);
    return {matches,checked,learned,evidence:result.evidence};
  }
  return {start,stop,capture,read,readSetLine,configure,comparePrintings,identify,aligned,lesson,fromThumbnail};
})();
