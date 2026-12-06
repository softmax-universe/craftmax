// Contracts describe checks, never substitute for measured execution results.
export const productObservationIds=Object.freeze(['US-NBR-02','US-NBR-03','US-OWN-19']);
export const productObservationLimitations=Object.freeze({
 'US-OWN-19':'Reference-adapter fixed offline text, not model speech or production acceptance. No offline input is retained; reconnect is observed for a bounded 1500ms with a fresh positive control.',
 'US-NBR-02':'Negative observations cover a bounded 1000ms window plus authenticated positive controls, not an unbounded future.',
 'US-NBR-03':'Checks vanilla protocol metadata throughout a bounded tracked lifecycle including reconnect; does not prove graphical rendering, every helper kind, or an unbounded lifetime.'
});
export function validateProductObservationStory(story){
 const expected=productObservationExpectations(story.id);
 if(story.fixture!=='paper-product-observations'||story.needs!=='paper'||!Number.isInteger(story.timeoutMs)||story.timeoutMs<1||story.timeoutMs>180000)throw Error('invalid product observation fixture/needs/timeout');
 if(Object.keys(story).some(k=>!['id','fixture','needs','timeoutMs','steps'].includes(k)))throw Error('unknown product observation story field');
 if(!Array.isArray(story.steps)||story.steps.length!==3)throw Error('product observation requires three ordered views');
 for(const [i,step] of story.steps.entries()){
  const view=['wire','owner','server'][i],want=expected[view];
  if(!step||step.view!==view||Object.keys(step).some(k=>!['view','expect'].includes(k))||!step.expect||typeof step.expect!=='object'||Array.isArray(step.expect)||Object.keys(step.expect).length!==Object.keys(want).length||Object.entries(want).some(([k,v])=>step.expect[k]!==v))throw Error('exact product observation expectations required');
 }
 return story;
}
export function productObservationExpectations(id){
 if(id==='US-OWN-19')return {
  wire:{product:true,offlineInputsReplayed:0,freshHeard:1,textActions:1,shown:1,violations:0},
  owner:{clickResting:1,addressResting:1,whisperResting:1,privateReply:true,bystanderHelperLines:0},
  server:{bodyPresent:true,unchangedWorld:true,auditMatches:true}
 };
 if(id==='US-NBR-02')return {
  wire:{product:true,foreignClicks:0,foreignHeard:0,ownerClicks:1,ownerHeard:1,textActions:1,shown:1,violations:0},
  owner:{privateReply:true,bystanderHelperLines:0},
  server:{auditMatches:true,bodyPresent:true}
 };
 if(id==='US-NBR-03')return {
  wire:{product:true,sameBody:true,name:'[AI] Pip',textActions:0,violations:0},
  owner:{name:'[AI] Pip',alwaysVisible:true,bystanderVisible:true,reconnectVisible:true},
  server:{name:'[AI] Pip',alwaysVisible:true,sameEntity:true}
 };
 throw Error(productObservationLimitations[id]??`unsupported product observation: ${id}`);
}
