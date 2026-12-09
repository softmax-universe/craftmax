// Explicit authoring for the assembled guide. Tests never invoke this script.
// Retain older request/reply identities; reuse only reviewed identical scenarios.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {recordingKey} from '../../minds/model-port/index.js';
import {preemptionRequest} from './preemption-recording.mjs';
const directory=new URL('./recordings/owner-preemption/',import.meta.url),authored=new Map();
for(const name of readdirSync(directory).filter(n=>n.endsWith('.json'))) {
  const old=JSON.parse(readFileSync(new URL(name,directory),'utf8'));
  assert.match(old.provenance,/authored synthetic/);
  const scenario=JSON.parse(old.request.prompt).owner;
  const request=preemptionRequest(scenario),key=recordingKey(request);
  if(authored.has(key))assert.deepEqual(authored.get(key).reply,old.reply);
  authored.set(key,{version:1,provenance:'authored synthetic tool reply for assembled grounding/preemption guide; not live model accuracy',request,reply:old.reply});
}
for(const [key,record] of authored)writeFileSync(new URL(key+'.json',directory),JSON.stringify(record,null,2)+'\n');
console.log(`authored ${authored.size} scenario identities; older recordings retained`);
