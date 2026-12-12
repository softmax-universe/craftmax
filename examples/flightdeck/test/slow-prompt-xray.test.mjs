import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {projectSlowLoopXRay} from '../slow-xray.mjs';
import {sanitize} from '../sidecar.mjs';
import {registrationDigest} from '../../../connector/capability-catalog.mjs';
import {WorldMemory} from '../../../connector/world-memory.mjs';

const digest=s=>createHash('sha256').update(s).digest('hex');
const layer=(view,id)=>view.layers.find(l=>l.id===id);
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'slow-xray-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const write=(path,text)=>{const file=join(root,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,text);return file;};
  return {root,write};
}
// Schema mirrors the speaker/direct schema, not an invented view.
function database(write) {
  const path=write('data/speaker/speaker.sqlite','');
  const db=new DatabaseSync(path);
  db.exec(`CREATE TABLE inbox (id TEXT PRIMARY KEY, conversation TEXT NOT NULL, payload TEXT NOT NULL,
    run TEXT, stage TEXT NOT NULL DEFAULT 'queued', completed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE direct_requests (id TEXT PRIMARY KEY, run TEXT NOT NULL, call TEXT NOT NULL,
    fingerprint TEXT NOT NULL, expected TEXT NOT NULL, publisher TEXT NOT NULL, reply TEXT, UNIQUE(run,call));`);
  return {path,db};
}
const pose={version:1,captured_at:1234,pos:{x:1,y:70,z:3},yaw:90,pitch:10,look:{x:1,y:0,z:0},
  looking_at:{x:4,y:70,z:3,block:'minecraft:stone',face:'west',distance:3},
  entity:{id:'mob-1',type:'minecraft:cow',distance:2},under_feet:{x:1,y:69,z:3,block:'minecraft:dirt'}};
const admitted={id:'message-1',thread:'thread-a',context:{body:'h_a',owner:'alice',server:'local',
  command_id:'ground-1',source:'deck',at:1000,owner_snapshot:pose}};
const bodies=[{body:'h_a',owner:{player:'alice',data_class:'adult'},capabilities:{creative:true}},
  {body:'h_b',owner:{player:'bob'},capabilities:{creative:true}},
  {body:'h_c',owner:{player:'carol',data_class:'adult'},capabilities:{}}];
const registration={app:{id:'craftmax',name:'CraftMax',version:'1'},
  actuators:[{name:'mc_goto',args:{type:'object'}}],sensors:[{name:'mc_state'}],guide:'First active guide.\n\nSecond guide.'};
const project=opts=>projectSlowLoopXRay({sanitize,...opts});

test('projects five observed layers, canonical registration, profiles, command-time gaze and shared metadata',t=>{
  const {root,write}=fixture(t);
  write('instances/speaker/workspace.ts','const provider = "DO-NOT-PROJECT";\nexport const prompt = `Standing policy: use receipts.`;');
  const mount=`data/speaker/memory/${digest('thread-a')}/shared/general/apps/craftmax.md`;
  write(mount,'Guide metadata only.');
  write('shared/general/apps/ignore.txt','not markdown');
  write(`data/speaker/memory/${digest('thread-b')}/shared/general/apps/other.md`,'foreign thread');
  const board={world:'test',recentBuilds:[{id:'b1',name:'Tower',cells:['not projected']}],pinned:[{id:'p1',fact:'Home is north'}],
    landmarks:{selected:'b1',candidates:[{id:'b1',name:'Tower',gaze:'native-target'}]}};
  const states=new Map([['h_a',{data:{blackboard:board,owner:{snapshot:{...pose,looking_at:{x:99}}}}}]]);
  const inputs={workspaceDir:root,registration,activeBody:'h_a',bodies,states,lastCommand:admitted};
  const before=JSON.stringify({...inputs,states:[...states]});
  const view=project(inputs);
  assert.deepEqual(view.layers.map(l=>l.id),['L1','L2','L3','L4','L5']);
  assert.equal(view.read_only,true);
  assert.equal(layer(view,'L1').policy.text,'Standing policy: use receipts.');
  assert.ok(!JSON.stringify(layer(view,'L1')).match(/speaker_sha|refs\/heads|non-v4/));
  assert.equal(layer(view,'L2').registrationDigest,registrationDigest(registration));
  assert.deepEqual(layer(view,'L2').bodies.map(b=>b.play_profile),['creative-sandbox','public-minor','survival']);
  assert.deepEqual(layer(view,'L2').bodies.map(b=>b.reply_mode),['blocklist-moderation','strict-allowlist','blocklist-moderation']);
  assert.deepEqual(layer(view,'L2').actuators,['mc_goto']);
  assert.deepEqual(layer(view,'L2').sensors,['mc_state']);
  assert.equal(layer(view,'L2').guides.length,2);
  assert.equal(layer(view,'L2').guides[0].bytes,Buffer.byteLength(registration.guide.split('\n\n')[0]));
  assert.deepEqual(layer(view,'L3').owner_snapshot,pose);
  assert.equal(layer(view,'L3').message_id,'message-1');
  assert.equal(layer(view,'L3').at,1000);
  assert.equal(layer(view,'L3').owner,'alice');
  assert.equal(layer(view,'L3').server,'local');
  assert.equal(layer(view,'L4').blackboard.pinned[0].fact,'Home is north');
  assert.equal(layer(view,'L4').shared_files.length,1);
  assert.equal(layer(view,'L4').shared_files[0].path,mount);
  assert.equal(layer(view,'L4').shared_files[0].digest,digest('Guide metadata only.'));
  assert.equal(layer(view,'L5').available,false);
  assert.ok(!JSON.stringify(view).includes('DO-NOT-PROJECT'));
  assert.ok(!JSON.stringify(view).includes('not projected'));
  for(const l of view.layers)assert.equal(l.size.estimate.count,Math.ceil(l.size.bytes/4));
  assert.equal(JSON.stringify({...inputs,states:[...states]}),before,'no input mutation');
});

