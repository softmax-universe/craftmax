import pathlib, runpy, sqlite3, sys

def trace(frame, event, arg):
    if event == 'exception' and isinstance(arg[1], sqlite3.OperationalError):
        print('SQLite diagnostic:', pathlib.Path(frame.f_code.co_filename).name, frame.f_lineno, str(arg[1]), file=sys.stderr)
    return trace

sys.settrace(trace)
sys.argv = [str(pathlib.Path.home()/'.hermes/bin/github_quota.py'), '--metered', '--optional-token', '--reason', 'card t_57225f79872e4764 exact-head review receipt', '--', str(pathlib.Path.home()/'.local/bin/gh'), 'pr', 'comment', '60', '--repo', 'softmax-universe/craftmax', '--body-file', 'review-receipt.md']
runpy.run_path(sys.argv[0], run_name='__main__')
