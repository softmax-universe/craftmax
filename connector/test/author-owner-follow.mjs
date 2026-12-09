// Explicit fixture authoring only; tests never regenerate these synthetic replies.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { recordingKey } from '../../minds/model-port/index.js';
import { followRequest } from './owner-follow-recording.mjs';
const state = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.json', import.meta.url))).message.params;
const appeared = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message.params;
state.body = 'h_00000001'; state.data.owner.player = appeared.data.owner.player;
const rejection = { status: 'rejected', code: 'not_in_claim', note: "supplied player ID is not this body's owner", evidence: {} };
const directory = new URL('./recordings/owner-follow/', import.meta.url);
mkdirSync(directory, { recursive: true });
for (const rejected of [null, rejection]) {
  const request = followRequest(state, rejected);
  const reply = { actuator: 'mc_follow', args: { body: state.body, dist: 3, seconds: 1,
    ...(rejected ? { player: state.data.owner.player } : {}) } };
  writeFileSync(new URL(`${recordingKey(request)}.json`, directory), JSON.stringify({ version: 1,
    provenance: 'authored synthetic tool reply; not live model accuracy', request, reply }, null, 2) + '\n');
}
