// Real subprocess + loopback WebSocket and mandatory product text gate.
// Synthetic receipts prove routing/cancellation, not physical Paper effects.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocketServer} from 'ws';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {validateMessage} from '../src/schema.mjs';
import {cozyHouse,command,createChat,FALLBACK} from '../../examples/quickstart-sidecar.mjs';
const fixture=name=>JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/${name}.json`,import.meta.url))).message;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=5000){const end=performance.now()+ms;while(!fn()){if(performance.now()>end)throw Error('condition timed out');await sleep(10);}}
async function setup(t,{holdPlace=false,holdMenu=false,holdFollow=false,holdGoto=false,env={},blocks=[{pos:{x:-2,y:78,z:0},block:'minecraft:chest'}],held=[],refuse={},data_class='adult'}={}) {
  const home=mkdtempSync(join(tmpdir(),'craftmax-quickstart-'));
  const wss=new WebSocketServer({host:'127.0.0.1',port:0});await once(wss,'listening');
  const f={frames:[],seq:0,held:[...held],refuse:{...refuse},remaining:54,holdPlace,holdMenu,holdFollow,holdGoto,output:''};
  const appeared=fixture('event.body.appeared');appeared.params.data.owner.data_class=data_class;f.body=appeared.params.body;f.player=appeared.params.data.owner.player;
  appeared.params.data.capabilities.ops.push('mc.take','mc.pickup','menu.open','villager.say');
  f.appeared=appeared.params.data;
  f.event=(method,data,body=f.body)=>f.ws.send(JSON.stringify({jsonrpc:'2.0',method,params:{seq:++f.seq,at:Date.now(),body,data}}));
  f.heard=(text,{data_class='adult',looking_at={x:-2,y:78,z:0,block:'minecraft:chest'}}={})=>f.event('mc.heard',{player:f.player,data_class,text,owner_pos:{x:0,y:78,z:0},looking_at});
  f.respond=(m)=>{
    const args=m.params.args;let code,evidence;
    if(f.refuse[m.method]) {
      const {status='rejected',code}=f.refuse[m.method];
      f.ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status,code,note:'',evidence:{}}}));return;
    }
    if(m.method==='mc.stop'){
      if(f.refuseStop){f.ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'rate_limited',note:'',evidence:{retry_after_ms:1000}}}));return;}
      code='stopped';evidence={cancelled:null};
    }
    else if(m.method==='mc.follow'){
      if(f.holdFollow){f.follow=m;return;}
      code='deadline_reached';evidence={pos:{x:0,y:78,z:0}};
    }
    else if(m.method==='menu.open'){
      if(f.holdMenu){f.menu=m;return;}
      code='menu_opened';evidence={slots:args.items.length};
    }
    else if(m.method==='mc.query'){code='queried';evidence=args.what==='inventory'?{what:args.what,inventory:f.held}:
      {what:args.what,blocks};}
    else if(m.method==='mc.take'){code='taken';f.held=[{item:'minecraft:oak_planks',count:54}];evidence={item:'minecraft:oak_planks',count:54,held:f.held[0]};}
    else if(m.method==='mc.pickup') {
      f.ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'no_item',note:'',evidence:{}}}));return;
    }
    else if(m.method==='mc.goto'){
      if(f.holdGoto){f.goto=m;return;}
      code='arrived';evidence={pos:{x:args.x,y:args.y,z:args.z}};
    }
    else if(m.method==='mc.place') {
      if(f.holdPlace){f.place=m;return;}
      code='placed';f.remaining--;f.held=f.remaining?[{item:'minecraft:oak_planks',count:f.remaining}]:[];
      evidence={changed:[{pos:{x:args.x,y:args.y,z:args.z},from:'minecraft:air',to:args.block}],held:f.held[0]??null};
    } else {code='shown';evidence={shown:args.text,moderation:'passed'};}
    f.ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code,note:'',evidence}}));
  };
  wss.on('connection',ws=>{f.ws=ws;ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    assert.equal(validateMessage('to_adapter',m).ok,true,`invalid outbound ${m.method}`);
    if(m.method==='hello') {
      assert.equal(m.params.token,'loopback-only');
      ws.send(JSON.stringify({...fixture('hello.result'),id:m.id}));
      f.event('body.appeared',appeared.params.data);return;
    }
    f.frames.push(m);f.respond(m);
  });});
  const child=spawn(process.execPath,[new URL('../../examples/quickstart-sidecar.mjs',import.meta.url).pathname],{
    env:{...process.env,HOME:home,MC_HOST:'127.0.0.1',ADAPTER_PORT:String(wss.address().port),ADAPTER_TOKEN:'loopback-only',OPENAI_API_KEY:'',...env},stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',d=>f.output+=d);child.stderr.on('data',d=>f.output+=d);
  f.child=child;
  t.after(async()=>{const exited=once(child,'exit');child.kill('SIGTERM');if(child.exitCode===null)await exited;
    for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));rmSync(home,{recursive:true,force:true});});
  await until(()=>f.frames.some(m=>m.method==='mc.reply'));
  return f;
}

test('greeting, addressed/bare chat, follow, menu choice, status, stop and villager click',{timeout:20000},async t=>{
  const f=await setup(t);
  assert.equal(f.frames[0].params.args.text,FALLBACK);
  f.heard('Pip, follow');await until(()=>f.frames.some(m=>m.method==='mc.follow'));
  assert.equal(f.frames.find(m=>m.method==='mc.follow').params.args.player,f.player);
  f.heard('Pip: menu');await until(()=>f.frames.some(m=>m.method==='menu.open'));
  assert.deepEqual(f.frames.filter(m=>m.method==='mc.stop').length,2);
  const menu=f.frames.find(m=>m.method==='menu.open').params.args;
  assert.equal(menu.title,'Helper jobs');assert.ok(menu.items.every(i=>i.slot!==26));
  await sleep(50);
  f.event('menu.chosen',{player:f.player,data_class:'adult',job:'follow',params:{},owner_pos:{x:0,y:78,z:0},looking_at:null});
  await until(()=>f.frames.filter(m=>m.method==='mc.follow').length===2);
  f.heard('status');await until(()=>f.frames.some(m=>m.method==='mc.query'));
  f.heard('hello there');await until(()=>f.frames.filter(m=>m.method==='mc.reply').length>=3);
  f.heard('stop');await until(()=>f.frames.filter(m=>m.method==='mc.stop').length===4);
  const click=fixture('event.villager.clicked');f.event('villager.clicked',click.params.data,click.params.body);
  await until(()=>f.frames.some(m=>m.method==='villager.say'));
  assert.equal(f.frames.find(m=>m.method==='villager.say').params.args.click,'click-1');
  assert.equal(f.frames.find(m=>m.method==='villager.say').params.args.text,'Welcome to the village.');
});

// behavior: driver.quickstart-punctuated-commands
test('punctuated follow, menu, status and build run as commands',{timeout:20000},async t=>{
  const f=await setup(t),sent=method=>f.frames.filter(m=>m.method===method);
  f.heard('Pip, follow!');await until(()=>sent('mc.follow').length===1);
  f.heard('Pip, menu?');await until(()=>sent('menu.open').length===1);
  f.heard('Pip, status?');await until(()=>sent('mc.query').length===1);
  f.heard('Pip, build!');await until(()=>sent('mc.place').length===54,15000);
});

// behavior: driver.quickstart-punctuated-commands
test('a sentence containing a command word stays chat: original text to the model, job keeps running',{timeout:15000},async t=>{
  const asked=[];const server=createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    asked.push(JSON.parse(raw).messages[1].content);
    res.end(JSON.stringify({choices:[{message:{content:'Keep your distance.'}}]}));
  });server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const f=await setup(t,{holdPlace:true,env:{OPENAI_BASE_URL:`http://127.0.0.1:${server.address().port}/v1`,OPENAI_API_KEY:'test-only'}});
  f.heard('build');await until(()=>f.place);
  const question='Pip, how do I stop a creeper?';
  f.heard(question);await until(()=>f.frames.filter(m=>m.method==='mc.reply').length===2);
  assert.deepEqual(asked,[question]);
  assert.equal(f.frames.filter(m=>m.method==='mc.stop').length,1);
  f.holdPlace=false;f.respond(f.place);
  await until(()=>f.frames.filter(m=>m.method==='mc.place').length>1);
});

