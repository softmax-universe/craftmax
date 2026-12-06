// Explicit executable-host inventory: a new story cannot silently inherit proof.
const bindings = new Map([
  ['US-SRV-07',{fixture:'paper-connection',mode:'script',mind:null}],
  ['US-NBR-01',{fixture:'paper-claims',mode:'script',mind:null}],
  ['US-OWN-08',{fixture:'paper-menu',mode:'mind',mind:'helper-menu'}],
  ...['US-VIL-01','US-VIL-02','US-VIL-03','US-VIL-04','US-VIL-05'].map(id=>
    [id,{fixture:'paper-villager',mode:'mind',mind:'demo-villager-product'}])
]);
const unsupported = new Map([
  ['US-GOL-03','paper-product-guard'],
  ['US-NBR-02','paper-product-observations'],
  ['US-NBR-03','paper-product-observations'],
  ['US-OWN-02','paper-product-instruction'],
  ['US-OWN-03','paper-product-job'],
  ['US-OWN-04','paper-product-job'],
  ['US-OWN-06','paper-product-job'],
  ['US-OWN-09','paper-product-progress'],
  ['US-OWN-12','paper-product-instruction'],
  ['US-OWN-13','paper-product-job'],
  ['US-OWN-14','paper-product-follow'],
  ...['US-OWN-11','US-OWN-15','US-OWN-17','US-OWN-18','US-OWN-22','US-NBR-04'].map(id=>[id,'paper-product-instruction']),
  ['US-OWN-19','paper-product-observations'],
  ['US-OWN-23','paper-product-instruction']
]);
const reason='no lossless normalized pre-effect capture binding yet';
export function storyBinding(story) {
  if(Object.hasOwn(story,'manual'))return {mode:'manual',mind:null};
  if(unsupported.get(story.id)===story.fixture)return {fixture:story.fixture,mode:'unsupported',reason};
  const binding=bindings.get(story.id);
  if(!binding||binding.fixture!==story.fixture)throw Error('story replay host not inventoried');
  return {...binding};
}
export function replayCensus(entries) {
  return entries.map(story=>({id:story.id,...storyBinding(story)}));
}
