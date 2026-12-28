import base64
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

scratch=tempfile.TemporaryDirectory()
os.environ['GHOST_DATA']=scratch.name
from engine import repos, publish, batch, trusted

class ChangeSetTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name).resolve()
        def git(*a):return repos.run_git(self.root,*a)
        self.git=git
        git('init','-b','main')
        git('config','user.name','Test')
        git('config','user.email','fixture@localhost')
        for name in ['first.js','second.js']:
            (self.root/name).write_bytes(b'export const color="plum";\n')
        git('add','first.js','second.js')
        git('commit','--no-gpg-sign','-m','init')
    def make(self):
        return batch.bundle(self.root,False,'Replace "plum" with "indigo" across all files','',False,'xx',lambda *a:None)
    def test_combined_patch_and_one_commit(self):
        r=self.make()
        self.assertEqual(len(r['changes']),2)
        f=self.root/'all.patch'
        f.write_bytes((r['diff']+'\n').encode())
        self.git('apply','--check',str(f))
        repos.apply_patch(self.root,r,'commit',True)
        self.assertEqual(self.git('rev-list','--count','HEAD'),'2')
        self.assertEqual(self.git('diff','--name-only','HEAD~1','HEAD').splitlines(),['first.js','second.js'])
    def test_stale_second_file_does_not_edit_first(self):
        r=self.make()
        (self.root/'second.js').write_text('const later=42')
        with self.assertRaises(ValueError):repos.apply_patch(self.root,r,'apply')
        self.assertIn('plum',(self.root/'first.js').read_text())
    def test_mid_write_rollback(self):
        r=self.make()
        original=repos.replace
        def fail_second(target,payload,expected):
            if target.name=='second.js':raise OSError('no disk space')
            original(target,payload,expected)
        with patch.object(repos,'replace',fail_second),self.assertRaises(OSError):
            repos.apply_patch(self.root,r,'commit',True)
        self.assertEqual(self.git('status','--porcelain'),'')
    def test_missing_import_detected(self):
        original={'a.ts':'export const foo=1;', 'b.ts':'import { foo } from "./a";'}
        self.assertTrue(batch.crosscheck(original,{**original,'a.ts':'export const bar=1;'}))
        self.assertFalse(batch.crosscheck(original,{n:s.replace('foo','bar') for n,s in original.items()}))
    def test_permission_and_role_checks(self):
        with self.assertRaises(ValueError):publish.slug('https://elsewhere.invalid/me/project')
        self.assertEqual(publish.slug('git@github.com:company/app.git'),'company/app')
    def test_test_copies_dont_modify_checkout(self):
        (self.root/'check.test.js').write_text("""const fs=require('fs'),assert=require('assert');
require('node:test')('both files',()=>{for(const file of ['first.js','second.js']) assert.ok(fs.readFileSync(file,'utf8').includes('indigo'))});""")
        self.git('add','check.test.js')
        self.git('commit','--no-gpg-sign','-m','test')
        result=self.make()
        report=trusted.run(self.root,result,'node')
        self.assertTrue(report['improved'])
        self.assertEqual(self.git('status','--porcelain'),'')