test('54-cell chest-backed house: actual counted take/goto/place protocol, no pickup',{timeout:20000},async t=>{
  const f=await setup(t);f.heard('build');
  await until(()=>f.frames.filter(m=>m.method==='mc.place').length===54,15000);
  assert.equal(f.frames.filter(m=>m.method==='mc.take').length,1);
  assert.equal(f.frames.filter(m=>m.method==='mc.pickup').length,0);
  assert.deepEqual(f.frames.filter(m=>m.method==='mc.place').map(m=>{const {block,...pos}=m.params.args;return pos;}),cozyHouse({x:3,y:78,z:0}));
});

// behavior: driver.quickstart-punctuated-commands
for(const stop of ['stop','Pip, stop','Pip, stop!','Pip stop.'])
test(`Stop revokes continuation while an already-submitted place receipt is delayed: ${stop}`,{timeout:15000},async t=>{
  const f=await setup(t,{holdPlace:true});f.heard('build');await until(()=>f.place);
  f.heard(stop);await until(()=>f.frames.filter(m=>m.method==='mc.stop').length===2);
  f.holdPlace=false;f.respond(f.place);await sleep(200);
  assert.equal(f.frames.filter(m=>m.method==='mc.place').length,1);
});

// behavior: driver.quickstart-punctuated-commands
for(const stop of ['stop','Pip, stop!'])
test(`explicit Stop survives a queued data-class change, never a body replacement: ${stop}`,async t=>{
  const f=await setup(t);f.heard('follow');await until(()=>f.frames.some(m=>m.method==='mc.follow'));
  const before=f.frames.filter(m=>m.method==='mc.stop').length;
  f.ws._socket.cork();f.heard(stop);f.heard('hello',{data_class:'minor'});f.ws._socket.uncork();
  await until(()=>f.frames.filter(m=>m.method==='mc.stop').length===before+1);
  f.ws._socket.cork();f.heard(stop,{data_class:'minor'});f.event('body.gone',{reason:'removed'});
  f.event('body.appeared',f.appeared);f.ws._socket.uncork();await sleep(200);
  assert.equal(f.frames.filter(m=>m.method==='mc.stop').length,before+1);
});