const nativePrompt={instruction:'You control a Minecraft helper. Never invent coordinates.',
  output:{thought:'Short status',reply:'Concise text or null',action:'skill or null'},finish:'Set action to null when satisfied.',
  owner_request:'build a tower here',command_owner_snapshot:pose,play_profile:'creative-sandbox',
  catalog:{skills:[{id:'come',version:1,op:'mc.goto',description:'Move to the owner.'},{id:'dig',version:1,op:'mc.dig',description:'Dig.'}]},
  observation_wire_json:JSON.stringify({method:'mc.state',params:{data:{hp:18}}}),
  adapter_receipts_json:[JSON.stringify({op:'mc.goto',source:'adapter',result:{status:'done',code:'arrived'}})]};

test('native prompt_xray fills L1-L5 from the live planner input without AIDE v4 sources',t=>{
  const {root,write}=fixture(t);
  write('instances/speaker/workspace.ts','export const prompt = `LEGACY-SPEAKER-POLICY`;');
  const board={world:'test',recentBuilds:[{id:'b1',name:'Tower',center:{x:1,y:64,z:1}}]};
  const view=project({nativePrompt,workspaceDir:root,activeBody:'h_a',bodies,worldMemory:board,
    lastCommand:{id:'m1',thread:'thread-a',context:{body:'h_a',command_id:'c1',at:5}}});
  assert.deepEqual(view.layers.map(l=>l.id),['L1','L2','L3','L4','L5']);
  const l1=layer(view,'L1');
  assert.equal(l1.policy.available,true);assert.equal(l1.policy.source,'native.slow_loop.prompt_xray');
  assert.match(l1.policy.text,/^You control a Minecraft helper\. Never invent coordinates\.\n\nOutput contract:\n- thought: Short status\n- reply: Concise text or null\n- action: skill or null\n\nFinish: Set action to null when satisfied\.$/);
  assert.equal(layer(view,'L1').title,'Standing Policy & Output Contract');
  assert.deepEqual(layer(view,'L2').skills.map(k=>k.id),['come','dig']);
  assert.equal(layer(view,'L3').owner_request,'build a tower here');
  assert.deepEqual(layer(view,'L3').owner_snapshot,pose);
  assert.equal(layer(view,'L4').observation.params.data.hp,18);
  assert.equal(layer(view,'L4').blackboard.recentBuilds[0].name,'Tower');
  assert.deepEqual(layer(view,'L4').shared_files,[]);
  assert.equal(layer(view,'L5').available,true);
  assert.equal(layer(view,'L5').receipts[0].result.code,'arrived');
  const text=JSON.stringify(view);
  for(const dead of ['LEGACY-SPEAKER-POLICY','speaker_sha','non-v4','Speaker Inbox','refs/heads/'+'speaker'])assert.ok(!text.includes(dead),dead);
});

