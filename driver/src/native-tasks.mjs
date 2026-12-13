// @ts-check
// Product-only wire/logical correlation. This does not send, admit, retry or
// authorize an action. A queued action is not a running native task.
import {WebSocket} from 'ws';
import {TlsSocket} from './transport.mjs';
const same=(a,b)=>JSON.stringify(a,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
 ===JSON.stringify(b,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);

export class NativeTasks {
  #pending=new Map();
  #eligible=new Map();
  #closed=false;
  tlsSocket(url,options) {
    const tasks=this;
    const Tracked=class extends TlsSocket {
      constructor(){super(url,options);this.on('message',raw=>tasks.#incoming(this,raw));}
      send(data,options=undefined,callback=undefined){
        if(typeof options==='function'){callback=options;options=undefined;}
        return super.send(data,options,error=>{
          let failure=error;
          // Local native write completion is not a remote action receipt.
          try{if(!failure)tasks.#committed(this,String(data));}
          catch(error){failure=error;}
          if(failure){tasks.close();this.terminate();}
          callback?.(failure);
        });
      }
    };
    return new Tracked();
  }
  socketClass() {
    const tasks=this;
    return class extends WebSocket {
      constructor(url,options){
        super(url,options);
        // Install before the SDK's trace/notification handlers. Late terminals
        // retire tasks synchronously, not in an await continuation afterwards.
        this.on('message',raw=>tasks.#incoming(this,raw));
      }
      send(data,options=undefined,callback=undefined) {
        // ws.send can return OPEN before compression/underlying write fails.
        // Its successful write callback, not return/admission/trace, proves
        // local acceptance of this frame. Still not a remote receipt.
        if(typeof options==='function'){callback=options;options=undefined;}
        const raw=String(data);
        return super.send(data,options,error=>{
          let failure=error;
          try{if(!failure)tasks.#committed(this,raw);}
          catch(error){failure=error;}
          if(failure){tasks.close();this.terminate();}
          callback?.(failure);
        });
      }
    };
  }
  register({id,body,logical,custody,current,stuck,method='mc.goto',payload=undefined,committed=undefined}) {
    if(committed!==undefined&&(typeof committed!=='function'||payload===undefined))
      throw Error('commitment requires callback and exact expected payload');
    // structuredClone may invoke accessors: perform reentrant work BEFORE the
    // final insertion guard, never resurrect a closed/full/replaced registry.
    const expected=structuredClone(payload);
    if(this.#closed || this.#pending.has(id) || this.#pending.size>=128)
      throw Error('native task correlation unavailable');
    const entry={id,body,logical,custody,current,stuck,method,payload:expected,committed,socket:null};
    this.#pending.set(id,entry);
    // Identity-bound retirement cannot erase a later binding with the same ID.
    return ()=>{
      if(this.#pending.get(id)===entry)this.#pending.delete(id);
      for(const [seq,e] of this.#eligible)if(e===entry)this.#eligible.delete(seq);
    };
  }
  #committed(socket,raw) {
    if(socket.readyState!==WebSocket.OPEN)return;
    let frame;try{frame=JSON.parse(String(raw));}catch{return;}
    if(!frame || typeof frame!=='object' || Array.isArray(frame))return;
    const e=this.#pending.get(frame.id);
    if(!e || e.socket || frame.method!==e.method || frame.params?.body!==e.body
      || e.payload!==undefined&&!same(frame.params.args,e.payload))return;
    // Install before reentrant callbacks. This observes local socket acceptance,
    // never remote receipt/authorization. Failure after send remains uncertain.
    e.socket=socket;
    try{
      const callback=e.committed,observed=callback?.();
      if(observed&&typeof observed.then==='function'){
        Promise.resolve(observed).catch(()=>{});
        throw Error('native commitment observer must be synchronous');
      }
    }catch(error){this.close();throw error;}
  }
  #incoming(socket,raw){
    let m;try{m=JSON.parse(String(raw));}catch{return;}
    if(!m || typeof m!=='object' || Array.isArray(m))return;
    if(m.id!==undefined && (m.result || m.error)){
      const e=this.#pending.get(m.id);
      if(e?.socket===socket)this.#pending.delete(m.id);
    }
    if(m.method!=='mc.stuck')return;
    const e=this.#pending.get(m.params?.data?.task);
    if(!e || e.method!=='mc.goto' || typeof e.stuck!=='function' || e.socket!==socket || e.body!==m.params.body)return;
    if(this.#eligible.size>=128){this.close();return;}
    this.#eligible.set(m.params.seq,e);
  }
  observe(message,custody,socket) {
    if(this.#closed || message.method!=='mc.stuck')return;
    const {body,data}=message.params,entry=this.#pending.get(data.task);
    if(!entry || this.#eligible.get(message.params.seq)!==entry || !entry.socket
      || entry.socket!==socket || entry.body!==body || entry.custody!==custody)return;
    // Consume BEFORE invoking any host callback, including current(), which may
    // synchronously catch up more observations. Never recursively reuse a task.
    this.#pending.delete(data.task);
    this.#eligible.delete(message.params.seq);
    if(!entry.current())return;
    entry.stuck({kind:'mc.stuck',body,correlation_id:entry.logical,
      payload:{task:data.task,pos:structuredClone(data.pos),reason:data.reason}},message.params.seq);
  }
  close(){this.#closed=true;this.#pending.clear();this.#eligible.clear();}
}
