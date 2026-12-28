"""Retrieve relevant files, produce a bounded candidate, then verify it separately."""
import ast
import collections
import difflib
import json
import math
import os
import posixpath
import re
import subprocess
from pathlib import Path

from . import model
from .repos import DATA,ROOT,CREATE,sources,version,blame,new_target
from .checks import check_example,verdict

STOP=set('and the for when that this bug fix not after should file before with are does from must code want change still does into work issue please wrong function but then have you can using'.split())
SAMPLE={
    'total': ('Cart total after removal',r'total|remov|delet|subtotal|bag|basket|cart|\$140',
              'return products.reduce(', 'return cart.reduce(',
              'The total uses the original product list. Removing a row updates the cart, so the sum must use the current cart.'),
    'sort': ('Low-to-high price order',r'sort|ascending|cheapest|low to high|price order|expensive|descending',
             'b.price - a.price','a.price - b.price',
             'The comparator subtracts the first price from the second and puts expensive items first. Reverse the operands for ascending order.'),
    'search': ('Case-insensitive search',r'search|bottle|uppercase|lowercase|capital|case.insensitive|filter|no matching',
               'item.name.includes(query)','item.name.toLowerCase().includes(query.toLowerCase())',
               'Matching compares the exact letter case. Normalize the product name and query before checking for a match.')
}

def node(script,data,timeout=45):
    proc=subprocess.run(['node',str(ROOT/'scripts'/script)],cwd=ROOT,
        input=json.dumps(data,ensure_ascii=False).encode('utf8'),capture_output=True,
        timeout=timeout,creationflags=CREATE)
    if proc.returncode:raise ValueError(proc.stderr.decode('utf8','replace')[:380] or 'Parser failed.')
    return json.loads(proc.stdout)

def tokens(text):
    return [x for x in re.findall('[a-z0-9_]{2,}',re.sub(r'([a-z])([A-Z])',r'\1 \2',text).lower().replace('_',' ')) if x not in STOP]

def py_info(text):
    result={'symbols':[],'issues':[],'errors':[],'imports':[],'routes':[],'hints':[]}
    try: tree=ast.parse(text)
    except (SyntaxError, RecursionError, ValueError) as e:
        result['errors']=[str(e)];return result
    for item in ast.walk(tree):
        if isinstance(item,ast.Import):
            result['imports'].extend('/'+a.name.replace('.','/')+'.py' for a in item.names)
        if isinstance(item,ast.ImportFrom):
            base=('../'*(item.level-1) if item.level else '/')+(item.module or '').replace('.','/')
            if item.module:result['imports'].append(base+'.py')
            result['imports'].extend(posixpath.join(base,a.name)+'.py' for a in item.names)
        if isinstance(item,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef)):
            result['symbols'].append((item.name,item.lineno))
        if isinstance(item,(ast.FunctionDef,ast.AsyncFunctionDef)):
            for arg in item.args.defaults+item.args.kw_defaults:
                if isinstance(arg,(ast.Dict,ast.List,ast.Set)):
                    result['hints'].append(dict(line=arg.lineno,message='This mutable default is shared across calls. Check repeated calls for unexpected state.'))
            for d in item.decorator_list:
                if not isinstance(d,ast.Call) or not isinstance(d.func,ast.Attribute) or not d.args:continue
                if not isinstance(d.func.value,ast.Name) or d.func.value.id not in ('app','router','server'):continue
                if not isinstance(d.args[0],ast.Constant) or not isinstance(d.args[0].value,str):continue
                methods=[d.func.attr.upper()]
                if methods==['ROUTE']:
                    value=next((k.value for k in d.keywords if k.arg=='methods'),None)
                    methods=['GET'] if value is None else [v.value.upper() for v in getattr(value,'elts',[]) if isinstance(v,ast.Constant) and isinstance(v.value,str)]
                for method in methods:
                    if method in ('GET','PUT','POST','PATCH','DELETE'):
                        result['routes'].append(dict(method=method,path=d.args[0].value[:200],line=d.lineno))
        if isinstance(item,(ast.Assign,ast.AnnAssign)) and isinstance(item.value,ast.Call):
            func=item.value.func
            if isinstance(func,ast.Attribute) and func.attr in ('sort','reverse','append','extend'):
                result['hints'].append(dict(line=item.lineno,message=f'On a Python list, {func.attr}() changes the list in place and returns None. Check what is assigned here.'))
        if isinstance(item,ast.BoolOp) and len(item.values)==2:
            op=ast.NotEq if isinstance(item.op,ast.Or) else ast.Eq
            a,b=item.values
            if all(isinstance(v,ast.Compare) and isinstance(v.left,ast.Name) and len(v.ops)==1 and isinstance(v.ops[0],op)
                   and isinstance(v.comparators[0],ast.Constant) and isinstance(v.comparators[0].value,str) for v in (a,b)):
                if a.left.id==b.left.id and a.comparators[0].value!=b.comparators[0].value:
                    truth='always true' if op==ast.NotEq else 'always false'
                    result['hints'].append(dict(line=item.lineno,message=f'For a string this condition is {truth}. Check the two comparisons of {a.left.id}.'))
        if isinstance(item,ast.Compare) and len(item.ops)==1 and isinstance(item.ops[0],(ast.Is,ast.IsNot)):
            other=item.comparators[0]
            if isinstance(other,ast.Constant) and type(other.value) in (str,int,float) and item.lineno==item.end_lineno:
                old=ast.get_source_segment(text,item)
                result['issues'].append(dict(line=item.lineno,old=old,
                    replacement=re.sub(r'\bis(?:\s+not)?\b','!=' if isinstance(item.ops[0],ast.IsNot) else '==',old,count=1),
                    reason='Identity does not test value equality. Compare this literal by value.'))
    return result

