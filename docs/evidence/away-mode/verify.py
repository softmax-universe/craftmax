"""Verify retained reference evidence and its source binding; not a new run."""
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
source = json.loads((HERE / 'source.json').read_text())
for name, wanted in source['sha256'].items():
    assert hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == wanted, name
rows = [json.loads(line[2:]) for line in (HERE / 'physical.tap').read_text().splitlines()
        if line.startswith('# {')]
assert len(rows) == 3 and {r['scenario'] for r in rows} == {'off', 'on', 'cap'}
for r in rows:
    assert r['offlineReplies'] == r['modelCalls'] == 0
    assert r['summaries'] == 1 and r['threeViews'] is True
    assert 0 <= r['shownWithinMs'] <= 5000
by = {r['scenario']: r for r in rows}
assert by['off']['offlineActions'] == by['off']['verified'] == 0
assert by['on']['verified'] == by['on']['total'] == 2
assert by['cap']['verified'] == 2 and by['cap']['total'] == 8
stories = []
for data_class in ['minor', 'adult']:
    lines = [json.loads(line) for line in (HERE / f'story-{data_class}.jsonl').read_text().splitlines()]
    assert len(lines) == 2
    story = lines[0]
    assert story['id'] == 'US-OWN-17' and story['status'] == 'passed'
    assert [s['view'] for s in story['transcript']] == ['wire', 'owner', 'server']
    assert all(s['ok'] is True for s in story['transcript'])
    assert lines[1]['summary'] == {'stories': 1, 'passed': 1, 'failed': 0, 'skipped': 0}
    owner = story['transcript'][1]['observed']
    assert owner['displays'] == 1 and 0 <= owner['summaryLatencyMs'] <= 5000
    stories.append({'class': data_class, 'shownWithinMs': owner['summaryLatencyMs']})
print(json.dumps({'sourceHashes': len(source['sha256']), 'physicalCases': len(rows),
                  'physical': rows, 'stories': stories, 'verified': True}))
