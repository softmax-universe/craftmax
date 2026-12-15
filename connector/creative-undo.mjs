// Minecraft-only rollback: no world authority outside ordinary Connector admission.
const air = block => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(block);
export async function restoreCreative({cells,body,connector,stop,valid,epoch,emit=()=>{},settle=()=>{}}) {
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
    // Fill refuses occupied cells. Clear via normal admission first, without
    // settling the baseline until the final fill has an exact changed receipt.
    if(!air(cell.prior_block)) {
      const cleared=await act('mc.clear_area',{...box,floor_y:cell.y-1});
      const evidence=cleared.result.evidence, change=evidence?.changed?.[0], skip=evidence?.skipped?.[0];
      const exact=p=>p?.x===cell.x && p?.y===cell.y && p?.z===cell.z;
      if(!((evidence?.changed?.length===1 && exact(change.pos) && air(change.to)) ||
        (evidence?.changed?.length===0 && evidence?.skipped?.length===1 && exact(skip.pos) && skip.code==='already_air')))
        throw Error('Creative restore clear refused');
    }
    const op=air(cell.prior_block)?'mc.clear_area':'mc.fill_area';
    const receipt=await act(op,{...box,...(op==='mc.fill_area'?{block:cell.prior_block}:{floor_y:cell.y-1})});
    const changes=receipt.result.evidence?.changed;
    if(!Array.isArray(changes) || changes.length!==1 || changes[0].pos?.x!==cell.x || changes[0].pos?.y!==cell.y || changes[0].pos?.z!==cell.z || changes[0].to!==cell.prior_block)
      throw Error('Creative restore missing exact changed receipt');
    settle(cell);
    restored++;
  }
  return {restored};
}
