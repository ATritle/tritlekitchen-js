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
  function inspect(p,w,h){
    const scores=new Map();
    for(const [dx,dy,scale] of [[0,0,1],[0,-.018,1],[0,.018,1],[-.025,0,1],[.025,0,1],[0,0,.9],[0,0,1.1]]){
      const cells=new Float32Array(256);
      for(let y=0;y<48;y++)for(let x=0;x<48;x++){
        const i=4*(Math.floor((.5+dx+(x-23.5)*scale/100)*w)+w*Math.floor((.5+dy+(y-23.5)*scale/140)*h));
        cells[Math.floor(y/3)*16+Math.floor(x/3)]+=(p[i]*.3+p[i+1]*.6+p[i+2]*.1)/9;
      }
      if(!normalized(cells))continue;
      for(const {id,type,vector} of refs){
        let score=0;
        for(let i=0;i<256;i++)score+=cells[i]*vector[i];
        if(score>(scores.get(type)?.score||0))scores.set(type,{score,type,id});
      }
    }
    const [best,other]=[...scores.values()].sort((a,b)=>b.score-a.score);
    return best?.score>=.80&&best.score-(other?.score||0)>=.065?best:null;
  }
  function detect(img){
    const canvas=document.createElement('canvas');
    canvas.width=100;canvas.height=140;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,100,140);
    return inspect(ctx.getImageData(0,0,100,140).data,100,140);
  }
  function choices(symbol,hits,hint,text=''){
    const cards=candidates.get(symbol.type)||[];
    const exact=text?cards.filter(c=>Stack.exactPrint(text,c)):[];
    const known=hits.filter(h=>types.get(h.card.id)===symbol.type).map(h=>h.card);
    const selected=cards.filter(c=>c.set.id===hint);
    const matches=[...new Set([...exact,...selected,...known,Stack.byID.get(symbol.id),...cards].filter(Boolean))];
    return {matches,checked:exact.length===1,energy:true,text};
  }
  return {inspect,detect,choices,type:card=>types.get(card?.id)};
})();
