import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture, until, agree, serverPos, command } from './fixture.mjs';
import { joinOwner } from '../src/owner.mjs';
import { setBlock, blockViews, handViews } from './blocks-fixture.mjs';

async function example(t,f,name,args=[],env={}) {
  f.c.close();await f.c.whenClosed();
  const child=spawn(process.execPath,[fileURLToPath(new URL(`../examples/${name}.mjs`,import.meta.url)),...args],{env:{...process.env,...env},stdio:['ignore','pipe','pipe']});
  let output='',errors='';
  child.stdout.on('data',d=>{output+=d;}); child.stderr.on('data',d=>{errors+=d;});
  const exited=new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',(code,signal)=>resolve({code,signal}));});
  let killed=false;
  const timer=setTimeout(()=>{killed=true;child.kill('SIGKILL');},30000);
  t.after(()=>{clearTimeout(timer);if(child.exitCode===null) child.kill('SIGKILL');});
  await until(()=>output.includes('"ready":true'));
  return async()=>{
    const result=await exited;clearTimeout(timer);
    assert.equal(killed,false,'example timed out');assert.equal(result.code,0,errors);
    const rows=output.trim().split('\n').map(JSON.parse);
    assert.ok(rows.some(r=>r.result));
    for(const row of rows.filter(r=>r.result)) assert.equal(row.result.status,'done',JSON.stringify(row));
    return rows;
  };
}

test('move-block example exits 0 and conserves the dirt in owner/server/wire views',async t=>{
  const f=await fixture(t),source={x:4,y:78,z:0},destination={x:4,y:78,z:2};
  await setBlock(f,source,'minecraft:dirt');await setBlock(f,{x:9,y:78,z:0},'minecraft:gold_block');
  const finish=await example(t,f,'move-block',[JSON.stringify(source),JSON.stringify(destination)]);
  const rows=await finish();
  const dig=rows.find(r=>r.op==='mc.dig').result,placed=rows.find(r=>r.op==='mc.place').result;
  assert.equal(dig.evidence.held.count,1);assert.equal(placed.evidence.held,null);
  await blockViews(f,source,'minecraft:air');await blockViews(f,destination,'minecraft:dirt');
  await handViews(f,null);await blockViews(f,{x:9,y:78,z:0},'minecraft:gold_block');await agree(f,{x:4,y:80,z:2});
});

test('follow-owner example exits 0, follows and reports in three views',async t=>{
  const f=await fixture(t),lines=[];f.o.bot.on('messagestr',s=>lines.push(s));
  const finish=await example(t,f,'follow-owner',['2']);
  await f.r.run('tp Owner 6 78 0');
  const rows=await finish();
  const followed=rows.find(r=>r.op==='mc.follow').result;
  assert.equal(followed.code,'deadline_reached');
  await agree(f,followed.evidence.pos);
  const p=await serverPos(f);assert.ok(Math.hypot(p.x-6,p.y-78,p.z)<4,'allay followed the moved owner');
  await until(()=>lines.some(s=>s.includes('Done following.')));await handViews(f,null);
});

test('answer-owner example exits 0 only after real owner chat, with a visible fixed reply',async t=>{
  const f=await fixture(t),lines=[],at=await serverPos(f);f.o.bot.on('messagestr',s=>lines.push(s));
  const finish=await example(t,f,'answer-owner',['5']);
  f.o.bot.chat('Pip, please answer');
  const rows=await finish();assert.equal(rows.find(r=>r.op==='mc.reply').result.evidence.shown,'I heard you.');
  await until(()=>lines.some(s=>s.includes('I heard you.')));await agree(f,at,0.15);await handViews(f,null);
});

test('answer-owner ignores another helper chat and waits for its explicitly selected owner',async t=>{
  const f=await fixture(t),lines=[];f.o.bot.on('messagestr',s=>lines.push(s));
  const stranger=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'Stranger'});
  t.after(()=>stranger.quit());
  try {
    await f.r.run('tp Stranger 1 78 0');
    await command(stranger,'/helper spawn Dot','spawned');
    const finish=await example(t,f,'answer-owner',['5'],{CRAFTMAX_BODY:f.body});
    stranger.bot.chat('Dot, unrelated request');
    await until(()=>lines.some(s=>s.includes('unrelated request')));
    f.o.bot.chat('Pip, selected owner request');
    const rows=await finish();assert.equal(rows.find(r=>r.op==='mc.reply').result.evidence.shown,'I heard you.');
    await until(()=>lines.some(s=>s.includes('I heard you.')));
    await handViews(f,null);await agree(f,await serverPos(f),0.15);
  } finally { await command(stranger,'/helper dismiss','dismissed'); }
});