for(const via of ['heard','villager'])test(`owner-wide class revocation sends physical Stop while follow receipt is held: ${via}`,async t=>{
  const f=await setup(t,{holdFollow:true});f.heard('follow');await until(()=>f.follow);
  if(via==='heard')f.heard('hello',{data_class:'minor'});
  else {
    const click=fixture('event.villager.clicked');
    f.event('villager.clicked',{...click.params.data,player:f.player,data_class:'minor'},click.params.body);
  }
  await until(()=>f.frames.filter(m=>m.method==='mc.stop').length===2);
  f.holdFollow=false;f.respond(f.follow);await sleep(100);
  assert.equal(f.frames.filter(m=>m.method==='mc.follow').length,1);
});

test('unconfirmed explicit Stop disconnects rather than leaving a held follow alive',async t=>{
  const f=await setup(t,{holdFollow:true});f.heard('follow');await until(()=>f.follow);
  f.refuseStop=true;f.heard('stop');
  await until(()=>f.child.exitCode!==null);
  assert.equal(f.child.exitCode,1);
});

test('a class change on an old menu choice revokes that choice before physical work',async t=>{
  const f=await setup(t);f.heard('menu');await until(()=>f.frames.some(m=>m.method==='menu.open'));
  await sleep(50);
  f.event('menu.chosen',{player:f.player,data_class:'minor',job:'build',params:{},owner_pos:{x:0,y:78,z:0},looking_at:null});
  await sleep(200);
  assert.equal(f.frames.filter(m=>['mc.goto','mc.take','mc.place','mc.pickup'].includes(m.method)).length,0);
});

