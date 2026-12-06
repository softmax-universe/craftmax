// Explicit fixture authoring only: never imported by tests or Paper execution.
import {mkdir,writeFile} from 'node:fs/promises';
import {initialMemory,step} from '../../minds/programs/owner.js';
import {recordingKey,canonicalJSON} from '../../minds/model-port/index.js';
import {context,from,to} from './owner-fixtures.mjs';
const directory=new URL('./owner-recordings/',import.meta.url);await mkdir(directory,{recursive:true});
for(const [line,reply] of [
 ['move source to target',{type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'target'},block:'minecraft:stone',count:1}}],
 ['come here',{type:'job',kind:'come',params:{to:{source:'owner_pos'}}}]
]) {
 const out=step({kind:'owner.instruction',body:'fixture',payload:{id:'fixture',player:'owner',line,owner_pos:{x:0,y:78,z:0},looking_at:null}},initialMemory('fixture','owner',context));
 const request=out.actions.find(a=>a.kind==='llm.complete').payload;
 const key=recordingKey(request);
 await writeFile(new URL(key+'.json',directory),canonicalJSON({version:1,request,reply})+'\n');
 console.log('authored-fixture',line,key);
}
