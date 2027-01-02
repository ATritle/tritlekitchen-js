'use strict';
// All matching, pricing and collection arithmetic is shared by iOS and the browser.
globalThis.Stack = (() => {
  const cents = n => Number.isFinite(n) && n>=0 ? Math.round(n*100) : null;
  const clean = s => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[.’']/g, '').replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff]+/g, ' ').trim();
  const compact = s => clean(s).replaceAll(' ', '');
  const numberKey = s => compact(s).replace(/^([a-z]*)0+(?=\d)/, '$1');
  const byID = new Map(), bySet = new Map(), numbers = new Map();
  const series = {...catalog.series,seasonal:'Seasonal',energy:'Basic Energies'};
  const sets = Object.entries({...globalThis.Seasonal,...globalThis.ClassicEnergy,...catalog.sets}).map(([id, set],order) => {
    const group = { ...set, ...globalThis.setInfo?.[id], id, order, seriesName: series[set.series] };
    const path = 'https://assets.tcgdex.net/en/' + set.series + '/' + id + '/';
    group.logo = catalog.localLogos.includes(id) ? 'art/' + id + '.webp' : set.logo ? path + 'logo.webp' : '';
    group.key = clean(group.name + ' ' + group.seriesName + ' ' + id + ' ' + (group.code||''));
    group.cards = set.cards.map(([num,name,art,product,finish,market,low,mid]) => {
      const cid = id + '-' + (product||num);
      const image = product?'https://tcgplayer-cdn.tcgplayer.com/product/'+product+'_200w.jpg':catalog.spotlight[cid] ? 'art/' + cid + '.webp' : art === 0 ? '' : path + num;
      const card = {id:cid, name, num, set:group, image, key:compact(name), digits:numberKey(num.split('/')[0])};
      const classic=set.listings?.[num];
      if(classic){
        card.unnumbered=true;
        card.snapshot={variants:classic.variants};
      }
      const energyProduct=classic?.product||globalThis.EnergyProducts?.[cid];
      if(energyProduct){
        card.energyProduct=energyProduct;
        card.image='https://tcgplayer-cdn.tcgplayer.com/product/'+energyProduct+'_400w.jpg';
      }
      if(product){
        card.seasonal={product,finish};
        card.snapshot={variants:{[finish]:{title:finish==='normal'?'Normal':finish==='holofoil'?'Holofoil':'Unspecified',
          market:cents(market),low:cents(low),mid:cents(mid),product,updated:set.date}}};
      }
      byID.set(cid,card);
      if (!numbers.has(card.digits)) numbers.set(card.digits,[]);
      numbers.get(card.digits).push(card);
      return card;
    });
    group.cards.sort((a,b)=>a.num.localeCompare(b.num,'en',{numeric:true}));
    bySet.set(id, group);
    return group;
  }).reverse();
  const all = sets.flatMap(s=>s.cards);
  const artistKey=s=>s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'');
  const illustrators=[],byArtist=new Map();
  const species=new Map(),aliases=new Map();
  const speciesKey=s=>compact(s.replaceAll('♀',' female').replaceAll('♂',' male'));
  const searchPool=()=>globalThis.Regional?.pool()||all;
  // Search metadata is separate from the title keys used for camera matching.
  function registerSearch(dictionary,credits){
    for(const [names,titles] of dictionary){
      const keys=[...new Set(names.map(compact))];
      for(const key of new Set([...keys,...names.map(speciesKey)])){
        if(!species.has(key))species.set(key,new Set());
        for(const title of titles)species.get(key).add(title);
      }
      for(const title of titles){
        const suffix=compact(title).match(/(?:vunion|vstar|vmax|gx|ex|v|break)$/)?.[0]||'';
        const terms=keys.map(k=>k+suffix).join(' ');
        aliases.set(title,aliases.has(title)?aliases.get(title)+' '+terms:terms);
      }
    }
    for(const [name,ids] of credits){
      const key=artistKey(name);
      for(const id of ids){
        const c=byID.get(id);
        if(!c||c.illustrator)continue;
        if(!byArtist.has(key))byArtist.set(key,{name,key,cards:[]});
        const artist=byArtist.get(key);
        c.illustrator=artist.name;
        artist.cards.push(c);
      }
    }
    illustrators.splice(0,illustrators.length,...byArtist.values());
    illustrators.sort((a,b)=>a.key.localeCompare(b.key,'en'));
  }
  registerSearch([],globalThis.CardIllustrators||[]);
  function artistSearch(input,pool=searchPool(),exact=false){
    const parts=input.trim().split(/\s+/).map(artistKey).filter(Boolean);
    if(!parts.length&&!exact)return [];
    if(exact){
      const name=byArtist.get(artistKey(input))?.name;
      return name?pool.filter(c=>c.illustrator===name):[];
    }
    const names=new Set(illustrators.filter(a=>parts.every(p=>a.key.includes(p))).map(a=>a.name));
    return pool.filter(c=>names.has(c.illustrator));
  }
  // Keep each language's ranking and bring all available languages onto page one.
  function mixLanguages(cards){
    const groups=new Map();
    for(const c of cards){
      const lang=c.language||'en';
      if(!groups.has(lang))groups.set(lang,[]);
      groups.get(lang).push(c);
    }
    if(groups.size<2)return cards;
    const out=[];
    for(let i=0;out.length<cards.length;i++)for(const group of groups.values())if(group[i])out.push(group[i]);
    return out;
  }
  const forms=[
    /^(?:alolan|アローラ|阿罗拉|阿羅拉)/u,/^(?:galarian|ガラル|伽勒尔|伽勒爾)/u,
    /^(?:hisuian|ヒスイ|洗翠)/u,/^(?:paldean|パルデア|帕底亚|帕底亞)/u,
    /^(?:mega|メガ|超级|超級)/u,/^(?:radiant|かがやく|光辉|光輝)/u
  ];
  function speciesSearch(input,cards){
    const key=speciesKey(input);
    let titles=species.get(key),form,suffix;
    if(!titles){
      const name=input.normalize('NFKC').toLowerCase().trim();
      form=forms.find(f=>f.test(name));
      const base=form?name.replace(form,''):name;
      titles=species.get(speciesKey(base));
      if(!titles){
        suffix=base.match(/(?:v-?union|vstar|vmax|gx|ex|v|break)$/)?.[0];
        if(!suffix)return;
        titles=species.get(speciesKey(base.slice(0,-suffix.length)));
      }
    }
    if(!titles)return;
    const ending=suffix&&compact(suffix);
    const hits=cards.filter(c=>titles.has(c.name)&&(!ending||c.key.endsWith(ending))&&
      (!form||form.test(c.name.normalize('NFKC').toLowerCase())));
    return mixLanguages(hits.sort((a,b)=>Number(b.key===key)-Number(a.key===key)));
  }
  // Display sources only. A listing photo must never change the card being
  // priced, counted or matched by the scanner. Try the smaller file on error.
  function displayImages(c,large=false){
    if(c.language)return [c.image,c.backup].filter(Boolean);
    const images=[];
    const sizes=(big,small)=>{if(large)images.push(big);images.push(small);};
    const kit=globalThis.KitArtwork?.[c.set.id];
    const product=globalThis.CardProducts?.[c.id];
    if(kit||c.id==='mep-120'){
      const key=kit?kit+'-'+c.num:c.id;
      const path='https://images.scrydex.com/pokemon/'+key+'/';
      sizes(path+'large',path+'small');
    }else if(c.id==='mfb-33'||c.id==='mfb-34'){
      // My First Battle has separate deck listings. Use the Pikachu deck pair.
      const key=c.id==='mfb-33'?'corrkvijiegj2kiu74k4':'py7oo2t2wvmshhcj';
      const path='https://storage.googleapis.com/images.pricecharting.com/'+key+'/';
      sizes(path+'1600.jpg',path+'240.jpg');
    }else if(product){
      const path='https://tcgplayer-cdn.tcgplayer.com/product/'+product;
      sizes(path+'_400w.jpg',path+'_200w.jpg');
      // The set feed omits these image links even where the files exist.
      if(c.set.id==='mep'&&(+c.num<=31||(+c.num>=37&&+c.num<=45))){
        images.push('https://assets.tcgdex.net/en/me/mep/'+c.num+'/low.webp');
      }
    }else if(c.seasonal||c.energyProduct||c.image.startsWith('art/')){
      images.push(c.image);
    }else if(c.image){
      sizes(c.image+'/high.webp',c.image+'/low.webp');
    }
    return images;
  }
  const knownCodes=new Set(sets.map(s=>s.code).filter(Boolean));
  function setClues(text){
    const codes=new Set(),ids=new Set();
    for(const m of text.toUpperCase().matchAll(/\b([A-Z0-9]{3,4})\s*(?:EN\s*)?([0-9]{1,3})(?=\s*\/|\b)/g)){
      if(!knownCodes.has(m[1])||(!/EN/.test(m[0])&&!/^\s*\//.test(text.slice(m.index+m[0].length))))continue;
      codes.add(m[1]);
      ids.add(m[1]+'-'+numberKey(m[2]));
    }
    for(const m of text.toUpperCase().matchAll(/\b([A-Z0-9]{3,4})\s*EN\b/g))if(knownCodes.has(m[1]))codes.add(m[1]);
    return {codes,ids};
  }
  const titles=new Set(all.map(c=>c.key));
  const hasTitle=text=>String(text).split(/\r?\n/).some(s=>{
    const key=compact(s);
    return key.length>=3 && titles.has(key);
  });
  // Printed codes such as M7, SM7 and SM7a are distinct. Only treat a
  // mixed letter/number token as a filter when it is a real catalog code.
  function printedCode(token){
    if(!/^(?=.*[a-z])(?=.*\d)[a-z0-9]+$/i.test(token))return false;
    for(const set of bySet.values())if(set.code?.toLowerCase()===token)return true;
    return false;
  }
  function search(input,cards=searchPool()) {
    const artist=/^(?:artist|illustrator)\s*:\s*(.*)$/i.exec(input.trim());
    if(artist)return mixLanguages(artistSearch(artist[1],cards));
    if (byID.has(input.trim()) && cards.includes(byID.get(input.trim()))) return [byID.get(input.trim())];
    const printed=input.normalize('NFKC');
    // A trailing rarity mark is often copied along with the collector number.
    const fraction=printed.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b(?:\s+(?:C|U|R|RR|SR|AR|SAR|MUR)\s*$)?/i);
    if(fraction){
      const key=numberKey(fraction[1]),total=+fraction[2];
      cards=cards.filter(c=>c.digits===key&&+(c.den??c.set.official)===total);
      input=printed.replace(fraction[0],' ').replaceAll('#','').trim();
    }
    let q=clean(input);
    const code=q.split(' ').find(printedCode);
    if(code){
      cards=cards.filter(c=>c.set.code?.toLowerCase()===code);
      input=q=q.split(' ').filter(part=>part!==code).join(' ');
      if(/^\d+$/.test(q))return cards.filter(c=>c.digits===numberKey(q));
    }
    if (!q) return artistKey(input)?artistSearch(input,cards):cards;
    const pokemon=speciesSearch(input,cards);
    if(pokemon)return pokemon;
    // An exact credit must stay discoverable even when it also matches a
    // card number or part of a title. Keep those ordinary hits as well.
    const fullName=artistKey(input);
    const credit=byArtist.has(fullName);
    const parts = q.split(' ').map(p=>({p,num:/^\d+$/.test(p),key:numberKey(p)}));
    const query = compact(q);
    const exactCode=parts.length>1&&knownCodes.has(parts[0].p.toUpperCase())&&parts[1].num;
    const results=cards.filter(c => parts.every(({p,num,key}) => {
      if (num) return c.digits === key || String(c.set.official) === String(+p) ||
        c.set.key.split(' ').includes(p) || c.key.includes(p) || aliases.get(c.name)?.includes(p);
      return c.key.includes(p) || c.set.key.includes(p) || c.digits === key || aliases.get(c.name)?.includes(p);
    })).sort((a,b) => (exactCode?Number(b.set.code===parts[0].p.toUpperCase())-Number(a.set.code===parts[0].p.toUpperCase()):0) ||
      Number(b.key === query)-Number(a.key === query) ||
      Number(b.key.startsWith(parts[0].p))-Number(a.key.startsWith(parts[0].p)) || Number(!!b.image)-Number(!!a.image));
    if(credit){
      const hits=artistSearch(input,cards);
      if(hits.length)return [...new Set([...mixLanguages(hits),...results])];
    }
    return results.length||query.length<3?results:mixLanguages(artistSearch(input,cards));
  }

  function registerSearchMeta(labels,packed){
    for(const [id,[date,values,numbers]] of Object.entries(packed)){
      const set=bySet.get(id);
      if(!set)continue;
      set.releaseDate ||= date;
      if(set.cards.length!==values.length)continue;
      const guard=numbers?.split('|');
      set.cards.forEach((c,i)=>{
        if(guard?guard[i]!==c.num:Number(c.num)!==i+1)return;
        const entry=labels[values.charCodeAt(i)-48];
        if(entry)[c.rarity,c.rarityRank]=entry;
      });
    }
  }
  const compare=new Intl.Collator('en',{numeric:true,sensitivity:'base'}).compare;
  const languageRank={en:0,ja:1,'zh-cn':2,'zh-tw':3};
  function sortResults(cards,order){
    if(!order||order==='match')return cards;
    // Compare the printed set names without the regional language prefix.
    const setName=s=>s.language?s.name.slice(s.name.indexOf(' · ')+3):s.name;
    const bySetNumber=(a,b)=>a.set===b.set?compare(a.num,b.num)||compare(a.id,b.id):
      compare(setName(a.set),setName(b.set))||compare(a.set.id,b.set.id);
    function newest(a,b){
      const x=a.set.releaseDate,y=b.set.releaseDate;
      if(!x||!y)return Number(!x)-Number(!y);
      return x===y?0:(x>y?-1:1)*(order==='oldest'?-1:1);
    }
    return cards.slice().sort((a,b)=>{
      if(order==='set')return bySetNumber(a,b);
      if(order==='language'){
        const group=languageRank[a.language||'en']-languageRank[b.language||'en'];
        if(group)return group;
      }
      if(order==='rarity'){
        const rank=(a.rarityRank??Infinity)-(b.rarityRank??Infinity);
        if(rank)return rank;
        if(a.rarity!==b.rarity)return compare(a.rarity||'',b.rarity||'');
      }
      return newest(a,b)||bySetNumber(a,b);
    });
  }

  // Allow one OCR substitution/insertion/deletion in a reasonably long name.
  function near(a,b) {
    if (a.length<5 || Math.abs(a.length-b.length)>1) return false;
    let i=0,j=0,d=0;
    while (i<a.length && j<b.length) {
      if (a[i]===b[j]) { i++;j++;continue; }
      if (++d>1) return false;
      if (a.length>=b.length) i++;
      if (b.length>=a.length) j++;
    }
    return d+(a.length-i)+(b.length-j)<=1;
  }
  function exactPrint(text,card){
    const {codes,ids}=setClues(text);
    if(codes.size&&!codes.has(card.set.code))return false;
    if(ids.has(card.set.code+'-'+card.digits))return true;
    if(!card.set.official||!compact(text).includes(card.key))return false;
    return [...text.matchAll(/\b([A-Z]*\d{1,3})\s*\/\s*[A-Z]*(\d{1,3})\b/gi)]
      .some(([,num,count])=>numberKey(num)===card.digits&&Number(count)===card.set.official);
  }
  // A selected set only breaks ties between same-name cards. Printed
  // evidence or a confident visual match always takes priority.
  function prioritizeSet(cards,setId,text){
    if(!cards.length||setClues(text).codes.size||/\d\s*\/\s*\d/.test(text))return;
    const index=cards.findIndex(c=>c.key===cards[0].key&&c.set.id===setId);
    if(index>0)cards.unshift(...cards.splice(index,1));
  }
  function recognize(text) {
    const clues=setClues(text);
    const raw = text.toUpperCase().replace(/[∕／|\\]/g,'/').replace(/(\d) +\/ */g,'$1/');
    const fractions = [];
    const ocrNum = s => numberKey(s.replace(/O/g,'0').replace(/[IL]/g,'1'));
    // A slash can resemble a 7 and a nearby border or rarity symbol a fourth digit.
    const weakPairs=new Set();
    for (const [,a,b] of raw.matchAll(/(?=(\d{3})[7/](\d{3}))/g)) {
      if (+a && +b) weakPairs.add(numberKey(a)+'/'+Number(b));
    }
    for (const match of raw.matchAll(/(SWSH|TG|GG|SV|XY|SM|BW|DP|RC|SH|SL|HGSS)?\s*([0-9OIL]{1,3}[AB]?)\s*\/\s*(?:TG|GG|SV|RC|SH)?\s*([0-9OIL]{1,3})(?!\d)/g)) {
      const n = (match[1]||'').toLowerCase() + ocrNum(match[2]);
      const total = +ocrNum(match[3]);
      if (numbers.has(n) && total>0) fractions.push({n,total});
    }
    const promos = new Set([...raw.matchAll(/\b(SWSH|SVP|MEP|SM|XY|BW|DP|HGSS)\s*(?:EN\s*)?(\d{1,3})\b/g)]
      .map(([,prefix,n]) => prefix.toLowerCase()+numberKey(n)));
    const lines = raw.split(/[\n\r]/).map(s=>s.replace(/EVOLVES?\s*FROM.*/,'').replace(/\b(?:BASIC|STAGE\s*[12]|TRAINER|SUPPORTER|ITEM|STADIUM|ENERGY|POKÉMON|POKEMON)\b/g,' ')
      .replace(/(?:\bHP\s*\d{1,3}|\d{2,3}\s*HP\b).*$/,'').trim()).filter(Boolean).map(compact);
    const joined = lines.slice(0,15).join('');
    const ranked = [];
    const nameScores = new Map();
    for (const c of all) {
      if(c.seasonal||c.unnumbered)continue; // Text cannot establish the stamp or unnumbered design.
      let score = nameScores.get(c.key);
      if (score===undefined) {
        const stem=c.key.replace(/(?:ex|gx|vmax|vstar|v)$/, '');
        score=stem.length>=6 && joined.includes(stem)?49:0;
        for (let i=0; i<lines.length; i++) {
          const l=lines[i], top=i<5 ? 15 : 0;
          if (l===c.key && l.length>=2) score=Math.max(score,70+top);
          else if (c.key.length>=3 && l.includes(c.key)) score=Math.max(score,45+top+Math.min(12,c.key.length));
          else if (i<8 && stem!==c.key && stem.length>=3 && l.includes(stem)) score=Math.max(score,51);
          else if (i<6 && (near(c.key,l) || (l.length>4 && c.key.startsWith(l)))) score=Math.max(score,42);
        }
        nameScores.set(c.key,score);
      }
      const pair = fractions.some(f=>f.n===c.digits && f.total===c.set.official);
      const weak = weakPairs.has(c.digits+'/'+c.set.official);
      const num = fractions.some(f=>f.n===c.digits);
      const promo = promos.has(c.digits) || (['svp','mep'].includes(c.set.id) && promos.has(c.set.id+c.digits));
      const inSet=clues.codes.has(c.set.code);
      const printed=inSet&&clues.ids.has(c.set.code+'-'+c.digits);
      if (score<40 && !pair && !weak && !promo && !printed) continue;
      const truncated=score>=40 && fractions.some(f=>f.n.length===2 && c.digits.length===3 &&
        c.digits.endsWith(f.n) && f.total===c.set.official);
      score += pair ? 128 : promo ? 118 : weak ? 102 : truncated ? 87 : num ? 72 : 0;
      if(printed)score+=155;
      else if(inSet)score+=66;
      if (!pair && fractions.some(f=>f.total===c.set.official)) score+=15;
      ranked.push({card:c,score});
    }
    return ranked.sort((a,b)=>b.score-a.score || Number(!!b.card.image)-Number(!!a.card.image)).map(r=>r.card);
  }
  const names = {normal:'Normal',holofoil:'Holofoil','reverse-holofoil':'Reverse holofoil',
    '1st-edition':'1st edition','1st-edition-holofoil':'1st edition holofoil',
    unlimited:'Unlimited','unlimited-holofoil':'Unlimited holofoil',unknown:'Unspecified'};
  const label = k => names[k] || k.replaceAll('-',' ').replace(/^./,x=>x.toUpperCase());
  // Keep the Classic Collection (30th-c) independent of the main checklist.
  const holoOnly=id=>byID.get(id)?.set.id==='30th';
  function finishQuote(id,q){
    if(!holoOnly(id))return q;
    return {...q,variants:{holofoil:{...q?.variants?.holofoil,title:names.holofoil}}};
  }
  function quote(data) {
    const feed=data.pricing?.tcgplayer;
    const variants = {};
    function item(title, source, p, product) {
      const valid=source?.unit==='USD' && p;
      const productID = valid && p.productId || product;
      return {title,market:valid?cents(p.marketPrice):null,low:valid?cents(p.lowPrice):null,
        mid:valid?cents(p.midPrice):null,product:Number.isSafeInteger(productID)?productID:null,
        updated:valid?source.updated:null};
    }
    for (const key of Object.keys(names)) {
      if (feed?.[key] && typeof feed[key]==='object') variants[key]=item(label(key),feed,feed[key]);
    }
    const fallback={normal:'normal',holo:'holofoil',reverse:'reverse-holofoil'};
    for (const [type,key] of Object.entries(fallback)) {
      if (!data.variants?.[type] || variants[key]) continue;
      if (type==='normal' && variants.unlimited || type==='holo' && variants['unlimited-holofoil']) continue;
      variants[key]=item(label(key));
    }
    for (const v of data.variants_detailed||[]) {
      const base=fallback[v.type]||v.type;
      const first=v.stamp?.includes('1st-edition');
      const extra=[v.subtype, v.foil, ...(v.stamp||[]), v.size==='jumbo'?'jumbo':null].filter(Boolean);
      const title=[label(base),...extra.map(label)].join(' · ');
      let key = base;
      if (first && extra.length===1) key=v.type==='holo'?'1st-edition-holofoil':'1st-edition';
      else if (extra.length && !(extra.length===1 && v.subtype==='unlimited')) key='print-'+v.variantId.slice(0,58);
      else if (v.type==='holo' && variants['unlimited-holofoil']) key='unlimited-holofoil';
      else if (v.type==='normal' && variants.unlimited) key='unlimited';
      const src=v.pricing?.tcgplayer;
      const editionKey=v.type==='holo'?'1st-edition-holofoil':'1st-edition';
      const other=!!(v.foil||v.stamp?.length||v.subtype&&v.subtype!=='unlimited'||v.size==='jumbo');
      const listing=v.thirdParty?.tcgplayer;
      const candidate=first?src?.[editionKey]:src?.[key]||src?.[base]||(v.foil&&src?.holofoil);
      const product=candidate?.productId||listing;
      // A shared listing can distinguish Holofoil from Reverse, but cannot
      // distinguish two holos by their logo. Require a distinct quote then.
      const ambiguous=other&&!first&&!src?.[key]&&(!product||
        data.variants_detailed.some(t=>t!==v&&t.thirdParty?.tcgplayer===product&&
          (t.type===v.type||candidate===src?.holofoil&&t.type==='holo'))||
        feed?.[base]?.productId===product&&data.variants_detailed.some(t=>t!==v&&t.type===v.type&&!t.foil&&!t.stamp?.length));
      const prices=ambiguous||other&&listing&&candidate?.productId&&candidate.productId!==listing?null:candidate;
      if (!variants[key] || variants[key].market==null && prices) {
        variants[key]=item(key.startsWith('print-') || v.subtype ? title : label(key),src,prices,v.thirdParty?.tcgplayer);
      } else if (v.subtype==='unlimited' && key===base) variants[key].title=title;
    }
    if (!Object.keys(variants).length) variants.unknown=item(label('unknown'));
    const result=finishQuote(data.id,{rarity:data.rarity,variants});
    return globalThis.Prints?.join(data.id,result)||result;
  }
  function preferred(q) {
    const keys=Object.keys(q?.variants||{});
    const regular=['normal','unlimited','holofoil','unlimited-holofoil','reverse-holofoil'];
    return regular.find(k=>q?.variants?.[k]?.market!=null) || regular.find(k=>keys.includes(k)) ||
      keys.find(k=>q.variants[k].market!=null) || keys[0] || 'unknown';
  }
  const conditions=['Near mint','Lightly played','Moderately played','Heavily played','Damaged'];
  const keyOf = e => [e.id,e.variant,e.condition].join(':');
  function upsert(entries,value,editing=null) {
    if (!byID.has(value.id) || !conditions.includes(value.condition) || !value.variant ||
        !Number.isSafeInteger(value.qty) || value.qty<1) throw Error('Invalid card entry');
    const next = entries.filter(e=>keyOf(e)!==editing);
    const index = next.findIndex(e=>keyOf(e)===keyOf(value));
    if (index<0) next.unshift({...value});
    else next[index]={...value,qty:next[index].qty+value.qty};
    return next;
  }
  function totals(entries,prices) {
    let qty=0, value=0, missing=0;
    const ids=new Set(), groups=new Set();
    for (const e of entries) {
      qty += e.qty;
      ids.add(e.id);
      groups.add(byID.get(e.id).set.id);
      const price=(byID.get(e.id)?.language?byID.get(e.id).snapshot:prices[e.id])?.variants[e.variant]?.market;
      if (price==null) missing+=e.qty;
      else value+=price*e.qty;
    }
    return {qty,value,missing,unique:ids.size,sets:groups.size};
  }
  function sorted(entries,prices,sort) {
    const unit=e=>(byID.get(e.id)?.language?byID.get(e.id).snapshot:prices[e.id])?.variants[e.variant]?.market;
    return [...entries].sort((a,b)=>{
      const ca=byID.get(a.id), cb=byID.get(b.id);
      const alphabetical=ca.name.localeCompare(cb.name,'en');
      switch(sort) {
        case 'recent':return b.added-a.added;
        case 'price':return (unit(b)??-1)-(unit(a)??-1) || alphabetical;
        case 'value':return (unit(b)??-1)*b.qty-(unit(a)??-1)*a.qty || alphabetical;
        case 'quantity':return b.qty-a.qty || alphabetical;
        case 'number':return ca.num.localeCompare(cb.num,'en',{numeric:true}) || alphabetical;
        default:return alphabetical;
      }
    });
  }
  return {all,sets,series,byID,bySet,search,printedCode,illustrators,artistSearch,registerSearch,registerSearchMeta,sortResults,mixLanguages,hasTitle,recognize,exactPrint,prioritizeSet,clean,quote,preferred,names,label,conditions,keyOf,upsert,totals,sorted,holoOnly,finishQuote,displayImages};
})();

