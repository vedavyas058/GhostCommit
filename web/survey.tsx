import React,{useEffect,useState} from 'react'
import {ArrowRight,CheckCircle2,FileCode2,ScanLine,Loader2,RefreshCw,BrainCircuit,Square,ChevronDown} from 'lucide-react'
import {api} from './media'
import type {Scope} from './changes'
import './survey.css'
type Finding={file:string,line:number,message:string,kind:string,action:string,editable:boolean,level:string,layer:string,quote?:string}
type Unit={file:string,layer:string,checks:string,lines:number,parts:number,editable:boolean,imports:number,users:number}
type Deep={state:string,id:string,total:number,done:number,completed:number,failed:number,error:string,file:string,findings:Finding[]}
type Check={file:string,line:number,test:string,example:string,passed:boolean,actual:string}
type Call={file:string,line:number,path:string,method:string,server:string,serverLine:number,route:string,expected:string,matched:boolean}
type Report={total:number,bytes:number,lines:number,edges:number,parts:number,symbols:number,parsed:number,
 counts:Record<string,number>,reasons:Record<string,number>,skipped:{file:string,reason:string}[],skippedCount:number,limited:boolean,
 findings:Finding[],files:Unit[],formulas:Check[],calls:Call[],model:boolean,deep?:Deep}
