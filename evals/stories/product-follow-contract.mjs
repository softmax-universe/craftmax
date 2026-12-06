export function productFollowExpectations(id){
 if(id!=='US-OWN-14')throw Error('unsupported product follow story');
 return {wire:{product:true,followRenewals:true,positiveFeedback:true,receiptsMatch:true,violations:0},owner:{walked100:true,withinSix:true,noTeleport:true},server:{walked100:true,withinSix:true,worldUnchanged:true}};
}
export function validateProductFollowStory(s){
 const expected=productFollowExpectations(s.id);
 if(s.fixture!=='paper-product-follow'||s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000)throw Error('invalid product follow fixture/needs/timeout');
 if(!Array.isArray(s.steps)||s.steps.length!==3)throw Error('three ordered follow views required');
 for(const [i,step] of s.steps.entries()){
  const view=['wire','owner','server'][i],want=expected[view];
  if(!step||step.view!==view||Object.keys(step).some(k=>!['view','expect'].includes(k))||!step.expect||typeof step.expect!=='object'||Array.isArray(step.expect)||Object.keys(step.expect).length!==Object.keys(want).length||Object.entries(want).some(([k,v])=>step.expect[k]!==v))throw Error('exact follow expectations required');
 }
 return s;
}
