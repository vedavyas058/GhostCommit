"""Prepare a read-only GitHub preview. Only publish() performs remote writes."""
import base64
import json
import re
import os
from pathlib import Path
import shutil
import subprocess
import time
from urllib.parse import quote
from . import repos
from .batch import changes

EXE=repos.ROOT/'.runtime/github/bin/gh.exe'
NAME=re.compile(r'^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+$')

def slug(url):
    repo=re.sub(r'^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)', '',url.strip(),flags=re.I)
    repo=repo.rstrip('/').removesuffix('.git')
    if not NAME.fullmatch(repo) or repo.split('/')[1] in ('.','..'):
        raise ValueError('Use a GitHub repository with a recognized github.com origin.')
    return repo

def cli():
    executable=str(EXE) if EXE.is_file() else shutil.which('gh')
    if not executable:raise ValueError('Install GitHub CLI and sign in first.')
    return executable

def api(endpoint,payload=None,missing=False):
    executable=cli()
    env={**os.environ,'GH_PROMPT_DISABLED':'1','GH_NO_UPDATE_NOTIFIER':'1','GH_HOST':'github.com'}
    cmd=[executable,'api','--hostname','github.com','--method','GET' if payload is None else 'POST',endpoint]
    if payload is not None:cmd+=['--input','-']
    response=subprocess.run(cmd,cwd=repos.ROOT,env=env,creationflags=repos.CREATE,timeout=45,
        input=json.dumps(payload).encode('utf8') if payload is not None else b'',capture_output=True)
    if response.returncode:
        msg=response.stderr.decode('utf8','replace')
        if missing and 'HTTP 404' in msg:return None
        if any(s in msg.lower() for s in ['auth login','http 401','gh_token']):
            raise ValueError('Sign into GitHub CLI on this laptop first. See the GitHub section in the guide.')
        raise ValueError('GitHub request failed. '+msg.strip()[:240])
    return json.loads(response.stdout)

def origin(project):
    if project['kind']=='github':return slug(project.get('remote',''))
    if project['kind']!='local':raise ValueError('Open a local GitHub checkout or a GitHub repository.')
    return slug(repos.run_git(Path(project['path']),'config','--get','remote.origin.url',check=False))

