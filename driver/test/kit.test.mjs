import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,cpSync,symlinkSync,rmSync,readdirSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {redact,trace} from '../kit/trace.mjs';
import {writeReports} from '../kit/reports.mjs';
import {SUITES} from '../kit/suites.mjs';
import {childEnvironment} from '../kit/environment.mjs';
import {buildCensus} from '../test-support/send-site-census.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');

test('standalone catalog retains every shipped interface suite, excluding only mind integration',async()=>{
  const {SUITES: repoSuites}=await import('../conformance/suite-policy.mjs');
  assert.deepEqual(SUITES,repoSuites.filter(s=>!['haul','build','mine','wire-log'].includes(s)));
});
const temp=t=>{const p=mkdtempSync(join(tmpdir(),'kit-test-'));symlinkSync(join(root,'driver/src'),join(p,'src'),'dir');symlinkSync(join(root,'driver/node_modules'),join(p,'node_modules'),'dir');t.after(()=>rmSync(p,{recursive:true,force:true,maxRetries:5,retryDelay:100}));return p;};
const run=(args,env={})=>spawnSync(process.execPath,[join(root,'driver/kit/run.mjs'),...args],{encoding:'utf8',env:{...process.env,...env},timeout:60000});

test('kit discovers every generated check without endpoint credentials or callbacks',t=>{
  const r=run(['--list'],{ADAPTER_TOKEN_FILE:'/nonexistent',RCON_PASSWORD:'do-not-print'});
  assert.equal(r.status,0,r.stderr);
  const checks=r.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(checks.length,154);
  assert.deepEqual([...new Set(checks.map(c=>c.suite))],SUITES);
  assert.ok(checks.every(c=>c.check && c.section));
  assert.equal(r.stdout.includes('do-not-print'),false);
  assert.equal(run(['--list','--suite','connection']).stdout.trim().split('\n').length,9);
  const opening=run(['--list','--suite','opening'],{ADAPTER_TOKEN_FILE:'/nonexistent'});
  assert.equal(opening.status,0,opening.stderr);
  assert.deepEqual(opening.stdout.trim().split('\n').map(line=>JSON.parse(line)),checks.filter(c=>c.suite==='opening'));
  assert.equal(checks.filter(c=>c.suite==='opening').length,2);
});

for(const args of [['--suite','missing'],['--transport','wss','--list'],['--suite'],['--config'],['--bad'],[]]) {
  test(`kit rejects invalid invocation ${JSON.stringify(args)}`,()=>assert.equal(run(args).status,2));
}

