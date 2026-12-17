import {createHash} from 'node:crypto';

export function fingerprintToken(token) {
  if(typeof token!=='string' || !token)throw Error('Adapter token required');
  return createHash('sha256').update(token).digest('hex');
}

export function demoSemantics(env={}) {
  return !!(env.CRAFTMAX_WORLD_SNAPSHOT || env.CRAFTMAX_WORLD_PRESET || env.CRAFTMAX_DISPOSABLE==='1');
}

function adapterUrl(env={}) {
  if(env.ADAPTER_URL) {
    const u=new URL(env.ADAPTER_URL);
    if(!['ws:','wss:'].includes(u.protocol) || u.username || u.password)throw Error('Expected ws adapter URL');
    return u.origin===env.ADAPTER_URL || `${u.origin}${u.pathname}`===env.ADAPTER_URL
      ? `${u.protocol}//${u.host}${u.pathname==='/'?'':u.pathname}` : (()=>{throw Error('Adapter URL must be exact');})();
  }
  return `ws://127.0.0.1:${env.ADAPTER_PORT??25680}`;
}

function deckOrigin(env={}) {
  const value=env.CRAFTMAX_DECK_ORIGIN??'http://127.0.0.1:25800';
  const u=new URL(value);
  if(u.protocol!=='http:' || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) ||
     u.username || u.password || u.origin!==value)throw Error('Expected exact HTTP loopback origin');
  return u.origin;
}

export function identityFromEnv(env={}) {
  const token=env.ADAPTER_TOKEN;
  return {
    owner:env.CRAFTMAX_OWNER||null,
    body:env.CRAFTMAX_BODY||null,
    world:env.CRAFTMAX_WORLD||null,
    adapterUrl:adapterUrl(env),
    tokenFingerprint:token?fingerprintToken(token):null,
    deckOrigin:deckOrigin(env),
    version:env.CRAFTMAX_ADAPTER_VERSION||'0.1',
    persistent:!demoSemantics(env),
  };
}

export function identityFromOverview(overview={}) {
  const status=overview.status??{};
  const adapter=overview.adapter??{};
  return {
    owner:status.owner??overview.owner??null,
    body:status.body??overview.body??null,
    world:overview.world??status.world??null,
    adapterUrl:adapter.url??status.adapterUrl??null,
    tokenFingerprint:adapter.tokenFingerprint??status.tokenFingerprint??null,
    version:status.version??overview.version??null,
    connected:status.connected===true,
    mode:status.mode??null,
  };
}

export function compatible(observed={},wanted={}) {
  if(!observed.owner || observed.owner!==wanted.owner)return false;
  if((wanted.world||null)!==(observed.world||null))return false;
  if(!observed.adapterUrl || observed.adapterUrl!==wanted.adapterUrl)return false;
  if(!observed.tokenFingerprint || observed.tokenFingerprint!==wanted.tokenFingerprint)return false;
  if(!observed.version || observed.version!==wanted.version)return false;
  return true;
}

export function classifyObserved(observed={},wanted={}) {
  if(!observed?.listening)return 'absent';
  if(!observed.identity)return 'unknown';
  return compatible(observed.identity,wanted)?'match':'incompatible';
}