def validate_paths(result):
    items=changes(result)
    for p in items:
        parts=p['file'].split('/')
        if not all(re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*',q) for q in parts):
            raise ValueError('Only ordinary source paths can be published.')
        if re.search(r'-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[a-zA-Z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}',p['after']):
            raise ValueError('Possible credential in proposed source. Remove it before sharing.')
    return items

def preview(project,result,task,open_pr=False,title='',direct=False):
    if result.get('diagnostics') or result['status']=='blocked' or result.get('suite',{}).get('passed') is False:
        raise ValueError('Resolve failed checks before publishing.')
    items=validate_paths(result)
    source=origin(project)
    actor=api('user')['login']
    src=api('repos/'+source)
    if src['full_name'].lower()!=source.lower() or src['archived']:
        raise ValueError('GitHub repository has moved or is archived.')
    base=src['default_branch']
    current=api('repos/'+source+'/commits/'+quote(base,safe=''))
    ref=current['sha']
    if any(h and h!=ref for h in (result.get('head'),project.get('tip'))):
        raise ValueError('The original checkout was not at the current default-branch tip. Refresh from GitHub and re-run.')
    tree=current['commit']['tree']['sha']
    data=api(f'repos/{source}/git/trees/{tree}?recursive=1')
    if data.get('truncated'):raise ValueError('GitHub returned an incomplete file tree. Use a local Git client.')
    paths={entry['path']:entry for entry in data['tree']}
    files=[]
    for p in items:
        name=p['file']; entry=paths.get(name)
        if p['adding']:
            if entry:raise ValueError('New file already exists on GitHub: '+name)
            mode='100644';crlf=bom=False
        else:
            if not entry or entry['mode'] not in ('100644','100755') or entry.get('size',0)>repos.MAX_FILE:
                raise ValueError('Remote file missing, linked or too large: '+name)
            blob=api(f"repos/{source}/git/blobs/{entry['sha']}")
            raw=base64.b64decode(blob['content'])
            if raw.decode('utf-8-sig').replace('\r\n','\n')!=p['before']:
                raise ValueError('The original file does not match GitHub. Re-import before publishing: '+name)
            mode=entry['mode'];crlf=b'\r\n' in raw;bom=raw.startswith(b'\xef\xbb\xbf')
        files.append(dict(path=name,mode=mode,crlf=crlf,bom=bom,adding=p['adding']))
    fork=not src.get('permissions',{}).get('push',False)
    target=source
    create=False
    if direct:
        if open_pr:raise ValueError('Choose one publishing mode.')
        if fork:raise ValueError('Direct commits require write access. Select a fork and pull request.')
        if any(item['mode']!='100644' for item in files):
            raise ValueError('Choose a new branch to preserve executable file modes.')
    if fork:
        if src.get('private') or src.get('allow_forking') is False:raise ValueError('No write permission and forking is unavailable.')
        target=actor+'/'+src['name']
        existing=api('repos/'+target,missing=True)
        if existing:
            if existing.get('parent',{}).get('id')!=src['id'] or not existing.get('permissions',{}).get('push'):
                raise ValueError('The repository under your account is not a writable fork of this project.')
        else:create=True
        open_pr=True
    branch=base if direct else 'ghostcommit/'+task[:12]
    if not direct and not create and api(f'repos/{target}/git/ref/heads/{branch}',missing=True) is not None:
        raise ValueError('The proposed GitHub branch already exists. Start a new review to avoid overwriting it.')
    title=' '.join((title or result['title']).split())[:110]
    if not title:raise ValueError('Enter a commit title.')
    description='## Changes\n\n'+'\n'.join('- `'+p['file']+'`' for p in items)
    suite=result.get('suite')
    if suite and suite['passed']:
        count=suite['candidate'].get('count')
        message=f"{count} tests passed" if count else 'The test command passed'
        description+='\n\n## Verification\n\n'+message+' on the proposed version in a local test copy.'
        if suite['improved']:description+=' The same command failed on the original code.'
        if suite.get('shared'):description+=' Both runs used the proposed test setup.'
    else:description+='\n\nFull project tests still need review.'
    return dict(actor=actor,source=source,target=target,branch=branch,base=base,head=ref,tree=tree,
                files=files,createFork=create,fork=fork,openPR=open_pr,title=title,private=bool(src['private']),
                direct=direct,description=description)

def publish(project,result,task,approved):
    # Repeat read-only checks after approval. Do not reuse an outdated plan.
    plan=preview(project,result,task,approved['openPR'],approved['title'],approved.get('direct',False))
    if plan!=approved:raise ValueError('The destination, account or base changed. Review again.')
    target=plan['target']
    if plan['createFork']:
        fork=api('repos/'+plan['source']+'/forks',{'default_branch_only':True})
        if fork['full_name'].lower()!=target.lower():raise ValueError('GitHub returned a different fork. Stopping before upload.')
        for _ in range(12):
            if api(f"repos/{target}/git/commits/{plan['head']}",missing=True):break
            time.sleep(2)
        else:raise ValueError('Fork requested. Wait for it to finish and prepare a fresh preview.')
    entries=[]
    for descriptor,item in zip(plan['files'],changes(result)):
        text=item['after']
        if descriptor['crlf']:text=text.replace('\n','\r\n')
        if descriptor['bom']:text='\ufeff'+text
        entries.append(dict(path=descriptor['path'],mode=descriptor['mode'],type='blob',content=text))
    if plan['direct']:
        # The server compares the expected head and writes both files and ref in a single mutation.
        mutation='mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input:$input){commit{oid url}} }'
        additions=[dict(path=e['path'],contents=base64.b64encode(e['content'].encode('utf8')).decode('ascii')) for e in entries]
        change=dict(branch=dict(repositoryNameWithOwner=target,refName=plan['base']),
                    expectedHeadOid=plan['head'],message=dict(headline=plan['title']),fileChanges=dict(additions=additions))
        response=api('graphql',dict(query=mutation,variables={'input':change}))
        if response.get('errors'):raise ValueError('GitHub did not confirm the commit. Check the branch and its rules before retrying.')
        commit=response['data']['createCommitOnBranch']['commit']
        return dict(url=commit['url'],sha=commit['oid'],target=target,branch=plan['base'],direct=True)
    tree=api(f'repos/{target}/git/trees',dict(base_tree=plan['tree'],tree=entries))
    commit=api(f'repos/{target}/git/commits',dict(tree=tree['sha'],parents=[plan['head']],message=plan['title']))
    api(f'repos/{target}/git/refs',dict(ref='refs/heads/'+plan['branch'],sha=commit['sha']))
    receipt=dict(url=f"https://github.com/{target}/commit/{commit['sha']}",sha=commit['sha'],branch=plan['branch'],target=target)
    if plan['openPR']:
        try:
            head=plan['actor']+':'+plan['branch'] if plan['fork'] else plan['branch']
            pr=api('repos/'+plan['source']+'/pulls',dict(title=plan['title'],body=plan['description'],head=head,base=plan['base']))
            receipt['pr']=pr['html_url']
        except Exception:
            receipt['warning']='The branch was published but PR creation could not be confirmed. Check the branch on GitHub.'
    return receipt
