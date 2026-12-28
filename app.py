"""Loopback-only workbench. Run from the source tree with Python 3.12."""
import sys
from pathlib import Path
BASE = Path(__file__).resolve().parent
sys.path.insert(0,str(BASE/'.packages'))
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import secrets
import sqlite3
import subprocess
import threading
import time
import uuid
import zipfile

import uvicorn
from fastapi import FastAPI,HTTPException,Request,UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel,Field,PrivateAttr
from engine import repos,model
from engine import batch, trusted, publish, account, knowledge, revisions
from engine import survey
from engine.repos import DATA

TOKEN=secrets.token_urlsafe(32)
PORT=int(os.environ.get('GHOST_PORT','5178'))
pool=ThreadPoolExecutor(max_workers=2)
mutate=threading.Lock()
voice_lock=threading.Lock()
speech=None
app=FastAPI(openapi_url=None,docs_url=None,redoc_url=None)
app.mount('/assets',StaticFiles(directory=BASE/'static',check_dir=False),name='assets')

def db():
    connection=sqlite3.connect(DATA/'history.db',timeout=10)
    connection.row_factory=sqlite3.Row
    return connection

def get(sql,*args,all=False):
    with db() as conn:
        rows=[dict(r) for r in conn.execute(sql,args)]
    if all:return rows
    if not rows:raise HTTPException(404,'Item does not exist.')
    return rows[0]

def write(sql,*args):
    with db() as conn:conn.execute(sql,args)

def register(path,kind):
    files,_=repos.catalog(path)
    if not files:raise ValueError('No supported text or source files found.')
    branch=repos.version(path)['branch']
    write('INSERT OR IGNORE INTO projects VALUES (?,?,?,?,?,?,?)',
          uuid.uuid4().hex,path.name,str(path),kind,branch,len(files),time.time())
    return get('SELECT * FROM projects WHERE path=?',str(path))

def initialize():
    with db() as conn:
        conn.executescript((BASE/'database.sql').read_text(encoding='utf8'))
        conn.execute("UPDATE runs SET status='error', stage='Server restarted. Please retry.' WHERE status='running'")
    if not get("SELECT id FROM projects WHERE kind='demo'",all=True):
        register(repos.new_sample(),'demo')

@app.middleware('http')
async def restrict(request,call_next):
    if request.headers.get('host') not in {f'127.0.0.1:{PORT}',f'localhost:{PORT}'}:
        return PlainTextResponse('Local connections only',403)
    if request.url.path.startswith('/api/') and not secrets.compare_digest(request.headers.get('x-ghost',''),TOKEN):
        return PlainTextResponse('Refresh GhostCommit and try again.',403)
    if int(request.headers.get('content-length','0'))>25000000:
        return PlainTextResponse('File too large',413)
    response=await call_next(request)
    response.headers['X-Frame-Options']='DENY'
    response.headers['Referrer-Policy']='no-referrer'
    response.headers['X-Content-Type-Options']='nosniff'
    response.headers['Content-Security-Policy']="default-src 'self'; connect-src 'self' blob:; media-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    response.headers['Cache-Control']='no-store' if not request.url.path.startswith('/assets/') else 'no-cache'
    return response

@app.exception_handler(ValueError)
def problem(request,exc):return JSONResponse({'detail':str(exc)},status_code=400)

@app.exception_handler(OSError)
def io_problem(request,exc):return JSONResponse({'detail':str(exc)[:260]},status_code=400)

@app.exception_handler(zipfile.BadZipFile)
def archive_problem(request,exc):return JSONResponse({'detail':'This is not a readable source ZIP.'},status_code=400)

@app.get('/')
def home():
    return HTMLResponse((BASE/'web/index.html').read_text(encoding='utf8').replace('GHOST_TOKEN',TOKEN))

@app.get('/api/home')
def listing():
    return dict(projects=get('SELECT * FROM projects ORDER BY created DESC',all=True),
                history=get('SELECT * FROM history ORDER BY created DESC LIMIT 100',all=True),
                model=model.available(), voice=(BASE/'.runtime/vosk-model-small-en-us-0.15').is_dir(),
                git=bool(repos.GIT))

class NewProject(BaseModel):
    kind:str
    name:str=Field(default='',max_length=1200)

@app.get('/api/github/account')
def whoami():return account.account()

@app.post('/api/github/login')
def login():
    with mutate:
        approvals.clear()
        return account.login()

@app.get('/api/github/projects')
def my_projects(page:int=1):return account.projects(page)

