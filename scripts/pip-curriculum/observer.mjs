#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { attachSnapshot as attachCogletSnapshot, consumeSSE, readJSONL } from './vendor/coglet/observer.mjs';
import { timestamp } from './vendor/coglet/scorecard.mjs';
import { readFile, readdir, mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluateEpisode, scorecardMarkdown } from './scorecard.mjs';
export { consumeSSE };
export { evaluateFactory, factoryState, leaksTicketId } from './factory.mjs';
export { evaluateEpisode, scorecardMarkdown } from './scorecard.mjs';

export function attachSnapshot(episode, snapshot) {
  attachCogletSnapshot(episode, snapshot);
  const session = snapshot.server_session ?? '';
  if (snapshot.native) episode.events.push({type:'native.context', data:snapshot.native, server_session:session});
  const within = event => timestamp(event.time ?? event.at) >= timestamp(episode.startedAt);
  episode.events.push(...(snapshot.errors ?? []).filter(within).map(event => ({...event, server_session:session})));
  episode.events.push(...(snapshot.chat ?? []).filter(within).map((data, i) => ({
    id:`snapshot-chat:${data.id ?? i}`, type:'chat.message', data, server_session:session
  })));
}

export async function readUsage(dir) {
  if (!dir) return [];
  const rows=[];
  for (const name of (await readdir(dir)).sort().filter(n=>/^llm-usage-.*\.jsonl$/.test(n))) {
    for (const row of await readJSONL(join(dir, name), {allowPartial:true})) rows.push(row);
  }
  return rows.sort((a,b)=>timestamp(a.timestamp)-timestamp(b.timestamp));
}

export async function writeScorecard(episode, out) {
  await mkdir(out,{recursive:true,mode:0o700});
  const card=evaluateEpisode(episode);
  for (const [name,content] of [['episode.json',JSON.stringify(episode,null,2)+'\n'],['scorecard.json',JSON.stringify(card,null,2)+'\n'],['scorecard.md',scorecardMarkdown(card)]]) {
    const path=join(out,name), temp=path+'.'+randomUUID()+'.next';
    await writeFile(temp,content,{mode:0o600,flag:'wx'});
    await rename(temp,path);
  }
  return card;
}

export async function observeLive({url, durationMs=60000, intervalMs=5000, signal, id, level, usageDir, captures=[], out, inspect, now=Date.now}) {
  const controller=new AbortController(), stop=()=>controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  if (signal?.aborted) stop();
  const timer=setTimeout(stop,durationMs);
  const episode={version:1,id:id ?? `pip-${now()}`,level:level ?? null,startedAt:now(),events:[],usage:[],captures,observerErrors:[]};
  let session = '', publishing;
  const interval = out && setInterval(() => {
    if (publishing) return;
    const partial = {...episode, endedAt:now(), events:[...episode.events], observerErrors:[...episode.observerErrors]};
    publishing = readUsage(usageDir)
      .then(usage => writeScorecard({...partial,usage},out))
      .catch(error => { episode.observerErrors.push(error.message); })
      .finally(() => { publishing = undefined; });
  },intervalMs);
  try {
    const response=await fetch(new URL('/api/stream',url),{signal:controller.signal,redirect:'error'});
    if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) throw Error(`stream HTTP ${response.status}: expected text/event-stream`);
    await consumeSSE(response.body,async(type,data)=>{
      if (type==='snapshot') {
        if (episode.initial) episode.observerErrors.push('second stream snapshot: possible coverage gap');
        session=data.server_session ?? '';attachSnapshot(episode,data);
      }
      else if (type==='coglet.state') {
        const payload = data?.data ?? data;
        for (const c of payload?.coglets ?? []) episode.events.push({type:'coglet.status',data:c,server_session:session});
      }
      else {
        const envelope = typeof data?.type === 'string' ? data : {type,data};
        episode.events.push({...envelope,server_session:session});
      }
      if (episode.events.length > 100000) throw Error('event budget exceeded');
    });
    if (!controller.signal.aborted) episode.observerErrors.push('stream closed before observation ended; coverage gap');
  } catch(error) { if (!controller.signal.aborted) episode.observerErrors.push(error.message); }
  finally {
    clearTimeout(timer);clearInterval(interval);signal?.removeEventListener('abort',stop);
    episode.endedAt=now();
  }
  // Audit after the stream interval, avoiding concurrent UI snapshots corrupting duration accounting.
  if (inspect) {
    try { episode.ui=await inspect(url); }
    catch(error) { episode.observerErrors.push(`UI audit: ${error.message}`); }
  }
  try { episode.usage=await readUsage(usageDir); } catch(error) { episode.observerErrors.push(`usage: ${error.message}`); }
  // A periodic write may still be in flight. Settle it before the final atomic files.
  await publishing;
  if (signal?.aborted) episode.observerErrors.push('observation cancelled');
  const card=out?await writeScorecard(episode,out):evaluateEpisode(episode);
  return {episode,card};
}

export async function main(args=process.argv.slice(2)) {
  const opts={};
  for (let i=0;i<args.length;i++) {
    if (args[i]==='--help') { console.log('observer.mjs (--episode recorded.json | --url http://127.0.0.1:25800) [--out dir] [--duration-s 60] [--interval-s 5] [--usage-dir .craftmax] [--id ID] [--level LEVEL] [--captures captures.json]');return; }
    if (!['--episode','--url','--out','--duration-s','--interval-s','--usage-dir','--id','--level','--captures','--runner-events'].includes(args[i]) || !args[i+1] || args[i+1].startsWith('--')) throw Error(`invalid argument: ${args[i]}`);
    opts[args[i].slice(2)]=args[++i];
  }
  if (!!opts.episode===!!opts.url) throw Error('choose exactly one of --episode or --url');
  const out=resolve(opts.out ?? 'pip-scorecard'); let card;
  if (opts.episode) {
    const episode=JSON.parse(await readFile(opts.episode,'utf8'));
    if (opts['usage-dir']) episode.usage=await readUsage(opts['usage-dir']);
    if (opts['runner-events']) {
      episode.events.push(...(await readJSONL(opts['runner-events'])).filter(e => e.episode === episode.id && timestamp(e.at) >= timestamp(episode.startedAt) && timestamp(e.at) <= timestamp(episode.endedAt)));
      episode.events.sort((a,b) => timestamp(a.at ?? a.time) - timestamp(b.at ?? b.time));
    }
    card=await writeScorecard(episode,out);
  } else {
    const durationMs=Number(opts['duration-s'] ?? 60)*1000, intervalMs=Number(opts['interval-s'] ?? 5)*1000;
    if (![durationMs,intervalMs].every(v=>Number.isFinite(v)&&v>0)) throw Error('duration and interval must be positive');
    const {inspectUI}=await import('./ui-observer.mjs');
    const signal=new AbortController(); const stop=()=>signal.abort();
    process.once('SIGINT',stop);process.once('SIGTERM',stop);
    try {
      ({card}=await observeLive({url:opts.url,durationMs,intervalMs,out,id:opts.id,level:opts.level,usageDir:opts['usage-dir'],
        captures:opts.captures?JSON.parse(await readFile(opts.captures,'utf8')):[],signal:signal.signal,inspect:inspectUI}));
    } finally { process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop); }
  }
  console.log(`${card.status}: ${join(out,'scorecard.json')}`);
  process.exitCode=card.passed?0:card.status==='fail'?1:2;
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(error=>{console.error(error.message);process.exitCode=1;});
