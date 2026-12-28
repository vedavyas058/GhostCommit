"""Local repositories. Never install packages or run scripts from an imported project."""
import io
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from uuid import uuid4

from .model import ROOT, CREATE

DATA = Path(os.environ.get('GHOST_DATA', ROOT / '.local')).resolve()
DATA.mkdir(exist_ok=True, parents=True)
EMPTY = DATA / 'empty-hooks'
EMPTY.mkdir(exist_ok=True)
SUFFIXES = {'.js','.mjs','.cjs','.jsx','.ts','.tsx','.py','.html','.css'}
EXCLUDE = {'.git','.local','.runtime','vendor','venv','node_modules','dist','build','coverage','out','target','__pycache__','third_party'}
GIT = shutil.which('git') or os.environ.get('GHOST_GIT')
bundled_git=Path(sys.executable).parent.parent/'native/git/cmd/git.exe'
if not GIT and bundled_git.is_file():
    GIT=str(bundled_git)

def run_git(path,*args,check=True,extra=None):
    if not GIT:
        raise ValueError('Git is not on PATH. Install Git and relaunch the app.')
    env = {k:v for k,v in os.environ.items() if not k.upper().startswith('GIT_')}
    env.update(GIT_TERMINAL_PROMPT='0', GIT_OPTIONAL_LOCKS='0', GIT_LITERAL_PATHSPECS='1')
    env.update(extra or {})
    cmd=[GIT, '-c', 'core.hooksPath='+str(EMPTY), '-c','core.fsmonitor=false',
         '-c','core.untrackedCache=false',*args]
    proc=subprocess.run(cmd,cwd=path,env=env,capture_output=True,timeout=25,creationflags=CREATE)
    if check and proc.returncode:
        raise ValueError(proc.stderr.decode('utf8','replace').strip()[:360] or 'Git command failed')
    return proc.stdout.decode('utf8','replace').strip() if not proc.returncode else ''

def folder(name):
    if not name or name.startswith(('\\\\','//')):
        raise ValueError('Choose a local project folder.')
    path=Path(name).expanduser().resolve()
    if not path.is_dir() or path==Path(path.anchor) or path==Path.home() or path==ROOT:
        raise ValueError('Choose a specific project directory.')
    return path

def is_git(path):
    return (path/'.git').exists() and run_git(path,'rev-parse','--is-inside-work-tree',check=False)=='true'

def version(path):
    if not is_git(path):
        return dict(branch='',head='',git=False)
    return dict(branch=run_git(path,'branch','--show-current'),head=run_git(path,'rev-parse','--verify','HEAD',check=False),git=True)

def safe_file(path, name):
    p=path/name
    if (p.suffix.lower() not in SUFFIXES and p.name!='package.json') or not p.is_file() or p.resolve()!=p or not p.is_relative_to(path) or '..' in Path(name).parts:
        raise ValueError('Invalid file or redirected path.')
    return p

MAX_FILES=2500
MAX_BYTES=24_000_000
MAX_FILE=512_000
MAX_CHANGES=24
TEXT_EXT=set('py pyw js mjs cjs jsx ts tsx mts cts html htm css scss sass less vue svelte astro json jsonc xml svg toml yaml yml ini cfg conf md mdx rst txt sql graphql gql prisma java kt kts scala cs fs go rs c h cpp cc cxx hpp swift php rb dart lua r jl ex exs clj sh bash zsh bat cmd ps1 gradle groovy properties proto tf hcl ipynb csv tsv dockerfile'.split())
SPECIAL={'dockerfile','makefile','procfile','gemfile','rakefile','jenkinsfile','readme','license','cmakelists.txt','.gitignore','.dockerignore','.editorconfig'}
EXCLUDE.update({'bower_components','pods','obj','.venv','env','__generated__','generated','.cache','.next','.nuxt','site-packages'})
def editable(name):
    return Path(name).suffix.lower() in SUFFIXES or Path(name).name=='package.json'

def skip_dir(name):
    lower=name.lower()
    if lower in EXCLUDE:return 'dependencies, build or metadata'
    if lower.startswith('.') and lower!='.github':return 'hidden directory'
    if lower in ('credentials','secrets','keys'):return 'sensitive directory'
    return ''

def skip_file(name):
    lower=name.lower()
    if lower.startswith('.env') or any(k in lower for k in ('credential','secret','privatekey','private_key','id_rsa','service-account','serviceaccount')) or lower.endswith(('.pem','.pfx','.key','.p12')):
        return 'sensitive filename'
    if lower.startswith('.') and lower not in SPECIAL:return 'hidden file'
    if lower.endswith(('.min.js','.min.css','.bundle.js','.map','.lock','-lock.json','pnpm-lock.yaml')):
        return 'generated or lock file'
    if lower not in SPECIAL and not lower.startswith('dockerfile.') and lower.rsplit('.',1)[-1] not in TEXT_EXT:
        return 'binary or unsupported format'
    return ''