class PlanningTests(unittest.TestCase):
    def test_multi_file_model_retry_and_examples(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            (root/'add.py').write_text('def add(a, b):\n    return a - b\n')
            (root/'multiply.py').write_text('def multiply(a, b):\n    return a + b\n')
            code=['    return a + b\n\ndef multiply(a, b):\n    return a * b','    return a * b','    return a + b']
            calls=[]
            def answer(path,*args):
                calls.append(path)
                return 2,2,code.pop(0),'Correct operator'
            with patch.object(batch.model,'propose',answer):
                r=batch.bundle(root,False,'Fix add.py and multiply.py. Check add(2,3) = 5 and multiply(2,3) = 6','',False,'test',lambda *a:None)
            self.assertEqual(calls,['add.py','multiply.py','add.py'])
            self.assertEqual(r['status'],'verified')
            self.assertEqual(r['attempts'],2)
            self.assertEqual([item['pass'] for item in r['tests']],[False,True,False,True])
            self.assertNotIn('multiply',r['changes'][0]['after'])
    def test_ambiguous_missing_and_unique_path(self):
        def resolve(query,paths):
            return batch.plan(query,False,False,'',False,dict.fromkeys(paths,''),{},paths,[],[])
        self.assertEqual(resolve('Fix util.py',['src/util.py'])[0][0],'src/util.py')
        with self.assertRaises(ValueError):resolve('Fix util.py',['lib/util.py','src/util.py'])
        with self.assertRaises(ValueError):resolve('Fix a.py and b.py',['a.py'])

class PublishingTests(unittest.TestCase):
    def setUp(self):
        self.calls=[]
        self.push=True
        self.tip='b'*40
        self.project={'kind':'github','remote':'someone/app'}
        self.result={'title':'Fix output','status':'review','changes':[batch.piece('a.js','const a=1','const a=2','test')]}
        self.task='19bdbec4ab5e333'
    def fake(self,endpoint,payload=None,missing=False):
        if payload is not None:
            self.calls.append((endpoint,payload))
            if endpoint=='graphql':return {'data':{'createCommitOnBranch':{'commit':{'url':'https://github.com/someone/app/commit/example','oid':'e'*40}}}}
            if endpoint.endswith('/forks'):return {'full_name':'tester/app'}
            if endpoint.endswith('/pulls'):return {'html_url':'https://github.com/someone/app/pull/1'}
            return {'sha':'f'*40}
        if endpoint=='user':return {'login':'tester'}
        if endpoint=='repos/someone/app':
            return dict(full_name='someone/app',name='app',archived=False,default_branch='main',
                        id=32,private=False,permissions={'push':self.push})
        if endpoint.endswith('/commits/main'):return dict(sha=self.tip,commit={'tree':{'sha':'a'*40}})
        if '/git/commits/' in endpoint:return {'sha':self.tip}
        if '/git/trees/' in endpoint:return {'tree':[dict(path='a.js',mode='100644',sha='f'*40)]}
        if '/git/blobs/' in endpoint:return {'content':base64.b64encode(b'const a=1').decode()}
        if missing:return None
        raise AssertionError(endpoint)
    def test_changed_base_stops_before_any_write(self):
        with patch.object(publish,'api',self.fake):
            plan=publish.preview(self.project,self.result,self.task)
            self.tip='c'*40
            with self.assertRaises(ValueError):publish.publish(self.project,self.result,self.task,plan)
            self.assertEqual(self.calls,[])
    def test_fork_and_pr_are_separate_from_upstream_refs(self):
        self.push=False
        with patch.object(publish,'api',self.fake):
            preview=publish.preview(self.project,self.result,self.task)
            self.assertEqual(self.calls,[])
            self.assertTrue(preview['createFork'])
            receipt=publish.publish(self.project,self.result,self.task,preview)
            self.assertIn('pr',receipt)
            self.assertEqual([x[0] for x in self.calls],['repos/someone/app/forks','repos/tester/app/git/trees','repos/tester/app/git/commits','repos/tester/app/git/refs','repos/someone/app/pulls'])
            self.assertEqual(self.calls[-1][1]['head'],'tester:ghostcommit/19bdbec4ab5e')
    def test_denied_expired_and_replayed_approvals(self):
        import app
        pair=('abc',time.monotonic()+120,{},'stable')
        with patch.object(app,'read_review',return_value=({'result':'stable'},self.project,self.result)),patch.object(publish,'publish') as remote:
            for token,approve,ttl in [('bad',True,120),('abc',False,120),('abc',True,-1)]:
                app.approvals[self.task]=(pair[0],time.monotonic()+ttl,{},pair[3])
                with self.assertRaises(ValueError):app.upload_change(self.task,app.ConfirmPush(ticket=token,approve=approve))
                self.assertNotIn(self.task,app.approvals)
            with self.assertRaises(ValueError):app.upload_change(self.task,app.ConfirmPush(ticket='abc',approve=True))
            remote.assert_not_called()
    def test_remote_source_mismatch_causes_no_writes(self):
        with patch.object(publish,'api',self.fake):
            self.result['changes'][0]['before']='different'
            with self.assertRaises(ValueError):publish.preview(self.project,self.result,self.task)
            self.assertFalse(self.calls)
    def test_direct_commit_pins_tip_and_encodes_content(self):
        with patch.object(publish,'api',self.fake):
            self.result['changes'].append(batch.piece('b.js','','export const b=3','second file',True))
            plan=publish.preview(self.project,self.result,self.task,direct=True)
            self.assertEqual(self.calls,[])
            receipt=publish.publish(self.project,self.result,self.task,plan)
            self.assertTrue(receipt['direct'])
            self.assertEqual(len(self.calls),1)
            endpoint,payload=self.calls[0]
            self.assertEqual(endpoint,'graphql')
            data=payload['variables']['input']
            self.assertEqual(data['expectedHeadOid'],self.tip)
            self.assertEqual(data['branch'],{'repositoryNameWithOwner':'someone/app','refName':'main'})
            self.assertEqual([base64.b64decode(x['contents']) for x in data['fileChanges']['additions']],[b'const a=2',b'export const b=3'])
    def test_direct_destination_must_be_exact(self):
        import app
        plan={'direct':True,'target':'someone/app','base':'main'}
        with patch.object(app,'read_review',return_value=({'result':'stable'},self.project,self.result)),patch.object(publish,'publish') as remote:
            app.approvals[self.task]=('abc',time.monotonic()+120,plan,'stable')
            with self.assertRaises(ValueError):app.upload_change(self.task,app.ConfirmPush(ticket='abc',approve=True,destination='someone/app@dev'))
            remote.assert_not_called()
    def test_direct_commit_requires_write_and_unchanged_base(self):
        with patch.object(publish,'api',self.fake):
            plan=publish.preview(self.project,self.result,self.task,direct=True)
            self.tip='d'*40
            with self.assertRaises(ValueError):publish.publish(self.project,self.result,self.task,plan)
            self.push=False
            with self.assertRaises(ValueError):publish.preview(self.project,self.result,self.task,direct=True)
            self.assertEqual(self.calls,[])
    def test_pinned_import_disallows_stale_review(self):
        with patch.object(publish,'api',self.fake):
            self.project['tip']='f'*40
            with self.assertRaises(ValueError):publish.preview(self.project,self.result,self.task)
            self.assertFalse(self.calls)

class FeedbackTests(unittest.TestCase):
    def setUp(self):
        import app
        self.app=app
        self.row={'id':'sample','project':'project','title':'Scan','status':'review','report':'','evidence':'',
                  'result':json.dumps({'file':'a.js','diff':'-old\n+new','request':{}})}
        def persist(sql,state,data,key):
            self.assertEqual(key,'sample')
            self.row.update(status=state,result=data)
        def lookup(sql,*args):
            return {'kind':'local'} if 'FROM projects' in sql else self.row.copy()
        for obj in (patch.object(app,'get',side_effect=lookup),patch.object(app,'write',side_effect=persist)):
            obj.start()
            self.addCleanup(obj.stop)
        app.approvals['sample']=('previous',time.monotonic()+90,{},'stale')
        self.addCleanup(app.approvals.pop,'sample',None)
    def test_reject_is_final_and_revokes_approval(self):
        app=self.app
        decision=app.Feedback(action='reject',text='Leave this version alone.')
        with patch.object(app,'start') as begin:
            r=app.review_feedback('sample',decision)
            self.assertEqual(r['status'],'rejected')
            self.assertNotIn('sample',app.approvals)
            with self.assertRaises(ValueError):app.read_review('sample')
            with self.assertRaises(ValueError):app.review_feedback('sample',decision)
            begin.assert_not_called()
    def test_revision_creates_unapproved_request_from_original(self):
        app=self.app
        with patch.object(app,'start',return_value={'id':'replacement'}) as begin:
            r=app.review_feedback('sample',app.Feedback(action='revise',text='Keep the old labels'))
            self.assertEqual(r['status'],'superseded')
            self.assertNotIn('sample',app.approvals)
            self.assertEqual(r['result']['decision']['next'],'replacement')
            self.assertEqual(begin.call_args.args[0].report,'Keep the old labels')
            self.assertIn('+new',begin.call_args.args[0].evidence)
            self.assertEqual(begin.call_args.args[0].files[0].file,'a.js')
            with self.assertRaises(ValueError):app.read_review('sample')
    def test_published_work_cannot_be_rejected(self):
        self.row['result']=json.dumps({'published':{'sha':'abc'}})
        with self.assertRaises(ValueError):
            self.app.review_feedback('sample',self.app.Feedback(action='reject'))

class ExplorationTests(unittest.TestCase):
    def test_python_and_commonjs_imports(self):
        from engine import knowledge
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            (root/'price.py').write_text('def total(items): return sum(items)')
            (root/'test_price.py').write_text('from price import total')
            (root/'route.js').write_text("router.post('/cart', handler)")
            (root/'app.js').write_text("const route=require('./route')")
            (root/'app.test.js').write_text("const app=require('./app')")
            data=knowledge.inspect(root,'total items')
            self.assertEqual(data['edges'],3)
            info={f['file']:f for f in data['files']}
            self.assertEqual(info['price.py']['tests'],['test_price.py'])
            self.assertEqual(info['route.js']['tests'],['app.test.js'])
            self.assertEqual(info['route.js']['routes'][0]['path'],'/cart')
            self.assertEqual(info['route.js']['impact'],2)
    def test_interactive_login_does_not_collect_credentials(self):
        from engine import account
        with patch.object(account,'session',None),patch.object(account.subprocess,'Popen') as start,patch.dict(os.environ,{},clear=True),patch.object(publish,'cli',return_value='gh'):
            start.return_value.poll.return_value=None
            self.assertEqual(account.login(),{'waiting':True})
            args,kwargs=start.call_args
            self.assertIn('--web',args[0])
            self.assertNotIn('stdout',kwargs)
            self.assertNotIn('stdin',kwargs)
            self.assertEqual(account.account(),{'waiting':True})
