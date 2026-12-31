'use strict';
// These catalogs share collection IDs and storage with Stack. Their names and
// numbers must never participate in English artwork or OCR ranking.
globalThis.Regional=(()=>{
  const sets=[],cards=[],byCode=new Map();
  const labels={ja:'JP','zh-cn':'简中','zh-tw':'繁中'};
  const key=(language,code)=>language+'-'+code.toUpperCase().replaceAll('+','PLUS');
  const lookup=(language,code)=>byCode.get(key(language,code));
  function add(language,rows,fx){
    for(const [code,name,total,list,releaseDate] of rows){
      const id=key(language,code);
      if(Stack.bySet.has(id))throw Error('Repeated catalog code '+id);
      const series=/^M\d/.test(code)?'me':/^(?:SV|CSV|151C|CBB)/i.test(code)?'sv':/^(?:SM|CSM)/i.test(code)?'sm':/^(?:S|CS)/i.test(code)?'swsh':/^BW/i.test(code)?'bw':/^(XY|CP)/i.test(code)?'xy':'misc';
      const title=SetReader.languages[language]+' · '+name;
      const set={id,code,language,name:title,order:sets.length,series,seriesName:SetReader.languages[language],official:total,releaseDate,logo:'',
        key:Stack.clean(title+' '+code+' '+labels[language]+' '+id),cards:[]};
      sets.push(set);Stack.bySet.set(id,set);byCode.set(id,set);
      for(const [num,local,art,den=total,listing] of list){
        const cid=id+'-'+num.replaceAll(' ','_');
        const digits=String(+num.split(' ').at(-1));
        const [path,dex]=art.split('|');
        const image=!art?'':art[0]==='#'?'https://tcgplayer-cdn.tcgplayer.com/product/'+art.slice(1)+'_400w.jpg':
          art[0]==='@'?'https://assets.tcgdex.net/'+language+'/'+art.slice(1)+'/high.webp':
          language==='ja'?'https://www.pokemon-card.com/assets/images/card_images/large/'+art:
          language==='zh-tw'?'https://asia.pokemon-card.com/tw/card-img/'+path:
          'https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/img/'+art+'.png';
        const card={id:cid,language,name:local,num,den,set,image,digits,key:Stack.clean(local).replaceAll(' ','')};
        if(dex){
          card.image='https://assets.tcgdex.net/'+language+'/'+dex+'/high.webp';
          card.backup=image;
        }else if(language==='zh-tw'&&listing?.[3]){
          card.backup='https://shoplineimg.com/6354be32d7b7b100301d7046/'+listing[3]+'/540x.png';
        }
        if(Stack.byID.has(cid)||!/^[a-zA-Z0-9_.-]+$/.test(cid))throw Error('Invalid card ID '+cid);
        Stack.byID.set(cid,card);cards.push(card);set.cards.push(card);
        if(!listing?.length)continue;
        const variants={};
        if(language==='ja'){
          for(const [variant,product,market,low,mid,updated] of listing){
            const title=({pokeball:'Poké Ball holofoil',masterball:'Master Ball holofoil'})[variant]||Stack.label(variant);
            variants[variant]={title,product,market,low,mid,updated,snapshot:true};
          }
        }else{
          const [amount,slug,updated]=listing;
          const tw=language==='zh-tw';
          variants.standard={title:'Standard print',ask:tw?Math.round(amount/fx[0]):amount,updated,
            store:tw?'Brave Soul':'Pakracards',hkd:tw?amount:null,rateDate:tw?fx[1]:null,
            link:(tw?'https://www.bravesoulcard.com/en/products/':'https://pakracards.com/products/')+slug};
        }
        card.snapshot={variants};
      }
      set.cards.sort((a,b)=>a.num.localeCompare(b.num,'en',{numeric:true}));
    }
  }
  function options(c){
    const variants=c.snapshot?.variants||{};
    if(c.language==='ja'&&Object.keys(variants).some(k=>!['pokeball','masterball'].includes(k)))return {...variants};
    return {standard:{title:'Standard print'},...variants,normal:{title:'Normal'},holofoil:{title:'Holofoil'},'reverse-holofoil':{title:'Reverse holofoil'}};
  }
  function defaultVariant(c){
    const v=options(c);
    return v.standard?'standard':Stack.preferred({variants:v});
  }
  function sold(c,variant){
    const printed=c.num+'/'+String(c.den).padStart(3,'0');
    const term=['Pokemon',SetReader.languages[c.language],c.set.code,printed,
      ({pokeball:'Poke Ball',masterball:'Master Ball',holofoil:'holo','reverse-holofoil':'reverse holo'})[variant]||'','-PSA -CGC -BGS'].filter(Boolean).join(' ');
    return 'https://www.ebay.com/sch/i.html?LH_Complete=1&LH_Sold=1&_nkw='+encodeURIComponent(term);
  }
  function pool(language){
    return language==='en'?Stack.all:language?cards.filter(c=>c.language===language):Stack.all.concat(cards);
  }
  return {add,sets,cards,labels,lookup,options,defaultVariant,sold,pool};
})();
