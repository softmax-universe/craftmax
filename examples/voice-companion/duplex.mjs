// ADR-0010: output interruption has NO work/job cancellation dependency.
export class DuplexSpeech {
  constructor({send,clear,setSpeaking=()=>{},now=()=>performance.now(),truncate=true}) {Object.assign(this,{send,clear,setSpeaking,now,truncate});this.speaking=false;this.item=null;this.response=null;this.started=null;this.interrupted=false;}
  event(event) {
    if(event.type==='response.created'){this.response=event.response?.id??null;this.interrupted=false;}
    if(event.type==='response.done'&&event.response?.id===this.response)this.response=null;
    if(event.type==='response.output_item.added'&&event.item?.type==='message') {
      this.item=event.item.id;this.started=null;this.interrupted=false;
    }
    if(event.type==='output_audio_buffer.started'){this.started=this.now();this.interrupted=false;}
    if(event.type==='output_audio_buffer.stopped')this.started=null;
    if(event.type==='input_audio_buffer.speech_started'){this.speaking=true;this.setSpeaking(true);this.bargeIn();}
    if(event.type==='input_audio_buffer.speech_stopped'){this.speaking=false;this.setSpeaking(false);}
  }
  bargeIn() {
    this.clear();
    if(this.interrupted)return;
    this.interrupted=true;
    this.send({type:'response.cancel',...(this.response?{response_id:this.response}:{})});
    this.send({type:'output_audio_buffer.clear'});
    if(this.truncate&&this.item&&this.started!==null)this.send({type:'conversation.item.truncate',item_id:this.item,
      content_index:0,audio_end_ms:Math.max(0,Math.floor(this.now()-this.started))});
    this.started=null;
  }
}
