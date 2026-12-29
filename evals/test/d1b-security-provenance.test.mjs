// Exhaustive provenance for the single line flagged by GitGuardian incident 42747904.
// This does not claim access to its private detector substring or alter the incident.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = readFileSync(new URL('../../docs/evidence/reply-filter/d1b-d0c3b8c-before-trace-fix.jsonl', import.meta.url));
const archive = readFileSync(new URL('./fixtures/d1b-source-a7d7202.json.gz', import.meta.url));

// These pins bind the original evidence blob and independently exported Git bytes,
// not today's source or data synthesized from the manifest under test.
function verify(raw, compressed) {
 assert.equal(sha(raw), '3c0d719f7538d1aaea6b2390952d693b22869576329ef19d44d78f0c5e588c36');
 assert.equal(sha(compressed), '06d55a14cd5a5c1eb194e9e3a8599a403125ce84411be560e25ea3c7ed873532');
 const {sourceSha256, ...metadata} = JSON.parse(raw);
 assert.deepEqual(metadata, {
  id:'US-OWN-05',dataClass:'minor',command:'node evals/stories/run.mjs --id US-OWN-05 --data-class minor',exitCode:1,error:null,
  stdout:JSON.stringify({id:'US-OWN-05',status:'failed',reason:'Expected values to be strictly equal:\n\n0 !== 1\n',transcript:[]})+'\n'+JSON.stringify({summary:{stories:1,passed:0,failed:1,skipped:0}})+'\n',stderr:''
 });
 const {revision, files} = JSON.parse(gunzipSync(compressed));
 assert.equal(revision, 'a7d720257b4759c7bb10529699207420b565278f');
 const paths = Object.keys(files).sort();
 assert.equal(paths.length, 621);
 assert.deepEqual(Object.keys(sourceSha256).sort(), paths);
 for (const path of paths) {
  const bytes = Buffer.from(files[path], 'base64');
  assert.equal(bytes.toString('base64'), files[path], `${path}: canonical base64`);
  assert.equal(sourceSha256[path], sha(bytes), path);
 }
}

test('GitGuardian flagged evidence line contains only proven source hashes and public failure metadata', () => {
 verify(evidence, archive);
});

test('provenance rejects changed evidence and historical source bytes', () => {
 const changed = JSON.parse(evidence);
 const path = Object.keys(changed.sourceSha256)[0];
 changed.sourceSha256[path] = '0'.repeat(64);
 assert.throws(() => verify(Buffer.from(JSON.stringify(changed)), archive));
 const corrupted = Buffer.from(archive);
 corrupted[corrupted.length - 1] ^= 1;
 assert.throws(() => verify(evidence, corrupted));
});
