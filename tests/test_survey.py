import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from engine import batch,checks,repos,survey

class SurveyTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
    def put(self,name,source):
        p=self.root/name
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(source,encoding='utf8')
    def test_checks_frontend_data_docs_tests_config_and_backend(self):
        files={
            'frontend/cart.jsx':'export function Cart(){ return <img src="logo.png"/> }',
            'backend/price.py':'def add(x,y): return x-y',
            'tests/test_price.py':'from backend.price import add\nassert add(2,3) == 5',
            'frontend/extra.js':'import "./gone.js";',
            'data/query.sql':'SELECT title FROM books WHERE author = NULL;',
            'docs/readme.md':'[More](gone.md)',
            'config/settings.toml':'test = [',
            '.github/workflows/build.yml':'\tname: run',
            'android/Main.kt':'class Sample',
            'service/worker.go':'package main',
            '.env':'PRIVATE',
            'node_modules/lib/a.ts':'ignored',
            'key.pem':'PRIVATE',
            'large.py':' '*512001,
        }
        for n,s in files.items():self.put(n,s)
        indexed,coverage=repos.catalog(self.root)
        report=survey.survey(self.root,indexed,coverage)
        self.assertEqual(report['total'],10)
        self.assertTrue(report['limited'])
        self.assertEqual(report['skippedCount'],4)
        self.assertNotIn('PRIVATE',str(report))
        self.assertEqual(set(report['counts']),{'Config','Frontend','Backend','Data','Docs','Other source','Tests'})
        kinds={x['kind'] for x in report['findings']}
        self.assertTrue({'Accessibility','Behavior mismatch','Local link','SQL comparison','YAML indentation','Unresolved import','Config syntax'}<=kinds)
        self.assertEqual(report['formulas'][0]['actual'],'-1.0')
        self.assertEqual(report['formulas'][0]['file'],'backend/price.py')
    def test_over_500_sources_and_twenty_four_edits(self):
        for i in range(520):self.put(f'file{i:04}.py','color="plum"\n' if i<24 else 'a=0\n')
        self.put('last.py','def final():\n    return 1\n'+'# notes\n'*26000)
        indexed,coverage=repos.catalog(self.root)
        self.assertEqual(len(indexed),521)
        self.assertFalse(coverage['limited'])
        result=batch.bundle(self.root,False,'Replace "plum" with "indigo" across all files','',False,'test',lambda *a:None)
        self.assertEqual(len(result['changes']),24)
        self.assertEqual(result['count'],521)
        self.assertEqual((self.root/'file0000.py').read_text(),'color="plum"\n')
    def test_zip_includes_workflows_and_docs(self):
        archive=io.BytesIO()
        with zipfile.ZipFile(archive,'w') as z:
            for p in ['x/README.md','x/src/App.java','x/.github/workflows/build.yml','x/.env','x/node_modules/z.js']:
                z.writestr(p,'data')
        with patch.object(repos,'DATA',self.root):
            root=repos.extract(archive.getvalue())
            self.assertEqual(set(repos.catalog(root)[0]),{'README.md','src/App.java','.github/workflows/build.yml'})
    def test_deep_covers_last_section_and_drops_invented_quotes(self):
        files={'view.jsx':'first\n'+'a'*7200+'\nlastSnippet()', 'README.md':'simple'}
        def answer(prompt,fmt,limit):
            if fmt==survey.REVIEW:return {'decision':'supported','test':'expected result'}
            return {'quote':'lastSnippet()' if 'lastSnippet()' in prompt else 'nonexistent()','problem':'hypothesis','example':'try this'}
        job=survey.DeepReview(files)
        with patch.object(survey.model,'complete',side_effect=answer) as calls:job.run()
        self.assertEqual(job.completed,2)
        self.assertEqual(job.done,job.total)
        self.assertEqual(calls.call_count,4)
        self.assertEqual([n['line'] for n in job.notes],[3])
        self.assertEqual(job.files,{})
    def test_cancel(self):
        job=survey.DeepReview({'a.py':'x=1'})
        job.cancel.set()
        with patch.object(survey.model,'complete') as complete:job.run()
        self.assertEqual(job.state,'stopped')
        complete.assert_not_called()
    def test_model_can_reject_a_grounded_but_unsupported_finding(self):
        answers=[dict(quote='return x',problem='wrong',example='empty'),dict(decision='uncertain',test='')]
        with patch.object(survey.model,'complete',side_effect=answers):
            self.assertIsNone(survey.analyze_chunk('a.py','def identity(x): return x',''))
    def test_api_method_linkage_and_conditional_logic(self):
        files={'web/cart.ts':"""fetch('/api/cart')
fetch('/api/cart/23')
fetch('/api/cart', {method:'POST'})
fetch('/api/cart', options)
fetch('https://external.example/api/cart')
// fetch('/api/cart')
axios.post('/checkout')
if(status !== 'sent' || status !== 'delivered') retry()
items.forEach(async item => await load(item))
if(typeof items === 'array') go()
""",'app.js':"const api=require('./routes/cart'); app.use('/api',api)",
               'routes/cart.js':"router.post('/cart',create)\nrouter.get('/cart/:id',get)",
               'backend/server.py':"@app.route('/checkout', methods=['POST'])\ndef checkout(pending=[]):\n    ordered=pending.sort()\n    return ordered"}
        r=survey.survey(self.root,files,{})
        self.assertEqual([c['matched'] for c in r['calls']],[False,True,True,True])
        alerts=[f for f in r['findings'] if f['kind']=='HTTP method']
        self.assertEqual(len(alerts),1)
        self.assertIn('routes/cart.js line 1',alerts[0]['message'])
        self.assertEqual(len([f for f in r['findings'] if f['kind']=='Code logic']),5)
        self.assertEqual(next(u['users'] for u in r['files'] if u['file']=='backend/server.py'),1)
    def test_existing_tests_block_a_regression_even_without_typed_examples(self):
        self.put('order.py',"def is_open(status):\n    return status == 'open'\n")
        self.put('tests/test_order.py',"from order import is_open\nassert is_open('open') == True\nassert is_open('closed') == False\nassert is_open('pending') == True")
        files,cov=repos.catalog(self.root)
        r=survey.survey(self.root,files,cov)
        self.assertEqual([t['passed'] for t in r['formulas']],[True,True,False])
        def generate(replacement):
            with patch.object(batch.model,'propose',return_value=(2,2,replacement,'Check status')):
                return batch.bundle(self.root,False,'Correct is_open in order.py','',False,'test',lambda *a:None)
        self.assertEqual(generate('    return True')['status'],'blocked')
        result=generate("    return status == 'open' or status == 'pending'")
        self.assertEqual(result['status'],'verified')
        self.assertEqual(len(result['tests']),6)
    def test_ts_test_cases(self):
        files={'ui/state.ts':"""export function ready(status: string): boolean { return status === 'ready' && status === 'sent'; }""",
               'ui/state.test.ts':"""import {ready} from './state'
assert.strictEqual(ready('idle'), false)
expect(ready('ready')).toBe(true)
// assert.equal(ready('sent'), true)
"""}
        r=survey.survey(self.root,files,{})
        self.assertEqual([t['passed'] for t in r['formulas']],[True,False])
        self.assertEqual({q['kind'] for q in r['findings']},{'Code logic','Behavior mismatch'})

