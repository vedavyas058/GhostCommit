const fs=require('node:fs')
const {createHash}=require('node:crypto')
const {pipeline}=require('node:stream/promises')
const path=require('node:path')
const sha256='cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046'
const url='https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/f86cb2c1fa58255f8052cc32aeede1b7482d4361/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf?download=true'
const model=path.resolve('cloud/qwen.gguf')
async function verified(file){
 if(!fs.existsSync(file)||fs.statSync(file).size!==1117320768)return false
 const hash=createHash('sha256')
 for await(const chunk of fs.createReadStream(file))hash.update(chunk)
 return hash.digest('hex')===sha256
}
async function build(){
 if(!await verified(model)){
  for(let attempt=1;attempt<=3;attempt++){
   try{
    const res=await fetch(url,{signal:AbortSignal.timeout(180000)})
    if(!res.ok)throw Error('Qwen download failed with status '+res.status)
    await pipeline(res.body,fs.createWriteStream(model+'.part'))
    if(!await verified(model+'.part'))throw Error('Incorrect Qwen checksum')
    fs.renameSync(model+'.part',model)
    break
   }catch(err){
    if(attempt===3)throw err
    await new Promise(done=>setTimeout(done,attempt*2000))
   }
  }
 }
 console.log('Verified hosted model weights')
 if(process.env.GHOSTCOMMIT_SMOKE==='1'){
  const {generate}=await import('../cloud/runtime.mjs')
  const patch=await generate({request:'Correct the spelling of the greeting to Hello.',files:[{path:'hello.js',source:'const msg = "Helo"\n'}]},AbortSignal.timeout(120000))
  if(!patch.edits.some(e=>e.replacement.includes('Hello')))throw Error('Hosted model failed synthetic edit check')
  console.log('Hosted model passed a synthetic edit check')
 }
}
build().catch(e=>{console.error(e.message);process.exitCode=1})
