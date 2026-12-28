import type {Source,Change} from './api'
export type Issue={path:string,line:number,message:string,edit?:{start:number,end:number,text:string},error?:boolean}
const js=/\.[cm]?[jt]sx?$/i
export async function analyze(files:Source[]){
 const issues:Issue[]=[]
 const ts=files.some(f=>js.test(f.path))?(await import('typescript')).default:null
 const routes:{path:string,method:string,where:string}[]=[]
 const calls:{name:string,line:number,path:string,method:string}[]=[]
 for(const {path,text} of files){
  const flag=(line:number,message:string,error=false,edit?:Issue['edit'])=>issues.push({path,line,message,error,edit})
  if(js.test(path)&&ts){
   const tree=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true)
   const line=(offset:number)=>tree.getLineAndCharacterOfPosition(offset).line+1
   for(const problem of (tree as any).parseDiagnostics.slice(0,8))flag(line(problem.start||0),ts.flattenDiagnosticMessageText(problem.messageText,' '),true)
   function visit(n:import('typescript').Node){
    if(!ts)return
    const start=n.getStart(tree)
    if(ts.isPropertyAccessExpression(n)&&['lenght','legnth','lenth'].includes(n.name.text))
     flag(line(start),'This property looks like a misspelling of length.',false,{start:n.name.getStart(tree),end:n.name.end,text:'length'})
    if(ts.isBinaryExpression(n)){
     const left=n.left.getText(tree),right=n.right.getText(tree),op=n.operatorToken.getText(tree)
     if(['===','==','!==','!='].includes(op)&&(left==='NaN'||right==='NaN')){
      const other=left==='NaN'?right:left
      flag(line(start),'Direct comparison with NaN cannot test a missing number.',false,{start,end:n.end,text:(op.startsWith('!')?'!':'')+'Number.isNaN('+other+')'})
     }
     if(/^typeof\b/.test(left)&&/^(['"])array\1$/.test(right))flag(line(start),'typeof cannot identify arrays. Check Array.isArray.')
     if(ts.isBinaryExpression(n.left)&&ts.isBinaryExpression(n.right)&&ts.isIdentifier(n.left.left)&&
       n.left.left.getText(tree)===n.right.left.getText(tree)&&ts.isStringLiteral(n.left.right)&&ts.isStringLiteral(n.right.right)&&n.left.right.text!==n.right.right.text){
      const ops=[n.left,n.right].map(x=>x.operatorToken.getText(tree))
      if((op==='||'&&ops.every(k=>k==='!=='))||(op==='&&'&&ops.every(k=>k==='===')))
       flag(line(start),op==='||'?'This condition always succeeds. Check the OR operator.':'Both string comparisons cannot be true. Check the AND operator.')
     }
    }
    if(ts.isCallExpression(n)){
     const name=n.expression.getText(tree),arg=n.arguments[0]
     if(name.endsWith('.forEach')&&arg&&/^async\b/.test(arg.getText(tree)))flag(line(start),'forEach does not wait for async callbacks.')
     if(arg&&ts.isStringLiteral(arg)&&/^\/[^/]/.test(arg.text)){
      const route=arg.text.split('?')[0],handler=name.match(/^(app|router|server)\.(get|post|put|patch|delete)$/)
      if(handler)routes.push({path:route,method:handler[2].toUpperCase(),where:path+' · L'+line(start)})
      const method=name==='fetch'?(!n.arguments[1]?'GET':n.arguments[1].getText(tree).match(/\bmethod\s*:\s*['"](\w+)['"]/)?.[1]):name.match(/^axios\.(get|post|put|patch|delete)$/)?.[1]
      if(method)calls.push({name:path,line:line(start),path:route,method:method.toUpperCase()})
     }
    }
    ts.forEachChild(n,visit)
   }
   visit(tree)
  }
  if(/\.json$/i.test(path)){
   try{JSON.parse(text.replace(/^\uFEFF/,''))}catch{flag(1,'The document is not valid JSON.',true)}
  }
  const lines=text.split('\n')
  for(let i=0;i<lines.length;i++){
   const s=lines[i]
   if(/^<<<<<<< /.test(s)&&text.includes('>>>>>>> '))flag(i+1,'Unresolved merge markers.',true)
   if(/\.py$/.test(path)){
    if(/^\s*def .*\w+\s*=\s*(?:\[\]|\{\})/.test(s))flag(i+1,'A mutable default can leak state between calls.')
    if(/=\s*\w+\.(sort|append|extend|reverse)\(/.test(s))flag(i+1,'List mutation returns None. Check what is assigned.')
    const match=s.match(/^\s*@(?:app|router)\.(get|post|put|delete|patch)\(['"]([^'"]+)['"]/)
    if(match)routes.push({path:match[2],method:match[1].toUpperCase(),where:path+' · L'+(i+1)})
   }
   if(/\.sql$/.test(path)&&/\bwhere\b.*[^!<>]=\s*null\b/i.test(s))flag(i+1,'Check whether this comparison should use IS NULL.')
   if(/\.(tsx|jsx|vue|html)$/.test(path)&&/<img\b[^>]*>/.test(s)&&!/\balt\s*=/.test(s))flag(i+1,'Check whether the image needs alternative text.')
   if(/\.ya?ml$/.test(path)&&/^ *\t/.test(s))flag(i+1,'Indent YAML with spaces.')
  }
 }
 for(const c of calls){
  const targets=routes.filter(r=>r.path===c.path)
  if(targets.length&&!targets.some(r=>r.method===c.method))issues.push({path:c.name,line:c.line,message:c.method+' '+c.path+' may conflict with '+targets[0].method+' in '+targets[0].where+'. Check proxy rules.'})
 }
 return issues
}
export function repairs(files:Source[],issues:Issue[]):Change[]{
 const changes:Change[]=[]
 for(const file of files){
  let after=file.text,last=after.length
  for(const e of issues.filter(i=>i.path===file.path&&i.edit).map(i=>i.edit!).sort((a,b)=>b.start-a.start)){
   if(e.end>last)throw Error('Overlapping findings. Edit separately.')
   after=after.slice(0,e.start)+e.text+after.slice(e.end)
   last=e.start
  }
  if(after!==file.text)changes.push({file,after})
 }
 return changes
}
export function diff({file,after}:Change){
 const a=file.text.split('\n'),b=after.split('\n')
 let i=0,r=0
 while(i<a.length&&i<b.length&&a[i]===b[i])i++
 while(a.length-r>i&&b.length-r>i&&a[a.length-1-r]===b[b.length-1-r])r++
 return [...a.slice(Math.max(i-2,0),i).map(s=>'  '+s),...a.slice(i,a.length-r).map(s=>'- '+s),
   ...b.slice(i,b.length-r).map(s=>'+ '+s),...a.slice(a.length-r,a.length-r+2).map(s=>'  '+s)].join('\n')
}