@app.get('/api/github/issues')
def my_issues(name:str):return account.issues(name)

@app.get('/api/project/{project}/knowledge')
def project_knowledge(project:str,q:str=''):
    record=get('SELECT * FROM projects WHERE id=?',project)
    return knowledge.inspect(Path(record['path']),q[:400])

deep_jobs={}
scan_lock=threading.Lock()

def scan_files(project):
    root=Path(get('SELECT path FROM projects WHERE id=?',project)['path'])
    files,coverage=repos.catalog(root)
    if not files:raise ValueError('No readable source or project text was found.')
    return root,files,coverage

@app.get('/api/project/{project}/survey')
def scan_project(project:str):
    root,files,coverage=scan_files(project)
    report=survey.survey(root,files,coverage,demo=get('SELECT kind FROM projects WHERE id=?',project)['kind']=='demo')
    with scan_lock:
        job=deep_jobs.get(project)
        if job and job.fingerprint==survey.fingerprint(files):report['deep']=job.status()
        elif job and job.state=='running':job.cancel.set()
    return report

@app.post('/api/project/{project}/deep')
def deep_scan(project:str):
    if not model.available():raise ValueError('Install the local model to use deep review.')
    with scan_lock:
        for key,job in deep_jobs.items():
            if job.state=='running':
                if key==project:return job.status()
                raise ValueError('Another AI review is running. Stop it or wait for completion.')
        _,files,_=scan_files(project)
        job=survey.DeepReview(files)
        deep_jobs[project]=job
        while len(deep_jobs)>5:deep_jobs.pop(next(key for key in deep_jobs if key!=project))
        pool.submit(job.run)
        return job.status()

@app.get('/api/project/{project}/deep/{key}')
def deep_progress(project:str,key:str):
    job=deep_jobs.get(project)
    if not job or job.id!=key:raise ValueError('This review was replaced. Rescan the project.')
    return job.status()

@app.post('/api/project/{project}/deep/{key}/stop')
def deep_stop(project:str,key:str):
    with scan_lock:
        deep_progress(project,key)
        job=deep_jobs[project]
        job.cancel.set()
        return job.status()

@app.post('/api/project')
def add_project(data:NewProject):
    if data.kind=='account':
        path,remote,branch,tip=account.snapshot(data.name)
        record=register(path,'github')
        write('INSERT OR REPLACE INTO github_sources VALUES (?,?)',record['id'],remote)
        write('INSERT OR REPLACE INTO github_tips VALUES (?,?)',record['id'],tip)
        write('UPDATE projects SET name=?,branch=? WHERE id=?',remote,branch,record['id'])
        return get('SELECT * FROM projects WHERE id=?',record['id'])
    if data.kind=='local':path=repos.folder(data.name.strip().strip('"'))
    elif data.kind=='github':path=repos.github(data.name)
    elif data.kind=='demo':path=repos.new_sample()
    else:raise ValueError('Invalid project type')
    record=register(path,data.kind)
    if data.kind=='github':
        write('INSERT OR REPLACE INTO github_sources VALUES (?,?)',record['id'],publish.slug(data.name))
    return record

@app.post('/api/zip')
def upload(file:UploadFile):
    return register(repos.extract(file.file.read(24000001)),'zip')

class TaskFile(BaseModel):
    file:str=Field(min_length=1,max_length=180)
    adding:bool=False
    instruction:str=Field(default='',max_length=750)

class Query(BaseModel):
    _previous:dict|None=PrivateAttr(default=None)
    _parent:str=PrivateAttr(default='')
    project:str
    report:str=Field(default='',max_length=3000)
    evidence:str=Field(default='',max_length=5000)
    scan:bool=False
    feature:bool=False
    target:str=Field(default='',max_length=180)
    adding:bool=False
    files:list[TaskFile]=Field(default_factory=list,max_length=repos.MAX_CHANGES)

def run(task, project, data):
    def progress(stage,step):
        write('UPDATE runs SET stage=?, step=? WHERE id=?',stage,step,task)
    try:
        if data._previous is not None:
            result=revisions.update(Path(project['path']),data._previous,data.report.strip(),data.evidence,task,progress)
            result['parent']=data._parent
        else:
            result=batch.bundle(Path(project['path']),project['kind']=='demo',
                                data.report.strip(),data.evidence,data.scan,task,progress,
                                data.feature,data.target.strip().replace('\\','/'),data.adding,[x.model_dump() for x in data.files])
        result['request']=data.model_dump(include={'feature','files','scan','target','adding'})
        write("UPDATE runs SET result=?,title=?,status=?,step=5,stage='Complete' WHERE id=?",
              json.dumps(result),result['title'],result['status'],task)
    except Exception as exc:
        message=str(exc)[:450]
        if isinstance(exc,subprocess.TimeoutExpired):message='The local engine timed out. Try a narrower report.'
        write("UPDATE runs SET status='error',stage=? WHERE id=?",message,task)

