#!/usr/bin/env node
import { readFile, readdir, mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluateEpisode, scorecardMarkdown } from './scorecard.mjs';
export { evaluateEpisode, scorecardMarkdown } from './scorecard.mjs';

// Incremental UTF-8/SSE decoder: handles comments, multiline data and CRLF split across chunks.
export async function consumeSSE(body, onFrame) {
  const decoder=new TextDecoder(); let buffer='';
  const drain=async final=>{
    buffer=buffer.replace(/\r\n/g,'\n');
    let boundary;
    while ((boundary=buffer.indexOf('\n\n'))>=0) {
      const frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);
      const data=frame.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n');
      const type=frame.split('\n').find(l=>l.startsWith('event:'))?.slice(6).trim() ?? 'message';
      if (data) await onFrame(type,JSON.parse(data));
    }
    if (final && buffer.trim() && !buffer.trim().startsWith(':')) throw Error('truncated SSE frame');
  };
  for await (const chunk of body) { buffer+=decoder.decode(chunk,{stream:true});await drain(false); }
  buffer+=decoder.decode();await drain(true);
}

export function attachSnapshot(episode, snapshot) {
  episode.initial ??= snapshot;
  const session=snapshot.server_session ?? '';
  const within = e => { const stamp=e.time ?? e.at; const at=typeof stamp==='number'?stamp:Date.parse(stamp); return Number.isFinite(at) && at>=episode.startedAt; };
  episode.events.push(...(snapshot.recent_events ?? []).filter(within).map(e=>({...e,server_session:session})),
    ...(snapshot.errors ?? []).filter(within).map(e=>({...e,server_session:session})),
    ...(snapshot.chat ?? []).filter(within).map((d,i)=>({id:`snapshot-chat:${d.id ?? i}`,type:'chat.message',data:d,server_session:session})));
  // Status snapshots are projections, not event history. Preserve them for final health only.
  episode.events.push(...(snapshot.coglets ?? []).map(c=>({type:'coglet.status',data:c})));
}

export async function readUsage(dir) {
  if (!dir) return [];
  const rows=[];
  for (const name of (await readdir(dir)).sort().filter(n=>/^llm-usage-.*\.jsonl$/.test(n))) {
    const text=await readFile(join(dir,name),'utf8');
    const lines=text.split('\n');
    // An in-progress last row is not committed yet; malformed complete rows are errors.
    lines.pop();
    for (const line of lines) if (line.trim()) rows.push(JSON.parse(line));
  }
  return rows.sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
}

export async function writeScorecard(episode, out) {
  await mkdir(out,{recursive:true});
  const card=evaluateEpisode(episode);
  for (const [name,content] of [['episode.json',JSON.stringify(episode,null,2)+'\n'],['scorecard.json',JSON.stringify(card,null,2)+'\n'],['scorecard.md',scorecardMarkdown(card)]]) {
    const path=join(out,name); await writeFile(path+'.next',content,{mode:0o600});await rename(path+'.next',path);
  }
  return card;
}

export async function observeLive({url, durationMs=60000, intervalMs=5000, signal, id, level, usageDir, captures=[], out, inspect, now=Date.now}) {
  const controller=new AbortController(), stop=()=>controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  if (signal?.aborted) stop();
  const timer=setTimeout(stop,durationMs);
  const episode={version:1,id:id ?? `pip-${now()}`,level:level ?? null,startedAt:now(),events:[],usage:[],captures,observerErrors:[]};
  let session='', publishing=false;
  const publish=async()=>{
    if (publishing) return;
    publishing=true;
    try { episode.endedAt=now();episode.usage=await readUsage(usageDir);if(out) await writeScorecard(episode,out); }
    catch(error) { episode.observerErrors.push(error.message); }
    finally { publishing=false; }
  };
  const interval=setInterval(publish,intervalMs);
  try {
    const response=await fetch(new URL('/api/stream',url),{signal:controller.signal});
    if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) throw Error(`stream HTTP ${response.status}: expected text/event-stream`);
    await consumeSSE(response.body,async(type,data)=>{
      if (type==='snapshot') {
        if (episode.initial) episode.observerErrors.push('second stream snapshot: possible coverage gap');
        session=data.server_session ?? '';attachSnapshot(episode,data);
      }
      else episode.events.push({...data,type:data.type ?? type,server_session:session});
    });
    if (!controller.signal.aborted) episode.observerErrors.push('stream closed before observation ended; coverage gap');
  } catch(error) { if (!controller.signal.aborted) episode.observerErrors.push(error.message); }
  finally {
    clearTimeout(timer);clearInterval(interval);signal?.removeEventListener('abort',stop);
  }
  // Audit after the stream interval, avoiding concurrent UI snapshots corrupting duration accounting.
  episode.endedAt=now();
  if (inspect) {
    try { episode.ui=await inspect(url); }
    catch(error) { episode.observerErrors.push(`UI audit: ${error.message}`); }
  }
  try { episode.usage=await readUsage(usageDir); } catch(error) { episode.observerErrors.push(`usage: ${error.message}`); }
  // A periodic write may still be in flight. Settle it before the final atomic files.
  while (publishing) await new Promise(r=>setTimeout(r,5));
  const card=out?await writeScorecard(episode,out):evaluateEpisode(episode);
  return {episode,card};
}

export async function main(args=process.argv.slice(2)) {
  const opts={};
  for (let i=0;i<args.length;i++) {
    if (args[i]==='--help') { console.log('observer.mjs (--episode recorded.json | --url http://127.0.0.1:25800) [--out dir] [--duration-s 60] [--interval-s 5] [--usage-dir .craftmax] [--id ID] [--level LEVEL] [--captures captures.json]');return; }
    if (!['--episode','--url','--out','--duration-s','--interval-s','--usage-dir','--id','--level','--captures'].includes(args[i]) || !args[i+1] || args[i+1].startsWith('--')) throw Error(`invalid argument: ${args[i]}`);
    opts[args[i].slice(2)]=args[++i];
  }
  if (!!opts.episode===!!opts.url) throw Error('choose exactly one of --episode or --url');
  const out=resolve(opts.out ?? 'pip-scorecard'); let card;
  if (opts.episode) {
    const episode=JSON.parse(await readFile(opts.episode,'utf8'));
    if (opts['usage-dir']) episode.usage=await readUsage(opts['usage-dir']);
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
