(function(root){
 'use strict';
 // Release-era order. Finishes stay beside their original card; promos are
 // interleaved with the expansions, rather than dated to their promo series.
 const order=[85903,'85903:holo',85902,'85902:reverse',141248,96382,96387,'art-academy-ashley',
  111547,'111547:reverse',123469,111548,111531,118871,126210,165673,165674,165675,
  186013,185250,188405,189217,'189217:reverse',189309,189310,189312,197797,
  248887,248888,248889,248890,248731,253223,272246,485845,518878,
  550150,550242,550258,562018,567267,704879,693515,693491,693516,693517,693518,
  713268,696676,716230,712954,716162,'mep120-game-on'];
 function createLayout(cards){
  const rank=new Map(order.map((id,i)=>[String(id),i]));
  const entries=cards.map((card,i)=>({card,rank:rank.get(String(card.id))??order.length+i}))
   .sort((a,b)=>a.rank-b.rank).map(({card},i)=>({card,slot:i+1,page:Math.floor(i/9)+1,pocket:i%9+1}));
  const byId=new Map(entries.map(entry=>[String(entry.card.id),entry]));
  const pageCount=Math.max(2,Math.ceil(entries.length/18)*2);
  return {entries,pageCount,locate:id=>byId.get(String(id)),page:number=>Array.from({length:9},(_,i)=>entries[(number-1)*9+i]||null)};
 }
 function restoreOwned(saved,cards){
  const byId=new Map(cards.map(c=>[String(c.id),c.id]));
  return new Set((Array.isArray(saved)?saved:[]).filter(id=>byId.has(String(id))).map(id=>byId.get(String(id))));
 }
 root.GreninjaBinder={createLayout,restoreOwned};
})(typeof window!=='undefined'?window:globalThis);
