// Join provider input/transcript/response IDs before dispatch. A transcript may
// arrive AFTER its function call; neither path may execute the same turn twice.
export class VoiceTurns {
  constructor(dispatch,{transcriptOnly=false}={}) {this.dispatch=dispatch;this.transcriptOnly=transcriptOnly;this.inputs=new Map();this.responses=new Map();}
  event(e) {
    if(e.type==='input_audio_buffer.committed') {
      if(this.inputs.size>=256||typeof e.item_id!=='string')return;
      if(!this.inputs.has(e.item_id))this.inputs.set(e.item_id,{id:e.item_id,text:null,response:null,handled:false,done:false});
    }
    if(e.type==='conversation.item.input_audio_transcription.completed') {
      const input=this.inputs.get(e.item_id);if(!input)return;
      input.text=e.transcript;if(this.transcriptOnly)input.done=true;return this.flush(input);
    }
    if(this.transcriptOnly)return;
    if(e.type==='response.created') {
      if(e.response?.metadata?.voice_receipt)return;
      const input=[...this.inputs.values()].find(i=>!i.response&&!i.handled);
      if(input&&e.response?.id) {input.response=e.response.id;this.responses.set(e.response.id,input);}
    }
    const input=this.responses.get(e.response_id??e.response?.id);
    if(!input)return;
    if(e.type==='response.function_call_arguments.done'&&e.name==='village_turn') {
      if(input.handled)return;
      let args;try{args=JSON.parse(e.arguments);}catch{return;}
      input.handled=true;
      return Promise.resolve(this.dispatch(input.id,args)).then(result=>({call_id:e.call_id,result}));
    }
    if(e.type==='response.done') {
      input.done=e.response?.status==='completed';return this.flush(input);
    }
  }
  flush(input) {
    if(input.handled||!input.done||typeof input.text!=='string')return;
    input.handled=true;return this.dispatch(input.id,{text:input.text});
  }
}