test('native mode before the first planner request reports waiting, not legacy v4 prose',t=>{
  const view=project({nativePrompt:null,activeBody:'h_a',bodies});
  assert.equal(layer(view,'L1').policy.available,false);
  assert.equal(layer(view,'L1').policy.reason,'Waiting for the first native planner request');
  assert.equal(layer(view,'L5').available,false);
  assert.ok(!JSON.stringify(view).match(/refs\/heads|non-v4|speaker_sha/));
});

test('native prompt text is sanitized before exposure',t=>{
  const secret='native-test-secret-123456789',clean=v=>JSON.parse(JSON.stringify(v).replaceAll(secret,'[redacted]'));
  const view=project({sanitize:clean,nativePrompt:{...nativePrompt,instruction:'Policy '+secret,owner_request:secret}});
  assert.ok(!JSON.stringify(view).includes(secret));
  assert.match(layer(view,'L1').policy.text,/Policy \[redacted\]/);
});

test('native L3 never borrows envelope or gaze from another admitted turn',()=>{
  const view=project({activeBody:'h_b',bodies,lastCommand:admitted,
    nativePrompt:{...nativePrompt,owner_request:'helper B request',command_owner_snapshot:null}});
  const l3=layer(view,'L3');
  assert.equal(l3.owner_request,'helper B request');
  assert.equal(l3.owner_snapshot,null);
  for(const field of ['body','command_id','message_id','owner','at'])assert.equal(l3[field],undefined);
});

test('native decoded observation and receipt keys are redacted with the production sanitizer',t=>{
  const secret='native-key-secret-123456789',previous=process.env.FD4_TEST_SECRET;
  process.env.FD4_TEST_SECRET=secret;
  t.after(()=>{if(previous===undefined)delete process.env.FD4_TEST_SECRET;else process.env.FD4_TEST_SECRET=previous;});
  const value=JSON.stringify({[secret]:secret,nested:{[secret]:'safe'},['api_key_'+secret]:'DO-NOT-EXPOSE'});
  const view=project({nativePrompt:{...nativePrompt,observation_wire_json:value,adapter_receipts_json:[value]}});
  assert.ok(!JSON.stringify(view).includes(secret));
  assert.ok(!JSON.stringify(view).includes('DO-NOT-EXPOSE'));
  assert.ok(JSON.stringify(layer(view,'L4')).includes('[redacted]'));
  assert.ok(JSON.stringify(layer(view,'L5')).includes('[redacted]'));
});

test('shared inventory includes mounted markdown outside apps without reading private or foreign files',t=>{
  const {root,write}=fixture(t);
  const base=`data/speaker/memory/${digest('thread-a')}/shared`;
  const expected=[`${base}/general/apps/craftmax.md`,`${base}/general/notes.md`,`${base}/world/facts.md`,'shared/README.md'].sort();
  for(const path of expected)write(path,'Shared metadata, token=inventory-secret');
  write(`data/speaker/memory/${digest('thread-b')}/shared/general/foreign.md`,'Foreign');
  write(`data/speaker/memory/${digest('thread-a')}/private.md`,'Private');
  write(`${base}/general/ignore.txt`,'Not markdown');
  const sanitize=value=>JSON.parse(JSON.stringify(value).replaceAll('inventory-secret','[redacted]'));
  const files=layer(project({workspaceDir:root,lastCommand:admitted,sanitize}),'L4').shared_files;
  assert.deepEqual(files.map(f=>f.path).sort(),expected);
  for(const file of files) {
    assert.equal(file.digest,digest('Shared metadata, token=[redacted]'));
    assert.equal(file.bytes,Buffer.byteLength('Shared metadata, token=[redacted]'));
    assert.equal(Object.hasOwn(file,'text'),false);
  }
});

