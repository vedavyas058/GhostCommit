import React,{useEffect,useState} from 'react'
import {ArrowRight,BookOpen,ChevronLeft,ChevronRight,CircleDot,FileCode2,GitBranch,Github,Layers,Loader2,RefreshCw,Search,ShieldCheck} from 'lucide-react'
import {api} from './media'
import type {Scope} from './changes'
import './explore.css'

const message=(e:unknown)=>e instanceof Error?e.message:String(e)
type Repo={name:string,private:boolean,branch:string,push:boolean,archived:boolean,language:string}
type Issue={id:number,title:string,body:string}
export function GitHubHub({importRepo}:{importRepo:(name:string,report?:string)=>Promise<void>}){
 const [user,U]=useState<any>(null),[list,L]=useState<Repo[]>([]),[q,Q]=useState(''),[page,P]=useState(1)
 const [busy,B]=useState(''),[error,E]=useState(''),[selected,S]=useState(''),[issues,I]=useState<Issue[]>([])
 const [manual,M]=useState('')
 async function load(n:number,login=false){
   B('account');E('');S('');I([]);L([])
   try{
     const a=await api('github/'+(login?'login':'account'),login?{}:undefined)
     U(a)
     if(a.login){L(await api('github/projects?page='+n));P(n)}
   }catch(e){E(message(e))}finally{B('')}
 }
 useEffect(()=>{load(1)},[])
 useEffect(()=>{if(user?.waiting&&!busy){const t=setTimeout(()=>load(1),3500);return()=>clearTimeout(t)}},[user,busy])
 async function inspect(name:string){
   if(name===selected){S('');return}
   S(name);I([]);B('issues');E('')
   try{I(await api('github/issues?name='+encodeURIComponent(name)))}catch(e){E(message(e))}finally{B('')}
 }
 async function open(name:string,report?:string){
   B(name);E('')
   try{await importRepo(name,report)}catch(e){E(message(e))}finally{B('')}
 }
 return <>
 <div className="pageTitle"><h1>GitHub</h1><p>Open a repository or turn an issue into an editable request.</p></div>
 <div className="box ghAccount">
 <div className="between"><h2><Github/>{user?.login?'@'+user.login:user?.waiting?'Finish GitHub sign-in':busy?'Checking GitHub':'Connect GitHub'}</h2>
 <button className="link" disabled={!!busy} onClick={()=>load(1)}><RefreshCw/>Refresh</button></div>
 {user?.waiting?<p>Complete sign-in in the GitHub CLI window and your browser. Keep the code private. This page checks for completion automatically.</p>:user&&<>
 <p>{user.login?'Connected through GitHub CLI on this computer. Each publication needs your approval.':'Continue in the GitHub CLI window and approve access in your browser. GitHub CLI manages the account on this computer.'}</p>
 {!user.login&&user.message&&<small>{user.message}</small>}
 <button className={user.login?'link gray':'primary'} disabled={!!busy} onClick={()=>load(1,true)}><Github/>{user.login?'Sign in to another account':'Sign in with GitHub'}</button></>}
 </div>
 {error&&<div className="error">{error}</div>}
 {user?.login&&<>
 <div className="box">
 <h2>Open by name</h2>
 <form className="query" onSubmit={e=>{e.preventDefault();if(manual.trim()&&!busy)open(manual.trim())}}>
 <input className="input" placeholder="owner/repo or GitHub URL" value={manual} onChange={e=>M(e.target.value)}/>
 <button className="secondary" disabled={!!busy||!manual.trim()}>Open <ArrowRight/></button></form>
 <small>Opening downloads a source snapshot, including private code you have access to. Files stay on this computer until you approve publishing.</small>
 </div>
 <div className="sectionTitle"><h2>Accessible repositories</h2><small>Page {page}</small></div>
 <input className="input" placeholder="Filter this page by name or language" value={q} onChange={e=>Q(e.target.value)}/>
 <div className="ghList">{list.filter(r=>(r.name+' '+r.language).toLowerCase().includes(q.toLowerCase())).map(r=><div key={r.name}>
 <div className="row"><div className="grow"><b>{r.name}</b><small>{r.private?'Private':'Public'} · {r.branch} · {r.archived?'Archived':r.push?'Write access':'Read access'} {r.language&&'· '+r.language}</small></div>
 <button className="link gray" disabled={!!busy} onClick={()=>inspect(r.name)}><CircleDot/>Issues</button>
 <button className="secondary" disabled={!!busy} onClick={()=>open(r.name)}>{busy===r.name?<Loader2 className="spin"/>:<ArrowRight/>}Open</button></div>
 {selected===r.name&&<div className="issueList"><small>{busy==='issues'?'Reading issues…':issues.length?'Select a report to review it before running. Issue text comes from GitHub users.':'No issues in the latest results.'}</small>{issues.map(x=><button key={x.id} disabled={!!busy} onClick={()=>open(r.name,x.title+'\n\n'+x.body)}><span>#{x.id}</span>{x.title}</button>)}</div>}
 </div>)}</div>
 <div className="between pager"><button disabled={!!busy||page===1} onClick={()=>load(page-1)}><ChevronLeft/>Previous</button>
 {busy&&<Loader2 className="spin"/>}<button disabled={!!busy||list.length<50} onClick={()=>load(page+1)}>Next<ChevronRight/></button></div>
 </>}
 </>
}

type FileInfo={file:string,lines:number,symbols:[string,number][],imports:string[],used:string[],impact:number,tests:string[],isTest:boolean,routes:{method:string,path:string,line:number}[],matches:{line:number,code:string}[]}
type Analysis={files:FileInfo[],tests:number,edges:number,lines:number,symbols:number,limited:boolean,languages:Record<string,number>,totalAlerts:number,alerts:{file:string,line?:number,message:string,action:string}[]}
export function Explorer({project,name,pick,draft}:{project:string,name:string,pick:()=>void,draft:(files:Scope[],report:string)=>void}){
 const [data,D]=useState<Analysis|null>(null),[path,F]=useState(''),[query,Q]=useState(''),[busy,B]=useState(false),[error,E]=useState('')
 const [paths,select]=useState<string[]>([])
 async function analyze(){
   E('');B(true)
   try{
     const d=await api('project/'+project+'/knowledge?q='+encodeURIComponent(query))
     D(d);F(d.files[0]?.file||'')
   }catch(e){E(message(e))}finally{B(false)}
 }
 useEffect(()=>{if(project)analyze()},[project])
 const item=data?.files.find(x=>x.file===path)
 function toggle(n:string){select(paths.includes(n)?paths.filter(x=>x!==n):[...paths,n])}
 function prepare(names:string[],goal:string){draft(names.map(file=>({file,instruction:'',adding:false})),goal)}
 function links(title:string,names:string[]){return <div className="xLinks"><small>{title}</small>{names.length?names.map(n=><button key={n} onClick={()=>F(n)}>{n}</button>):<small>None resolved</small>}</div>}
 return <>
 <div className="pageTitle"><h1>Code explorer</h1><p>Find the code behind a behavior and see which files depend on it.</p></div>
 <div className="box">
 <div className="between"><button className="link" onClick={pick}><GitBranch/>{name}<ChevronRight/></button><small>Local source index</small></div>
 <form className="query" onSubmit={e=>{e.preventDefault();if(!busy)analyze()}}><input className="input" placeholder="Search for a behavior, function, route or file" maxLength={400} value={query} onChange={e=>Q(e.target.value)}/>
 <button className="primary" disabled={!project||busy}>{busy?<Loader2 className="spin"/>:<Search/>}Analyze</button></form>
 {error&&<div className="error">{error}</div>}
 {data&&<><div className="metrics">{[[data.files.length,'Files'],[data.lines,'Lines'],[data.symbols,'Symbols'],[data.edges,'Imports'],[data.tests,'Test files']].map(([v,k])=><div key={k}><b>{v.toLocaleString()}</b><small>{k}</small></div>)}</div>
 <small>{Object.entries(data.languages).map(([lang,count])=>lang.toUpperCase()+' '+count).join(' · ')}{data.limited?' · Partial index':''}</small></>}
 </div>
 {item&&data&&<>
 <div className="sectionTitle"><h2><Layers/>Dependency map</h2><button className="secondary" disabled={!paths.length} onClick={()=>prepare(paths,query)}>Draft with {paths.length} selected <ArrowRight/></button></div>
 <div className="map">
 <div className="paths">{data.files.map(f=><button className={f.file===path?'on':''} key={f.file} onClick={()=>F(f.file)}><span>{f.file}</span><small>{f.impact} dependent {f.impact===1?'file':'files'} · {f.lines} {f.lines===1?'line':'lines'}</small></button>)}</div>
 <div className="description">
 <div className="between"><h2><FileCode2/>{item.file}</h2><button className="link" disabled={paths.length>=24&&!paths.includes(path)} onClick={()=>toggle(path)}>{paths.includes(path)?'Remove':'Select file'}</button></div>
 {!!item.matches.length&&<div className="matches">{item.matches.map(m=><code key={m.line}><span>L{m.line}</span>{m.code}</code>)}</div>}
 {links('Imports',item.imports)}{links('Imported by',item.used)}{links('Tests linked through imports',item.tests)}
 {item.routes.length>0&&<div className="xLinks"><small>Route declarations</small>{item.routes.map(r=><em key={r.line+r.path}>{r.method} {r.path} · L{r.line}</em>)}</div>}
 <div className="xLinks"><small>Symbols</small>{item.symbols.length?item.symbols.map(([sym,line],i)=><em key={i}>{sym} · L{line}</em>):<small>None indexed</small>}</div>
 </div></div>
 <div className="box"><div className="between"><h2><ShieldCheck/>Review notes</h2><em>{data.totalAlerts} found</em></div>
 {data.alerts.map((a,i)=><div key={i} className="row"><div><button className="link" onClick={()=>F(a.file)}>{a.file}{a.line?' · L'+a.line:''}</button><p>{a.message}</p></div>
 {a.action&&<button className="secondary" onClick={()=>prepare([a.file],a.action)}>Draft fix</button>}</div>)}
 <small>Local imports are resolved statically. Dynamic routes, aliases and indirect test coverage can be missed. These notes are prompts for review.</small></div>
 </>}
 </>
}
