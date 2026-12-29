'use strict';
// File contents stay in the browser. Only catalog keys and validated holdings
// may reach the account snapshot. Nothing here writes to the collection.
globalThis.VaultImport=(()=>{
  const limit=12*1024*1024;
  const key=s=>Stack.clean(s||'').replaceAll(' ','');
  const number=s=>key(s).replace(/^([a-z]*)0+(?=\d)/,'$1');
  const fields={
    id:['Card ID','Id','TCGdex ID','Pokémon TCG ID','Card identifier'],
    name:['Card Name','Product Name','Name','Pokémon Name','Card','Title','Product'],
    set:['Set','Set Name','Expansion','Expansion Name','Card Set','Series Name'],
    code:['Set Code','Set ID','Expansion Code','Set Abbreviation'],
    num:['Card Number','Collector Number','Collectors Number','Number','Card No','Card Num','Set Number','Collection Number','No','Card #','#'],
    qty:['Quantity','Qty','Quantity Owned','Owned Quantity','Card Quantity','Count','Copies','Amount','Owned','Number Owned'],
    finish:['Variant','Variance','Printing','Finish','Foil Type','Card Variant','Card Finish','Holo Type','Parallel','Version'],
    condition:['Card Condition','Condition','Quality','State'],
    language:['Language','Card Language','Locale','Lang'],
    group:['Portfolio Name','Portfolio','Folder','Binder','Collection Name','Collection'],
    grade:['Grade','Grading','Card Grade','Graded'],
    wish:['Watchlist','Wishlist','On Watchlist','On Wishlist','Want'],
    game:['Game','Game Name','TCG'],
    edition:['Edition','Card Edition']
  };
  const header=s=>key(s.replace(/#/g,' number ').replace(/№/g,' number '));
  function columns(headers){
    const names=headers.map(header);
    const source=names.includes('variance')||names.includes('portfolioname')?'Collectr':
      names.includes('id')&&names.includes('variant')&&names.includes('set')?'DEX':
      names.includes('cardid')&&names.includes('marketusd')?'A&A Card Vault':'CSV';
    const map={};
    for(const [field,aliases] of Object.entries(fields)){
      const indices=aliases.map(v=>names.indexOf(header(v)));
      map[field]=indices.find(i=>i>=0)??-1;
    }
    if(names.includes('category')){
      if(source==='Collectr'&&map.game<0)map.game=names.indexOf('category');
      if(source==='DEX'&&map.group<0)map.group=names.indexOf('category');
    }
    return {map,source};
  }
  function decode(bytes){
    if(bytes.length>limit)throw Error('Choose a file under 12 MB or split it into smaller exports.');
    const part=bytes.subarray(0,512);
    let even=0,odd=0;
    part.forEach((v,i)=>{if(v===0)i%2?odd++:even++;});
    const encoding=bytes[0]===255&&bytes[1]===254||odd>part.length/5?'utf-16le':
      bytes[0]===254&&bytes[1]===255||even>part.length/5?'utf-16be':'utf-8';
    try{return new TextDecoder(encoding,{fatal:true}).decode(bytes);}
    catch{throw Error('Save the spreadsheet as UTF-8 CSV and try again.');}
  }
  function parse(input){
    if(!input.trim())throw Error('This file is empty.');
    if(input.length>limit||input.includes('\0')||input.startsWith('PK\u0003'))throw Error('Choose a CSV or TSV file under 12 MB.');
    let text=input.replace(/^\uFEFF/,'').trimStart();
    const directive=text.match(/^sep=([,;\t|])\r?\n/i);
    if(directive)text=text.slice(directive[0].length);
    const first=text.split(/\r|\n/,1)[0].replace(/"(?:[^"]|"")*"/g,'');
    const delimiter=directive?.[1]||[',',';','\t','|'].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
    const records=[];
    let quoted=false,closed=false,row=[],value='',cells=0;
    // CSV quotes can span lines. Back-to-back double quotes escape a quote.
    for(let i=0;i<=text.length;i++){
      const c=text[i];
      if(quoted){
        if(c===undefined)throw Error('A quoted field is unfinished. Check the exported file.');
        if(c!=='"')value+=c;
        else if(text[i+1]==='"'){value+='"';i++;}
        else{quoted=false;closed=true;}
      }else if(c===delimiter||c==='\n'||c==='\r'||c===undefined){
        row.push(value.trim());value='';closed=false;
        if(row.length>128||++cells>1400000||records.length>60000)throw Error('This file has too many rows or columns. Split it into smaller exports.');
        if(c!==delimiter){
          if(row.some(Boolean))records.push(row);
          row=[];
          if(c==='\r'&&text[i+1]==='\n')i++;
        }
      }else if(closed){
        if(!/\s/.test(c))throw Error('Unexpected characters after a quoted value. Check the CSV format.');
      }else if(c==='"'&&!value.trim()){quoted=true;value='';}
      else value+=c;
    }
    const headers=records.shift();
    if(!headers||!records.length)throw Error('Include a header row and at least one card.');
    return {headers,records,...columns(headers)};
  }
  const languages={
    en:'en',eng:'en',english:'en',us:'en',enus:'en',ja:'ja',jp:'ja',jpn:'ja',japan:'ja',japanese:'ja','日本語':'ja',
    zhcn:'zh-cn',zhhans:'zh-cn',sc:'zh-cn',cn:'zh-cn',chs:'zh-cn',simplifiedchinese:'zh-cn',chinesesimplified:'zh-cn','简体中文':'zh-cn',
    zhtw:'zh-tw',zhhant:'zh-tw',tw:'zh-tw',cht:'zh-tw',tc:'zh-tw',traditionalchinese:'zh-tw',chinesetraditional:'zh-tw','繁體中文':'zh-tw'
  };
  const conditions={
    nm:0,nmmt:0,m:0,mint:0,nearmint:0,nearmintormint:0,nearmintmint:0,unplayed:0,
    lp:1,lightlyplayed:1,lightplayed:1,slightlyplayed:1,mp:2,moderatelyplayed:2,moderateplayed:2,
    hp:3,heavilyplayed:3,heavyplayed:3,d:4,dmg:4,damaged:4,damage:4
  };
  const put=(map,k,v)=>{
    if(!k)return;
    if(!map.has(k))map.set(k,[]);
    const list=map.get(k);if(!list.includes(v))list.push(v);
  };
  function catalog(){
    const sets=new Map(),ids=new Map(),cards=new Map(),names=new Map();
    for(const set of Stack.bySet.values()){
      const short=set.name.split(' · ').at(-1),id=set.id.replace(/^([a-z]+)0+(?=\d)/i,'$1');
      for(const alias of [set.name,short,set.code,set.id,id,id.replace('.','pt'),
        set.seriesName+' '+short,(set.code||'')+' '+short])put(sets,key(alias),set);
      for(const card of set.cards){
        ids.set(card.id.toLowerCase(),card);
        put(cards,set.id+':'+number(card.num.split('/')[0]),card);
        put(names,card.key,card);
      }
    }
    return {sets,ids,cards,names};
  }
  let index;
  function setMatches(value){
    if(!value)return [];
    const clean=value.replace(/\b(?:japanese|english|traditional chinese|simplified chinese)\b/ig,'')
      .replace(/\s*[\[(](?:shadowless|unlimited|1st edition|jp|en|jpn)[\])]/ig,'').trim();
    const stripped=clean.replace(/^(?:pok[eé]mon\s*[-:]\s*)?(?:sv|swsh|sm|xy|bw|me|ex)(?:\d+(?:\.\d+)?[a-z]?)?\s*[-:]\s*/i,'');
    for(const candidate of [value,clean,stripped,stripped.replace(/^(?:scarlet\s*(?:&|and)\s*violet|sword\s*(?:&|and)\s*shield|sun\s*(?:&|and)\s*moon)\s*[-:]?\s*/i,'')]){
      const list=index.sets.get(key(candidate));if(list)return list;
    }
    return [];
  }

  // Use the printed number and set together. A translated illustration or
  // a matching name alone is only a suggestion.
  function identify(r,defaultLang){
    const region=r.language||[r.game,r.set,r.name].join(' ').match(/\b(?:english|japanese|japan|simplified chinese|traditional chinese|chinese|jpn|jp|zh-cn|zh-tw)\b/i)?.[0]||defaultLang;
    const lang=Object.hasOwn(languages,key(region))?languages[key(region)]:null;
    const compatible=c=>!lang||(c.language||'en')===lang;
    const direct=index.ids.get(r.id.toLowerCase());
    const encoded=r.id.match(/^(.+?)[_:./#-]+([a-z]{0,6}\d{1,4}[a-z]?)(?:\s*\/\s*\d+)?$/i);
    const fromName=r.name.match(/(?:\s+[-–]\s*|\s+#|\s+\()([a-z]{0,6}\d{1,4}[a-z]?(?:\/[a-z]*\d+)?)(?:\)|\s|$)/i);
    const printed=(r.num||fromName?.[1]||(!direct&&encoded?.[2])||'').replace(/^#\s*/,'');
    const [num,total]=printed.split(/\s*\/\s*/).map(number);
    const rawName=r.name.replace(/\s+(?:[-–]\s*|#|\()([a-z]{0,6}\d{1,4}[a-z]?(?:\/[a-z]*\d+)?)(?:\)|\s|$).*$/i,'')
      .replace(/\s*\([^()]*\)\s*$/,'').trim();
    const names=[key(r.name),key(rawName)].filter(Boolean);
    const listed=setMatches(r.set),coded=setMatches(r.code),derived=!direct&&encoded?setMatches(encoded[1]):[];
    const hints=[listed,coded,derived].filter(a=>a.length);
    let sets=hints[0]||[];
    const allowed=set=>compatible(set)&&hints.every(list=>list.includes(set));
    const matchesName=c=>!names.length||names.includes(c.key);
    const matchesNum=c=>!num||number(c.num.split('/')[0])===num;
    const matchesTotal=c=>!total||!c.set.official||number(c.num.split('/')[1]||c.den||c.set.official)===total;
    let problem='';
    if(region&&!lang)problem='Check the language';
    else if(r.set&&!listed.length||r.code&&!coded.length)problem='Check the set';
    else if(hints.length>1&&!sets.some(allowed))problem='Set or language conflict';
    let hits=[];
    if(direct){
      hits=[direct];
      if(!allowed(direct.set)||!matchesNum(direct))problem='Card ID conflicts with the set or number';
    }else if(sets.length){
      sets=sets.filter(allowed);
      hits=sets.flatMap(set=>num?index.cards.get(set.id+':'+num)||[]:names.length?set.cards.filter(matchesName):[]);
    }else{
      hits=[...new Set(names.flatMap(k=>index.names.get(k)||[]))].filter(c=>compatible(c)&&matchesNum(c));
      problem||='Confirm the set';
    }
    if(hits.length>1&&names.length&&hits.some(matchesName))hits=hits.filter(matchesName);
    if(hits.length>1&&total&&hits.some(matchesTotal))hits=hits.filter(matchesTotal);
    if(!hits.length)return {reason:problem||'No exact match'};
    if(hits.length>1)return {reason:problem||'Several possible cards',choices:hits.slice(0,30).map(c=>c.id)};
    const c=hits[0];
    if(!matchesName(c)||!matchesTotal(c))problem||='Check the name or number';
    if(!direct&&!num&&!names.length)problem||='Check the card number';
    return {id:c.id,reason:problem};
  }
  const common={normal:['n','normal','regular','nonfoil','nonholo','nonholofoil','standard','standardprint','unlimited','base'],
    holofoil:['h','holo','holofoil','foil','holorare','rareholo','holographic','unlimitedholofoil','unlimitedholo'],
    'reverse-holofoil':['r','rh','reverse','reverseholo','reversefoil','reverseholofoil','reverseholographic']};
  function finish(c,r,options){
    const pairs=Object.entries(options),find=fn=>{
      const matches=pairs.filter(([v,o])=>fn(key(v),key(o.title)));
      if(matches.length===1)return matches[0][0];
    };
    const edition=key(r.edition);
    const special=[r.finish,r.edition,r.set.match(/\b(?:shadowless|1st edition)\b/i)?.[0],
      r.name.match(/\b(?:master ball|pok[eé] ball|reverse holo(?:foil)?|1st edition|shadowless|tinsel holo(?:foil)?|set logo stamp)\b/i)?.[0]].filter(Boolean);
    const text=key(special.join(' ')),base=key(r.finish);
    if(/1stedition|firstedition|^1st$/.test(text))return find((v,t)=>/1stedition/.test(v+t));
    if(text.includes('shadowless'))return find((v,t)=>t.includes('shadowless')&&!t.includes('1stedition'));
    if(edition&&!['unlimited','standard','regular'].includes(edition))return;
    for(const kind of ['masterball','pokeball','tinsel','setlogo','cosmos']){
      if(text.includes(kind))return find((v,t)=>(v+t).includes(kind));
    }
    if(!base||['na','unspecified','auto','unknown'].includes(base)){
      if(c.language)return Regional.defaultVariant(c);
      return ['normal','unlimited','holofoil','unlimited-holofoil'].find(v=>options[v])||(pairs.length===1?pairs[0][0]:undefined);
    }
    const exact=find((v,t)=>v===base||t===base);
    if(exact)return exact;
    for(const [v,aliases] of Object.entries(common)){
      if(!aliases.includes(base))continue;
      if(options[v])return v;
      if(v==='normal'&&options.standard)return 'standard';
      return Object.keys(options).find(k=>Prints.alias(k)===v);
    }
  }
  function variants(c,quote){
    return c.language?Regional.options(c):Binder.variants(c.id,quote?.(c.id)||c.snapshot);
  }
  function review(table,map=table.map,defaultLang='',quote){
    if(!['name','id','num'].some(k=>map[k]>=0))throw Error('Choose a column for the card name, ID or number.');
    const used=Object.values(map).filter(v=>v>=0);
    if(new Set(used).size!==used.length)throw Error('Use each column only once.');
    index??=catalog();
    return table.records.map((cells,i)=>{
      const r={};
      for(const k of Object.keys(fields))r[k]=cells[map[k]]||'';
      const row={source:r,line:i+2,qty:map.qty<0?1:/^\d+(?:\.0+)?$/.test(r.qty)?Number(r.qty):NaN};
      const skip=reason=>({...row,status:'skip',reason});
      if(cells.length!==table.headers.length)return skip('Column count differs from the header');
      if(row.qty===0)return skip('Zero copies');
      if(/^(?:1|x|yes|true|y|watchlist|wishlist)$/i.test(r.wish))return skip('Watchlist');
      if(r.game&&!/pok[eé]mon|ポケモン|宝可梦|寶可夢|^pkmn$/i.test(r.game))return skip('Other game');
      if(/\b(?:booster (?:pack|box|bundle)|elite trainer box|sealed product|blister pack|display box|theme deck)\b/i.test(r.name))return skip('Sealed product');
      const match=identify(r,defaultLang);
      const c=Stack.byID.get(match.id);
      const grade=r.grade&&!/^(?:0|none|no|n\/a|raw|ungraded|false|not graded|-)$/i.test(r.grade);
      const condition=!r.condition?Stack.conditions[0]:Stack.conditions[conditions[key(r.condition)]];
      const options=c?variants(c,quote):{};
      const variant=c?finish(c,r,options):null;
      const reason=match.reason||(!Number.isSafeInteger(row.qty)||row.qty<1||row.qty>Binder.maxQty?'Check quantity':
        grade?'Grading cannot be saved':!condition?'Check condition':!variant?'Check variant':'');
      return {...row,...match,variant,title:options[variant]?.title,condition,reason,status:reason?'review':'ready'};
    });
  }
  // Group the incoming file first. The default is idempotent even if a
  // printing appears in several folders or on multiple input rows.
  function plan(rows,existing,addAll=false,group=''){
    const before=new Map(existing.map(e=>[Stack.keyOf(e),e]));
    const changes=new Map(),lines={ready:[],review:[],skip:[]};
    for(const row of rows){
      if(group&&row.source.group!==group)continue;
      lines[row.status].push(row);
      if(row.status!=='ready')continue;
      const k=Stack.keyOf(row);
      if(!changes.has(k))changes.set(k,{id:row.id,condition:row.condition,variant:row.variant,title:row.title,qty:0});
      changes.get(k).qty+=row.qty;
    }
    let added=0,overlap=0,invalid=false;
    const now=Date.now();
    for(const [k,row] of changes){
      const prior=before.get(k),owned=prior?.qty||0;
      overlap+=Math.min(owned,row.qty);
      row.qty=addAll?owned+row.qty:Math.max(owned,row.qty);
      if(!Number.isSafeInteger(row.qty)||row.qty>Binder.maxQty)invalid=true;
      if(row.qty===owned){changes.delete(k);continue;}
      row.added=prior?.added||now;
      added+=row.qty-owned;
    }
    const entries=[...changes.values(),...existing.filter(e=>!changes.has(Stack.keyOf(e)))];
    return {changes,added,overlap,invalid,entries,lines};
  }
  function profileLink(link){
    let url;
    try{url=new URL(link.trim());}catch{return null;}
    if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
    const rare=['rarecandy.com','www.rarecandy.com'].includes(url.hostname);
    const collectr=url.hostname==='app.getcollectr.com';
    if(!rare&&!collectr)return null;
    if(collectr){
      const id=url.pathname.match(/^\/showcase\/profile\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/?$/i);
      if(id)return {username:id[1].toLowerCase(),source:'collectr',byId:true};
    }
    const path=rare?/^\/profile\/([a-z0-9_][a-z0-9_.-]{0,63})\/?$/i:
      /^\/showcase\/profile\/(?:@|%40)([a-z0-9_][a-z0-9_.-]{0,63})\/?$/i;
    const username=url.pathname.match(path)?.[1];
    return username?{username,source:rare?'rarecandy':'collectr'}:null;
  }
  async function profile({username,source,byId},read,progress=()=>true){
    const showcase=source==='collectr';
    const seen=new Set(),products=new Set(),records=[];
    let total,loaded=0,cursor=null,handle=username;
    const changed='The public list changed or was incomplete. Try the preview again.';
    do{
      const page=await read(username,cursor,source,byId);
      if(!page?.username||page.username.toLowerCase()!==username.toLowerCase()||
        !Number.isSafeInteger(page.count)||!Array.isArray(page.rows)||page.rows.length>page.count)throw Error(changed);
      if(showcase&&byId){
        if(typeof page.handle!=='string'||!page.handle)throw Error(changed);
        handle=page.handle;
      }
      total??=page.total;
      if(total>60000)throw Error('This collection is too large for a single import.');
      loaded+=page.count;
      cursor=page.cursor;
      if(total!==page.total||loaded>total||seen.has(cursor)||cursor&&!page.count)throw Error(changed);
      seen.add(cursor);
      for(const [id,set,num,name,qty,language,...details] of page.rows){
        if(!showcase&&products.has(id))throw Error(changed);
        products.add(id);
        records.push([set,num,name,String(qty),language,...details]);
      }
      if(!progress(loaded,total))return null;
    }while(cursor);
    if(loaded!==total)throw Error(changed);
    if(!records.length)throw Error('No owned Pokémon singles are visible on this public profile.');
    const headers=['Set','Card Number','Name','Quantity','Language'];
    if(showcase)headers.push('Variant','Condition','Grade','Game');
    return {headers,records,map:columns(headers).map,source:showcase?'Collectr':'Rare Candy',handle,excluded:loaded-records.length};
  }
  return {parse,decode,review,variants,plan,fields,limit,profileLink,profile};
})();
