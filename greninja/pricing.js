(function(root){
 'use strict';
 function quote(item,feed,now=Date.now()){
  if(!feed){return {value:item.price??null,asOf:item.snapshotAt||'2026-12-14T00:00:00.000Z',saved:true,stale:true,missing:item.price==null}}
  const row=feed.prices?.[item.pricingKey];
  const amount=row?.marketPrice;
  const value=typeof amount==='number'&&Number.isFinite(amount)&&amount>=0?amount:null;
  const asOf=row?.asOf||feed.sourceUpdatedAt;
  const time=Date.parse(asOf);
  return {value,asOf,saved:false,stale:!Number.isFinite(time)||now-time>48*60*60*1000,missing:value===null};
 }
 function valid(feed){return feed?.schemaVersion===1&&feed.currency==='USD'&&Number.isFinite(Date.parse(feed.sourceUpdatedAt))&&feed.prices&&typeof feed.prices==='object'}
 root.GreninjaPricing={quote,valid};
})(typeof window!=='undefined'?window:globalThis);
