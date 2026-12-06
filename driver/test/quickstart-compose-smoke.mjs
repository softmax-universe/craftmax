// Explicit opt-in physical proof. Owns and always removes one fresh Compose
// project/volumes; never joins an existing world or calls a live model.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {joinOwner} from '../src/owner.mjs';
import {cozyHouse} from '../../examples/quickstart-sidecar.mjs';
if(process.env.CRAFTMAX_QUICKSTART_SMOKE!=='1' || process.env.EULA!=='TRUE')throw Error('Set CRAFTMAX_QUICKSTART_SMOKE=1 EULA=TRUE for an owned disposable Compose fixture');
const repo=fileURLToPath(new URL('../../',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'quickstart-compose-'));
const project=`quickstart-${randomUUID().slice(0,8)}`;
const portServer=createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');
const port=portServer.address().port;await new Promise(r=>portServer.close(r));
const env={...process.env,EULA:'TRUE',MC_PORT:String(port),OPENAI_API_KEY:'',GOMAXPROCS:'2'};
const compose=(...args)=>execFileSync('docker',['compose','-p',project,...args],{cwd:repo,env,encoding:'utf8',timeout:900000,maxBuffer:16*1024*1024});
const rcon=cmd=>compose('exec','-T','paper','rcon-cli',cmd);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const end=performance.now()+ms;while(!await fn()){if(performance.now()>end)throw Error('physical condition timed out');await sleep(200);}}
const audit=()=>{
  compose('cp','paper:/data/plugins/CraftmaxAdapter/actions.jsonl',join(dir,'actions.jsonl'));
  return readFileSync(join(dir,'actions.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
};
const sentinel=join(repo,'minds',`quickstart-untracked-${randomUUID()}`);
let owner;const messages=[];
try {
  mkdirSync(sentinel);writeFileSync(join(sentinel,'credentials.json'),'harmless exclusion sentinel');
  compose('up','--build','-d','--wait');
  await until(()=>compose('logs','--no-color','quickstart-sidecar').includes('Quickstart ready'));
  compose('run','--rm','--no-deps','--entrypoint','node','quickstart-sidecar','-e',
    `if(require('node:fs').existsSync('/app/minds/${sentinel.split('/').at(-1)}/credentials.json'))process.exit(1)`);
  owner=await joinOwner({port,username:'Owner'});
  owner.bot.on('messagestr',s=>messages.push(s));
  rcon('fill -20 76 -20 20 77 20 stone');rcon('fill -20 78 -20 20 85 20 air');
  rcon('tp Owner 0 78 0');await until(()=>Math.abs(owner.bot.entity.position.y-78)<0.2);
  owner.bot.chat('/helper claim');await until(()=>messages.some(s=>/claim/i.test(s)));
  owner.bot.chat('/helper spawn Pip');await until(()=>messages.some(s=>s.includes('I can help with Minecraft jobs')));
  assert.match(rcon('time query daytime'),/1000/);
  assert.match(rcon('gamerule doWeatherCycle'),/false/);
  rcon('setblock -2 78 0 chest');
  rcon('data merge block -2 78 0 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:64}]}');
  const V=owner.bot.entity.position.constructor;
  await owner.bot.lookAt(new V(-1.5,78.5,0.5),true);
  await sleep(1500);owner.bot.chat('Pip, build');
  await until(()=>compose('logs','--no-color','quickstart-sidecar').includes('54 placement receipts confirmed'),120000);
  const cells=cozyHouse({x:3,y:78,z:0}),keys=new Set(cells.map(p=>`${p.x},${p.y},${p.z}`));
  for(let x=3;x<7;x++)for(let y=78;y<82;y++)for(let z=0;z<4;z++) {
    const expected=keys.has(`${x},${y},${z}`)?'oak_planks':'air';
    assert.match(rcon(`execute if block ${x} ${y} ${z} minecraft:${expected}`),/Test passed/);
  }
  assert.match(rcon('data get block -2 78 0 Items[0].count'),/10/);
  const rows=audit();assert.equal(rows.filter(r=>r.op==='mc.pickup').length,0);
  assert.equal(rows.filter(r=>r.op==='mc.place' && r.result?.code==='placed').length,54);
  console.log('PASS: fresh images/token, Paper 1.21.8 join, greet, clear day, 54 exact cells + hollow doorway, source 64→10, no pickup');
  owner.bot.chat('Pip, follow');await sleep(1000);
  rcon('tp Owner -6 78 -6');
  await until(()=>owner.entities('allay').some(e=>e.position.x < -3 && e.position.z < -3));
  owner.bot.chat('Pip, menu');await until(()=>owner.bot.currentWindow);
  // Even a protocol client sending chat with a GUI open must retire the old menu.
  owner.bot.chat('Pip, follow');await until(()=>!owner.bot.currentWindow);
  owner.bot.chat('Pip, menu');await until(()=>owner.bot.currentWindow);
  assert.ok(audit().some(r=>r.op==='mc.follow' && r.result?.status==='cancelled' && r.result.code==='stopped'),
    'opening menu must actually cancel the active follow, not just close UI');
  await owner.bot.clickWindow(26,0,0);await until(()=>!owner.bot.currentWindow);
  await sleep(500);
  console.log('PASS: real follow travel, menu cancels follow (audit), replacement Stop closes old menu, idle slot-26 Stop closes menu');
  const summary=audit().reduce((out,r)=>{const code=r.result?.code;if(code)out[code]=(out[code]??0)+1;return out;},{});
  console.log(JSON.stringify({project,physicalResults:summary}));
} catch(error) {
  console.error('Owner fixture messages:',JSON.stringify(messages));
  console.error(compose('logs','--no-color','--tail','100','paper','quickstart-sidecar'));
  throw error;
} finally {
  owner?.quit();
  try {compose('down','-v','--remove-orphans');}
  finally {rmSync(sentinel,{recursive:true,force:true});rmSync(dir,{recursive:true,force:true});}
}
