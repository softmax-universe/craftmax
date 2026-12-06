#!/usr/bin/env node
// Fixed story, no model. Only fixture setup/kill/readback uses the operator port.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, agree, until, sleep, serverPos, distance } from '../conformance/fixture.mjs';
import { blockViews, setBlock, handViews, hasBlock, result } from '../conformance/blocks-fixture.mjs';
import { ownerSawShown } from './shown-reply.mjs';

const say=(view,data)=>console.log(JSON.stringify({view,data}));
test('T-DEMO-run: seven-step allay story, wire + owner + RCON', {timeout:90000}, async t=>{
  const f=await fixture(t);
  const logPath=join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const rows=()=>readFileSync(logPath,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const baseline=rows().length;
  const audit=async (response,from=baseline)=>{
    const row=await until(()=>rows().slice(from).find(r=>r.id===response.id && r.helper===f.body));
    assert.deepEqual(row.result,response.result); say('server-audit',{id:row.id,result:row.result});
  };
  // These are adapter-to-driver messages only: never log hello's credential.
  f.c.ws.addEventListener('message',e=>say('wire',JSON.parse(String(e.data))));
  f.o.bot.on('messagestr',line=>say('owner',line));
  say('wire',{method:'body.appeared',body:f.body,data:f.data});
  say('owner',{name:f.o.customName(f.e)});
  assert.equal(f.o.customName(f.e),f.data.name);
  const lines=[]; f.o.bot.on('messagestr',s=>lines.push(s));
  const dirt={x:2,y:78,z:0},pillar={x:5,y:78,z:0},top={x:5,y:79,z:0},outside={x:10,y:78,z:0};
  await setBlock(f,dirt,'minecraft:dirt'); await setBlock(f,pillar,'minecraft:gold_block');
  await setBlock(f,outside,'minecraft:dirt');
  const act=async(op,args,code,options)=>{
    say('request',{op,body:f.body,args});
    const r=await f.c.act(op,f.body,args,options); result(r,'done',code); await audit(r); return r.result;
  };
  const reply=async text=>{
    await act('mc.reply',{text},'shown'); await until(()=>lines.some(l=>l.includes(text)));
  };
  const go=async p=>{await act('mc.goto',{...p,r:1},'arrived'); say('server',await agree(f,p,1.05));};
  await t.test('click and addressed owner chat',async()=>{
    await f.o.bot.activateEntity(f.e);
    const clicked=await f.c.next(m=>m.method==='mc.clicked'); assert.equal(clicked.params.body,f.body);
    f.o.bot.chat('Pip, move that dirt onto the pillar');
    const heard=await f.c.next(m=>m.method==='mc.heard'); assert.equal(heard.params.data.player,f.data.owner.player);
    assert.match(heard.params.data.text,/move that dirt/); await agree(f,await serverPos(f),0.15);
  });
  await t.test('reply and discover visible dirt and pillar',async()=>{
    await reply('On it.');
    const q=await act('mc.query',{what:'nearest_blocks'},'queried');
    assert.ok(hasBlock(q.evidence.blocks,dirt,'minecraft:dirt'));
    assert.ok(hasBlock(q.evidence.blocks,pillar,'minecraft:gold_block'));
    await blockViews(f,dirt,'minecraft:dirt'); await blockViews(f,pillar,'minecraft:gold_block');
  });
  await t.test('move one dirt block with conserved hand and world',async()=>{
    await go({x:2,y:79,z:1});
    await act('mc.dig',{...dirt,expectedBlock:'minecraft:dirt'},'broken');
    await blockViews(f,dirt,'minecraft:air'); await handViews(f,{item:'minecraft:dirt',count:1});
    await go({x:5,y:80,z:1});
    await act('mc.place',{...top,block:'minecraft:dirt'},'placed');
    await blockViews(f,top,'minecraft:dirt'); await handViews(f,null);
  });
  await t.test('outside claim refuses without world effects',async()=>{
    const refused=await f.c.act('mc.dig',f.body,{...outside,expectedBlock:'minecraft:dirt'});
    result(refused,'rejected','not_in_claim'); await audit(refused);
    await blockViews(f,outside,'minecraft:dirt'); await handViews(f,null);
    await reply("I can't work outside your plot.");
  });
  await t.test('kill mid-flight, freeze, release same body',async()=>{
    const at=await serverPos(f);
    const pending=f.c.act('mc.goto',f.body,{x:22,y:100,z:22},{deadline_s:15});
    // Attach a handler immediately so fixture failure cannot orphan a rejection.
    pending.catch(()=>{});
    await until(async()=>distance(at,await serverPos(f))>0.5);
    await until(()=>distance(at,f.o.entityByUuid(f.e.uuid).position)>0.5);
    try {
      await f.r.run(`helper kill ${f.body}`);
      const cancelled=await pending; result(cancelled,'cancelled','killed'); await audit(cancelled);
      await f.c.next(m=>m.method==='body.gone' && m.params.body===f.body);
      const stopped=await serverPos(f); await sleep(350); await agree(f,stopped,0.15);
    } finally { await f.r.run(`helper release ${f.body}`); }
    const a=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
    assert.deepEqual(a.params.data.owner,f.data.owner);
  });
  await t.test('follow owner walking ten blocks and report',async()=>{
    await go({x:0,y:80,z:0});
    const follow=f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:2,seconds:8},{deadline_s:10});
    follow.catch(()=>{});
    const start=f.o.bot.entity.position.clone();
    await f.o.bot.look(Math.PI/2,0,true); f.o.bot.setControlState('forward',true);
    try { await until(()=>distance(start,f.o.bot.entity.position)>=10,7000); }
    finally { f.o.bot.clearControlStates(); }
    const followed=await follow; result(followed,'done','deadline_reached'); await audit(followed);
    const owner=f.o.bot.entity.position;
    await agree(f,owner,2.5); await reply('Done.');
  });
  await t.test('craftmax-drive sends an action through the same endpoint',async()=>{
    f.c.close(); await f.c.whenClosed();
    const cli=new URL('../bin/craftmax-drive.mjs',import.meta.url);
    const {fileURLToPath}=await import('node:url');
    const text='Terminal drive verified.',before=rows().length,ownerBefore=lines.length;
    const child=spawn(process.execPath,[fileURLToPath(cli),'mc.reply',f.body,JSON.stringify({text})],{stdio:['ignore','pipe','pipe']});
    let output=''; child.stdout.on('data',b=>output+=b);
    const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    assert.equal(exit,0,output);
    const response=JSON.parse(output);
    result(response,'done','shown'); await audit(response,before);
    // The product gate may replace arbitrary CLI prose with a reviewed answer;
    // only the real receipt says what was displayed. Require a fresh, exact
    // owner line, not the request, an older message or a substring match.
    say('cli-receipt',response);
    await until(()=>ownerSawShown(lines.slice(ownerBefore),response,f.data.name));
    await blockViews(f,top,'minecraft:dirt'); await handViews(f,null);
  });
  assert.deepEqual(f.c.violations,[]);
});