test('real SQLite projection is conversation scoped, bounded, read-only and omits message/reply bodies',t=>{
  const {root,write}=fixture(t),{db,path}=database(write);
  db.exec('BEGIN');
  const insert=db.prepare('INSERT INTO inbox VALUES (?,?,?,?,?,?)');
  const stages=['queued','sending','active','done'];
  for(let i=0;i<40;i++)insert.run('in-'+i,'thread-a',JSON.stringify({type:'chat',origin:{author:'owner',conversation_id:'thread-a'},
    metadata:admitted.context,messages:[{text:'RAW-MESSAGE-MUST-NOT-LEAK'}]}),'run-a',stages[i%4],i%4===3?1:0);
  insert.run('foreign','thread-b','{}','run-b','queued',0);
  db.prepare('INSERT INTO direct_requests VALUES (?,?,?,?,?,?,?)').run('req-1','run-a','call-1','fp','act.reply','controller',null);
  db.prepare('INSERT INTO direct_requests VALUES (?,?,?,?,?,?,?)').run('req-2','run-a','call-2','fp','act.reply','controller','RAW-REPLY-MUST-NOT-LEAK');
  db.prepare('INSERT INTO direct_requests VALUES (?,?,?,?,?,?,?)').run('foreign-req','run-b','call-b','fp','act.reply','controller',null);
  db.exec('COMMIT');
  db.close();
  const before=readFileSync(path);
  const view=project({workspaceDir:root,lastCommand:admitted});
  const inbox=layer(view,'L5');
  assert.equal(inbox.available,true);
  assert.equal(inbox.scope,'conversation');
  assert.deepEqual(inbox.counts,{queued:10,sending:10,active:10,done:10});
  assert.equal(inbox.recent.length,32);
  assert.equal(inbox.recent[0].id,'in-39');
  assert.deepEqual(inbox.recent[0].metadata.owner_snapshot,pose);
  assert.equal(inbox.direct_requests.total,2);
  assert.equal(inbox.direct_requests.pending,1);
  assert.deepEqual(inbox.direct_requests.recent.map(r=>r.state),['replied','pending']);
  for(const forbidden of ['RAW-MESSAGE','RAW-REPLY','foreign-req','thread-b'])assert.ok(!JSON.stringify(view).includes(forbidden));
  assert.deepEqual(readFileSync(path),before);
  assert.equal(existsSync(path+'-journal'),false);
  assert.equal(existsSync(path+'-wal'),false);
});

test('all exposed text uses injected redaction before truncation; raw payloads/options are excluded',t=>{
  const {root,write}=fixture(t),{db}=database(write);
  const secret='injected-long-test-secret-123456789';
  const old=process.env.FD4_TEST_SECRET;process.env.FD4_TEST_SECRET=secret;
  t.after(()=>{if(old===undefined)delete process.env.FD4_TEST_SECRET;else process.env.FD4_TEST_SECRET=old;});
  write('instances/speaker/workspace.ts',`export const prompt = \`Policy ${secret} sk-fake123456789 token=${secret}\`;`);
  write('shared/general/apps/craftmax.md',`Shared ${secret}`);
  db.prepare('INSERT INTO inbox VALUES (?,?,?,?,?,?)').run(secret,'thread-a',JSON.stringify({type:secret,origin:{author:secret},
    metadata:{...admitted.context,source:secret},messages:[{text:'never show raw'}]}),'run-a','active',0);
  db.prepare('INSERT INTO direct_requests VALUES (?,?,?,?,?,?,?)').run(secret,'run-a',secret,'hidden',secret,secret,secret);
  db.close();
  const secretPose={...pose,entity:{...pose.entity,type:secret},looking_at:{...pose.looking_at,block:secret}};
  const result=project({workspaceDir:root,registration:{...registration,guide:'x'.repeat(32760)+secret},
    bodies:[{...bodies[0],body:secret}],lastCommand:{...admitted,context:{...admitted.context,source:secret,owner_snapshot:secretPose}},
    worldMemory:{pinned:[{name:secret,fact:secret}]}});
  const text=JSON.stringify(result);
  for(const forbidden of [secret,'sk-fake123456789','injected-long-test','never show raw'])assert.ok(!text.includes(forbidden),forbidden);
  assert.ok(text.includes('[redacted]'));
  assert.equal(layer(result,'L4').shared_files[0].digest,digest('Shared [redacted]'));
  assert.throws(()=>projectSlowLoopXRay(),/sanitize/);
});

test('missing, unsupported and corrupt SQLite are unavailable without creation or raw errors',t=>{
  const {root,write}=fixture(t);
  for(const workspaceDir of [undefined,join(root,'missing'),root]) {
    const result=project({workspaceDir});
    assert.equal(layer(result,'L5').available,false);
    assert.equal(layer(result,'L1').policy.available,false);
    assert.equal(layer(result,'L3').owner_snapshot,null);
  }
  assert.equal(existsSync(join(root,'data')),false);
  const path=write('data/speaker/speaker.sqlite','not sqlite, secret=private-error');
  assert.equal(layer(project({workspaceDir:root}),'L5').available,false);
  assert.equal(readFileSync(path,'utf8'),'not sqlite, secret=private-error');
  rmSync(path);const db=new DatabaseSync(path);db.exec('CREATE TABLE unrelated (secret TEXT)');db.close();
  assert.equal(layer(project({workspaceDir:root}),'L5').available,false);
});

