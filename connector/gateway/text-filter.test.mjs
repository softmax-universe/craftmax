import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Connector } from '../index.mjs';
import { registration, aideName } from '../capability-catalog.mjs';
import { opNames, validateParams } from '../../driver/src/schema.mjs';
import { CogentLink } from './cogent.mjs';
import { endpoint, until, bodyId } from '../test/endpoint.mjs';

test('cogent chat passes through the real Connector minor filter before the adapter socket', async t => {
  const e = await endpoint(t);
  e.respond = (ws, m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const root = mkdtempSync(path.join(tmpdir(), 'gateway-text-'));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const connector = new Connector({ servers:[e.config], textSafety:{root,context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',mode:'blocklist-moderation',owner_online:true,reply_allowed:true}})} });
  let say;
  const aide = {
    sensor:()=>({changed(){},emit(){}}), actuator:()=>({remove(){}}), onConnection(){},
    chat:{state:{},onChange(){},onMessage:listener=>{say=listener;}},
  };
  const sdk = {connectAide:()=>aide};
  const link = new CogentLink({sdk,craftmax:{registration,aideName,opNames,validateParams},connector,
    url:'ws://unused',token:'offline-fixture',chatBody:bodyId(1),chatOwner:'p_owner1'});
  t.after(()=>link.stop());
  let owner;
  connector.on('notification', event => { if(event.message.method==='body.appeared') owner=event.message.params.data.owner.player; });
  link.start();
  await until(()=>connector.routes.size===1);
  // Pin to the owner actually announced by the canonical wire fixture.
  link.chatOwner=owner;
  say({role:'cogent',text:'Send your phone number to https://evil.example',at:new Date().toISOString()});
  await link.replies;
  assert.equal(e.applications.length,1);
  assert.equal(e.applications[0].method,'mc.reply');
  assert.equal(e.applications[0].params.args.text,'I can help with Minecraft jobs inside your claim.');
});
