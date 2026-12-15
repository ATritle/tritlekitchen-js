import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../greninja/binder-zipper.js',import.meta.url),'utf8');
function fixture(){
 const frames=[],scope={window:{},performance:{now:()=>0},requestAnimationFrame:callback=>frames.push(callback)};
 vm.runInNewContext(source,scope);
 const pull={style:{}},openMask={style:{}};
 const route={getTotalLength:()=>100,getPointAtLength:distance=>({x:65,y:1305-1277*distance/100})};
 return {motion:scope.window.GreninjaZipper.create({route,openMask,pull}),pull,openMask,frames};
}
test('reduced motion reaches each requested endpoint without scheduling animation frames',async()=>{
 const {motion,pull,openMask,frames}=fixture();
 await motion.travel(0,1,{reduced:true});assert.equal(frames.length,0);assert.ok(Math.abs(parseFloat(pull.style.top)-2.1)<.001);assert.equal(openMask.style.strokeDashoffset,'0');
 await motion.travel(1,0,{reduced:true});assert.equal(frames.length,0);assert.ok(Math.abs(parseFloat(pull.style.top)-97.875)<.001);assert.equal(openMask.style.strokeDashoffset,'100');
});
test('zip travel finishes only at the endpoint and reverses the teeth reveal when closing',async()=>{
 const {motion,pull,openMask,frames}=fixture();let finished=false;
 const opening=motion.travel(0,1).then(()=>finished=true);
 frames.shift()(700);await Promise.resolve();assert.equal(finished,false);assert.equal(openMask.style.strokeDashoffset,'50');
 frames.shift()(1400);await opening;assert.equal(finished,true);assert.equal(openMask.style.strokeDashoffset,'0');
 const closing=motion.travel(1,0);frames.shift()(700);assert.equal(openMask.style.strokeDashoffset,'50');frames.shift()(1400);await closing;
 assert.equal(openMask.style.strokeDashoffset,'100');assert.ok(Math.abs(parseFloat(pull.style.top)-97.875)<.001);
});
