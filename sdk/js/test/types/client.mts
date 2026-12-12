import { AgentSession, Connector, endpointConfig } from '@softmax/craftmax-client';
import type { OpResult } from '@softmax/craftmax-client';
const connector = new Connector({ ...endpointConfig(), pace: true });
const session = await new AgentSession(connector).connect();
try {
  await session.events({ op: 'body.appeared', wait_s: 10 });
  const body = session.body(); // Requires exactly one available helper.
  const result: OpResult<'mc.query'> = await session.act(
    'mc.query', body, { what: 'inventory' },
  );
  if (result.status === 'done') {
    console.log(result.evidence.inventory);
  } else {
    console.error(result.status, result.code);
  }
  const page = await session.events({ cursor: 0, op: 'mc.state' });
  console.log(page.cursor, page.truncated);
} finally {
  session.close();
}

const c = new Connector({url:'ws://127.0.0.1:25680'});
// @ts-expect-error duration is not a follow argument
c.act('mc.follow','body',{player:'owner',duration:1});
// @ts-expect-error op typo
c.act('mc.typo','body',{});
// @ts-expect-error menu items, not options
c.act('menu.open','body',{title:'Helper jobs',options:[]});
// @ts-expect-error speech uses villager/player/click, not click_token
c.act('villager.say','body',{click_token:'x',text:'Hello'});
const q = await c.act('mc.query','body',{what:'inventory'});
if(q.result?.status==='done') {
  q.result.evidence.inventory;
  // @ts-expect-error query inventory evidence is not items
  q.result.evidence.items;
}
const state = await session.events({op:'mc.state'});
state.events[0]?.params.data.pos;
// @ts-expect-error event-specific state payload has no click
state.events[0]?.params.data.click;

// Modern actions and legacy player gate arguments are exclusive.
c.act('mc.interact','body',{x:2,y:77,z:0});
c.act('mc.interact','body',{x:2,y:77,z:0,action:'toggle'});
c.act('mc.interact','body',{x:2,y:77,z:0,action:'pulse'});
c.act('mc.interact','body',{x:2,y:77,z:0,action:'ignite'});
c.act('mc.interact','body',{x:2,y:77,z:0,open:false});
// @ts-expect-error open and action must not be combined
c.act('mc.interact','body',{x:2,y:77,z:0,open:true,action:'toggle'});
const mixedInteraction = {x:2,y:77,z:0,open:false,action:'ignite' as const};
// @ts-expect-error exclusion rejects variables too
c.act('mc.interact','body',mixedInteraction);
// @ts-expect-error unknown action
c.act('mc.interact','body',{x:2,y:77,z:0,action:'use'});
// @ts-expect-error position remains mandatory
c.act('mc.interact','body',{action:'pulse'});
const interaction = await c.act('mc.interact','body',{x:2,y:77,z:0,action:'ignite'});
if(interaction.result?.status==='done') {
  const evidence=interaction.result.evidence;
  if('action' in evidence) {
    const action:'toggle'|'pulse'|'ignite'=evidence.action;
    const authoritativeState:string=evidence.after.state;
    const powered:boolean|undefined=evidence.before.powered;
    console.log(action,authoritativeState,powered);
    // @ts-expect-error modern receipt has no legacy top-level open
    evidence.open;
  } else {
    const open:boolean=evidence.open;
    console.log(open);
    // @ts-expect-error legacy receipt has no modern snapshots
    evidence.before;
  }
}
