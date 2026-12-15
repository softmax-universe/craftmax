// Authored offline provider replies, executed by the real generic Factory/runtime.
// These are not world or live-inference claims.
export const persistentBehaviors = [
  {name:'persistent_follow', intent:'Follow me until I tell you to stop', op:'mc.follow',
    code:'async function run(ctx,params){while(!ctx.signal.aborted){await ctx.act("mc.follow",{dist:3,seconds:1});await ctx.sleep(150);}}'},
  {name:'square_patrol', intent:'Patrol in a square around me until I say stop', op:'mc.goto',
    code:'async function run(ctx,params){while(!ctx.signal.aborted){for(const [dx,dz] of [[3,3],[-3,3],[-3,-3],[3,-3]]){if(ctx.signal.aborted)return;const p=ctx.state().owner.pos;await ctx.act("mc.goto",{x:Math.round(p.x)+dx,y:Math.round(p.y),z:Math.round(p.z)+dz,r:1});await ctx.sleep(150);}}}'},
];
