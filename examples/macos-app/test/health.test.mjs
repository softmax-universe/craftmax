import test from 'node:test';
import assert from 'node:assert/strict';
import {health,STALE_MS} from '../health.mjs';

const ready={
  adapterConnected:true,runtimeReady:true,
  stream:{status:'snapshot',lastEventAt:1_000,snapshotAt:1_000},
  binding:{ownerOk:true,helperOk:true},
  commandPath:{admitted:true,rendered:true},
  now:1_000,
};

test('a listening process is not Ready without adapter, runtime, stream and binding',()=>{
  assert.equal(health({...ready,adapterConnected:false,runtimeReady:false,
    stream:{status:'none'},binding:{ownerOk:false,helperOk:false},
    commandPath:null,listening:true}).state,'starting');
  assert.equal(health({...ready,adapterConnected:false,listening:true,
    stream:{status:'none'}}).state,'disconnected');
  assert.equal(health({...ready,runtimeReady:false}).state,'disconnected');
  assert.equal(health({...ready,binding:{ownerOk:false,helperOk:true}}).state,'disconnected');
  assert.equal(health({...ready,binding:{ownerOk:true,helperOk:false}}).state,'disconnected');
  assert.equal(health(ready).state,'ready');
});

test('failed components are failed with retry, not silent Ready',()=>{
  const result=health({...ready,failed:'adapter handshake rejected'});
  assert.equal(result.state,'failed');
  assert.equal(result.retry,true);
  assert.match(result.detail,/adapter handshake rejected/);
});

test('stale UI event stream is stale even when sockets still listen',()=>{
  const stream={status:'snapshot',lastEventAt:0,snapshotAt:0};
  const result=health({...ready,stream,now:STALE_MS+1,listening:true});
  assert.equal(result.state,'stale');
  assert.equal(result.retry,true);
  assert.equal(health({...ready,stream:{status:'lost',lastEventAt:1_000,snapshotAt:1_000}}).state,'stale');
});

test('command admitted but not rendered cannot appear healthy',()=>{
  const result=health({...ready,commandPath:{admitted:true,rendered:false}});
  assert.equal(result.state,'disconnected');
  assert.match(result.detail,/not rendered|delivery/i);
  assert.equal(health({...ready,commandPath:null}).state,'ready');
});