test('source chest replaced by a barrel during navigation requires fresh owner selection',async t=>{
  const blocks=[{pos:{x:-2,y:78,z:0},block:'minecraft:chest'}];
  const f=await setup(t,{blocks,holdGoto:true});f.heard('build');await until(()=>f.goto);
  blocks[0].block='minecraft:barrel';f.holdGoto=false;f.respond(f.goto);
  await until(()=>f.output.includes('request ended'));
  assert.equal(f.frames.filter(m=>['mc.take','mc.pickup','mc.place'].includes(m.method)).length,0);
});

for(const optIn of [false,true])test(`empty source scan requires explicit dropped-material pickup opt-in=${optIn}`,async t=>{
  const f=await setup(t,{blocks:[]});f.heard(optIn?'build drops':'build',{looking_at:null});
  await until(()=>f.output.includes('request ended'));
  assert.equal(f.frames.filter(m=>m.method==='mc.pickup').length,optIn?1:0);
  assert.equal(f.frames.filter(m=>m.method==='mc.place').length,0);
});

test('build drops never withdraws from a visible chest',async t=>{
  const f=await setup(t);f.heard('build drops');await until(()=>f.output.includes('request ended'));
  assert.equal(f.frames.filter(m=>m.method==='mc.pickup').length,1);
  assert.equal(f.frames.filter(m=>m.method==='mc.take').length,0);
});

test('a capped scan cannot establish an unpointed unique chest',async t=>{
  const blocks=[{pos:{x:-2,y:78,z:0},block:'minecraft:chest'},
    ...Array.from({length:255},(_,x)=>({pos:{x,y:78,z:1},block:'minecraft:stone'}))];
  const f=await setup(t,{blocks});f.heard('build',{looking_at:null});
  await until(()=>f.output.includes('request ended'));
  assert.equal(f.frames.filter(m=>m.method==='mc.take').length,0);
});

test('remote plaintext endpoints are rejected before request; local Docker Ollama requires placeholder key',()=>{
  for(const OPENAI_BASE_URL of ['http://example.com/v1','http://192.168.1.5/v1'])
    assert.throws(()=>createChat({OPENAI_BASE_URL,OPENAI_API_KEY:'test-only'}),/require HTTPS/);
  assert.throws(()=>createChat({OPENAI_BASE_URL:'http://host.docker.internal:11434/v1',OPENAI_API_KEY:'real-key'}),/require HTTPS/);
  assert.equal(typeof createChat({OPENAI_BASE_URL:'http://host.docker.internal:11434/v1',OPENAI_API_KEY:'ollama'}),'function');
});

for(const blocks of [[],[{pos:{x:-3,y:78,z:0},block:'minecraft:chest'}]])
test(`explicit source never falls back to another chest or pickup (scan length ${blocks.length})`,async t=>{
  const f=await setup(t,{blocks});f.heard('build');
  await until(()=>f.output.includes('request ended'));
  assert.equal(f.frames.filter(m=>['mc.take','mc.pickup','mc.place'].includes(m.method)).length,0);
});

for(const refused of [false,true])test(`early menu choice waits for matching open receipt, refusal=${refused}`,async t=>{
  const f=await setup(t,{holdMenu:true});f.heard('menu');await until(()=>f.menu);
  f.event('menu.chosen',{player:f.player,data_class:'adult',job:'follow',params:{},owner_pos:{x:0,y:78,z:0},looking_at:null});
  await sleep(50);assert.equal(f.frames.filter(m=>m.method==='mc.follow').length,0);
  if(refused)f.ws.send(JSON.stringify({jsonrpc:'2.0',id:f.menu.id,result:{status:'rejected',code:'busy',note:'',evidence:{}}}));
  else {f.holdMenu=false;f.respond(f.menu);}
  if(refused){await until(()=>f.output.includes('request ended'));await sleep(50);assert.equal(f.frames.filter(m=>m.method==='mc.follow').length,0);}
  else await until(()=>f.frames.some(m=>m.method==='mc.follow'));
});

