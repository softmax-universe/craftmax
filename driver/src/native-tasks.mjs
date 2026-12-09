// @ts-check
// Product-only wire/logical correlation. This does not send, admit, retry or
// authorize an action. A queued action is not a running native task.
import {WebSocket} from 'ws';

export class NativeTasks {
  #pending=new Map();
  #eligible=new Map();
  #closed=false;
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
        // The SDK has already done final admission. Record commitment only after
        // the real socket accepted the frame; trace/admit callbacks are too early.
        const result=super.send(data,options,callback);
        tasks.#committed(this,data);
        return result;
      }
    };
  }
  register({id,body,logical,custody,current,stuck}) {
    if(this.#closed || this.#pending.has(id) || this.#pending.size>=128)
      throw Error('native task correlation unavailable');
    const entry={id,body,logical,custody,current,stuck,socket:null};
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
    if(e && frame.method==='mc.goto' && frame.params?.body===e.body)e.socket=socket;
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
    if(!e || e.socket!==socket || e.body!==m.params.body)return;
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
      payload:{task:data.task,pos:structuredClone(data.pos),reason:data.reason}});
  }
  close(){this.#closed=true;this.#pending.clear();this.#eligible.clear();}
}
