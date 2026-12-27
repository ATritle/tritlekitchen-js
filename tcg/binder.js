'use strict';
globalThis.Binder=(()=>{
  const eras=['Mega Evolution','Scarlet & Violet','Sword & Shield','Sun & Moon','XY','Black & White','HeartGold & SoulSilver','Platinum','Diamond & Pearl','EX','e-Card','Legendary Collection','Neo','Original','McDonalds Collections','Decks','Trainer Kits','POP Series','Basic Energies','Miscellaneous Collections','Seasonal'];
  const eraCode={me:0,sv:1,swsh:2,sm:3,xy:4,bw:5,hgss:6,col:6,pl:7,dp:8,ex:9,ecard:10,lc:11,neo:12,gym:13,base:13,mc:14,deck:15,tk:16,pop:17,energy:18,misc:19,seasonal:20};
  const special={mee:18,sve:18,mfb:15,xy0:15,np:19,ru1:19,bog:19,'ex5.5':19,si1:19,fut2020:19};
  function era(set){
    return eras[special[set.id]??eraCode[set.series]??19];
  }
  function order(sets){
    return sets.slice().sort((a,b)=>eras.indexOf(era(a))-eras.indexOf(era(b))||
      (b.releaseDate||'').localeCompare(a.releaseDate||'')||b.order-a.order);
  }
  const slots=new Map(),letters=['N','H','R'],names=['Normal','Holofoil','Reverse holofoil'];
  const keys=['normal','holofoil','reverse-holofoil'];
  for(const [set,[numbers,flags]] of Object.entries(globalThis.FinishIndex||{}))
    numbers.split(',').forEach((num,i)=>slots.set(set+'-'+num,Number(flags[i])));
  for(const c of Stack.all)if(c.seasonal)slots.set(c.id,kind({variant:c.seasonal.finish}));
  function kind(e){
    if(!e||['auto','unknown'].includes(e.variant))return 0;
    const value=(e.variant.startsWith('print-')?e.title:e.variant)||'';
    if(/reverse/i.test(value))return 4;
    if(/holo/i.test(value))return 2;
    return /normal|unlimited|1st.edition/i.test(value)?1:0;
  }
  function options(id){
    const mask=slots.get(id)||0,items={};
    keys.forEach((key,i)=>{if(mask&(1<<i))items[key]={title:names[i]};});
    return items;
  }
  function progress(set,entries){
    const have=new Map();
    for(const e of entries)if(e.qty>0)have.set(e.id,(have.get(e.id)||0)|kind(e));
    let cards=0,done=0,total=0;
    for(const c of set.cards){
      if(have.has(c.id))cards++;
      const possibilities=slots.get(c.id);
      for(const bit of [1,2,4])if(possibilities&bit){
        total++;if(have.get(c.id)&bit)done++;
      }
    }
    return {cards,totalCards:set.cards.length,done,total};
  }
  function badges(entries){
    const bits=entries.reduce((m,e)=>m|kind(e),0);
    return letters.map((l,i)=>bits&(1<<i)?'<span class="foil foil-'+l+'" aria-label="'+names[i]+'" title="'+names[i]+'">'+l+(i?icon('Sparkles',12):'')+'</span>':'').join('');
  }
  function checklist(set,entries){
    const {cards,totalCards,done,total}=progress(set,entries);
    function row(label,n,max,sub){
      const pct=max?100*n/max:0;
      const left=+(100-pct).toFixed(1);
      return '<span class="check-track '+sub+'"><span><b>'+label+'</b><strong>'+n+' / '+(max||'—')+'</strong>'+
        '<small>'+(max?left?left+'% left':'Complete':'Unavailable')+'</small></span>'+
        '<span class="progress"><i style="width:'+pct+'%"></i></span></span>';
    }
    return '<span class="checklist">'+row('Cards owned',cards,totalCards,'unique-track')+row('Master set',done,total,'master-track')+'</span>';
  }
  return {kind,options,progress,badges,checklist,era,order,eras,mask:id=>slots.get(id)||0};
})();
