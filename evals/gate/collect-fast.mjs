// This process is always launched with the no-network preload by run.mjs.
import assert from 'node:assert/strict';
import {catalog,fastMetrics} from './measure.mjs';
import {runMicroSuite} from '../micro/run.mjs';
import {loadCases} from '../instructions/corpus.mjs';
import {pathToFileURL} from 'node:url';
import {resolve,sep} from 'node:path';
// Assertion gate, not an invented physical score or a replacement for Paper.
await runMicroSuite();
const c=await catalog();
const cases=process.argv[2]?await loadCases(pathToFileURL(resolve(process.argv[2])+sep)):undefined;
if(cases)assert.deepEqual(cases.map(row=>row.id).sort(),[...c.members.instructions].sort(),'instructions.membership: experimental corpus cannot replace baseline identities');
console.log(JSON.stringify(await fastMetrics(c,{instructionCases:cases})));
