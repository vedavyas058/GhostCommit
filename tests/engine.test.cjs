const {test}=require('node:test');
const assert=require('node:assert/strict');
const {examine}=require('../scripts/analyze.cjs');
const {known}=require('../scripts/verify.cjs');
const fs=require('fs');

test('parse TypeScript symbols and local imports',()=>{
 const info=examine('App.tsx',"import Cart from './Cart'; export function App(){ return <Cart/> }",true);
 assert.deepEqual(info.errors,[]);assert.deepEqual(info.imports,['./Cart']);assert.deepEqual(info.symbols,[['App',1]]);
});
test('detect actual member expressions without rewriting strings',()=>{
 const info=examine('a.js','const s="x.lenght"; function size(a){return a.lenght}');
 assert.equal(info.issues.length,1);assert.equal(info.issues[0].replacement,'length');
});
test('detect NaN checks and off by one errors',()=>{
 const info=examine('a.js','for(let i=0;i<=arr.length;i++)if(arr[i]===NaN)break;');
 assert.equal(info.issues.length,2);
});
test('reject broken syntax',()=>assert.ok(examine('b.ts','const number: = 5;',true).errors.length));
test('browser only runs allowlisted sample scripts',()=>{
 const src=fs.readFileSync('sample/cart.js','utf8');
 assert.ok(known(src));assert.ok(!known(src+'\nalert(1);'));
});
