// Explicit synthetic child tests only the actual private IPC scheduler.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OwnerHelper} from './helper.mjs';
test('OwnerHelper rechecks queued receipt admission at actual pipe send',async t=>{
  const code=`
    const readline=require('node:readline');let count=0;
    const send=v=>process.stdout.write(JSON.stringify(v)+'\\n');
    send({ready:true,physical_actuation:true,supported_commands:['menu','follow','stop','status','come here'],config:{}});
    readline.createInterface({input:process.stdin}).on('line',raw=>{
      const {request:r}=JSON.parse(raw);count++;
      if(r.op==='shutdown'){send({stopped:true});process.exit(0);}
      else if(r.op==='hold')setTimeout(()=>send({held:true}),25);
      else send({count});
    });`;
  const errors=[];
  const h=await OwnerHelper.start({binary:process.execPath,args:['-e',code],onLoss:e=>errors.push(e)});
  t.after(()=>h.close());
  let current=true;
  const held=h.exchange({op:'hold'}).then(result=>{current=false;return result;});
  const queued=h.exchange({op:'complete'},{admit:()=>current});
  assert.equal((await held).held,true);
  assert.equal(await queued,null);
  assert.equal((await h.exchange({op:'clock'})).count,2,'cancelled complete never reached child');
  assert.deepEqual(await h.close(),{code:0,signal:null});assert.deepEqual(errors,[]);
});
