import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Rcon} from '../../driver/src/rcon.mjs';

test('pinned Paper native outline preserves loaded border targets without loading neighbours',async()=>{
  const r=await Rcon.connect({host:process.env.MC_HOST??'127.0.0.1',
    port:Number(process.env.RCON_PORT??25675),password:process.env.RCON_PASSWORD,timeoutMs:60_000});
  try {
    const result=await r.run('cmprotect outline-proof');
    console.log(result);
    assert.match(result,/outline-proof PASS targets=stone,dandelion,scaffolding face=north border=unloaded chunks=unchanged/);
    assert.match(result,/diagonal=hit entity=hit/);
  } finally { r.close(); }
});