@app.post('/api/run')
def start(data:Query):
    project=get('SELECT * FROM projects WHERE id=?',data.project)
    if data.feature and (data.scan or not data.report.strip()):raise ValueError('Describe the feature you want to add or change.')
    if data.adding and (not data.feature or not data.target.strip()):raise ValueError('Specify a new relative filename.')
    if not (data.report.strip() or data.evidence.strip() or data.scan):raise ValueError('Add a report or choose Scan code.')
    task=uuid.uuid4().hex
    write("INSERT INTO runs(id,project,title,report,evidence,created,status,step,stage,result) VALUES(?,?,?,?,?,?,'running',0,'Reading source files',?)",
          task,project['id'],data.report.strip()[:95] or ('Scan code' if data.scan else 'Video investigation'),
          data.report,data.evidence,time.time(),json.dumps({'request':data.model_dump(include={'feature','files','scan','adding','target'}),'parent':data._parent}))
    pool.submit(run,task,project,data)
    return {'id':task}

@app.get('/api/run/{task}')
def status(task:str):
    row=get('SELECT * FROM runs WHERE id=?',task)
    row['result']=json.loads(row['result'])
    for field in ('before','after'):row['result'].pop(field,None)
    for item in row['result'].get('changes',[]):
        for field in ('before','after'):item.pop(field,None)
    return row

@app.get('/api/evidence/{task}/{which}')
def evidence(task:str,which:str):
    get('SELECT id FROM runs WHERE id=?',task)
    path=DATA/'evidence'/task/(which+'.png')
    if which not in ('before','after') or not path.is_file():raise HTTPException(404)
    return FileResponse(path,media_type='image/png')

class Action(BaseModel):
    action:str
    acknowledge:bool

@app.post('/api/run/{task}/apply')
def apply(task:str,request:Action):
    if request.action not in ('apply','commit') or not request.acknowledge:
        raise ValueError('Review the patch before using it.')
    with mutate:
        row=get('SELECT * FROM runs WHERE id=?',task)
        project=get('SELECT * FROM projects WHERE id=?',row['project'])
        if row['status'] not in ('verified','review'):raise ValueError('This patch is not available for application.')
        if project['kind'] not in ('demo','local'):raise ValueError('Download a patch or open a local checkout.')
        result=json.loads(row['result'])
        if result.get('suite',{}).get('passed') is False:raise ValueError('Repository tests failed.')
        revision=repos.apply_patch(Path(project['path']),result,request.action,project['kind']=='demo')
        write('UPDATE runs SET status=?,revision=? WHERE id=?','committed' if revision else 'applied',revision,task)
        return status(task)

approvals={}

class Feedback(BaseModel):
    action:str
    text:str=Field(default='',max_length=800)

@app.post('/api/run/{task}/feedback')
def review_feedback(task:str,request:Feedback):
    detail=request.text.strip()
    if request.action not in ('reject','revise') or (request.action=='revise' and not detail):
        raise ValueError('Type the changes you want, or reject this proposal.')
    with mutate:
        row=get('SELECT * FROM runs WHERE id=?',task)
        old=json.loads(row['result'])
        if row['status'] not in ('verified','review','blocked') or old.get('published'):
            raise ValueError('This proposal has already been handled. Refresh your review.')
        approvals.pop(task,None)
        action='reject' if revisions.DECLINE.fullmatch(detail) else request.action
        decision={'action':action,'text':detail}
        if action=='revise':
            prior=old.get('request',{})
            items,_,_=revisions.scope(detail,old)
            context=('Original goal: '+(row['report'] or row['title'])[:420]+
                     '\nEarlier proposal for context. Follow the new request first:\n'+old['diff'][:720]+'\n'+row['evidence'])[:5000]
            files=[TaskFile(file=x['file'],adding=x.get('adding',False)) for x in items]
            draft=Query(project=row['project'],report=detail,evidence=context,feature=bool(prior.get('feature',old.get('feature'))),files=files)
            draft._previous=old
            draft._parent=task
            decision['next']=start(draft)['id']
        old['decision']=decision
        write('UPDATE runs SET status=?,result=? WHERE id=?','rejected' if action=='reject' else 'superseded',json.dumps(old),task)
        return status(task)

