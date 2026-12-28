'use strict';
// Stable print IDs are shared by saved copies, catalog slots and live quotes.
globalThis.Prints=(()=>{
  const data=globalThis.PrintCatalog||{cards:{},types:[],links:{},fallback:{}};
  const base={normal:'normal',holo:'holofoil',reverse:'reverse-holofoil'};
  const specialNames={pokeball:'Poké Ball',masterball:'Master Ball',greatball:'Great Ball',ultraball:'Ultra Ball',
    friendball:'Friend Ball',duskball:'Dusk Ball',loveball:'Love Ball',quickball:'Quick Ball','set-logo':'Set logo stamp',
    '1st-edition':'1st edition','pre-release':'Prerelease',tinsel:'Tinsel',cosmos:'Cosmos'};
  const name=k=>specialNames[k]||Stack.label(k);
  function describe(v){
    const kind=base[v.type]||v.type,stamps=v.stamp||[];
    const extra=[v.subtype,v.foil,...stamps,v.size==='jumbo'?'jumbo':null].filter(Boolean);
    let key=kind;
    if(extra.length===1&&stamps.includes('1st-edition'))key=v.type==='holo'?'1st-edition-holofoil':'1st-edition';
    else if(extra.length&&!(extra.length===1&&v.subtype==='unlimited'))key='print-'+v.variantId.slice(0,58);
    const title=v.foil==='tinsel'&&extra.length===1&&kind==='holofoil'?'Tinsel holofoil':
      [Stack.label(kind),...extra.map(name)].join(' · ');
    return {key,title,kind,logo:stamps.includes('set-logo'),staff:stamps.includes('staff'),jumbo:v.size==='jumbo',
      foil:v.foil,stamped:stamps.length>0};
  }
  const types=data.types.map(describe);
  const index=new Map();
  for(const [id,numbers] of Object.entries(data.cards)){
    const options={};
    for(const n of numbers){
      const t=types[n],product=data.links[id]?.[n];
      const val=options[t.key]={...t};
      if(product){
        val.product=product;
        const p=data.fallback[product];
        if(p&&t.key.startsWith('print-')){
          const cents=n=>Number.isFinite(n)?Math.round(n*100):null;
          Object.assign(val,{snapshot:true,updated:p[0]+'T12:00:00Z',market:cents(p[1]),low:cents(p[2]),mid:cents(p[3])});
        }
      }
    }
    const c=Stack.byID.get(id);
    // The horizontal rare holo is the regular printing, not an additional slot.
    if(options.holofoil&&c&&['sv10.5w','sv10.5b'].includes(c.set.id)&&+c.num<=c.set.official&&
       !/ ex$/i.test(c.name)&&!Object.values(options).some(t=>t.foil==='tinsel')){
      Object.assign(options.holofoil,{title:'Tinsel holofoil',foil:'tinsel'});
    }
    index.set(id,options);
  }
  const options=id=>index.get(id);
  function join(id,q){
    const list=index.get(id);
    if(!list)return q;
    const incoming=q?.variants||{},variants={};
    for(const [key,m] of Object.entries(list)){
      const alias=key==='normal'?'unlimited':key==='holofoil'?'unlimited-holofoil':'';
      const actual=alias&&incoming[alias]&&!incoming[key]?alias:key;
      const price=incoming[actual];
      const valid=price&&(!m.product||!price.product||m.product===price.product);
      const keep=valid&&(price.market!=null||!m.snapshot)&&
        (!price.snapshot||!m.snapshot||price.updated>=m.updated);
      const row={title:m.title};
      if(keep)Object.assign(row,price,{title:m.title});
      else if(m.snapshot)Object.assign(row,{market:m.market,mid:m.mid,low:m.low,updated:m.updated,snapshot:true});
      if(m.product)row.product=m.product;
      variants[actual]=row;
    }
    // Allow newer detailed listings without turning generic feed flags into
    // extra finishes for cards that have only a stamped or patterned printing.
    for(const [key,p] of Object.entries(incoming)){
      if(!variants[key]&&(key.startsWith('print-')||key.startsWith('1st-edition')))variants[key]=p;
    }
    return {...q,variants};
  }
  const alias=k=>k==='unlimited'?'normal':k==='unlimited-holofoil'?'holofoil':k;
  // Count a legacy generic finish only when exactly one slot can represent
  // it. Avoid changing saved IDs or assigning an unverified specialty price.
  function slot(id,variant){
    const key=alias(variant),list=index.get(id);
    if(!list||list[key]||!['normal','holofoil','reverse-holofoil'].includes(key))return key;
    const rows=Object.values(list).filter(t=>t.kind===key);
    return rows.length===1&&!rows[0].staff&&!rows[0].jumbo?rows[0].key:key;
  }
  function badge(row){
    const m=index.get(row.id)?.[alias(row.variant)],title=m?.title||row.title||'';
    if(m?.logo||/set[ -]logo/i.test(title))return m?.staff?'S★':m?.jumbo?'S⁺':'S';
    if(m?.foil==='tinsel'||/tinsel/i.test(title))return 'T';
    if(m?.foil==='pokeball'||/pok[eé] ?ball/i.test(title))return 'PB';
    if(m?.foil==='masterball'||/master ?ball/i.test(title))return 'MB';
    if(m?.foil==='cosmos')return 'C';
    if(m?.jumbo)return 'J';
    if(m?.stamped&&!/1st.edition/i.test(title))return 'S';
    return '';
  }
  return {describe,options,join,alias,badge,slot};
})();
