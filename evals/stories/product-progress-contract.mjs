export const progressExpectations=Object.freeze({wire:{product_host:true,held_real_receipts:2,status_model_calls:0,shown_statuses:3},owner:{data_class:'minor',owner_shown:true,within_one_action:true},server:{moved_blocks:1,source_air:true,destination_dirt:true,empty_hand:true}});
export function validateProgressStory(s){
 if(s.id!=='US-OWN-09'||s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000)throw Error('invalid product progress story');
 if(!Array.isArray(s.steps)||s.steps.length!==3)throw Error('progress needs three views');
 for(const [i,view] of ['wire','owner','server'].entries()){
  const step=s.steps[i],want=view==='owner'?{...progressExpectations.owner,data_class:step?.expect?.data_class}:progressExpectations[view];
  if(view==='owner'&&!['minor','adult'].includes(want.data_class))throw Error('invalid progress data class');
  if(step?.view!==view||Object.keys(step).sort().join(',')!=='expect,view'||JSON.stringify(Object.entries(step.expect??{}).sort())!==JSON.stringify(Object.entries(want).sort()))throw Error('exact product progress expectations required');
 }
 return s;
}