test('kit archive is reproducible, partner-clean and has no server, eval or private state payload',t=>{
  const dir=temp(t);
  const build=()=>spawnSync('bash',[join(root,'demo/kit.sh'),dir],{encoding:'utf8'});
  const a=build();assert.equal(a.status,0,a.stderr);
  const file=join(dir,'craftmax-conformance-0.1.0.tar.gz');
  const hash=()=>createHash('sha256').update(readFileSync(file)).digest('hex');
  const before=hash();assert.equal(build().status,0);assert.equal(hash(),before);
  assert.equal(spawnSync('tar',['-xzf',file,'-C',dir]).status,0);
  const kit=join(dir,'craftmax-conformance-0.1.0');
  const manifest=JSON.parse(readFileSync(join(kit,'MANIFEST.json')));
  let files=0;
  const walk=p=>{for(const name of readdirSync(p)) {const path=join(p,name);const s=lstatSync(path);assert.equal(s.isSymbolicLink(),false);if(s.isDirectory()) walk(path);else {
    files++;const rel=path.slice(kit.length+1),bytes=readFileSync(path);
    assert.match(rel,/^(spec\/|driver\/|README.md$|MANIFEST.json$)/);
    for(const term of ['aide-harness','cogletd','coglet','coworld']) assert.equal(bytes.toString().toLowerCase().includes(term),false,rel);
    if(rel!=='MANIFEST.json') assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.files[rel],rel);
  }}};
  walk(kit);assert.equal(files,Object.keys(manifest.files).length+1);
  assert.equal(Object.keys(manifest.files).some(p=>/node_modules|adapter\/|evals\/|\.secret|\.token|build\.test\.mjs|haul\.test\.mjs|haul-owner-fixture\.mjs|mine\.test\.mjs|mine-fixture\.mjs/.test(p)),false);
  symlinkSync(join(root,'driver/node_modules'),join(kit,'driver/node_modules'),'dir');
  const freshness=spawnSync(process.execPath,[join(kit,'driver/bin/gen-types.mjs'),'--check'],{encoding:'utf8'});
  assert.equal(freshness.status,0,freshness.stderr);
  const typecheck=spawnSync(process.execPath,[join(root,'driver/node_modules/typescript/bin/tsc'),'--noEmit','-p',join(kit,'driver/tsconfig.json')],{encoding:'utf8',timeout:60000});
  assert.equal(typecheck.status,0,typecheck.stdout+typecheck.stderr);
  const sources=new Map(Object.keys(manifest.files).filter(p=>/^driver\/(?:src|bin|examples|vendor)\//.test(p) && /\.[cm]?js$/.test(p))
    .map(p=>[p,readFileSync(join(kit,p),'utf8')]));
  const graph=buildCensus(kit,sources);
  assert.deepEqual(graph.errors,[],'extracted product/import graph must be closed');
  assert.ok(graph.reachable.has('driver/vendor/reply-filter/reviewed-pack.js'));
  assert.ok(graph.reachable.has('driver/vendor/memory/privacy.js'), 'instruction projection needs pure scoped privacy dependency');
  assert.equal(manifest.files['driver/vendor/memory/index.js'],undefined, 'never package legacy memory runtime');
  const imported=spawnSync(process.execPath,['--input-type=module','-e',
    "await import('./driver/src/mind-hosts.mjs'); await import('./driver/src/villager-host.mjs'); await import('./driver/vendor/reply-filter/reviewed-pack.js');"],
    {cwd:kit,encoding:'utf8'});
  assert.equal(imported.status,0,imported.stderr);
  const listed=spawnSync(process.execPath,[join(kit,'driver/kit/run.mjs'),'--list'],{encoding:'utf8',timeout:60000});
  assert.equal(listed.status,0,listed.stderr);assert.equal(listed.stdout.trim().split('\n').length,154);
  const checks=listed.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual([...new Set(checks.map(c=>c.suite))],SUITES);
  assert.equal(checks.filter(c=>c.suite==='opening').length,2);
  assert.ok(manifest.files['driver/conformance/opening.test.mjs']);
});

test('builder works from tracked source without generated SDK assets',t=>{
  const dir=temp(t),source=join(dir,'source');mkdirSync(source);
  const archive=spawnSync('git',['archive','HEAD','spec','driver','sdk/js','minds','packs/demo-town','LICENSE','demo/kit.sh'],{cwd:root,maxBuffer:32*1024*1024});
  assert.equal(archive.status,0,archive.stderr.toString());
  assert.equal(spawnSync('tar',['-xf','-','-C',source],{input:archive.stdout}).status,0);
  // Exercise the current builder, including uncommitted changes, on a clean tree.
  cpSync(join(root,'driver/kit/build.mjs'),join(source,'driver/kit/build.mjs'));
  assert.equal(spawnSync('git',['init','-q'],{cwd:source}).status,0);
  assert.equal(spawnSync('git',['add','.'],{cwd:source}).status,0);
  // Keep disposable Git writes synchronous so strict teardown cannot race auto-maintenance.
  assert.equal(spawnSync('git',['-c','maintenance.auto=false','-c','gc.auto=0',
    '-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture'],{cwd:source}).status,0);
  const built=spawnSync('bash',[join(source,'demo/kit.sh'),join(dir,'out')],{encoding:'utf8'});
  assert.equal(built.status,0,built.stderr);
  assert.equal(spawnSync('tar',['-xzf',join(dir,'out/craftmax-conformance-0.1.0.tar.gz'),'-C',dir]).status,0);
  const client=join(dir,'craftmax-conformance-0.1.0/driver/vendor/client');
  assert.deepEqual(readFileSync(join(client,'spec/v0.1/index.json')),readFileSync(join(root,'spec/v0.1/index.json')));
  assert.deepEqual(readFileSync(join(client,'LICENSE')),readFileSync(join(root,'LICENSE')));
});

