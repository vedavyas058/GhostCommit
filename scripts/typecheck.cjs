// Compare diagnostics on in-memory sources only. Never load tsconfig plugins or run project code.
const ts=require('typescript'), fs=require('fs');
const {before,after}=JSON.parse(fs.readFileSync(0,'utf8'));
function check(files){
  const opts={allowJs:true,checkJs:true,skipLibCheck:true,noEmit:true,noLib:true,
    target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Node10,
    jsx:ts.JsxEmit.Preserve};
  const normalize=p=>p.replaceAll('\\','/').replace(/^\//,'');
  const host={
    getSourceFile(f,lv){const s=files[normalize(f)];if(typeof s==='string')return ts.createSourceFile(f,s,lv,true)},
    fileExists:f=>typeof files[normalize(f)]==='string',readFile:f=>files[normalize(f)],
    getDefaultLibFileName:()=>'/nothing.d.ts',writeFile:()=>{},getCurrentDirectory:()=>'/',
    getDirectories:()=>[],getCanonicalFileName:x=>x,useCaseSensitiveFileNames:()=>true,getNewLine:()=>'\n'
  };
  const p=ts.createProgram(Object.keys(files).map(f=>'/'+f),opts,host);
  const result=[];
  for(const d of p.getSemanticDiagnostics()){
    if(!d.file||![2305,2307,2322,2345,2393,2440,2451,2554,2614,2724,2792,2300,1192].includes(d.code))continue;
    const msg=ts.flattenDiagnosticMessageText(d.messageText,' ');
    if([2307,2792].includes(d.code)&&!msg.includes("module '."))continue;
    result.push(normalize(d.file.fileName)+': TS'+d.code+' '+msg.slice(0,180));
  }
  return result;
}
const baseline=check(before);
const delta=check(after).filter(d=>{const i=baseline.indexOf(d);if(i<0)return true;baseline.splice(i,1);return false});
process.stdout.write(JSON.stringify(delta.slice(0,24)));
