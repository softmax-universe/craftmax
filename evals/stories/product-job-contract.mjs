// Exact story schemas, not execution results or moderation-rate measurements.
export const productJobStories=Object.freeze({
 'US-OWN-03':{kind:'haul',cells:0,completed:76,text:'Haul complete: delivered 76 / 76.'},
 'US-OWN-04':{kind:'build',cells:15,completed:15,text:'Build complete: 15 / 15 cells verified.'},
 'US-OWN-06':{kind:'mine',cells:25,completed:25,text:'Mining complete: cleared 25 / 25 blocks; stored 25 drops.'}
});
export function productJobExpectations(id){
 const p=productJobStories[id];if(!p)throw Error('unsupported product job story');
 return {wire:{product:true,kind:p.kind,completed:p.completed,textActions:1,shown:1,violations:0},
  owner:{exactCells:p.cells,stockExact:true,handEmpty:true,feedbackExact:true},
  server:{exactCells:p.cells,mutationTargetsExact:true,stockExact:true,noDrops:true}};
}