def catalog(path):
    """Walk every eligible directory even when the content budget is exhausted."""
    from collections import Counter
    files,skips,reasons={},[],Counter()
    total=0
    def skipped(n,reason):
        reasons[reason]+=1
        if len(skips)<500:skips.append(dict(file=n,reason=reason))
    def walk_error(exc):skipped(Path(exc.filename or 'unknown').name,'unreadable directory')
    for base,dirs,names in os.walk(path,followlinks=False,onerror=walk_error):
        keep=[]
        for name in sorted(dirs):
            p=Path(base)/name
            reason=skip_dir(name)
            if p.is_symlink() or getattr(p,'is_junction',lambda:False)():reason='linked directory'
            if reason:skipped(p.relative_to(path).as_posix()+'/',reason)
            else:keep.append(name)
        dirs[:]=keep
        for name in sorted(names):
            p=Path(base)/name
            rel=p.relative_to(path).as_posix()
            reason=skip_file(name)
            if reason:skipped(rel,reason);continue
            try:
                if p.is_symlink() or not p.is_file() or p.resolve()!=p:skipped(rel,'linked file');continue
                size=p.stat().st_size
                if size>MAX_FILE:skipped(rel,'file size limit');continue
                if len(files)>=MAX_FILES or total+size>MAX_BYTES:skipped(rel,'project size limit');continue
                raw=p.read_bytes()
                if b'\x00' in raw:skipped(rel,'binary content');continue
                files[rel]=raw.decode('utf-8-sig').replace('\r\n','\n')
                total+=len(raw)
            except (ValueError,OSError,RuntimeError):skipped(rel,'unreadable or non-UTF-8')
    return files,dict(bytes=total,limited=bool(reasons['project size limit'] or reasons['file size limit']),
                      reasons=dict(reasons),skipped=skips,skippedCount=sum(reasons.values()))

def sources(path):
    files,coverage=catalog(path)
    return {n:s for n,s in files.items() if editable(n)},coverage['limited']

def new_sample():
    path=DATA/'projects'/('fieldnote-'+uuid4().hex[:7])
    shutil.copytree(ROOT/'sample',path)
    run_git(path,'init','-b','main')
    run_git(path,'add','--','cart.js','index.html')
    run_git(path,'-c','user.name=GhostCommit Demo','-c','user.email=demo@localhost','commit','--no-gpg-sign','-m','Build Fieldnote shopping bag')
    return path

def extract(raw):
    if len(raw)>24000000:
        raise ValueError('Use a ZIP smaller than 24 MB.')
    dest=DATA/'projects'/('import-'+uuid4().hex[:10])
    dest.mkdir(parents=True)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if len(z.infolist())>9000 or sum(m.file_size for m in z.infolist())>90000000:
            raise ValueError('Archive expands beyond the import limit.')
        for entry in z.infolist():
            name=entry.filename
            parts=name.split('/')
            if entry.is_dir() or name.endswith('/'):continue
            if ('\\' in name or ':' in name or any(x in ('','.','..') or x.endswith((' ','.')) or Path(x).is_reserved() for x in parts)
                    or stat.S_ISLNK(entry.external_attr>>16)):
                raise ValueError('Invalid archive path.')
            if any(skip_dir(x) for x in parts[:-1]) or skip_file(parts[-1]):continue
            if entry.file_size>MAX_FILE:continue
            out=dest.joinpath(*parts)
            if not out.resolve().is_relative_to(dest):raise ValueError('Invalid archive path.')
            out.parent.mkdir(parents=True,exist_ok=True)
            with out.open('xb') as target:target.write(z.read(entry))
    entries=list(dest.iterdir())
    if len(entries)==1 and entries[0].is_dir():return entries[0]
    return dest

def github(url):
    match=re.fullmatch(r'(?:https://github\.com/)?([\w-]+)/([\w.-]+?)(?:\.git)?/?',url.strip())
    if not match or match.group(2) in ('.','..'):raise ValueError('Enter a public github.com/owner/repo URL or owner/repo.')
    source='https://codeload.github.com/'+match.group(1)+'/'+match.group(2)+'/zip/HEAD'
    with urllib.request.urlopen(source,timeout=25) as r:
        return extract(r.read(24000001))

def blame(path,name,line):
    if not is_git(path):return ''
    text=run_git(path,'blame','-L',f'{line},{line}','--porcelain','--',name,check=False)
    subject=next((s[8:] for s in text.splitlines() if s.startswith('summary ')),None)
    return text[:8]+' · '+subject[:110] if subject and not text.startswith('00000000') else ''

