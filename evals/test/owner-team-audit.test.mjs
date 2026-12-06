import test from 'node:test';
import assert from 'node:assert/strict';
import {auditRows} from '../jobs/owner-team-audit.mjs';
test('fresh empty audit baseline does not discard first actual terminal row',()=>{
 for(const empty of ['', '\n']){const baseline=auditRows(empty).length;assert.equal(baseline,0);assert.deepEqual(auditRows(empty+'{"id":"first","result":{"status":"done"}}\n').slice(baseline),[{id:'first',result:{status:'done'}}]);}
});
test('nonempty audit baseline excludes historical rows and retains all new rows',()=>{
 const historical='{"id":"old"}\n',baseline=auditRows(historical).length;
 assert.deepEqual(auditRows(historical+'{"id":"new-1"}\n{"id":"new-2"}\n').slice(baseline),[{id:'new-1'},{id:'new-2'}]);
});
test('malformed audit rows fail closed rather than disappear',()=>{assert.throws(()=>auditRows('{"id":'));});
