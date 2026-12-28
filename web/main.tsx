import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Plus,History,FolderGit2,ChevronRight,ChevronDown,Mic,Video,ScanLine,ArrowRight,GitBranch,Command,ShoppingBag,ArrowDownWideNarrow,Search,ArrowUpRight,Check,AlertCircle,FileCode2,GitCommitHorizontal,BookOpen,Cpu,X,Loader2,Menu,GitPullRequest,Trash2,Download,Square,Paperclip,FolderOpen,CheckCircle2,Clock,ShieldCheck,Play,RefreshCw,FileArchive,Code2,CornerDownLeft,PanelLeft,ArrowLeft,HardDrive,SlidersHorizontal,Lightbulb,GitCompare,Layers,MousePointerClick} from 'lucide-react'
import {api,beginVoice,Frame,readClip,token} from './media'
import {Mascot} from './art'
import {Changes,FilePlan,Suite,RepositoryActions,Scope,Respond} from './changes'
import {GitHubHub,Explorer} from './explore'
import {Github,Network} from 'lucide-react'
import {Survey} from './survey'
import './survey.css'
import './style.css'
import './batch.css'
type Project={id:string,name:string,path:string,kind:string,branch:string,files:number}
type Item={id:string,title:string,project:string,status:string,created:number,revision:string,name:string}
type Job=Item&{report:string,evidence:string,step:number,stage:string,result:any}
type Home={history:Item[],projects:Project[],model:boolean,voice:boolean,git:boolean}
const examples=[
 {name:'Cart total stays the same',icon:ShoppingBag,desc:'Removing an item leaves the old total.',text:'The bag total stays at $140 after removing the hiking pack. It should drop to $60.'},
 {name:'Prices sort backwards',icon:ArrowDownWideNarrow,desc:'Low to high shows the priciest item first.',text:'Price sorting is backwards. Low to high should show the cheapest item first.'},
 {name:'Search misses results',icon:Search,desc:'Uppercase queries return no matches.',text:'Searching for BOTTLE finds nothing. Product search should ignore letter case.'}
]
const statusNames:Record<string,string>={verified:'Verified',review:'Needs review',error:'No patch',running:'Running',applied:'Applied',committed:'Committed',blocked:'Test failed',rejected:'Rejected',superseded:'Revised'}
const steps=['Read source','Map dependencies','Propose edit','Run checks','Review patch']
const title=(p?:Project)=>!p?'Select repository':p.kind==='demo'?'Fieldnote Store':p.name
const fmt=(stamp:number)=>new Date(stamp*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const safeError=(err:unknown)=>err instanceof Error?err.message:String(err)
function Badge({s}:{s:string}){return <span className={'badge '+s}><i/>{statusNames[s]||s}</span>}
function Evidence({id,side}:{id:string,side:string}){
 const [src,set]=useState('')
 useEffect(()=>{let stopped=false,link=''
 fetch('/api/evidence/'+id+'/'+side,{headers:{'x-ghost':token}}).then(r=>r.blob()).then(blob=>{if(!stopped){link=URL.createObjectURL(blob);set(link)}})
 return ()=>{stopped=true;if(link)URL.revokeObjectURL(link)}
 },[id,side])
 return src?<img src={src} alt={side+' browser test'}/>:null
}
function Dialog({name,close,children}:{name:string,close:()=>void,children:React.ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{ref.current?.showModal()},[])
 return <dialog ref={ref} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}><div className="inside"><div className="between"><h2>{name}</h2><button className="icon" aria-label="Close" onClick={close}><X/></button></div>{children}</div></dialog>
}
function List({items,select,projects}:{items:Item[],select:(id:string)=>void,projects:Project[]}){
 return <div className="list">{items.length?items.map(x=><button key={x.id} onClick={()=>select(x.id)}>
   <span className={'round '+x.status}>{x.status==='running'?<Loader2 className="spin"/>:x.status==='error'||x.status==='blocked'?<AlertCircle/>:<GitPullRequest/>}</span>
   <span className="grow"><b>{x.title}</b><small>{title(projects.find(p=>p.id===x.project))} <span>·</span> {fmt(x.created)}</small></span>
   <Badge s={x.status}/><ChevronRight/>
 </button>):<div className="empty"><History/>Investigations you run will appear here.</div>}</div>
}

