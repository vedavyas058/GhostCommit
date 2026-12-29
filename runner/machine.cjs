const {Writable}=require('node:stream')
const {respondError}=require('./auth.cjs')
const {secret}=require('../hosted/edits.cjs')
const {overlay}=require('./archive.cjs')
const root='/vercel/sandbox'
const blocked=msg=>respondError(422,msg)
function plan(files,changes,targets=[]){
 const names=[...files.keys()]
 const read=path=>files.get(path)?.content.toString('utf8')||''
 const installs=[],tests=[],manifests=new Set()
 let coverage=''
 const add=(list,cwd,cmd,...args)=>list.push({cwd,cmd,args})
 const manifest=path=>{try{return JSON.parse(read(path))}catch{throw blocked('Invalid package.json or lockfile.')}}
 const packages=names.filter(n=>/(^|\/)package\.json$/.test(n))
 const pkg=files.has('package.json')?manifest('package.json'):{}
 const hasTest=p=>typeof p.scripts?.test==='string'&&!p.scripts.test.includes('no test specified')
 const workspaces=!!pkg.workspaces
 const nodeRoots=hasTest(pkg)||workspaces?['package.json']:packages.filter(path=>hasTest(manifest(path)))
 if(nodeRoots.length>8)throw blocked('More than eight independent Node packages. Define a root test script for this workspace.')
 for(const path of nodeRoots){
  const cwd=path.slice(0,-12),lock=cwd+'package-lock.json'
  const config=manifest(path)
  if(config.dependencies||config.devDependencies||config.workspaces||files.has(lock)){
   if(!files.has(lock))throw blocked('A package-lock.json is needed to install Node dependencies reproducibly.')
   const json=manifest(lock)
   if(!json.packages)throw blocked('Use an npm lockfile version 2 or later.')
   for(const item of Object.values(json.packages)){
    if(item.resolved&&!item.link&&!item.resolved.startsWith('https://registry.npmjs.org/'))
     throw blocked('Only public npm registry packages are supported for server checks.')
    if(item.link&&(!/^[\w@./-]+$/.test(item.resolved)||item.resolved.includes('..')||item.resolved.startsWith('/')))
     throw blocked('Unsupported workspace link in the lockfile.')
   }
   manifests.add(lock);manifests.add(path)
   if(config.workspaces)for(const sub of packages)if(json.packages[sub.slice(0,-13)])manifests.add(sub)
   add(installs,cwd,'npm','ci','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=1')
  }
  if(hasTest(config))add(tests,cwd,'npm','test')
  else if(packages.some(p=>hasTest(manifest(p))))add(tests,cwd,'npm','test','--workspaces','--if-present')
 }
 if(!tests.length&&names.some(n=>/\.(test|spec)\.[cm]?js$/.test(n)))add(tests,'','node','--test')
 const py=names.filter(p=>/(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/.test(p))
 const pytest=files.has('pytest.ini')||/\[tool.pytest/.test(read('pyproject.toml'))||py.some(p=>/^(?:from pytest|import pytest|def test_)/m.test(read(p)))
 const touched=new Set([...changes.map(c=>c.path),...targets].filter(p=>p.endsWith('.py')))
 const sibling=path=>path.replace(/[^/]+$/,base=>'check_'+base)
 const checks=names.filter(path=>/(?:^|\/)check_[^/]+\.py$/.test(path)&&files.has(path.replace(/(^|\/)check_([^/]+)$/,'$1$2'))&&
  (touched.has(path.replace(/(^|\/)check_([^/]+)$/,'$1$2'))||/\b(?:assert|FAIL|AssertionError)\b/.test(read(path))))
 const needsPython=[...touched].some(path=>!checks.includes(sibling(path)))
 if(py.length&&(!hasTest(pkg)||pytest||files.has('pyproject.toml')||needsPython)){
  const requirements=read('requirements.txt')
  if(requirements.split(/\r?\n/).some(line=>line.trim()&&!/^\s*(?:#.*|[\w.-]+(?:\[[\w,.-]+\])?(?:[~=!<>.,\d\w+-]+)?)\s*$/.test(line)))
   throw blocked('Python dependencies must use simple public PyPI requirements.')
  if(requirements)manifests.add('requirements.txt')
  if(requirements||pytest)add(installs,'','uv','pip','install','--only-binary',':all:','--target',root+'/.deps',...(requirements?['-r','requirements.txt']:[]),...(pytest?['pytest']:[]))
  if(pytest)add(tests,'','python3','-m','pytest','-q')
  else add(tests,'','python3','-m','unittest','discover','-s',py.every(p=>p.startsWith('tests/'))?'tests':'.','-v')
 }else if(py.length)coverage='Using the root npm suite and detected module checks. '+py.length+' Python test files were also found. Separate unittest discovery did not run.'
 for(const check of checks)add(tests,'','python3','./'+check)
 if(!tests.length)throw blocked('No supported test suite found. Add an npm test script, Node tests, pytest or unittest tests.')
 if(tests.length>10)throw blocked('Too many independent test commands. Group checks under an npm test script.')
 return {installs,tests,manifests,coverage}
}

function scrub(text){
 return text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g,'').replace(/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/g,' ')
 .split('\n').map(line=>secret(line)||/(?:token|secret|password|api.?key|authorization)\s*[:=]|https?:\/\/[^\s/]+@/i.test(line)?'[redacted]':line.slice(0,350)).join('\n').trim()
}
async function command(box,step,setup=false){
 const {cwd,cmd,args}=step
 let output=''
 const capture=new Writable({write(chunk,_enc,done){output=(output+chunk.toString()).slice(-20000);done()}})
 const start=Date.now()
 const proc=await box.runCommand({
  cmd:'timeout',args:['-k','3s',setup?'75s':'105s',cmd,...args],cwd:root+(cwd?'/'+cwd:''),
  env:{CI:'true',NO_COLOR:'1',PYTHONPATH:root+'/.deps',PYTHONDONTWRITEBYTECODE:'1'},
  stdout:capture,stderr:capture
 })
 const log=scrub(output)
 const empty=/\bRan 0 tests?\b|(?:^|\n)[#ℹ] tests 0\b|No tests found|no tests ran/i.test(log)
 const ok=proc.exitCode===0&&!empty
 const lines=log.split('\n')
 const excerpt=ok?lines.slice(-9).join('\n'):[...new Set([...lines.filter(l=>/error|assert|FAIL|not ok|expected|actual|\.py["':]|\.([cm]?js|ts):\d/i.test(l)).slice(0,16),...lines.slice(-18)])].join('\n')
 return {stage:setup?'setup':'test',command:(cwd?'['+cwd+'] ':'')+[cmd,...args].join(' '),exit:proc.exitCode,
  ms:Date.now()-start,ok,log:(empty?'No tests were discovered.\n':'')+excerpt.slice(0,3400)}
}
async function upload(box,items){
 let batch=[],bytes=0
 for(const file of items){
  if(batch.length&&(bytes+file.content.length>3500000||batch.length===750)){
   await box.writeFiles(batch);batch=[];bytes=0
  }
  batch.push({...file,path:root+'/'+file.path});bytes+=file.content.length
 }
 if(batch.length)await box.writeFiles(batch)
}
async function execute(files,changes,create,targets=[]){
 const {installs,tests,manifests,coverage}=plan(files,changes,targets)
 // Never let a patch rewrite the command used to verify itself.
 for(const {path} of changes){
  if(manifests.has(path)||/(^|\/)(?:package(?:-lock)?\.json|pyproject\.toml|pytest\.ini|requirements\.txt|\.npmrc)$/.test(path))
   throw blocked('Test configuration or dependency edits require independent verification.')
 }
 overlay(files,changes)
 const opts={timeout:205000,persistent:false,resources:{vcpus:1},networkPolicy:installs.length?
  {allow:['registry.npmjs.org','pypi.org','files.pythonhosted.org']}:'deny-all'}
 const steps=[]
 const box=await create(opts)
 try{
  await box.mkDir(root)
  if(installs.length){
   await upload(box,[...manifests].map(path=>files.get(path)))
   for(const item of installs){
    const run=await command(box,item,true);steps.push(run)
    if(!run.ok)return {state:'blocked',steps}
   }
   await box.update({networkPolicy:'deny-all'})
  }
  await upload(box,files.values())
  for(const item of tests){
   const run=await command(box,item);steps.push(run)
   if([124,137].includes(run.exit))return {state:'blocked',steps}
  }
  const failed=steps.filter(s=>!s.ok)
  const state=!failed.length?'passed':failed.some(s=>s.exit===0||[126,127].includes(s.exit)||/No module named|Cannot find module|command not found|ENETUNREACH/i.test(s.log))?'blocked':'failed'
  return {state,steps,coverage}
 }finally{await box.stop()}
}
module.exports={plan,scrub,execute}
