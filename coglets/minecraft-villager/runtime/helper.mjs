// Private LOCAL owner-helper coordinator. Parent owns physical Surface custody.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';

export class OwnerHelper {
  #child; #auth=randomBytes(32).toString('hex'); #pending; #buffer=''; #onLoss;
  #expected=false; #exit; #ready; #timer; #closed=false; #closing=false;
  #queue=Promise.resolve(); #queued=0;
  config;
  static async start(options) {
    const h=new OwnerHelper(options);
    try {
      const ready=await h.#ready;
      if(ready.ready!==true||ready.physical_actuation!==true||JSON.stringify(ready.supported_commands)!=='["menu","follow","stop","status","come here"]')
        throw Error('invalid owner helper admission');
      h.config=ready.config;
      return h;
    }catch(error){h.abort();await h.#exit;throw error;}
  }
  constructor({binary,args,onLoss}) {
    this.#onLoss=onLoss;
    this.#child=spawn(binary,args,{stdio:['pipe','pipe','pipe'],env:{LANG:'C',TMPDIR:process.env.TMPDIR??'',CRAFTMAX_HELPER_PARENT_TOKEN:this.#auth}});
    this.#ready=this.#wait();
    this.#exit=new Promise(resolve=>this.#child.once('close',(code,signal)=>{
      if(!this.#expected||code!==0||signal)this.#fail();
      resolve({code,signal});
    }));
    this.#child.on('error',()=>this.#fail());
    this.#child.stdin.on('error',()=>this.#fail());
    this.#child.stderr.on('data',()=>{}); // Never relay private logs.
    this.#child.stdout.on('data',chunk=>{
      this.#buffer+=chunk.toString('utf8');
      if(Buffer.byteLength(this.#buffer)>32768){this.#fail();return;}
      const end=this.#buffer.indexOf('\n');if(end<0)return;
      if(end!==this.#buffer.length-1||!this.#pending){this.#fail();return;}
      let value;try{value=JSON.parse(this.#buffer);}catch{this.#fail();return;}
      this.#buffer='';const p=this.#pending;this.#pending=null;clearTimeout(p.timer);p.resolve(value);
    });
  }
  #wait(){return new Promise((resolve,reject)=>{this.#pending={resolve,reject,timer:setTimeout(()=>this.#fail(),30000)};});}
  #fail(){
    if(this.#closed)return;this.#closed=true;clearTimeout(this.#timer);
    this.#onLoss?.(Error('owner helper authority lost'));
    if(this.#pending){clearTimeout(this.#pending.timer);this.#pending.reject(Error('owner helper lost'));this.#pending=null;}
    this.#child.kill('SIGKILL');
  }
  exchange(request,{admit=()=>true}={}){
    if(this.#closed||(this.#closing&&request.op!=='shutdown')||this.#queued>=32)
      return Promise.reject(Error('owner helper unavailable'));
    const bytes=JSON.stringify({auth:this.#auth,request})+'\n';
    if(Buffer.byteLength(bytes)>32768)return Promise.reject(Error('oversized helper request'));
    this.#queued++;
    // Heartbeats, commands and actual receipts use the same bounded private
    // request/reply lane. Never race stdout consumers or delay on physical work.
    const result=this.#queue.then(()=>{
      if(this.#closed||this.#pending)throw Error('owner helper unavailable');
      if(!admit())return null; // recheck custody at the actual serialized send
      const pending=this.#wait();this.#child.stdin.write(bytes);return pending;
    }).finally(()=>{this.#queued--;});
    this.#queue=result.catch(()=>{});
    return result;
  }
  run(){
    const tick=async()=>{
      try{const r=await this.exchange({op:'heartbeat'});if(r.idle!==true)throw Error('not idle');}
      catch{this.#fail();return;}
      if(!this.#closed&&!this.#closing)this.#timer=setTimeout(tick,500);
    };
    if(this.#timer||this.#closed)throw Error('helper already running or closed');
    this.#timer=setTimeout(tick,0);
  }
  async close(){
    if(this.#closing)return this.#exit;
    this.#closing=true;clearTimeout(this.#timer);
    // Drain only already-enqueued native IPC; physical work never owns this lane.
    await this.#queue;
    if(this.#closed)return this.#exit;
    try{
      this.#expected=true;
      const r=await this.exchange({op:'shutdown'});if(r.stopped!==true)throw Error('helper refused shutdown');
      this.#closed=true;this.#child.stdin.end();
      const timer=setTimeout(()=>this.#child.kill('SIGKILL'),2000);
      try{return await this.#exit;}finally{clearTimeout(timer);}
    }catch{this.abort();return this.#exit;}
  }
  abort(){this.#fail();return this.#exit;}
}
