// Private disposable loopback Paper; RCON only arranges/asserts fixtures.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {hand} from './paper-evidence.mjs';
import {Connector} from '../../connector/index.mjs';
import {CreativeBuilds} from '../../connector/creative-build.mjs';
import {previewApproval} from '../../connector/creative-preview.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {Rcon} from '../../driver/src/rcon.mjs';
import {launchPaper,ownPaperFixture,setupPaperFixture,until} from '../build-quality/paper-lifecycle.mjs';
export {until};
const root=fileURLToPath(new URL('../../',import.meta.url));
async function ports(){const servers=[];try{for(let i=0;i<3;i++){const s=createServer();servers.push(s);s.listen(0,'127.0.0.1');await once(s,'listening');}return servers.map(s=>String(s.address().port));}finally{await Promise.all(servers.map(s=>new Promise(r=>s.close(r))));}}
export async function paperFixture(t){
 for(const k of ['CRAFTMAX_CONFIG','CRAFTMAX_PROXY_URL'])assert.ok(!process.env[k],`${k} forbidden on destructive fixture`);
 const [mc,rcon,adapter]=await ports(),state=mkdtempSync(join(tmpdir(),'cb7-paper-'));
 const env={...process.env,CRAFTMAX_STATE:state,BIND:'127.0.0.1',MC_PORT:mc,RCON_PORT:rcon,ADAPTER_PORT:adapter,
  CRAFTMAX_TRANSPORT:'ws',ADAPTER_AUTH:'token',CRAFTMAX_CREATIVE_HELPER:'false',CRAFTMAX_CLAIM_RADIUS:'12',
  CRAFTMAX_MAX_HELPERS_PER_OWNER:'1',CRAFTMAX_MESH_REGISTRY:'',CRAFTMAX_MESH_SIDE:'',CRAFTMAX_MESH_PEER:'',CRAFTMAX_FIXTURE_TERRAIN:''};
 const interrupt=new AbortController(),signal=interrupt.signal,f={worldId:state,receipts:[],ids:new Set(),heard:[],lines:[],source:{x:-6,y:78,z:7}};
 f.abort=e=>interrupt.abort(e);f.close=ownPaperFixture(f);t.after(()=>f.close());
 await setupPaperFixture(async()=>{
  f.launch=launchPaper(root,env);await f.launch.ready;
  f.rcon=await Rcon.connect({host:'127.0.0.1',port:Number(rcon),password:readFileSync(join(state,'rcon.secret'),'utf8').trim(),signal});
  f.owner=await joinOwner({host:'127.0.0.1',port:Number(mc),signal});
  f.owner.bot.on('messagestr',text=>f.lines.push(text));
  await f.rcon.run('gamemode creative Owner');await f.rcon.run('gamerule doMobSpawning false');
  await f.rcon.run('gamerule randomTickSpeed 0');await f.rcon.run('fill -10 77 -10 10 77 10 stone');
  await f.rcon.run('tp Owner 0 78 0');await until(()=>Math.abs(f.owner.bot.entity.position.y-78)<0.1,signal);
  await chat(f,'/helper claim','claimed');await f.rcon.run('tp Owner 6.5 78 6.5');
  await until(()=>Math.abs(f.owner.bot.entity.position.x-6.5)<0.1,signal);
  f.connector=new Connector({servers:[{id:'cb7-owned',url:`ws://127.0.0.1:${adapter}`,token:readFileSync(join(state,'adapter.token'),'utf8').trim()}],minIntervalMs:1,
   textSafety:{root:join(state,'text-safety'),context:()=>({owner:f.ownerId,available:true,policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}})},
   log:r=>{if(r.direction==='to_adapter'&&r.message?.method?.startsWith('mc.'))f.ids.add(r.message.id);
    if(r.direction==='to_runtime'&&f.ids.has(r.message?.id)&&r.message.result)f.receipts.push(structuredClone(r.message));}});
  f.connector.on('notification',({message:m})=>{
   if(m.method==='body.appeared'){f.body=m.params.body;f.ownerId=m.params.data.owner.player;}
   if(m.method==='mc.heard'&&m.params.body===f.body&&m.params.data.player===f.ownerId)f.heard.push(m.params.data.text);
  });
  f.connector.start();await until(()=>[...f.connector.servers.values()].some(s=>s.ready),signal);
  await chat(f,'/helper spawn Pip','spawned');await until(()=>f.body&&f.connector.routes.has(f.body),signal);
  await f.owner.bot.waitForChunksToLoad();f.jobs=new CreativeBuilds(f.connector,previewApproval(f.connector));
 },f.close,signal);
 return f;
}
export async function chat(f,line,response){const at=f.lines.length;f.owner.bot.chat(line);await until(()=>f.lines.slice(at).some(s=>s.toLowerCase().includes(response.toLowerCase())));}
export async function act(f,op,args){await new Promise(r=>setTimeout(r,125));const r=await f.connector.act(op,f.body,args);assert.equal(r.source,'adapter',JSON.stringify(r));return r;}
export async function preview(f,args){const r=await act(f,'mc.preview',args);assert.equal(r.result.status,'done',JSON.stringify(r));return r.result.evidence.preview;}
export async function scan(f){
 const blocks=[];
 // A complete fixed plot plus support layer, wider/taller than every design.
 for(let y=77;y<=86;y++)for(let z=-5;z<=5;z++)for(let x=-5;x<=5;x++){
  const b=f.owner.bot.blockAt(new f.owner.bot.entity.position.constructor(x,y,z));assert.ok(b,`loaded ${x},${y},${z}`);
  const cell={x,y,z,block:`minecraft:${b.name}`};blocks.push(cell);f.save?.('client-block',cell);
 }
 for(const p of blocks)assert.match(await f.rcon.run(`execute if block ${p.x} ${p.y} ${p.z} ${p.block}`),/Test passed/,`server/client ${JSON.stringify(p)}`);
 f.save?.('plot-scan',blocks);return blocks;
}
export async function sourceSlots(f){
 const rows=[];
 for(let slot=0;slot<27;slot++){
  const text=await f.rcon.run(`data get block -6 78 7 Items[{Slot:${slot}b}]`);
  if(/Found no elements|No elements/.test(text))continue;
  const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);rows.push({slot,item,count});
 }
 // Independent owner container packets corroborate each server slot.
 await f.rcon.run('tp Owner -6 78 5');await until(()=>Math.abs(f.owner.bot.entity.position.z-5.5)<0.6);
 const at=new f.owner.bot.entity.position.constructor(-6,78,7);
 await until(()=>f.owner.bot.blockAt(at)?.name==='chest');const win=await f.owner.bot.openContainer(f.owner.bot.blockAt(at));
 try{await until(()=>JSON.stringify(win.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot))===JSON.stringify(rows));}
 finally{await win.close();await f.rcon.run('tp Owner 6.5 78 6.5');await until(()=>Math.abs(f.owner.bot.entity.position.x-6.5)<0.1);}
 return rows;
}
export async function stock(f){
 const rows=await sourceSlots(f),totals={};for(const r of rows)totals[r.item]=(totals[r.item]??0)+r.count;
 const inv=await act(f,'mc.query',{what:'inventory'});assert.equal(inv.result.status,'done');
 const physical=await hand(f,until);
 assert.deepEqual(inv.result.evidence.inventory,physical,'adapter inventory must agree with server hand and owner equipment');
 for(const i of physical)totals[i.item]=(totals[i.item]??0)+i.count;
 assert.match(await f.rcon.run('execute if entity @e[type=item]'),/Test failed/,'no unaccounted item entities');
 const result={rows,inventory:physical,totals};f.save?.('stock',result);return result;
}
