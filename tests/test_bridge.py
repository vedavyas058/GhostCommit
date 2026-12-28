import unittest
from unittest.mock import patch
from engine import bridge

class Companion(unittest.TestCase):
    def setUp(self):
        self.data=dict(task="allowed('cold') = false, allowed('warm') = true",
            files=[dict(path='state.py',text="def allowed(s):\n    return s == 'cold'\n")])
    def test_retry_from_signature_and_examples(self):
        with patch.object(bridge.model,'propose',return_value=(2,2,'    return True','incomplete')), \
             patch.object(bridge.model,'complete',return_value={'source':"def allowed(s):\n    return s == 'warm'",'summary':'Check warm state'}) as retry:
            result=bridge.propose(self.data)
        self.assertIn('False → True',result['checks'])
        self.assertIn('True → False',result['checks'])
        self.assertNotIn("return s == 'cold'",retry.call_args.args[0])
        self.assertIn("return s == 'cold'",self.data['files'][0]['text'])
    def test_reject_unreachable_code(self):
        with patch.object(bridge.model,'propose',return_value=(2,2,'    return True','invalid')), \
             patch.object(bridge.model,'complete',return_value={'source':"def allowed(s):\n    return s == 'warm'\n    return True",'summary':'bad'}):
            with self.assertRaisesRegex(ValueError,'unreachable'):bridge.propose(self.data)
    def test_bad_selection(self):
        with self.assertRaises(ValueError):bridge.propose(dict(files=[]))
        with self.assertRaises(ValueError):bridge.propose(dict(files=[dict(path='db.bin',text='')]))
