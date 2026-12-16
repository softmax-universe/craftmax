#!/usr/bin/env node
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {TASKS,arenaCommands,checkTask} from './tasks.mjs';
import {secretFilter,parseUploads,writeArtifacts,uploadArtifacts} from './artifacts.mjs';
import {startOfflineInvite} from './invite.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function runTutorial({outDir=resolve('evals/out/cogent-tutorial'),env=process.env,
  fixtureFactory, cogentFactory, speechOnly=false,checkWaitMs=2000}={}) {
  const redact=secretFilter(env), uploads=parseUploads(env.EVAL_UPLOADS);
  const recording=[{version:1,kind:'header',format:'craftmax-tutorial-world-v1',mode:'recorded-actions',physical:!fixtureFactory}];
  const events=[];
  const record=(kind,data)=>recording.push({at:new Date().toISOString(),kind,...data});
  const results={suite:'tutorial',mode:'offline-recorded',error:null,tasks:[]};
  let fixture,cogent;
  const controller=new AbortController();
  const abort=()=>controller.abort(new Error('tutorial stopped'));
  process.once('SIGTERM',abort); process.once('SIGINT',abort);
  try {
    fixture=await (fixtureFactory ?? (await import('./fixture.mjs')).startFixture)({record});
    for (const command of arenaCommands()) {
      const reply=await fixture.command(command);
      if (/^(?:Unknown|Incorrect|Error|Test failed)/i.test(reply)) throw new Error('fixture setup refused');
    }
    const flat=await fixture.command('execute if block 0 77 0 minecraft:stone');
    if (!/^Test passed/.test(flat)) throw new Error('reference flat fixture absent');
    cogent=await startOfflineInvite({
      cogentFactory:cogentFactory ?? (await import('./recorded-cogent.mjs')).recordedCogent,
      cogentOptions:{host:fixture.host,port:fixture.port,signal:controller.signal,record,speechOnly},record
    });
    // One invited session spans all four instructions; stop only at teardown.
    for (const task of TASKS) {
      controller.signal.throwIfAborted();
      const started_at=new Date().toISOString();
      record('task_start',{task:task.id,instruction:task.instruction});
      let timer;
      const deadline=Date.now()+task.seconds*1000;
      try {
        await Promise.race([
          cogent.act(task),
          new Promise((_,reject)=>{timer=setTimeout(()=>{abort();reject(new Error('recorded action deadline'));},task.seconds*1000);})
        ]);
        clearTimeout(timer);
        let reading;
        const until=Math.min(deadline,Date.now()+checkWaitMs);
        do {
          reading=await checkTask(task.id,fixture.command);
          record('check',{task:task.id,...reading});
          if (reading.pass || Date.now()>=until) break;
          await sleep(100);
        } while (!controller.signal.aborted);
        results.tasks.push({id:task.id,status:reading.pass?'passed':'failed',started_at,ended_at:new Date().toISOString(),detail:reading.detail,metrics:reading.metrics});
      } catch (error) {
        results.tasks.push({id:task.id,status:'error',started_at,ended_at:new Date().toISOString(),detail:redact(error.message)});
        throw error;
      } finally {clearTimeout(timer);}
      events.push({kind:'task_end',...results.tasks.at(-1)});
    }
  } catch (error) {results.error=redact(error.message);}
  finally {
    controller.abort();
    try {await cogent?.stop();} catch {results.error ??='cogent teardown failed';}
    try {await fixture?.stop();} catch {results.error ??='fixture teardown failed';}
    process.removeListener('SIGTERM',abort); process.removeListener('SIGINT',abort);
  }
  for (const task of TASKS) if (!results.tasks.some(row=>row.id===task.id))
    results.tasks.push({id:task.id,status:'skipped',started_at:null,ended_at:null,detail:'suite stopped before task'});
  await writeArtifacts(outDir,{results,events,recording},redact);
  await uploadArtifacts(outDir,uploads,redact);
  return results;
}
if (import.meta.url===pathToFileURL(process.argv[1] ?? '').href) {
  const args=process.argv.slice(2);
  if (args.some(a=>!['--offline','--speech-only'].includes(a)) || !args.includes('--offline')) {
    console.error('usage: node evals/cogent-tutorial/run.mjs --offline [--speech-only]');process.exitCode=2;
  } else {
    try {
      const results=await runTutorial({speechOnly:args.includes('--speech-only'),outDir:process.env.EVAL_WORK_DIR ?? resolve('evals/out/cogent-tutorial')});
      for (const task of results.tasks) console.log(`${task.id}: ${task.status} (${task.detail})`);
      if (results.error) console.error(secretFilter()(results.error));
      process.exitCode=results.error || results.tasks.some(t=>t.status!=='passed')?1:0;
    } catch {console.error('tutorial configuration or artifact upload failed');process.exitCode=1;}
  }
}
