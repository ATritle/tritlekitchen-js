import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export function timestamp(value){const date=new Date(String(value).trim().replace(/([+-]\d{2})(\d{2})$/,'$1:$2'));if(!Number.isFinite(date.getTime()))throw new Error('Invalid source update timestamp');return date.toISOString()}
export function collectPrices(items,groups,asOf){return Object.fromEntries(items.map(item=>{const rows=groups.get(item.groupId);if(!Array.isArray(rows))throw new Error(`Missing price group ${item.groupId}`);const row=rows.find(r=>r.productId===item.productId&&r.subTypeName===item.subTypeName);const amount=row?.marketPrice;const marketPrice=typeof amount==='number'&&Number.isFinite(amount)&&amount>=0?amount:null;return [`${item.productId}|${item.subTypeName}`,{productId:item.productId,subTypeName:item.subTypeName,marketPrice,lowPrice:typeof row?.lowPrice==='number'?row.lowPrice:null,asOf}]}))}
export async function sync(directory='greninja'){
 const headers={'User-Agent':'TritleKitchen-Greninja/1.0 (+https://www.tritlekitchen.com/greninja/)','Accept':'application/json'};
 async function request(url){const response=await fetch(url,{headers,signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error(`Price source returned HTTP ${response.status}`);return response}
 const filename=path.resolve(directory,'prices.json');
 const config=JSON.parse(await fs.readFile(path.resolve(directory,'pricing-config.json'),'utf8'));
 const sourceUpdatedAt=timestamp(await(await request('https://tcgcsv.com/last-updated.txt')).text());
 let old;try{old=JSON.parse(await fs.readFile(filename,'utf8'))}catch{}
 const keys=config.items.map(i=>`${i.productId}|${i.subTypeName}`);
 if(old?.sourceUpdatedAt===sourceUpdatedAt&&keys.every(k=>Object.hasOwn(old.prices||{},k))){console.log(JSON.stringify({changed:false,sourceUpdatedAt,reason:'Source has not changed'}));return {changed:false}}
 const groups=new Map();
 for(const groupId of new Set(config.items.map(i=>i.groupId))){await new Promise(resolve=>setTimeout(resolve,120));const response=await request(`https://tcgcsv.com/tcgplayer/${config.categoryId}/${groupId}/prices`);const data=await response.json();if(data.success!==true||!Array.isArray(data.results))throw new Error(`Invalid response for group ${groupId}`);groups.set(groupId,data.results)}
 const prices=collectPrices(config.items,groups,sourceUpdatedAt);
 const available=Object.values(prices).filter(p=>p.marketPrice!==null).length;
 if(available<Math.floor(keys.length*.8))throw new Error('Unexpected loss of price coverage; keeping the last successful file');
 const result={schemaVersion:1,currency:'USD',provider:'TCGCSV',source:'TCGplayer Market Price',sourceUrl:'https://tcgcsv.com/',sourceUpdatedAt,fetchedAt:new Date().toISOString(),prices};
 // Write only after every requested group has succeeded. A failed run preserves the last good snapshot.
 const temp=filename+'.tmp';await fs.writeFile(temp,JSON.stringify(result,null,2)+'\n');await fs.rename(temp,filename);
 console.log(JSON.stringify({changed:true,sourceUpdatedAt,available,unavailable:keys.length-available}));return {changed:true}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){sync(process.argv[2]||'greninja').catch(error=>{console.error(error.message);process.exitCode=1})}
