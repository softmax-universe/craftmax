// Independent authored expectations; never import the producer's speech.
const wallQuestion='Where is the source chest and wall origin, and what width, height and material should I use?';
const aliasSaved='I saved that chest name for your next session.';
export const ownerJobStories=Object.freeze({
 'US-OWN-11':{mode:'wall',questions:1,placed:4,stored:0,restarts:0,lines:[wallQuestion,'Build complete: 4 / 4 cells verified.']},
 'US-OWN-22':{mode:'storage',questions:0,placed:0,stored:3,restarts:1,lines:[aliasSaved,'Haul complete: delivered 3 / 3.']}
});
export function ownerJobExpectations(id){
 const p=ownerJobStories[id];if(!p)throw Error('unsupported owner job story');
 return {wire:{product:true,questions:p.questions,shown:2,placed:p.placed,stored:p.stored,restarts:p.restarts,violations:0},
 owner:{exactFeedback:true,private:true,worldExact:true,handEmpty:true},server:{auditMatches:true,worldExact:true,conserved:true,noDrops:true}};
}
