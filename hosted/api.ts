// The browser talks to GitHub and same-origin GhostCommit endpoints only.
export type Entry={path:string,mode:string,sha:string,size:number,type:string}
export type Source=Entry&{text:string,isNew?:boolean}
export type Change={file:Source,after:string}
export type Project={name:string,branch:string,head:string,tree:string,files:Entry[],excluded:number,truncated:boolean,write:boolean,canTest?:boolean,private?:boolean,paths?:Set<string>}
const Git='https://api.github.com'
const ref=(branch:string)=>branch.split('/').map(encodeURIComponent).join('/')
const repoName=/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/
const identifier=/^[a-f0-9]{40}$/
import {eligible,secret,resolveEdits,newPath} from './edits.cjs'
export {eligible,secret,resolveEdits}
async function send(provider:string,url:string,header:Record<string,string>,method='GET',data?:unknown){
 const response=await fetch(url,{method,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
  signal:AbortSignal.timeout(95000),headers:{...header,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined})
 if(!response.ok){
  const status=response.status
  const notes:Record<number,string>={400:'Check the key, selected model and request.',401:'Check your token and its expiration.',403:'Check repository access, branch rules or provider permissions.',404:'Check the project, branch or model name and your access.',409:'The branch may have changed. Reload before retrying.',422:'Check the branch name, branch rules and current commit.',429:'The provider rate limit was reached. Try again later.'}
  throw Error(provider+' returned '+status+'. '+(notes[status]||'Check the provider and try again.'))
 }
 return response.json()
}
export function github(token:string){
 const request=(path:string,method='GET',data?:unknown)=>send('GitHub',Git+path,{Accept:'application/vnd.github+json',Authorization:'Bearer '+token},method,data)
 const getHead=async(name:string,branch:string)=>{
   const res=await request('/repos/'+name+'/git/ref/heads/'+ref(branch))
   if(res.ref!=='refs/heads/'+branch||!identifier.test(res.object.sha))throw Error('No matching branch.')
   return res.object.sha as string
 }
 return {
  async login(){const user=await request('/user');if(!user.login)throw Error('GitHub login failed.');return user.login as string},
  async installations(){
   const accounts:{id:number,login:string}[]=[]
   for(let page=1;page<=30;page++){
    const data=await request('/user/installations?per_page=100&page='+page)
    for(const inst of data.installations)if(!inst.suspended_at)accounts.push({id:inst.id,login:inst.account.login})
    if(data.installations.length<100)break
   }
   return accounts
  },
  async inventory(login:string){
   const accounts=await this.installations()
   const names=new Set<string>(),connected=new Set<string>()
   const collect=async(path:string,installed=false)=>{
    for(let page=1;;page++){
     const result=await request(path+(path.includes('?')?'&':'?')+'per_page=100&page='+page)
     const list=installed?result.repositories:result
     if(!Array.isArray(list))throw Error('GitHub returned an incomplete repository list.')
     for(const repo of list)if(repoName.test(repo.full_name)){
      names.add(repo.full_name)
      if(installed)connected.add(repo.full_name.toLowerCase())
     }
     if(list.length<100)break
    }
   }
   for(const account of accounts)await collect('/user/installations/'+account.id+'/repositories',true)
   const results=await Promise.allSettled([collect('/users/'+encodeURIComponent(login)+'/repos?type=owner&sort=updated'),collect('/user/repos?sort=updated')])
   if(!names.size&&results.every(r=>r.status==='rejected'))throw Error('GitHub could not load your repositories. Refresh access.')
   return {accounts,connected,names:[...names].sort((a,b)=>Number(connected.has(b.toLowerCase()))-Number(connected.has(a.toLowerCase()))||a.localeCompare(b)),partial:results.some(r=>r.status==='rejected')}
  },
  async open(name:string,desired='',access?:Set<string>,login=''):Promise<Project>{
   if(!repoName.test(name)||['.','..'].includes(name.split('/')[1]))throw Error('Enter owner/repository.')
   const meta=await request('/repos/'+name)
   const branch=desired||meta.default_branch
   if(!branch||/[\s\\~^:?*[\]]|\.{2}|^\/|\/$|\/\//.test(branch))throw Error('Enter a valid existing branch name.')
   const head=await getHead(name,branch)
   const tree=(await request('/repos/'+name+'/git/commits/'+head)).tree.sha
   if(!identifier.test(tree))throw Error('Invalid Git tree.')
   const result=await request('/repos/'+name+'/git/trees/'+tree+'?recursive=1')
   const all:Entry[]=result.tree.filter((e:Entry)=>e.type==='blob')
   const files=all.filter(eligible)
   return {name,branch,head,tree,files,paths:new Set<string>(result.tree.map((e:Entry)=>e.path.toLowerCase())),excluded:all.length-files.length,truncated:!!result.truncated,private:meta.private!==false,canTest:meta.private===false&&name.split('/')[0].toLowerCase()===login.toLowerCase(),write:!!access?.has(name.toLowerCase())&&!!meta.permissions?.push&&!meta.archived}
  },
  async read(project:Project,f:Entry):Promise<Source>{
   if(!eligible(f)||!identifier.test(f.sha)||!project.files.includes(f))throw Error('This file is outside the project selection.')
   const result=await request('/repos/'+project.name+'/git/blobs/'+f.sha)
   if(result.encoding!=='base64'||result.sha!==f.sha)throw Error('Invalid GitHub response for '+f.path)
   let text:string
   try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(atob(result.content),c=>c.charCodeAt(0)))}
   catch{throw Error('Unsupported file encoding in '+f.path)}
   if(text.includes('\x00'))throw Error('Binary data in '+f.path)
   return {...f,text}
  },
  async publish(p:Project,edits:Change[],message:string,branch:string){
   if(!p.write||!edits.length||edits.length>24||!message.trim()||new Set(edits.map(a=>a.file.path)).size!==edits.length)throw Error('Invalid commit or missing write access.')
   if(branch!==p.branch&&!/^ghostcommit\/[a-z0-9-]{4,60}$/.test(branch))throw Error('Use a new ghostcommit/ branch.')
   const tree=edits.map(({file,after})=>{
    const known=file.isNew?canCreate(p,file.path)&&file.mode==='100644'&&file.text===''&&file.sha==='':p.files.some(f=>f.sha===file.sha&&f.path===file.path&&f.mode===file.mode)
    if(!known||!eligible(file)||!after.trim()||after===file.text||after.includes('\0')||new TextEncoder().encode(after).length>512000||secret(after))throw Error('Check the content and size of '+file.path)
    return {path:file.path,mode:file.mode,type:'blob',content:after}
   })
   if(await getHead(p.name,p.branch)!==p.head)throw Error('The branch changed. Reopen the project and review a fresh draft.')
   const base='/repos/'+p.name+'/git/'
   const next=await request(base+'trees','POST',{base_tree:p.tree,tree})
   const commit=await request(base+'commits','POST',{message:message.trim(),parents:[p.head],tree:next.sha})
   if(!identifier.test(commit.sha))throw Error('GitHub did not return a commit.')
   const result=branch===p.branch?await request(base+'refs/heads/'+ref(branch),'PATCH',{sha:commit.sha,force:false}):
    await request(base+'refs','POST',{ref:'refs/heads/'+branch,sha:commit.sha})
   if(result.object?.sha!==commit.sha)throw Error('Could not confirm the branch update. Check GitHub before retrying.')
   return 'https://github.com/'+p.name+'/commit/'+commit.sha
  }
 }
}
export function canCreate(p:Project,path:string){
 if(!newPath(path)||p.truncated||!p.paths||p.paths.has(path.toLowerCase()))return false
 return !p.files.some(f=>path.toLowerCase().startsWith(f.path.toLowerCase()+'/'))
}
export async function hostedDraft(token:string,request:string,files:Source[],prior:Change[]=[],originals=files,allowGemini=false,previousModel=''){
 if(!token.startsWith('ghu_'))throw Error('Sign in with GitHub to use hosted AI.')
 const input={request,allowGemini,previousModel,files:files.map(f=>({path:f.path,source:f.text,isNew:f.isNew,priorProposal:prior.find(e=>e.file.path===f.path)?.after}))}
 if(secret(JSON.stringify(input))||secret(request)||files.some(f=>secret(f.text))||prior.some(c=>secret(c.after)))throw Error('Potential credential detected. Remove it from your selection or request.')
 const body=JSON.stringify(input)
 if(body.length>16000)throw Error('Hosted AI accepts 16,000 characters including your request and previous draft. Select fewer or smaller files.')
 const response=await fetch('/api/draft',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(240000),
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body})
 const data=await response.json().catch(()=>null)
 if(!response.ok||!data)throw Error(data?.error||'Hosted AI could not finish. Try a smaller selection.')
 const model=data.provider==='gemini'?'Gemini':'Qwen'
 return {changes:resolveEdits(originals,data.edits),summary:data.summary,model,checks:model+' · '+(data.reason||'Hosted AI')+'. '+data.checks}
}
