"""Run with python -m unittest discover -s tests from the project root."""
from pathlib import Path
import io
import os
import tempfile
import unittest
import zipfile

scratch=tempfile.TemporaryDirectory()
os.environ['GHOST_DATA']=scratch.name
from engine import repos,investigate
from engine.checks import check_example
from engine.repos import run_git,apply_patch
from uuid import uuid4

def task(path,text='',demo=False,scan=False,feature=False):
    return investigate.investigate(path,demo,text,'',scan,uuid4().hex,lambda *a:None,feature)

class Checks(unittest.TestCase):
    def setUp(self):
        self.path=Path(scratch.name)/uuid4().hex
        self.path.mkdir()
        (self.path/'count.ts').write_bytes(b'function count(a: string) {\r\n  return a.lenght;\r\n}\r\n')
        run_git(self.path,'init','-b','main')
        run_git(self.path,'config','user.name','Fixture')
        run_git(self.path,'config','user.email','fixture@localhost')
        run_git(self.path,'add','count.ts')
        run_git(self.path,'commit','--no-gpg-sign','-m','initial')
    def test_scan_review_and_commit(self):
        r=task(self.path,scan=True)
        self.assertEqual(r['status'],'review')
        patch=self.path/'edit.patch'
        patch.write_bytes((r['diff']+'\n').encode())
        run_git(self.path,'-c','core.whitespace=cr-at-eol','apply','--check','--ignore-space-change',str(patch))
        self.assertTrue(apply_patch(self.path,r,'commit'))
        self.assertIn(b'a.length;\r\n',(self.path/'count.ts').read_bytes())
        self.assertEqual(run_git(self.path,'diff','--name-only','HEAD~1','HEAD'),'count.ts')
    def test_stale_view(self):
        r=task(self.path,scan=True)
        (self.path/'count.ts').write_text('new work')
        with self.assertRaises(ValueError):apply_patch(self.path,r,'apply')
        self.assertEqual((self.path/'count.ts').read_text(),'new work')
    def test_new_feature(self):
        r=dict(repos.version(self.path),adding=True,feature=True,file='src/sum.ts',
               before='',after='export const sum = (a:number,b:number) => a + b;',title='Add sum')
        self.assertTrue(apply_patch(self.path,r,'commit'))
        self.assertTrue((self.path/'src/sum.ts').exists())
        with self.assertRaises(ValueError):apply_patch(self.path,r,'apply')
    def test_guarded_paths(self):
        for name in ('../outside.js','.git/main.js','test/../../escape.py','count.ts','secrets.exe'):
            with self.assertRaises(ValueError):repos.new_target(self.path,name)
    def test_unrelated_staged_work(self):
        r=task(self.path,scan=True)
        (self.path/'other.js').write_text('let a=1')
        run_git(self.path,'add','other.js')
        with self.assertRaises(ValueError):apply_patch(self.path,r,'commit')
        self.assertEqual(run_git(self.path,'diff','--cached','--name-only'),'other.js')
    def test_expression(self):
        check=check_example('sum.js','add(2, 3) = 5','function add(a,b){return a-b}','function add(a,b){return a+b}')
        self.assertEqual([x['pass'] for x in check],[False,True])
        self.assertFalse(check_example('a.py','foo(2) = 1','def foo(a): return call(a)',''))
    def test_bad_archive(self):
        f=io.BytesIO()
        with zipfile.ZipFile(f,'w') as z:z.writestr('../bad.js','hello')
        with self.assertRaises(ValueError):repos.extract(f.getvalue())
    def test_new_file_export(self):
        self.assertEqual(investigate.enforce_export('test.ts','Export the function','function add(){}'),'export function add(){}')
    def test_python_literal(self):
        self.assertEqual(investigate.py_info('if status is "ok": pass')['issues'][0]['replacement'],'status == "ok"')
    def test_samples(self):
        root=repos.new_sample()
        for report,feature in [('cart total',False),('sort',False),('search',False),('add clear bag',True)]:
            with self.subTest(report=report):
                r=task(root,report,True,feature=feature)
                self.assertEqual(r['status'],'verified')
                self.assertFalse(r['tests'][0]['pass'])
                self.assertTrue(r['tests'][1]['pass'])
                apply_patch(root,r,'commit',True)
if __name__=='__main__':unittest.main()
