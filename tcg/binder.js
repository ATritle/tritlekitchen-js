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
  for(const c of Stack.all){
    if(Stack.holoOnly(c.id))slots.set(c.id,2);
    else if(c.unnumbered)slots.set(c.id,Object.keys(c.snapshot.variants).reduce((mask,variant)=>mask|kind({variant}),0));
    else if(c.seasonal)slots.set(c.id,kind({variant:c.seasonal.finish}));
  }
  function kind(e){
    if(!e||['auto','unknown'].includes(e.variant))return 0;
    const value=(e.variant.startsWith('print-')?e.title:e.variant)||'';
    if(/reverse/i.test(value))return 4;
    if(/holo/i.test(value))return 2;
    return /normal|unlimited|1st.edition/i.test(value)?1:0;
  }
  function options(id){
    const regional=Stack.byID.get(id);
    if(regional?.language)return Regional.options(regional);
    const detailed=globalThis.Prints?.options(id);
    if(detailed)return Prints.join(id).variants;
    const mask=slots.get(id)||0,items={};
    keys.forEach((key,i)=>{if(mask&(1<<i))items[key]={title:names[i]};});
    return items;
  }
  // Build from catalog finishes, market metadata and stored copies. Keep a
  // previously saved variant editable even when a quote disappears.
  function variants(id,q,existing=[]){
    if(Stack.holoOnly(id))return Stack.finishQuote(id,q).variants;
    const items=options(id),quoted=globalThis.Prints?.join(id,q)?.variants||q?.variants||{};
    if(quoted.unlimited&&!quoted.normal)delete items.normal;
    if(quoted['unlimited-holofoil']&&!quoted.holofoil)delete items.holofoil;
    for(const [key,v] of Object.entries(quoted))if(key!=='unknown')items[key]=v;
    if(!Object.keys(items).length)for(const key of keys)items[key]={title:Stack.label(key)};
    for(const e of existing)if(!items[e.variant])items[e.variant]={title:e.title||Stack.label(e.variant)};
    return items;
  }
  const maxQty=10000000;
  // Older snapshots can hold several finish labels for the same physical print.
  // Merge copies only within a condition. Scanned rows keep their individual IDs.
  function normalizeFinishes(value,draft){
    let changed=false;
    if(globalThis.Prints){
      for(const id of Object.keys(value.prices||{}))if(Prints.options(id))value.prices[id]=Prints.join(id,value.prices[id]);
      for(const e of [...value.entries,...(draft?.items||[])]){
        const entry=Prints.options(e.id)?.[Prints.alias(e.variant)];
        if(entry&&entry.title!==e.title){
          e.title=entry.title;
          if(draft?.items?.includes(e))changed=true;
        }
      }
    }
    const grouped=new Map();
    const fixed={variant:'holofoil',title:Stack.label('holofoil')};
    value.entries=value.entries.filter(row=>{
      if(!Stack.holoOnly(row.id))return true;
      Object.assign(row,fixed);
      const key=Stack.keyOf(row),prior=grouped.get(key);
      if(!prior||prior.qty+row.qty>maxQty){grouped.set(key,row);return true;}
      prior.qty+=row.qty;
      prior.added=Math.max(prior.added,row.added);
      return false;
    });
    for(const id of Object.keys(value.prices||{})){
      if(Stack.holoOnly(id))value.prices[id]=Stack.finishQuote(id,value.prices[id]);
    }
    for(const item of draft?.items||[]){
      if(Stack.holoOnly(item.id)&&(item.variant!==fixed.variant||item.title!==fixed.title)){
        Object.assign(item,fixed,{finishSource:'catalog'});
        changed=true;
      }
    }
    return changed;
  }
  // A zero is an edit instruction only. No empty rows are persisted or synced.
  function applyVariants(entries,id,rows,adding=false){
    const next=adding?entries.slice():entries.filter(e=>e.id!==id);
    const grouped=new Map();
    for(const {variant,title,condition,qty,added} of rows){
      if(!Number.isSafeInteger(qty)||qty<0||qty>maxQty||!variant||!Stack.conditions.includes(condition))return null;
      if(!qty)continue;
      const key=Stack.keyOf({id,variant,condition});
      const e=grouped.get(key)||{id,variant,title,condition,qty:0,added:added||Date.now()};
      e.qty+=qty;
      if(e.qty>maxQty)return null;
      grouped.set(key,e);
    }
    if(!grouped.size&&(adding||!entries.some(e=>e.id===id)))return null;
    if(!adding)return [...grouped.values(),...next];
    let result=next;
    for(const e of grouped.values()){
      result=Stack.upsert(result,e);
      if(result.find(row=>Stack.keyOf(row)===Stack.keyOf(e)).qty>maxQty)return null;
    }
    return result;
  }
  function progress(set,entries){
    if(globalThis.Prints){
      const held=new Map();
      for(const e of entries){
        if(!e.qty)continue;
        if(!held.has(e.id))held.set(e.id,new Set());
        held.get(e.id).add(Prints.slot(e.id,e.variant));
      }
      let cards=0,done=0,total=0;
      for(const c of set.cards){
        const mine=held.get(c.id);
        if(mine)cards++;
        // Standalone calendar promos can have a product number but no
        // finish data. Count that one known product without guessing a foil.
        if(c.seasonal?.finish==='unknown'){
          total++;
          if(mine)done++;
          continue;
        }
        const available=Prints.options(c.id)||options(c.id);
        for(const key of Object.keys(available)){
          total++;
          if(mine?.has(key))done++;
        }
      }
      return {cards,totalCards:set.cards.length,done,total};
    }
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
    const unique=new Map();
    for(const e of entries)if(e.qty!==0)unique.set(e.variant,e);
    return [...unique.values()].sort((a,b)=>kind(a)-kind(b)).map(e=>{
      const index=[1,2,4].indexOf(kind(e)),letter=e.variant==='standard'?'S':e.variant==='pokeball'?'P':e.variant==='masterball'?'M':letters[index]||'?';
      const code=globalThis.Prints?.badge(e);
      const title=String(globalThis.Prints?.options(e.id)?.[Prints.alias(e.variant)]?.title||e.title||names[index]||'Variant pending').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
      if(code)return '<span class="foil special-foil foil-'+code[0]+'" title="'+title+'" aria-label="'+title+'">'+code+'</span>';
      const edition=/1st.edition/i.test(e.variant+' '+title)?'<sup>1st</sup>':'';
      return '<span class="foil foil-'+letter+'" aria-label="'+title+'" title="'+title+'">'+letter+
        (index>0?icon('Sparkles',12):'')+edition+'</span>';
    }).join('');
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
  return {kind,options,variants,normalizeFinishes,applyVariants,maxQty,progress,badges,checklist,era,order,eras,mask:id=>slots.get(id)||0};
})();
