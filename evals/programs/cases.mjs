// Test-fixture catalog, not a production grounding path or model-output generator.
import {readFile} from 'node:fs/promises';
import {loadCases} from '../instructions/corpus.mjs';
import {checkOutput} from '../../minds/instructions/index.js';
import {parseProgram,checkKit} from '../../minds/programs/index.js';
export const claim={min:{x:-8,y:77,z:-8},max:{x:8,y:89,z:8}};
export const context={claim,capabilities:['mc.goto','mc.dig','mc.place'],allowed_blocks:['minecraft:stone']};
export async function loadPrograms() {
  const corpus=new Map((await loadCases()).map(c=>[c.id,c]));
  const data=JSON.parse(await readFile(new URL('./hand-written.json',import.meta.url),'utf8'));
  if(data.cases.length!==20 || new Set(data.cases.map(c=>c.case_id)).size!==20) throw new Error('Expected twenty unique corpus instructions');
  return data.cases.map(row=>{
    const c=corpus.get(row.case_id);
    if(!c || c.expected.type!=='job' || c.expected.kind!=='move-block') throw new Error('Missing move-block corpus label');
    // Only named places are remapped for this disposable plot. No literal/ray
    // instruction is silently relocated and no source recording is rewritten.
    if(c.recorded_reply.params.from.name!=='source' || c.recorded_reply.params.to.name!=='target') throw new Error('Expected named fixture places');
    const input={...c.context,claim,named_places:{...c.context.named_places,...row.fixture},line:c.line,clarification:null};
    const checked=checkOutput(c.recorded_reply,input);
    const expected={type:'job',kind:'move-block',params:{from:row.fixture.source,to:row.fixture.target,block:c.expected.params.block}};
    if(JSON.stringify(checked)!==JSON.stringify(expected)) throw new Error(`Intent mismatch: ${row.case_id}`);
    const program=parseProgram(row.program);
    if(!checkKit(program,context)) throw new Error(`Unsafe fixture: ${row.case_id}`);
    return {...row,line:c.line,category:c.category,program};
  });
}
