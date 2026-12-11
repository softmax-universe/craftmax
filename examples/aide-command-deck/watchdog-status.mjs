// Shared by the Sidecar projection and the browser's snapshot/stream reducer.
export function projectWatchdog(view,type,data) {
  const stalls=view.watchdog_stalls ??= view.status?.watchdog ? [view.status.watchdog] : [];
  const sameTarget=(a,b)=>a.body===b.body && (a.goal_id || b.goal_id
    ? a.goal_id===b.goal_id : a.task_id===b.task_id);
  if(type==='watchdog.stall' || type==='watchdog.clear'){
    const index=stalls.findIndex(stall=>sameTarget(stall,data) && (type==='watchdog.stall' || stall.task_id===data.task_id));
    if(index>=0)stalls.splice(index,1);
    if(type==='watchdog.stall')stalls.push(data);
  } else if(type==='action.start' && data.task_id){
    view.watchdog_stalls=stalls.filter(stall=>!(stall.paused && stall.body===data.body &&
      (stall.goal_id ? view.tasks?.some(task=>task.id===data.task_id && task.goal_id===stall.goal_id)
        || stall.task_id===data.task_id : stall.task_id===data.task_id)));
  }
  const status=view.status ??= {};
  const body=status.body?.body ?? status.body;
  const selected=view.watchdog_stalls.findLast(stall=>stall.body===body) ??
    (body===undefined && !Object.hasOwn(status,'body') ? view.watchdog_stalls.at(-1) : undefined);
  if(selected)status.watchdog=selected;
  else delete status.watchdog;
}
