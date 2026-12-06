// Run the exact existing example in a subprocess, never rewrite its actions.
// Reference and player fixtures are operator scaffolding, not example privileges.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fixture, until } from '../conformance/fixture.mjs';
import { setBlock, blockViews, inventory } from '../conformance/blocks-fixture.mjs';

if (process.env.CRAFTMAX_CLIENT_CONFORMANCE !== 'yes' || process.env.MC_HOST !== '127.0.0.1') throw new Error('owned disposable loopback example proof required');
const source={x:4,y:78,z:0}, destination={x:4,y:78,z:2};
const historical=process.env.CRAFTMAX_HISTORICAL_EXAMPLE==='yes';
const example=new URL(historical?'../examples/move-block.mjs':'../examples/fetch-a-block.mjs',import.meta.url);
const hash=()=>createHash('sha256').update(readFileSync(example)).digest('hex');
const before=hash(), cleanup=[];
try {
  const f=await fixture({after(fn){cleanup.push(fn);}});
  await setBlock(f,source,'minecraft:dirt');
  await setBlock(f,destination,'minecraft:air');
  if(historical) {
    // Identical physical staircase for a walking player and a flying allay.
    // No action rewriting, flying player, inventory injection or pickup helper.
    const steps=[{x:2,y:78,z:1},...Array.from({length:3},(_,z)=>({x:3,y:79,z}))];
    for(const p of steps) {
      await f.r.run(`setblock ${p.x} ${p.y} ${p.z} minecraft:stone_slab[type=bottom]`);
      await blockViews(f,p,'minecraft:stone_slab');
    }
  }
  await inventory(f,[]);
  // A second connection replaces the fixture's wire connection. Preserve the
  // Minecraft actor and endpoint; only release the old connector.
  f.c.close(); await f.c.whenClosed();
  const env={...process.env,CRAFTMAX_BODY:f.body};
  if(f.endpoint) {
    env.CRAFTMAX_PROXY_URL=f.endpoint.url;
    env.ADAPTER_TOKEN=f.endpoint.token;
  }
  const child=spawn(process.execPath,[example.pathname,JSON.stringify(source),JSON.stringify(destination)],{env,stdio:'inherit'});
  const timer=setTimeout(()=>child.kill('SIGTERM'),45000);
  const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));}).finally(()=>clearTimeout(timer));
  assert.equal(hash(),before,'example bytes changed during execution');
  console.log(`Unchanged fetch-a-block example sha256=${before}; adapter=${f.data.kind}; exit=${exit.code}; signal=${exit.signal}`);
  assert.equal(exit.code,0,'unchanged example must exit successfully');
  await until(()=>f.o.blockAt(source.x,source.y,source.z)==='air');
  await blockViews(f,source,'minecraft:air');
  await blockViews(f,destination,'minecraft:dirt');
  // Reconnect for a fresh wire inventory read; owner and RCON remain independent.
  if(f.connect) await f.connect();
  else { const {connector}=await import('../conformance/fixture.mjs'); f.c=await connector(); await f.c.next(m=>m.method==='body.appeared'); }
  await inventory(f,[]);
  console.log(`PASS unchanged fetch-a-block example: ${f.data.kind}, source air / destination dirt / empty storage in three views`);
} finally { for(const close of cleanup.reverse()) await close(); }
