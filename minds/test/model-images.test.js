import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createModelPort,canonicalJSON,recordingKey} from '../model-port/index.js';
import {critiqueAction} from '../design/critique.js';
import {compileDesign} from '../design/index.js';
import {BAD_COW,REQUEST} from '../test-support/record-creative-critique.mjs';

const image=()=>critiqueAction(compileDesign(BAD_COW),REQUEST,1).action.payload.images[0];
test('optional images preserve text-only keys; inline bytes reach backend as immutable snapshots',async()=>{
  const request={purpose:'vision-test',prompt:'inspect',schema:{type:'boolean'}};
  assert.equal(recordingKey(request),createHash('sha256').update(canonicalJSON(request)).digest('hex'));
  let resolve,received;
  const held=new Promise(r=>{resolve=r;});
  const images=[image()],original=structuredClone(images);
  const port=createModelPort({backend:{async complete(input){received=input;await held;return true;}}});
  const pending=port.dispatch({kind:'llm.complete',correlation_id:'vision',payload:{...request,images}});
  assert.deepEqual(received.images,original);images[0].data='mutated';images.push(original[0]);
  assert.deepEqual(received.images,original);resolve();
  assert.deepEqual(await pending,{kind:'llm.reply',correlation_id:'vision',payload:{reply:true}});
  assert.notEqual(recordingKey({...request,images:original}),recordingKey(request));
});
test('bounded inline image contract refuses remote/local references, extra fields and malformed/oversized bytes',()=>{
  const request={purpose:'vision-test',prompt:'inspect',schema:true},valid=image();
  for(const images of [[],Array(5).fill(valid),{},[{url:'https://example.com/private.png'}],
    [{...valid,path:'/private.png'}],[{...valid,mediaType:'image/svg+xml'}],
    [{...valid,data:'file:///private.png'}],[{...valid,data:'AAAA'}],
    [{...valid,data:valid.data+'='}],[{...valid,data:'A'.repeat(1398108)}]]) {
    assert.throws(()=>recordingKey({...request,images}));
  }
});
