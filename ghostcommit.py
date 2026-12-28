"""Local GhostCommit terminal. Dry run by default, no server or GitHub account required."""
import argparse
import json
import sys
import uuid
from engine import batch, repos, survey, trusted

def show(value):
    return ''.join(c if c in '\n\t' or c.isprintable() else ascii(c)[1:-1] for c in str(value))

def main(args=None):
    parser=argparse.ArgumentParser(prog='ghostcommit',description=__doc__)
    commands=parser.add_subparsers(dest='command',required=True)
    commands.add_parser('bridge',help='Use local Qwen from the deployed GhostCommit page')
    scan=commands.add_parser('scan',help='Review repository files without running them')
    scan.add_argument('folder',nargs='?',default='.')
    scan.add_argument('--json',action='store_true',help='Output machine-readable results')
    scan.add_argument('--deep',action='store_true',help='Review all sections with the installed local model')
    fix=commands.add_parser('fix',help='Draft a patch and show the diff')
    fix.add_argument('folder',help='Path to your local project')
    fix.add_argument('request',nargs='?',default='',help='Omit to check known code rules')
    fix.add_argument('--file',action='append',default=[],help='Project-relative path, repeat to scope the draft')
    fix.add_argument('--feature',action='store_true')
    fix.add_argument('--test',choices=['node','unittest','pytest','npm'],help='Run trusted project tests in temporary copies')
    action=fix.add_mutually_exclusive_group()
    action.add_argument('--apply',action='store_true',help='Ask to write this diff')
    action.add_argument('--commit',action='store_true',help='Ask to write and commit locally')
    opts=parser.parse_args(args)
    if opts.command=='bridge':
        from engine.bridge import serve
        serve()
        return 0
    directory=repos.folder(opts.folder)
    if opts.command=='scan':
        files,coverage=repos.catalog(directory)
        if not files:raise ValueError('No supported files found.')
        result=survey.survey(directory,files,coverage)
        if opts.deep:
            if not result['model']:raise ValueError('Install the local model before using --deep.')
            job=survey.DeepReview(files)
            job.run()
            result['deep']=job.status()
            result['findings'].extend(job.notes)
            if job.error:print('Review incomplete:',show(job.error),file=sys.stderr)
        if opts.json:print(json.dumps(result))
        else:
            print(f"{len(files)} files · {result['lines']} lines · {result['skippedCount']} skipped · {len(result['findings'])} findings")
            for f in result['findings']:print(show(f"{f['file']}:{f['line']}  {f['kind']}  {f['message']}"))
        return int(bool(result.get('deep',{}).get('error')))
    if opts.feature and not opts.request:parser.error('Describe the feature to add.')
    if not opts.request and opts.file:parser.error('Describe an edit or omit --file for automatic mode.')
    result=batch.bundle(directory,False,opts.request,'',not opts.request,uuid.uuid4().hex,
        lambda message,step:print(show(message),file=sys.stderr),feature=opts.feature,
        manual=[{'file':name} for name in opts.file])
    print(show(result['why']))
    print(show(result['diff']))
    print(result['verification'],result['status'])
    for a,b in zip(result['tests'][::2],result['tests'][1::2]):
        print(show(f"{a['example']}  {a['observed']} -> {b['observed']}  {('PASS' if b['pass'] else 'FAIL')}"))
    for item in result['diagnostics']:print(show(item))
    if result['status']=='blocked':
        print('Blocked. No files changed.')
        return 2
    if opts.test:
        print('Running trusted project tests in temporary directories with your user permissions.')
        suite=trusted.run(directory,result,opts.test)
        for side in ('baseline','candidate'):print(side,show(suite[side]['output']))
        if not suite['passed']:
            print('Candidate tests failed. No files changed.')
            return 2
    if not (opts.apply or opts.commit):
        print('Preview only. Use --apply or --commit to review and confirm a fresh draft.')
        return 0
    mode='commit' if opts.commit else 'apply'
    print(show(directory),show(result['branch'] or '(no branch)'))
    if input(f'Type {mode} to confirm this exact diff locally: ').strip()!=mode:
        print('Cancelled. No files changed.')
        return 1
    sha=repos.apply_patch(directory,result,mode)
    print('Local commit '+sha if sha else 'Changes applied locally.')
    return 0

if __name__=='__main__':
    try:sys.exit(main())
    except (OSError,ValueError,EOFError,KeyboardInterrupt) as exc:
        print(show(exc) or 'Cancelled.',file=sys.stderr)
        sys.exit(1)
