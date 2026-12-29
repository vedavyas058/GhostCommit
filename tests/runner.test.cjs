const {test}=require('node:test')
const assert=require('node:assert/strict')
const {gzipSync}=require('node:zlib')
const {Readable}=require('node:stream')
const tar=require('tar-stream')
const {buildSync}=require('esbuild')
const {unpack,overlay,fileId,search}=require('../runner/archive.cjs')
const {plan,scrub,execute}=require('../runner/machine.cjs')
const route=require('../runner/route.cjs')

function map(obj){
 return new Map(Object.entries(obj).map(([path,source])=>[path,{path,mode:0o644,content:Buffer.from(source)}]))
}
const fixture=()=>map({'package.json':'{"scripts":{"test":"node --test"}}','src/cart.js':'const size=1','src/policy.py':'pass','src/check_policy.py':'assert True'})
const patch=files=>[{path:'src/cart.js',sha:fileId(files.get('src/cart.js').content),after:'const size=2'}]
const code=buildSync({entryPoints:['hosted/verification.ts'],format:'esm',platform:'node',bundle:true,write:false}).outputFiles[0].text
const verification=import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const change=after=>[{file:{path:'src/cart.js',sha:'1'.repeat(40)},after}]
const report=state=>({state,steps:[{stage:'test',command:'npm test',ok:state==='passed',log:'Error src/cart.js:1'}]})
test('archive search finds a symbol beyond file 2500 and skips likely secrets',()=>{
 const files=new Map()
 for(let i=0;i<12000;i++){
  const path='src/modules/'+i+'.js'
  files.set(path,{path,content:Buffer.from('export const n'+i+'=1')})
 }
 files.set('src/end.js',{path:'src/end.js',content:Buffer.from('function applyDiscount(){}')})
 files.set('config.ts',{path:'config.ts',content:Buffer.from('function applyDiscount(){} // ghu_'+'y'.repeat(40))})
 const found=search(files,'Fix applyDiscount')
 assert.equal(found.scanned,12001)
 assert.equal(found.paths.length,60)
 assert.equal(found.paths[0],'src/end.js')
 assert.ok(!found.paths.includes('config.ts'))
})
test('archive parser filters secret filenames and rejects traversal or links',async()=>{
 async function data(entries){
  const t=tar.pack(),chunks=[]
  for(const entry of entries)t.entry({name:'root/'+entry.name,...entry.options},entry.options?'':'data')
  t.finalize()
  for await(const c of t)chunks.push(c)
  return unpack(Readable.from([gzipSync(Buffer.concat(chunks))]))
 }
 const files=await data([{name:'.env.local'},{name:'nested/.npmrc'},{name:'app.py'}])
 assert.deepEqual([...files.keys()],['app.py'])
 await assert.rejects(data([{name:'../escape.js'}]))
 await assert.rejects(data([{name:'sym',options:{type:'symlink',linkname:'/tmp'}}]))
})
test('patch must match the base blob and cannot overwrite or create an unsafe path',()=>{
 const files=fixture(),[valid]=patch(files)
 for(const c of [{...valid,sha:''},{...valid,path:'../app.js'},{...valid,path:'.env',sha:''},{...valid,after:'ghu_'+'x'.repeat(40)}])
  assert.throws(()=>overlay(files,[c]))
 overlay(files,[valid])
 assert.equal(files.get(valid.path).content.toString(),valid.after)
})
test('test discovery supports root npm, workspace, Python and retained targeted checks',()=>{
 assert.equal(plan(fixture(),[],['src/policy.py']).tests.length,2)
 const mixed=fixture()
 mixed.set('tests/test_api.py',{path:'tests/test_api.py',content:Buffer.from('import unittest')})
 assert.match(plan(mixed,[]).coverage,/1 Python test files/)
 assert.equal(plan(mixed,[{path:'src/api.py'}]).tests.length,3)
 const py=map({'tests/test_api.py':'import unittest'})
 assert.deepEqual(plan(py,[]).tests[0].args.slice(0,3),['-m','unittest','discover'])
 assert.ok(plan(map({'test_api.py':'def test_one(): pass'}),[]).tests[0].args.includes('pytest'))
 const ws=map({'package.json':'{"workspaces":["packages/*"]}','package-lock.json':'{"packages":{}}','packages/a/package.json':'{"scripts":{"test":"node --test"}}'})
 assert.ok(plan(ws,[]).tests[0].args.includes('--workspaces'))
 assert.throws(()=>plan(map({'README.md':'text'}),[]),/No supported/)
})
test('sandbox blocks egress before code upload, destroys on failure, and redacts output',async()=>{
 let denied=false,stopped=0
 const files=fixture()
 files.set('package-lock.json',{path:'package-lock.json',content:Buffer.from('{"packages":{}}')})
 files.set('package.json',{path:'package.json',content:Buffer.from('{"scripts":{"test":"node --test"},"dependencies":{}}')})
 const sandbox={
  mkDir:async()=>{},
  writeFiles:async rows=>{for(const f of rows){assert.ok(f.path.startsWith('/vercel/sandbox/'));if(!denied)assert.match(f.path,/package(-lock)?\.json$/)}},
  runCommand:async o=>{
   assert.equal(o.cmd,'timeout')
   if(o.args.includes('test')){
    assert.ok(denied);o.stdout.write('FAIL login token=superprivate\n');return {exitCode:1}
   }
   return {exitCode:0}
  },
  update:async opts=>{denied=opts.networkPolicy==='deny-all'},
  stop:async()=>{stopped++}
 }
 const run=await execute(files,[],async opts=>{assert.equal(opts.persistent,false);assert.equal(opts.resources.vcpus,1);return sandbox})
 assert.equal(run.state,'failed');assert.equal(stopped,1)
 assert.ok(!JSON.stringify(run).includes('superprivate'))
 assert.equal(scrub('ghu_'+'f'.repeat(40)),'[redacted]')
 await assert.rejects(execute(fixture(),[],async()=>({...sandbox,writeFiles:async()=>{throw Error('upload failed')}})))
 assert.equal(stopped,2)
})
test('server endpoint rejects foreign origins and unverified tokens before archive access',async()=>{
 const handler=route(()=>assert.fail(),()=>assert.fail())
 const res={setHeader(){},end(){}}
 const headers={host:'ghostcommit.vercel.app',origin:'https://other.example','content-type':'application/json'}
 await handler({method:'POST',headers},res);assert.equal(res.statusCode,403)
 headers.origin='https://ghostcommit.vercel.app'
 await handler({method:'POST',headers},res);assert.equal(res.statusCode,401)
})
test('retry stops after two repairs, repeated patches, mismatched suites and setup errors',async()=>{
 const {cycle}=await verification
 async function scenario(states,fix){
  let status,n=0
  await cycle(change('one'),async()=>states[n++],fix,(items,s)=>{status=s},new AbortController().signal)
  return {n,status}
 }
 const failed=report('failed'),passed=report('passed')
 const unique=async(_,r,n)=>change('repair '+n)
 const success=await scenario([failed,passed],unique)
 assert.equal(success.status.passed,true);assert.equal(success.n,2)
 const limit=await scenario([failed,failed,failed],unique)
 assert.equal(limit.status.passed,false);assert.equal(limit.n,3)
 assert.match((await scenario([failed],async items=>items)).status.reason,/repeated/)
 assert.equal((await scenario([report('blocked')],unique)).n,1)
 assert.equal((await scenario([failed,{state:'passed',steps:[]}],unique)).status.passed,false)
})
test('automatic repair excludes tests even when they dominate a failure trace',async()=>{
 const {failureTarget}=await verification
 const p={files:[{path:'tests/cart.test.js'},{path:'src/cart.js'}]}
 const r=report('failed')
 r.steps[0].log='tests/cart.test.js:11 AssertionError'
 assert.equal(failureTarget(p,change('x'),r,'').entry.path,'src/cart.js')
 assert.throws(()=>failureTarget({files:[p.files[0]]},[],r,''))
})
test('a repaired Python function keeps the existing module description',async()=>{
 const {preserveHeader}=await verification
 const header='"""Ticket pricing."""\n\n'
 const old=header+'def price(): return 5\n',after='def price(): return 6\n'
 assert.equal(preserveHeader('prices.py',old,after),header+after)
 assert.equal(preserveHeader('prices.py',old,header+after),header+after)
})
