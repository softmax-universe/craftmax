// Minecraft-only rollback: no world authority outside ordinary Connector admission.
const air = block => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(block);
export async function restoreCreative({cells,body,connector,stop,valid,epoch,emit=()=>{}}) {
  if (!Array.isArray(cells) || cells.length>4096 || !valid()) throw Error('Invalid Creative restore');
  const before=epoch();
  if (typeof before!=='string' || !before) throw Error('Missing Stop epoch');
  const stopped=await stop();
  if (!stopped?.paused || !valid() || epoch()!==before) throw Error('Unified Stop unconfirmed or custody changed');
  const current=()=>valid() && epoch()===before;
  let restored=0;
  const act=async(op,args)=>{
    if(!current())throw Error('Creative restore cancelled');
    const id=`undo:${crypto.randomUUID()}`;
    const fenced={...args}; // Wire ops retain their canonical schemas; final admission fences the observed epoch.
    emit('action.start',{id,body,op,args:fenced,undo:true});
    const receipt=await connector.act(op,body,fenced,{deadline_s:60,waitForPacing:true,admit:()=>current()?current:false});
    emit('action.result',{id,body,op,args:fenced,receipt,undo:true});
    if(!current() || receipt?.source!=='adapter' || receipt.result?.status!=='done')throw Error('Creative restore refused or cancelled');
    return receipt;
  };
  for(const cell of [...cells].sort((a,b)=>b.y-a.y || a.x-b.x || a.z-b.z)) {
    if(cell.prior_block==='unknown')continue;
    await act('mc.goto',{x:cell.x,y:cell.y+1,z:cell.z});
    const box={x:cell.x,y:cell.y,z:cell.z,x2:cell.x,y2:cell.y,z2:cell.z};
    const op=air(cell.prior_block)?'mc.clear_area':'mc.fill_area';
    const receipt=await act(op,{...box,...(op==='mc.fill_area'?{block:cell.prior_block}:{floor_y:cell.y-1})});
    const changes=receipt.result.evidence?.changed;
    if(!Array.isArray(changes) || changes.length!==1 || changes[0].pos?.x!==cell.x || changes[0].pos?.y!==cell.y || changes[0].pos?.z!==cell.z || changes[0].to!==cell.prior_block)
      throw Error('Creative restore missing exact changed receipt');
    restored++;
  }
  return {restored};
}
