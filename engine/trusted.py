"""User-authorized local checks. A disposable directory protects ordinary project files,
but it is NOT an OS sandbox. Only run known, trusted projects with explicit consent."""
from pathlib import Path
import tempfile
import os
import re
import shutil
import subprocess
import sys
import time
from . import repos
from .batch import changes

def copy_tree(root,dest):
    tracked=repos.run_git(root,'ls-files','-z').split('\x00')
    size=0
    if len(tracked)>18000:raise ValueError('Test snapshot exceeds 18,000 paths.')
    for name in tracked:
        if not name:continue
        f=root/name
        if any(p in ('.git','node_modules','.venv') or p.startswith('.env') for p in Path(name).parts):continue
        if f.resolve()!=f or not f.is_relative_to(root) or not f.is_file():
            raise ValueError('Linked, missing or nested project files cannot be copied: '+name)
        size+=f.stat().st_size
        if size>200_000_000:raise ValueError('Test snapshot exceeds 200 MB.')
        out=dest/name
        out.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(f,out)

def command(kind):
    node=shutil.which('node')
    if kind=='node' and node:return [node,'--test']
    if kind=='unittest':return [sys.executable,'-m','unittest','discover','-v']
    if kind=='pytest':return [sys.executable,'-m','pytest','-q']
    if kind=='npm' and node:
        npm=Path(node).parent/'node_modules/npm/bin/npm-cli.js'
        if npm.is_file():return [node,str(npm),'test']
    raise ValueError('Test command unavailable. Choose another runner.')

def execute(path,root,kind):
    env={k:v for k,v in os.environ.items() if k.upper() in ('PATH','PATHEXT','WINDIR','SYSTEMROOT','COMSPEC','PROGRAMFILES','SYSTEMDRIVE')}
    scratch=path/'.check-temp'
    scratch.mkdir(exist_ok=True)
    env.update(TMP=str(scratch),TEMP=str(scratch),HOME=str(scratch),USERPROFILE=str(scratch),
        CI='1',PYTHONUTF8='1',NODE_PATH=str(root/'node_modules'),npm_config_audit='false',npm_config_offline='true')
    if os.name=='nt':env.update(LOCALAPPDATA=str(scratch),APPDATA=str(scratch))
    start=time.monotonic()
    cmd=command(kind)
    with tempfile.TemporaryFile() as output:
        proc=subprocess.Popen(cmd,cwd=path,stdout=output,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,
                              creationflags=repos.CREATE,env=env)
        try:rc=proc.wait(timeout=90)
        except subprocess.TimeoutExpired:
            if os.name=='nt':
                subprocess.run(['taskkill','/T','/F','/PID',str(proc.pid)],capture_output=True,creationflags=repos.CREATE)
            if proc.poll() is None:proc.kill()
            proc.wait()
            return dict(passed=False,exitCode=None,seconds=90,output='Timed out after 90 seconds.')
        output.seek(max(0,output.tell()-8000))
        log=output.read().decode('utf8','replace').replace(str(path),'<snapshot>')
    count=re.search(r'(?:# tests|ℹ tests|Ran)\s+(\d+)',log)
    empty=bool(count and int(count[1])==0)
    return dict(passed=rc==0 and not empty,exitCode=rc,seconds=round(time.monotonic()-start,2),output=log[-5000:],
                count=int(count[1]) if count else None)

def run(root,result,kind):
    if not repos.is_git(root) or not result.get('head'):raise ValueError('Tests need a local Git checkout.')
    if repos.run_git(root,'status','--porcelain','--untracked-files=no'):
        raise ValueError('Tracked changes detected. Use a clean checkout for reproducible tests.')
    planned=repos.preflight(root,result)
    with tempfile.TemporaryDirectory(dir=repos.DATA) as folder:
        before=Path(folder)/'baseline'
        after=Path(folder)/'candidate'
        before.mkdir()
        copy_tree(root,before)
        shutil.copytree(before,after)
        shared=[]
        for item,(target,adding,raw,edited) in zip(changes(result),planned):
            name=item['file']
            dest=after/name
            if not adding and (not dest.is_file() or dest.read_bytes()!=raw):
                raise ValueError('Untracked or changed input: '+name)
            dest.parent.mkdir(exist_ok=True,parents=True)
            dest.write_bytes(edited)
            testcase=bool(re.search(r'(^|/)(tests?/|test_[^/]+\.py$)|\.(test|spec)\.[cm]?js$',name))
            if (adding and testcase) or (name=='package.json' and not raw.strip()):
                reference=before/name
                reference.parent.mkdir(exist_ok=True,parents=True)
                reference.write_bytes(edited)
                shared.append(name)
        a=execute(before,root,kind)
        b=execute(after,root,kind)
        repos.preflight(root,result)
        return dict(kind=kind,baseline=a,candidate=b,shared=shared,passed=b['passed'],
                    improved=not a['passed'] and b['passed'])
