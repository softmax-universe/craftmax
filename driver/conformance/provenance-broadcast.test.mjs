// Real plugin-channel acceptance. Run on an owned disposable demo/server.sh node:
// CRAFTMAX_PROVENANCE_BROADCAST=true (and again false) at server start;
// CRAFTMAX_EXPECT_BROADCAST=true (or false) node --test this-file.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture, until, sleep} from './fixture.mjs';
import {setBlock, setHand, result, blockViews} from './blocks-fixture.mjs';

const channel='softmax:agent_blocks';
const enabled=process.env.CRAFTMAX_EXPECT_BROADCAST!=='false';
const pack=({x,y,z})=>(BigInt(x & 0x3ffffff)<<38n)|(BigInt(z & 0x3ffffff)<<12n)|BigInt(y & 0xfff);
function decode(data) {
  const op=data.readUInt8(0);
  if(op===0) {assert.equal(data.length,1);return {op};}
  if(op===1) {
    const id=data.readInt32BE(1), n=data.readUInt16BE(5);
    assert.equal(data.length,7+n);
    return {op,id,name:data.subarray(7).toString('utf8')};
  }
  if(op===4) {assert.equal(data.length,9);return {op,x:data.readInt32BE(1),z:data.readInt32BE(5)};}
  assert.ok(op===2 || op===3,`unknown operation ${op}`);
  const n=data.readInt32BE(1), stride=op===2?12:8;
  assert.equal(data.length,5+n*stride);
  const rows=[];
  for(let i=0;i<n;i++) {
    const at=5+i*stride, pos=data.readBigUInt64BE(at);
    rows.push({pos,...(op===2?{tag:data.readInt32BE(at+8)}:{})});
  }
  return {op,rows};
}
function register(f,name) {
  f.o.bot._client.write('custom_payload',{channel:'minecraft:register',data:Buffer.from(name)});
}
function unregister(f) {
  f.o.bot._client.write('custom_payload',{channel:'minecraft:unregister',data:Buffer.from(channel)});
}

test(`Paper committed provenance channel (${enabled?'enabled':'disabled'})`,async t=>{
  const f=await fixture(t),messages=[];
  f.o.bot._client.on('custom_payload',packet=>{
    if(packet.channel===channel) messages.push(decode(packet.data));
  });
  const target={x:4,y:78,z:0};
  await setBlock(f,target,'minecraft:air');
  await setHand(f,'minecraft:dirt',4);
  // A valid but misspelled registration must not opt a client in.
  register(f,'softmax:agent_block');
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt'}),'done','placed');
  await blockViews(f,target,'minecraft:dirt');
  await sleep(250);assert.deepEqual(messages,[],'malformed registration must receive nothing');
  result(await f.c.act('mc.dig',f.body,{...target}),'done','broken');
  register(f,channel);
  if(enabled) await until(()=>messages.some(m=>m.op===0));
  else await sleep(250);
  messages.length=0;
  // Protection cancellation must not publish even a transient synthetic placement.
  assert.match(await f.r.run('cmprotect survival-place-deny'),/mode=survival-place-deny/);
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt'}),'failed','interrupted');
  await blockViews(f,target,'minecraft:air');
  assert.match(await f.r.run('cmprotect status'),/last=survival:place:deny/);
  await sleep(250);assert.deepEqual(messages,[],'refused synthetic placement must not publish');
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt'}),'done','placed');
  await blockViews(f,target,'minecraft:dirt');
  if(enabled) {
    const add=await until(()=>messages.find(m=>m.op===2 && m.rows.some(r=>r.pos===pack(target))));
    const row=add.rows.find(r=>r.pos===pack(target));
    assert.equal(row.tag & 1,0,'server rows never have claimed bit');
    const def=messages.find(m=>m.op===1 && m.id===(row.tag>>>1));
    assert.equal(def?.name,f.body,'only helper body id, not human identity, is public');
    assert.ok(messages.indexOf(def)<messages.indexOf(add),'definition precedes add');
  }
  result(await f.c.act('mc.dig',f.body,{...target}),'done','broken');
  await blockViews(f,target,'minecraft:air');
  if(enabled) await until(()=>messages.some(m=>m.op===3 && m.rows.some(r=>r.pos===pack(target))));
  else {await sleep(250);assert.deepEqual(messages,[],'disabled default has no plugin-channel traffic');}
  // Re-register after a committed placement must snapshot the same ledger.
  unregister(f);await sleep(100);messages.length=0;
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt'}),'done','placed');
  await sleep(250);assert.deepEqual(messages,[],'unregistered client receives no additions');
  register(f,channel);
  if(enabled) {
    await until(()=>messages.some(m=>m.op===2 && m.rows.some(r=>r.pos===pack(target))));
    assert.equal(messages[0].op,0,'registration resets before snapshot');
  } else {await sleep(250);assert.deepEqual(messages,[]);}
  result(await f.c.act('mc.dig',f.body,{...target}),'done','broken');
});
