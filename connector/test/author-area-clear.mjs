// Explicit fixture authoring; never run by tests or CI. No inference/provider.
import {mkdirSync,writeFileSync} from 'node:fs';
import {recordingKey} from '../../minds/model-port/index.js';
import {clearExample,clearRequest} from './area-clear-recording.mjs';
const request=clearRequest(),directory=new URL('./recordings/area-clear/',import.meta.url);
mkdirSync(directory,{recursive:true});
writeFileSync(new URL(`${recordingKey(request)}.json`,directory),JSON.stringify({version:1,
  provenance:'authored synthetic tool reply; not live model accuracy',request,
  reply:{actuator:'mc_clear',args:clearExample}},null,2)+'\n');
