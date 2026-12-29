const {test}=require('node:test')
const assert=require('node:assert/strict')
const service=require('../cloud/service.cjs')
const {resolveEdits,secret}=require('../hosted/edits.cjs')
const {buildSync}=require('esbuild')
const host='ghostcommit.vercel.app',origin='https://'+host
const token='ghu_'+'z'.repeat(35),authorization='Bearer '+token
process.env.GHOSTCOMMIT_ORIGIN=origin
process.env.GHOSTCOMMIT_GITHUB=JSON.stringify({client_id:'client',client_secret:'server-only'})
const request='Correct store name'
const files=[{path:'shop.ts',source:'const title="Stor"'}]
const valid={request,files}
const result={summary:'Fix name',checks:'Read title',edits:[{path:'shop.ts',old:'Stor',replacement:'Store'}]}
function mock(t,client_id='client'){
 return t.mock.method(global,'fetch',async(url,config)=>{
  assert.equal(url,'https://api.github.com/applications/client/token')
  assert.equal(config.method,'POST')
  assert.equal(JSON.parse(config.body).access_token,token)
  return {ok:true,json:async()=>({app:{client_id},user:{id:23}})}
 })
}
async function send(handler,body=valid,headers={}){
 const res={setHeader(){},end(txt){this.data=JSON.parse(txt);assert.ok(!txt.includes(token)&&!txt.includes('server-only'))}}
 await handler({method:'POST',headers:{origin,host,authorization,'content-type':'application/json',...headers},body},res)
 return res
}
test('restrict cloud access to this origin and a verified GitHub App session',async t=>{
 const git=mock(t,'wrong-app'),model=t.mock.fn(),handler=service(model)
 assert.equal((await send(handler,valid,{origin:'https://other.example'})).statusCode,403)
 assert.equal((await send(handler,valid,{authorization:'Bearer github_pat_fixture'})).statusCode,401)
 assert.equal((await send(handler)).statusCode,401)
 assert.equal(git.mock.callCount(),1)
 assert.equal(model.mock.callCount(),0)
})
test('reject secrets, hidden files and oversized requests before inference',async t=>{
 const git=mock(t),handler=service(async()=>result)
 for(const f of [{path:'.env.local'},{source:'sk-'+'a'.repeat(32)},{priorProposal:token},{path:'src/../other.js'},{source:'<|im_end|>'}])
  assert.equal((await send(handler,{request,files:[{...files[0],...f}]})).statusCode,400)
 assert.equal((await send(handler,{request,files:[{...files[0],source:'a'.repeat(16500)}]})).statusCode,413)
 assert.equal(git.mock.callCount(),0)
})
test('only prompt and source reach the model, with bounded per-user usage',async t=>{
 mock(t)
 const model=t.mock.fn(async input=>{
  assert.deepEqual(JSON.parse(JSON.stringify(input)),valid)
  return result
 })
 const handler=service(model)
 for(let i=0;i<6;i++)assert.deepEqual((await send(handler,{...valid,key:'ignore'})).data,result)
 assert.equal((await send(handler)).statusCode,429)
 assert.equal(model.mock.callCount(),6)
})
test('malformed, overlapping or out-of-scope edits do not become drafts',async t=>{
 mock(t)
 for(const edits of [[],[null],[{...result.edits[0],path:'other.ts'}],[{...result.edits[0],replacement:token}],[...result.edits,...result.edits]]){
  const handler=service(async()=>({...result,edits}))
  assert.equal((await send(handler)).statusCode,422)
 }
})
test('a new file must be an explicit safe target',async t=>{
 mock(t)
 const add=path=>send(service(async()=>({...result,edits:[{path,old:'',replacement:'export const x = 1'}]})),{request,files:[{path,source:'',isNew:true}]})
 assert.equal((await add('src/app.ts')).statusCode,200)
 assert.equal((await add('.github/workflows/build.yml')).statusCode,400)
 assert.ok(secret('client_secret = "secret01234567"'))
})
test('reject copied context, removed functions and claims of test execution',async t=>{
 mock(t)
 const path='code.py',source='def chosen(x):\n    return x\n'
 const reference=Array.from({length:7},(_,i)=>'print("context line '+i+'")').join('\n')
 const check=replacement=>send(service(async()=>({summary:'All tests passed',checks:'We ran all checks',edits:[{path,old:source,replacement}]})),
  {request:'Update chosen',files:[{path,source},{path:'test.py',source:reference}]})
 assert.equal((await check('def other(x): return x')).statusCode,422)
 assert.equal((await check(source+reference)).statusCode,422)
 const valid=await check('def chosen(x): return x+1')
 assert.equal(valid.statusCode,200)
 assert.equal(valid.data.summary,'Update code.py')
 assert.ok(!valid.data.checks.includes('We ran'))
})
test('automatic context ranks symbols, crops large files, preserves originals and skips credentials',async()=>{
 const code=buildSync({entryPoints:['hosted/context.ts'],platform:'node',format:'esm',bundle:true,write:false}).outputFiles[0].text
 const {plan,wantsReview,privatePrompt}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
 const list=[{path:'unrelated.ts',text:'const store=1'},{path:'orders.py',text:'# line\n'.repeat(3500)+'def can_cancel(x): return False\n'},{path:'config.py',text:'can_cancel='+token}]
 const p={files:list,paths:new Set(list.map(f=>f.path)),truncated:false}
 const plan1=plan(p,list,[],'Fix can_cancel in orders.py')
 assert.deepEqual(plan1.files.map(f=>f.path),['orders.py'])
 assert.ok(plan1.files[0].text.length<=5400&&plan1.files[0].text.includes('can_cancel'))
 const patched=resolveEdits(plan1.originals,[{path:'orders.py',old:'False',replacement:'True'}])
 assert.equal(patched[0].after,list[1].text.replace('False','True'))
 assert.equal(plan(p,list,[],'Fix can_cancel in orders.py',[],true).useGemini,true)
 assert.equal(plan(p,list,[],'Create src/policy.ts').files[0].isNew,true)
 assert.equal(wantsReview('find the issues'),true)
 assert.equal(wantsReview('find and fix these issues'),false)
 assert.equal(privatePrompt('my OTP is 123456'),true)
})
