"""Run this script in the example directory before and after the draft."""
from policy import can_cancel

cases = {'pending': True, 'shipped': False, 'delivered': False}
failures = []
for status, expected in cases.items():
    actual = can_cancel(status)
    ok = actual is expected
    print('PASS' if ok else 'FAIL', status, 'expected', expected, 'got', actual)
    if not ok:
        failures.append(status)
raise SystemExit(1 if failures else 0)
