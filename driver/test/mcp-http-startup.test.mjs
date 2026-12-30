import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startMcpHttp} from '../src/mcp-http.mjs';

test('HTTP CLI refuses invalid configuration and occupied listener before adapter custody',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'mcp-startup-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const tokenFile=join(directory,'token');await writeFile(tokenFile,'fixture_startup_bearer_token_123456789',{mode:0o600});
  const adapter=new WebSocketServer({host:'127.0.0.1',port:0});await once(adapter,'listening');
  let connections=0;adapter.on('connection',ws=>{connections++;ws.close();});
  t.after(()=>new Promise(r=>adapter.close(r)));
  const occupied=await startMcpHttp({}, {port:0,tokenFile,ready:()=>false});
  t.after(()=>occupied.close());
  const response=await fetch(`http://127.0.0.1:${occupied.address.port}/mcp`,{method:'POST',headers:{authorization:'Bearer fixture_startup_bearer_token_123456789','x-craftmax-generation':'1'}});
  assert.equal(response.status,503);assert.equal(occupied.fence.generation,0);
  for(const args of [
    ['--http','0.0.0.0:8787','--token-file',tokenFile],
    ['--http','127.0.0.1:0','--token-file',join(directory,'absent')],
    ['--http',`127.0.0.1:${occupied.address.port}`,'--token-file',tokenFile]
  ]) {
    const child=spawn(process.execPath,[new URL('../bin/craftmax-mcp.mjs',import.meta.url).pathname,...args],{env:{...process.env,MC_HOST:'127.0.0.1',ADAPTER_PORT:String(adapter.address().port),ADAPTER_TOKEN_FILE:tokenFile},stdio:'ignore'});
    const timer=setTimeout(()=>child.kill(),5000);
    const [code]=await once(child,'exit');clearTimeout(timer);
    assert.equal(code,1);assert.equal(connections,0);
  }
});
