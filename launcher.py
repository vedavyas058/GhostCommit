"""Launch or reopen GhostCommit without requiring a permanently running terminal."""
import os
import subprocess
from pathlib import Path
import sys
import time
import urllib.request
import webbrowser

BASE=Path(__file__).resolve().parent
LOCAL=BASE/'.local'
ADDRESS='http://127.0.0.1:5178/'
client=urllib.request.build_opener(urllib.request.ProxyHandler({}))

def ready():
    try:
        with client.open(ADDRESS,timeout=1) as r:
            return b'<title>GhostCommit' in r.read(900)
    except OSError:return False

if __name__=='__main__':
    LOCAL.mkdir(exist_ok=True)
    if not ready():
        with (LOCAL/'server.log').open('ab') as log:
            proc=subprocess.Popen([sys.executable,'-X','utf8','-u','app.py'],cwd=BASE,
                stdin=subprocess.DEVNULL,stdout=log,stderr=log,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        (LOCAL/'server.pid').write_text(str(proc.pid))
        for _ in range(40):
            if ready():break
            if proc.poll() is not None:break
            time.sleep(.35)
    if not ready():
        raise SystemExit('GhostCommit did not start. Check .local/server.log and port 5178.')
    if '--headless' not in sys.argv:webbrowser.open(ADDRESS)
    print(ADDRESS)
