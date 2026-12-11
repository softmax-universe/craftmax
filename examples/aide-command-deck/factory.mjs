// Read-only, bounded projection of builder transcripts; never inspect provider configuration.
import {openSync,closeSync,fstatSync,readSync,readdirSync,readFileSync,statSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {builderActivity} from './activity.mjs';
import {capabilityTickets} from './factory-tickets.mjs';
const terminal = new Set(['done','completed','failed','cancelled','canceled','rejected']);
// Cache only terminal immutable projections, bounded per workspace/task.
const cache = new Map();
export function cachedBuilderDetail(root,task) {
  const key = root+'\0'+task.id;
  const stamp = JSON.stringify(task);
  const held = cache.get(key);
  if(terminal.has(task.status) && held?.stamp === stamp)return structuredClone(held.detail);
  const detail = builderDetail(root,task);
  if(terminal.has(task.status)) {
    cache.set(key,{stamp,detail});
    if(cache.size>200)cache.delete(cache.keys().next().value);
  }else cache.delete(key);
  return structuredClone(detail);
}
export async function factorySnapshot(root) {
  const tickets = capabilityTickets(root);
  const path = join(root,'data/factory/orchestrator/orchestrator.sqlite');
  if(!existsSync(path))return {tasks:tickets,goals:[]};
  const db = new DatabaseSync(path,{readOnly:true});
  try {return {
    // Local requests are distinct from builder jobs and never acquire a loop phase.
    tasks:[...tickets,...db.prepare("SELECT * FROM tasks ORDER BY (status IN ('pending','in_progress','blocked')) DESC, rowid DESC LIMIT 200").all().map(t=>cachedBuilderDetail(root,t))]
      .sort((a,b)=>Number(['pending','in_progress','blocked'].includes(b.status))-Number(['pending','in_progress','blocked'].includes(a.status))||(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0)).slice(0,200),
    goals:db.prepare("SELECT * FROM goals ORDER BY (status='active') DESC, rowid DESC LIMIT 200").all(),
  };}finally{db.close();}
}
// Receipt correlation must not depend on the bounded once-per-second UI snapshot.
export function factoryTask(root,id) {
  const db=new DatabaseSync(join(root,'data/factory/orchestrator/orchestrator.sqlite'),{readOnly:true});
  try {return db.prepare('SELECT t.*, g.status AS goal_status FROM tasks t LEFT JOIN goals g ON g.id=t.goal_id WHERE t.id=?').get(id);}
  finally {db.close();}
}
export function tail(path, bytes=32768) {
  const fd=openSync(path,'r');
  try {const size=fstatSync(fd).size, start=Math.max(0,size-bytes), buffer=Buffer.alloc(Math.min(size,bytes));
    readSync(fd,buffer,0,buffer.length,start);
    const text=buffer.toString('utf8');return start?(text.includes('\n')?text.slice(text.indexOf('\n')+1):''):text;
  } finally {closeSync(fd);}
}
export function builderDetail(root,task) {
  if(!/^[\w-]+$/.test(task.id))return task;
  const data=join(root,'data/factory/builder',task.id);
  try {task={...task,loop:JSON.parse(readFileSync(join(data,'state.json'),'utf8')).loop};} catch {return task;}
  const files=[];
  const scan=(path,depth=0)=>{if(depth>3)return;try {for(const f of readdirSync(path,{withFileTypes:true}).slice(-100)) {
    if(f.isSymbolicLink())continue;
    const name=join(path,f.name);
    if(f.isDirectory())scan(name,depth+1);
    else if(f.name.endsWith('.jsonl'))files.push({name,time:statSync(name).mtimeMs});
  }}catch { /* not started */ }};
  scan(join(data,'sessions'));
  const logs=[],records=[];let verification,truncated=false,started_at=task.started_at ?? task.created_at;
  for(const file of files.sort((a,b)=>a.time-b.time).slice(-2)) {
    // Read the header separately: a bounded tail of a long session omits it.
    const fd=openSync(file.name,'r');
    try {const buffer=Buffer.alloc(4096),n=readSync(fd,buffer,0,buffer.length,0);
      const header=JSON.parse(buffer.subarray(0,n).toString('utf8').split('\n')[0]);
      if(!started_at && header.type==='session')started_at=header.timestamp;
    }catch { /* incomplete header */ }finally{closeSync(fd);}
    truncated ||= statSync(file.name).size>32768;
    for(const line of tail(file.name).split('\n')) {try {
      const record=JSON.parse(line), message=record.message;
      records.push({session:file.name,record});
      for(const part of message?.content ?? []) {
        if(part.type==='text' && typeof part.text==='string')logs.push(part.text.slice(-2000));
        if(part.type==='toolCall' && part.name==='verdict')verification={session_record:record.id,at:record.timestamp,args:part.arguments};
      }
    }catch { /* partial live line */ }}
  }
  return {...task,live_activity:builderActivity(records,{phase:task.loop?.phase,started_at,truncated}),log_tail:logs.slice(-12),verification:verification ?? null,
    links:(String(task.description ?? '')+' '+String(task.summary ?? '')).match(/https?:\/\/[^\s<>"']+/g) ?? []};
}