def index(files,verify=False):
    pairs=[(n,s) for n,s in files.items() if not n.endswith(('.py','.json'))]
    out={n:py_info(s) for n,s in files.items() if n.endswith('.py')}
    for n,s in files.items():
        if not n.endswith('.json'):continue
        info=out[n]=dict(symbols=[],issues=[],errors=[],imports=[])
        try:
            if not isinstance(json.loads(s),dict):info['errors'].append('Expected a package object.')
        except (ValueError,RecursionError) as exc:info['errors'].append(str(exc))
    if pairs:
        for start in range(0,len(pairs),200):
            block=pairs[start:start+200]
            out.update({p[0]:v for p,v in zip(block,node('analyze.cjs',dict(files=block,verify=verify),timeout=90))})
    for n,s in files.items():
        if n.endswith(('.html','.css')):
            pattern=r'''(?:src|href)\s*=\s*["']([^"']+)''' if n.endswith('.html') else r'''@import\s+["']([^"']+)'''
            for ref in re.findall(pattern,s,re.I):
                ref=ref.split('?',1)[0].split('#',1)[0]
                if ':' not in ref and not ref.startswith('//') and ref.endswith(('.js','.ts','.jsx','.tsx','.css','.mjs')):
                    out[n]['imports'].append(ref)
    return out

def rank(files,idx,report,scan):
    terms=set(tokens(report))
    counts={name:collections.Counter(t for t in tokens(text) if t in terms) for name,text in files.items()}
    df=collections.Counter(term for c in counts.values() for term in terms if c[term])
    links={name:[] for name in files}
    bystem={posixpath.splitext(n)[0]:n for n in files}
    weights={}
    for name,info in idx.items():
        c=counts[name]
        score=sum((1+math.log((len(files)+1)/(df[t]+1)))*min(2.5,c[t]*2.5/(1+c[t])) for t in terms)
        score+=5*len(terms.intersection(tokens(name)))+2*len(terms.intersection(tokens(' '.join(x[0] for x in info['symbols']))))
        if name.lower() in report.lower():score+=70
        if info['issues']:score+=40 if scan else 1
        if info['errors'] and scan:score+=20
        if name.endswith(('.css','.html')):score*=.65
        weights[name]=score
        for ref in info['imports']:
            dest=resolve_import(name,ref,files,bystem)
            if dest:
                links[name].append(dest);links[dest].append(name)
    scored={n:s+.18*max([weights[k] for k in links[n]] or [0]) for n,s in weights.items()}
    names=sorted(files,key=lambda n:(-scored[n],n))
    return names,[dict(file=n,score=round(scored[n],2),symbols=len(idx[n]['symbols']),imports=links[n][:12]) for n in names[:18]]

def resolve_import(name,ref,files,bystem):
    path=posixpath.normpath(posixpath.join(posixpath.dirname(name),ref)).lstrip('/')
    if path in files:return path
    if name.endswith('.py'):
        return bystem.get(path.removesuffix('.py')+'/__init__')
    return bystem.get(path) or bystem.get(path+'/index') or bystem.get(path.removesuffix('.js'))

