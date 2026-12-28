"""Delegate interactive authentication and API access to GitHub CLI."""
import os
import re
import subprocess
import threading
from urllib.parse import quote
from . import publish, repos

session=None
lock=threading.Lock()

def account():
    if session and session.poll() is None:return {'waiting':True}
    try:
        user=publish.api('user')
        return dict(login=user['login'],name=user.get('name') or '')
    except ValueError as exc:
        return dict(login='',message=str(exc))

def login():
    global session
    if os.name!='nt':raise ValueError('Sign in with gh auth login in a terminal, then refresh.')
    if os.getenv('GH_TOKEN') or os.getenv('GITHUB_TOKEN'):
        raise ValueError('An environment token selects your account. Sign in from a terminal without the token.')
    with lock:
        if session is None or session.poll() is not None:
            # A fresh interactive console owns all prompts and codes. Capture no credentials.
            session=subprocess.Popen([publish.cli(),'auth','login','--hostname','github.com','--git-protocol','https','--web'],
                cwd=repos.ROOT,creationflags=subprocess.CREATE_NEW_CONSOLE,close_fds=True)
    return {'waiting':True}

def projects(page):
    if not 1<=page<=1000:raise ValueError('Invalid page.')
    entries=publish.api(f'user/repos?sort=pushed&direction=desc&per_page=50&page={page}')
    return [dict(name=e['full_name'],private=e['private'],branch=e['default_branch'],language=e.get('language') or '',
                 archived=e['archived'],push=e.get('permissions',{}).get('push',False)) for e in entries]

def issues(name):
    entries=publish.api('repos/'+publish.slug(name)+'/issues?state=open&sort=updated&per_page=30')
    return [dict(id=e['number'],title=e['title'],body=(e.get('body') or '')[:2400]) for e in entries if 'pull_request' not in e]

def snapshot(name):
    slug=publish.slug(name)
    repo=publish.api('repos/'+slug)
    if repo['full_name'].lower()!=slug.lower():raise ValueError('Repository moved. Refresh the list.')
    branch=repo['default_branch']
    tip=publish.api('repos/'+slug+'/commits/'+quote(branch,safe=''))['sha']
    if not re.fullmatch('[0-9a-f]{40}',tip):raise ValueError('Could not pin the GitHub revision.')
    # Download through gh to keep authentication entirely outside the web application.
    cmd=[publish.cli(),'api','--hostname','github.com','repos/'+slug+'/zipball/'+tip]
    with subprocess.Popen(cmd,cwd=repos.ROOT,stdout=subprocess.PIPE,stdin=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL,creationflags=repos.CREATE) as proc:
        watchdog=threading.Timer(75,proc.kill)
        watchdog.start()
        try:
            raw=proc.stdout.read(24000001)
            if len(raw)>24000000:
                proc.kill()
                raise ValueError('Archive over 24 MB. Open a trusted local checkout instead.')
            if proc.wait():raise ValueError('Could not download this revision. Check your access and network.')
        finally:watchdog.cancel()
    return repos.extract(raw),repo['full_name'],branch,tip
