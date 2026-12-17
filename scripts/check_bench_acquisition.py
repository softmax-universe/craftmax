#!/usr/bin/env python3
"""Audit #878's original capture and its compact Rust replay projection.

Stdlib-only by default. --train-repo additionally reruns the unchanged verifier
from the exact recorded train revision (Node required, no server/model needed).
"""
import argparse
import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / 'coglets/minecraft-product/tests/fixtures'
CAPTURE = ROOT / 'coglets/minecraft-product/tests/evidence/bench-acquisition-878.tar.gz'


def audit():
    with tarfile.open(CAPTURE) as archive:
        raw = {m.name: archive.extractfile(m).read() for m in archive.getmembers()}
    observation = json.loads(raw['observation.json'])
    scene = json.loads(raw['rubric.json'])
    report = json.loads(raw['episodes.json'])
    events = [json.loads(line) for line in raw['events.jsonl'].splitlines()]
    fixture = json.loads((FIXTURES / 'bench-live-878.json').read_text())
    assert observation['identity'] == fixture['observation']['identity']
    for field, value in observation['identity'].items():
        assert observation[field] == value, field
    assert all(e['run_id'] == observation['runId'] for e in events)
    assert all(a['seq'] < b['seq'] for a, b in zip(events, events[1:]))
    start = next(e for e in events if e['type'] == 'episode_started')
    assert start['episode'] == observation['episode'] == 'park-bench'
    # episodeTraceSeq is the Flightdeck trace cursor, not the train event seq.
    assert isinstance(observation['episodeTraceSeq'], int)
    end = next(e for e in events if e['type'] == 'episode_completed')
    assert start['at'] <= observation['scans'][0]['at'] < observation['scans'][1]['at'] <= observation['at'] <= end['at']
    bounds = {tuple((x, y, z))
              for x in range(scene['min']['x'], scene['max']['x'] + 1)
              for y in range(scene['min']['y'], scene['max']['y'] + 1)
              for z in range(scene['min']['z'], scene['max']['z'] + 1)}
    assert len(bounds) == 550
    for original, projection in zip(observation['scans'], fixture['observation']['scans'], strict=True):
        positions = [tuple(c['pos'][k] for k in ('x', 'y', 'z')) for c in original['cells']]
        assert len(positions) == len(set(positions)) == len(bounds)
        assert set(positions) == bounds
        assert projection == {'at': original['at'], 'cellCount': len(positions),
                              'nonAir': [c for c in original['cells'] if c['block'] != 'minecraft:air']}
    assert fixture['observation']['at'] == observation['at']
    assert all(c['block'] == 'minecraft:air' for c in observation['scans'][0]['cells'])
    assert fixture['receipts'] == [dict(seq=e['seq'], op=e['op'], result=e['result'])
                                   for e in events if e['type'] == 'action_receipt']
    result = report['results'][0]
    assert result['id'] == 'park-bench' and result['verdict']['status'] == 'passed'
    assert result['verdict']['proof']['scans'] == observation['scans']
    assert fixture['gates'] == result['gates'] and result['gates']['passed'] is True
    return fixture, observation, scene, start


def verify(train, fixture, observation, scene, start):
    sha = subprocess.check_output(['git', '-C', str(train), 'rev-parse', 'HEAD'], text=True).strip()
    assert sha == fixture['trainSha'], f'expected train {fixture["trainSha"]}, got {sha}'
    # Match live-verification.mjs's readObservation wrapper. The stored raw file
    # precedes that wrapper; source/mode/artifact are supplied by the operator,
    # not by the model. Local archived paths replace the original file URLs.
    artifact = (CAPTURE).as_uri()
    scene = dict(scene, artifact=artifact)
    observation = dict(observation, source='independent-world-observer', mode='captured', artifact=artifact)
    payload = dict(observation=observation, scene=scene, startedAt=start['at'])
    script = '''
import { pathToFileURL } from 'node:url';
const { createIndependentVerification } = await import(pathToFileURL(process.argv[1]));
let input=''; for await (const chunk of process.stdin) input+=chunk;
const p=JSON.parse(input), o=p.observation;
const ctx={runId:o.runId,body:o.body,episodeStartedAt:p.startedAt,
 episodeTraceSeq:o.episodeTraceSeq,outcome:{overview:{server_session:o.serverSession}}};
async function verify(observation) {
 return createIndependentVerification({worldId:o.worldId,scenes:{'park-bench':p.scene},
 readObservation:async()=>observation}).verify({id:'park-bench'},ctx);
}
const verdict=await verify(o); if(verdict.status!=='passed') throw Error('not passed');
for(const mutate of [
 x=>{x.scans[1].cells.pop();},
 x=>{x.scans[1].cells.find(c=>c.pos.x===248&&c.pos.y===78&&c.pos.z===8).block='minecraft:air';},
 x=>{x.runId='foreign-run';}, x=>{x.source='model';}
]) {
 const bad=structuredClone(o); mutate(bad); let refused=false;
 try {await verify(bad);} catch {refused=true;}
 if(!refused) throw Error('negative control accepted');
}
console.log('PASS pinned independent verifier; missing coverage/rear-seat/foreign-run/source controls refused');
'''
    subprocess.run(['node', '--input-type=module', '-e', script,
                    str(train / 'curriculum/verification.mjs')], input=json.dumps(payload), text=True, check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--train-repo', type=Path)
    args = parser.parse_args()
    data = audit()
    print('PASS original acquisition: dense coverage, identity, episode boundaries, receipts and projection')
    if args.train_repo:
        verify(args.train_repo.resolve(), *data)
