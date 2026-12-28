import io
import tempfile
import unittest
from contextlib import redirect_stdout,redirect_stderr
from pathlib import Path
from unittest.mock import patch
import ghostcommit

class Terminal(unittest.TestCase):
    def test_preview_cancel_and_apply_to_local_sample(self):
        with tempfile.TemporaryDirectory() as d,redirect_stdout(io.StringIO()) as output,redirect_stderr(io.StringIO()):
            root=Path(d).resolve()
            path=root/'cart.js'
            path.write_text('export const count = items => items.lenght;\n')
            self.assertEqual(ghostcommit.main(['scan',d]),0)
            self.assertIn('misspelled',output.getvalue())
            self.assertEqual(ghostcommit.main(['fix',d]),0)
            self.assertIn('items.lenght',path.read_text())
            with patch('builtins.input',return_value='no'):
                self.assertEqual(ghostcommit.main(['fix',d,'--apply']),1)
            self.assertIn('items.lenght',path.read_text())
            with patch('builtins.input',return_value='apply'):
                self.assertEqual(ghostcommit.main(['fix',d,'--apply']),0)
            self.assertIn('items.length',path.read_text())
