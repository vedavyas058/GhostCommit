"""Run from the GhostCommit folder. Every fixture is generated locally."""
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from urllib.request import build_opener,ProxyHandler
from engine import batch,revisions,repos

class Drafts(unittest.TestCase):
    def test_exclude_and_revise(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            for n in ['one.py','two.py']:
                (root/n).write_text('label="old"\n')
            old=batch.bundle(root,False,'Replace "old" with "proposed" across all files','',False,'sample',lambda *a:None)
            old['suite']={'passed':True}
            old['status']='verified'
            old['published']={'url':'fixture'}
            r=revisions.update(root,old,'Leave two.py unchanged and change "proposed" to "new"','','next',lambda *a:None)
            self.assertEqual(r['excluded'],['two.py'])
            self.assertEqual(len(r['changes']),1)
            self.assertEqual(r['changes'][0]['after'],'label="new"\n')
            self.assertEqual(r['changes'][0]['before'],'label="old"\n')
            self.assertNotIn('suite',r)
            self.assertNotIn('published',r)
            self.assertEqual(r['status'],'review')
            self.assertEqual((root/'one.py').read_text(),'label="old"\n')
            (root/'two.py').write_text('intervening change')
            with self.assertRaises(ValueError):
                revisions.update(root,old,'skip two.py','','next',lambda *a:None)
    def test_keep_reject_and_followup(self):
        for sentence in ['no','No thanks!','I don’t want that','discard','do not push this']:
            self.assertTrue(revisions.DECLINE.fullmatch(sentence))
        for sentence in ['No, use blue','I do not want this color','change the label']:
            self.assertFalse(revisions.DECLINE.fullmatch(sentence))
        sample={'changes':[{'file':'src/a.js'},{'file':'src/b.js'}]}
        for text in ['skip src/a.js', 'Leave a.js alone', "don't touch src/a.js", 'exclude a.js']:
            remaining,rest,skipped=revisions.scope(text,sample)
            self.assertEqual([r['file'] for r in remaining],['src/b.js'])
            self.assertEqual(rest,'')
            self.assertEqual(skipped,['src/a.js'])
        with self.assertRaises(ValueError):revisions.scope('skip missing.js',sample)
    def test_disposable_browser_review(self):
        with tempfile.TemporaryDirectory() as folder:
            with socket.socket() as sock:
                sock.bind(('127.0.0.1',0))
                port=sock.getsockname()[1]
            url=f'http://127.0.0.1:{port}'
            env=dict(os.environ,GHOST_DATA=folder,GHOST_PORT=str(port),GHOST_REVIEW_TEST=url)
            server=subprocess.Popen([sys.executable,'-X','utf8','app.py'],env=env,creationflags=repos.CREATE)
            try:
                client=build_opener(ProxyHandler({}))
                for _ in range(80):
                    if server.poll() is not None:self.fail('Temporary server failed to start')
                    try:
                        with client.open(url,timeout=1):break
                    except OSError:time.sleep(.25)
                root=next((Path(folder)/'projects').glob('fieldnote-*'))
                # Disposable layers let the UI test trace an API method and a failed status check.
                for name,src in {
                    'frontend/orders.ts':"export const orders = () => fetch('/api/orders', { method: 'POST' })\n",
                    'backend/orders.py':"def can_cancel(status):\n    return status == 'pending' or status == 'shipped'\n\n@app.get('/api/orders')\ndef list_orders():\n    return []\n",
                    'tests/test_orders.py':"from backend.orders import can_cancel\nassert can_cancel('pending') == True\nassert can_cancel('shipped') == False\nassert can_cancel('delivered') == False\n",
                    'docs/ordering.md':'# Orders\nShipped orders cannot be cancelled.\n',
                    'config/defaults.toml':'page_limit = 100\n',
                    'database/orders.sql':'SELECT status FROM orders;\n',
                }.items():
                    p=root/name
                    p.parent.mkdir(parents=True,exist_ok=True)
                    p.write_text(src,encoding='utf8')
                def snapshot():
                    return {f.relative_to(root):f.read_bytes() for f in root.rglob('*') if '.git' not in f.parts and f.is_file()}
                before=snapshot()
                initial=repos.run_git(root,'status','--porcelain')
                head=repos.version(root)
                subprocess.run(['node','tests/feedback-ui.cjs'],check=True,env=env,timeout=85,creationflags=repos.CREATE)
                db=sqlite3.connect(str(Path(folder)/'history.db'))
                try:
                    rows=db.execute('select id,status,result from runs order by created').fetchall()
                    self.assertEqual([r[1] for r in rows],['superseded','rejected'])
                    self.assertEqual(json.loads(rows[1][2])['parent'],rows[0][0])
                    self.assertEqual(json.loads(rows[1][2])['decision']['text'],'No thanks')
                    root=Path(db.execute('select path from projects').fetchone()[0])
                    self.assertTrue(root.is_relative_to(Path(folder).resolve()))
                    self.assertEqual(snapshot(),before)
                    self.assertEqual(repos.run_git(root,'status','--porcelain'),initial)
                    self.assertEqual(repos.version(root),head)
                    self.assertEqual(repos.run_git(root,'rev-list','--count','HEAD'),'1')
                finally:db.close()
            finally:
                server.terminate()
                server.wait(timeout=10)
