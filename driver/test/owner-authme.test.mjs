import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync, rmSync, statSync, readFileSync, chmodSync, symlinkSync, mkdirSync, writeFileSync, unlinkSync, linkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import mineflayer from 'mineflayer';
import {authMeState} from '../src/owner-authme.mjs';
import {joinOwner} from '../src/owner.mjs';

const prompts = {registerPrompt:'Please register',loginPrompt:'Please login',registerSuccess:'Registered',loginSuccess:'Logged in',timeoutMs:100};
const identity = {host:'localhost',port:25565,username:'Owner'};
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(),'owner-authme-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return {...prompts,stateDir:join(dir,'state')};
}
function fake(t, script) {
  const original = mineflayer.createBot;
  let bot;
  mineflayer.createBot = options => {
    bot = new EventEmitter();
    bot._client={ended:false,socket:{destroy(){bot.destroyed=true;}}};
    bot.end=()=>{bot._client.ended=true;};
    bot.chat=command=>{bot.commands.push(command);};
    bot.commands=[];bot.options=options;
    queueMicrotask(()=>script(bot));
    return bot;
  };
  t.after(()=>{mineflayer.createBot=original;});
  return ()=>bot;
}
const message=(bot,text,position='system',sender=null)=>bot.emit('messagestr',text,position,{},sender);
const owner=(authMe, extra={})=>joinOwner({...identity,authMe,endClientTicks:false,...extra});

test('state keys host/port/lowercase name; exclusive private generated regular files',t=>{
  const o=setup(t), state=authMeState(o,identity);
  assert.throws(()=>state.password(false),/name belongs to another player/);
  const p=state.password(true);
  assert.match(p,/^[a-f0-9]{30}$/);
  assert.equal(statSync(o.stateDir).mode&0o777,0o700);
  assert.equal(statSync(state.path).mode&0o777,0o600);
  assert.equal(state.password(true),p);
  assert.equal(authMeState(o,{...identity,host:'LOCALHOST',username:'OWNER'}).password(false),p);
  for(const id of [{...identity,host:'other'},{...identity,port:1},{...identity,username:'other'}])
    assert.throws(()=>authMeState(o,id).password(false),/name belongs/);
});

test('unsafe directory, symlinks, permissions, hardlinks and malformed files fail closed',t=>{
  const o=setup(t), state=authMeState(o,identity);
  state.password(true);
  chmodSync(o.stateDir,0o755);
  assert.throws(()=>state.password(false),/unsafe/);
  chmodSync(o.stateDir,0o700);
  chmodSync(state.path,0o644);
  assert.throws(()=>state.password(false),/unsafe/);
  chmodSync(state.path,0o600);
  linkSync(state.path,join(o.stateDir,'hardlink'));
  assert.throws(()=>state.password(false),/unsafe/);
  unlinkSync(join(o.stateDir,'hardlink'));
  writeFileSync(state.path,'bad\n');
  assert.throws(()=>state.password(false),/unsafe/);
  unlinkSync(state.path);symlinkSync('/dev/null',state.path);
  assert.throws(()=>state.password(true),/unsafe/);
  const alias=join(o.stateDir,'alias');symlinkSync(o.stateDir,alias);
  assert.throws(()=>authMeState({...o,stateDir:alias},identity),/unsafe/);
});

test('registration only on exact configured system prompt, once; waits for success and spawn',async t=>{
  const o=setup(t);
  const get=fake(t,bot=>{
    bot.emit('spawn');
    message(bot,o.registerPrompt,'chat');message(bot,o.registerPrompt,'system','player-uuid');
    message(bot,`${o.registerPrompt} extra`);
    assert.equal(bot.commands.length,0);
    message(bot,o.registerSuccess);assert.equal(bot.commands.length,0);
    message(bot,o.registerPrompt);message(bot,o.registerPrompt);
    assert.equal(bot.commands.length,1);
    message(bot,o.registerSuccess);
  });
  const joined=await owner(o), state=authMeState(o,identity), p=state.password(false);
  assert.equal(get().commands[0],`/register ${p} ${p}`);
  assert.equal(get().options.hideErrors,true);
  assert.equal(joined.bot.listenerCount('messagestr'),0);
  assert.equal(joined.bot.listenerCount('spawn'),0);
});

test('rejoin uses stored password only; success before spawn still waits for spawn',async t=>{
  const o=setup(t), p=authMeState(o,identity).password(true);
  const get=fake(t,bot=>{message(bot,o.loginPrompt);message(bot,o.loginSuccess);bot.emit('spawn');});
  await owner(o);
  assert.deepEqual(get().commands,[`/login ${p}`]);
});

test('missing password login refuses with named error and sends no command',async t=>{
  const o=setup(t), get=fake(t,bot=>{bot.emit('spawn');message(bot,o.loginPrompt);});
  await assert.rejects(owner(o),/name belongs to another player/);
  assert.deepEqual(get().commands,[]);assert.equal(get().destroyed,true);
  assert.equal(get().listenerCount('messagestr'),0);
});

for(const cause of ['timeout','abort','kick','error','end']) test(`${cause} is bounded, redacted, cleans listeners`,async t=>{
  const o=setup(t), abort=new AbortController();
  const get=fake(t,bot=>{
    bot.emit('spawn');message(bot,o.registerPrompt);
    if(cause==='abort')abort.abort(new Error(bot.commands[0]));
    if(cause==='kick')bot.emit('kicked',bot.commands[0]);
    if(cause==='error')bot.emit('error',new Error(bot.commands[0]));
    if(cause==='end')bot.emit('end');
  });
  await assert.rejects(owner(o,{signal:abort.signal}),e=>e.message==='AuthMe owner join failed');
  const bot=get();
  for(const event of ['messagestr','spawn','kicked','end'])assert.equal(bot.listenerCount(event),0);
  assert.equal(bot.destroyed,true);
  message(bot,o.registerPrompt);assert.equal(bot.commands.length,1);
});

test('ordinary join never responds and never creates state',async t=>{
  const get=fake(t,bot=>{message(bot,prompts.registerPrompt);bot.emit('spawn');});
  await owner(undefined);
  assert.deepEqual(get().commands,[]);assert.equal(get().options.hideErrors,false);
});