def new_target(path,name):
    parts=name.split('/')
    if (len(name)>170 or (Path(name).suffix.lower() not in SUFFIXES and Path(name).name!='package.json') or
            any(not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*',p) or p.endswith('.') or
                p.lower() in EXCLUDE or Path(p).is_reserved() for p in parts)):
        raise ValueError('Choose a new relative source path such as src/totals.ts.')
    file=path/name
    if file.exists() or file.is_symlink() or file.resolve()!=file or not file.is_relative_to(path):
        raise ValueError('Choose an unused filename inside this project.')
    return file

def payload(original,edited):
    if b'\r\n' in original:edited=edited.replace('\n','\r\n')
    return (b'\xef\xbb\xbf' if original.startswith(b'\xef\xbb\xbf') else b'')+edited.encode()

def preflight(path,result):
    state=version(path)
    if state['head']!=result['head'] or state['branch']!=result['branch']:
        raise ValueError('Branch or HEAD changed. Run a fresh investigation.')
    planned=[]
    for item in result.get('changes') or [result]:
        name=item['file']
        adding=item.get('adding',False)
        target=new_target(path,name) if adding else safe_file(path,name)
        raw=b'' if adding else target.read_bytes()
        if raw.decode('utf-8-sig').replace('\r\n','\n')!=item['before']:
            raise ValueError(name+' changed since review. Run a fresh investigation.')
        if not adding and target.stat().st_nlink>1:raise ValueError('Linked files cannot be edited here.')
        planned.append((target,adding,raw,payload(raw,item['after'])))
    if len(set(t[0] for t in planned))!=len(planned):raise ValueError('Duplicate patch paths.')
    return planned

def replace(target,payload,expected):
    with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as f:
        tmp=Path(f.name)
        f.write(payload)
    try:
        shutil.copymode(target,tmp)
        if target.read_bytes()!=expected:raise ValueError('Concurrent file edit detected.')
        os.replace(tmp,target)
    finally:
        tmp.unlink(missing_ok=True)

def apply_patch(path,result,action,demo=False):
    items=result.get('changes') or [result]
    planned=preflight(path,result)
    state=version(path)
    paths=[p['file'] for p in items]
    if action=='commit':
        if not state['head'] or not state['branch']:raise ValueError('Use a local Git branch with an existing commit.')
        if not demo:
            configured=subprocess.run([GIT,'config','--get','core.hooksPath'],cwd=path,
                capture_output=True,timeout=10,creationflags=CREATE).returncode==0
            hooks=path/run_git(path,'rev-parse','--git-path','hooks')
            if configured or any((hooks/name).exists() for name in ('pre-commit','prepare-commit-msg','commit-msg','post-commit')):
                raise ValueError('This project uses Git hooks. Choose Apply only and commit in your normal Git client.')
            if run_git(path,'config','--bool','commit.gpgsign',check=False)=='true':
                raise ValueError('Signed commits are configured. Use Apply only, then sign the commit in your Git client.')
        if run_git(path,'status','--porcelain','--untracked-files=no'):
            raise ValueError('Commit requires a clean tracked working tree and index.')
        for item in items:
            name=item['file']
            if not item.get('adding'):run_git(path,'ls-files','--error-unmatch','--',name)
            elif run_git(path,'check-ignore','--',name,check=False):raise ValueError('New file is ignored by Git.')
        if not demo and (not run_git(path,'config','user.email',check=False) or not run_git(path,'config','user.name',check=False)):
            raise ValueError('Git author identity missing. Set user.name and user.email, or choose Apply only.')
    flags=['-c','user.name=GhostCommit Demo','-c','user.email=demo@localhost'] if demo else []
    prefix='Feature: ' if result.get('feature') else 'Fix: '
    staged=False
    finished=[]
    try:
        for target,adding,raw,updated in planned:
            if adding:
                target.parent.mkdir(exist_ok=True,parents=True)
                if target.resolve()!=target:raise ValueError('Redirected target')
                with target.open('xb') as f:f.write(updated)
            else:replace(target,updated,raw)
            finished.append((target,adding,raw,updated))
        if action=='apply':return ''
        if version(path)!=state or any(t.read_bytes()!=edited for t,_,_,edited in planned):
            raise ValueError('Files or branch changed during application.')
        run_git(path,'add','--',*paths)
        staged=True
        run_git(path,*flags,'commit','--only',*(['--no-gpg-sign'] if demo else []),'-m',prefix+result['title'][:100],'--',*paths)
    except Exception:
        if version(path)==state:
            if staged:run_git(path,'restore','--staged','--',*paths,check=False)
            for target,adding,raw,updated in reversed(finished):
                if target.is_file() and target.read_bytes()==updated:
                    if adding:target.unlink()
                    else:replace(target,raw,updated)
        raise
    return run_git(path,'rev-parse','--short','HEAD')
