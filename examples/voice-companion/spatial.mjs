import {distance} from './routing.mjs';
export const VOICES=Object.freeze({tavi:'ash',mira:'coral',ada:'sage',cora:'shimmer',oren:'verse'});
export function volume(listener,speaker) {
  const d=distance(listener,speaker);
  return d<=12?Math.max(0,1-d/12)**2:0;
}
// Serial bounded speech. Generation fences cover synthesis/decode/play promises.
export class SpatialQueue {
  constructor({listener,load,play,now=Date.now,max=8}) {
    Object.assign(this,{listener,load,play,now,max});this.items=[];this.generation=0;this.active=null;this.running=null;
  }
  setSpeaking(speaking) {this.paused=speaking;if(speaking)this.interrupt();else this.pump();}
  enqueue(item) {
    if(this.paused||!VOICES[item.name]||typeof item.id!=='string'||this.items.length>=this.max||
       !Number.isFinite(item.expiresAt)||item.expiresAt<=this.now()||!volume(this.listener(),item.location))return false;
    this.items.push(structuredClone(item));this.pump();return true;
  }
  interrupt() {
    this.generation++;this.items=[];this.controller?.abort();this.active?.stop();this.active=null;
  }
  update() {
    if(this.active)this.active.gain(volume(this.listener(),this.active.location));
  }
  pump() {
    if(this.running)return this.running;
    this.running=this.drain().finally(()=>{this.running=null;if(this.items.length)this.pump();});return this.running;
  }
  async drain() {
    while(this.items.length&&!this.paused) {
      const item=this.items.shift(),generation=this.generation;
      this.controller=new AbortController();
      try {
        const audio=await this.load(item,this.controller.signal);
        if(generation!==this.generation||item.expiresAt<=this.now())continue;
        const gain=volume(this.listener(),item.location);if(!gain)continue;
        const handle=this.play(audio,gain,VOICES[item.name]);
        this.active={...handle,location:item.location};
        await handle.done;
      } catch { /* Synthesis/playback failure is silence, never replay. */ }
      finally {this.active=null;}
    }
  }
}
