// Read-only projection of the curated, version-pinned reference (not private world memory).
import {readFileSync} from 'node:fs';
const pages = ['reach-and-aiming','tool-tiers','smelting-fuels','block-support'];
export const minecraftMemory = Object.freeze({available:true,entries:pages.map(id => {
  const text = readFileSync(new URL('../../docs/knowledge/' + id + '.md',import.meta.url),'utf8');
  const [heading,...body] = text.trim().split('\n');
  return {id,title:heading.replace(/^#\s*/,''),version:'Java 1.21.8',source:'docs/knowledge/' + id + '.md',text:body.join('\n').trim()};
})});
