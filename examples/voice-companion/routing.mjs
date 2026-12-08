// Pure routing over a FRESH trusted host snapshot. Browser/model never sets it.
export const VILLAGERS = Object.freeze(['tavi','mira','ada','cora','oren']);
export const COMMANDS = Object.freeze(['follow','stop','come here','status','menu','build-shelter','gather-wood','scout-stash']);
export const position = p => p && ['x','y','z'].every(k=>Number.isFinite(p[k]));
export function distance(a,b) {
  if(!a||!b||a.world!==b.world||!position(a.pos)||!position(b.pos))return Infinity;
  return Math.hypot(...['x','y','z'].map(k=>a.pos[k]-b.pos[k]));
}
export function routeTurn({text,address,command}, snapshot) {
  if(!snapshot?.player||snapshot.player.data_class!=='adult'||snapshot.player.online!==true||
      typeof text!=='string'||!text.trim()||text.length>512)throw Error('voice unavailable');
  if(address!==undefined && !['pip','dot',...VILLAGERS].includes(address))throw Error('unknown addressee');
  // Vocative only; this is addressing, not an expanding natural-language intent parser.
  const spoken=/^\s*(?:hey\s+)?(pip|dot|tavi|mira|ada|cora|oren)(?:\b[,:]?\s*)/i.exec(text)?.[1].toLowerCase();
  if(spoken&&address&&spoken!==address)throw Error('conflicting addressee');
  const named=spoken??address;
  const eligible=snapshot.bodies.filter(b=>distance(snapshot.player.location,b.location)<=12);
  let candidates=named?eligible.filter(b=>b.name===named):eligible.filter(b=>b.body===snapshot.player.looking_at);
  if(candidates.length!==1)throw Error('address or look at one nearby companion');
  const target=candidates[0];
  if(target.kind==='helper') {
    if(target.owner!==snapshot.player.id||!COMMANDS.includes(command))throw Error('owner/helper command refused');
    return {kind:'helper',body:target.body,command,at:structuredClone(snapshot.player.location.pos)};
  }
  if(!VILLAGERS.includes(target.name)||command!==undefined)throw Error('villager route refused');
  return {kind:'villager',body:target.body,player:snapshot.player.id,text:text.trim()};
}
