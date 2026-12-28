import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,ChevronDown,Code2,Download,FileCode2,GitBranch,Github,Layers,Loader2,Plus,Play,ShieldCheck,Trash2,X} from 'lucide-react'
import {api} from './media'

export type Scope={file:string,adding:boolean,instruction:string}
export function Respond({job,update,open,onEditing}:{job:any,update:(j:any)=>void,open:(id:string)=>void,onEditing:(active:boolean)=>void}){
 const [note,setNote]=useState(''),[pending,wait]=useState(false),[error,fail]=useState('')
 const r=job.result,choice=r.decision
 const files=r.changes||[r]
 const decline=/^(?:please\s+)?(?:no(?: thanks)?|cancel|stop|reject|discard|never mind|nevermind|(?:i\s+)?(?:don['’]?t|do not)\s+(?:want (?:it|this|that|these changes)|(?:do|apply|push|publish|commit) (?:it|this|that|these changes))|(?:reject|discard|cancel) (?:it|this|that|this proposal|these changes))[\s.!]*$/i.test(note.trim())
 async function send(action:string){
   if(pending)return
   wait(true);fail('');onEditing(true)
   try{
     const item=await api('run/'+job.id+'/feedback',{action,text:note.trim()})
     update(item);onEditing(false)
     if(item.result.decision.next)open(item.result.decision.next)
   }catch(e){fail(e instanceof Error?e.message:String(e));onEditing(!!note.trim())}finally{wait(false)}
 }
 if(choice)return <div className="box"><h2>{choice.next?'Replaced by a new draft':'Proposal rejected'}</h2><p>{choice.text}</p><small>This version cannot be applied or published. Your repository is unchanged by this decision.</small>{choice.next&&<button className="link" onClick={()=>open(choice.next)}>Open revised request <ArrowRight/></button>}</div>
 if(r.published||!['review','verified','blocked'].includes(job.status))return null
 return <div className="box respond">
 <div className="between"><h2><Layers/>{r.parent?'Revised proposal':'What GhostCommit prepared'}</h2><em>{r.engine}</em></div>
 {r.parent&&<div className="revisionNote"><small>Your feedback</small><p>{job.report}</p><button className="link" onClick={()=>open(r.parent)}>View previous draft</button></div>}
 {r.excluded?.map((n:string)=><small key={n}>Left unchanged · {n}</small>)}
 {files.map((f:any)=>{
   const lines=f.diff.split('\n').slice(2)
   const add=lines.filter((x:string)=>x.startsWith('+')),del=lines.filter((x:string)=>x.startsWith('-'))
   return <div className="reviewFile" key={f.file}>
    <div className="between"><b>{f.adding?'Create':'Edit'} {f.file}</b><small>+{add.length} −{del.length}</small></div>
    <p>{f.why}</p>
    {add.length===1&&del.length===1&&<div className="previewLine"><code>{del[0].slice(1).trim()}</code><ArrowRight/><code>{add[0].slice(1).trim()}</code></div>}
   </div>
 })}
 <div className="reviewState">
 <span><ShieldCheck/>{r.suite?(r.suite.passed?'Repository tests passed':'Repository tests failed'):job.status==='blocked'?'Checks failed. This version is blocked.':r.tests?.length?r.verification+' passed':'Static checks only. Behavior is untested.'}</span>
 <small>Draft only. No files applied, committed or pushed.</small></div>
 <label htmlFor="feedbackBox">What would you like to change?</label>
 <textarea id="feedbackBox" value={note} disabled={pending} maxLength={800} aria-label="Feedback on this proposal" onChange={e=>{setNote(e.target.value);onEditing(!!e.target.value.trim())}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&note.trim()){e.preventDefault();send(decline?'reject':'revise')}}} placeholder={files.length>1?'Describe a correction, type “skip '+files[0].file+'”, or type “no” to reject.':'Describe a correction, or type “no” to reject this draft.'}/>
 <div className="deliveryActions"><button disabled={pending||!note.trim()} className="primary" onClick={()=>send(decline?'reject':'revise')}>{pending?<Loader2 className="spin"/>:<ArrowRight/>}{decline?'Reject this draft':'Request revision'}</button>
 {!decline&&<button disabled={pending} className="link gray" onClick={()=>send('reject')}>Reject proposal</button>}</div>
 <small>Enter sends feedback. Shift + Enter adds a line. Revisions need fresh approval.</small>
 {error&&<div className="error">{error}</div>}</div>
}
export function FilePlan({files,set}:{files:Scope[],set:(v:Scope[])=>void}){
 const next=()=>set([...files,{file:'',adding:false,instruction:''}])
 const edit=(i:number,v:Partial<Scope>)=>set(files.map((x,n)=>i===n?{...x,...v}:x))
 return <div className="scope">
 <div className="between">
 <span><Layers/>{files.length?files.length+' of 24 files':'Auto-select related files'}</span>
 <button disabled={files.length>=24} onClick={next}><Plus/>{files.length?'Another file':'Choose files'}</button></div>
 {files.map((item,i)=><div className="scopeRow" key={i}>
 <select value={item.adding?'add':'edit'} onChange={e=>edit(i,{adding:e.target.value==='add'})} aria-label={'Action '+(i+1)}><option value="edit">Edit</option><option value="add">Create</option></select>
 <input value={item.file} aria-label={'File '+(i+1)} placeholder="src/Cart.tsx" onChange={e=>edit(i,{file:e.target.value})}/>
 <input value={item.instruction} maxLength={750} aria-label={'Task '+(i+1)} placeholder="Optional instructions for this file" onChange={e=>edit(i,{instruction:e.target.value})}/>
 <button className="icon" aria-label="Remove target" onClick={()=>set(files.filter((_,j)=>i!==j))}><X/></button>
 </div>)}
 </div>
}

function Diff({p}:{p:any}){
 const lines=p.diff.split('\n')
 return <details className="fileDiff" open={lines.length<28}>
 <summary><FileCode2/><b>{p.file}</b><em>{p.adding?'New':'Edit'}</em>
 <span className="numbers"><b>+{lines.slice(2).filter((s:string)=>s.startsWith('+')).length}</b> −{lines.slice(2).filter((s:string)=>s.startsWith('-')).length}</span><ChevronDown/></summary>
 <p>{p.why}</p>
 <pre>{lines.map((line:string,i:number)=><div key={i} className={i<2||line.startsWith('@@')?'dim':line.startsWith('+')?'added':line.startsWith('-')?'removed':''}>{line||' '}</div>)}</pre>
 </details>
}
export function Changes({result,download}:{result:any,download:()=>void}){
 const files=result.changes||[result]
 return <div className="box changes"><div className="between"><h2><Layers/>Changes across {files.length} {files.length===1?'file':'files'}</h2>
 <button className="link gray" onClick={download}><Download/>Full patch</button></div>
 {files.map((p:any)=><Diff key={p.file} p={p}/>)}</div>
}
function CheckResult({r,title}:{r:any,title:string}){
 const pass=r.output.match(/^# pass (\d+)/m)?.[1]
 const count=r.output.match(/^# tests (\d+)/m)?.[1]
 return <div className={'testOutcome '+(r.passed?'green':'orange')}><div className="between"><b>{title}</b><small>{r.seconds}s</small></div>
 <strong>{pass&&count?pass+' / '+count+' passed':r.passed?'Command passed':'Command failed'}</strong>
 <details><summary>View output</summary><pre>{r.output||'No console output.'}</pre></details></div>
}

export function Suite({result}:{result:any}){
 const suite=result.suite
 return <>{!!result.diagnostics?.length&&<div className="box"><h2>Cross-file checks failed</h2>{result.diagnostics.map((s:string)=><p key={s}>{s}</p>)}</div>}
 {suite&&<div className="box"><div className="between"><h2><ShieldCheck/>Repository tests</h2><em>{suite.kind==='node'?'node --test':suite.kind}</em></div>
 <div className="evidence"><CheckResult title="Original" r={suite.baseline}/><CheckResult title="Proposed" r={suite.candidate}/></div>
 {suite.shared?.length>0&&<small>Both runs use the proposed test setup · {suite.shared.join(', ')}</small>}
 {!suite.passed&&<p className="warn">Resolve failing tests before applying or publishing.</p>}</div>}</>
}

export function RepositoryActions({job,project,update}:{job:any,project:any,update:(j:any)=>void}){
 const [dialog,show]=useState(''),[runner,R]=useState('node'),[consent,C]=useState(false)
 const [posting,L]=useState(false),[preview,P]=useState<any>(null),[error,E]=useState('')
 const [pr,O]=useState(false),[title,T]=useState(job.title.slice(0,110))
 const [direct,setDirect]=useState(false),[destination,typeDestination]=useState('')
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{if(dialog)ref.current?.showModal()},[dialog])
 function start(d:string){if(posting)return;show(d);C(false);P(null);E('');setDirect(false);typeDestination('')}
 const result=job.result,plan=preview?.plan,receipt=result.published
 const available=job.status!=='blocked'&&result.suite?.passed!==false
 const canTest=project.kind==='local'&&result.head&&['review','verified'].includes(job.status)
 const files=result.changes||[result]
 async function send(action:string,body:any){
   L(true);E('');typeDestination('')
   try{
     const data=await api('run/'+job.id+'/'+action,body)
     if(action==='preview'){P(data);C(false)}
     else{update(data);show('');P(null);C(false)}
   }catch(e){E(e instanceof Error?e.message:String(e));C(false);P(null)}
   finally{L(false)}
 }
 if(!['github','local'].includes(project.kind))return null
 return <>
 <div className="box delivery"><div className="between"><h2><GitBranch/>Review & publish</h2>
 {receipt&&<em>Published</em>}</div>
 {receipt?<p><a href={receipt.url} target="_blank" rel="noreferrer">{receipt.target} · {receipt.branch}</a>
 {receipt.pr&&<> · <a target="_blank" rel="noreferrer" href={receipt.pr}>Open pull request</a></>}{receipt.warning}</p>:<>
 <p>Review the exact files and GitHub destination before publishing. New branches are the default.</p>
 <div className="deliveryActions">
 {canTest&&<button className="secondary" onClick={()=>start('test')}><Play/>Run repository tests</button>}
 {(project.kind==='github'||!!result.head)&&<button className="primary" disabled={!available} onClick={()=>start('github')}><Github/>Review GitHub push</button>}</div></>}
 </div>
 {dialog&&<dialog ref={ref} onCancel={e=>{e.preventDefault();start('')}}><div className="inside">
 <div className="between"><h2>{dialog==='test'?'Run local tests':plan?'Approve publication':'GitHub preview'}</h2><button className="icon" onClick={()=>start('')} disabled={posting} aria-label="Close review"><X/></button></div>
 {dialog==='test'?<>
 <p>{project.path}</p><select className="input" value={runner} onChange={e=>R(e.target.value)}>
 <option value="node">node --test</option><option value="npm">npm test</option><option value="unittest">Python unittest</option><option value="pytest">Python pytest</option></select>
 <p>Runs the original and proposed code in temporary folders. New tests are included in both. Dependencies must already be installed.</p>
 <p className="warn">These commands run with your Windows user permissions and can access files and the network. Temporary folders do not sandbox untrusted code.</p>
 <label className="verify"><input type="checkbox" checked={consent} onChange={e=>C(e.target.checked)}/>I trust this checkout, dependencies and proposed code.</label>
 <button className="primary full" disabled={posting||!consent} onClick={()=>send('test',{runner,trusted:true})}>{posting?<Loader2 className="spin"/>:<Play/>}Run both versions</button>
 </>:!plan?<>
 <p>Read the destination and compare the original files with GitHub. This step sends no code and makes no remote changes.</p>
 <small>Commit title</small><input className="input" maxLength={110} value={title} onChange={e=>T(e.target.value)}/>
 <small>Publish to</small>
 <select className="input" disabled={posting} aria-label="GitHub destination" value={direct?'direct':pr?'pull':'new'} onChange={e=>{setDirect(e.target.value==='direct');O(e.target.value==='pull')}}>
 <option value="new">New branch</option><option value="pull">New branch and pull request</option><option value="direct">Default branch · direct commit</option></select>
 {direct?<p className="warn">A direct commit immediately updates the default branch and may trigger a deployment. Repository rules still apply.</p>:<p>Without write access, GhostCommit proposes a fork and pull request where permitted.</p>}
 <button className="primary full" disabled={posting||!title.trim()} onClick={()=>send('preview',{pr,title,direct})}>{posting?<Loader2 className="spin"/>:<Github/>}Check destination</button>
 </>:<>
 <div className="summaryPush">
 <small>Signed in as {plan.actor} · {plan.private?'Private':'Public'}</small>
 <b>{plan.target}</b><code>{plan.branch}</code>
 <small>Base · {plan.source} / {plan.base} @ {plan.head.slice(0,9)}</small>
 </div>
 <p><b>{plan.title}</b></p>
 {plan.direct?<p className="warn">This updates {plan.base} directly. No pull request or additional review will follow.</p>:<p>{plan.createFork?'Creates a fork and a new branch. ':'Creates a new branch. '}{plan.openPR?'Opens a pull request into '+plan.source+' / '+plan.base+'.':'No pull request will be created.'} The default branch stays unchanged.</p>}
 {plan.openPR&&<small>{plan.description}</small>}
 {files.map((item:any)=><div className="row" key={item.file}><span>{item.file}</span><em>{item.adding?'New':'Edit'}</em></div>)}
 <p>{result.suite?.passed?'The repository command passed.':'The full repository suite has not passed here.'} Publishing sends these complete changed files to GitHub. It may trigger CI.</p>
 {plan.direct&&<label>Type <b>{plan.target}@{plan.base}</b> to confirm<input className="input" autoComplete="off" value={destination} onChange={e=>typeDestination(e.target.value)}/></label>}
 <label className="verify"><input type="checkbox" checked={consent} onChange={e=>C(e.target.checked)}/>I reviewed all {files.length} files and approve this exact GitHub action.</label>
 <button className="primary full" disabled={posting||!consent||(plan.direct&&destination!==plan.target+'@'+plan.base)} onClick={()=>send('publish',{ticket:preview.ticket,approve:true,destination})}>{posting?<Loader2 className="spin"/>:<Github/>}{plan.direct?'Commit directly to '+plan.base:plan.openPR?'Push & open pull request':'Push new branch'}</button>
 </>}
 {error&&<div className="error">{error}</div>}
 </div></dialog>}
 </>
}
