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
test('server routes complex public tasks to Gemini, rejects unmatched edits and retries with Qwen',async t=>{
 const {routed}=require('../cloud/models.cjs')
 const fakeKey='only-for-this-test'
 const prior=process.env.GEMINI_API_KEY
 process.env.GEMINI_API_KEY=fakeKey
 t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior})
 let google=0,local=0,bad=false
 t.mock.method(global,'fetch',async(url,options)=>{
  if(url.startsWith('https://api.github.com/'))return {ok:true,json:async()=>({app:{client_id:'client'},user:{id:41}})}
  assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\//)
  google++
  assert.equal(options.headers['x-goog-api-key'],fakeKey)
  assert.ok(!JSON.stringify(options).includes(token))
  assert.ok(!options.body.includes(fakeKey))
  const patch=bad?{...result,edits:[{...result.edits[0],old:'missing'}]}:result
  return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(patch)}]}}]})}
 })
 const handler=service(routed(async()=>{local++;return result}))
 const complex={...valid,request:'Fix OTP integration',allowGemini:true}
 const first=await send(handler,complex)
 assert.equal(first.data.provider,'gemini')
 assert.ok(!JSON.stringify(first.data).includes(fakeKey))
 assert.equal((await send(handler,{...complex,allowGemini:false})).data.provider,'qwen')
 assert.equal((await send(handler,{...valid,allowGemini:true,previousModel:'Qwen'})).data.provider,'gemini')
 assert.equal((await send(handler,{...complex,previousModel:'Gemini'})).data.provider,'qwen')
 bad=true
 assert.equal((await send(handler,complex)).data.provider,'qwen')
 delete process.env.GEMINI_API_KEY
 assert.equal((await send(handler,complex)).data.provider,'qwen')
 assert.equal(google,3);assert.equal(local,4)
})
test('inventory combines all installation pages and public owner projects without inventing permissions',async t=>{
 const bundled=buildSync({entryPoints:['hosted/api.ts'],platform:'node',format:'esm',bundle:true,write:false}).outputFiles[0].text
 const {github}=await import('data:text/javascript;base64,'+Buffer.from(bundled).toString('base64'))
 t.mock.method(global,'fetch',async url=>{
  const u=new URL(url),page=Number(u.searchParams.get('page'))
  const rows=Array.from({length:100},(_,i)=>({full_name:'tester/res'+i}))
  let body=[]
  if(u.pathname==='/user/installations')body={installations:[{id:1,account:{login:'tester'}},{id:2,account:{login:'team'}}]}
  if(u.pathname==='/user/installations/1/repositories')body={repositories:page===1?rows:[{full_name:'tester/extra'}]}
  if(u.pathname==='/user/installations/2/repositories')body={repositories:[{full_name:'team/second'}]}
  if(u.pathname==='/users/tester/repos')body=page===1?rows:[{full_name:'tester/election'}]
  return {ok:true,json:async()=>body}
 })
 const {names,connected}=await github(token).inventory('tester')
 assert.equal(names.length,103)
 assert.ok(connected.has('tester/extra')&&connected.has('team/second'))
 assert.ok(names.includes('tester/election')&&!connected.has('tester/election'))
})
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
