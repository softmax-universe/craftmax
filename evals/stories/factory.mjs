// One exhaustive lazy registry for the CLI AND regression gate. Unknown fixture
// names fail closed rather than silently executing an unrelated legacy collector.
export const storyFixtures=Object.freeze(['paper-product-basement-mesh','paper-product-redteam','paper-product-positive','paper-away','paper-connection','paper-claims','paper-menu','paper-villager','paper-product-job','paper-product-instruction','paper-product-follow','paper-product-transfer','paper-product-observations','paper-product-progress','paper-product-guard','paper-product-roof','paper-product-policy','paper-product-team','paper-product-drop']);
export async function storyFactory(fixture){
 switch(fixture){
  case 'paper-product-basement-mesh':return (await import('./product-gol01.mjs')).productGol01Session;
  case 'paper-product-redteam':return (await import('./product-min03.mjs')).productMin03Session;
  case 'paper-product-positive':return (await import('./product-min01.mjs')).productMin01Session;
  case 'paper-product-drop':return (await import('./product-drop.mjs')).productDropSession;
  case 'paper-product-policy':return (await import('./product-policy.mjs')).productPolicySession;
  case 'paper-product-team':return (await import('./product-team.mjs')).productTeamSession;
  case 'paper-product-roof':return (await import('./product-roof.mjs')).productRoofSession;
  case 'paper-away':return (await import('./away.mjs')).awaySession;
  case 'paper-connection':case 'paper-claims':return (await import('./paper.mjs')).paperSession;
  case 'paper-menu':return (await import('./menu.mjs')).menuSession;
  case 'paper-villager':return (await import('./villager.mjs')).villagerSession;
  case 'paper-product-job':return (await import('./product-job.mjs')).productJobSession;
  case 'paper-product-instruction':return (await import('./product-instruction.mjs')).productInstructionSession;
  case 'paper-product-follow':return (await import('./product-follow.mjs')).productFollowSession;
  case 'paper-product-transfer':return (await import('./product-transfer.mjs')).productTransferSession;
  case 'paper-product-observations':return (await import('./product-observations.mjs')).productObservationsSession;
  case 'paper-product-guard':return (await import('./product-guard.mjs')).productGuardSession;
  case 'paper-product-progress':return (await import('./product-progress.mjs')).productProgressSession;
  default:throw Error(`unsupported story fixture: ${fixture}`);
 }
}
