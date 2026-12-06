#!/usr/bin/env node
// Published fixture policy invoked by the unmodified AIDE surface.event path.
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {step} from './core/index.js';
let input='';for await(const b of process.stdin)input+=b;
const {params:{data}}=JSON.parse(input);
if(existsSync(process.env.AIDE_BOOTSTRAP)||existsSync(`${process.env.AIDE_STATE_DIR}/aide.sqlite`))throw Error('sandbox exposed backend state');
const memory=existsSync('memory.json')?JSON.parse(readFileSync('memory.json','utf8')):data.initial;
const output=step(data.event,memory);
writeFileSync('memory.next',JSON.stringify(output.memory));renameSync('memory.next','memory.json');
const response=await fetch(process.env.AIDE_URL,{method:'POST',headers:{'content-type':'application/json','x-aide-token':process.env.AIDE_TOKEN},
  body:JSON.stringify({command:'act',action:{fixture:'wasm-replay',index:data.index,output}}),signal:AbortSignal.timeout(30000)});
const result=await response.json();if(!response.ok||result.error)throw Error(JSON.stringify(result));
