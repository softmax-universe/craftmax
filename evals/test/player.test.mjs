import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PlayerOwner} from '../owner/player.mjs';
import {Rcon} from 'craftmax-driver/src/rcon.mjs';
import {runScript,scriptFromYaml} from '../runner.mjs';

test('T-SIM-owner: real Paper player verbs (helper UI awaits slices 3-5/menu-ops)',
  {skip:process.env.CRAFTMAX_REAL_OWNER!=='1',timeout:180000},async t=>{
  const connection={host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665)};
  const owner=new PlayerOwner({...connection,username:'EvalOwner'}),observer=new PlayerOwner({...connection,username:'Observer'});
  const rcon=await Rcon.connect({host:connection.host,port:Number(process.env.RCON_PORT??25675),password:process.env.RCON_PASSWORD});
  t.after(async()=>{await Promise.all([owner.logOff(),observer.logOff()]);rcon.close();});
  const wait=async(expect,observe={})=>runScript(owner,{timeoutMs:10000,steps:[{expect,observe}]});
  async function fixture(){
    await rcon.run('fill -2 77 -2 3 80 6 air');
    await rcon.run('fill -2 76 -2 3 76 6 stone');
    await rcon.run('setblock 1 77 1 chest');
    await rcon.run('tp EvalOwner 0.5 77 0.5');
    await rcon.run('clear EvalOwner'); await rcon.run('give EvalOwner stick 1'); await rcon.run('give EvalOwner dirt 64');
    await wait({inventory:[{name:'dirt',count:64},{name:'stick',count:1}],blocks:{'1,77,1':'chest'}},{blocks:[{x:1,y:77,z:1}]});
  }
  await t.test('logOn',async()=>{await owner.logOn();await observer.logOn();assert.equal((await owner.observe()).online,true);});
  await fixture();
  await t.test('say reaches a second real client',async()=>{
    const bot=observer.bot;
    const heard=new Promise(resolve=>{const fn=(name,line)=>{if(name==='EvalOwner'&&line==='Pip, hello.') {bot.removeListener('chat',fn);resolve();}};bot.on('chat',fn);});
    await owner.say({text:'Pip, hello.'});await heard;
  });
  await t.test('whisper observation reaches only the recipient',async()=>{
    await owner.whisper({to:'Observer',text:'Only you.'});
    await runScript(observer,{steps:[{expect:{whispers:[{from:'EvalOwner',text:'Only you.'}]}}]});
    assert.deepEqual((await owner.observe()).whispers,[]);
    await observer.whisper({to:'EvalOwner',text:'Reply seen.'});
    await wait({whispers:[{from:'Observer',text:'Reply seen.'}]});
  });
  await t.test('lookAt sets real client rotation',async()=>{
    await owner.lookAt({x:0.5,y:76,z:0.5}); assert.ok(owner.bot.entity.pitch < -1);
  });
  await t.test('markRegion equips a stick and interacts with two corners',async()=>{
    await owner.markRegion({from:{x:0,y:76,z:0},to:{x:1,y:76,z:0}});
    assert.equal(owner.bot.heldItem.name,'stick');
    assert.deepEqual((await owner.observe()).region,{from:{x:0,y:76,z:0},to:{x:1,y:76,z:0}});
  });
  await t.test('stock transfers real player inventory to a chest, confirmed by RCON',async()=>{
    await owner.stock({at:{x:1,y:77,z:1},item:'dirt',count:8});
    await wait({inventory:[{name:'dirt',count:56},{name:'stick',count:1}]});
    // Client inventory clicks are optimistic; RCON is a separate connection and
    // can overtake their processing on Paper. Require bounded server evidence,
    // not a fixed sleep or the client's locally predicted inventory alone.
    await runScript({observe:async()=>{
      const contents=await rcon.run('data get block 1 77 1 Items');
      return {stocked:/minecraft:dirt/.test(contents)&&/count: 8\b/.test(contents)};
    }},{timeoutMs:10000,steps:[{expect:{stocked:true}}]});
  });
  await t.test('walkTo moves through the real protocol, not teleport',async()=>{
    await runScript(owner,{steps:[{do:'walkTo',args:{x:0.5,y:77,z:4.5},timeoutMs:10000}]});
    assert.ok(Math.abs(owner.bot.entity.position.z-4.5)<=0.6);
    const serverPos=await rcon.run('data get entity EvalOwner Pos');
    const coords=serverPos.slice(serverPos.indexOf('[')+1,-1).split(',').map(Number.parseFloat);
    assert.ok(Math.hypot(coords[0]-0.5,coords[2]-4.5)<=0.7,serverPos);
  });
  await t.test('logOff and logOn reconnect the same account',async()=>{
    await owner.logOff();assert.equal((await owner.observe()).online,false);
    await owner.logOn();assert.equal((await owner.observe()).online,true);
  });
  await t.test('same YAML as fake runs on Paper',async()=>{
    await fixture();
    const script=scriptFromYaml(await readFile(new URL('../scripts/owner-verbs.yaml',import.meta.url),'utf8'));
    assert.equal((await runScript(owner,script)).length,9);
  });
});
