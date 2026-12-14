// Five cumulative haul legs. No per-task world, hand or reducer initialization.
import assert from 'node:assert/strict';
const item='minecraft:dirt';
const slots=count=>count?[{slot:0,item,count}]:[];
const chestA={x:-6,y:78,z:0},chestB={x:6,y:78,z:0};
export const noResetTasks=[
  ['gather',chestA,chestB,8,24,8],
  ['deliver',chestA,chestB,8,16,16],
  ['redistribute',chestB,chestA,4,20,12],
  ['expand-stock',chestA,chestB,12,8,24],
  ['restock',chestB,chestA,8,16,16],
].map(([id,from,to,count,a,b])=>({id,job:{kind:'haul',params:{from,to,item,count}},expected:{a:slots(a),b:slots(b),hand:[],status:'done',moved:count}}));
export const noResetInitial={a:slots(32),b:[],hand:[]};
const equal=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}};
const metric=n=>n===null||Number.isSafeInteger(n)&&n>=0;
export function hygieneDelta(before,after){
  for(const s of [before,after]){
    assert.ok(s&&Array.isArray(s.entities)&&s.entities.every(x=>typeof x==='string')&&new Set(s.entities).size===s.entities.length,'invalid entity census');
    for(const k of ['reservations','promptTokens','memoryTokens'])assert.ok(metric(s[k]),`invalid hygiene ${k}`);
  }
  const added=after.entities.filter(id=>!before.entities.includes(id));
  const missing=before.entities.filter(id=>!after.entities.includes(id));
  return {orphanedEntities:added,missingEntities:missing,
    leakedReservations:before.reservations===null||after.reservations===null?null:Math.max(0,after.reservations-before.reservations),
    promptTokenGrowth:before.promptTokens===null||after.promptTokens===null?null:after.promptTokens-before.promptTokens,
    memoryTokenGrowth:before.memoryTokens===null||after.memoryTokens===null?null:after.memoryTokens-before.memoryTokens,
    passed:added.length===0&&missing.length===0&&(after.reservations===null||before.reservations!==null&&after.reservations<=before.reservations)};
}
export async function runNoReset({openHost,persist=async()=>{}}){
  const started=performance.now();
  const report={version:1,scope:'no-reset five-leg haul fixture; not production or live-model proof',requested:5,
    tasks:[],passed:false,passRate:0,wallMs:0};
  let host,baseline;
  const save=async()=>{report.wallMs=performance.now()-started;report.passRate=report.tasks.filter(t=>t.passed).length/5;await persist(structuredClone(report));};
  try{
    host=await openHost();report.adapter=host.adapter;report.model='none';
    baseline=structuredClone(await host.hygiene());report.baseline=baseline;
    // Validate baseline even when the first task fails before a second census.
    hygieneDelta(baseline,baseline);
    for(const task of noResetTasks){
      const row={id:task.id,passed:false};report.tasks.push(row);
      try{
        row.observation=await host.run(structuredClone(task));
        row.hygiene=structuredClone(await host.hygiene());
        row.carryOver=hygieneDelta(baseline,row.hygiene);
        row.taskPassed=equal(row.observation,task.expected);
        row.passed=row.taskPassed&&row.carryOver.passed;
      }catch(error){row.error=String(error.message);throw error;}
      await save();
    }
    report.passed=report.tasks.length===5&&report.tasks.every(t=>t.passed);
  }catch(error){report.error=String(error.message);}
  finally{
    try{await host?.close();}catch(error){report.passed=false;report.cleanupError=String(error.message);}
  }
  try{await save();}catch(error){report.passed=false;report.error=`persistence: ${error.message}`;}
  return report;
}
