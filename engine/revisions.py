"""Reconsider a draft before applying anything. Never inherit test results or approvals."""
import re
from . import batch, repos, investigate, knowledge

DECLINE=re.compile(r"""(?:please\s+)?(?:no(?: thanks)?|cancel|stop|reject|discard|never mind|nevermind|(?:i\s+)?(?:don['’]?t|do not)\s+(?:want (?:it|this|that|these changes)|(?:do|apply|push|publish|commit) (?:it|this|that|these changes))|(?:reject|discard|cancel) (?:it|this|that|this proposal|these changes))[\s.!]*""",re.I)
SKIP=re.compile(r"""(?:\b(?:skip|exclude|omit|ignore|leave out|(?:do not|don['’]?t|never) (?:touch|edit|change|modify))\s+(.+?)|\b(?:keep|leave)\s+(.+?)\s+(?:unchanged|alone|as is))""",re.I)

def scope(text,prior):
    """Recognize explicit file exclusions by exact path or unambiguous basename."""
    items=batch.changes(prior)
    excluded=set()
    rest=text
    for item in sorted(items,key=lambda x:-len(x['file'])):
        path=item['file']
        base=path.rsplit('/',1)[-1]
        choices=[path]
        if sum(f['file'].rsplit('/',1)[-1].lower()==base.lower() for f in items)==1:
            choices.append(base)
        token=r"""["'`]?(?:"""+'|'.join(map(re.escape,choices))+r""")["'`]?(?![\w/-])"""
        pattern=SKIP.pattern.replace('(.+?)',token)
        rest,n=re.subn(pattern,' ',rest,flags=re.I)
        if n:excluded.add(path)
    if not excluded and re.search(r"\b(?:skip|exclude|omit|leave|don['’]?t touch|do not touch)\b",text,re.I) and batch.PATH.search(text):
        raise ValueError('Use a full path from the proposal, for example “skip src/name.js”.')
    if excluded and len(excluded)==len(items):
        raise ValueError('That would exclude every file. Select Reject proposal to close the draft.')
    rest=re.sub(r'^(?:(?:and|also|please|then)\b|[\s,;.!])+|[\s,;.!]+$','',rest,flags=re.I)
    return [p for p in items if p['file'] not in excluded],rest,sorted(excluded)

def update(root,prior,report,evidence,task,progress):
    items,detail,excluded=scope(report,prior)
    progress('Checking the previous draft against your files',1)
    repos.preflight(root,prior)
    state=repos.version(root)
    paths=[p['file'] for p in items]
    exact=batch.EXACT.findall(detail)
    mentioned={p for p in paths if re.search(r'(?<![\w./-])'+re.escape(p)+r'(?![\w/-])',detail)}
    if detail and not exact:
        tasks=[dict(file=p['file'],adding=p.get('adding',False),instruction='') for p in items]
        outcome=batch.bundle(root,False,detail,evidence,False,task,progress,prior.get('feature',False),manual=tasks)
        if not excluded and outcome['diff']==prior['diff']:
            raise ValueError('The proposed revision was identical. No changes were made. Try a more specific instruction.')
    else:
        progress('Revising the draft in memory',2)
        files,limited=repos.sources(root)
        updated=files.copy()
        edits=[]
        hits=set()
        for p in items:
            name=p['file']
            text=p['after']
            reasons=[]
            if not mentioned or name in mentioned:
                for a,b in exact:
                    if a in text and a!=b:
                        hits.add((a,b))
                        text=text.replace(a,b)
                        reasons.append(f'Change “{a[:80]}” to “{b[:80]}”.')
            if text==p['before']:continue
            reason=' '.join(reasons) or p['why']
            piece=batch.piece(name,p['before'],text,reason,p.get('adding',False))
            piece['origin']=p.get('origin','')
            edits.append(piece)
            updated[name]=text
        if hits!=set(exact):
            raise ValueError('The quoted text was not found in the proposed version. Look at the added lines in the diff.')
        if not edits:raise ValueError('This leaves no changes. Your original files are still intact.')
        progress('Checking the revised files together',3)
        errors=batch.crosscheck(files,updated)
        idx=investigate.index(files)
        paths=[p['file'] for p in edits]
        first=edits[0]
        outcome=dict(**state,changes=edits,file=first['file'],line=first['line'],origin=first['origin'],
            feature=prior.get('feature',False),title=report[:96],why=' '.join(dict.fromkeys(p['why'] for p in edits))[:1300],
            diff='\n'.join(p['diff'] for p in edits),status='blocked' if errors else 'review',
            engine='Review instructions',verification='Static checks',tests=[],diagnostics=errors,
            count=len(files),limited=limited,ranked=investigate.rank(files,idx,detail,False)[1],
            findings=sum(len(v['issues']) for v in idx.values()),symbols=sum(len(v['symbols']) for v in idx.values()),
            impact=knowledge.impact(paths,files,idx))
    repos.preflight(root,prior)
    outcome['excluded']=excluded
    return outcome