def read_review(task):
    row=get('SELECT * FROM runs WHERE id=?',task)
    project=get('SELECT * FROM projects WHERE id=?',row['project'])
    if project['kind']=='github':
        sources=get('SELECT remote,tip FROM github_sources LEFT JOIN github_tips USING(project) WHERE project=?',project['id'],all=True)
        if not sources:raise ValueError('Re-import the repository to associate its GitHub URL.')
        project.update(sources[0])
    if row['status'] not in ('review','verified','applied','committed'):raise ValueError('Review is not ready.')
    return row,project,json.loads(row['result'])

class TestPlan(BaseModel):
    runner:str
    trusted:bool

@app.post('/api/run/{task}/test')
def test_project(task:str,request:TestPlan):
    with mutate:
        row,project,result=read_review(task)
        if not request.trusted or project['kind']!='local' or row['status'] not in ('verified','review'):
            raise ValueError('Select a trusted local Git checkout before applying the patch.')
        approvals.pop(task,None)
        report=trusted.run(Path(project['path']),result,request.runner)
        result['suite']=report
        result['status']='verified' if report['improved'] else 'review'
        write('UPDATE runs SET status=?,result=? WHERE id=?',result['status'],json.dumps(result),task)
        return status(task)

class Preview(BaseModel):
    pr:bool=False
    direct:bool=False
    title:str=Field(default='',max_length=110)

@app.post('/api/run/{task}/preview')
def prepare_publish(task:str,request:Preview):
    with mutate:
        row,project,result=read_review(task)
        if project['kind'] not in ('github','local') or result.get('published'):
            raise ValueError('Choose an unpublished change in a GitHub project.')
        approvals.pop(task,None)
        plan=publish.preview(project,result,task,request.pr,request.title,request.direct)
        ticket=secrets.token_urlsafe(26)
        approvals[task]=(ticket,time.monotonic()+600,plan,row['result'])
        return dict(plan=plan,ticket=ticket)

class ConfirmPush(BaseModel):
    ticket:str
    approve:bool
    destination:str=''

@app.post('/api/run/{task}/publish')
def upload_change(task:str,request:ConfirmPush):
    with mutate:
        saved=approvals.pop(task,None)
        row,project,result=read_review(task)
        if not request.approve or not saved or saved[1]<time.monotonic() or not secrets.compare_digest(saved[0],request.ticket) or saved[3]!=row['result']:
            raise ValueError('Approval expired or changed. Prepare a new preview.')
        if saved[2].get('direct') and request.destination!=saved[2]['target']+'@'+saved[2]['base']:
            raise ValueError('Direct commit destination did not match. Review the branch again.')
        result['published']=publish.publish(project,result,task,saved[2])
        write('UPDATE runs SET result=? WHERE id=?',json.dumps(result),task)
        return status(task)

@app.delete('/api/run/{task}')
def delete(task:str):
    with mutate:
        row=get('SELECT * FROM runs WHERE id=?',task)
        if row['status']=='running':raise ValueError('Wait for this investigation to finish.')
        approvals.pop(task,None)
        write('DELETE FROM runs WHERE id=?',task)
        for name in ['before.png','after.png']:
            (DATA/'evidence'/task/name).unlink(missing_ok=True)
    return {'ok':True}

def transcribe(data):
    global speech
    import vosk
    with voice_lock:
        vosk.SetLogLevel(-1)
        if speech is None:speech=vosk.Model(str(BASE/'.runtime/vosk-model-small-en-us-0.15'))
        recognizer=vosk.KaldiRecognizer(speech,16000)
        words=[]
        for i in range(0,len(data),8000):
            if recognizer.AcceptWaveform(data[i:i+8000]):
                words.append(json.loads(recognizer.Result())['text'])
        words.append(json.loads(recognizer.FinalResult())['text'])
        return ' '.join(words).strip()

@app.post('/api/voice')
def voice(file:UploadFile):
    data=file.file.read(1600001)
    if len(data)<2000 or len(data)>1600000 or len(data)%2:raise ValueError('Record between 1 and 45 seconds.')
    try:return {'text':transcribe(data)}
    except Exception as exc:raise ValueError('Speech model unavailable. Check the offline model installation.') from exc

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=PORT)
    PORT=parser.parse_args().port
    initialize()
    uvicorn.run(app,host='127.0.0.1',port=PORT,access_log=False,log_level='warning')
