import {availableParallelism, cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {FakeOwner,FakeAdapter} from './owner/fake.mjs';
import {PERSONAS,personaScript} from './personas.mjs';
import {runScript} from './runner.mjs';

export async function runLoad({owners=1000,minutes=60,minuteMs=10}={}) {
  for(const n of [owners,minutes,minuteMs]) if(!Number.isSafeInteger(n)||n<1)throw new Error('positive integer load parameters required');
  const baseline=process.memoryUsage(), cpu=process.cpuUsage(), start=performance.now();
  let peakRss=baseline.rss,peakHeap=baseline.heapUsed,completed=0;
  const adapter=new FakeAdapter(),names=Object.keys(PERSONAS);
  const clients=Array.from({length:owners},(_,i)=>new FakeOwner(adapter,`owner-${i}`,PERSONAS[names[i%names.length]]));
  await Promise.all(clients.map(c=>c.logOn()));
  // One shared compressed scheduler, not 1,000 timers. Every tick represents one minute.
  // One instruction per owner per minute (spammer's successive lines cycle over minutes).
  for(let tick=0;tick<minutes;tick++) {
    const due=start+(tick+1)*minuteMs;
    await sleep(Math.max(0,due-performance.now()));
    await Promise.all(clients.map(async(c,i)=>{
      const script=personaScript(names[i%names.length]);
      const line=script.steps[1+tick%(script.steps.length-1)];
      await runScript(c,{steps:[line]}); completed++;
    }));
    const m=process.memoryUsage();peakRss=Math.max(peakRss,m.rss);peakHeap=Math.max(peakHeap,m.heapUsed);
  }
  await Promise.all(clients.map(c=>c.logOff()));
  const cpuUsed=process.cpuUsage(cpu),wallMs=performance.now()-start;
  return {owners,simulatedMinutes:minutes,instructionsPerOwnerPerMinute:1,completed,
    expected:owners*minutes,minuteMs,wallMs,cpuUserMs:cpuUsed.user/1000,cpuSystemMs:cpuUsed.system/1000,
    cpuPercentOneCore:(cpuUsed.user+cpuUsed.system)/1000/wallMs*100,
    baselineRssBytes:baseline.rss,peakRssBytes:peakRss,peakHeapBytes:peakHeap,
    logicalCpus:cpus().length,availableParallelism:availableParallelism(),node:process.version,
    emittedEvents:adapter.seq,retainedEvents:adapter.events.length,scope:'JSON-boundary fake, no Minecraft/network/mind throughput claim'};
}
if (process.argv[1]===new URL(import.meta.url).pathname) {
  const result=await runLoad(); console.log(JSON.stringify(result,null,2));
  if(result.completed!==result.expected)process.exitCode=1;
}
