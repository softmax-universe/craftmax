// Invoked only by the Rust loopback integration test. Not a product IPC server.
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { MinecraftSurface, HELPER_PIN } from '../runtime/minecraft-surface.mjs';
import { endpoint, until } from './endpoint.mjs';
const assigned = JSON.parse(readFileSync(0,'utf8'));
const cleanups = [];
const e = await endpoint({after: fn => cleanups.push(fn)}, {bodies:['h_tavi'],hold:true});
e.respond = (ws,m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,
  result:{status:'done',code:'arrived',note:'',evidence:{pos:{x:2,y:78,z:4}}}}));
e.hold = false;
const client = new Connector({servers:[e.config],minIntervalMs:1});
try {
  client.start(); await until(()=>client.routes.has('h_tavi'));
  client.routes.get('h_tavi').capabilities.ops.push('villager.move');
  const helperCommands = assigned.catalog === HELPER_PIN; // trusted test fixture only
  if (helperCommands) client.routes.get('h_tavi').capabilities.ops.push('mc.follow', 'mc.place');
  const surface = new MinecraftSurface({binding:{body:'h_tavi',type: helperCommands ? 'helper' : 'villager',target:'village-one',
    owner:assigned.owner,executor:assigned.executor},client,now:()=>100,current:()=>true,locate:()=>null,helperCommands});
  const result = await surface.executeAssigned(assigned);
  process.stdout.write(JSON.stringify({report:result.report,applications:e.applications.length,body:e.applications[0]?.params.body}));
} finally { client.stop(); for(const cleanup of cleanups.reverse()) await cleanup(); }
