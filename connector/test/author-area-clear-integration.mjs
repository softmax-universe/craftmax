// Explicit authored synthetic integration fixture, never invoked by tests/CI.
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {recordingKey} from '../../minds/model-port/index.js';
import {clearRequest,clearExample} from './area-clear-recording.mjs';
const request=clearRequest(),reply={actuator:'mc_clear',args:clearExample};
const file=new URL(`./recordings/area-clear/${recordingKey(request)}.json`,import.meta.url);
const value={version:1,provenance:'Authored synthetic reply after owner-pose guide integration; not live-model accuracy',request,reply};
if(existsSync(file)){
  const previous=JSON.parse(readFileSync(file,'utf8'));
  if(JSON.stringify(previous.request)!==JSON.stringify(request)||JSON.stringify(previous.reply)!==JSON.stringify(reply))throw Error('refusing to replace a recording');
}else writeFileSync(file,JSON.stringify(value,null,2)+'\n');
console.log(file.pathname);