class CodeBehaviorTests(unittest.TestCase):
    def test_branch_and_string_checks(self):
        old='function eligible(age){ return age > 18; }'
        after='function eligible(age){ return age >= 18 && age < 65; }'
        trials=checks.check_example('a.js','eligible(17) = false, eligible(18) = true, eligible(65) = false',old,after)
        self.assertEqual([r['pass'] for r in trials],[True,True,False,True,False,True])
        self.assertFalse(checks.matches(0,'false'))
        self.assertFalse(checks.matches(True,'1'))
        self.assertEqual(checks.observe("def label(x):\n    if x == '': return 'missing'\n    return x.strip().lower()", 'a.py','label',['']),'missing')
        self.assertEqual(checks.observe("const label = (s: string): string => s.trim().toLowerCase();",'a.ts','label',[' NEW ']),'new')
        self.assertIsNone(checks.observe('def grow(x): return x * 100000000','a.py','grow',['no']))
        self.assertIsNone(checks.observe('def run(x): return open(x)','a.py','run',['no']))
    def test_regression_blocks_batch_even_if_first_case_fixed(self):
        examples='area(2) = 4, area(3) = 9'
        src='def area(n): return n+6'
        wrong='def area(n): return 4'
        good='def area(n):\n    v=n**2\n    return v'
        self.assertEqual(checks.verdict(checks.check_example('a.py',examples,src,wrong),['a.py']),'blocked')
        self.assertEqual(checks.verdict(checks.check_example('a.py',examples,src,good),['a.py']),'verified')
        self.assertEqual(checks.calculate('const dist = (a: number, b: number) => Math.sqrt(a**2 + b**2);','dist',[3,4],False),5)
        self.assertEqual(list(checks.examples('assert f(3)==2+2')),[])
    def test_nontrivial_model_formula(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/'formulas.py').write_text('def square(n):\n    return n+2\n')
            with patch.object(batch.model,'propose',return_value=(2,2,'    return n**2','Square the input')):
                result=batch.bundle(root,False,'Fix square. square(2)=4, square(3)=9, square(-4)=16','',False,'test',lambda *a:None)
            self.assertEqual(len(result['tests']),6)
            self.assertEqual(result['status'],'verified')
