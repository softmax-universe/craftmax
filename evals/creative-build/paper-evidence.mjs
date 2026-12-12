// Incremental evidence survives assertion/scan failures; no inferred success.
import assert from 'node:assert/strict';
import {mkdirSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
export function journal(name){
 const out=process.env.CRAFTMAX_CB7_OUT??'evals/out/cb7';mkdirSync(out,{recursive:true});
 const path=join(out,`${name}-${Date.now()}.jsonl`);
 return (kind,data)=>appendFileSync(path,JSON.stringify({time:new Date().toISOString(),kind,data})+'\n');
}
export function observe(f,save){
 f.save=save;const run=f.rcon.run.bind(f.rcon);
 f.rcon.run=async command=>{try{const raw=await run(command);save('rcon',{command,raw});return raw;}catch(e){save('rcon-error',{command,error:String(e)});throw e;}};
}
export function pages(f,job){
 const cells=[];let cursor=0;
 do{const page=f.jobs.status({body:f.body,job_id:job.job_id,cursor});f.save?.('cell-page',page);cells.push(...page.cells);cursor=page.next_cursor;}while(cursor!==null&&cursor!==undefined);
 return cells;
}
export async function hand(f,until){
 assert.equal(f.connector.routes.get(f.body)?.capabilities.inventory_stacks,1,'owned Allay must have exactly one physical stack');
 await until(()=>f.owner.entities('allay').length===1);
 const entity=f.owner.entities('allay')[0],uuid=entity.uuid;
 assert.match(uuid,/^[a-f0-9-]{36}$/i);
 const raw=await f.rcon.run(`data get entity ${uuid} equipment.mainhand.id`);
 let held=null;
 if(!/Found no elements matching/.test(raw)){
  const item=raw.match(/has the following entity data: "([a-z0-9_:./-]+)"$/)?.[1];assert.ok(item,raw);
  const countRaw=await f.rcon.run(`data get entity ${uuid} equipment.mainhand.count`);
  const count=Number(countRaw.match(/has the following entity data: (\d+)$/)?.[1]);
  assert.ok(Number.isInteger(count)&&count>0&&count<=64,countRaw);held={item,count};
 }
 const heldAtRead=held;
 await until(()=>{const i=f.owner.entityByUuid(uuid)?.equipment?.[0];return heldAtRead?i?.name===heldAtRead.item.slice(10)&&i.count===heldAtRead.count:!i;});
 const equipment=f.owner.entityByUuid(uuid)?.equipment?.[0];
 const result={uuid,raw,held,equipment:equipment?{item:`minecraft:${equipment.name}`,count:equipment.count}:null};
 f.save?.('helper-hand',result);return held?[held]:[];
}
