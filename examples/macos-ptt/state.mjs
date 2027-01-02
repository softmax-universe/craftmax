// Pure device/HTTP lifecycle with injected effects; no GUI/microphone in tests.
import {createVoiceHud} from './hud.mjs';
import {randomUUID} from 'node:crypto';
import {MAX_AUDIO_BASE64} from './limits.mjs';
export class Session {
  constructor({client,play=async()=>{},stopPlayback=()=>{},log=()=>{},tts=false,hudOptions={},onFace=()=>{}}) {
    Object.assign(this,{client,play,stopPlayback,log,tts,onFace});
    this.active=false;this.ready=!tts;this.closed=false;this.recording=null;this.lastId=0;
    this.epoch=0;this.gate=0;this.facePresent=false;this.seen=new Set();this.queue=[];this.speaking=false;
    const hud=createVoiceHud({...hudOptions,send:value=>client.hud?.({...value,t_ptt_press:this.timing?.t_ptt_press})});
    this.hud={update:(state,text)=>hud.update(state,text,this.voiceTurn)};
  }
  // The native driver yields Right Option to Softmax.app only while a Face is live.
  setFace(present){if(present===this.facePresent)return;this.facePresent=present;this.onFace(present);}
  silence(){this.speechEpoch=(this.speechEpoch??0)+1;this.queue=[];this.speechAbort?.abort();this.stopPlayback();this.speaking=false;}
  cancel(clearHud=true){const hadActive=this.recording!==null || Boolean(this.upload) || Boolean(this.confirmTimer);if(clearHud && hadActive)this.hud.update('clear');this.latestText='';this.epoch++;clearTimeout(this.confirmTimer);this.confirmTimer=undefined;if(this.recording!==null)this.log('Turn discarded.');this.recording=null;this.capture?.cancel();this.capture=null;this.captureAbort?.abort();this.upload?.abort();this.upload=null;this.warmAbort?.abort();this.silence();}
  device(event) {
    if(this.closed)return;
    if(event.type==='focus'){this.gate=event.gate??this.gate;this.active=event.active===true;if(!this.active)this.cancel();return;}
    if(event.type==='cancel'){if(event.id===this.recording)this.cancel();return;}
    if(event.type==='cycle_helper'){this.log(`cycle_helper received (active=${this.active}, switching=${!!this.switching})`);if(this.active && !this.switching){this.cancel();void this.cycleHelper();}return;}
    if(event.type==='start') {
      if(!Number.isSafeInteger(event.id) || event.id<=this.lastId)return;
      this.lastId=event.id;this.gate=event.gate??this.gate;
      // A helper POST may already be in flight. Do not capture for its old target.
      if(this.switching)return;
      this.cancel(false);
      if(this.active){
        const warm=new AbortController();this.warmAbort=warm;
        // No await/retry: warming must never gate recognition or chat admission.
        try {void Promise.resolve(this.client.prewarm?.(warm.signal)).catch(()=>{});}catch{}
        if(this.ready){
          this.timing={t_ptt_press:event.t_ptt_press??Date.now()};this.recording=event.id;this.voiceTurn=randomUUID();this.hud.update('listening');this.log('Listening…');
          if(event.format==='pcm16' && this.client.capture){
            const epoch=this.epoch,id=event.id;this.captureAbort=new AbortController();
            this.capture=this.client.capture({signal:this.captureAbort.signal,turn:this.voiceTurn,onPartial:text=>{
              if(epoch===this.epoch)this.device({type:'partial',id,text});
            }});
          }
        }

      }return;
    }
    if(event.id!==this.recording || this.recording===null || !this.active || !this.ready)return;
    if(event.type==='partial') {
      if(typeof event.text==='string' && event.text.trim() && event.text.length<=4096) {
        this.latestText=event.text;this.hud.update('partial',event.text);
        this.log(`Listening: "${displayText(event.text)}"`,{partial:true});
      }
      return;
    }
    if(event.type==='pcm'){try {this.capture?.append(event.audio);}catch{this.cancel();}return;}
    if(!['audio','transcript','commit'].includes(event.type))return;
    this.timing={...this.timing,t_ptt_release:event.t_ptt_release??Date.now()};
    this.recording=null;
    let send;
    if(event.type==='commit') {
      if(!this.capture){this.hud.update('clear');return;}
      const capture=this.capture;this.capture=null;
      this.hud.update('sending',this.latestText);send=()=>capture.finish(this.timing);
    } else if(event.type==='transcript') {
      if(typeof event.text!=='string' || !event.text.trim() || event.text.length>4096){this.hud.update('clear');this.log('Invalid transcript discarded');return;}
      this.hud.update('sending',event.text);
      send=signal=>this.client.chat(event.text,signal,this.voiceTurn,this.timing);
      this.log('Sending…');
    } else {
      if(typeof event.audio!=='string' || event.audio.length>MAX_AUDIO_BASE64){this.hud.update('clear');this.log('Invalid audio discarded');return;}
      this.hud.update('sending',this.latestText);
      const audio=Buffer.from(event.audio,'base64');
      send=signal=>this.client.transcribe(audio,signal,this.voiceTurn,this.timing);
      this.log('Transcribing…');
    }
    const epoch=this.epoch,controller=new AbortController();this.upload=controller;
    this.pending=send(controller.signal).then(res=>{
      if(epoch===this.epoch){
        const text=typeof res?.text==='string'?displayText(res.text):'';
        this.hud.update(text?'final':'clear',text);
        this.log(text?`You: "${text}" (sent to Pip)`:'Transcript admitted to Pip chat (not job completion).');
      }
    }).catch(err=>{if(epoch===this.epoch){this.hud.update('clear');this.log(`Voice send failed (${displayText(String(err?.message ?? 'unknown'))}); do not replay an uncertain admission. Check the deck.`);}})
      .finally(()=>{if(this.upload===controller)this.upload=null;});
  }
  async cycleHelper() {
    if(this.switching)return;
    const controller=new AbortController(),epoch=this.epoch;this.switching=controller;
    try {
      const roster=await this.client.roster(controller.signal);
      if(!this.active || this.closed || epoch!==this.epoch)return;
      const bodies=(roster.bodies??[]).filter(b=>typeof b.body==='string' && b.live!==false);
      if(!bodies.length)throw Error('No live helpers');
      const index=bodies.findIndex(b=>b.body===(roster.selected_body??roster.status?.body));
      const next=bodies[(index+1)%bodies.length];
      this.log(`cycle_helper POST /api/helper: ${displayText(next.body)}`);
      const response=await this.client.selectHelper(next.body,controller.signal);
      this.log(`cycle_helper response: ${displayText(response?.body??next.body)}`);
      if(!this.active || this.closed || epoch!==this.epoch)return;
      const name=displayText(next.name??next.body).replace(/^\[AI\]\s*/i,'');
      this.log(`Switched to ${name}`);
      this.voiceTurn=randomUUID();this.hud.update('sent',name);
      clearTimeout(this.confirmTimer);
      this.confirmTimer=setTimeout(()=>{if(epoch===this.epoch)this.hud.update('clear');},1500);
      this.confirmTimer.unref?.();
    } catch(error) {if(this.active && !this.closed)this.log(`Helper switch failed: ${displayText(error.message)}`);}
    finally {if(this.switching===controller)this.switching=null;}
  }
  event(type,value) {
    if(this.closed)return;
    if(type==='snapshot') {
      this.silence();this.setFace(Boolean(value.presence?.face_present));
      for(const entry of value.panels?.chat??[])if(entry?.data?.capability==='face.say')this.remember(entry?.data?.id);
      for(const m of value.chat??[])this.remember(m.id);this.ready=true;return;
    }
    if(type==='presence.changed'){this.setFace(Boolean(value.data?.face_present));if(this.facePresent)this.silence();return;}
    let m;
    if(type==='action' && value.data?.capability==='face.say'){
      m={id:value.data.id,role:'cogent',text:value.data.args?.text};
    } else if(type==='chat.message')m=value.data;
    else return;
    if(!m || typeof m.id!=='string' || this.seen.has(m.id))return;
    this.remember(m.id);
    // An active Face owns speech output; standalone TTS would double-speak.
    if(this.facePresent || !this.tts || !this.ready || !this.active || this.recording!==null || this.upload ||
      !['cogent','assistant'].includes(m.role) || typeof m.text!=='string' || !m.text.trim() || m.text.length>4096)return;
    if(this.queue.length<5)this.queue.push(m.id);void this.pump();
  }
  remember(id){this.seen.add(id);if(this.seen.size>2000)this.seen.delete(this.seen.values().next().value);}
  async pump() {
    if(this.speaking || !this.queue.length || this.closed)return;
    this.speaking=true;const epoch=this.speechEpoch,id=this.queue.shift(),controller=new AbortController();this.speechAbort=controller;
    try {
      const audio=await this.client.speak(id,controller.signal);
      if(epoch===this.speechEpoch && !controller.signal.aborted)await this.play(audio,controller.signal,this.gate);
    } catch {if(epoch===this.speechEpoch)this.log('Speech unavailable; the text reply remains in the deck.');}
    finally {if(epoch===this.speechEpoch){this.speaking=false;this.speechAbort=null;void this.pump();}}
  }
  // Without TTS the stream only carries presence: losing it must not drop a turn.
  streamLost(){if(this.closed)return;this.setFace(false);if(!this.tts)return;this.ready=false;this.cancel();}
  close(){this.closed=true;this.switching?.abort();this.cancel();}
}
// Recognition/provider text cannot inject terminal control sequences or new lines.
function displayText(text){return text.replace(/[\r\n]+/g,' ').replace(/[\x00-\x1f\x7f-\x9f]/g,'').trim();}
