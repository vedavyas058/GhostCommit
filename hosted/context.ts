import {canCreate,secret,Project,Source,Change} from './api'
import type {Issue} from './analyze'

const noise=new Set('the and this that with from only should please when where could your have code file files into make add create change update fix bug issue find want project repository application function with exported export that should return must allows rejects please code use for all need can what how its make'.split(' '))
const keywords=(s:string)=>[...new Set(s.toLowerCase().match(/[\w-]{3,}/g)||[])].filter(w=>!noise.has(w)).slice(0,30)
const lower=(s:string)=>s.toLowerCase()
export function wantsReview(task:string){
 return !task.trim()||(/\b(list|explain|review|scan|identify|report|find|analyze|show)\b/i.test(task)&&!/\b(fix|repair|implement|create|resolve|change|replace|edit|add|update|build)\b/i.test(task))
}
export function privatePrompt(s:string){
 return secret(s)||/\b(?:otp|passcode|password|api[ _-]?key|access[ _-]?token|private[ _-]?key|client[ _-]?secret)\s*(?:is\b|[=:])\s*["']?[A-Za-z0-9+/_.-]{4,}/i.test(s)
}
export function requiredSettings(changes:Change[]){
 const names=(s:string)=>new Set([...s.matchAll(/(?:process\.env\.|process\.env\[['"]|os\.environ\[['"]|(?:os\.getenv|os\.environ\.get|os\.Getenv|System\.getenv|Deno\.env\.get)\(\s*['"])([A-Z][A-Z0-9_]{1,80})/g)].map(m=>m[1]))
 return [...new Set(changes.flatMap(({file,after})=>{
  const before=names(file.text)
  return [...names(after)].filter(k=>!before.has(k))
 }))]
}
export function plan(project:Project,list:Source[],issues:Issue[],task:string,previous:Change[]=[],allowGemini=false){
 if(privatePrompt(task))throw Error('Remove credentials from the prompt. Use environment variable names only.')
 const words=keywords(task),q=lower(task)
 const problems=new Map(issues.map(i=>[i.path,i]))
 const additions:Source[]=[]
 if(/\b(new|create|add|build|generate|write)\b/i.test(task)){
  for(const m of task.matchAll(/(?:^|[\s'"(\x60])([a-zA-Z0-9_][a-zA-Z0-9_./-]*\.[a-zA-Z0-9]+)(?=[\s'"),.!?\x60]|$)/g)){
   const path=m[1]
   if(!canCreate(project,path)||additions.some(f=>lower(f.path)===lower(path))||(!path.includes('/')&&project.files.some(f=>lower(f.path).endsWith('/'+lower(path)))))continue
   additions.push({path,mode:'100644',type:'blob',size:0,text:'',sha:'',isNew:true})
   if(additions.length===4)break
  }
 }
 for(const c of previous)if(c.file.isNew&&!additions.some(a=>a.path===c.file.path))additions.push(c.file)
 const ranked=list.filter(f=>f.text.trim()&&!secret(f.text)&&!secret(f.path)).map(f=>{
  const path=lower(f.path),base=path.split('/').pop()!,text=lower(f.text)
  const issue=problems.get(f.path)
  let score=q.includes(path)?200:q.includes(base)?120:0
  if(previous.some(c=>c.file.path===f.path))score+=130
  if(issue)score+=words.length?3:20
  if(/\.(mdx?|rst|txt|lock|json)$/i.test(base))score-=9
  if(/(?:^|[./_-])(spec|tests?|check)[./_-]/.test(path)&&!/\btests?\b/.test(q))score-=4
  let best=0,at=0
  for(const w of words){
   const pos=text.indexOf(w),points=Math.min(10,w.length)+(w.includes('_')?12:0)
   if(path.includes(w))score+=points*2
   if(pos!==-1){
    score+=points
    const definition=text.search(new RegExp('(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?(?:function|def|const|class|func|fn)\\s+'+w+'\\b'))
    const bonus=definition<0?0:w.includes('_')||task.includes(w+'(')?180:55
    const weight=points+bonus
    score+=bonus
    if(weight>best){best=weight;at=definition<0?pos:definition}
   }
  }
  if(!best&&issue)at=f.text.split('\n').slice(0,issue.line-1).join('\n').length
  return {f,score,at}
 }).sort((a,b)=>b.score-a.score||a.f.path.localeCompare(b.f.path))
 const peak=ranked[0]?.score||0
 const threshold=Math.max(additions.length?45:1,peak*.52)
 const root=ranked[0]?.f.path.split('/').slice(0,-1).join('/')
 const hits=ranked.filter(({f,score})=>additions.length?
   q.includes(lower(f.path))||q.includes(lower(f.path.split('/').pop()!))||previous.some(c=>c.file.path===f.path):
   score>=threshold|| (!!root&&score>=15&&f.path.startsWith(root+'/')&&f.text.length<=2300))
 if(!hits.length&&!additions.length&&ranked.length)hits.push(ranked.find(row=>/(^|\/)(index|app|main|server)\./i.test(row.f.path))||ranked[0])
 if(!hits.length&&!additions.length)throw Error('No suitable source found. Describe a specific function or name a new file to create.')
 const useGemini=allowGemini&&(hits.length>3||hits.slice(0,3).reduce((n,r)=>n+r.f.text.length,0)>9500||/\b(refactor|migrate|architecture|redesign|full.stack)\b/i.test(q))
 const files=[...additions],originals=[...additions]
 let remaining=useGemini?130000:Math.min(9800,13400-task.length)
 for(const {f,at} of hits){
  if(files.length>=(useGemini?16:5)||remaining<220)break
  const limit=Math.min(remaining,useGemini?50000:5400)
  let text=f.text
  if(text.length>limit){
   const start=Math.max(0,Math.min(at-Math.floor(limit*.38),text.length-limit))
   const first=start===0?0:text.indexOf('\n',start)+1
   const last=text.lastIndexOf('\n',start+limit)
   text=first>=start&&last>first&&first<=at&&last>at?text.slice(first,last):text.slice(start,start+limit)
  }
  remaining-=text.length
  originals.push(f)
  files.push({...f,text,size:new TextEncoder().encode(text).length})
 }
 return {files,originals,useGemini}
}
