// Explicit authoring for the assembled guide. Tests never invoke this script.
// Retain older request/reply identities; reuse only reviewed identical scenarios.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {recordingKey} from '../../minds/model-port/index.js';
import {preemptionRequest} from './preemption-recording.mjs';
import {conciseReplyGuide} from '../capability-catalog.mjs';
const directory=new URL('./recordings/owner-preemption/',import.meta.url),authored=new Map();
for(const name of readdirSync(directory).filter(n=>n.endsWith('.json'))) {
  const old=JSON.parse(readFileSync(new URL(name,directory),'utf8'));
  assert.match(old.provenance,/authored synthetic/);
  // Select the reviewed concise examples; retain every older request unchanged.
  if(!JSON.parse(old.request.prompt).guide.includes(conciseReplyGuide))continue;
  const scenario=JSON.parse(old.request.prompt).owner;
  const request=preemptionRequest(scenario),key=recordingKey(request);
  const messages=old.reply.steps.filter(s=>s.tool==='send_message');
  const words=messages.reduce((n,s)=>n+s.args.content.trim().split(/\s+/).length,0);
  if(messages.some(s=>s.args.content.split(/[.!?]+/).filter(p=>p.trim()).length>1) || words>25)continue;
  const prior=authored.get(key);
  if(prior && JSON.stringify(prior.reply).length<=JSON.stringify(old.reply).length)continue;
  authored.set(key,{version:1,provenance:'authored synthetic tool reply; not live model accuracy',request,reply:old.reply});
}
for(const [key,record] of authored)writeFileSync(new URL(key+'.json',directory),JSON.stringify(record,null,2)+'\n');
console.log(`authored ${authored.size} scenario identities; older recordings retained`);
