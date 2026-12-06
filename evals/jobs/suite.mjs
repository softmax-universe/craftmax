import { performance } from 'node:perf_hooks';
import { scoreTask, deterministic, validateCorpus } from './score.mjs';
export async function runSuite({corpus,host,repeats=1,concurrency=host.capacity??1,persist=async()=>{}}) {
  validateCorpus(corpus);
  if(!Number.isInteger(repeats)||repeats<1||repeats>10)throw new Error('repeats must be 1..10');
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>4||concurrency>(host.capacity??1))throw Error('concurrency exceeds host capacity (1..4)');
  const started=performance.now();
  const report={version:1,scope:'saved-job-scenes; Part of #66',adapter:'reference-paper',model:'recorded-replies',
    repeats,tasks:[],passed:false,wallMs:0,scheduling:{limit:concurrency,maxActive:0,active:0,started:0,completed:0}};
  let cursor=0,failure,writeTail=Promise.resolve();
  // Snapshot before queuing: never race atomic-file renames or persist a moving object.
  const save=()=>{
    report.wallMs=performance.now()-started;
    const snapshot=structuredClone(report);
    const write=writeTail.then(()=>persist(snapshot));
    writeTail=write.catch(error=>{failure??=error;report.error=String(error.message);});
    return write;
  };
  const rows=corpus.tasks.map(task=>({id:task.id,runs:[],deterministic:false}));
  let exclusiveActive=false;const waiting=new Set();
  const wake=()=>{for(const done of waiting)done();waiting.clear();};
  async function acquire(){
    while(!failure&&cursor<corpus.tasks.length){
      const exclusive=host.exclusive?.(corpus.tasks[cursor])??false;
      if(!exclusiveActive&&(!exclusive||report.scheduling.active===0)){
        exclusiveActive=exclusive;report.scheduling.active++;
        return {index:cursor++,exclusive};
      }
      await new Promise(done=>waiting.add(done));
    }
    return null;
  }
  async function worker(slot){
    for(;;){
      const lease=await acquire();if(!lease)return;
      const {index,exclusive}=lease,task=corpus.tasks[index],row=rows[index];
      report.tasks.push(row);
      report.scheduling.started++;
      report.scheduling.maxActive=Math.max(report.scheduling.maxActive,report.scheduling.active);
      try{
        for(let repeat=0;repeat<repeats&&!failure;repeat++){
          try{
            const observation=await host.run(structuredClone(task),{slot,repeat});
            row.runs.push({repeat,score:scoreTask(task,observation),observation});
          }catch(error){row.runs.push({repeat,error:String(error.message)});throw error;}
          await save();
        }
        row.deterministic=row.runs.length===repeats&&deterministic(row.runs);
      }catch(error){failure??=error;report.error=String(error.message);}
      finally{report.scheduling.active--;report.scheduling.completed++;if(exclusive)exclusiveActive=false;wake();}
    }
  }
  // Drain all admitted work even after a failure; cleanup cannot race live jobs.
  await Promise.all(Array.from({length:concurrency},(_,slot)=>worker(slot)));
  await writeTail;
  report.tasks.sort((a,b)=>rows.indexOf(a)-rows.indexOf(b));
  report.passed=!failure&&report.tasks.length===corpus.tasks.length&&report.tasks.every(t=>t.deterministic&&t.runs.every(r=>r.score?.passed));
  try{await save();}catch(error){report.passed=false;report.error=String(error.message);}
  return report;
}