const explain=(x:unknown)=>x instanceof Error?x.message:String(x)
const pages=['Findings','Files','Behavior checks','Skipped','API calls']
export function Survey({project,name,pick,draft,quick}:{project:string,name:string,pick:()=>void,draft:(f:Scope[],text:string)=>void,quick:()=>void}){
 const [data,D]=useState<Report|null>(null),[deep,A]=useState<Deep|null>(null),[busy,B]=useState(false),[error,E]=useState('')
 const [tab,T]=useState(0),[query,Q]=useState(''),[area,L]=useState('All'),[limit,M]=useState(30),[stopping,X]=useState(false)
 const base='project/'+project+'/'
 async function run(){
   if(!project||busy)return
   B(true);E('');T(0);Q('');L('All');M(30)
   try{const response=await api(base+'survey');D(response);A(response.deep||null)}
   catch(e){D(null);E(explain(e))}finally{B(false)}
 }
 useEffect(()=>{run()},[project])
 const running=deep?.state==='running'
 useEffect(()=>{
   if(!deep||!running)return
   let disposed=false
   const timer=setTimeout(async()=>{
     try{const state=await api(base+'deep/'+deep.id);if(!disposed)A(state)}
     catch(e){if(!disposed){A(null);E(explain(e))}}
   },1500)
   return ()=>{disposed=true;clearTimeout(timer)}
 },[deep])
 async function toggle(){
   E('');B(true);X(running)
   try{A(await api(base+'deep'+(running?'/'+deep?.id+'/stop':''),{}))}
   catch(e){E(explain(e));X(false)}finally{B(false)}
 }
 function switchTab(i:number){T(i);M(30);Q('');L('All')}
 function filter(row:any){
   return (area==='All'||area===row.layer)&&[row.file,row.kind,row.message,row.reason,row.example,row.checks,row.test,row.path,row.method,row.route,row.expected,row.server].join(' ').toLowerCase().includes(query.toLowerCase())
 }
 const findings=[...data?.findings||[],...deep?.findings||[]]
 const groups=[findings,data?.files||[],data?.formulas||[],data?.skipped||[],data?.calls||[]]
 const rows=groups[tab].filter(filter)
 const numbers=[findings.length,data?.total,data?.formulas.length,data?.skippedCount,data?.calls.length]
 return <>
 <div className="pageTitle"><h1>Repository scan</h1><p>Follow a finding to its file, check the evidence and choose what to fix.</p></div>
 <div className="box surveyHeader">
 <div className="between"><button className="link" onClick={pick}><FileCode2/>{name}<ChevronDown/></button>
 <button className="link gray" onClick={run} disabled={busy||running||!project}>{busy?<Loader2 className="spin"/>:<RefreshCw/>}Rescan</button></div>
 {!data&&busy&&<p>Reading files, tracing imports and checking code examples…</p>}
 {data&&<>
 <div className="metrics">{[[data.total,'Indexed files'],[data.lines,'Lines'],[data.parsed,'Parsed files'],[data.edges,'Connections'],[data.symbols,'Symbols']].map(([v,k])=><div key={k}><b>{v.toLocaleString()}</b><small>{k}</small></div>)}</div>
 <div className="strips">{Object.entries(data.counts).map(([k,v],i)=><span key={k} title={k+' · '+v} style={{flex:v,background:colors[i%colors.length]}}/>)}</div>
 <div className="scanLegend">{Object.entries(data.counts).map(([k,v],i)=><button key={k} onClick={()=>{switchTab(1);L(k)}}><i style={{background:colors[i%colors.length]}}/>{k} <b>{v}</b></button>)}</div>
 <small>{data.bytes<1000000?(data.bytes/1000).toFixed(1)+' KB':(data.bytes/1000000).toFixed(2)+' MB'} · All indexed files received static checks. {data.total-data.parsed} received text checks only. No project code was executed.</small>
 {data.limited&&<p className="warn">Size limits excluded some files. Check Skipped for details.</p>}
 </>}
 </div>
 {error&&<div className="error">{error}</div>}
 {data&&<>
 <div className="box deepReview"><div className="between"><h2><BrainCircuit/>Deep AI review</h2>
 <button className={running?'secondary':'primary'} disabled={!data.model||busy||(running&&stopping)||!data.parts} onClick={toggle}>{running?<><Square/>{stopping?'Stopping…':'Stop review'}</>:<><ScanLine/>{deep?'Review again':'Review all files'}</>}</button></div>
 {deep?<><div className="scanProgress"><span style={{width:100*deep.done/Math.max(1,deep.total)+'%'}}/></div>
 <small>{running?'Reviewing '+deep.file:deep.state==='stopped'?'Stopped':deep.state==='error'?'Review interrupted':'Review complete'} · {deep.done}/{deep.total} sections · {deep.completed} files reviewed · {deep.failed} failed sections</small>
 {deep.error&&<small>Last error · {deep.error}</small>}</>:<p>{data.model?'The local AI will read '+data.parts+' sections, with nearby imports and tests for context. Large projects may take hours. You can stop after the current section.':'The local model is unavailable. Static checks are still available.'}</p>}
 <small>The model rechecks each quoted finding against the available code and suggests a test. Verify the result before applying a fix.</small>
 </div>
 <div className="scanTabs">{pages.map((page,i)=><button key={i} className={i===tab?'active':''} onClick={()=>switchTab(i)}>{page} <em>{numbers[i]}</em></button>)}</div>
 <div className="query"><input className="input" value={query} onChange={e=>{Q(e.target.value);M(30)}} placeholder={'Search '+pages[tab].toLowerCase()}/>
 {tab<2&&<select className="scopeSelect" value={area} onChange={e=>{L(e.target.value);M(30)}} aria-label="Project area"><option value="All">All areas</option>{Object.keys(data.counts).map(k=><option key={k}>{k}</option>)}</select>}</div>
 {tab===3&&<p>{Object.entries(data.reasons).map(([k,v])=>k+' · '+v).join(' / ')}{data.skippedCount>500?' · Showing the first 500 paths.':''} A skipped directory counts once.</p>}
 {tab===4&&<small>These requests have a possible local handler. Dynamic paths, external URLs and proxies may be missing.</small>}
 {tab===2&&<small>Checks supported return values and conditions in Python and JS/TS tests using a restricted expression evaluator. Run the project’s test suite for full verification.</small>}
 {tab===0&&data.findings.some(f=>f.kind==='Code rule')&&<button className="link" onClick={quick}>Draft fixes for detected code rules <ArrowRight/></button>}
 <div className="surveyRows">{rows.slice(0,limit).map((item:any,i:number)=><div className="row" key={i+item.file}>
 <div className="grow">
 {tab===0&&<><em className={'issue'+item.level}>{item.kind}</em> <small>{item.layer}</small></>}
 <b>{item.file}{tab===0||tab===4?' · L'+item.line:''}</b>
 {tab===0&&<><p>{item.message}</p>{item.quote&&<code>{item.quote}</code>}</>}
 {tab===1&&<small>{item.layer} · {item.checks} · {item.lines} lines · {item.parts} AI sections · {item.users} dependents</small>}
 {tab===2&&<><p>{item.example} · observed {item.actual}</p><small>{item.test} · L{item.line}</small></>}
 {tab===3&&<small>{item.reason}</small>}
 {tab===4&&<><p>{item.method} {item.path} → {item.expected} {item.route}</p><small>{item.server} · L{item.serverLine}</small></>}
 </div>
 {tab===0&&(item.editable?<button className="secondary" onClick={()=>draft(item.kind==='Sample scenario'?[]:[{file:item.file,instruction:'',adding:false}],item.action||'Investigate line '+item.line+' in '+item.file+'. '+item.message)}>Draft fix <ArrowRight/></button>:<em>Review only</em>)}
 {tab===1&&item.editable&&<button className="link" onClick={()=>draft([{file:item.file,instruction:'',adding:false}],'')}>Choose file <ArrowRight/></button>}
 {tab===2&&<em className={item.passed?'issueOK':'issueError'}>{item.passed?'Matched':'Mismatch'}</em>}
 {tab===4&&<em className={item.matched?'issueOK':'issueWarning'}>{item.matched?'Method matches':'Check method'}</em>}
 </div>)}</div>
 {!rows.length&&<div className="empty">{query||area!=='All'?'No matches in this view.':tab===0?'No findings from the completed checks. Other behavior may still need testing.':tab===2?'No supported test examples were found.':'No entries.'}</div>}
 {rows.length>limit&&<button className="secondary full" onClick={()=>M(limit+50)}>Show more · {rows.length-limit} remaining</button>}
 </>}
 </>
}
const colors=['#6649d7','#19947e','#e0a64d','#5f89d8','#dc7797','#8c9cbb','#805673']
