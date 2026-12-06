import {claimsSession} from './claims.mjs';
import {PlayerOwner} from '../owner/player.mjs';
import {runScript} from '../runner.mjs';
import {Connector,endpointConfig} from '../../driver/src/client.mjs';
import {Rcon} from '../../driver/src/rcon.mjs';
import {captureScriptSession} from '../replay/script.mjs';

export function paperSession(story,{replayPath}={}) {
  if(replayPath!==undefined)return captureScriptSession(story,()=>paperSession(story),replayPath);
  if (story?.fixture === 'paper-claims') return claimsSession();
  const host = process.env.MC_HOST ?? '127.0.0.1';
  const owner = new PlayerOwner({host,port:Number(process.env.MC_PORT??25665),username:'StoryOwner'});
  let connector, rcon, pendingRcon;
  let closed = false;
  const lifetime = new AbortController();
  return {
    async collect(step,{signal}) {
      signal.throwIfAborted();
      if (step.view === 'owner') {
        await runScript(owner,step.script,{signal});
        return owner.observe();
      }
      if (step.view === 'wire') {
        if (connector) throw new Error('fixture supports one hello probe per story');
        connector = new Connector(endpointConfig());
        await connector.open();
        signal.throwIfAborted();
        // Never copy the authenticated outgoing frame/token into a transcript.
        const response = await connector.request('hello',{version:step.version,token:connector.token},{id:'story-version'});
        const close = await connector.whenClosed();
        return {request:{method:'hello',version:step.version},response,close,violations:connector.violations};
      }
      if (!rcon) {
        pendingRcon = Rcon.connect({host,port:Number(process.env.RCON_PORT??25675),password:process.env.RCON_PASSWORD,signal:AbortSignal.any([signal,lifetime.signal])});
        const connection = await pendingRcon;
        if (closed) { connection.close(); signal.throwIfAborted(); }
        rcon = connection;
      }
      signal.throwIfAborted();
      return {players:await rcon.run('list')};
    },
    async close() {
      closed = true;
      lifetime.abort(new Error('story fixture closed'));
      connector?.close(); rcon?.close();
      // If connection completes after a timeout, close it rather than leak a late socket.
      pendingRcon?.then(c=>c.close(),()=>{});
      await owner.logOff();
    }
  };
}