const LINES={
  material:'I need 54 oak planks and nothing else. Please check what I carry and where the planks are.',
  source:'I have no usable source chest. Look at one chest or barrel holding oak planks, then ask again.',
  other:'I could not finish that. Please check your claim and that the spot is clear.',
};
// Replies other than the greeting that setup() waited for.
const replies=f=>f.frames.filter(m=>m.method==='mc.reply').slice(1).map(m=>m.params.args.text);
const chest={pos:{x:-2,y:78,z:0},block:'minecraft:chest'};
const failures=[
  ['unrelated carried item','material',{held:[{item:'minecraft:dirt',count:1}]}],
  ['chest without planks','material',{refuse:{'mc.take':{code:'no_item'}}}],
  ['no dropped planks','material',{blocks:[]},{command:'build drops'}],
  ['no chest','source',{blocks:[]},{looking_at:null}],
  ['several chests, no gaze','source',{blocks:[chest,{pos:{x:-3,y:78,z:0},block:'minecraft:barrel'}]},{looking_at:null}],
  ['selected chest not visible','source',{blocks:[]}],
  ['chest outside claim','source',{refuse:{'mc.take':{code:'not_in_claim'}}}],
  ['unclaimed spot','other',{refuse:{'mc.place':{code:'not_in_claim'}}}],
  ['obstructed spot','other',{refuse:{'mc.place':{code:'occupied'}}}],
  ['refused follow','other',{refuse:{'mc.follow':{status:'failed',code:'no_path'}}},{command:'follow'}],
  ['refused status','other',{refuse:{'mc.query':{code:'busy'}}},{command:'status'}],
];
// behavior: driver.quickstart-failure-reply
for(const data_class of ['minor','adult'])for(const [name,reason,options,{command:text='build',...heard}={}] of failures)
test(`${data_class} owner gets one approved ${reason} line: ${name}`,{timeout:15000},async t=>{
  const f=await setup(t,{...options,data_class});f.heard(text,{data_class,...heard});
  await until(()=>f.output.includes('request ended'));await sleep(100);
  assert.deepEqual(replies(f),[LINES[reason]]);
});

test('a failed menu choice is reported once, including one made before the menu receipt',async t=>{
  const f=await setup(t,{blocks:[],holdMenu:true});f.heard('menu');await until(()=>f.menu);
  f.event('menu.chosen',{player:f.player,data_class:'adult',job:'build',params:{},owner_pos:{x:0,y:78,z:0},looking_at:null});
  await sleep(50);f.holdMenu=false;f.respond(f.menu);
  await until(()=>f.output.includes('request ended'));await sleep(100);
  assert.deepEqual(replies(f),[LINES.source]);
});

for(const [name,supersede] of [
  ['Stop',f=>f.heard('stop')],
  ['a replacing command',f=>f.heard('follow')],
  ['owner departure',f=>{const state=fixture('event.mc.state').params.data;state.owner.online=false;f.event('mc.state',state);}],
  ['helper replacement',f=>{f.event('body.gone',{reason:'removed'});f.event('body.appeared',f.appeared);}],
  ['owner class change',f=>f.heard('hello',{data_class:'minor'})],
])test(`no failure line after ${name}`,{timeout:15000},async t=>{
  const f=await setup(t,{holdPlace:true});f.heard('build');await until(()=>f.place);
  supersede(f);await sleep(100);
  f.refuse['mc.place']={code:'occupied'};f.respond(f.place);
  await until(()=>f.output.includes('request ended'));await sleep(100);
  assert.ok(replies(f).every(text=>!Object.values(LINES).includes(text)));
});

test('status does not replace a build: its later failure is still reported once',{timeout:15000},async t=>{
  const f=await setup(t,{holdPlace:true});f.heard('build');await until(()=>f.place);
  f.heard('status');await until(()=>replies(f).includes(FALLBACK));
  f.refuse['mc.place']={code:'occupied'};f.respond(f.place);
  await until(()=>f.output.includes('request ended'));await sleep(100);
  assert.deepEqual(replies(f),[FALLBACK,LINES.other]);
});

