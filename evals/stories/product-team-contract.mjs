import assert from 'node:assert/strict';
export function productTeamExpectations(id){
 assert.equal(id,'US-GOL-02');
 return {wire:{product:true,trials:7,pairedWins:3,placements:462,shown:8,rejections:0,bothRolesPlace:true},
  owner:{private:true,worldExact:true,restockAdvisory:true,completion:true},server:{worldExact:true,conserved:462,noDrops:true}};
}
export function validateProductTeamStory(s){
 const expected=productTeamExpectations(s.id);
 assert.equal(s.needs,'paper');assert.ok(Number.isSafeInteger(s.timeoutMs)&&s.timeoutMs>0&&s.timeoutMs<=900000);
 assert.deepEqual(s.steps,['wire','owner','server'].map(view=>({view,expect:expected[view]})),'exact ordered team views');
 return s;
}
export function productTeamViews(result){
 assert.ok(['minor','adult'].includes(result.dataClass));assert.equal(result.pairs.length,3);
 let pairedWins=0;
 for(const pair of result.pairs){
  assert.equal(pair.solo.team,false);assert.equal(pair.team.team,true);
  assert.equal(pair.solo.restock,false);assert.equal(pair.team.restock,false);
  for(const trial of [pair.solo,pair.team])assert.ok(Number.isFinite(trial.wallMs)&&trial.wallMs>0);
  assert.ok(pair.team.wallMs<pair.solo.wallMs,'actual paired team improvement');pairedWins++;
 }
 assert.equal(result.restock.team,true);assert.equal(result.restock.restock,true);
 const trials=[...result.pairs.flatMap(p=>[p.solo,p.team]),result.restock];
 for(const trial of trials){
  assert.equal(trial.placements,66);assert.equal(trial.conserved,66);assert.equal(trial.rejections,0);
  assert.equal(trial.private,true);assert.equal(trial.worldExact,true);
  assert.ok(trial.placementsByRole.fly>0);assert.equal(trial.placementsByRole.fly+trial.placementsByRole.walk,66);
  if(trial.team)assert.ok(trial.placementsByRole.walk>0,'walking queries are not placement participation');
 }
 return {wire:{product:true,trials:trials.length,pairedWins,placements:trials.reduce((n,t)=>n+t.placements,0),shown:8,rejections:0,bothRolesPlace:true},
  owner:{private:true,worldExact:true,restockAdvisory:true,completion:true},server:{worldExact:true,conserved:trials.reduce((n,t)=>n+t.conserved,0),noDrops:true}};
}