function App(){
 const [home,H]=useState<Home>({history:[],projects:[],model:false,voice:false,git:false})
 const [project,P]=useState(localStorage.getItem('ghost-project')||'')
 const [screen,S]=useState('New investigation'),[dialog,D]=useState(''),[side,B]=useState(false)
 const [report,R]=useState(''),[video,V]=useState<Frame[]>([]),[clip,C]=useState('')
 const [scope,scopeSet]=useState<Scope[]>([])
 const [editingFeedback,setEditingFeedback]=useState(false)
 const [feature,T]=useState(false)
 const [work,W]=useState(''),[recording,M]=useState(false),[error,E]=useState(''),[loading,L]=useState(false)
 const [job,J]=useState<Job|null>(null),[run,U]=useState(''),[url,A]=useState(''),[source,F]=useState('local')
 const [filter,Q]=useState(''),[checked,K]=useState(false),[expanded,Y]=useState(false)
 const mic=useRef<null|((save?:boolean)=>Promise<string>)>(null),timer=useRef(0),upload=useRef<HTMLInputElement>(null)
 const area=useRef<HTMLTextAreaElement>(null)
 const active=home.projects.find(x=>x.id===project)||home.projects[0]
 const viewed=home.projects.find(x=>x.id===job?.project)
 const example=home.projects.find(p=>p.kind==='demo')
 const result=job?.result||{}
 const files=result.changes||[result]
 const busy=loading||recording||!!work
 const err=(e:unknown)=>E(safeError(e))
 const refresh=async()=>{const h=await api('home');H(h);return h as Home}
 useEffect(()=>{refresh().catch(err);return()=>{if(mic.current)mic.current(false)}},[])
 useEffect(()=>{
   if(!run)return
   let cancel=false,timeout=0
   const poll=async()=>{
    try{const item=await api('run/'+run)
    if(cancel)return
    J(item)
    if(item.status==='running')timeout=window.setTimeout(poll,650)
    else await refresh()
    }catch(e){if(!cancel)err(e)}
   }
   poll()
   return()=>{cancel=true;clearTimeout(timeout)}
 },[run])
 function stopRecording(){clearTimeout(timer.current);if(mic.current){mic.current(false);mic.current=null;M(false)}}
 function go(name:string){
   stopRecording();S(name);B(false);D('');E('');U('');J(null);Y(false);setEditingFeedback(false);window.scrollTo(0,0)
 }
 function open(id:string){go('Investigation');U(id)}
 function choose(p:Project,explore=false){scopeSet([]);P(p.id);localStorage.setItem('ghost-project',p.id);go(explore?screen:'New investigation')}
 function modal(name:string){D(name);E('');K(false)}
 function draft(p:Project,files:Scope[],text:string){
   choose(p);scopeSet(files);T(false);R(text.slice(0,3000));C('');V([])
 }
 async function importRepo(name:string,report=''){
   const p=await api('project',{kind:'account',name})
   await refresh();draft(p,[],report)
 }
 async function attach(kind:string, file?:File){
    L(true);E('')
    try{
      let p
      if(file){const form=new FormData();form.append('file',file);p=await api('zip',form)}
      else p=await api('project',{kind,name:url})
      await refresh();A('');choose(p)
    }catch(e){err(e)}finally{L(false)}
 }
 async function submit(text=report,scan=false,p=active,demo=false,exampleFeature=false){
   if(busy||!p)return
   E('');L(true)
   try{
     const evidence=demo||scan?'':video.map(x=>x.url?x.time+' '+x.text:x.text).join('\n')
     const wantFeature=!scan&&(demo?exampleFeature:feature)
     const info=await api('run',{project:p.id,report:text.trim(),evidence,scan,feature:wantFeature,files:demo||scan?[]:scope})
     R('');V([]);C('');T(false);scopeSet([]);open(info.id)
   }catch(e){err(e)}finally{L(false)}
 }
 async function speak(){
   if(mic.current){
    clearTimeout(timer.current);M(false);W('Transcribing locally')
    try{const stop=mic.current;mic.current=null;const words=await stop();R(x=>(x+' '+words).trim().slice(0,3000))}
    catch(e){err(e)}finally{W('')}
    return
   }
   E('');W('Requesting microphone')
   try{mic.current=await beginVoice();M(true);timer.current=window.setTimeout(()=>speak(),45000)}
   catch(e){err(e)}finally{W('')}
 }
 async function read(file:File){
   if(busy)return
   E('');W('Opening video');V([]);C('')
   try{const frames=await readClip(file,W);V(frames);C(file.name)
   if(!frames.some(f=>f.text))E('No visible text detected. Describe the problem before running.')}
   catch(e){err(e)}finally{W('')}
 }
 async function apply(){
   L(true)
   try{
    J(await api('run/'+run+'/apply',{action:dialog,acknowledge:checked}));D('');E('');await refresh()
   }catch(e){err(e)}finally{L(false)}
 }
 function refine(){
   if(!job||!viewed)return
   choose(viewed);R(job.report);T(result.request?.feature??result.feature??false)
   scopeSet(result.request?.files||[])
   V(job.evidence?[{time:'Saved text',text:job.evidence,url:''}]:[])
   C(job.evidence?'Saved video text':'')
   setTimeout(()=>area.current?.focus(),0)
 }
 function download(){
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([result.diff+'\n'],{type:'text/plain'}));a.download='ghostcommit-'+run.slice(0,7)+'.patch';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
 }
 const banner=error?<div className="error"><AlertCircle/><span>{error}</span><button aria-label="Dismiss" onClick={()=>E('')}><X/></button></div>:null
 const projects=(list:Project[])=><div className="list">{list.map(p=><button key={p.id} onClick={()=>choose(p,['Code explorer','Repository scan'].includes(screen))}><span className="round"><FolderGit2/></span><span className="grow"><b>{title(p)} {p.kind==='demo'&&<em>Sample</em>}</b><small title={p.path}>{p.path}</small><small>{p.branch||'Source snapshot'} · {p.files} source files</small></span>{p.id===active?.id?<Check/>:<ChevronRight/>}</button>)}</div>
 return <div className={'app '+(side?'menu':'')}>
 <aside>
   <button className="logo" onClick={()=>go('New investigation')}><img src="/assets/ghost.svg" alt=""/>GhostCommit</button>
   <button className="primary new" onClick={()=>{go('New investigation');R('');V([]);C('');T(false);scopeSet([]);setTimeout(()=>area.current?.focus(),0)}}><Plus/>New investigation</button>
   <nav>{[['Investigations',History],['Repositories',FolderGit2],['GitHub',Github],['Repository scan',ScanLine],['Code explorer',Network],['Local engine',Cpu]].map(([name,Icon]:any)=><button key={name} className={screen===name?'selected':''} onClick={()=>go(name)}><Icon/>{name}{name==='Investigations'&&home.history.length>0&&<em>{home.history.length}</em>}</button>)}</nav>
   <div className="recentNav"><label>Recent</label>
   {home.history.slice(0,6).map(h=><button className={run===h.id?'selected':''} key={h.id} onClick={()=>open(h.id)}><GitCommitHorizontal/><span>{h.title}</span></button>)}
   {!home.history.length&&<small>No investigations yet</small>}</div>
   <div className="bottom"><button onClick={()=>modal('guide')}><BookOpen/>How it works</button><div className="machine"><span className="device"><HardDrive/></span><div><b>Local workspace</b><small>On this computer</small></div></div></div>
 </aside>
 {side&&<div className="veil" onClick={()=>B(false)}/>}
 <div className="main">
 <header><div><button className="icon mobile" onClick={()=>B(!side)} aria-label="Open menu"><Menu/></button><button className="breadcrumb" onClick={()=>go('New investigation')}>Workspace</button><ChevronRight/><b>{screen}</b></div>
 <div><button className="local" onClick={()=>go('GitHub')}><Github/>GitHub</button><button className="local aiPill" onClick={()=>go('Local engine')}><i className={home.model?'ok':''}/>{home.model?'Local AI ready':'Local engine'}</button></div></header>
 <main>
 {error&&!dialog&&banner}
 {screen==='GitHub'&&<GitHubHub importRepo={importRepo}/>}
 {screen==='Code explorer'&&<Explorer key={active?.id} name={title(active)} project={active?.id} pick={()=>modal('pick')} draft={(files,text)=>draft(active,files,text)}/>}
 {screen==='Repository scan'&&active&&<Survey key={active.id} name={title(active)} project={active.id} pick={()=>modal('pick')} draft={(files,text)=>draft(active,files,text)} quick={()=>submit('',true)}/>}
 {screen==='New investigation'&&<>
   <div className="hero"><div><h1>{feature?'What should we build?':'What went wrong?'}</h1><p>{feature?'Describe a feature to add or change. Review the code before committing.':'Describe a bug, share a recording, or scan your code for issues.'}</p></div><Mascot/></div>
   <div className="mode"><button className={!feature?'active':''} onClick={()=>T(false)}><ScanLine/>Fix a bug</button><button className={feature?'active':''} onClick={()=>T(true)}><Plus/>Add or change a feature</button></div>
   <div className="composer" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(e.dataTransfer.files[0])read(e.dataTransfer.files[0])}}>
    <div className="repoRow">
     <button className="repoBtn" onClick={()=>modal('pick')}><FolderGit2/><b>{title(active)}</b><ChevronDown/></button>
     {active?.branch&&<span className="branch"><GitBranch/>{active.branch}</span>}
     {active?.kind==='demo'&&<em>Sample</em>}
     {!feature&&<button className="link right" disabled={busy||!active} onClick={()=>go('Repository scan')}><ScanLine/>Scan repository</button>}
    </div>
    <FilePlan files={scope} set={scopeSet}/>
    <textarea ref={area} aria-label="Request description" value={report} placeholder={feature?(scope.some(x=>x.adding)?'Describe the function or component for this new file…':'For example, add a Clear bag button that removes all items and resets the total…'):'For example, the cart total doesn’t update when I remove an item…'} maxLength={3000} onChange={e=>R(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&report.trim())submit()}}/>
    {clip&&<div className="attached"><div className="between"><b>{clip}</b><button onClick={()=>{V([]);C('')}}><X/></button></div>
    <div className="frames">{video.filter(f=>f.url).map(f=><figure key={f.time}><img src={f.url}/><figcaption>{f.time}</figcaption></figure>)}</div>
    <details><summary>Review extracted text</summary>{video.map(f=><p key={f.time}>{f.time} · {f.text||'No text detected'}</p>)}</details></div>}
    {work&&<div className="work"><Loader2 className="spin"/>{work}…</div>}
    <div className="controls">
     <input ref={upload} type="file" hidden accept="video/*" onChange={e=>{const file=e.target.files?.[0];if(file)read(file);e.target.value=''}}/>
     <button disabled={busy} title="Read four frames with offline OCR" onClick={()=>upload.current?.click()}><Video/>Attach video</button>
     <button disabled={!!work||loading||!home.voice} className={recording?'listening':''} onClick={speak}>{recording?<><Square/>Stop recording</>:<><Mic/>Voice</>}</button>
     <button className="primary right" disabled={busy||!active||scope.some(x=>!x.file.trim())||(feature?(!report.trim()):(!report.trim()&&!video.some(f=>f.text)))} onClick={()=>submit()}>{feature?'Draft change':'Investigate'} <ArrowRight/></button>
    </div>
   </div>
   <div className="hint"><ShieldCheck/>Changes wait for your approval. <button onClick={()=>modal('connect')}>Open your own repository <ArrowUpRight/></button></div>
   <div className="sectionTitle"><h2>{feature?'Try a sample feature':'Try a sample bug'}</h2><button className="link gray" disabled={busy} onClick={()=>attach('demo')}><RefreshCw/>Fresh sample</button></div>
   {feature?<button className="card featureCard" disabled={busy||!example} onClick={()=>submit('Add a Clear bag button to empty the shopping cart.',false,example,true,true)}><span className="glyph"><ShoppingBag/></span><div><b>Add a Clear bag button</b><small>Update Fieldnote Store and verify the new button in Chrome.</small></div><ArrowRight className="right"/></button>:<div className="cards">{examples.map(({name,icon:Icon,desc,text},i)=><button className={'card c'+i} key={name} disabled={busy||!example} onClick={()=>submit(text,false,example,true)}>
    <div className="between"><span className="glyph"><Icon/></span><ArrowUpRight/></div><b>{name}</b><span>{desc}</span>
   </button>)}</div>}
   <div className="sectionTitle"><h2>Recent investigations</h2><button className="link gray" onClick={()=>go('Investigations')}>View all<ArrowRight/></button></div>
   <List items={home.history.slice(0,3)} projects={home.projects} select={open}/>
 </>}
 {screen==='Investigations'&&<>
 <div className="pageTitle"><h1>Investigations</h1><p>Saved locally, including patch reviews and test results.</p></div>
 <input className="input" placeholder="Search by title, repository or status" value={filter} onChange={e=>Q(e.target.value)}/>
 <List items={home.history.filter(h=>(h.title+' '+h.name+' '+h.status).toLowerCase().includes(filter.toLowerCase()))} projects={home.projects} select={open}/></>}
 {screen==='Repositories'&&<>
 <div className="pageTitle between"><div><h1>Repositories</h1><p>Choose a local checkout or a source snapshot.</p></div><button className="primary" onClick={()=>modal('connect')}><Plus/>Add repository</button></div>
 {projects(home.projects)}</>}
 {screen==='Local engine'&&<>
 <div className="pageTitle"><h1>Local engine</h1><p>Analysis and speech recognition run on this laptop.</p></div>
 <div className="box"><h2>Installed components</h2>{[['Qwen2.5 Coder · 1.5B',home.model],['English speech · Vosk',home.voice],['Git',home.git],['Source parsing · ast-grep & Python AST',true],['Video text recognition · Tesseract',true]].map(([key,v])=><div key={String(key)} className="row"><span>{key}</span><b>{v?'Installed':'Unavailable'}</b></div>)}</div>
 <div className="box"><h2>Scope and privacy</h2><p>Each review supports 24 files. Repository scan indexes up to 2,500 eligible files or 24 MB, with 512 KB per file. It shows exclusions and the check type for each file. Deep AI review reads every indexed section and can be stopped.</p><p>Reports, extracted text and both versions of each edited file are saved to the local SQLite history. Delete a run from its review page to remove its history entry. Original recordings and microphone audio are not retained.</p><p>Imported snapshots are parsed without executing their scripts. Repository tests require a trusted local Git checkout and explicit permission. GitHub publishing requires a separate review.</p></div></>}
 {screen==='Investigation'&&<>
 <div className="sectionTitle runTitle"><button className="link gray" onClick={()=>go('Investigations')}><ArrowLeft/>Investigations</button>
 {job&&job.status!=='running'&&<button className="link gray" onClick={()=>modal('delete')}><Trash2/>Delete run</button>}</div>
 {!job?<div className="empty"><Loader2 className="spin"/>Loading…</div>:<>
 <div className="between"><h1 className="jobTitle">{job.title}</h1><Badge s={job.status}/></div>
 <div className="jobMeta"><FolderGit2/>{title(viewed)} · {fmt(job.created)}</div>
 {job.status==='running'?<div className="box running"><h2><Loader2 className="spin"/>{job.stage}</h2>{steps.map((s,i)=><div key={s} className={'step '+(i<=job.step?'done':'')}>{i<job.step?<Check/>:i===job.step?<Loader2 className="spin"/>:<Clock/>}{s}</div>)}</div>:
 job.status==='error'?<div className="box"><h2>Couldn’t prepare a patch</h2><p>{job.stage}</p><button className="secondary" onClick={refine}>Refine report</button></div>:<>
 {(result.published||result.decision||['applied','committed'].includes(job.status))&&<div className="box lead"><div className="between"><h2><Lightbulb/>{result.feature?'Feature change':'Diagnosis'}</h2><em>{result.engine}</em></div>
 <p>{result.why}</p><div className="detail"><FileCode2/>{result.file} · line {result.line}</div>
 {result.origin&&<div className="detail"><GitCommitHorizontal/>Last touched by {result.origin}</div>}</div>}
 <Suite result={result}/>
 <Respond key={'feedback'+job.id} job={job} open={open} onEditing={setEditingFeedback} update={item=>{J(item);refresh().catch(err)}}/>
 <Changes result={result} download={download}/>
 {!result.suite&&<div className="box">
 <div className="between"><h2><ShieldCheck/>Verification</h2><em>{result.verification}</em></div>
 {result.tests.length>0?<>{result.tests.map((trial:any,i:number)=>i%2?null:<div key={i}>
 <p>{trial.file&&trial.file+' · '}{trial.example||('Expected '+trial.expected)}</p>
 <div className="evidence">{result.tests.slice(i,i+2).map((v:any,j:number)=><div key={j}><h3>{j?'After':'Before'}<span className={v.pass?'pass':'fail'}>{v.observed}</span></h3>{result.verification==='Playwright'&&<Evidence id={run} side={j?'after':'before'}/>}</div>)}</div></div>)}
 <p>{result.verification==='Playwright'?'Both browser runs also check the opening bag and total.':'Only the displayed examples were checked with a restricted code evaluator.'}</p></>:<p>Parsing passed. No behavior test has run. Review the diff and run project tests before merging.</p>}
 {job.status==='blocked'&&<p>A failed or unreproduced check blocks applying this change.</p>}</div>}
 {result.impact&&<div className="box"><div className="between"><h2><Network/>Change impact</h2><em>{result.impact.total} dependent files</em></div>
 <p>{result.impact.tests.length?'Related tests · '+result.impact.tests.join(', '):'No test files found through local imports. Check behavior separately.'}</p>
 {result.impact.paths.length>0&&<details><summary>Trace dependencies</summary>{result.impact.paths.map((path:string[],i:number)=><small key={i}>{path.join(' ← ')}</small>)}</details>}</div>}
 <div className="box analysis"><button className="between" onClick={()=>Y(!expanded)}><h2><Layers/>Source analysis</h2><span>{result.count} files · {result.symbols} symbols <ChevronDown/></span></button>
 {expanded&&<><p>{result.findings} pattern findings. {result.limited?'Reached the local scan limit. ':''}Files ranked by relevance to the report.</p>
 {result.ranked.map((r:any)=><div className="row" key={r.file}><b>{r.file}</b><span>{r.symbols} symbols · {r.score} relevance</span></div>)}
 {job.report&&<p>Report · {job.report}</p>}{job.evidence&&<p>Extracted text · {job.evidence}</p>}</>}</div>
 {viewed&&!result.decision&&!editingFeedback&&<RepositoryActions key={job.id} job={job} project={viewed} update={item=>{J(item);refresh().catch(err)}}/>}
 {viewed&&result.request&&!result.published&&!result.decision&&!editingFeedback&&<button className="secondary" onClick={refine}><RefreshCw/>Refine request</button>}
 {!editingFeedback&&['verified','review'].includes(job.status)&&viewed&&result.suite?.passed!==false&&<div className="actionBar">
 {['local','demo'].includes(viewed.kind)?<><button className="secondary" onClick={()=>modal('apply')}>Apply only</button>
 {result.head&&result.branch&&<button className="primary" onClick={()=>modal('commit')}><GitCommitHorizontal/>Apply & commit</button>}</>:<button className="primary" onClick={download}><Download/>Download patch</button>}</div>}
 {['committed','applied'].includes(job.status)&&<div className="box success"><CheckCircle2/> {job.revision?'Local commit '+job.revision+' on '+result.branch:'Applied locally'} · {files.length} file(s)</div>}
 </>}</>}
 </>}
 </main></div>
 {dialog==='pick'&&<Dialog name="Choose repository" close={()=>modal('')}>{projects(home.projects)}<button className="primary full" onClick={()=>modal('connect')}><Plus/>Open repository</button></Dialog>}
 {dialog==='connect'&&<Dialog name="Open repository" close={()=>modal('')}>
 <div className="tabs">{[['local','Local path'],['github','GitHub'],['zip','Upload ZIP']].map(([id,name])=><button key={id} onClick={()=>{F(id);A('');E('')}} className={source===id?'active':''}>{name}</button>)}</div>
 {source==='zip'?<><p>Import source files only. Download proposed patches and apply them to the original project yourself.</p><input aria-label="Upload ZIP" type="file" accept=".zip" onChange={e=>{const f=e.target.files?.[0];if(f)attach('zip',f)}}/></>:<>
 {source==='github'&&<button className="secondary full" onClick={()=>go('GitHub')}><Github/>Sign in or browse my repositories</button>}
 <p>{source==='local'?'Paste the full path of a trusted project on this laptop. For a local commit, select the root of a Git checkout.':'Or import a public GitHub URL without signing in. Use the GitHub page for private repositories.'}</p>
 <input className="input" placeholder={source==='local'?'C:\\Projects\\my-app':'https://github.com/owner/project'} value={url} onChange={e=>A(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&url&&!loading)attach(source)}} autoFocus/>
 <button className="primary full" disabled={loading||!url.trim()} onClick={()=>attach(source)}>{loading?<Loader2 className="spin"/>:<FolderOpen/>}Open repository</button></>}
 {banner}</Dialog>}
 {['apply','commit'].includes(dialog)&&viewed&&<Dialog name={dialog==='commit'?'Commit this change locally?':'Apply this change?'} close={()=>modal('')}>
 <p>{viewed.path}</p>{files.map((item:any)=><small key={item.file}>{item.adding?'Create':'Edit'} · {item.file}</small>)}
 <p>{dialog==='commit'?'This applies all '+files.length+' file changes and creates one commit on '+result.branch+'. Nothing will be pushed.':'This applies the reviewed changes together. Git history stays untouched.'}</p>
 {job?.status==='review'&&<p className="warn">Review coverage before proceeding. Some requested behavior may be untested.</p>}
 <label className="verify"><input type="checkbox" checked={checked} onChange={e=>K(e.target.checked)}/>I reviewed the diff and trust this repository.</label>
 <button className="primary full" disabled={!checked||loading} onClick={apply}>{loading?<Loader2 className="spin"/>:<Check/>}{dialog==='commit'?'Confirm local commit':'Confirm edit'}</button>{banner}</Dialog>}
 {dialog==='delete'&&<Dialog name="Delete this investigation?" close={()=>modal('')}><p>The saved result and test images will be removed. Applied changes and Git commits stay in place.</p><button className="primary full" onClick={async()=>{try{await api('run/'+run,undefined,'DELETE');await refresh();go('Investigations')}catch(e){err(e)}}}>Delete run</button>{banner}</Dialog>}
 {dialog==='guide'&&<Dialog name="How GhostCommit works" close={()=>modal('')}>
 <h3>1. Choose the source</h3><p>Try a sample bug for an immediate browser test. For your own code, open a local folder, public GitHub project or ZIP.</p>
 <h3>2. Describe the failure</h3><p>Use Voice or type what happened and what you expected. Attach a video to extract visible text from four frames. Name the file or function if possible. You can also request an exact edit such as replace "teh" with "the" in app.ts.</p>
 <h3>3. Review the proposal</h3><p>Choose individual paths and tasks, or let the model and syntax rules plan a change set. Every selected file must pass parsing. Samples run in Chrome. For your own code, try boundary examples such as eligible(17) = false and eligible(18) = true to check a simple function.</p>
 <h3>4. Give feedback</h3><p>Type a correction in the proposal and press Enter. In a multi-file draft, try “skip src/config.ts”. Type “No thanks” to reject the entire draft. A replacement needs a new review.</p>
 <h3>5. Test and publish</h3><p>For trusted Git checkouts, run tests against both versions. Download a combined patch, apply the files together or commit locally. Review GitHub push offers a new branch, a pull request, or an explicitly confirmed direct commit where permitted.</p>
 <h3>6. Explore the project</h3><p>GitHub opens your accessible repositories and issues. Code explorer follows imports, locates related tests and lets you choose the files for a request.</p></Dialog>}
 </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
