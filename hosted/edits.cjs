const eligible=(f)=>f.type==='blob'&&/^100(644|755)$/.test(f.mode)&&f.size<=512000&&
 !/(^|\/)(?:\.(?!github\/)|node_modules\/|vendor\/|target\/|coverage\/|dist\/|build\/|generated\/|venv\/)|secret|credential|private[_-]?key|service[-_]?account|\.min\.|\.bundle\.|-lock\.json|[\\\u0000-\u001f\u202a-\u202e\u2066-\u2069]/i.test(f.path)&&
 /(?:\.(?:tsx?|jsx?|mjs|cjs|vue|svelte|astro|py|rb|php|c|cc|cpp|h|hpp|cs|java|kt|go|swift|rs|dart|css|less|scss|html?|xml|sql|prisma|graphql|mdx?|rst|txt|json|toml|ya?ml|sh|ps1|lua|gradle|tf|ini)|(?:^|\/)(?:Dockerfile|Makefile))$/i.test(f.path)
const secret=(text)=>/(?:-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|(?:Bearer\s+|xox[bp]-)[\w.-]{20,}|github_pat_[\w]{20,}|gh[pousr]_[\w]{24,}|AIza[\w-]{28,}|sk-[\w-]{25,}|(?:api[_-]?key|password|passcode|client[_-]?secret|access[_-]?token|refresh[_-]?token)\s*["']?\s*[:=]\s*['"][^'"\s]{10,}['"])/i.test(text)
const newPath=path=>typeof path==='string'&&path.length<=240&&/^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(path)&&
 !/(^|\/)(?:package\.json|vercel\.json|render\.ya?ml|Dockerfile|Makefile|.*\.config\.[cm]?[jt]s|.*\.sh|.*\.ps1)$/i.test(path)&&
 eligible({path,mode:'100644',type:'blob',size:0})
function resolveEdits(files,edits){
 const groups=new Map()
 for(const item of edits){
  const f=files.find(x=>x.path===item.path)
  if(f?.isNew&&newPath(f.path)&&f.text===''&&item.old===''&&typeof item.replacement==='string'&&!groups.has(f)){
   groups.set(f,[{start:0,end:0,replacement:item.replacement}])
   continue
  }
  if(!f||!item.old||typeof item.old!=='string'||typeof item.replacement!=='string')throw Error('Unrecognized edit. No changes made.')
  const normalize=(s)=>f.text.includes('\r\n')?s.replace(/\r?\n/g,'\r\n'):s
  const old=normalize(item.old),start=f.text.indexOf(old)
  if(start<0||start!==f.text.lastIndexOf(old))throw Error('Ambiguous or missing source in '+item.path+'. Refine the request.')
  const ranges=groups.get(f)||[]
  ranges.push({start,end:start+old.length,replacement:normalize(item.replacement)})
  groups.set(f,ranges)
 }
 const results=[]
 for(const [file,ranges] of groups){
  let after=file.text,last=after.length
  for(const {start,end,replacement} of ranges.sort((a,b)=>b.start-a.start)){
   if(end>last)throw Error('Overlapping edits in '+file.path)
   after=after.slice(0,start)+replacement+after.slice(end);last=start
  }
  if(!after.trim()||secret(after)||after.includes('\x00')||new TextEncoder().encode(after).length>512000)throw Error('Invalid file or potential credential in '+file.path)
  if(after!==file.text)results.push({file,after})
 }
 return results
}
module.exports={eligible,secret,newPath,resolveEdits}