def window(lines,report,info):
    terms=set(tokens(report))
    score=lambda i:len(terms.intersection(tokens(lines[i])))+sum(2 for s,j in info['symbols'] if j==i+1 and s.lower() in report.lower())
    at=max(range(len(lines)),key=score)
    line=re.search(r'\bline\s+(\d+)',report,re.I)
    if line:at=max(0,min(int(line[1])-1,len(lines)-1))
    first=last=at
    while last-first<180 and sum(len(s) for s in lines[first:last+1])<11000:
        if first==0 and last==len(lines)-1:break
        first=max(0,first-1);last=min(len(lines)-1,last+1)
    if sum(map(len,lines[first:last+1]))>13500:raise ValueError('Selected code is too dense. Use a non-minified source file.')
    return first+1,last+1

def sample_edit(src,report,scan):
    for kind in ('search','sort','total') if not scan else ('total','sort','search'):
        title,pattern,old,new,why=SAMPLE[kind]
        if scan and old not in src:continue
        if not scan and not re.search(pattern,report,re.I):continue
        if old not in src:raise ValueError('That sample bug has already been patched. Try a fresh demo or a different scenario.')
        return kind, title, src.replace(old,new,1),why
    return None

def enforce_export(path,report,source):
    """Honor explicit export requests for one unambiguous new JS declaration."""
    if not path.endswith(('.js','.ts','.tsx','.jsx','.mjs')):return source
    if not re.search(r'\bexport(?:ed)?\b',report,re.I) or re.search(r'\b(?:no|without|not|never)\s+export',report,re.I):
        return source
    if re.search(r'(?m)^\s*(?:export\b|module\.exports|exports\.)',source):return source
    names=re.findall(r'(?m)^(?:async\s+)?(?:function|class|const|let)\s+([\w$]+)',source)
    if len(names)!=1:
        raise ValueError('No clear exported symbol found. Specify one function and its export style.')
    if re.search(r'commonjs|module\.exports',report,re.I):
        return source.rstrip()+'\n\nmodule.exports = '+names[0]+';\n'
    if re.search(r'\bdefault\b',report,re.I):
        return source.rstrip()+'\n\nexport default '+names[0]+';\n'
    return re.sub(r'(?m)^(?=(?:async\s+)?(?:function|class|const|let)\s+)','export ',source,count=1)

