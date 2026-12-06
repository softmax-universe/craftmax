import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {appendFileSync,writeFileSync} from 'node:fs';
import {ReferenceAdapter} from '../../../../ops/aide-scale/reference.mjs';
import {Rcon} from '../../../../driver/src/rcon.mjs';
import {Connector} from '../../../../driver/src/client.mjs';
import {PlayerOwner} from '../../../../evals/owner/player.mjs';
const out=process.argv[2],count=Number(process.argv[3]??300),adapter=new ReferenceAdapter();
const rows=[],samples=[],stages=[],started=performance.now(),hist=monitorEventLoopDelay({resolution:20});hist.enable();
let phase='setup',status='complete',error,frameCounts={},attached=false;
function record(row){rows.push(row);appendFileSync(out+'.jsonl',JSON.stringify(row)+'\n');}
function wrap(proto,name,label){const orig=proto[name];proto[name]=async function(...args){const at=performance.now(),p=phase;let outcome='ok';try{return await orig.apply(this,args);}catch(e){outcome=String(e);throw e;}finally{record({phase:p,op:label(args),mapped:adapter.mapping.length,at,ms:performance.now()-at,outcome});}};}
wrap(Rcon.prototype,'run',args=>'rcon.'+args[0].split(' ')[0]);
wrap(Connector.prototype,'act',args=>'wire.'+args[0]);
wrap(PlayerOwner.prototype,'logOn',()=> 'owner.logOn');
wrap(PlayerOwner.prototype,'logOff',()=> 'owner.logOff');
wrap(ReferenceAdapter.prototype,'open',()=> 'fixture.open');
wrap(ReferenceAdapter.prototype,'instruction',()=> 'fixture.instruction');
wrap(ReferenceAdapter.prototype,'close',()=> 'fixture.close');
const sample=()=>{
 if(adapter.c?.ws&&!attached){attached=true;adapter.c.ws.on('message',raw=>{try{const m=JSON.parse(String(raw));const key=m.method??'response';frameCounts[key]=(frameCounts[key]??0)+1;}catch{}});}
 const r={phase,at:performance.now(),mapped:adapter.mapping.length,owners:adapter.owners.length,instructions:adapter.instructions.length,inbox:adapter.c?.inbox.length??0,cpu:process.cpuUsage(),memory:process.memoryUsage(),loopMeanMs:hist.count?hist.mean/1e6:0,loopP99Ms:hist.count?hist.percentile(99)/1e6:0,loopMaxMs:hist.max/1e6,frames:{...frameCounts}};
 hist.reset();samples.push(r);appendFileSync(out+'.samples.jsonl',JSON.stringify(r)+'\n');console.log(JSON.stringify(r));
};const interval=setInterval(sample,10000);
async function bounded(name,ms,fn){const ac=new AbortController(),at=performance.now();let timer;const row={name,at,budgetMs:ms};stages.push(row);try{return await Promise.race([fn(ac.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{const e=new Error(name+' exceeded '+ms+'ms diagnostic deadline');ac.abort(e);adapter.stop();reject(e);},ms);})]);}catch(e){row.error=String(e);throw e;}finally{clearTimeout(timer);row.ms=performance.now()-at;}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{status='failed';error='operator '+sig;adapter.stop();});
try{
 await bounded('setup',1200000,signal=>adapter.open(count,{signal}));
 phase='idle';await sleep(10000);
 phase='admission';const due=performance.now(),active=new Set(),all=[];let firstError;
 for(let i=0;i<count;i++){
  await sleep(Math.max(0,due+i*200-performance.now()));
  if(firstError)throw firstError;
  while(active.size>=8)await Promise.race(active);
  const p=bounded('prepare-'+i,30000,signal=>adapter.instruction(i,'profile',0,{signal}));active.add(p);all.push(p);p.then(()=>active.delete(p),e=>{active.delete(p);firstError??=e;});
 }
 await Promise.all(all);
}catch(e){status='failed';error=String(e);process.exitCode=1;}
finally{
 phase='teardown';try{await bounded('teardown',30000,signal=>adapter.close({signal}));}catch(e){status='failed';error??=String(e);process.exitCode=1;}finally{adapter.stop();clearInterval(interval);sample();hist.disable();}
 writeFileSync(out,JSON.stringify({scope:'shared-worker fixture-only diagnostic; no AIDE, no jobs/actions or capacity verdict; 200ms instruction offers, width8',count,status,error,wallMs:performance.now()-started,stages,rows,samples,mapping:adapter.mapping,instructions:adapter.instructions},null,2));
 console.log(JSON.stringify({status,error,count,mapped:adapter.mapping.length,instructions:adapter.instructions.length,rows:rows.length,wallMs:performance.now()-started}));
}