for(const [status,code] of [['cancelled','stopped'],['cancelled','disconnected'],['rejected','no_owner_online']])
test(`no failure line for a server-side ${status}/${code}`,async t=>{
  const f=await setup(t,{refuse:{'mc.follow':{status,code}}});f.heard('follow');
  await until(()=>f.output.includes('request ended'));await sleep(100);
  assert.deepEqual(replies(f),[]);
});

test('a disconnect during a job sends no failure line',async t=>{
  const f=await setup(t,{holdPlace:true});f.heard('build');await until(()=>f.place);
  f.ws.close();await until(()=>f.child.exitCode!==null);
  assert.deepEqual(replies(f),[]);
});

test('cozy shell has supported floor/roof and open doorway; address forms normalize',()=>{
  const cells=cozyHouse({x:0,y:0,z:0});assert.equal(cells.length,54);
  assert.ok(!cells.some(p=>p.x===1 && p.z===0 && (p.y===1||p.y===2)));
  for(const s of ['Pip, follow','Pip: follow','Pip follow','follow','Pip, follow!','Pip follow.','follow?!','Pip, follow !'])
    assert.equal(command(s,'[AI] Pip'),'follow');
  assert.equal(command('Pip, build drops.','[AI] Pip'),'build drops');
  assert.equal(command('Pip, how do I stop a creeper?','[AI] Pip'),'how do i stop a creeper');
});

test('buffered owner command cannot cross body replacement; offline appearance can return online',{timeout:15000},async t=>{
  const f=await setup(t);
  f.ws._socket.cork();
  f.heard('build');
  f.event('body.gone',{reason:'removed'});
  f.event('body.appeared',{...f.appeared,owner:{...f.appeared.owner,online:false}});
  f.ws._socket.uncork();
  await sleep(200);
  assert.equal(f.frames.filter(m=>m.method==='mc.take'||m.method==='mc.place').length,0);
  const state=fixture('event.mc.state').params.data;state.owner.online=true;
  f.event('mc.state',state);f.heard('follow');
  await until(()=>f.frames.some(m=>m.method==='mc.follow'));
});

test('hung compatible model is aborted and returns offline fallback',async t=>{
  const server=createServer(()=>{});server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const chat=createChat({OPENAI_BASE_URL:`http://127.0.0.1:${server.address().port}`,OPENAI_API_KEY:'test-only'});
  const start=performance.now();assert.equal(await chat('hello',{timeoutMs:30}),FALLBACK);
  assert.ok(performance.now()-start<1000);
});

test('offline mode makes no provider request; local OpenAI-compatible endpoint and bounded fallback',async t=>{
  assert.equal(await createChat({})('hello'),FALLBACK);
  const requests=[];const server=createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    requests.push({url:req.url,auth:req.headers.authorization,body:JSON.parse(raw)});
    res.end(JSON.stringify({choices:[{message:{content:'Point to a source block and name a destination inside your claim.'}}]}));
  });server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const chat=createChat({OPENAI_BASE_URL:`http://127.0.0.1:${server.address().port}/v1`,OPENAI_API_KEY:'test-only',LLM_MODEL:'local'});
  assert.match(await chat('hello'),/^Point/);assert.equal(requests[0].url,'/v1/chat/completions');
  assert.equal(requests[0].body.model,'local');assert.equal(requests[0].auth,'Bearer test-only');
});
for(const status of [301,302,303,307,308])test(`provider redirect ${status} never forwards owner text`,async t=>{
  let leaked=false;
  const target=createServer((req,res)=>{leaked=true;res.end('{}');});target.listen(0,'127.0.0.1');await once(target,'listening');
  const source=createServer((req,res)=>{res.writeHead(status,{Location:`http://127.0.0.1:${target.address().port}/stolen`});res.end();});
  source.listen(0,'127.0.0.1');await once(source,'listening');t.after(()=>{source.close();target.close();});
  assert.equal(await createChat({OPENAI_BASE_URL:`http://127.0.0.1:${source.address().port}`,OPENAI_API_KEY:'test-only'})('private'),FALLBACK);
  assert.equal(leaked,false);
});
