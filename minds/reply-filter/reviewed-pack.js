// INTERNAL finite reviewed demo-pack vocabulary. Structural validity alone does
// NOT approve arbitrary operator prose. A changed pack requires a new review of
// these content pins; MCP/CLI/config cannot select a different pack or policy.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validatePack} from '../villager/validate-pack.mjs';
import {preparePolicy} from '../villager/policy.js';
const dir=new URL('../../packs/demo-town/',import.meta.url);
const pins={
  'villagers.json':'1b42f042e81d56115b99da68a7c75f68a73e6dc4aae63c29c527654cab68af66',
  'places.json':'713d8c418c103b97e4f2a57204a3a2397101f84339e0d75e8ab19f7fb4f3d5bc',
  'quests.json':'7a53ecc773fcfdb91a1f3460ac68ecfe4fe11bffb79230e747b758fc525e6811',
  'lore.md':'a0fce48994893574acfbf5ad85ea7ffc81121eebdfe4cc5bec54d3ac5cd46e28'};
for(const [file,digest] of Object.entries(pins))
  if(createHash('sha256').update(readFileSync(new URL(file,dir))).digest('hex')!==digest)
    throw Error('unreviewed product villager pack');
const pack=validatePack(fileURLToPath(dir));
// Maximum permitted envelope; final negotiated class budget is checked at send.
const policy=preparePolicy(pack,{minor:512,adult:512});
export const reviewedPackPolicy=()=>preparePolicy(pack,{minor:512,adult:512});
export function acceptsPackEvidence(e,text,dataClass) {
  return e?.dataClass===dataClass && policy.accept(e.villager,e.state,dataClass,e.reply)
    && e.reply.lines.map(l=>l.text).join(' ')===text;
}
