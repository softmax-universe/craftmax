// Steering runs on vanilla physics ticks, independently of slow RCON witnesses.
export function walkWaypoints(bot,corners){
 let corner=0,closed=false;
 const steer=()=>{
  if(closed)return;
  const p=bot.entity.position,target=corners[corner];
  if(Math.hypot(p.x-target.x,p.z-target.z)<.65)corner=corner===corners.length-1?1:corner+1;
  const next=corners[corner],V=p.constructor;
  // Mineflayer force=true applies yaw synchronously; no teleport or position edit.
  return bot.lookAt(new V(next.x,p.y+bot.entity.height,next.z),true);
 };
 const tick=()=>{
  try{Promise.resolve(steer()).catch(stop);}catch{stop();}
 };
 function stop(){
  if(closed)return;
  closed=true;bot.removeListener('physicsTick',tick);bot.clearControlStates();
 }
 bot.on('physicsTick',tick);tick();if(!closed)bot.setControlState('forward',true);
 return stop;
}
