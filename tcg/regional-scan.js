'use strict';
globalThis.RegionalScan=(()=>{
  function fraction(text){
    const token=text.match(/(?:^|\D)(\d{2,3})\s*\/\s*(\d{2,3})(?!\d)/);
    return token&&+token[1]&&+token[2]?{num:+token[1],total:+token[2]}:null;
  }
  function prepare(image){
    if(image.tight)return image;
    const sample=document.createElement('canvas');
    sample.width=Framing.W;sample.height=Framing.H;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,...Framing.viewport(image.width,image.height),0,0,sample.width,sample.height);
    const edge=Framing.detect(ctx.getImageData(0,0,sample.width,sample.height).data,'handheld');
    if(!edge)return image;
    const card=document.createElement('canvas');
    card.width=630;card.height=880;
    card.getContext('2d').drawImage(image,...Framing.cropRect(image.width,image.height,edge.box),0,0,630,880);
    return card;
  }
  // Cache only for the lifetime of this captured canvas. A later card in
  // the same batch can use any catalog, even if the artwork is identical.
  const decisions=new WeakMap();
  function detect(input){
    if(decisions.has(input))return decisions.get(input);
    let card=input,mark=SetReader.fromFrame(input,'auto');
    if(!input.tight&&!(mark?.score>.6)){
      const aligned=prepare(input);
      if(aligned!==input){
        const next=SetReader.fromFrame(aligned,'auto');
        if(next&&(!mark||next.score>mark.score)){card=aligned;mark=next;}
      }
    }
    const regional=mark?.score>=.55&&mark.text>.49;
    const language=regional?mark.set.language:'en';
    const clear=regional?mark.score>=.60&&mark.languageGap>.07:
      !(mark?.score>.52&&mark.text>.45&&mark.languageGap>.045);
    const decision={language,mark,card,clear};
    decisions.set(input,decision);
    return decision;
  }
  async function identify(input,valid,read,auto){
    const language=auto?.language||input.language,setHint=auto?null:input.setHint;
    const none={matches:[],checked:false};
    if(!valid()||!Regional.labels[language])return none;
    const hint=Stack.bySet.get(setHint);
    const lock=hint?.language===language?hint:null;
    let mark=auto?.mark||SetReader.fromFrame(input,language),card=auto?.card||input;
    if(!auto&&!input.tight&&!mark?.checked){
      const aligned=prepare(input),next=SetReader.fromFrame(aligned,language);
      if(next?.checked||next?.score>mark?.score){mark=next;card=aligned;}
    }
    const likely=mark?.checked||mark?.mark>.58&&mark?.text>.56&&mark.gap>.013;
    const detected=(likely||auto&&mark?.score>=.55)?Regional.lookup(language,mark.set.code):null;
    let set=lock||detected;
    const loc=likely?mark.loc:0;
    const lookup=(s,f)=>s&&f?s.cards.filter(c=>+c.digits===f.num&&c.den===f.total):[];
    const right=set&&SetReader.right(language,set.code);
    const glyph=set&&(!lock||lock===detected||!detected)&&!/^CBB/i.test(set.code)?RegionalDigits.read(card,set.official,loc,right):null;
    const good=glyph?.score>.716&&glyph.min>.63&&glyph.denScore>.66;
    const reliable=good&&glyph.gap>.085&&glyph.min>.735;
    const visual=good?lookup(set,glyph):[];
    const consistent=lock?!mark?.checked||lock===detected:!!mark?.checked&&(!auto||auto.clear);
    // Skip the general OCR worker when the mark and every digit are distinct.
    if(consistent&&reliable&&visual.length===1&&mark?.checked&&detected===set)
      return {matches:visual,checked:true,evidence:'Set and number matched'};
    const text=await read(card,valid,loc,right);
    let digits=fraction(text);
    let line,parsed;
    if(!digits||digits.total!==set?.official||!mark?.checked&&!lock){
      line=await read(card,valid);
      parsed=SetReader.parse(language,line);
      if(!lock&&!mark?.checked&&parsed)set=Regional.lookup(language,parsed.code);
      if(!digits||digits.total!==set?.official)digits=fraction(line)||digits;
    }
    if(!valid()||!set)return none;
    const exact=lookup(set,digits);
    // A legible numerator with a blurred total is a suggestion only.
    const partial=String(text).match(/^\s*(\d{3})(?=\/|\s|$)/);
    const provisional=partial?set.cards.filter(c=>+c.digits===+partial[1]):[];
    const agree=good&&digits?.num===glyph.num&&digits?.total===glyph.total;
    const verified=consistent&&agree&&(!parsed||parsed.code===set.code)&&
      (set===detected||lock===set)&&!/^CBB/i.test(set.code);
    let retry=[];
    // On small holder crops one pixel can clip a digit or the slash.
    // Re-read just above the baseline. A repaired fraction can suggest
    // a match for review but cannot independently confirm a card.
    if(auto&&input.wideTray&&card.width<=378&&set===detected&&!exact.length&&!provisional.length&&
       (!consistent||!visual.length)&&valid()){
      const line=(await read(card,valid,loc-SetReader.sampleWidth,right)).replace(/\s/g,'');
      const total=String(set.official).padStart(3,'0');
      const parts=line.match(/^(\d{3})(\/?)(\d{3})$/);
      if(parts&&(parts[3]===total||parts[2]&&glyph?.denScore>.66&&
        [...parts[3]].filter((digit,i)=>digit!==total[i]).length===1)){
        retry=lookup(set,{num:+parts[1],total:set.official});
      }
    }
    const possibilities=Array.from(new Set([...exact,...provisional,...retry,...(set===detected||lock===set?visual:[])]));
    if(possibilities.length){
      const checked=verified&&!retry.length&&possibilities.length===1&&!possibilities[0].num.includes(' ');
      return {matches:possibilities,checked,evidence:checked?'Set and number matched':'Verify set and number'};
    }
    const candidates=[];
    return {matches:candidates,checked:false,evidence:set.code+' · Check collector number',set:set.id};
  }
  return {identify,prepare,fraction,detect};
})();
