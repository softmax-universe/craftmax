// Explicit PR budget partition, not a product-readiness or full-score verdict.
// Full/default runs keep every metric. No caller-supplied IDs or fixture bypass.
import assert from 'node:assert/strict';
export const heavyProductStories=Object.freeze(['US-MIN-01','US-MIN-02','US-MIN-03','US-MIN-04','US-MIN-05','US-GOL-01','US-GOL-02']);
export function storyScope(c,profile='full'){
 assert.ok(['full','pr-smoke'].includes(profile),'unknown story scope');
 const omitted=profile==='full'?[]:c.stories.filter(s=>!Object.hasOwn(s,'manual')&&heavyProductStories.includes(s.id)).map(s=>s.id);
 const stories=c.stories.filter(s=>!omitted.includes(s.id));
 return {profile,omitted,stories,complete:omitted.length===0};
}
export function scopedBaseline(b,scope){
 if(scope.profile==='full')return b;
 // Preserve membership and all remaining policy. Policy/membership integrity is
 // checked separately against the FULL base before this measurement projection.
 const metrics=Object.fromEntries(Object.entries(b.metrics).filter(([name])=>name!=='stories.passed'&&!scope.omitted.some(id=>name.startsWith(`stories.${id}.`))));
 return {...b,metrics};
}
export function scopeStoryMetrics(metrics,scope){
 if(scope.profile==='full')return metrics;
 const out={...metrics};delete out['stories.passed'];return out;
}
