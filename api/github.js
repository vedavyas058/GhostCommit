// Vercel Node function. Only exchange the short-lived code or revoke this app's token.
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto')
const cookie='__Host-ghostcommit'
const attributes='; Path=/; Secure; HttpOnly; SameSite=Lax'
const nonce=()=>randomBytes(32).toString('base64url')
const valid=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{43}$/.test(s)
module.exports=async function github(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Type','application/json')
  const reply=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data))}
  const origin=process.env.GHOSTCOMMIT_ORIGIN||'https://ghostcommit.vercel.app'
  if(!/^https:\/\/[a-z0-9.-]+$/.test(origin)||'https://'+req.headers.host!==origin)return reply(403,{error:'Use the production site for sign-in.'})
  try{
    const {client_id,client_secret,slug}=JSON.parse(process.env.GHOSTCOMMIT_GITHUB||'{}')
    if(!client_id||!client_secret||!/^[a-z0-9-]+$/.test(slug||'')){
      if(req.method==='GET'){
        res.setHeader('Location',origin+'/?auth=setup')
        return reply(303,{})
      }
      return reply(503,{error:'GitHub login is awaiting registration.'})
    }
    const redirect_uri=origin+'/'
    if(req.method==='GET'){
      const state=nonce(),verifier=nonce()
      const code_challenge=createHash('sha256').update(verifier).digest('base64url')
      const params=new URLSearchParams({client_id,redirect_uri,state,code_challenge,code_challenge_method:'S256'})
      res.setHeader('Set-Cookie',cookie+'='+state+'.'+verifier+attributes+'; Max-Age=600')
      res.setHeader('Location','https://github.com/login/oauth/authorize?'+params)
      return reply(303,{})
    }
    if(req.method!=='POST'||req.headers.origin!==origin||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(403,{error:'Invalid origin or request type.'})
    const body=req.body||{}
    if(body.action==='logout'){
      if(typeof body.token!=='string'||!/^ghu_[A-Za-z0-9_]{20,250}$/.test(body.token))return reply(400,{error:'Invalid session.'})
      const out=await fetch('https://api.github.com/applications/'+encodeURIComponent(client_id)+'/token',{
        method:'DELETE',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{Accept:'application/vnd.github+json',Authorization:'Basic '+Buffer.from(client_id+':'+client_secret).toString('base64'),'User-Agent':'GhostCommit','Content-Type':'application/json'},
        body:JSON.stringify({access_token:body.token})})
      return out.status===204||out.status===404?reply(200,{ok:true}):reply(502,{error:'Revoke access in GitHub settings.'})
    }
    const pair=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))||''
    const [state,code_verifier]=pair.slice(cookie.length+1).split('.')
    res.setHeader('Set-Cookie',cookie+'='+attributes+'; Max-Age=0')
    if(!valid(state)||!valid(code_verifier)||!valid(body.state)||!timingSafeEqual(Buffer.from(state),Buffer.from(body.state))||
      typeof body.code!=='string'||!/^[\w-]{8,256}$/.test(body.code))return reply(400,{error:'Sign-in expired or could not be verified. Sign in again.'})
    const out=await fetch('https://github.com/login/oauth/access_token',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'GhostCommit'},
      body:JSON.stringify({client_id,client_secret,redirect_uri,code:body.code,code_verifier})})
    const result=await out.json()
    if(!out.ok||!result.access_token)return reply(401,{error:'GitHub could not authorize this login. Sign in again.'})
    return reply(200,{token:result.access_token,slug,expires:result.expires_in||0})
  }catch{return reply(502,{error:'GitHub sign-in is unavailable. Please try again.'})}
}
