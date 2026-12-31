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
  // Use the master-set slots for planning, the checklist and scan decisions.
  // An unclassified seasonal product occupies one pocket with any finish.
  function plan(c){
    if(c.seasonal?.finish==='unknown')return {'':{title:'Any finish'}};
    return globalThis.Prints?.options(c.id)||options(c.id);
  }
  function inventory(entries=[]){
    const cards=new Map(),prints=new Map(),unresolved=new Set();
    function add(id,variant,n){
      cards.set(id,(cards.get(id)||0)+n);
      if(!variant||variant==='auto'||variant==='unknown'){unresolved.add(id);return;}
      const key=id+'/'+Prints.slot(id,variant);
      prints.set(key,(prints.get(key)||0)+n);
    }
    function qty(id,variant){
      return (variant?prints.get(id+'/'+Prints.slot(id,variant)):cards.get(id))||0;
    }
    for(const e of entries)if(e.qty>0)add(e.id,e.variant,e.qty);
    return {cards,add,qty,unresolved};
  }
  function missing(set,entries){
    const held=inventory(entries),result=new Map();
    for(const c of set.cards){
      const left=Object.entries(plan(c)).filter(([k])=>!held.qty(c.id,k));
      if(left.length)result.set(c.id,left);
    }
    return result;
  }
  // This index is built before capture. Each result takes a fixed number of
  // lookups, independent of collection length, condition count or batch size.
  function tracker(entries){
    const held=inventory(entries),prior=inventory();
    function record(item){
      const {id,variant,qty}=item;
      const uncertain={label:'Uncertain',fresh:false};
      if(!id||!item.confirmed||item.pending||variant==='unknown')return uncertain;
      // A scanner without finish analysis can establish a new card by ID,
      // but a default price selection is never proof of a duplicate.
      const choices=variant&&variant!=='auto'?null:Object.keys(plan(Stack.byID.get(id)));
      const finish=choices?(choices.length===1?choices[0]:null):variant;
      const exists=held.qty(id)+prior.qty(id);
      const owned=finish?held.qty(id,finish):0,earlier=finish?prior.qty(id,finish):0;
      prior.add(id,finish,qty);
      if(!exists)return {label:'New card',fresh:true,finish};
      if(!finish)return uncertain;
      if(owned+earlier)return {label:'Extra copy',fresh:false,owned,earlier,finish};
      // Unknown finishes from earlier scans cannot establish a new printing.
      if(prior.unresolved.has(id)||held.unresolved.has(id))return uncertain;
      return {label:'New variant',fresh:true,finish};
    }
    return {record};
  }
  function progress(set,entries){
    if(globalThis.Prints){
      const held=inventory(entries);
      let cards=0,done=0,total=0;
      for(const c of set.cards){
        if(held.qty(c.id))cards++;
        for(const key of Object.keys(plan(c))){
          total++;
          if(held.qty(c.id,key))done++;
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
  // Swap the complete pocket values, including nulls and planned variants.
  function swapPockets(book,page,from,to,targetPage=page){
    if(![page,targetPage,from,to].every(Number.isInteger))return book;
    const row=book.pages[page],target=book.pages[targetPage];
    if(!row?.[from]||!target||to<0||to>=target.length||page===targetPage&&from===to)return book;
    const pages=book.pages.slice();
    pages[page]=row.slice();
    if(page!==targetPage)pages[targetPage]=target.slice();
    [pages[page][from],pages[targetPage][to]]=[target[to],row[from]];
    return {...book,pages};
  }
  // A pocket can hold a catalog ID or a planned variant. Move the original
  // values together and never mutate either saved layout before the write.
  function movePockets(source,from,indices,target,to){
    const same=target.id===source.id;
    const slots=[...new Set(indices)].sort((a,b)=>a-b);
    const cards=slots.map(i=>source.pages[from]?.[i]);
    if(!cards.length||cards.some(c=>!c))throw Error('Select cards from one page.');
    const cleared=source.pages[from].slice();
    for(const i of slots)cleared[i]=null;
    const sourcePages=source.pages.slice();
    sourcePages[from]=cleared;
    const pages=same?sourcePages:target.pages.slice();
    if(to===null){
      // Insert after the source page in this binder, or append to another.
      to=same?from+1:pages.length;
      const size=target.size||9;
      const added=Array.from({length:Math.ceil(cards.length/size)},()=>Array(size).fill(null));
      cards.forEach((card,i)=>{added[Math.floor(i/size)][i%size]=card;});
      pages.splice(to,0,...added);
    }else{
      if(!pages[to]||same&&to===from)throw Error('Choose another page.');
      const page=pages[to].slice();
      let n=0;
      for(let i=0;i<page.length&&n<cards.length;i++)if(page[i]===null)page[i]=cards[n++];
      if(n<cards.length)throw Error('Choose a page with enough empty pockets.');
      pages[to]=page;
    }
    const destination={...target,pages};
    return {source:same?destination:{...source,pages:sourcePages},target:destination,page:to};
  }
  return {kind,options,variants,plan,inventory,missing,tracker,normalizeFinishes,applyVariants,maxQty,progress,badges,checklist,era,order,eras,mask:id=>slots.get(id)||0,movePockets,swapPockets};
})();
