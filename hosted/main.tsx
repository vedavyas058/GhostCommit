import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight,BookOpen,Check,ChevronRight,CircleAlert,FileCode2,GitBranch,GitCommitHorizontal,Github,KeyRound,Loader2,LockKeyhole,Menu,ScanLine,Search,ShieldCheck,Sparkles,TerminalSquare,X} from 'lucide-react'
import {Mascot} from '../web/art'
import {github,models,propose,secret,Project,Source,Entry,Change} from './api'
import {analyze,diff,Issue,repairs} from './analyze'
import {beginLogin,pending,session} from './session'
import {localDraft} from './local'
import './style.css'

const repo='https://github.com/vedavyas058/GhostCommit'
const sample:Source[]=[
 ['src/cart.ts','export function hasItems(items: string[]) {\n  return items.lenght > 0\n}\n'],
 ['src/prices.ts','export function isMissing(price: number) {\n  return price === NaN\n}\n'],
 ['web/orders.ts',"export const load = () => fetch('/api/orders')\n"],
 ['api/orders.py',"@app.post('/api/orders')\ndef create_order():\n    return {'status': 'pending'}\n"],
 ['tests/cart.test.ts',"import {hasItems} from '../src/cart'\nexpect(hasItems([])).toBe(false)\n"],
 ['README.md','# Fieldnote Store\nExample files for your first GhostCommit review.\n']
].map(([path,text])=>({path,text,mode:'100644',sha:'',size:text.length,type:'blob'}))
const sandbox:Project={name:'Fieldnote Store',branch:'main',head:'',tree:'',files:sample,excluded:0,truncated:false,write:false}
const soft=(str:string)=>str.replace(/[\u202a-\u202e\u2066-\u2069]/g,'�')
function App(){
 const [token,setToken]=useState(''),[user,setUser]=useState(''),[input,setInput]=useState(''),[names,setNames]=useState<string[]>([]),[page,setPage]=useState(1)
 const [app,setApp]=useState(''),[accounts,setAccounts]=useState<{id:number,login:string}[]>([]),[installation,setInstallation]=useState(0)
 const [local,setLocal]=useState(false)
 const [panel,setPanel]=useState(''),[name,setName]=useState(''),[branch,setBranch]=useState(''),[p,setP]=useState<Project|null>(null)
 const [apiKey,setApiKey]=useState(''),[model,setModel]=useState(''),[options,setOptions]=useState<string[]>([])
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[query,setQuery]=useState(''),[limit,setLimit]=useState(50)
 const [selected,setSelected]=useState<string[]>([]),[sources,setSources]=useState<Source[]>([]),[issues,setIssues]=useState<Issue[]>([])
 const [task,setTask]=useState(''),[changes,setChanges]=useState<Change[]>([]),[summary,setSummary]=useState(''),[checks,setChecks]=useState('')
 const [direct,setDirect]=useState(false),[accepted,setAccepted]=useState(false),[message,setMessage]=useState(''),[destination,setDestination]=useState('')
 const [url,setUrl]=useState(''),[editor,setEditor]=useState(-1),[body,setBody]=useState(''),[blocked,setBlocked]=useState<string[]>([])
 const [report,setReport]=useState(''),[mk,setMk]=useState(''),[filesShown,setFilesShown]=useState(false)
 const stop=useRef(false), review=useRef<HTMLElement>(null), work=useRef<HTMLElement>(null)
 const demo=p===sandbox
 const team=github(token)
 const rows=p?.files.filter(f=>f.path.toLowerCase().includes(query.toLowerCase()))||[]
 const scope=selected.map(path=>sources.find(f=>f.path===path)).filter((f):f is Source=>!!f)
 const bytes=scope.reduce((n,f)=>n+f.size,0)
 const target=direct?p?.branch:destination
 function resetDraft(){setChanges([]);setSummary('');setChecks('');setAccepted(false);setDirect(false);setUrl('');setEditor(-1);setBlocked([]);setMessage('')}
 function changeSelection(paths:string[]){if(paths.length>24){setError('Choose up to 24 paths.');return}setSelected(paths);resetDraft();setError('')}
 function show(view:string){setError('');setInput('');setMk('');setPanel(view)}
 async function act(label:string,fn:()=>Promise<void>){
  if(busy)return
  setError('');setBusy(label)
  try{await fn()}catch(e){setError(e instanceof Error?e.message:'Request failed. Please retry.')}
  finally{setBusy('')}
 }
 function load(project:Project){
  setP(project);setSources(project===sandbox?sample:[]);setIssues([]);setTask('');setQuery('');setLimit(50);setReport('')
  changeSelection(project===sandbox?sample.map(f=>f.path):[]);setFilesShown(false);setPanel('')
 }
 async function login(){
  const value=input.trim()
  if(!value.startsWith('github_pat_'))throw Error('Use a fine-grained GitHub token for the selected repositories.')
  const client=github(value),identity=await client.login()
  setUser(identity);setToken(value);setInput('');setPanel('repo');setPage(1)
  setNames(await client.list())
 }
 async function chooseAccount(client:ReturnType<typeof github>,id:number){
  setInstallation(id);setName('');setBranch('');setPage(1);setNames([])
  if(id)setNames(await client.installed(id))
 }
 async function discover(client:ReturnType<typeof github>){
  const list=await client.installations()
  setAccounts(list)
  await chooseAccount(client,list.find(a=>a.id===installation)?.id||list[0]?.id||0)
 }
 function connect(){if(user)show('repo');else beginLogin()}
 async function logout(){
  let ok=true
  try{if(app)await session({action:'logout',token})}catch{ok=false}
  location.replace(location.origin+(ok?'/':'/?signedout=local'))
 }
 useEffect(()=>{
  const q=pending()
  if(!q){
   if(location.search.includes('signedout=local')){history.replaceState(null,'','/');setError('Cleared the tab. GitHub could not confirm revocation. Check your authorized apps on GitHub.')}
   return
  }
  if(q.error){setPanel('login');setError(q.error);return}
  if(q.installed){beginLogin();return}
  act('Completing GitHub sign-in',async()=>{
   const data=await session({code:q.code!,state:q.state!})
   const client=github(data.token),identity=await client.login()
   setApp(data.slug);setUser(identity);setToken(data.token);setPanel('repo')
   await discover(client)
  })
 },[])
 async function fetchFiles(entries:Entry[],scan=false){
  if(!p)throw Error('Open a project first.')
  if(!entries.length)throw Error('Choose at least one file.')
  const wanted:Entry[]=[]
  let size=0
  for(const e of entries){
   if(size+e.size>24000000)continue
   wanted.push(e);size+=e.size
  }
  if(!scan&&wanted.length!==entries.length)throw Error('Choose less than 24 MB of source.')
  const cache=new Map(sources.map(f=>[f.path,f]))
  let done=0
  stop.current=false
  for(let i=0;i<wanted.length&&!stop.current;i+=4){
   const group=wanted.slice(i,i+4)
   const loaded=await Promise.all(group.map(f=>cache.get(f.path)||team.read(p,f)))
   for(const f of loaded)cache.set(f.path,f)
   done+=loaded.length;setBusy('Reading files · '+done+' / '+wanted.length)
   if(i%40===0)await new Promise(r=>setTimeout(r,1))
  }
  const all=[...cache.values()]
  setSources(all)
  return wanted.slice(0,done).map(f=>cache.get(f.path)!)
 }
 async function scan(){
  if(!p)return
  const list=await fetchFiles(p.files,true)
  setBusy('Checking code');const found=await analyze(list)
  setIssues(found);setReport(list.length+' of '+p.files.length+' indexed files checked · '+found.length+' findings.'+(list.length<p.files.length?' Partial scan.':''))
 }
 async function draft(items:Change[],title:string,hint:string){
  if(!items.length)throw Error(title||'No changes found.')
  if(items.length>24)throw Error('Narrow the selection to 24 files.')
  const flags=await analyze(items.map(c=>({...c.file,text:c.after})))
  setBlocked(flags.filter(i=>i.error).map(i=>i.path+' · L'+i.line+' · '+i.message))
  setChanges(items);setSummary(title);setChecks(hint);setAccepted(false);setDirect(false);setUrl('')
  setDestination('ghostcommit/'+crypto.randomUUID().slice(0,8))
  setMessage(title.split('\n')[0].slice(0,100));setEditor(-1);setPanel('')
  setTimeout(()=>review.current?.scrollIntoView({behavior:'smooth',block:'start'}),50)
 }
 async function rules(){
  const list=await fetchFiles(p!.files.filter(f=>selected.includes(f.path)))
  const found=await analyze(list),items=repairs(list,found)
  if(!items.length)throw Error('No automatic fixes found. Try a manual edit or describe a change for the AI.')
  await draft(items,'Fix '+found.filter(i=>i.edit).length+' code issues in '+items.length+' files',found.filter(i=>i.edit).map(i=>i.path+' · '+i.message).join('\n'))
 }
 async function prepareAI(onDevice=false){
  setLocal(onDevice)
  const list=await fetchFiles(p!.files.filter(f=>selected.includes(f.path)))
  if(list.length!==selected.length)throw Error('The selection was only partially read. Try again.')
  show('send')
 }
 async function ask(){
  setAccepted(false)
  const response=local?await localDraft(task,scope):await propose(apiKey,model,task,scope,changes)
  await draft(response.changes,response.summary,response.checks)
 }
 async function commit(){
  if(!accepted||!p||!target||demo||url||blocked.length)return
  setAccepted(false)
  const link=await team.publish(p,changes,message,target)
  setUrl(link)
 }
 function chooseModel(v:string){setModel(v);setAccepted(false)}
 useEffect(()=>{if(!panel)return;const handler=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)show('')};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[panel,busy])
 const external={target:'_blank',rel:'noopener noreferrer'}
 const feedback=error&&<div role="alert"><CircleAlert/>{error}<button className="icon" onClick={()=>setError('')} aria-label="Dismiss"><X/></button></div>
 return <>
 <header><div className="bar">
 <div className="brand"><img src="/ghost.svg" alt=""/>GhostCommit</div>
 <nav><button className="plain" disabled={!!busy} onClick={()=>show('cli')}><TerminalSquare/>Terminal</button>
 <button className="plain" disabled={!!busy} onClick={()=>show('key')}><KeyRound/>{apiKey?'AI connected':'AI key'}</button>
 <button className="dark" disabled={!!busy} onClick={connect}><Github/>{user||'Sign in with GitHub'}</button></nav>
 </div></header>
 <main>
 {!p?<><div className="intro"><div className="eyebrow"><span/> GHOSTCOMMIT FOR GITHUB</div>
 <h1>Find the bug.<br/><strong>Review the fix.</strong></h1>
 <p>Trace a problem across files, inspect the proposed changes and commit to GitHub when you’re ready.</p>
 <div className="actions"><button className="primary" disabled={!!busy} onClick={connect}><Github/>{user?'Choose repository':'Sign in with GitHub'}</button>
 <button disabled={!!busy} onClick={()=>load(sandbox)}>Try sample <ArrowRight/></button></div>
 {!user&&<small className="loginNote">Choose repositories on GitHub the first time. <button className="plain" disabled={!!busy} onClick={()=>show('login')}>Use a token instead</button></small>}</div>
 <div className="visual"><Mascot/><div className="preview"><div><FileCode2/>src/cart.ts <small>Suggested fix</small></div>
 <code className="removed">− return items.lenght &gt; 0</code><code className="added">+ return items.length &gt; 0</code>
 <div><GitBranch/>main<small><ShieldCheck/> Awaiting review</small></div></div></div>
 <section className="steps">
 <article><div><ScanLine/></div><h3>Scan the project</h3><p>Follow issues from a frontend request to its handler, including tests and configuration.</p></article>
 <article><div><Sparkles/></div><h3>Draft across files</h3><p>Use built-in repairs, edit by hand or connect a Gemini key for a custom change.</p></article>
 <article><div><GitCommitHorizontal/></div><h3>Approve one commit</h3><p>Review every changed line. Choose a new branch or update a branch you can write to.</p></article></section></>:
 <div className="workspace">
 <section className="heading"><div><div className="eyebrow">{demo?'DISPOSABLE SAMPLE':'GITHUB PROJECT'}</div><h2>{p.name}</h2><span><GitBranch/> {p.branch} {p.head.slice(0,8)} · {p.files.length} indexed · {p.excluded} skipped</span></div>
 <button disabled={!!busy} onClick={()=>demo?load(sandbox):show('repo')}>{demo?'Reset sample':'Open repository'}</button>
 <button className="primary" disabled={!!busy||!p.files.length} onClick={()=>act('Scanning',scan)}><ScanLine/>Scan all files</button></section>
 {demo&&<p className="notice">Try <b>Draft repairs</b> to fix two files. Use a connected model for a custom edit. <button className="plain" disabled={!!busy} onClick={connect}>Open GitHub <ArrowRight/></button></p>}
 {!demo&&<p>Scanning reads up to 24 MB directly from GitHub and may use one API request per file. {p.truncated&&'The GitHub tree is incomplete. '}{!p.write&&'This project is read-only for this account.'}</p>}
 {report&&<section className="panel results"><h3>{report}</h3><p>Static checks only. Review possible issues before editing.</p>
 {issues.slice(0,100).map((i,j)=><button key={j} className="issue" disabled={!!busy} onClick={()=>{changeSelection([i.path]);setTask('Investigate line '+i.line+' in '+i.path+'. '+i.message);work.current?.scrollIntoView()}}><code>{i.path} · L{i.line}</code><span>{i.message}</span><ChevronRight/></button>)}
 {issues.length>100&&<p>Showing the first 100 findings.</p>}</section>}
 <div className="layout">
 <section className="panel fileList"><div className="line"><h3>Files</h3><span>{selected.length} / 24</span><button className="plain" disabled={!!busy} onClick={()=>changeSelection([])}>Clear</button></div>
 <input placeholder="Filter files" aria-label="Filter files" value={query} onChange={e=>{setQuery(e.target.value);setLimit(50)}}/>
 <div className="paths">{rows.slice(0,limit).map(f=><label key={f.path}><input type="checkbox" checked={selected.includes(f.path)} disabled={!!busy||!!url} onChange={()=>changeSelection(selected.includes(f.path)?selected.filter(k=>k!==f.path):[...selected,f.path])}/>{f.path}</label>)}
 {rows.length>limit&&<button onClick={()=>setLimit(limit+100)}>More files</button>}{!rows.length&&<p>No matching files.</p>}</div></section>
 <section ref={work} className="panel task"><h3>What should change?</h3><p>Choose the files to inspect. Each draft stays here until you approve a commit.</p>
 <textarea aria-label="Change request" placeholder="Describe a bug or feature, expected behavior and edge cases…" value={task} maxLength={5000} disabled={!!busy||!!url} onChange={e=>{setTask(e.target.value);setAccepted(false)}}/>
 <div className="actions">
 <button className="primary" disabled={!!busy||!!url||!selected.length} onClick={()=>!apiKey?show('key'):!task.trim()?setError('Describe a change first.'):act('Reading selection',()=>prepareAI())}><Sparkles/>{!apiKey?'Connect Gemini':changes.length?'Revise with AI':'Draft with AI'}</button>
 <button disabled={!!busy||!!url||!selected.length} onClick={()=>act('Reading selection',()=>prepareAI(true))}>Local AI</button>
 <button disabled={!!busy||!!url||!selected.length} onClick={()=>act('Checking the selection',rules)}>Draft repairs</button>
 <button className="plain" disabled={!!busy||!!url||!selected.length} onClick={()=>act('Reading selected files',async()=>{await fetchFiles(p.files.filter(f=>selected.includes(f.path)));setFilesShown(true)})}>View & edit</button>
 </div><small>Built-in repairs cover common JS and TypeScript mistakes. No AI key needed.</small>
 {filesShown&&scope.map((f,i)=><button key={f.path} className="issue" disabled={!!busy||!!url} onClick={()=>{setEditor(i);setBody(changes.find(c=>c.file===f)?.after||f.text);show('edit')}}>{f.path}<ChevronRight/></button>)}
 </section></div>
 {changes.length>0&&<section className="panel proposal" ref={review}><div className="line"><h3>{changes.length} changed {changes.length===1?'file':'files'}</h3>{!url&&<button disabled={!!busy} onClick={resetDraft}>Discard draft</button>}</div>
 <h2>{summary}</h2><p className="checks">{checks}</p>
 {changes.map(c=><article key={c.file.path}><h4><FileCode2/>{c.file.path}</h4><pre>{soft(diff(c)).split('\n').map((s,i)=><code key={i} className={s.startsWith('+')?'added':s.startsWith('-')?'removed':''}>{s+'\n'}</code>)}</pre></article>)}
 <p>Static review only. JavaScript, TypeScript and JSON get syntax checks. Project tests have not run. Use the terminal for tests.</p>
 {blocked.length>0?<div role="alert">Blocked by checks. {blocked.join(' · ')}</div>:demo?<p className="notice">Sample complete. Connect GitHub to work on your own repository.</p>:url?<a href={url} {...external}>Commit published on {target} ↗</a>:!p.write?<p>This account has read-only access.</p>:<>
 <label>Commit message<input disabled={!!busy} value={message} maxLength={150} onChange={e=>{setMessage(e.target.value);setAccepted(false)}}/></label>
 <label>Destination<select value={direct?'direct':'new'} disabled={!!busy} onChange={e=>{setDirect(e.target.value==='direct');setAccepted(false)}}><option value="new">New branch · {destination}</option><option value="direct">Direct commit · {p.branch}</option></select></label>
 <label className="approval"><input type="checkbox" disabled={!!busy} checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>I reviewed this diff and approve one commit to {p.name} on {target}.</label>
 <button className="primary" disabled={!accepted||!message.trim()||!!busy} onClick={()=>act('Publishing reviewed changes',commit)}><GitCommitHorizontal/>Commit to {target}</button></>}
 </section>}
 </div>}
 </main>
 <footer><span><LockKeyhole/> GitHub sign-in uses Vercel. Repository requests go directly to GitHub.</span><a href={repo} {...external}><BookOpen/> Source & setup</a></footer>
 {!panel&&feedback}
 {panel&&<div className="overlay"><div role="dialog" aria-modal="true" className={'modal '+(panel==='edit'?'wide':'')}>
 <button className="close icon" disabled={!!busy} onClick={()=>show('')} aria-label="Close"><X/></button>
 {panel==='login'&&<><Github/><h2>Connect GitHub</h2><p>Sign in on GitHub, then create a short-lived fine-grained token. Select only the repositories you want to work on.</p>
 <a href="https://github.com/settings/personal-access-tokens/new?name=GhostCommit&expires_in=7" {...external}>Create a GitHub token ↗</a>
 <p>Choose <b>Contents → Read and write</b> to commit, or read-only to scan. Never enter your GitHub password.</p>
 <label>Fine-grained token<input type="password" autoComplete="off" value={input} onChange={e=>setInput(e.target.value)} placeholder="github_pat_…"/></label>
 <button className="primary" disabled={!!busy||!input.trim()} onClick={()=>act('Connecting to GitHub',login)}>Sign in with token <ArrowRight/></button>
 <p>GitHub receives the token directly. Reload or sign out to clear it from this app.</p></>}
 {panel==='repo'&&<><h2>Open a repository</h2><p>Signed in as <b>{user}</b>. Reopening replaces any unsaved draft.</p>
 {app&&<>{accounts.length>0&&<label>Installation<select value={installation} disabled={!!busy} onChange={e=>act('Reading projects',()=>chooseAccount(team,Number(e.target.value)))}>{accounts.map(a=><option value={a.id} key={a.id}>{a.login}</option>)}</select></label>}
 {!accounts.length&&<p>Install GhostCommit on GitHub and choose only the repositories you want to edit. Then return here and refresh.</p>}
 <div className="actions"><a href={'https://github.com/apps/'+app+'/installations/new'} {...external}>Choose repositories on GitHub ↗</a>
 <button className="plain" disabled={!!busy} onClick={()=>act('Reading projects',()=>discover(team))}>Refresh access</button></div></>}
 <label>Repository<input list="repos" placeholder="owner/repository" value={name} onChange={e=>setName(e.target.value)}/></label>
 <datalist id="repos">{names.map(n=><option key={n} value={n}/>)}</datalist>
 <div className="repos">{names.filter(n=>n.toLowerCase().includes(name.toLowerCase())).map(n=><button key={n} onClick={()=>{setName(n);setBranch('')}}>{n}</button>)}
 {names.length===page*50&&<button disabled={!!busy} onClick={()=>act('Reading repositories',async()=>{setNames([...names,...await (app?team.installed(installation,page+1):team.list(page+1))]);setPage(page+1)})}>More repositories</button>}</div>
 <label>Branch<input placeholder="Default branch" value={branch} onChange={e=>setBranch(e.target.value)}/></label>
 <div className="actions"><button className="primary" disabled={!name||!!busy} onClick={()=>act('Indexing repository',async()=>load(await team.open(name.trim(),branch.trim())))}>Open project</button>
 <button disabled={!!busy} onClick={()=>act('Signing out',logout)}>Sign out & clear</button></div></>}
 {panel==='key'&&<><KeyRound/><h2>Connect Gemini</h2><p>Optional for natural-language edits. Scanning, manual changes and built-in repairs work without a key.</p>
 <a {...external} href="https://aistudio.google.com/apikey">Get a Gemini API key ↗</a><p>Use a restricted key. Your Google account’s quotas and charges apply. The key goes directly to Google for model discovery and approved requests.</p>
 <label>Gemini API key<input type="password" autoComplete="off" placeholder="Paste a key for this tab" value={mk} onChange={e=>setMk(e.target.value)}/></label>
 <button disabled={!mk.trim()||!!busy} className="primary" onClick={()=>act('Checking the key',async()=>{const available=await models(mk.trim());if(!available.length)throw Error('No compatible text model found.');setApiKey(mk.trim());setMk('');setOptions(available);chooseModel(available[0])})}>Check key & list models</button>
 {apiKey&&<><label>Model<select value={model} onChange={e=>chooseModel(e.target.value)}>{options.map(n=><option key={n}>{n}</option>)}</select></label>
 <div className="actions"><button className="primary" disabled={!!busy} onClick={()=>show('')}>Done</button><button disabled={!!busy} onClick={()=>{setApiKey('');setOptions([]);chooseModel('');show('')}}>Disconnect AI</button></div></>}</>}
 {panel==='send'&&<>{local?<><h2>Use the local Qwen model</h2><p>Start the companion from your installed GhostCommit folder. Keep the terminal open and allow the local window.</p><pre>python ghostcommit.py bridge</pre><p>The first file below is the repair target. Other selections provide context. Review the files before sending them to this computer.</p></>:<><h2>Send selected code to Google?</h2><p>{model} will receive the request, these files and any prior draft. Only send code you’re authorized to share. Review for secrets first.</p></>}
 <div className="repos">{scope.map(f=><div key={f.path}>{f.path}</div>)}</div><p>{bytes.toLocaleString()} source bytes · {local?'Processed on this computer':'Provider fees may apply'}</p>
 <button disabled={!!busy} className="primary" onClick={()=>act('Drafting edits',ask)}>{local?'Draft with local AI':'Send & draft'}</button></>}
 {panel==='edit'&&scope[editor]&&<><h2>{scope[editor].path}</h2><textarea aria-label="Source code" className="code" spellCheck={false} value={body} disabled={!!busy} onChange={e=>setBody(e.target.value)}/>
 <button disabled={!!busy||!body.trim()||secret(body)} className="primary" onClick={()=>act('Checking changes',async()=>{
 const file=scope[editor],after=file.text.includes('\r\n')?body.replace(/\r?\n/g,'\r\n'):body
 const items=changes.filter(c=>c.file!==file)
 if(after!==file.text)items.push({file,after})
 if(items.length)await draft(items,'Update '+items.map(c=>c.file.path).join(', '),'Manually edited in this tab.')
 else{resetDraft();show('')}
 })}>Review changes</button>{secret(body)&&<p>Potential credential detected. Remove it before proceeding.</p>}</>}
 {panel==='cli'&&<><TerminalSquare/><h2>Work from a terminal</h2><p>Use Python 3.12, Node.js 20+ and Git. Run these commands in a new directory.</p>
 <pre>git clone {repo}.git{'\n'}cd GhostCommit{'\n'}npm ci{'\n'}python ghostcommit.py scan ../my-app{'\n'}python ghostcommit.py fix ../my-app --apply</pre>
 <p>Replace ../my-app with your project path. The last command previews code repairs and asks before writing. See the setup guide for the offline AI model and test runners.</p>
 <a {...external} href={repo+'#terminal'}>Terminal guide ↗</a></>}
 {feedback}
 </div></div>}
 {busy&&<div className="busy" role="status"><Loader2/>{busy}{busy.startsWith('Reading files')&&<button onClick={()=>{stop.current=true}}>Stop</button>}</div>}
 </>
}
if(window.self===window.top)createRoot(document.getElementById('root')!).render(<App/>)
else document.body.textContent='Open GhostCommit in a separate tab.'
