import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyMesh } from '../paper/verify-mesh.mjs';
const source = fileURLToPath(new URL('../../docs/evidence/mesh/capture', import.meta.url));
test('historical real Paper mesh capture has complete results and independent physical views', () => {
  assert.deepEqual(verifyMesh(source), {adapterResults:24, mutations:2, cancelled:0});
});
for (const corruption of ['missing-result','duplicate-application','wrong-client','wrong-world']) {
  test(`mesh evidence verifier refuses ${corruption}`, t => {
    const dir = mkdtempSync(join(tmpdir(),'mesh-evidence-'));
    t.after(() => rmSync(dir,{recursive:true,force:true})); cpSync(source,dir,{recursive:true});
    const file=join(dir,corruption==='duplicate-application'?'actions.jsonl':'events.jsonl');
    let rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
    if(corruption==='duplicate-application') rows.push(rows[0]);
    if(corruption==='missing-result') {const i=rows.findIndex(r=>r.kind==='outcome'); rows.splice(i,1);}
    if(corruption==='wrong-client') rows.find(r=>r.kind==='client').handCount=2;
    if(corruption==='wrong-world') rows.find(r=>r.kind==='world').response='Test failed';
    writeFileSync(file,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
    assert.throws(()=>verifyMesh(dir));
  });
}
