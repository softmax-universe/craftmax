#!/usr/bin/env node
// One connection replaces any existing driver; no RCON or operator powers here.
import { pathToFileURL } from 'node:url';
import { AgentSession } from '../src/agent-session.mjs';
import { validateParams } from '../src/schema.mjs';

const usage='craftmax-drive helpers | OP BODY JSON_ARGS [DEADLINE_S]';
export function parse(argv) {
  if (argv.length === 1 && ['--help','-h'].includes(argv[0])) return {help:true};
  const [op, body, json='{}', seconds='10', ...extra] = argv;
  if (op === 'helpers' && !body) return {op};
  if (!op) throw new Error('missing OP');
  if (!body) throw new Error('missing BODY');
  if (extra.length) throw new Error('too many arguments');
  let args;
  try { args=JSON.parse(json); } catch(e) { throw new Error(`JSON_ARGS is not valid JSON: ${e.message}`); }
  const params={body,args,deadline_s:Number(seconds)};
  const v=validateParams(op,params);
  if(!v.ok) throw new Error(v.errors.join('; '));
  return {op,...params};
}
export async function main(argv) {
  let p;
  // parse() reads only argv, so its message cannot carry an endpoint or credential.
  try { p=parse(argv); }
  catch(e) { console.error(`craftmax-drive: ${e.message}\nusage: ${usage}`); return 2; }
  if(p.help) { console.log(usage+'\nUses demo/server.sh env. Replaces the current driver. Exit 0=done, 1=refusal/error, 2=usage.'); return 0; }
  const session=new AgentSession(), c=session.connector;
  try {
    await session.connect();
    if(p.op==='helpers') {
      // Snapshot of announcements, not a persistent discovery/reconnect service.
      await new Promise(r=>setTimeout(r,1000));
      if(c.closed) throw new Error('connection closed while listing helpers');
      if(c.violations.length) throw new Error('adapter sent invalid messages');
      console.log(JSON.stringify(session.history.filter(m=>m.method==='body.appeared').map(m=>m.params),null,2));
      return 0;
    }
    if(['mc.reply','menu.open','villager.say'].includes(p.op)) {
      // hello is not an owner announcement. Wait for the actual authenticated
      // observation, never infer authority from CLI BODY/ARGS or a sleep.
      const op=p.op==='villager.say'?'villager.clicked':'body.appeared';
      let cursor=0;
      const end=performance.now()+p.deadline_s*1000;
      while(true) {
        const batch=await session.events({cursor,op,wait_s:Math.max(0,(end-performance.now())/1000)});
        cursor=batch.cursor;
        if(batch.events.some(e=>e.params.body===p.body))break;
        if(performance.now()>=end)throw new Error('missing authenticated text authority');
      }
    }
    const r=await session.request(p.op,p.body,p.args,p.deadline_s);
    for(const {cursor,...event} of session.history) console.error(JSON.stringify(event));
    console.log(JSON.stringify(r,null,2));
    return r.result?.status==='done'?0:1;
  } finally { session.close(); }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { process.exitCode=await main(process.argv.slice(2)); }
  catch { console.error('craftmax-drive: failed (check endpoint and token file; details suppressed to avoid credential disclosure)'); process.exitCode=1; }
}
