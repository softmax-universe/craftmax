import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

test('mesh child launch derives both native ports despite exported outer Paper port',()=>{
 const source=readFileSync(new URL('../../demo/mesh.sh',import.meta.url),'utf8');
 const start=source.indexOf('backend() {');
 assert.ok(start>=0);
 const end=source.indexOf('\n}',start)+2;
 const dir=mkdtempSync(join(tmpdir(),'mesh-port-test-'));
 try{
  const stub=join(dir,'server.sh');
  writeFileSync(stub,'#!/bin/bash\nprintf "%s %s %s %s %s\\n" "$SERVER_NAME" "$MC_PORT" "$PAPER_MC_PORT" "$RCON_PORT" "$ADAPTER_PORT"\n');chmodSync(stub,0o700);
  const script=`set -eu\n${source.slice(start,end)}\nbackend a up\nbackend b up\n`;
  const output=execFileSync('bash',['-c',script],{encoding:'utf8',env:{...process.env,HERE:dir,DIR:dir,BASE:'49665',REGISTRY:'test',PLAYER_KEY:'test',PAPER_MC_PORT:'31266'}});
  assert.deepEqual(output.trim().split('\n'),['demo-a 49665 49666 49675 49680','demo-b 49765 49766 49775 49780']);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
