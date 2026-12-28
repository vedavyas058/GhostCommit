"""Query a source graph without importing or executing any project code."""
import collections
import json
import posixpath
import re
from . import investigate, repos

TEST=re.compile(r'(^|/)(__tests__|tests?|specs?)/|(^|/)test_.*\.py$|_test\.py$|\.(?:spec|test)\.[jt]sx?$',re.I)
ROUTES=re.compile(r'''^\s*(?:app|router|server)\.(get|post|put|delete|patch|use)\(\s*['"]([^'"]{1,120})['"]''',re.M|re.I)

def api_calls(files,index):
    """Connect same-origin literal calls to handler candidates. Unmatched routes are inconclusive."""
    stems={posixpath.splitext(n)[0]:n for n in files}
    mounts=collections.defaultdict(set)
    for n,info in index.items():
        for m in info.get('mounts',[]):
            dest=investigate.resolve_import(n,m['ref'],files,stems)
            if dest:mounts[dest].add(m['path'].rstrip('/'))
    table=collections.defaultdict(list)
    def split(path):return path.strip('/').split('/')
    for n,info in index.items():
        if TEST.search(n):continue
        for r in info.get('routes',[]):
            for prefix in sorted(mounts[n] if r.get('router') and mounts[n] else ['']):
                path=prefix+r['path']
                parts=split(path)
                table[len(parts),parts[0]].append((parts,n,r,path))
    calls=[]
    for n,info in index.items():
        for c in info.get('requests',[]):
            parts=split(c['path'])
            candidates=[]
            for pattern,server,r,path in table.get((len(parts),parts[0]),()):
                if all(a==b or (a.startswith((':','{','<')) and b) for a,b in zip(pattern,parts)):
                    candidates.append((server,r,path))
            if not candidates:continue
            exact=[entry for entry in candidates if entry[2].rstrip('/')==c['path'].rstrip('/')]
            targets=exact or candidates
            matched=[entry for entry in targets if entry[1]['method']==c['method']]
            server,r,path=(matched or targets)[0]
            calls.append(dict(**c,file=n,server=server,serverLine=r['line'],route=path,matched=bool(matched),
                              expected=', '.join(sorted({r['method'] for _,r,_ in targets}))))
    return calls

def graph(files,index,calls=None):
    stems={posixpath.splitext(n)[0]:n for n in files}
    deps={n:set() for n in files}
    used={n:set() for n in files}
    for n,info in index.items():
        for ref in info['imports']:
            other=investigate.resolve_import(n,ref,files,stems)
            if other and other!=n:
                deps[n].add(other)
                used[other].add(n)
    for call in api_calls(files,index) if calls is None else calls:
        client,server=call['file'],call['server']
        if client!=server:
            deps[client].add(server)
            used[server].add(client)
    return deps,used

def excerpt(text):
    relevant=[s.strip() for s in text.splitlines() if re.search(r'\b(assert|expect|test|def|function|export|class|fetch|axios|app|router)\b',s)]
    return ' '.join(relevant or [text])[:390]

def affected(names,used):
    seen=set(names)
    queue=collections.deque((n,[n]) for n in names)
    paths=[]
    while queue:
        node,path=queue.popleft()
        for p in sorted(used.get(node,())):
            if p in seen:continue
            seen.add(p)
            trail=[*path,p]
            paths.append(trail)
            queue.append((p,trail))
    return paths

def impact(names,files,index):
    _,used=graph(files,index)
    paths=affected(names,used)
    return dict(paths=paths[:16],total=len(paths),tests=[p[-1] for p in paths if TEST.search(p[-1])][:15])

def inspect(root,query):
    files,limited=repos.sources(root)
    if not files:raise ValueError('No supported source found.')
    index=investigate.index(files)
    deps,used=graph(files,index)
    names,ranked=investigate.rank(files,index,query,False)
    tests={n for n in files if TEST.search(n)}
    stats=collections.Counter()
    records=[]
    alerts=[]
    def note(path,message,line=None,action=''):
        alerts.append(dict(file=path,message=message,line=line,action=action))
    for name in names:
        text=files[name]
        info=index[name]
        stats[name.rsplit('.',1)[-1].lower()]+=1
        for e in ([] if name=='package.json' and not text.strip() else info['errors'][:2]):
            note(name,'Parser error · '+e[:150])
        for issue in info['issues'][:5]:
            note(name,issue['reason'],issue['line'],'Replace "'+issue['old']+'" with "'+issue['replacement']+'"')
        if name=='package.json':
            if not text.strip():
                note(name,'The package manifest is empty. Restore the package metadata before running npm.')
            elif not info['errors']:
                scripts=json.loads(text).get('scripts')
                if not isinstance(scripts,dict) or not scripts.get('test'):
                    note(name,'No test script in the root manifest. Check how the project runs its tests.')
        routes=[dict(method=m[1].upper(),path=m[2],line=text.count('\n',0,m.start(1))+1) for m in list(ROUTES.finditer(text))[:25]] if name.endswith(('.js','.ts','.mjs','.cjs')) else []
        paths=affected([name],used)
        related=[p[-1] for p in paths if p[-1] in tests]
        if routes and not related and name not in tests:
            label='route declaration' if len(routes)==1 else 'route declarations'
            note(name,f'Found {len(routes)} {label} without a test linked by local imports. Check HTTP coverage.')
        keys=set(investigate.tokens(query))
        matches=[]
        lines=text.splitlines()
        if keys:
            for i,line in enumerate(lines,1):
                hits=len(keys.intersection(investigate.tokens(line)))
                if hits:matches.append((hits,i,line.strip()[:160]))
        snippets=[dict(line=i,code=s) for _,i,s in sorted(matches,key=lambda x:-x[0])[:3]]
        records.append(dict(file=name,lines=len(lines),symbols=info['symbols'][:45],imports=sorted(deps[name]),
            used=sorted(used[name]),impact=len(paths),tests=related[:12],routes=routes,matches=snippets,isTest=name in tests))
    if not query:
        records.sort(key=lambda x:(-x['impact'],-len(x['routes']),-x['lines'],x['file']))
    return dict(files=records,limited=limited,alerts=alerts[:45],totalAlerts=len(alerts),
        languages=stats,tests=len(tests),edges=sum(map(len,deps.values())),lines=sum(r['lines'] for r in records),
        symbols=sum(len(i['symbols']) for i in index.values()))
