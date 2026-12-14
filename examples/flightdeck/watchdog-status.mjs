// Shared by the Sidecar projection and the browser's snapshot/stream reducer.
export function projectWatchdog(view,type,data) {
  const stalls=view.watchdog_stalls ??= view.status?.watchdog ? [view.status.watchdog] : [];
  const sameTarget=(a,b)=>a.body===b.body && (a.goal_id || b.goal_id
    ? a.goal_id===b.goal_id : a.task_id===b.task_id);
  const taskIds=stall=>stall.task_ids ?? [stall.task_id];
  if(type==='watchdog.stall' || type==='watchdog.clear' || type==='action.start' && data.task_id){
    const cleared=type==='watchdog.stall'?taskIds(data):[data.task_id];
    view.watchdog_stalls=stalls.flatMap(stall=>{
      const matches=type==='action.start'?stall.paused && stall.body===data.body:sameTarget(stall,data);
      if(!matches)return [stall];
      const scope=taskIds(stall), remaining=scope.filter(id=>!cleared.includes(id));
      if(remaining.length===scope.length)return [stall];
      return remaining.length?[{...stall,task_id:remaining[0],task_ids:remaining}]:[];
    });
    if(type==='watchdog.stall')view.watchdog_stalls.push(data);
  }
  const status=view.status ??= {};
  const body=status.body?.body ?? status.body;
  const selected=view.watchdog_stalls.findLast(stall=>stall.body===body) ??
    (body===undefined && !Object.hasOwn(status,'body') ? view.watchdog_stalls.at(-1) : undefined);
  if(selected)status.watchdog=selected;
  else delete status.watchdog;
}
