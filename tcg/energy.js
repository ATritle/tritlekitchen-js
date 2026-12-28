'use strict';
// A Basic Energy has much less printed detail than a Pokémon. Match the
// central symbol separately. The symbol names the type, never the printing.
globalThis.Energy=(()=>{
  const types=new Map(),candidates=new Map();
  const basic=/^(?:Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy$/i;
  for(const card of Stack.all){
    const type=basic.exec(card.name)?.[1];
    if(!type||card.seasonal)continue;
    types.set(card.id,type);
    if(!candidates.has(type))candidates.set(type,[]);
    candidates.get(type).push(card);
  }
  function normalized(cells){
    let sum=0,sq=0;
    for(const v of cells){sum+=v;sq+=v*v;}
    const mean=sum/256,norm=Math.sqrt(Math.max(0,sq-sum*mean));
    if(norm<16*13)return null;
    for(let i=0;i<256;i++)cells[i]=(cells[i]-mean)/norm;
    return cells;
  }
  const refs=[];
  for(const [id,type,data] of EnergyPatterns){
    const vector=normalized(Float32Array.from(atob(data),c=>c.charCodeAt(0)));
    if(vector)refs.push({id,type,vector});
  }
  // Compare the background separately. Several SVE and MEE printings
  // use exactly the same central symbol with different surrounding artwork.
  const designs=[];
  const unnumbered=new Map();
  function pattern(gray,x=0,y=0,horizontal=false){
    const values=new Float32Array(40*14);
    let i=0;
    for(let v=11;v<25;v++)for(let u=10;u<50;u++){
      const p=(v+y)*60+u+x;
      values[i++]=gray[p]-(horizontal?(gray[p-4]+gray[p+4])*.5:(gray[p-4]+gray[p+4]+gray[p-180]+gray[p+180])*.25);
    }
    return Printing.normalize(values,1.5);
  }
  for(const [id,,,top] of globalThis.ClassicPatterns||[]){
    const type=types.get(id),v=pattern(Printing.decode(top));
    if(!v||!type)continue;
    if(!unnumbered.has(type))unnumbered.set(type,[]);
    unnumbered.get(type).push({id,v,line:pattern(Printing.decode(top),0,0,true)});
  }
  // The two unnumbered families have different patterns above the symbol.
  // Require a yellow rim and a silver bar to exclude gold and modern prints.
  function classic(p,w,h,type){
    const refs=unnumbered.get(type);
    if(!refs)return;
    const at=(x,y)=>4*(Math.floor((y+.5)*h/84)*w+Math.floor((x+.5)*w/60));
    let yellow=0,silver=0;
    for(let y=10;y<74;y+=2)for(const x of [0,1,2,57,58,59]){
      const i=at(x,y);
      if(p[i]>100&&p[i+1]>75&&p[i]-p[i+2]>60&&p[i+1]-p[i+2]>30)yellow++;
    }
    for(let y=73;y<84;y++){
      let count=0;
      for(let x=7;x<=53;x+=2){
        const i=at(x,y);
        if(p[i]>95&&Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2])<47)count++;
      }
      silver=Math.max(silver,count);
    }
    if(yellow<22||silver<14)return;
    const gray=new Float32Array(60*34);
    for(let y=0;y<34;y++)for(let x=0;x<60;x++){
      let total=0;
      for(const dx of [-.25,.25])for(const dy of [-.25,.25]){
        const k=at(x+dx,y+dy);
        total+=p[k]*.3+p[k+1]*.6+p[k+2]*.1;
      }
      gray[y*60+x]=total/4;
    }
    const scores=refs.map(ref=>({id:ref.id,cue:0}));
    for(let y=-5;y<=5;y++)for(let x=-4;x<=4;x++){
      const patch=pattern(gray,x,y);
      if(patch)for(let i=0;i<refs.length;i++)scores[i].cue=Math.max(scores[i].cue,Printing.dot(patch,refs[i].v));
    }
    const [a,b]=scores.sort((a,b)=>b.cue-a.cue);
    // A horizontal reflection can wash out the fine lines on the 2019
    // design. Compare the edges within each row to cancel that brightness.
    if(a.cue<=.63&&refs.length===2&&refs.every(r=>r.line)){
      const lines=refs.map(ref=>({id:ref.id,cue:0}));
      for(let y=-4;y<=4;y++)for(let x=-3;x<=3;x++){
        const patch=pattern(gray,x,y,true);
        if(patch)for(let i=0;i<refs.length;i++)lines[i].cue=Math.max(lines[i].cue,Printing.dot(patch,refs[i].line));
      }
      const [first,second]=lines.sort((a,b)=>b.cue-a.cue);
      if(first.cue>.69&&first.cue-second.cue>.28&&first.id===a.id)
        return {...first,gap:first.cue-second.cue,yellow,silver};
    }
    return {...a,gap:a.cue-(b?.cue||0),yellow,silver};
  }
  function vector(gray){
    const mid=[],outer=[];
    for(let y=6;y<30;y++)for(let x=2;x<22;x++){
      const v=gray[y*24+x];
      if((x-11.5)**2+(y-17)**2<45)mid.push(v);
      else outer.push(v);
    }
    const a=Printing.normalize(Float32Array.from(mid)),b=Printing.normalize(Float32Array.from(outer),3);
    return a&&b?{a,b}:null;
  }
  for(const [id,art,central] of [...(globalThis.EnergyPrints||[]),...(globalThis.ClassicPatterns||[])]){
    const type=types.get(id),features=vector(Printing.decode(art));
    const symbol=normalized(Printing.decode(central));
    if(features&&type)designs.push({id,type,...features});
    if(symbol&&type)refs.push({id,type,vector:symbol});
  }
  function artwork(p,w,h,type){
    if(!designs.length)return null;
    const gray=new Float32Array(24*34);
    for(let y=6;y<30;y++)for(let x=2;x<22;x++){
      let v=0;
      for(let j=0;j<4;j++)for(let i=0;i<4;i++){
        const a=4*(Math.floor((x+(i+.5)/4)*w/24)+w*Math.floor((y+(j+.5)/4)*h/34));
        v+=.3*p[a]+.6*p[a+1]+.1*p[a+2];
      }
      gray[y*24+x]=v/16;
    }
    const q=vector(gray);
    if(!q)return null;
    const scored=new Map();
    for(const ref of designs){
      if(ref.type!==type)continue;
      const score=.38*Printing.dot(q.a,ref.a)+.62*Printing.dot(q.b,ref.b);
      if(score>(scored.get(ref.id)||0))scored.set(ref.id,score);
    }
    const [a,b]=[...scored].sort((a,b)=>b[1]-a[1]);
    const gap=a?a[1]-(b?.[1]||0):0;
    return a&&a[1]>.78?{id:a[0],score:a[1],gap}:null;
  }
  function inspect(p,w,h){
    const scores=new Map();
    // A visible border underneath can offset both axes at once. Only use
    // those extra poses to corroborate a complete unnumbered design.
    const shifted=new Map();
    for(const [dx,dy,scale] of [[0,0,1],[0,-.018,1],[0,.018,1],[-.025,0,1],[.025,0,1],[0,0,.9],[0,0,1.1],[0,-.042,1],[0,.042,1],[-.03,-.033,.96],[.03,-.033,.96],[-.03,.033,.96],[.03,.033,.96]]){
      const pool=dx&&dy?shifted:scores;
      const cells=new Float32Array(256);
      for(let y=0;y<48;y++)for(let x=0;x<48;x++){
        const i=4*(Math.floor((.5+dx+(x-23.5)*scale/100)*w)+w*Math.floor((.5+dy+(y-23.5)*scale/140)*h));
        cells[Math.floor(y/3)*16+Math.floor(x/3)]+=(p[i]*.3+p[i+1]*.6+p[i+2]*.1)/9;
      }
      if(!normalized(cells))continue;
      for(const {id,type,vector} of refs){
        let score=0;
        for(let i=0;i<256;i++)score+=cells[i]*vector[i];
        if(score>(pool.get(type)?.score||0))pool.set(type,{score,type,id});
      }
    }
    const [best,other]=[...scores.values()].sort((a,b)=>b.score-a.score);
    const offset=[...shifted.values()].sort((a,b)=>b.score-a.score)[0];
    if(offset?.score>.84&&offset.score>(best?.score||0)){
      const cue=classic(p,w,h,offset.type);
      if(cue?.cue>.63&&cue.gap>.24)return {...offset,pattern:cue,print:cue.id,art:{...cue,score:offset.score}};
    }
    if(!best||best.score<.80)return null;
    best.art=artwork(p,w,h,best.type);
    const classicMatch=classic(p,w,h,best.type);
    if(classicMatch){
      best.pattern=classicMatch;
      if(best.score>.83&&classicMatch.cue>.63&&classicMatch.gap>.24){
        best.print=classicMatch.id;
        best.art={...classicMatch,score:best.score};
        return best;
      }
    }
    if(best.art?.score>.94&&best.score>.85)return best;
    // Some Grass and Fighting printings share almost the entire background.
    // Only break that specific tie when both the symbol and color agree.
    if(best.score>=.87&&other?.score>=.79&&
       ((best.type==='Grass'&&other.type==='Fighting')||(best.type==='Fighting'&&other.type==='Grass'))){
      let green=0;
      for(let y=46;y<94;y+=2)for(let x=26;x<74;x+=2){
        const i=4*(Math.floor(y*h/140)*w+Math.floor(x*w/100));
        green+=p[i+1]-p[i];
      }
      const support=green/(24*24)*(best.type==='Grass'?1:-1);
      if(support< -12)return null;
      if(support>12&&best.score-other.score>=.018)return best;
    }
    return best.score-(other?.score||0)>=.065?best:null;
  }
  function detect(img){
    const canvas=document.createElement('canvas');
    canvas.width=100;canvas.height=140;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,100,140);
    return inspect(ctx.getImageData(0,0,100,140).data,100,140);
  }
  function choices(symbol,hits,hint,text='',footer=null,mark=null){
    const cards=candidates.get(symbol.type)||[];
    // Keep actual code/number pairs ahead of set preferences, personalized
    // corrections and reused artwork. A symbol alone never confirms a copy.
    const printed=text.toUpperCase().replace(/\b(SVE|MEE)\s*(?:EN)?\s*([0-9]{1,3})\b/g,'$1 EN $2');
    const exact=printed?cards.filter(c=>Stack.exactPrint(c.name+'\n'+printed,c)):[];
    const identified=cards.find(c=>c.id===footer?.id);
    const unnumberedPrint=!identified&&symbol.print&&symbol.pattern?.id===symbol.print&&
      cards.find(c=>c.unnumbered&&c.id===symbol.print);
    if(unnumberedPrint&&!exact.length&&(!hits[0]?.learned||hits[0].card===unnumberedPrint))
      return {matches:[unnumberedPrint,...cards.filter(c=>c!==unnumberedPrint)],checked:true,energy:true,
        evidence:unnumberedPrint.set.name+' · Unnumbered design'};
    const design=symbol.art?.score>.89?cards.find(c=>c.id===symbol.art.id):null;
    const known=hits.filter(h=>types.get(h.card.id)===symbol.type).map(h=>h.card);
    const learned=hits[0]?.learned&&known[0]===hits[0].card?known[0]:null;
    // Some kit symbols have no standalone template. A general search
    // that excludes the correct set cannot disprove the paired reading.
    const kit=hits[0]?.detailVerified==='fraction'&&known[0]?.set.series==='tk'&&
      !globalThis.PrintedSymbols?.[known[0].set.id];
    const verified=hits[0]?.detailVerified&&known[0]===hits[0].card&&
      (kit||!mark?.id||mark.id===known[0].set.id)&&!identified?known[0]:null;
    const ref=Stack.byID.get(symbol.id);
    const legacy=known[0]&&hits.some(h=>h.card===known[0]&&h.score>.72)?known[0]:null;
    const sameSet=mark?cards.filter(c=>c.set.id===mark.id):[];
    const supported=sameSet.find(c=>hits.some(h=>h.card===c&&h.score>=hits[0].score-.06)&&
      (!legacy||legacy.set.series===c.set.series||c===ref));
    const selected=cards.filter(c=>c.set.id===hint);
    const strongArt=design&&(!legacy||(footer?.set===design.set.id&&symbol.art.score>.94));
    const near=hits.some(h=>h.card===ref&&h.score>=hits[0].score-.025);
    // A full-length collector fraction on a gold Energy can resemble a
    // short Basic Energy number. Don't displace clear artwork on that alone.
    const credible=identified&&(!legacy||identified===design||footer.number.score>.8&&footer.number.gap>.08);
    const matches=[...new Set([...exact,credible&&identified,learned,verified,supported,strongArt&&design,
      ...selected,legacy,design,near&&symbol.score>.965&&ref,...known,ref,...cards].filter(Boolean))];
    const first=matches[0];
    const conflict=(identified&&exact.length&&exact[0]!==identified)||
      (identified&&design&&symbol.art.gap>.04&&design!==identified)||(learned&&learned!==first);
    const confirmed=exact.length===1||identified&&identified===first&&identified===design||learned===first||verified===first;
    const checked=!!(confirmed&&!conflict);
    let evidence='';
    if(identified&&identified===first)evidence='Read '+first.set.code+' '+first.num+(conflict?' · Check artwork':'');
    else if(verified&&verified===first)evidence=hits[0].detailVerified==='fraction'?
      'Energy, set mark and collector number matched':'Energy and collector number matched';
    else if(supported&&supported===first)evidence=first.set.name+' symbol detected';
    else if(!checked)evidence='Check the set and collector number';
    return {matches,checked,energy:true,learned:!!learned&&learned===first,text,evidence};
  }
  function setsFor(type){
    const cards=candidates.get(type);
    return cards?.length?new Set(cards.map(c=>c.set.id)):null;
  }
  // Older Special Energy prints may have a text panel instead of a large
  // symbol in the center. Permit their verified footer to establish the ID.
  function verifiedPrint(hit){
    return hit?.detailVerified==='fraction'||hit?.detailVerified==='number';
  }
  return {inspect,detect,choices,setsFor,verifiedPrint,type:card=>types.get(card?.id)};
})();