test('builder rejects boundary leaks and source symlinks before producing an archive',t=>{
  const dir=temp(t);mkdirSync(join(dir,'driver/kit'),{recursive:true});mkdirSync(join(dir,'spec'));
  cpSync(join(root,'driver/kit/build.mjs'),join(dir,'driver/kit/build.mjs'));
  writeFileSync(join(dir,'driver/kit/version.json'),'{"version":"0.1.0"}');
  for(const term of ['aide-harness','cogletd','coglet','coworld']) {
    writeFileSync(join(dir,'spec/leak.txt'),term.toUpperCase());
    const r=spawnSync(process.execPath,[join(dir,'driver/kit/build.mjs'),join(dir,'out')],{encoding:'utf8'});
    assert.notEqual(r.status,0);assert.match(r.stderr,/partner boundary/);
  }
  rmSync(join(dir,'spec/leak.txt'));symlinkSync(join(root,'spec/v0.1/index.json'),join(dir,'spec/linked.json'));
  const r=spawnSync(process.execPath,[join(dir,'driver/kit/build.mjs'),join(dir,'out')],{encoding:'utf8'});
  assert.notEqual(r.status,0);assert.match(r.stderr,/source symlink forbidden/);
});

test('redaction handles keys, nested secrets and malformed raw frames without losing context',t=>{
  assert.deepEqual(redact({token:'x',a:[{password:'y',msg:'before abc after'}]},['abc']),{token:'[REDACTED]',a:[{password:'[REDACTED]',msg:'before [REDACTED] after'}]});
  const dir=temp(t),file=join(dir,'wire.jsonl'),old=process.env.CRAFTMAX_KIT_TRACE;
  process.env.CRAFTMAX_KIT_TRACE=file;
  try {trace('out',{params:{token:'abcdef'},args:{text:'abcdef!'}},['abcdef']);trace('in','not json abcdef',['abcdef']);}
  finally {if(old===undefined) delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=old;}
  const text=readFileSync(file,'utf8');assert.equal(text.includes('abcdef'),false);assert.match(text,/not json/);
  assert.equal(text.trim().split('\n').length,2);
});

test('report runner preserves pass/fail/skip, failure wire and credential redaction',t=>{
  const dir=temp(t),kit=join(dir,'driver');
  cpSync(join(root,'driver/kit'),join(kit,'kit'),{recursive:true});mkdirSync(join(kit,'conformance'));
  symlinkSync(join(root,'driver/src'),join(kit,'src'),'dir');
  writeFileSync(join(kit,'conformance/connection.test.mjs'),`import {test} from 'node:test';import assert from 'node:assert/strict';import {trace} from '../kit/trace.mjs';
    test('passes',()=>{});test('skips',{skip:'fixture unavailable'},()=>{});
    test('fails <script>',()=>{trace('out',{params:{token:process.env.ADAPTER_TOKEN},method:'hello'},[process.env.ADAPTER_TOKEN]);trace('in','actual wire response');console.error(process.env.RCON_PASSWORD);assert.deepEqual({[process.env.ADAPTER_TOKEN]:'bad',value:process.env.ADAPTER_TOKEN},{});});`);
  const cfg=join(dir,'config.json');writeFileSync(cfg,'{}');
  const out=join(dir,'report');
  const r=spawnSync(process.execPath,[join(kit,'kit/run.mjs'),'--suite','connection','--config',cfg,'--out',out],{encoding:'utf8',env:{...process.env,ADAPTER_TOKEN:'private-adapter-value',RCON_PASSWORD:'private-rcon-value'},timeout:60000});
  assert.equal(r.status,1,r.stderr);
  const report=JSON.parse(readFileSync(join(out,'report.json')));
  assert.equal(report.status,'fail');assert.equal(report.suites.length,SUITES.length);
  assert.deepEqual(report.suites[0].checks.map(c=>c.status),['pass','skipped','fail'],JSON.stringify(report.suites[0]));
  assert.ok(report.suites.slice(1).every(s=>s.status==='skipped'));
  for(const name of ['report.json','report.html','junit.xml']) {const text=readFileSync(join(out,name),'utf8');assert.equal(text.includes('private-adapter-value'),false);assert.equal(text.includes('private-rcon-value'),false);assert.match(text,/actual wire response/);}
  const html=readFileSync(join(out,'report.html'),'utf8');assert.equal(html.includes('<script>'),false);assert.match(html,/&lt;script&gt;/);
  const xml=readFileSync(join(out,'junit.xml'),'utf8');assert.match(xml,/<failure /);assert.match(xml,/<skipped /);
  const again=spawnSync(process.execPath,[join(kit,'kit/run.mjs'),'--suite','connection','--config',cfg,'--out',out],{encoding:'utf8'});assert.equal(again.status,2);
});

