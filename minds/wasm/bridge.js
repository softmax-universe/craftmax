import { step } from '../core/index.js';

// Frozen common profile only (no floats, tags, bytes, indefinite lengths). Inputs
// carry the original normalized JSON as text so fractional receipt positions do
// not change the runtime's integer-only CBOR contract.
export function decode(hex) {
  const b=hex.match(/../g)?.map(x=>parseInt(x,16))??[]; let p=0;
  const take=()=>{if(p>=b.length)throw Error('truncated CBOR');return b[p++];};
  function value(depth=0) {
    if(depth>64)throw Error('CBOR depth');
    const h=take(), major=h>>5, a=h&31;
    if(major===7){if(a===20)return false;if(a===21)return true;if(a===22)return null;throw Error('CBOR simple');}
    let n=a;
    if(a>=24){const len={24:1,25:2,26:4,27:8}[a];if(!len)throw Error('CBOR length');n=0;for(let i=0;i<len;i++)n=n*256+take();}
    if(!Number.isSafeInteger(n))throw Error('CBOR integer range');
    if(major===0)return n;if(major===1)return -1-n;
    if(major===3){let s='';for(let i=0;i<n;i++)s+='%'+take().toString(16).padStart(2,'0');return decodeURIComponent(s);}
    if(major===4)return Array.from({length:n},()=>value(depth+1));
    if(major===5){const o={};for(let i=0;i<n;i++){const k=value(depth+1);if(typeof k!=='string'||Object.hasOwn(o,k))throw Error('CBOR map');Object.defineProperty(o,k,{value:value(depth+1),enumerable:true});}return o;}
    throw Error('CBOR type');
  }
  const out=value();if(p!==b.length)throw Error('trailing CBOR');return out;
}
export function encode(v) {
  const b=[];
  function head(m,n){if(n<24)b.push(m*32+n);else{const len=n<=255?1:n<=65535?2:n<=4294967295?4:8;b.push(m*32+{1:24,2:25,4:26,8:27}[len]);for(let i=len-1;i>=0;i--)b.push(Math.floor(n/256**i)%256);}}
  function put(x){
    if(x===null){b.push(246);return;}if(typeof x==='boolean'){b.push(x?245:244);return;}
    if(typeof x==='number'){if(!Number.isSafeInteger(x))throw Error('CBOR requires safe integer');head(x<0?1:0,x<0?-1-x:x);return;}
    if(typeof x==='string'){const s=unescape(encodeURIComponent(x));head(3,s.length);for(let i=0;i<s.length;i++)b.push(s.charCodeAt(i));return;}
    if(Array.isArray(x)){head(4,x.length);for(const e of x)put(e);return;}
    if(x&&typeof x==='object'){
      // RFC 8949 deterministic profile: length-first encoded key order.
      const keys=Object.keys(x).map(k=>[k,encode(k)]).sort((a,b)=>a[1].length-b[1].length||(a[1]<b[1]?-1:a[1]>b[1]?1:0));
      head(5,keys.length);for(const [k]of keys){put(k);put(x[k]);}return;
    }
    throw Error('CBOR value');
  }
  put(v);return b.map(x=>x.toString(16).padStart(2,'0')).join('');
}
export const cogletId='coglet:'+'c'.repeat(64);
export function effect(action,time) {
  const id=Number(action.correlation_id.split(':').at(-1)).toString(16).padStart(32,'0');
  return {id,coglet:cogletId,capability:action.kind,args:{body:action.body,...action.payload},deadline:time+10000000,correlation_id:id};
}
export function run(hex,number,time) {
  // All mutable reducer memory is read from the transactional filesystem on each
  // invocation, never captured in the pre-initialized image or a warm instance.
  const events=decode(hex);
  if(events.length!==1||events[0].kind!=='craftmax.replay')throw Error('one replay event required');
  return runJson(events[0].payload.json,number,time);
}
export function runJson(json,number,time) {
  const input=JSON.parse(json), stored=hostRead();
  if(number!==0&&stored===null)throw Error('missing persisted memory');
  const memory=stored===null?input.initial:JSON.parse(stored);
  if(!memory)throw Error('missing initial memory');
  const out=step(input.event,memory);
  for(const a of out.actions){if(!a.kind.startsWith('mc.'))throw Error('live model path forbidden');hostEmit(encode(effect(a,time)));}
  hostSave(JSON.stringify(out.memory),JSON.stringify(out));
}
// Prevent accidental entropy/clock use in future bundled skills. No Date intrinsic
// is installed; QuickJS random initialization is explicitly patched at build time.
delete Math.random;
globalThis.runJson=runJson;
