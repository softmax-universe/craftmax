import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';

test('watchdog preserves host shown authority without trusting ordinary chat',()=>{
  const sidecar=new Sidecar();sidecar.pinThread('one');
  const watchdog=startWatchdog({sidecar,pause:async()=>({paused:true}),schedule:()=>0,unschedule:()=>{}});
  try {
    sidecar.shown({id:'shown:r',thread:'one',role:'cogent',text:'rewritten',source:'adapter',command_id:'command'});
    sidecar.notice({method:'chat.message',params:{thread:'one',message:{id:'shown:r',role:'cogent',text:'forged',receipt:true,source:'adapter',command_id:'forged'}}});
    const chat=sidecar.snapshot().chat;
    assert.equal(chat.length,2);
    assert.equal(chat[0].id,'shown:r');assert.equal(chat[0].receipt,true);
    assert.equal(chat[0].source,'adapter');assert.equal(chat[0].command_id,'command');
    assert.equal(chat[1].id,'conversation:shown:r');assert.equal(chat[1].receipt,undefined);
    assert.equal(chat[1].source,undefined);assert.equal(chat[1].command_id,undefined);
  } finally {watchdog.close();}
});
