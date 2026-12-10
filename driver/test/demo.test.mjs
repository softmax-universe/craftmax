import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {parse} from '../bin/craftmax-drive.mjs';

for(const [label,args] of [
  ['missing body',['mc.stop']],['old wire name',['mc.fly_to','h_test','{}']],
  ['unknown field',['mc.stop','h_test','{"oops":true}']],
  ['deadline',['mc.stop','h_test','{}','61']],['bad JSON',['mc.stop','h_test','{']],
]) test(`drive rejects ${label} before connecting`,()=>assert.throws(()=>parse(args)));
test('drive validates current names and preserves exact body/args',()=>{
  assert.deepEqual(parse(['mc.dig','h_test','{"x":2,"y":78,"z":0,"expectedBlock":"minecraft:dirt"}','20']),
    {op:'mc.dig',body:'h_test',deadline_s:20,args:{x:2,y:78,z:0,expectedBlock:'minecraft:dirt'}});
  assert.deepEqual(parse(['helpers']),{op:'helpers'});
});
test('tailnet validation rejects public, wildcard, unassigned and injected whitelist',()=>{
  const script=new URL('../../demo/validate-bind.py',import.meta.url).pathname;
  const code=`import importlib.util
s=importlib.util.spec_from_file_location('bind',${JSON.stringify(script)})
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
m.validate('127.0.0.1','')
m.validate('100.70.212.20','Owner Stranger Test_Player',['100.70.212.20'])
for bind,names in [('0.0.0.0','Owner'),('8.8.8.8','Owner'),('192.168.0.1','Owner'),('100.70.212.21','Owner'),('100.70.212.20',''),('100.70.212.20','Owner;op'),('100.70.212.20','../name')]:
 try: m.validate(bind,names,['100.70.212.20'])
 except ValueError: pass
 else: raise AssertionError((bind,names))
`;
  const r=spawnSync('python3',['-B','-c',code],{encoding:'utf8'}); assert.equal(r.status,0,r.stderr);
});
function harness(t,env={}) {
  const dir=mkdtempSync(join(tmpdir(),'craftmax-run-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const d of ['demo','adapter','bin']) mkdirSync(join(dir,d));
  const executable=(path,text)=>writeFileSync(join(dir,path),`#!/bin/bash\n${text}\n`,{mode:0o755});
  writeFileSync(join(dir,'demo/run.sh'),readFileSync(new URL('../../demo/run.sh',import.meta.url)),{mode:0o755});
  executable('demo/jdk.sh',`if [ -n "\${JDK_FAILURE:-}" ]; then echo "jdk.sh: $JDK_FAILURE" >&2; exit 1; fi
  echo /fake/jdk`);
  executable('demo/server.sh',`echo "server $1" >> "$TRACE"
case "$1" in
 status) echo "paper: \${EXISTING:-stopped}";;
 up) echo "whitelist \${WHITELIST:-}" >> "$TRACE"; touch "$CRAFTMAX_STATE/live";;
 down) rm -f "$CRAFTMAX_STATE/live";;
 env) echo 'export MC_HOST=127.0.0.1';;
esac`);
  executable('bin/timeout',`echo "timeout $*" >> "$TRACE"
if [[ "\${FAIL:-}" = watchdog && "$*" = *conformance* ]]; then exit 124; fi
if [[ "\${FAIL:-}" = story-watchdog && "$*" = *allay-demo* ]]; then exit 124; fi
exec /usr/bin/timeout "$@"`);
  executable('bin/npm',`echo "npm $*" >> "$TRACE"; if [[ "$*" == *conformance* && "\${FAIL:-}" == suites ]]; then exit 9; fi`);
  executable('bin/node',`echo "node $*" >> "$TRACE"
if [ "\${FAIL:-}" = hang ]; then
  sleep 120 &
  echo $! > "$CRAFTMAX_STATE/child.pid"
  wait
fi
[ "\${FAIL:-}" != story ]`);
  executable('adapter/gradlew',`echo gradle >> "$TRACE"`);
  const state=join(dir,'state'),trace=join(dir,'trace');writeFileSync(trace,'');
  const run=(args=[])=>spawnSync('bash',[join(dir,'demo/run.sh'),...args],{encoding:'utf8',env:{...process.env,BIND:'127.0.0.1',...env,CRAFTMAX_STATE:state,TRACE:trace,PATH:`${dir}/bin:${process.env.PATH}`}});
  const start=()=>spawn('bash',[join(dir,'demo/run.sh'),'--hold'],{stdio:'ignore',env:{...process.env,BIND:'127.0.0.1',...env,CRAFTMAX_STATE:state,TRACE:trace,PATH:`${dir}/bin:${process.env.PATH}`}});
  return {run,start,state,trace:()=>readFileSync(trace,'utf8')};
}
test('run success stops the server it owns',t=>{const h=harness(t);assert.equal(h.run().status,0);assert.match(h.trace(),/server down/);});
test('run installs Connector before tests/build and the default conformance catalog', t => {
  const h = harness(t);
  assert.equal(h.run().status, 0);
  const trace = h.trace();
  const install = trace.indexOf('npm --prefix connector ci');
  assert.ok(install >= 0);
  assert.ok(install < trace.indexOf('npm --prefix driver test'));
  assert.ok(install < trace.indexOf('gradle'));
  assert.ok(install < trace.indexOf('npm --prefix driver run conformance'));
  assert.match(trace,/timeout --foreground --kill-after=10s 40m npm --prefix driver run conformance -- --config conformance\/config\.demo\.json\n/);
  assert.match(trace,/timeout --foreground --kill-after=10s 15m npm --prefix driver test\n/);
  assert.match(trace,/timeout --foreground --kill-after=10s 15m node driver\/demo\/allay-demo\.mjs\n/);
  assert.doesNotMatch(trace,/--suite /); // Do not silently narrow the shipped catalog.
});
test('tailnet hold admits only explicit operator and conformance fixture names', t => {
  const h = harness(t, {BIND:'100.70.212.20', WHITELIST:'DemoViewer'});
  assert.equal(h.run(['--hold']).status, 0);
  assert.match(h.trace(), /^whitelist DemoViewer Owner Stranger AwayWitness OpeningPeer Neighbor$/m);
  assert.doesNotMatch(h.trace(), /NotAllowedProbe|server down/);
});
test('tailnet hold still refuses an empty operator whitelist before installing', t => {
  const h = harness(t, {BIND:'100.70.212.20', WHITELIST:''});
  assert.notEqual(h.run(['--hold']).status, 0);
  assert.equal(h.trace(), 'server status\n');
});
test('hold success retains server only after story passed',t=>{const h=harness(t);assert.equal(h.run(['--hold']).status,0);assert.doesNotMatch(h.trace(),/server down/);});
for(const failure of ['suites','story','watchdog','story-watchdog']) test(`hold failure (${failure}) stops and preserves nonzero exit`,t=>{const h=harness(t,{FAIL:failure});assert.notEqual(h.run(['--hold']).status,0);assert.match(h.trace(),/server down/);});
for(const signal of ['SIGTERM','SIGINT']) test(`shell-only ${signal} reaps blocked story and tears down held server`,{timeout:10000},async t=>{
  const h=harness(t,{FAIL:'hang'}),child=h.start();
  t.after(()=>{try{child.kill('SIGKILL');}catch{}});
  let pid;
  for(let i=0;i<200;i++){
    try{pid=Number(readFileSync(join(h.state,'child.pid'),'utf8'));break;}catch{}
    await new Promise(r=>setTimeout(r,20));
  }
  assert.ok(pid,'story descendant started');
  const exited=once(child,'exit');
  child.kill(signal);
  const [code]=await exited;
  assert.equal(code,signal==='SIGTERM'?143:130);
  assert.match(h.trace(),/server down/);
  // The shell reaps its direct child, not every descendant. A killed descendant
  // may still be exiting (even in D state) when the shell exits; bound that wait.
  const deadline=performance.now()+2000;
  for(;;){
    let state;
    try { state=readFileSync(`/proc/${pid}/stat`,'utf8').split(' ')[2]; }
    catch(error){if(error.code==='ENOENT')break;throw error;}
    if(state==='Z')break;
    assert.ok(performance.now()<deadline,`story descendant ${pid} did not exit (state ${state})`);
    await new Promise(r=>setTimeout(r,20));
  }
});
for(const failure of ['download of pinned JDK failed','checksum mismatch for pinned JDK']) test(`run fails before installs or startup on ${failure}`,t=>{
  const h=harness(t,{JDK_FAILURE:failure});
  const r=h.run();
  assert.notEqual(r.status,0);
  assert.ok(r.stderr.includes(failure),r.stderr);
  assert.equal(h.trace(),'server status\n');
});
test('run refuses existing server and never stops it',t=>{const h=harness(t,{EXISTING:'running (123)'});assert.notEqual(h.run().status,0);assert.equal(h.trace(),'server status\n');});
test('run refuses unknown flags before launching anything',t=>{const h=harness(t);assert.equal(h.run(['--bogus']).status,2);assert.equal(h.trace(),'');});
