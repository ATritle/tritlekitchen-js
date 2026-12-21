import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {collectPrices} from './update-ludicolo-prices.mjs';
const read=name=>fs.readFileSync(new URL('../ludicolo/'+name,import.meta.url),'utf8');
const scope={window:{}};for(const name of ['cards-data.js','binder.js','pricing.js','sources.js'])vm.runInNewContext(read(name),scope);
const {CARDS:cards,LudicoloBinder:binder,LudicoloPricing:pricing,LudicoloSources:sources}=scope.window;
const config=JSON.parse(read('pricing-config.json')),feed=JSON.parse(read('prices.json')),layout=binder.createLayout(cards);
test('catalog keeps real foil identities and excludes stray catalog rows',()=>{
 assert.equal(cards.length,31);assert.equal(cards.filter(c=>c.printing==='Reverse Holofoil').length,14);
 assert.equal(new Set(cards.map(c=>c.productId)).size,17);
 assert.equal(new Set(cards.map(c=>String(c.id))).size,cards.length);
 assert.equal(cards.some(c=>c.productId===86897&&c.printing==='Normal'),false);
 assert.equal(cards.filter(c=>c.productId===186003).length,1);
 assert.equal(cards.filter(c=>c.productId===662180).length,1);
 assert.equal(cards.find(c=>c.productId===623464).printing,'Holofoil');
 assert.equal(cards.find(c=>c.id===662179).printing,'Normal');
});
test('all pages and collector links have exact, current price keys',()=>{
 const all=cards.flatMap(c=>[c,...c.variants]);assert.equal(all.length,33);
 assert.equal(config.items.length,33);assert.equal(new Set(config.items.map(i=>i.productId+'|'+i.subTypeName)).size,33);
 assert.equal(Object.keys(feed.prices).length,33);assert.ok(pricing.valid(feed));
 for(const c of all){assert.ok(Object.hasOwn(feed.prices,c.pricingKey),c.pricingKey);assert.equal(pricing.quote(c,feed).missing,false);assert.ok(sources.get(c),'Product source missing: '+c.id)}
 const rows=collectPrices([{productId:86897,groupId:1404,subTypeName:'Reverse Holofoil'}],new Map([[1404,[{productId:86897,subTypeName:'Holofoil',marketPrice:20}]]]),feed.sourceUpdatedAt);
 assert.equal(rows['86897|Reverse Holofoil'].marketPrice,null);
});
test('four chronological binder faces reserve all 31 pockets independent of ownership',()=>{
 assert.equal(layout.pageCount,4);assert.equal(layout.locate(86895).slot,1);
 assert.equal(layout.locate(86896).slot,3);assert.equal(layout.locate(86897).slot,4);
 assert.equal(layout.locate(662180).page,4);assert.equal(layout.locate(662180).pocket,4);
 assert.equal(layout.page(4).filter(Boolean).length,4);
 for(const c of cards.filter(c=>c.printing==='Reverse Holofoil'))assert.equal(layout.locate(c.id).slot,layout.locate(c.productId).slot+1);
 const owned=binder.restoreOwned(['662180','86895:reverse','85903'],cards);assert.equal(owned.size,2);assert.ok(owned.has(662180));assert.ok(owned.has('86895:reverse'));assert.equal(layout.locate(662180).slot,31);
});
test('collector variants link to their own products and proper original sources',()=>{
 const championship=cards.find(c=>c.id===86897).variants[0],prize=cards.find(c=>c.id===246834).variants[0];
 assert.equal(championship.pricingKey,'477549|Normal');assert.equal(prize.pricingKey,'489321|Normal');
 assert.match(sources.get(championship).origin,/King of the West/);assert.equal(sources.get(prize).type,'event');
 assert.equal(sources.get(prize).products[0].url,'https://www.tcgplayer.com/product/488324');
 assert.equal(sources.get(86896).type,'included');assert.equal(sources.get(86896).products[0].kind,'search');
});
test('finish photos exist locally and the unverified scan stays clearly labeled',()=>{
 const references=cards.filter(c=>c.finishPhoto);assert.equal(references.length,13);
 for(const c of references){assert.ok(fs.statSync(new URL('../ludicolo/'+c.image,import.meta.url)).size>3000);assert.match(c.imageSource,/pokumon/)}
 const shared=cards.find(c=>c.id==='86902:reverse');assert.equal(shared.sharedScan,true);assert.equal(shared.finishPhoto,false);
 assert.match(read('app.js'),/SHARED CATALOG ART/);assert.match(read('index.html'),/Crystal Guardians reverse/);
});
test('Ludicolo owns a distinct route and storage namespace, with animations enabled',()=>{
 assert.match(read('app.js'),/localStorage.getItem\('ludicolo.collection.v1'/);assert.match(read('app.js'),/localStorage.setItem\('ludicolo.collection.v1'/);
 assert.match(read('app.js'),/let motion = true/);assert.doesNotMatch(read('app.js'),/greninja|550258/i);
 assert.match(read('index.html'),/<base href="\/ludicolo\/">/);assert.match(read('index.html'),/www.tritlekitchen.com\/ludicolo\//);
 assert.match(read('binder-view.js'),/binder-turn-face back/);assert.match(read('binder-view.js'),/rotateY/);
});
