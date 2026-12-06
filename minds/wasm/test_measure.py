"""Synthetic verifier unit tests, not engine or performance evidence."""
import copy
import gzip
import hashlib
import json
import pathlib
import unittest
from measure import effect, events, stats, verify

ROOT=pathlib.Path(__file__).resolve().parents[2]
TAPE=json.loads(gzip.decompress((ROOT/'docs/evidence/wasm-spike/haul-aide.json.gz').read_bytes()))

def record():
    row=TAPE['rows'][0]
    # Intentionally synthetic shapes let each corruption target one verifier rule.
    return {'status':'committed','actions':[effect(a,0) for a in row['output']['actions']],
            'llm_requests':[],'usage':{'compute':1,'wall_time_us':1,'memory_pages':1,'host_bytes':1},
            'output_hash':'test-only','output_files':{
                '/data/memory.json':json.dumps(row['output']['memory']).encode().hex(),
                '/data/output-0.json':json.dumps(row['output']).encode().hex(),
                '/data/metrics-0.json':json.dumps({'linear_pages':1}).encode().hex()}}

class CheckerTests(unittest.TestCase):
    def test_committed_proof_matches_current_sources(self):
        evidence=ROOT/'docs/evidence/wasm-spike'
        proof=json.loads((evidence/'build.json').read_text())
        expected={'minds/wasm/'+name for name in ('guest.c','bridge.js','build.py')}
        expected.update(p.relative_to(ROOT).as_posix() for p in (ROOT/'minds/core').glob('*.js'))
        self.assertEqual(set(proof['sources']),expected)
        for name,digest in proof['sources'].items():
            self.assertEqual(hashlib.sha256((ROOT/name).read_bytes()).hexdigest(),digest,name)
        measurement=json.loads((evidence/'measurements.json').read_text())
        self.assertEqual(measurement['source_tree'],proof['source_tree'])
    def test_expected(self):
        samples,memory=verify([record()],TAPE['rows'][:1],0)
        self.assertEqual(len(samples),1);self.assertEqual(memory,TAPE['rows'][0]['output']['memory'])
    def test_no_missing_steps(self):
        with self.assertRaisesRegex(AssertionError,'count'):verify([],TAPE['rows'][:1],0)
    def test_abort_rejected(self):
        r=record();r['status']='aborted'
        with self.assertRaisesRegex(AssertionError,'aborted'):verify([r],TAPE['rows'][:1],0)
    def test_action_tamper_rejected(self):
        r=record();r['actions'][0]['args']['what']='blocks'
        with self.assertRaisesRegex(AssertionError,'staged effects'):verify([r],TAPE['rows'][:1],0)
    def test_memory_tamper_rejected(self):
        r=record();r['output_files']['/data/memory.json']=b'{}'.hex()
        with self.assertRaisesRegex(AssertionError,'persisted memory'):verify([r],TAPE['rows'][:1],0)
    def test_output_tamper_rejected(self):
        r=record();r['output_files']['/data/output-0.json']=b'{}'.hex()
        with self.assertRaisesRegex(AssertionError,'actions/memory'):verify([r],TAPE['rows'][:1],0)
    def test_model_rejected(self):
        r=record();r['llm_requests']=[{}]
        with self.assertRaisesRegex(AssertionError,'model requests'):verify([r],TAPE['rows'][:1],0)
    def test_continuation_not_expected_output_injection(self):
        memory=copy.deepcopy(TAPE['rows'][7]['output']['memory'])
        batch=events(TAPE['rows'][8:10],memory,8)
        self.assertEqual(json.loads(batch[0][0]['payload']['json'])['initial'],memory)
        self.assertNotIn('initial',json.loads(batch[1][0]['payload']['json']))
        self.assertEqual(batch[0][0]['logical_time'],800000)
    def test_quantiles(self):
        self.assertEqual(stats([4,1,3,2]),{'n':4,'p50':2,'p99':4,'max':4})

if __name__=='__main__':unittest.main()
