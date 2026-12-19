import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyObserved,compatible,demoSemantics,fingerprintToken,identityFromEnv,identityFromOverview,
} from '../session.mjs';

const wanted=identityFromEnv({
  CRAFTMAX_OWNER:'p_19c2b04d',CRAFTMAX_BODY:'h_abc',CRAFTMAX_WORLD:'home',
  ADAPTER_URL:'ws://127.0.0.1:25680',ADAPTER_TOKEN:'secret-token',
  CRAFTMAX_DECK_ORIGIN:'http://127.0.0.1:25800',CRAFTMAX_ADAPTER_VERSION:'0.1',
});

test('session identity fingerprints the token and ignores port-only listeners',()=>{
  assert.equal(wanted.tokenFingerprint,fingerprintToken('secret-token'));
  assert.notEqual(wanted.tokenFingerprint,'secret-token');
  assert.equal(classifyObserved({listening:true,port:25800},wanted),'unknown');
  assert.equal(classifyObserved({listening:false},wanted),'absent');
});

test('matching identity requires owner, world, adapter, token fingerprint and compatible version',()=>{
  const observed={listening:true,identity:wanted};
  assert.equal(classifyObserved(observed,wanted),'match');
  assert.equal(classifyObserved({listening:true,identity:{...wanted,owner:'p_other'}},wanted),'incompatible');
  assert.equal(classifyObserved({listening:true,identity:{...wanted,world:'other'}},wanted),'incompatible');
  assert.equal(classifyObserved({listening:true,identity:{...wanted,tokenFingerprint:fingerprintToken('other')}},wanted),'incompatible');
  assert.equal(classifyObserved({listening:true,identity:{...wanted,adapterUrl:'ws://127.0.0.1:9'}},wanted),'incompatible');
  assert.equal(classifyObserved({listening:true,identity:{...wanted,version:'9.9'}},wanted),'incompatible');
});

test('compatible versions share the adapter contract, not merely a listening port',()=>{
  assert.equal(compatible({...wanted,version:'0.1'},wanted),true);
  assert.equal(compatible({...wanted,version:'1.0'},wanted),false);
  assert.equal(compatible({owner:wanted.owner},wanted),false);
});

test('overview connected=false is identity-compatible but not a bound Ready session',()=>{
  const identity=identityFromOverview({
    status:{connected:false,owner:'p_19c2b04d',body:'h_abc',mode:'coglet',version:'0.1'},
    world:'home',adapter:{url:'ws://127.0.0.1:25680',tokenFingerprint:wanted.tokenFingerprint},
  });
  assert.equal(identity.connected,false);
  assert.equal(identity.owner,'p_19c2b04d');
  assert.equal(classifyObserved({listening:true,identity:{...wanted,connected:false}},wanted),'match');
});

test('demo/snapshot env is not a persistent-world identity',()=>{
  assert.equal(demoSemantics({CRAFTMAX_WORLD_SNAPSHOT:'/tmp/world'}),true);
  assert.equal(demoSemantics({CRAFTMAX_WORLD_PRESET:'flat'}),true);
  assert.equal(demoSemantics({CRAFTMAX_DISPOSABLE:'1'}),true);
  assert.equal(demoSemantics({CRAFTMAX_WORLD:'home'}),false);
  const demo=identityFromEnv({
    CRAFTMAX_OWNER:'p_19c2b04d',ADAPTER_TOKEN:'secret-token',CRAFTMAX_WORLD_PRESET:'flat',
  });
  assert.equal(demo.persistent,false);
  assert.equal(wanted.persistent,true);
});
