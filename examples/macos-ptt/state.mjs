// Pure device/HTTP lifecycle with injected effects; no GUI/microphone in tests.
export class Session {
  constructor({client,play=async()=>{},stopPlayback=()=>{},log=()=>{},tts=false}) {
    Object.assign(this,{client,play,stopPlayback,log,tts});
    this.active=false;this.ready=!tts;this.closed=false;this.recording=null;this.lastId=0;
    this.epoch=0;this.seen=new Set();this.queue=[];this.speaking=false;
  }
  silence(){this.speechEpoch=(this.speechEpoch??0)+1;this.queue=[];this.speechAbort?.abort();this.stopPlayback();this.speaking=false;}
  cancel(){this.epoch++;this.recording=null;this.upload?.abort();this.upload=null;this.silence();}
  device(event) {
    if(this.closed)return;
    if(event.type==='focus'){this.active=event.active===true;if(!this.active)this.cancel();return;}
    if(event.type==='cancel'){if(event.id===this.recording)this.cancel();return;}
    if(event.type==='start') {
      if(!Number.isSafeInteger(event.id) || event.id<=this.lastId)return;
      this.lastId=event.id;this.cancel();
      if(this.active && this.ready){
        this.recording=event.id;this.log('Listening…');
        // Native start is emitted on key-down, before release/upload. A miss
        // must not block recording, consume a turn or replay chat.
        void this.client.prewarm?.().catch(()=>{});
      }return;
    }
    if(event.type!=='audio' || event.id!==this.recording || !this.active || !this.ready)return;
    this.recording=null;
    if(typeof event.audio!=='string' || event.audio.length>1_333_336){this.log('Invalid audio discarded');return;}
    const audio=Buffer.from(event.audio,'base64'),epoch=this.epoch,controller=new AbortController();this.upload=controller;
    this.log('Transcribing…');
    this.pending=this.client.transcribe(audio,controller.signal).then(res=>{
      if(epoch===this.epoch){
        const text=typeof res?.text==='string'?res.text.replace(/[\r\n]+/g,' ').trim():'';
        this.log(text?`You: "${text}" (sent to Pip)`:'Transcript admitted to Pip chat (not job completion).');
      }
    }).catch(()=>{if(epoch===this.epoch)this.log('Voice send failed; do not replay an uncertain admission. Check the deck.');})
      .finally(()=>{if(this.upload===controller)this.upload=null;});
  }
  event(type,value) {
    if(this.closed)return;
    if(type==='snapshot') {
      this.silence();for(const m of value.chat??[])this.remember(m.id);this.ready=true;return;
    }
    if(type!=='chat.message')return;
    const m=value.data;
    if(!m || typeof m.id!=='string' || this.seen.has(m.id))return;
    this.remember(m.id);
    if(!this.tts || !this.ready || !this.active || this.recording!==null || this.upload ||
      !['cogent','assistant'].includes(m.role) || typeof m.text!=='string' || !m.text.trim() || m.text.length>4096)return;
    if(this.queue.length<5)this.queue.push(m.id);void this.pump();
  }
  remember(id){this.seen.add(id);if(this.seen.size>2000)this.seen.delete(this.seen.values().next().value);}
  async pump() {
    if(this.speaking || !this.queue.length || this.closed)return;
    this.speaking=true;const epoch=this.speechEpoch,id=this.queue.shift(),controller=new AbortController();this.speechAbort=controller;
    try {
      const audio=await this.client.speak(id,controller.signal);
      if(epoch===this.speechEpoch && !controller.signal.aborted)await this.play(audio,controller.signal);
    } catch {if(epoch===this.speechEpoch)this.log('Speech unavailable; the text reply remains in the deck.');}
    finally {if(epoch===this.speechEpoch){this.speaking=false;this.speechAbort=null;void this.pump();}}
  }
  close(){this.closed=true;this.cancel();}
}
