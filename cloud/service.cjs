// This endpoint can propose changes only. It has no repository write operation.
const {eligible,secret,newPath,resolveEdits}=require('../hosted/edits.cjs')
const respondError=(status,message)=>Object.assign(new Error(message),{publicStatus:status})

async function verify(token){
 const {client_id,client_secret}=JSON.parse(process.env.GHOSTCOMMIT_GITHUB||'{}')
 if(!client_id||!client_secret)throw respondError(503,'GitHub sign-in is unavailable.')
 const result=await fetch('https://api.github.com/applications/'+encodeURIComponent(client_id)+'/token',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Basic '+Buffer.from(client_id+':'+client_secret).toString('base64'),Accept:'application/vnd.github+json','User-Agent':'GhostCommit','Content-Type':'application/json'},
  body:JSON.stringify({access_token:token})
 })
 if(result.status===404||result.status===422)throw respondError(401,'Your GitHub session expired. Sign in again.')
 if(!result.ok)throw respondError(503,'GitHub could not verify your session. Try again later.')
 const info=await result.json()
 if(info.app?.client_id!==client_id||!Number.isSafeInteger(info.user?.id))throw respondError(401,'Sign in with GitHub again.')
 return info.user.id
}

function validate(body){
 const {request,files}=body||{}
 if(typeof request!=='string'||!request.trim()||request.length>5000||!Array.isArray(files)||!files.length||files.length>24)
  throw respondError(400,'Describe the change and select up to 24 files.')
 if(JSON.stringify(body).length>16000)throw respondError(413,'Select fewer or smaller files. Hosted AI accepts up to 16,000 characters.')
 const seen=new Set()
 const selected=files.map(f=>{
  const {path,source,priorProposal,isNew}=f||{}
  if(typeof path!=='string'||path.startsWith('/')||path.includes('//')||seen.has(path)||path.length>512||
    !eligible({path,mode:'100644',type:'blob',size:0})||typeof source!=='string'||(isNew===true?(!newPath(path)||source!==''):!source.trim())||
    (priorProposal!==undefined&&typeof priorProposal!=='string'))throw respondError(400,'Select distinct, nonempty source files.')
  seen.add(path)
  return {path,source,priorProposal,isNew:isNew===true||undefined}
 })
 const fields=[request,...selected.flatMap(f=>[f.path,f.source,f.priorProposal||''])]
 if(fields.some(t=>secret(t)||t.includes('\0')||/<\|(?:im_start|im_end|endoftext)\|>/.test(t)))
  throw respondError(400,'Remove possible credentials or control tokens from your request and selected files.')
 return {request,files:selected}
}

function review(input,result){
 const {edits,summary,checks}=result||{}
 if(!Array.isArray(edits)||edits.length>12||typeof summary!=='string'||typeof checks!=='string'||
   secret(summary)||secret(checks)||edits.some(e=>!e||typeof e.old!=='string'||typeof e.replacement!=='string'))
  throw respondError(422,'Hosted AI returned incomplete edits. Narrow the request and try again.')
 const clean=edits.map(({path,old,replacement})=>({path,old,replacement}))
 const sources=input.files.map(f=>({path:f.path,text:f.source,isNew:f.isNew}))
 let changes
 try{changes=resolveEdits(sources,clean)}
 catch{throw respondError(422,'The edits could not be matched to your original files. Specify a function or select less code.')}
 if(!changes.length)throw respondError(422,'No change proposed. Describe the expected behavior and an example.')
 const canRemove=/\b(remove|delete|replace the entire|rewrite the entire|rename)\b/i.test(input.request)
 for(const {file,after} of changes){
  if(!file.isNew&&!canRemove){
   const defs=s=>new Set(Array.from(s.matchAll(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:def|function|class|fn|func)\s+([A-Za-z_]\w*)/gm),m=>m[1]))
   const kept=defs(after)
   if([...defs(file.text)].some(name=>!kept.has(name)))throw respondError(422,'The draft removed an existing definition. Request a smaller edit or specify the intended rename.')
  }
  const lines=new Set(after.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.length>15))
  for(const other of sources){
   if(other.path===file.path||lines.size<5)continue
   const ref=new Set(other.text.split(/\r?\n/).map(s=>s.trim()))
   if([...lines].filter(s=>ref.has(s)&&!file.text.includes(s)).length>lines.size*.7)
    throw respondError(422,'The draft copied most of another file. Try narrowing the request.')
  }
 }
 const unverified=/\b(?:tested|passed|executed|ran|tests? pass|verified|validated)\b/i
 const title=unverified.test(summary)?'Update '+changes.map(c=>c.file.path).join(', '):summary.trim()
 const suggestion=unverified.test(checks)?'Run the relevant tests to verify this draft.':checks.trim()
 return {edits:clean,summary:title.slice(0,500)||'Review proposed changes',checks:suggestion.slice(0,650)}
}

module.exports=function service(generate){
 const budget=new Map()
 let running=false
 return async function draft(req,res){
  res.setHeader('Content-Type','application/json')
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const reply=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body))}
  const site=process.env.GHOSTCOMMIT_ORIGIN||'https://ghostcommit.vercel.app'
  if(req.method!=='POST'||req.headers.origin!==site||'https://'+req.headers.host!==site||
   !/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(403,{error:'Use the signed-in GhostCommit site.'})
  const token=/^Bearer (ghu_[a-zA-Z0-9_]{20,250})$/.exec(req.headers.authorization||'')?.[1]
  if(!token)return reply(401,{error:'Sign in with GitHub to use hosted AI.'})
  if(Number(req.headers['content-length'])>100000)return reply(413,{error:'Reduce the selection size.'})
  try{
   const input=validate(req.body)
   const user=await verify(token)
   const now=Date.now()
   for(const [id,slot] of budget)if(slot.until<=now)budget.delete(id)
   const slot=budget.get(user)||{used:0,until:now+600000}
   if(slot.used>=6||running){
    res.setHeader('Retry-After',running?'15':String(Math.ceil((slot.until-now)/1000)))
    throw respondError(429,running?'The model is busy. Try again shortly.':'Hosted AI request limit reached. Try again in ten minutes.')
   }
   budget.set(user,{...slot,used:slot.used+1})
   running=true
   try{
    const result=await generate(input,AbortSignal.timeout(210000))
    return reply(200,review(input,result))
   }finally{running=false}
  }catch(err){
   if(err.publicStatus)return reply(err.publicStatus,{error:err.message})
   if(err instanceof SyntaxError)return reply(422,{error:'The model did not finish a valid patch. Try a smaller request.'})
   if(err instanceof RangeError&&err.message==='context')return reply(413,{error:'The source exceeds the model context. Choose fewer or smaller files.'})
   if(err.name==='TimeoutError'||err.name==='AbortError')return reply(504,{error:'Drafting timed out. Try a smaller selection.'})
   // Do not print errors containing a source snippet, provider response or credentials.
   console.error('Hosted draft failed',err.name,err.code||'')
   return reply(503,{error:'Hosted AI could not complete this change. Retry with a smaller selection.'})
  }
 }
}
