(function(root){
 'use strict';
 // Release-era order. Finishes stay beside their original card; promos are
 // interleaved with the expansions, rather than dated to their promo series.
 const order=[86895,"86895:reverse",86896,86897,"86897:reverse",86898,"86898:reverse",86902,"86902:reverse",86899,"86899:reverse",86900,"86900:reverse",86901,"86901:reverse",95896,"95896:reverse",95929,"95929:reverse",170855,"170855:reverse",186003,213079,"213079:reverse",246834,"246834:reverse",623464,"623464:reverse",662179,"662179:reverse",662180];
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
 root.LudicoloBinder={createLayout,restoreOwned};
})(typeof window!=='undefined'?window:globalThis);
