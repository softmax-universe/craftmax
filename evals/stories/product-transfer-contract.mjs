export function productTransferExpectations(id) {
  if (!['US-OWN-07','US-OWN-20'].includes(id)) throw Error('unsupported product transfer story');
  return {
    wire: {product:true, given:id==='US-OWN-07'?3:16, receiptsMatch:true, modelCalls:0, violations:0},
    owner: {inventoryGain:id==='US-OWN-07'?3:16, helperEmpty:true, shortageReported:id==='US-OWN-07'},
    server: {inventoryGain:id==='US-OWN-07'?3:16, helperLoss:id==='US-OWN-07'?3:16, outsideUnchanged:true, noDrops:true}
  };
}
export function validateProductTransferStory(s) {
  const expected=productTransferExpectations(s.id);
  if(s.fixture!=='paper-product-transfer'||s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000)throw Error('invalid product transfer fixture/needs/timeout');
  if(!Array.isArray(s.steps)||s.steps.length!==3)throw Error('product transfer needs three views');
  for(const [i,step] of s.steps.entries()) {
    const view=['wire','owner','server'][i];
    if(step.view!==view||Object.keys(step).sort().join(',')!=='expect,view'||JSON.stringify(step.expect)!==JSON.stringify(expected[view]))throw Error('exact ordered transfer expectations required');
  }
  return s;
}
