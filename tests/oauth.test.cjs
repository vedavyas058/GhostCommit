const test=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const auth=require('../api/github.js')
const host='ghostcommit.vercel.app'
const origin='https://'+host
process.env.GHOSTCOMMIT_ORIGIN=origin
process.env.GHOSTCOMMIT_GITHUB=JSON.stringify({client_id:'client',client_secret:'server-only',slug:'ghostcommit-workbench'})
async function run(method='GET',body={},headers={}){
 const output={headers:{},setHeader(name,value){this.headers[name]=value},end(x){this.data=JSON.parse(x)}}
 await auth({method,body,headers:{host,origin,'content-type':'application/json',...headers}},output)
 assert.ok(!JSON.stringify(output).includes('server-only'))
 return output
}
test('OAuth requires state and PKCE, keeps the secret server side and discards refresh tokens',async t=>{
 const first=await run()
 const address=new URL(first.headers.Location)
 assert.equal(address.origin,'https://github.com')
 assert.equal(address.searchParams.get('redirect_uri'),origin+'/')
 const cookie=first.headers['Set-Cookie']
 assert.match(cookie,/Secure; HttpOnly; SameSite=Lax/)
 const state=address.searchParams.get('state'),code='test-only-code'
 const fake=t.mock.method(global,'fetch',async(url,opts)=>{
  assert.equal(url,'https://github.com/login/oauth/access_token')
  const data=JSON.parse(opts.body)
  assert.equal(data.client_secret,'server-only')
  assert.equal(createHash('sha256').update(data.code_verifier).digest('base64url'),address.searchParams.get('code_challenge'))
  return {ok:true,json:async()=>({access_token:'test-only',refresh_token:'discard'})}
 })
 assert.equal((await run('POST',{state,code})).statusCode,400)
 assert.equal((await run('POST',{state:'z'.repeat(43),code},{cookie})).statusCode,400)
 assert.equal((await run('POST',{state,code},{cookie,origin:'https://other.example'})).statusCode,403)
 assert.equal((await run('GET',{},{host:'other.example'})).statusCode,403)
 assert.equal(fake.mock.callCount(),0)
 const res=await run('POST',{state,code},{cookie})
 assert.equal(res.statusCode,200)
 assert.equal(res.headers['Cache-Control'],'no-store, max-age=0')
 assert.match(res.headers['Set-Cookie'],/Max-Age=0/)
 assert.equal(res.data.token,'test-only')
 assert.ok(!JSON.stringify(res.data).includes('discard'))
})
test('sign-out revokes only a GitHub App user token',async t=>{
 const fake=t.mock.method(global,'fetch',async(url,opts)=>{
  assert.equal(opts.method,'DELETE')
  assert.equal(url,'https://api.github.com/applications/client/token')
  return {status:204}
 })
 assert.equal((await run('POST',{action:'logout',token:'not-a-user-token'})).statusCode,400)
 assert.equal((await run('POST',{action:'logout',token:'ghu_'+'x'.repeat(32)})).statusCode,200)
 assert.equal(fake.mock.callCount(),1)
})
