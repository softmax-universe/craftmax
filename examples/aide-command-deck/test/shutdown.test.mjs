import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';

// Execute the launcher's exact cleanup closure with owned resources; no model or Paper.
test('launcher teardown continues after pending settings registry restoration fails',async()=>{
  const source=readFileSync(new URL('../run-v4.mjs',import.meta.url),'utf8');
  const closeSource=source.slice(source.indexOf('  let closing;'),source.indexOf('  try {\n    await once(server.listen'));
  const server=createServer();await once(server.listen(0,'127.0.0.1'),'listening');
  const calls=[];
  const fail=()=>{calls.push('settings');throw Object.assign(Error('registry restoration failed'),{code:'EISDIR'});};
  const resource=(name,method='close')=>({[method](){calls.push(name);}});
  const build=Function('clearInterval','refreshTimer','watchdog','settings','hud','sidecar','bridge','controller','relay','beforeBootstrap','server','rmSync','privateDir','console',closeSource+'\nreturn close;');
  const close=build(()=>calls.push('timer'),null,resource('watchdog'),{close:fail},resource('hud'),resource('sidecar'),{skillController:resource('skills'),stop(){calls.push('bridge');}},resource('controller','stop'),resource('relay'),process.env.AIDE_BOOTSTRAP,server,()=>calls.push('remove'),'fixture',{error:()=>calls.push('error')});
  try {
    await close();await close();
    assert.equal(server.listening,false);
    assert.deepEqual(calls,['timer','watchdog','settings','error','hud','sidecar','skills','bridge','controller','relay','remove']);
  } finally {server.closeAllConnections();server.close();}
});