test('operator config reaches tool subprocesses and secondary owners without demo environment',t=>{
  const dir=temp(t);cpSync(join(root,'driver/kit'),join(dir,'kit'),{recursive:true});mkdirSync(join(dir,'conformance'));
  const tokenFile=join(dir,'custom-token');writeFileSync(tokenFile,'synthetic-test-auth');
  const cfg={host:'127.0.0.2',url:'ws://127.0.0.1:39876',token_file:tokenFile,minecraft:{port:39877},rcon:{port:39878}};
  const script=`import assert from 'node:assert/strict';import {AgentSession} from ${JSON.stringify(new URL('../src/agent-session.mjs',import.meta.url).href)};const s=new AgentSession();assert.equal(s.connector.url,'ws://127.0.0.1:39876');assert.equal(s.connector.token,'synthetic-test-auth');assert.equal(process.env.MC_HOST,'127.0.0.2');assert.equal(process.env.MC_PORT,'39877');assert.equal(process.env.RCON_PORT,'39878');`;
  writeFileSync(join(dir,'conformance/connection.test.mjs'),`import {test} from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';test('subprocess target',()=>{const r=spawnSync(process.execPath,['--input-type=module','-e',${JSON.stringify(script)}],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);});`);
  writeFileSync(join(dir,'config.json'),JSON.stringify(cfg));
  const r=spawnSync(process.execPath,[join(dir,'kit/run.mjs'),'--suite','connection','--config',join(dir,'config.json'),'--out',join(dir,'report')],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR}});
  assert.equal(r.status,0,r.stderr+' '+r.stdout);
  assert.equal(JSON.parse(readFileSync(join(dir,'report/report.json'))).suites[0].checks[0].status,'pass');
  const env=childEnvironment(cfg,{MC_HOST:'override-host',MC_PORT:'39001',ADAPTER_PORT:'39002',RCON_PORT:'39003',ADAPTER_TOKEN_FILE:'/override/token',CRAFTMAX_PROXY_URL:'ws://override:39004'});
  assert.equal(env.MC_HOST,'override-host');assert.equal(env.MC_PORT,'39001');assert.equal(env.RCON_PORT,'39003');assert.equal(env.ADAPTER_TOKEN_FILE,'/override/token');assert.equal(env.CRAFTMAX_PROXY_URL,'ws://override:39004');
});

test('missing packaged suite fails before config access',t=>{
  const dir=temp(t);cpSync(join(root,'driver/kit'),join(dir,'kit'),{recursive:true});
  const r=spawnSync(process.execPath,[join(dir,'kit/run.mjs'),'--suite','connection','--config','/nonexistent'],{encoding:'utf8'});
  assert.equal(r.status,2);assert.match(r.stderr,/required suite connection is missing/);
});

for(const source of ["import {test} from 'node:test';test('deferred',{skip:true},()=>{});", "throw new Error('import failed before any test');"]) {
  test(`selected skip or import failure cannot produce green: ${source.slice(0,20)}`,t=>{
    const dir=temp(t);cpSync(join(root,'driver/kit'),join(dir,'kit'),{recursive:true});mkdirSync(join(dir,'conformance'));
    writeFileSync(join(dir,'conformance/connection.test.mjs'),source);writeFileSync(join(dir,'config.json'),'{}');
    const r=spawnSync(process.execPath,[join(dir,'kit/run.mjs'),'--suite','connection','--config',join(dir,'config.json'),'--out',join(dir,'report')],{encoding:'utf8'});
    assert.equal(r.status,1,r.stderr);
    assert.notEqual(JSON.parse(readFileSync(join(dir,'report/report.json'))).status,'pass');
  });
}

test('setup failure is never a pass and report escapes hostile diagnostics',t=>{
  const dir=temp(t);const report={version:'x',status:'fail',suites:[{name:'connection',status:'fail',checks:[{name:'setup',status:'fail',error:'<&\u0001'}],wire:'<&',diagnostics:'<script>'}]};
  writeReports(dir,report);
  const xml=readFileSync(join(dir,'junit.xml'),'utf8');assert.equal(xml.includes('\u0001'),false);assert.match(xml,/&lt;&amp;/);
});
