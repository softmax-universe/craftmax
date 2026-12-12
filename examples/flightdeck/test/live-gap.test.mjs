import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileCapabilityGap,registration} from '../../../connector/capability-catalog.mjs';
import {createCapabilityTicketStore,capabilityTickets} from '../factory-tickets.mjs';

test('live capability classifier -> durable Factory tab -> concise Face instruction',async t=>{
 const root=mkdtempSync(join(tmpdir(),'gap-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const connector={routes:new Map([['h_test',{capabilities:{ops:['mc.goto']}}]])};
 const bodies=new Map([['h_test',{owner:{player:'p_test'}}]]);
 const ctx={connector,bodies,body:'h_test',owner:'p_test',store:createCapabilityTicketStore(root)};
 assert.ok(registration(connector,undefined,{factoryTickets:true}).actuators.some(a=>a.name==='factory_ticket'));
 const input={body:'h_test',required_ops:['mc.redstone_activate']};
 const result=fileCapabilityGap(ctx,input);
 assert.equal(result.face_text,"I don't have mc.redstone_activate yet — I filed a Factory ticket to add it.");
 assert.equal(result.filed,true);
 assert.deepEqual(capabilityTickets(root),result.tickets);
 assert.equal(fileCapabilityGap(ctx,input).tickets[0].id,result.tickets[0].id);
 assert.equal(fileCapabilityGap(ctx,{body:'h_test',required_ops:['mc.goto']}).filed,false);
 assert.equal(capabilityTickets(root).length,1);
 assert.throws(()=>fileCapabilityGap(ctx,{...input,body:'h_other'}),/invalid/);
 bodies.clear();assert.throws(()=>fileCapabilityGap(ctx,input),/closed/);
});