test('older inbox schema without direct requests still projects turns; malformed/oversized payloads stay metadata-only',t=>{
  const {root,write}=fixture(t),{db}=database(write);
  db.exec('DROP TABLE direct_requests');
  const insert=db.prepare('INSERT INTO inbox VALUES (?,?,?,?,?,?)');
  insert.run('broken','thread-a','{','run','queued',0);
  insert.run('large','thread-a',JSON.stringify({messages:['x'.repeat(262144)]}),'run','unknown',0);
  db.close();
  const l5=layer(project({workspaceDir:root,lastCommand:admitted}),'L5');
  assert.equal(l5.available,true);assert.equal(l5.other,1);
  assert.equal(l5.direct_requests.available,false);
  assert.ok(l5.recent.every(r=>!r.payload_available));
});

test('escaped policy, shared files and database symlinks are not read',t=>{
  const {root,write}=fixture(t),outside=fixture(t);
  outside.write('workspace.ts','export const prompt = `OUTSIDE-POLICY`;');
  outside.write('escape.md','OUTSIDE-MARKDOWN');
  const {db}=database(outside.write);db.close();
  write('instances/speaker/placeholder','');write('shared/general/apps/placeholder','');write('data/speaker/placeholder','');
  symlinkSync(join(outside.root,'workspace.ts'),join(root,'instances/speaker/workspace.ts'));
  symlinkSync(join(outside.root,'escape.md'),join(root,'shared/general/apps/escape.md'));
  symlinkSync(join(outside.root,'data/speaker/speaker.sqlite'),join(root,'data/speaker/speaker.sqlite'));
  const result=project({workspaceDir:root});
  assert.equal(layer(result,'L1').policy.available,false);
  assert.deepEqual(layer(result,'L4').shared_files,[]);
  assert.equal(layer(result,'L5').available,false);
});

test('nonregular policy files cannot block the projector', {skip:process.platform==='win32'}, t=>{
  const {root,write}=fixture(t);
  const file=write('instances/speaker/workspace.ts','');
  rmSync(file);
  execFileSync('mkfifo',[file]);
  const module=new URL('../slow-xray.mjs',import.meta.url).href;
  const script=`import {projectSlowLoopXRay} from ${JSON.stringify(module)};
    const result=projectSlowLoopXRay({workspaceDir:process.argv[1],sanitize:v=>v});
    if(result.layers[0].policy.available!==false)process.exit(1);`;
  // Run out of process so a regression fails, rather than hanging node:test.
  execFileSync(process.execPath,['--input-type=module','-e',script,root],
    {timeout:3000,stdio:['ignore','pipe','pipe']});
});

test('nonregular SQLite paths return unavailable without blocking', {skip:process.platform==='win32'}, t=>{
  const {root,write}=fixture(t);
  const file=write('data/speaker/speaker.sqlite','');
  const module=new URL('../slow-xray.mjs',import.meta.url).href;
  const script=`import {projectSlowLoopXRay} from ${JSON.stringify(module)};
    const result=projectSlowLoopXRay({workspaceDir:process.argv[1],sanitize:v=>v});
    if(result.layers[4].available!==false)process.exit(1);`;
  for(const kind of ['fifo','directory']) {
    rmSync(file,{recursive:true,force:true});
    if(kind==='fifo')execFileSync('mkfifo',[file]);else mkdirSync(file);
    // Isolate a blocking-open regression from the node:test event loop.
    execFileSync(process.execPath,['--input-type=module','-e',script,root],
      {timeout:3000,stdio:['ignore','pipe','pipe']});
  }
});

test('world memory instance respects selected body owner; unsupported snapshots never substitute live state',t=>{
  const memory=new WorldMemory({world:'test',owner:'alice'});
  memory.remember({name:'Home',fact:'Owner-private fact'});
  const base={activeBody:'h_a',bodies:new Map(bodies.map(b=>[b.body,b])),worldMemory:memory};
  assert.equal(layer(project(base),'L4').blackboard.pinned[0].name,'Home');
  assert.equal(layer(project({...base,activeBody:'h_b'}),'L4').blackboard,null);
  assert.equal(layer(project({...base,states:{h_a:{data:{owner:{player:'bob'}}}}}),'L4').blackboard,null);
  const result=project({...base,lastCommand:{context:{owner_snapshot:{...pose,version:2}}},states:{h_a:{data:{owner:{snapshot:pose}}}}});
  assert.equal(layer(result,'L3').owner_snapshot,null);
});
