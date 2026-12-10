import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {OwnerReplyGate} from '../reply-filter/owner.js';
import {rules} from '../reply-filter/index.js';

const policy={data_class:'minor',reply_chars:{minor:120,adult:240},owner_online:true,reply_allowed:true};
const text=rules.templates.ack;
const action=(body='h1',id='r1',line=text)=>({kind:'mc.reply',body,correlation_id:id,payload:{text:line}});
const context=body=>({owner:'owner-A',available:['h1','h2'].includes(body),policy});
const receipt=(a,code='shown')=>({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,
  payload:{status:code==='moderation_dropped'?'rejected':'done',code}});
function fixture(t,owner='owner-A') {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'reply-gate-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return {root,gate:new OwnerReplyGate(root,owner)};
}

test('owner-wide correlated drop suppresses the same line on another helper and after process restart',async t=>{
  const {root,gate}=fixture(t);let sends=0;
  const send=async a=>{sends++;return receipt(a,'moderation_dropped');};
  assert.equal((await gate.send(action(),context,send,{purpose:'template'})).sent,true);
  assert.equal((await gate.send(action('h2','r2'),context,send,{purpose:'template'})).sent,false);
  assert.equal(sends,1);
  const child=spawnSync(process.execPath,['--input-type=module','-e',
    `import {OwnerReplyGate} from ${JSON.stringify(new URL('../reply-filter/owner.js',import.meta.url).href)};
     const g=new OwnerReplyGate(process.argv[1],'owner-A');
     if(g.filter(process.argv[2],${JSON.stringify(policy)},'template').text!==null)process.exit(1);`,root,text],{encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  assert.equal(new OwnerReplyGate(root,'owner-B').filter(text,policy,'template').text,text);
  const files=fs.readdirSync(root,{recursive:true});
  assert.equal(files.some(p=>p.includes(text)||p.includes('owner-A')),false);
  for(const file of files)if(fs.statSync(path.join(root,file)).isFile())assert.equal(fs.readFileSync(path.join(root,file),'utf8'),'');
});

test('both classes, invalid context, presence and permission are enforced immediately before delivery',async t=>{
  const {gate}=fixture(t);let sent=0;
  for(const change of [{owner_online:false},{reply_allowed:false},{data_class:'unknown'},{reply_chars:{minor:2}}]) {
    assert.equal((await gate.send(action(),()=>({...context('h1'),policy:{...policy,...change}}),async a=>{sent++;return receipt(a);})).sent,false);
  }
  for(const ctx of [{...context('h1'),owner:'owner-B'},{...context('h1'),available:false}])
    assert.equal((await gate.send(action(),()=>ctx,()=>{throw Error('must not send');})).sent,false);
  for(const data_class of ['minor','adult']) {
    const out=await gate.send(action('h1',data_class,'https://evil.invalid'),()=>({...context('h1'),policy:{...policy,data_class}}),async a=>{
      sent++;assert.equal(a.payload.text,rules.fallback);return receipt(a);
    });
    assert.equal(out.decision,'replace');assert.equal(out.sent,true);
  }
  assert.equal(sent,2);
});

test('default model purpose cannot forge completion, explicit trusted template can',async t=>{
  const {gate}=fixture(t);
  const out=await gate.send(action('h1','r1',rules.templates.done),context,async a=>{
    assert.equal(a.payload.text,rules.fallback);return receipt(a);
  });
  assert.equal(out.rule,'game-only');
  await gate.send(action('h1','r2',rules.templates.done),context,async a=>{
    assert.equal(a.payload.text,rules.templates.done);return receipt(a);
  },{purpose:'template'});
});

test('correlated proven pre-send refusal releases its reservation across gate restart',async t=>{
  const {root,gate}=fixture(t);
  const out=await gate.send(action(),context,async a=>({kind:'text.not_sent',body:a.body,correlation_id:a.correlation_id}),{purpose:'template'});
  assert.equal(out.sent,false);assert.equal(out.rule,'not-sent');assert.equal(out.receipt,null);
  const restarted=new OwnerReplyGate(root,'owner-A');
  assert.equal((await restarted.send(action('h2','new'),context,async a=>receipt(a),{purpose:'template'})).sent,true);
});

test('mismatched local refusal cannot release an uncertain reservation',async t=>{
  for(const field of ['body','correlation_id']) {
    const {root,gate}=fixture(t);
    await assert.rejects(gate.send(action(),context,async a=>({...a,kind:'text.not_sent',[field]:'wrong'}),{purpose:'template'}));
    assert.equal(new OwnerReplyGate(root,'owner-A').filter(text,policy,'template').text,null);
  }
});

test('timeout, rejected sender and mismatched receipt retain a durable uncertain-text fence',async t=>{
  for(const mode of ['throw','wrong-body','wrong-id','wrong-kind','malformed']) {
    const {root,gate}=fixture(t);
    await assert.rejects(gate.send(action(),context,async a=>{
      if(mode==='throw')throw Error('transport lost');
      const r=receipt(a);
      if(mode==='wrong-body')r.body='h2';
      if(mode==='wrong-id')r.correlation_id='other';
      if(mode==='wrong-kind')r.kind='llm.reply';
      if(mode==='malformed')r.payload={code:'shown'};
      return r;
    },{purpose:'template'}));
    assert.equal(new OwnerReplyGate(root,'owner-A').filter(text,policy,'template').text,null,mode);
  }
});

test('known non-drop receipts release reservation, rewrites are not retried or banned',async t=>{
  const {root,gate}=fixture(t);
  for(const code of ['shown','killed']) {
    const out=await gate.send(action('h1',code),context,async a=>{
      const r=receipt(a,code);if(code==='killed')r.payload.status='rejected';
      r.payload.evidence={moderation:'rewritten',shown:'never trust this as a proposed line'};return r;
    },{purpose:'template'});
    assert.equal(out.sent,true);
    assert.equal(new OwnerReplyGate(root,'owner-A').filter(text,policy,'template').text,text);
  }
});

test('queue rechecks live policy and owner bans rather than capturing pre-await state',async t=>{
  const {gate}=fixture(t);let release,entered;
  const started=new Promise(r=>{entered=r;});const held=new Promise(r=>{release=r;});
  const a=gate.send(action(),context,async a=>{entered();await held;return receipt(a,'moderation_dropped');},{purpose:'template'});
  await started;
  const b=gate.send(action('h2','r2'),context,()=>{throw Error('repeat leaked');},{purpose:'template'});
  release();await a;assert.equal((await b).sent,false);
  assert.equal(gate.counts.repeat,1);
  let online=true;
  const waiting=gate.send(action('h2','policy-change',rules.templates.howto),
    body=>({...context(body),policy:{...policy,owner_online:online}}),()=>{throw Error('stale policy');});
  online=false;
  assert.equal((await waiting).sent,false);
  const original=action('h2','r3',rules.templates.howto);
  const result=gate.send(original,context,async a=>{assert.equal(a.payload.text,rules.templates.howto);return receipt(a);});
  original.payload.text='https://evil.invalid';
  assert.equal((await result).sent,true,'caller cannot mutate queued action');
});

test('separate instances cannot concurrently send the same owner text',async t=>{
  const {root,gate}=fixture(t);let release,entered;
  const held=new Promise(r=>{release=r;});const started=new Promise(r=>{entered=r;});
  const first=gate.send(action(),context,async a=>{entered();await held;return receipt(a);},{purpose:'template'});
  await started;
  const second=new OwnerReplyGate(root,'owner-A');
  assert.equal((await second.send(action('h2','r2'),context,()=>{throw Error('concurrent repeat');},{purpose:'template'})).sent,false);
  release();await first;
  assert.equal(second.filter(text,policy,'template').text,text);
});

test('drop fallback is independently checked and cannot recur after its own drop',async t=>{
  const {gate}=fixture(t);let sends=0;
  await gate.send(action('h1','r1','unsafe unknown prose'),context,async a=>{
    sends++;assert.equal(a.payload.text,rules.fallback);return receipt(a,'moderation_dropped');
  });
  assert.equal((await gate.send(action('h2','r2','other unsafe prose'),context,()=>{sends++;})).sent,false);
  assert.equal(sends,1);
});

test('malformed actions, symlink/corrupt ledger and write failures fail closed',async t=>{
  const {root,gate}=fixture(t);
  for(const a of [{...action(),kind:'villager.say'},{...action(),body:''},{...action(),correlation_id:''}])
    await assert.rejects(gate.send(a,context,()=>{throw Error('must not send');}));
  const link=path.join(root,'link');fs.symlinkSync(root,link);
  assert.throws(()=>new OwnerReplyGate(link,'owner-A'),/unsafe/);
  const dir=path.join(root,fs.readdirSync(root).find(n=>n.startsWith('owner-')));
  fs.writeFileSync(path.join(dir,'unexpected'),'corrupt');
  assert.throws(()=>new OwnerReplyGate(root,'owner-A'),/invalid/);
  fs.rmSync(path.join(dir,'unexpected'));
  fs.rmSync(dir,{recursive:true});
  await assert.rejects(gate.send(action(),context,()=>{throw Error('must not send');},{purpose:'template'}));
});
test('SIGKILL during delivery leaves an uncertain-text fence; completed drop survives SIGKILL',t=>{
  for(const phase of ['during','after-drop']) {
    const {root}=fixture(t);
    const script=`import {OwnerReplyGate} from ${JSON.stringify(new URL('../reply-filter/owner.js',import.meta.url).href)};
      const g=new OwnerReplyGate(process.argv[1],'owner-A');
      await g.send(${JSON.stringify(action())},()=>(${JSON.stringify(context('h1'))}),async a=>{
        if(process.argv[2]==='during')process.kill(process.pid,'SIGKILL');
        return ${JSON.stringify(receipt(action(),'moderation_dropped'))};
      },{purpose:'template'});
      process.kill(process.pid,'SIGKILL');`;
    const child=spawnSync(process.execPath,['--input-type=module','-e',script,root,phase],{encoding:'utf8',timeout:10000});
    assert.equal(child.signal,'SIGKILL',child.stderr);
    const restarted=new OwnerReplyGate(root,'owner-A');
    assert.equal(restarted.filter(text,policy,'template').text,null,phase);
  }
});

test('NFKC and case-equivalent dropped text stays blocked without persisting plaintext',async t=>{
  const {gate}=fixture(t);
  await gate.send(action(),context,async a=>receipt(a,'moderation_dropped'),{purpose:'template'});
  const variant=text.toUpperCase().replace(/[A-Z]/g,c=>String.fromCodePoint(c.codePointAt(0)+0xfee0));
  assert.equal(gate.filter(variant,policy,'template').rule,'repeat');
  assert.equal(gate.filter(variant,policy,'template').text,null);
});
