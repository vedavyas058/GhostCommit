import {secret,Source} from './api'
const endpoint='http://127.0.0.1:5181'
type Draft={changes:{file:Source,after:string}[],summary:string,checks:string}
export function localDraft(task:string,files:Source[]):Promise<Draft>{
 const file=files[0]
 if(!file||!/\.(?:[cm]?[jt]sx?|py|css|html)$/.test(file.path))throw Error('Select a Python, JavaScript, TypeScript, CSS or HTML file first.')
 if(secret(task)||files.some(f=>secret(f.text)))throw Error('Remove possible credentials before sending.')
 const data={task:task.trim(),files:files.map(({path,text})=>({path,text}))}
 if(JSON.stringify(data).length>180000)throw Error('Select less than 180,000 characters of code.')
 const win=window.open(endpoint+'/','_blank','popup,width=520,height=420')
 if(!win)throw Error('Allow popups for the local companion, then retry.')
 return new Promise((resolve,reject)=>{
  let submitted=false
  function finish(){
   window.removeEventListener('message',receive)
   clearTimeout(timeout);clearInterval(closed)
   if(win&&!win.closed)win.close()
  }
  function fail(reason:string){finish();reject(new Error(reason))}
  const timeout=setTimeout(()=>fail('Run python ghostcommit.py bridge on this computer and retry.'),14000)
  const closed=setInterval(()=>{if(win.closed)fail('The local AI window was closed.')},700)
  function receive(event:MessageEvent){
   if(event.origin!==endpoint||event.source!==win)return
   if(event.data?.type==='gc-ready'&&!submitted){
    submitted=true
    clearTimeout(timeout)
    win!.postMessage({type:'gc-request',data},endpoint)
   }else if(submitted&&event.data?.type==='gc-result'){
    const result=event.data.result
    if(result?.error)return fail(result.error)
    if(!result||typeof result.after!=='string'||!result.after.trim()||result.after===file.text||secret(result.after))return fail('The local model did not produce a usable draft.')
    const after=file.text.includes('\r\n')?result.after.replace(/\r?\n/g,'\r\n'):result.after
    finish()
    resolve({changes:[{file,after}],summary:String(result.summary),checks:String(result.checks)})
   }
  }
  window.addEventListener('message',receive)
 })
}