def investigate(root, demo, report, evidence, scan, run_id, progress, feature=False, target='', adding=False, prepared=None,context=''):
    state=version(root)
    files,limited=prepared[:2] if prepared else sources(root)
    if not files:raise ValueError('No supported files found in this project.')
    progress('Mapping functions and imports',1)
    idx=prepared[2] if prepared else index(files)
    query=(report+' '+evidence[:1300]).strip()
    names,ranking=rank(files,idx,query,scan)
    path=target or names[0]
    if adding:
        new_target(root,path)
    elif path not in files:
        raise ValueError('Could not find this source file. Enter its exact project-relative path.')
    src='' if adding else files[path]
    reason=''
    title=report[:95] or 'Inspect project'
    kind=None
    answer=None
    progress('Selecting the smallest relevant edit',2)
    if demo and feature and not adding and target in ('','cart.js') and re.search(r'\b(clear|empty|remove all)\b',report,re.I) and re.search(r'bag|cart|item',report,re.I):
        path='cart.js'
        src=files[path]
        if 'const clearBag =' in src:raise ValueError('The Clear bag button already exists.')
        after=src.replace('return products.reduce(', 'return cart.reduce(')+'\n'+(ROOT/'sample/clear.txt').read_text(encoding='utf8')
        kind='clear'
        engine='Sample feature rule'
        title='Add a Clear bag button'
        reason='Adds a button that empties the bag and refreshes the list. The total is calculated from the remaining items.'
        answer=True
    if demo and not feature and target in ('','cart.js') and not re.match(r'^(replace|change)\s+["\x27]',report,re.I):
        answer=sample_edit(files.get('cart.js',''),report or evidence,scan)
        if answer:
            path='cart.js';src=files[path]
            kind,title,after,reason=answer
            engine='Sample repair rule'
        elif scan:raise ValueError('All three sample bugs have been repaired. Create another sample to try again.')
    if not answer:
        explicit=re.search(r"""(?:replace|change)\s+["'`‘“](.+?)["'`’”]\s+(?:by|to|with)\s+["'`‘“](.*?)["'`’”]""",report,re.I)
        if explicit and not adding:
            old,new=explicit.groups()
            hits=[p for p in names if files[p].count(old)>=1 and (not target or target==p)]
            if len(hits)>1:hits=[p for p in hits if p in report]
            if len(hits)!=1:raise ValueError('Specify a unique quoted snippet and file path for the replacement.')
            path=hits[0];src=files[path]
            every=re.search(r'\b(all|everywhere|across|both|every)\b',report,re.I)
            if src.count(old)>1 and not every:raise ValueError('Specify a unique snippet or request all occurrences.')
            after=src.replace(old,new,-1 if every else 1)
            reason='The requested text appears once in this file. Review the exact replacement below.'
            engine='Exact replacement'
        elif not feature and idx[path]['issues'] and (scan or re.search(r'length|lenght|NaN|loop|identity|literal|equal|off.by.one',query,re.I)):
            issue=idx[path]['issues'][0]
            lines=src.split('\n');i=issue['line']-1
            lines[i]=lines[i].replace(issue['old'],issue['replacement'],1)
            after='\n'.join(lines)
            reason=issue['reason']
            engine='Syntax tree rule'
            if scan:title='Correct '+issue['old'][:65]+' in '+path
        else:
            engine='Qwen2.5 Coder · 1.5B'
            progress('Generating a local model patch',2)
            lines=src.split('\n')
            query=query or 'Inspect for one clear, demonstrable logic error. Do not refactor. If none, return zero.'
            first,last=(1,1) if adding else window(lines,query,idx[path])
            feedback=context
            for attempt in range(2):
                try:
                    a,b,replacement,reason=model.propose(path,lines,first,last,query,feedback,feature,adding)
                except ValueError as exc:
                    if attempt:raise
                    feedback=context+'\nRetry. The first attempt failed: '+str(exc)[:200]
                    progress('Rechecking the requested change',2)
                    continue
                after='\n'.join(lines[:a-1]+([replacement] if replacement else [])+lines[b:])
                if adding and after:after=enforce_export(path,report,after+'\n')
                syntax=index({path:after},True)[path]['errors']
                failed=check_example(path,report,src,after) if not syntax else []
                if not syntax and src!=after and all(t['pass'] for t in failed[1::2]):break
                mismatches=[f"{t['example']} but got {t['observed']}" for t in failed[1::2] if not t['pass']]
                if mismatches:
                    passed=[t['example'] for t in failed[1::2] if t['pass']]
                    feedback=(context+'\nRejected replacement:\n'+replacement[:550]+'\nFailing cases:\n'+
                        '\n'.join(mismatches)[:650]+'\nKeep these passing:\n'+'\n'.join(passed)[:600]+
                        '\nUse the simplest condition that meets ALL examples. Prefer an explicit match for the allowed cases. Preserve unrelated behavior.')
                    progress('Retrying with failed behavior checks',2)
                else:
                    feedback=context+'\nYour previous proposal failed. Correct this: '+('; '.join(syntax) or 'invalid or unchanged code')[:300]
                    progress('Retrying with syntax feedback',2)
            if scan:title='Review '+path
    if src==after or not after.strip():raise ValueError('No code change could be identified. Include a file or a failing example.')
    progress('Checking the patch and source history',3)
    syntax=index({path:after},True)[path]['errors']
    if syntax:raise ValueError('Generated code failed syntax checks. '+' '.join(syntax[:2]))
    trial=[]
    verification='Syntax only'
    if kind:
        progress('Replaying both versions in Chrome',3)
        out=DATA/'evidence'/run_id
        out.mkdir(parents=True,exist_ok=True)
        trial=node('verify.cjs',dict(kind=kind,before=src,after=after,folder=str(out)))
        verification='Playwright'
    else:
        trial=check_example(path,report,src,after)
        if trial:verification='Behavior examples'
    status=verdict(trial,[path])
    if kind and status!='verified':status='blocked'
    changes=difflib.unified_diff(src.splitlines(keepends=True),after.splitlines(keepends=True),'/dev/null' if adding else 'a/'+path,'b/'+path,n=3)
    diff=''.join(x if x.endswith('\n') else x+'\n\\ No newline at end of file\n' for x in changes).removesuffix('\n')
    line=next((i for i,(x,y) in enumerate(zip(src.split('\n'),after.split('\n')),1) if x!=y),min(len(src.split('\n')),len(after.split('\n'))))
    progress('Preparing changes for review',4)
    return dict(**state, file=path, before=src,after=after,line=line,why=reason,engine=engine,feature=feature,adding=adding,
                status=status, tests=trial, verification=verification, diff=diff, ranked=ranking,
                title=title, count=len(files),limited=limited, origin=blame(root,path,line),
                symbols=sum(len(x['symbols']) for x in idx.values()),
                findings=sum(len(x['issues']) for x in idx.values()))
