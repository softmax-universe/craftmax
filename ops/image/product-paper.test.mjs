// Parent fixture owns ONLY provisioning and independent observations.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {fixture,until,sleep} from '../../driver/conformance/fixture.mjs';
import {setBlock,handViews,blockViews} from '../../driver/conformance/blocks-fixture.mjs';
import {readStorage} from '../../driver/conformance/inventory-fixture.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
const engine=process.env.CONTAINER_ENGINE??'docker',image=process.env.QUALIFIED_PRODUCT_IMAGE;
assert.match(image??'',/^sha256:[0-9a-f]{64}$/,'verified immutable image required');
const evidence=resolve(process.env.IMAGE_EVIDENCE_DIR);
const docker=(args,options={})=>execFileSync(engine,args,{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','pipe'],...options});
const security=['--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--security-opt','seccomp=unconfined','--security-opt','apparmor=unconfined','--security-opt','systempaths=unconfined',
 '--tmpfs','/tmp:rw,noexec,nosuid,mode=1777','--tmpfs','/run/helper:rw,noexec,nosuid,uid=10001,gid=10001,mode=0700'];
const results=[];
for(const placement of ['operator','hosted-service','operator-kill-canary'])test(`T-OPS-image / US-SRV-06 config-only live job: ${placement}`,{timeout:120000},async t=>{
 const canary=placement==='operator-kill-canary';
 const f=await fixture(t);
 const source={x:4,y:78,z:0},destination={x:4,y:78,z:2};
 await setBlock(f,source,'minecraft:dirt');await setBlock(f,destination,'minecraft:air');
 await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with minecraft:air`);await handViews(f,null);
 const inventoryBefore=await readStorage(f.r,f.e.uuid,f.data);assert.deepEqual(inventoryBefore,[]);
 const ownerBefore=structuredClone(f.data.owner),ownerUuid=f.o.bot.player.uuid;assert.ok(ownerUuid);
 const auditPath=join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
 const audit=()=>readFileSync(auditPath,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
 const start=audit().length;
 const dir=mkdtempSync(join(evidence,placement+'-'));mkdirSync(join(dir,'state'),{mode:0o700});mkdirSync(join(dir,'secrets'),{mode:0o700});
 const token=randomBytes(32).toString('hex');let recordedCalls=0;
 const recordedGoal={id:placement+'-'+randomUUID(),kind:'move-block',params:{from:source,to:destination,block:'minecraft:dirt'}};
 const model=createServer(async(req,res)=>{
  if(req.headers.authorization!==`Bearer ${token}`||req.method!=='POST'){res.writeHead(403).end();return;}
  let raw='';for await(const part of req){raw+=part;if(raw.length>65536){res.writeHead(413).end();return;}}
  try{const request=JSON.parse(raw);assert.equal(request.purpose,'product-job-admission');const goal=JSON.parse(request.prompt);assert.deepEqual(goal,recordedGoal);assert.deepEqual(request.schema,{const:recordedGoal});recordedCalls++;if(canary)return;res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(recordedGoal));}
  catch{res.writeHead(400).end();}
 });
 await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>{model.closeAllConnections();model.close(r);}));
 writeFileSync(join(dir,'secrets/model'),token,{mode:0o600});
 const endpoint=endpointConfig();writeFileSync(join(dir,'secrets/server'),endpoint.token,{mode:0o600});
 const config={configVersion:2,interfaceVersion:'0.1',state:'/state',surface:'surface:'+randomBytes(32).toString('hex'),
  binding:{coglet:'coglet:'+randomBytes(32).toString('hex'),body:f.body,owner:f.data.owner.player,operations:['mc.stop','mc.goto','mc.dig','mc.place','mc.query','mc.reply'],events:['body.appeared','body.gone','mc.state']},
  servers:[{id:'paper',url:endpoint.url,tokenFile:'/secrets/server'}],backend:{revision:'c0e0b2830e883209122df6639c81f1424459fea2'},
  recordedModel:{url:`http://127.0.0.1:${model.address().port}/complete`,tokenFile:'/secrets/model'},limits:{grantUs:60000000,minIntervalMs:100,actionDeadlineUs:50000000,shutdownMs:2000},health:{port:18080},
  job:recordedGoal};
 writeFileSync(join(dir,'config.json'),JSON.stringify(config),{mode:0o600});
 execFileSync('sudo',['-n','chown','-R','10001:10001',dir]);
 const name='craftmax-product-'+randomUUID();
 const mounts=['-v',join(dir,'config.json')+':/config/service.json:ro','-v',join(dir,'secrets')+':/secrets:ro','-v',join(dir,'state')+':/state'];
 let versionRefusals=0;
 for(const [field,value,code] of [['configVersion',3,'INVALID_VERSION'],['interfaceVersion','9.0','INVALID_SCHEMA']]){
  const invalid=join(evidence,name+'-'+field+'.json');writeFileSync(invalid,JSON.stringify({...config,[field]:value}),{mode:0o600});execFileSync('sudo',['-n','chown','10001:10001',invalid]);
  const negativeMounts=mounts.map(p=>p===join(dir,'config.json')+':/config/service.json:ro'?invalid+':/config/service.json:ro':p);
  assert.throws(()=>docker(['run','--rm','--network','none',...security,...negativeMounts,image,'product','--config','/config/service.json']),error=>error.status===1&&String(error.stderr).includes(code));
  versionRefusals++;
 }
 assert.equal(recordedCalls,0);assert.equal(audit().length,start);
 f.c.close();await f.c.whenClosed();
 const child=spawn(engine,['run','--name',name,'--network','host',...security,...mounts,image,'product','--config','/config/service.json'],{stdio:['ignore','pipe','pipe']});
 let output='',errors='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>errors+=b);
 let exit;child.on('exit',code=>{exit=code;});
 t.after(async()=>{
  try{docker(['stop','--time','5',name]);}catch{}
  try{writeFileSync(join(evidence,name+'.log'),docker(['logs',name]),{mode:0o600});}catch{}
  try{docker(['rm','-f',name]);}catch{}
 });
 const journal=()=>JSON.parse(docker(['exec',name,'python3','-c',"from pathlib import Path; p=Path('/state/backend/data/general/job.json'); print(p.read_text() if p.exists() else 'null')"]));
 let complete;
 try{
  complete=await until(async()=>{
   assert.equal(exit,undefined,`product exit ${exit}: ${errors}`);
   let value;try{value=journal();}catch{return false;}
   if(!value)return false;
   if(['failed','uncertain','resume_refused'].includes(value.status))assert.fail(`job ${value.status}`);
   return (canary?recordedCalls===1&&value.actions.length===1&&value.actions[0].status==='succeeded':value.status==='done')&&value;
  },65000);
 }catch(error){throw Error(`${error.message}; ${errors}`);}
 const actualSources=JSON.parse(docker(['exec',name,'python3','-c',"import os,json,hashlib; from pathlib import Path; rows={}; root=Path('/app');\nfor directory,dirs,files in os.walk(root):\n dirs[:]=[d for d in dirs if d!='node_modules'];\n for file in files:\n  p=Path(directory)/file;\n  if p.suffix in ('.py','.js','.mjs','.json','.toml','.md'): rows[str(p.relative_to(root))]=hashlib.sha256(p.read_bytes()).hexdigest()\nprint(json.dumps(rows))"]));
 for(const [path,hash] of Object.entries(actualSources)){
  const sourcePath=['package.json','package-lock.json'].includes(path)?'ops/image/'+path:path;
  assert.equal(hash,createHash('sha256').update(readFileSync(sourcePath)).digest('hex'),'stale or foreign image source: '+path);
 }
 assert.ok(actualSources['connector/runtime/product/policy.mjs']);assert.ok(actualSources['minds/core/index.js']);
 assert.equal(complete.audit.sourceHash,createHash('sha256').update(readFileSync('connector/runtime/product/policy.mjs')).digest('hex'),'image policy equals reviewed source');
 if(canary){
  docker(['kill','--signal','USR1',name]);
  await until(()=>!JSON.parse(docker(['inspect',name]))[0].State.Running,10000);
  assert.equal(JSON.parse(docker(['inspect',name]))[0].State.ExitCode,0);
  const stoppedFile=path=>JSON.parse(execFileSync('python3',['-c',"import sys,tarfile,io,json; t=tarfile.open(fileobj=io.BytesIO(sys.stdin.buffer.read())); rows=[x for x in t if x.isfile()]; assert len(rows)==1; print(t.extractfile(rows[0]).read().decode())"],{input:docker(['cp',name+':'+path,'-'],{encoding:null}),encoding:'utf8'}));
  assert.deepEqual(stoppedFile('/state/killed'),{killed:true});
  const saved=stoppedFile('/state/backend/data/general/job.json');assert.equal(saved.status,'uncertain');assert.deepEqual(saved.job,recordedGoal);assert.equal(saved.actions.length,1);assert.equal(saved.actions[0].status,'succeeded');
  await blockViews(f,source,'minecraft:dirt');await blockViews(f,destination,'minecraft:air');await handViews(f,null);assert.deepEqual(await readStorage(f.r,f.e.uuid,f.data),inventoryBefore);
  const changes=audit().slice(start).filter(r=>r.helper===f.body);assert.deepEqual(changes.map(r=>r.op),['mc.stop']);
  assert.throws(()=>docker(['run','--rm','--network','none',...security,...mounts,image,'product','--config','/config/service.json']),e=>e.status===1&&String(e.stderr).includes('KILLED'));
  results.push({placement,image,actions:1,worldViews:4,recordedCalls,versionRefusals,operatorKillPersistent:true,unfinishedGoalPreserved:true,midJobResume:false});
  writeFileSync(join(evidence,placement+'.json'),JSON.stringify({result:results.at(-1),saved,changes,actualSources},null,2),{mode:0o600});console.log(JSON.stringify(results.at(-1)));return;
 }
 assert.equal(recordedCalls,1,'actual backend policy consumed recorded admission');
 assert.equal(complete.actions.length,6); // stop + goto + dig + goto + place + owner reply
 assert.ok(complete.actions.every(a=>a.status==='succeeded'));
 docker(['exec',name,'python3','/app/ops/image/launch.py','health']);
 docker(['exec',name,'python3','-c',"import urllib.request; assert urllib.request.urlopen('http://127.0.0.1:18080/ready',timeout=1).status==200"]);
 const inspect=JSON.parse(docker(['inspect',name]))[0];assert.equal(inspect.Image,image);assert.equal(inspect.Config.User,'10001:10001');assert.equal(inspect.HostConfig.ReadonlyRootfs,true);assert.deepEqual(inspect.HostConfig.CapDrop,['ALL']);
 await blockViews(f,source,'minecraft:air');await blockViews(f,destination,'minecraft:dirt');await handViews(f,null);
 const inventoryAfter=await readStorage(f.r,f.e.uuid,f.data);assert.deepEqual(inventoryAfter,inventoryBefore);
 const changes=audit().slice(start).filter(r=>r.helper===f.body&&r.result?.status==='done');
 const attributed=complete.actions.map(a=>{const id=a.outcome.result.id;const rows=changes.filter(r=>r.id===id);assert.equal(rows.length,1);assert.deepEqual(rows[0].result,a.outcome.result.result);return rows[0];});
 assert.deepEqual(attributed.map(r=>r.op),['mc.stop','mc.goto','mc.dig','mc.goto','mc.place','mc.reply']);
 // Independent persisted owner + claim attribution survives runtime-only shutdown.
 const appearance=JSON.parse(docker(['exec',name,'python3','-c',"import json; print(json.dumps([json.loads(x) for x in open('/state/transport/endpoint-audit.jsonl') if '\"body.appeared\"' in x]))"]));
 const appeared=appearance.find(x=>x.message?.method==='body.appeared')?.message.params;
 assert.equal(appeared.body,f.body);assert.deepEqual(appeared.data.owner,ownerBefore);
 const bodies=readFileSync(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8');
 const claims=bodies.split('claims:\n')[1]?.split(/\n[^ ]/)[0];assert.ok(claims?.includes(ownerUuid));assert.match(claims,/x: 0/);assert.match(claims,/z: 0/);
 const nbtOwner=await f.r.run(`data get entity ${f.e.uuid} BukkitValues`);assert.ok(nbtOwner.includes(ownerUuid));
 writeFileSync(join(evidence,placement+'.json'),JSON.stringify({placement,image,actualSources,job:complete,worldViews:4,inventoryBefore,inventoryAfter,ownerBefore,appearance:appeared,claims,audit:attributed,recordedCalls},null,2),{mode:0o600});
 let backendFailureStop=false;
 if(placement==='hosted-service'){
  // Real planted canary fault: kill the actual pinned backend, not a callback.
  docker(['exec',name,'python3','-c',"import os,signal; from pathlib import Path; pids=[int(p.name) for p in Path('/proc').iterdir() if p.name.isdigit() and b'/run/helper/backend/server.js' in (p/'cmdline').read_bytes().split(b'\\0')]; assert len(pids)==1; os.kill(pids[0],signal.SIGKILL)"]);
  await until(()=>!JSON.parse(docker(['inspect',name]))[0].State.Running,10000);
  assert.equal(JSON.parse(docker(['inspect',name]))[0].State.ExitCode,1);
  backendFailureStop=true;
 }else docker(['stop','--time','5',name]);
 await sleep(300);
 const count=audit().length;await sleep(500);assert.equal(audit().length,count,'no later actions after deployment stop');
 // Restart cannot replay old envelopes or silently opt into fixture recovery.
 const refused=spawn(engine,['run','--rm','--network','host',...security,...mounts,image,'product','--config','/config/service.json']);let refusal='';refused.stderr.on('data',b=>refusal+=b);
 assert.equal(await new Promise(r=>refused.on('exit',r)),1);assert.match(refusal,/RESUME_AUTHORITY_UNAVAILABLE/);
 assert.equal(audit().length,count);assert.equal(recordedCalls,1);
 results.push({placement,image,actions:complete.actions.length,worldViews:4,recordedCalls,versionRefusals,backendFailureStop,resumeRefused:true});
 writeFileSync(join(evidence,placement+'-stop.json'),JSON.stringify(results.at(-1),null,2),{mode:0o600});
 console.log(JSON.stringify(results.at(-1)));
});
test('required config-only placement smoke selected and complete',()=>{
 assert.deepEqual(results.map(r=>r.placement),['operator','hosted-service','operator-kill-canary']);assert.equal(new Set(results.map(r=>r.image)).size,1);
 writeFileSync(join(evidence,'smoke-summary.json'),JSON.stringify({stories:['T-OPS-image','US-SRV-06 (startup only; alias US-CKE-06)','US-OPS-05 (stop only; rollback/no-lost-job unproved)'],tests:4,results,midJobReplacement:false,rollbackNoLostJob:false},null,2),{mode:0o600});
});
