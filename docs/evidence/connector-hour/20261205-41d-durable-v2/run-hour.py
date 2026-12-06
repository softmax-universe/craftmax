#!/usr/bin/env python3
"""Detached real-clock capture; always archive + commit + push, even on failure."""
import collections,datetime,gzip,hashlib,json,os,pathlib,shutil,subprocess,time,traceback
H=pathlib.Path.home(); repo=H/'craftmax-hour-41d'; ctl=H/'craftmax-control'; runid='20261205-41d-durable-v2'
raw=ctl/runid;raw.mkdir(exist_ok=True); dest=repo/'docs/evidence/connector-hour'/runid
os.chdir(repo)
def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat()
def git(*args): return subprocess.check_output(['git',*args],text=True).strip()
env=os.environ.copy();env.update(PATH=str(H/'tools/node-v22.21.1-linux-x64/bin')+':'+env['PATH'],TMPDIR=str(H/'craftmax-tmp'),CRAFTMAX_HOUR_OUT=str(raw))
# Neither NODE_OPTIONS nor any provider/model credentials enter the capture.
for k in list(env):
 if k in ['NODE_OPTIONS','NODE_PATH'] or any(s in k for s in ['API_KEY','GH_TOKEN','GITHUB_TOKEN','MODEL','PROVIDER']): env.pop(k,None)
source=git('rev-parse','HEAD'); start=now(); mono=time.monotonic(); rc=255;error=None
provenance={'sourceRevision':source,'wrapperStartedAt':start,'instanceId':'i-0dfc5f07bba44bc18','host':'172.31.56.160','shape':'m7i.large','recordedRepliesOnly':True,'command':['node','connector/paper/hour.mjs'],'clockOverride':False,'nodeOptions':env.get('NODE_OPTIONS'),'hardTimeoutSeconds':4500,'selfTerminateAfterBootMinutes':120,'requiredInvariant':'One unaccelerated 3600s actual Paper capture; preserve raw evidence on every exit.','suggestedMechanism':'Detached setsid/nohup Python supervisor, timeout foreground node, gzip and git finalizer.'}
(ctl/'STARTED.json').write_text(json.dumps(provenance,indent=2)+'\n')
try:
 with (raw/'capture.log').open('wb') as log:
  rc=subprocess.run(['timeout','--signal=TERM','--kill-after=30s','4500s','node','connector/paper/hour.mjs'],env=env,stdout=log,stderr=subprocess.STDOUT).returncode
except BaseException:
 error=traceback.format_exc()
finally:
 try:
  # On harness failure, recover authoritative audit directly from its isolated state.
  locations=list((H/'craftmax-tmp').glob('connector-hour-*'))
  if (raw/'location.json').exists(): state=pathlib.Path(json.loads((raw/'location.json').read_text())['state'])
  elif len(locations)==1: state=locations[0]
  else: state=None
  if state:
   for name,rel in [('actions.jsonl','paper/plugins/CraftmaxAdapter/actions.jsonl'),('paper.log','paper.log')]:
    if not (raw/name).exists() and (state/rel).exists(): shutil.copyfile(state/rel,raw/name)
  dest.mkdir(parents=True,exist_ok=True)
  counts=collections.Counter();outcomes=collections.Counter();audit=collections.Counter(); rate_limited=0; missing=[]; selected={}
  ep=raw/'events.jsonl'
  if ep.exists():
   for line in ep.open():
    row=json.loads(line);counts[row['kind']]+=1
    if row.get('message',{}).get('result',{}).get('code')=='rate_limited' or row.get('outcome',{}).get('result',{}).get('code')=='rate_limited': rate_limited+=1
    if row['kind'] in ['provenance','begin','end','failure']: selected[row['kind']]=row
    if row['kind']=='outcome': outcomes[row['outcome']['source']+':'+row['outcome']['result']['code']]+=1
  ap=raw/'actions.jsonl'
  if ap.exists():
   for line in ap.open(): audit[json.loads(line).get('result',{}).get('code','missing')]+=1
  for name in ['events.jsonl','actions.jsonl','paper.log','capture.log']:
   p=raw/name
   if not p.exists(): missing.append(name)
   with gzip.open(dest/(name+'.gz'),'wb') as z:
    if p.exists():
     with p.open('rb') as f: shutil.copyfileobj(f,z)
  for name in ['deployment.json','location.json']:
   if (raw/name).exists(): shutil.copyfile(raw/name,dest/name)
  provenance.update(wrapperEndedAt=now(),wrapperElapsedSeconds=time.monotonic()-mono,captureExitCode=rc,exception=error,missingRawFiles=missing,rateLimitedEventCount=rate_limited,eventCounts=dict(counts),outcomeCounts=dict(outcomes),auditResultCounts=dict(audit),records=selected)
  (dest/'counts-provenance.json').write_text(json.dumps(provenance,indent=2)+'\n')
  shutil.copyfile(__file__,dest/'run-hour.py')
  verify=subprocess.run(['node','connector/paper/verify-hour.mjs',str(dest),'--gzip'],env=env,capture_output=True,text=True)
  (dest/'verification.json' if verify.returncode==0 else dest/'verification-failure.txt').write_text(verify.stdout+verify.stderr)
  hashes={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in dest.iterdir() if p.is_file()}
  (dest/'SHA256SUMS.json').write_text(json.dumps(hashes,indent=2)+'\n')
  git('add',str(dest.relative_to(repo)))
  git('commit','-m',f'Record detached actual-hour capture {runid} (exit {rc})')
  commit=git('rev-parse','HEAD'); pushrc=255
  for attempt in range(3):
   p=subprocess.run(['git','push','origin','HEAD:refs/heads/proof/41-d-wall-hour'],capture_output=True,text=True)
   (ctl/'push.log').write_text(p.stdout+p.stderr);pushrc=p.returncode
   if pushrc==0: break
   time.sleep(10)
  remote=git('ls-remote','origin','refs/heads/proof/41-d-wall-hour').split()[0]
  done={'finishedAt':now(),'captureExitCode':rc,'verifyExitCode':verify.returncode,'pushExitCode':pushrc,'commit':commit,'remoteCommit':remote,'remoteMatches':remote==commit,'evidenceDir':str(dest),'sourceRevision':source}
  # Persistent copy on the always-on hub is fetched by the wake-up card before teardown.
  (ctl/'DONE.json').write_text(json.dumps(done,indent=2)+'\n')
  print(json.dumps(done),flush=True)
 except BaseException:
  (ctl/'FINALIZER_FAILED.txt').write_text(traceback.format_exc())
  (ctl/'DONE.json').write_text(json.dumps({'captureExitCode':rc,'finalizerFailed':True,'error':traceback.format_exc(),'finishedAt':now()},indent=2)+'\n')
  raise