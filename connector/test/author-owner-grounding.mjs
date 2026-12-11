// Explicit authoring only. CI/tests never regenerate the golden replies.
import { mkdirSync, writeFileSync } from 'node:fs';
import { recordingKey } from '../../minds/model-port/index.js';
import { cases, groundingRequest } from './owner-grounding-recording.mjs';
const directory=new URL('./recordings/owner-grounding/',import.meta.url);
mkdirSync(directory,{recursive:true});
for(const source of ['game','deck'])for(const c of cases) {
  const request=groundingRequest(source,c.line,{owner_snapshot:c.snapshot});
  writeFileSync(new URL(recordingKey(request)+'.json',directory),JSON.stringify({version:1,
    provenance:'Authored synthetic decision; not a live-model accuracy claim',request,reply:c.reply},null,2)+'\n');
}
