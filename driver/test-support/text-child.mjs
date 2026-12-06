// Real-process crash/restart probe for the product text boundary (no fixture client).
import {Connector, WireError} from '../src/client.mjs';
process.once('message', async ({url, root, body, text}) => {
  const c = new Connector({url, textSafety:{root, context:()=>({owner:'p_owner1',available:true,
    policy:{data_class:'minor',owner_online:true,reply_allowed:true}})}});
  try {
    await c.connect();
    await c.act('mc.reply',body,{text});
    process.send({sent:true});
  } catch (error) {
    process.send({sent:false,wire:error instanceof WireError,message:error.message});
  } finally {
    c.close();
    process.disconnect();
  }
});
