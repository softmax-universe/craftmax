// @ts-check
// Compile-only: never connect to an adapter or execute these expressions.
import {Connector} from '../../src/client.mjs';
import {AgentSession} from '../../src/agent-session.mjs';

const connector = new Connector({url: 'ws://127.0.0.1:1'});
const session = new AgentSession(connector);
const hello = await connector.connect({version: '0.1'});
/** @type {number} */ const rate = hello.limits.actions_per_s_body;
/** @type {'0.1'} */ const version = hello.version;
void rate; void version;

await connector.act('mc.follow', 'h_test', {player: 'p_owner', dist: 2, seconds: 2});
await session.act('mc.follow', undefined, {player: 'p_owner', dist: 2, seconds: 2});
await connector.act('mc.goto', 'h_test', {x: 1, y: 2, z: 3});
await connector.act('mc.goto', 'h_test', {player: 'p_owner', r: 2});
const draft=await session.act('mc.preview','h_test',{op:'begin',source:{x:7,y:94,z:7},revision:'v1',count:4096});
if(draft.status==='done'&&draft.evidence.preview.state==='uploading'){
  const upload=draft.evidence.preview.upload;
  await session.act('mc.preview','h_test',{op:'append',upload,offset:0,placements:[{x:0,y:78,z:0,block:'minecraft:stone'}]});
  await session.act('mc.preview','h_test',{op:'commit',upload});
  await session.act('mc.preview','h_test',{op:'cancel',upload});
}
await session.act('villager.say', 'h_test', {villager: 'h_test', player: 'p_owner', click: 'opaque', text: 'Welcome to the village.'});
await session.act('menu.open', 'h_test', {title: 'Helper jobs', items: [
  {slot: 0, icon: 'minecraft:stone', job: 'menu.follow', label: 'Follow me', params: {}},
  {slot: 1, icon: 'minecraft:stone', job: 'menu.status', label: 'Status: working', params: {}},
]});

const query = await session.act('mc.query', 'h_test', {what: 'inventory'});
if (query.status === 'done' && query.evidence.what === 'inventory') {
  /** @type {number} */ const count = query.evidence.inventory[0].count;
  void count;
}
const response = await connector.act('mc.dig', 'h_test', {x: 1, y: 2, z: 3});
if (!response.error && response.result.status === 'done') {
  /** @type {'broken'} */ const code = response.result.code;
  void code;
}
const heard = await session.events({op: 'mc.heard'});
/** @type {string} */ const text = heard.events[0].params.data.text;
void text;
const all = await session.events();
for (const event of all.events) {
  if (event.method === 'villager.clicked') {
    /** @type {string} */ const click = event.params.data.click;
    void click;
  }
}

// @ts-expect-error follow uses seconds, never duration
await connector.act('mc.follow', 'h_test', {player: 'p_owner', dist: 2, duration: 2});
// @ts-expect-error AgentSession preserves argument checking
await session.act('mc.follow', 'h_test', {player: 'p_owner', dist: 2, duration: 2});
// @ts-expect-error no legacy click_token field
await session.act('villager.say', 'h_test', {text: 'Hello', click_token: 'opaque'});
// @ts-expect-error menu uses items, never options
await connector.act('menu.open', 'h_test', {title: 'Helper jobs', options: []});
if (query.status === 'done') {
  // @ts-expect-error query evidence has inventory, never items
  query.evidence.items;
  // @ts-expect-error result code is op-specific
  /** @type {'broken'} */ const wrongCode = query.code;
}
// @ts-expect-error unknown operation names are rejected
await connector.act('mc.typo', 'h_test', {});
// @ts-expect-error goto cannot combine coordinates and player
await connector.act('mc.goto', 'h_test', {x: 1, y: 2, z: 3, player: 'p_owner'});
// @ts-expect-error goto requires all coordinates
await session.act('mc.goto', 'h_test', {x: 1});
// @ts-expect-error unapproved title
await session.act('menu.open', 'h_test', {title: 'Unapproved', items: []});
// @ts-expect-error approved labels are bound to their job
await session.act('menu.open', 'h_test', {title: 'Helper jobs', items: [{slot: 0, icon: 'minecraft:stone', job: 'menu.follow', label: 'Wait here', params: {}}]});
// @ts-expect-error unapproved menu label
await connector.act('menu.open', 'h_test', {title: 'Helper jobs', items: [{slot: 0, icon: 'minecraft:stone', job: 'menu.follow', label: 'Visit my website', params: {}}]});
// @ts-expect-error unknown event filter
await session.events({op: 'mc.typo'});
// @ts-expect-error filtered event payload is not any
heard.events[0].params.data.click_token;
// @ts-expect-error hello limits are numbers, not any
/** @type {string} */ const wrongRate = hello.limits.actions_per_s_body;
// @ts-expect-error query discriminant must match its evidence
/** @type {import('../../src/protocol.d.ts').OpDoneEvidenceMap['mc.query']} */ const invalidEvidence = {what: 'inventory', blocks: []};
