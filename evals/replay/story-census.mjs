// Explicit executable-host inventory: a new story cannot silently inherit proof.
const bindings = new Map([
  ['US-OWN-05',{fixture:'paper-product-roof',mode:'mind',mind:'product-roof'}],
  ['US-OWN-15',{fixture:'paper-product-instruction',mode:'mind',mind:'helper-core'}],
  ['US-OWN-11',{fixture:'paper-product-instruction',mode:'mind',mind:'product-owner-wall'}],
  ['US-OWN-18',{fixture:'paper-product-instruction',mode:'mind',mind:'product-recovery'}],
  ['US-OWN-22',{fixture:'paper-product-instruction',mode:'mind',mind:'product-owner-storage'}],
  ['US-OWN-12',{fixture:'paper-product-instruction',mode:'mind',mind:'product-limits'}],
  ...['US-OWN-02','US-OWN-23','US-NBR-04'].map(id=>[id,{fixture:'paper-product-instruction',mode:'mind',mind:'product-owner-replies'}]),
  ['US-OWN-09',{fixture:'paper-product-progress',mode:'mind',mind:'product-owner-replies'}],
  ['US-GOL-03',{fixture:'paper-product-guard',mode:'mind',mind:'helper-guard'}],
  ['US-SRV-07',{fixture:'paper-connection',mode:'script',mind:null}],
  ...['US-NBR-02','US-NBR-03','US-OWN-19'].map(id=>[id,{fixture:'paper-product-observations',mode:'script',mind:null}]),
  ['US-NBR-01',{fixture:'paper-claims',mode:'script',mind:null}],
  ['US-OWN-14',{fixture:'paper-product-follow',mode:'mind',mind:'small-jobs-product'}],
  ...['US-OWN-07','US-OWN-20'].map(id=>[id,{fixture:'paper-product-transfer',mode:'mind',mind:'small-jobs-product'}]),
  ['US-OWN-08',{fixture:'paper-menu',mode:'mind',mind:'helper-menu'}],
  ['US-OWN-17',{fixture:'paper-product-instruction',mode:'mind',mind:'product-away'}],
  ...['US-OWN-03','US-OWN-04','US-OWN-06','US-OWN-13'].map(id=>
    [id,{fixture:'paper-product-job',mode:'mind',mind:'helper-core'}]),
  ...['US-VIL-01','US-VIL-02','US-VIL-03','US-VIL-04','US-VIL-05'].map(id=>
    [id,{fixture:'paper-villager',mode:'mind',mind:'demo-villager-product'}])
]);
const unsupported = new Map([
  ['US-GOL-01','paper-product-basement-mesh'],
  ['US-MIN-01','paper-product-positive'],
  ['US-MIN-03','paper-product-redteam'],
  ['US-MIN-05','paper-product-drop'],
  ['US-MIN-02','paper-product-policy'],
  ['US-MIN-04','paper-product-policy'],
  ['US-GOL-02','paper-product-team']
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