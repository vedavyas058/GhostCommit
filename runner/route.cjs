const {verify}=require('./auth.cjs')
const {githubArchive,search}=require('./archive.cjs')
const {execute}=require('./machine.cjs')
const {createHash}=require('node:crypto')

module.exports=function route(create,archive=githubArchive){
 const limits=new Map(),active=new Set()
 return async function handler(req,res){
  res.setHeader('Content-Type','application/json')
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const reply=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data))}
  const site=process.env.GHOSTCOMMIT_ORIGIN||'https://ghostcommit.vercel.app'
  if(req.method!=='POST'||req.headers.origin!==site||'https://'+req.headers.host!==site||
   !/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(403,{error:'Use the signed-in GhostCommit site.'})
  const token=/^Bearer (ghu_[a-zA-Z0-9_]{20,250})$/.exec(req.headers.authorization||'')?.[1]
  if(!token)return reply(401,{error:'Sign in with GitHub to run repository tests.'})
  const {action,name,branch,head,changes,request,targets=[]}=req.body||{}
  if(!Array.isArray(targets)||targets.length>32||targets.some(p=>typeof p!=='string'||p.length>512))
   return reply(400,{error:'Invalid test targets.'})
  if(!['search','test'].includes(action)||![name,branch,head].every(v=>typeof v==='string'&&v.length<=255)||
   (action==='search'&&(typeof request!=='string'||request.length>5000))||
   (action==='test'&&(!Array.isArray(changes)||changes.length>24||changes.some(c=>!c||typeof c.path!=='string'||typeof c.sha!=='string'||typeof c.after!=='string'))))
   return reply(400,{error:'Invalid check request.'})
  if(Buffer.byteLength(JSON.stringify(req.body))>3500000)return reply(413,{error:'Keep the test patch under 3.5 MB.'})
  try{
   const user=await verify(token)
   const now=Date.now()
   for(const [id,v] of limits)if(v.until<=now)limits.delete(id)
   const slot=limits.get(user)||{until:now+600000,used:0}
   if(active.has(user)||active.size>=3||slot.used>=12)return reply(429,{error:'Server check limit reached. Wait for active checks to finish or retry in ten minutes.'})
   limits.set(user,{...slot,used:slot.used+1});active.add(user)
   try{
    const files=await archive({name,branch,head},token,user)
    if(action==='search')return reply(200,{head,...search(files,request)})
    const digest=createHash('sha256').update(JSON.stringify({name,branch,head,changes})).digest('hex')
    const report=await execute(files,changes,create,targets)
    return reply(200,{...report,head,digest})
   }finally{active.delete(user)}
  }catch(err){
   if(err.publicStatus)return reply(err.publicStatus,{error:err.message})
   console.error('Repository check unavailable',err.name,err.code||'')
   return reply(503,{error:'The isolated runner could not finish. Check the archive, sandbox availability or timeout. Approval stays locked.'})
  }
 }
}
