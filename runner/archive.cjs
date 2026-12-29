// Archive data always comes from GitHub, at the same commit as the review.
const {createGunzip}=require('node:zlib')
const {Transform,Readable}=require('node:stream')
const {pipeline}=require('node:stream/promises')
const {extract}=require('tar-stream')
const {createHash}=require('node:crypto')
const {eligible,secret,newPath}=require('../hosted/edits.cjs')
const {respondError}=require('./auth.cjs')
const problem=msg=>respondError(422,msg)
const unsafe=/(?:^|\/)(?:\.git|\.ssh|\.aws|\.env[^/]*|\.netrc|\.pypirc|\.npmrc|\.yarnrc[^/]*|node_modules|\.venv|__pycache__|id_rsa|id_ed25519|credentials\.json)(?:\/|$)|\.(?:pem|pfx|p12|key)$/i
const safe=path=>path.length<=512&&!/[\x00-\x1f\\]/.test(path)&&!path.split('/').some(p=>!p||p==='.'||p==='..')
const fileId=buf=>createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex')
const limit=max=>{
 let total=0
 return new Transform({transform(chunk,enc,next){
  total+=chunk.length
  if(total>max)return next(problem('Repository archive is too large for one run. Use a smaller project or split the workspace.'))
  next(null,chunk)
 }})
}
async function unpack(stream){
 const files=new Map(),tar=extract()
 let entries=0
 tar.on('entry',(header,data,next)=>{
  data.on('error',err=>{if(!tar.destroyed)tar.destroy(err)})
  const path=header.name.split('/').slice(1).join('/')
  if(++entries>60000)return tar.destroy(problem('Archive exceeds 60,000 entries.'))
  if(header.type==='directory'||unsafe.test(path)){data.on('end',next);data.resume();return}
  if(header.type!=='file'||!safe(path)||files.has(path)||header.size>16000000)
   return tar.destroy(problem('Unsupported link, duplicate, unsafe path or file larger than 16 MB in archive.'))
  const parts=[]
  data.on('data',chunk=>parts.push(chunk))
  data.on('end',()=>{
   const content=Buffer.concat(parts)
   files.set(path,{path,content,mode:header.mode&0o111?0o755:0o644})
   next()
  })
 })
 await pipeline(stream,limit(64000000),createGunzip(),limit(200000000),tar)
 return files
}
async function githubArchive({name,branch,head},token,user){
 if(!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(name)||['.','..'].includes(name.split('/')[1])||
    typeof branch!=='string'||!branch||branch.length>255||branch.includes('..')||!/^[a-f0-9]{40}$/.test(head))
  throw problem('Invalid repository or revision.')
 const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'GhostCommit'}
 const get=path=>fetch('https://api.github.com/repos/'+name+path,{headers,redirect:'manual',signal:AbortSignal.timeout(15000)})
 const meta=await get('')
 const repo=meta.ok?await meta.json():null
 if(!repo?.permissions?.push&&!(repo?.private===false&&repo.owner?.id===user&&Number.isSafeInteger(user)))
  throw respondError(403,'Hosted tests require your own public project or an authorized repository with write access.')
 const ref=await get('/git/ref/heads/'+branch.split('/').map(encodeURIComponent).join('/'))
 const value=ref.ok?await ref.json():null
 if(value?.object?.sha!==head||value.ref!=='refs/heads/'+branch)throw respondError(409,'Branch changed. Reopen the project and make a fresh draft.')
 const archive=await get('/tarball/'+head)
 const url=new URL(archive.headers.get('location')||'https://invalid.local/')
 if(archive.status!==302||url.origin!=='https://codeload.github.com'||url.username||url.password)throw problem('GitHub could not prepare the archive.')
 // Never forward the application token to a redirect.
 const out=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(50000)})
 if(!out.ok)throw problem('GitHub could not download this revision.')
 return unpack(Readable.fromWeb(out.body))
}
function indexed(file){
 return eligible({path:file.path,type:'blob',size:file.content.length,mode:'100644'})
}
function search(files,task){
 const q=task.toLowerCase(),words=[...new Set(q.match(/[\w-]{3,60}/g)||[])].filter(w=>!['the','and','with','fix','this','file','add','only','that','should','return'].includes(w)).slice(0,16)
 let scanned=0
 const rows=[]
 for(const f of files.values()){
  if(!indexed(f))continue
  const path=f.path.toLowerCase(),base=path.split('/').pop()
  const text=f.content.toString('utf8')
  if(!text.trim()||text.includes('\0')||secret(text))continue
  scanned++
  let score=q.includes(path)?1000:q.includes(base)?400:0
  const content=text.toLowerCase()
  for(const word of words){
   if(path.includes(word))score+=20
   if(content.includes(word)){
    score+=Math.min(word.length,12)
    if(new RegExp('(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?(?:function|def|const|class|func|fn)\\s+'+word+'\\b').test(content))score+=100
   }
  }
  if(/(?:lenght\b|===\s*NaN|^<<<<<<< )/m.test(text))score+=8
  rows.push({path:f.path,score,size:f.content.length})
 }
 rows.sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path))
 const paths=[]
 let total=0
 for(const f of rows){
  if(total+f.size>5000000)continue
  total+=f.size;paths.push(f.path)
  if(paths.length===60)break
 }
 return {paths,scanned}
}
function overlay(files,changes){
 if(!Array.isArray(changes)||changes.length>24)throw problem('Invalid test patch.')
 const seen=new Set()
 for(const c of changes){
  const {path,sha,after}=c||{}
  const old=files.get(path)
  if(typeof path!=='string'||!safe(path)||seen.has(path)||unsafe.test(path)||
   (old?(!indexed(old)||sha!==fileId(old.content)):(!newPath(path)||sha!==''))||
   typeof after!=='string'||!after.trim()||after.includes('\0')||Buffer.byteLength(after)>512000||secret(after))
   throw problem('Patch did not match this revision or contains unsafe data.')
  seen.add(path)
  files.set(path,{path,content:Buffer.from(after),mode:old?.mode||0o644})
 }
}
module.exports={githubArchive,unpack,search,overlay,fileId}
