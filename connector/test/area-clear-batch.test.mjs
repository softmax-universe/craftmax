import test from 'node:test';
import assert from 'node:assert/strict';
import {CLEAR_BATCH_CELLS,nextBatch,creditBatch} from '../area-clear-batch.mjs';

const cell=(x,y=5,z=0)=>({x,y,z,outcome:'pending',receipt:null});
const strip=(length=128)=>Array.from({length},(_,x)=>cell(x));
const receipt=(batch,skipped=batch.map(({x,y,z})=>({pos:{x,y,z},code:'already_air'})))=>({
  source:'adapter',id:'native-air',result:{status:'done',code:'area_cleared',
    evidence:{changed:[],skipped,completed:0}}});

test('large straight strips coalesce at most 32 exact cells in either direction',()=>{
  assert.equal(CLEAR_BATCH_CELLS,32);
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const cells=Array.from({length:128},(_,i)=>cell(dx*i,5,dz*i));
    const batch=nextBatch(cells,0,true);
    assert.equal(batch.length,32);assert.deepEqual(batch,cells.slice(0,32));
    assert.equal(nextBatch(cells,120,true).length,8);
    assert.ok(batch.every(c=>c.outcome==='pending'&&c.receipt===null));
  }
});

test('small jobs stay single-cell, even at the 96-cell boundary',()=>{
  for(const n of [1,32,96])assert.deepEqual(nextBatch(strip(n),0),[cell(0)]);
  assert.equal(nextBatch(strip(97),0,true).length,32);
});

test('coalescing stops at turns, coordinate holes, layer changes and confirmed coverage',()=>{
  for(const replacement of [cell(2,5,1),cell(3),cell(2,4),
    {...cell(2),outcome:'removed'},{...cell(2),outcome:'skipped'}]) {
    const cells=strip();cells[2]=replacement;
    assert.deepEqual(nextBatch(cells,0,true),cells.slice(0,2));
  }
  const cells=strip();cells[1]=cell(2);
  assert.deepEqual(nextBatch(cells,0,true),[cells[0]]);
});

test('unknown cells remain native work; only complete per-cell air receipts credit a strip',()=>{
  const cells=strip();cells[1].outcome='unknown';
  const batch=nextBatch(cells,0,true);
  assert.equal(batch.length,32);
  assert.equal(creditBatch(batch,receipt(batch),['minecraft:dirt']),null);
  assert.ok(batch.every(c=>c.outcome==='skipped'&&c.code==='already_air'&&c.receipt.id==='native-air'));
  assert.ok(cells.slice(32).every(c=>c.outcome==='pending'&&c.receipt===null));
});

test('empty, incomplete, duplicate and foreign air receipts cannot certify missing coverage',()=>{
  for(const alter of [rows=>[],rows=>rows.slice(0,-1),
    rows=>[rows[0],...rows.slice(0,-1)],rows=>[...rows.slice(0,-1),{pos:{x:999,y:5,z:0},code:'already_air'}]]) {
    const batch=nextBatch(strip(),0),r=receipt(batch);
    r.result.evidence.skipped=alter(r.result.evidence.skipped);
    assert.equal(creditBatch(batch,r,['minecraft:dirt']),'invalid_receipt');
    assert.ok(batch.every(c=>c.outcome==='unknown'&&c.receipt===null));
  }
});
 test('only explicit creative mode expands survival eight-cell batches',()=>{
  for(const mode of [undefined,false,null,1,'true'])assert.equal(nextBatch(strip(),0,mode).length,8);
  assert.equal(nextBatch(strip(),0,true).length,32);
 });
