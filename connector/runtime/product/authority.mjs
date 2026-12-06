// Additional live owner fence over already SDK-authenticated selected events.
// This is NOT a claim/custody revision producer or a resume authority.
export class LiveAuthority {
 constructor(config){this.config=structuredClone(config);this.ready=false;this.seen=false;this.revoked=false;}
 observe(message){
  if(this.revoked)throw Error('live authority revoked');
  const data=message.params?.data;
  if(!data)return;
  const envelope=data.message,event=envelope?.body;
  if(data.kind==='coglet.kill'||data.kind==='coglet.health'&&event?.state==='stopped'||data.kind==='coglet.grants'&&!event?.entries?.length){this.revoke();throw Error('live authority revoked');}
  if(data.kind!=='coglet.event')return;
  if(event?.source!==this.config.surface){this.revoke();throw Error('foreign surface event');}
  if(event.kind==='body.appeared'){
   if(this.seen){this.revoke();throw Error('route replaced; new instruction required');}
   this.seen=true;
   this.ready=event.payload?.owner?.player===this.config.binding.owner&&event.payload?.owner?.online===true;
   if(!this.ready){this.revoke();throw Error('owner identity unavailable');}
  }else if(event.kind==='body.gone'||event.kind==='mc.state'&&event.payload?.owner?.online!==true){this.revoke();throw Error('owner/route revoked');}
 }
 authorize(){if(!this.ready||this.revoked)throw Error('owner authority unavailable');}
 revoke(){this.ready=false;this.revoked=true;}
}
