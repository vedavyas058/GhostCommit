const {parse} = require('@ast-grep/napi');
const ts = require('typescript');
const fs = require('fs');

function examine(path, text, verify=false) {
  const lang = path.endsWith('.tsx')?'Tsx':path.endsWith('.ts')?'TypeScript':path.endsWith('.css')?'Css':path.endsWith('.html')?'Html':'Jsx';
  const root = parse(lang,text).root();
  const find = kind=>root.findAll({rule:{kind}});
  const errors = find('ERROR').slice(0,4).map(n=>'L'+(n.range().start.line+1)+': '+n.text().slice(0,65));
  const symbols=[],imports=[],issues=[],hints=[],routes=[],requests=[],mounts=[];
  if(!['Css','Html'].includes(lang)){
    for(const kind of ['function_declaration','class_declaration','method_definition','variable_declarator']){
      for(const n of find(kind).slice(0,120)){
        const id=n.field('name');
        if(id)symbols.push([id.text().slice(0,65),id.range().start.line+1]);
      }
    }
    for(const n of find('import_statement')){
      const source=n.field('source')?.text().slice(1,-1);
      if(source?.startsWith('.'))imports.push(source);
    }
    function hint(n,message){
      if(hints.length<60)hints.push({line:n.range().start.line+1,message});
    }
    const bindings=new Map();
    for(const n of find('import_statement')){
      const m=n.text().match(/^import\s+(\w+)\s+from\s+['"](\.[^'"]+)['"]/);
      if(m)bindings.set(m[1],m[2]);
    }
    for(const n of find('variable_declarator')){
      const m=n.text().match(/^(\w+)\s*=\s*require\(\s*['"](\.[^'"]+)['"]\s*\)$/);
      if(m)bindings.set(m[1],m[2]);
    }
    for(const n of find('call_expression')){
      const fn=n.field('function')?.text()||'';
      const line=n.range().start.line+1;
      const args=n.field('arguments')?.text()||'';
      if(fn.endsWith('.forEach')&&/^\(\s*async\b/.test(args))
        hint(n,'forEach does not wait for asynchronous callbacks. Check whether the caller must wait for the work to finish.');
      const server=fn.match(/^(app|router|server)\.(get|post|put|delete|patch|use)$/i);
      const client=fn.match(/^(?:window\.)?fetch$|^axios\.(get|post|put|delete|patch)$/i);
      if((server||client)&&routes.length+requests.length+mounts.length<500){
        const literal=args.match(/^\(\s*(['"\x60])(\/[^'"\x60\n]{0,180}?)\1\s*(?=,|\))/);
        if(literal&&!literal[2].startsWith('//')){
          const path=literal[2].split(/[?#]/)[0];
          const tail=args.slice(literal[0].length);
          if(server){
            const method=server[2].toUpperCase();
            if(method==='USE'){
              const ref=tail.match(/^,\s*(\w+)\s*\)$/)?.[1];
              if(bindings.has(ref))mounts.push({path,ref:bindings.get(ref)});
            }else routes.push({method,path,line,router:server[1]==='router'});
          }else{
            let method=client[1]?.toUpperCase();
            if(!method){
              if(tail===')')method='GET';
              else if(/^,\s*\{/.test(tail)&&!tail.includes('...')){
                const key=tail.match(/(?:^|[{,])\s*['"]?method['"]?\s*:\s*['"](\w+)['"]/);
                if(key)method=key[1].toUpperCase();
                else if(!/\bmethod\b/.test(tail))method='GET';
              }
            }
            if(method)requests.push({method,path,line});
          }
        }
      }
      if(!['require','import'].includes(n.field('function')?.text()))continue;
      const path=n.field('arguments')?.text().match(/^\(\s*['"](\.[^'"]+)['"]\s*\)$/)?.[1];
      if(path&&!imports.includes(path))imports.push(path);
    }
    function add(node, replacement, reason){
      issues.push({line:node.range().start.line+1,old:node.text(),replacement,reason});
    }
    for(const n of find('member_expression')){
      const p=n.field('property');
      if(p&&['lenght','lenth','legnth'].includes(p.text()))add(p,'length','A misspelled length property yields undefined on arrays and strings.');
    }
    for(const n of find('binary_expression')){
      const l=n.field('left')?.text(),r=n.field('right')?.text(),op=n.field('operator')?.text();
      if(['===','=='].includes(op)&&/^typeof\b/.test(l)&&/^(['"])array\1$/.test(r))
        hint(n,'typeof never returns "array". Check whether Array.isArray is the intended test.');
      if(op==='||'||op==='&&'){
        const test=op==='||'?'!==':'===';
        const pair=[n.field('left'),n.field('right')];
        if(pair.every(x=>x?.kind()==='binary_expression'&&x.field('operator')?.text()===test&&x.field('left')?.kind()==='identifier')){
          const [a,b]=pair.map(x=>x.field('right')?.text());
          const id=pair[0].field('left').text();
          if(pair[1].field('left').text()===id&&[a,b].every(v=>/^(['"])[\w-]+\1$/.test(v))&&a.slice(1,-1)!==b.slice(1,-1))
            hint(n,op==='||'? 'This condition always succeeds. '+id+' cannot equal both string values at once. Check the OR operator.':
              'This condition can never succeed. '+id+' cannot equal two different strings at once. Check the AND operator.');
        }
      }
      if(['==','===','!=','!=='].includes(op)&&(l==='NaN'||r==='NaN'))
        add(n,(op.startsWith('!')?'!':'')+'Number.isNaN('+(l==='NaN'?r:l)+')','NaN is unequal to itself. Test the value with Number.isNaN.');
      if(l&&r&&op==='<='&&/^[\w$]+\.length$/.test(r)&&n.parent()?.kind()==='for_statement'&&n.parent().text().includes(r.split('.')[0]+'['+l+']'))
        add(n,l+' < '+r,'The last array index is one below its length. The loop currently reads one item too far.');
    }
    if(verify){
      const file=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true,lang==='TypeScript'?ts.ScriptKind.TS:lang==='Tsx'?ts.ScriptKind.TSX:ts.ScriptKind.JSX);
      for(const d of file.parseDiagnostics.slice(0,3))errors.push(ts.flattenDiagnosticMessageText(d.messageText,' '));
    }
  }
  return {symbols,imports,issues:issues.slice(0,30),errors,hints,routes,requests,mounts};
}
if(require.main===module){
  const {files,verify}=JSON.parse(fs.readFileSync(0,'utf8'));
  const out=files.map(([name,text])=>{try{return examine(name,text,verify);}catch(e){return {errors:[e.message],symbols:[],issues:[],imports:[]}}});
  process.stdout.write(JSON.stringify(out));
}
module.exports={examine};
