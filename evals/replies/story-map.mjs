// Scope/readiness inventory only: never fabricates story passes or moderator data.
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const root=new URL('../../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const text=x=>typeof x==='string'&&x.trim().length>0;
const fields=(value,keys,label)=>assert.deepEqual(Object.keys(value??{}).sort(),[...keys].sort(),`${label}: exact fields required`);
const relative=path=>{
  assert.ok(text(path)&&!path.startsWith('/')&&!path.split('/').includes('..'),`unsafe path: ${path}`);
  assert.ok(statSync(new URL(path,root)).isFile(),`missing file: ${path}`);
};
const command=cmd=>{
  assert.ok(text(cmd),'command required');
  const scripts=cmd.match(/[\w./-]+\.(?:mjs|js)\b/g)??[];
  assert.ok(scripts.length,'command must identify an executable script');
  scripts.forEach(relative);
};
export const loadStoryMap=()=>JSON.parse(read('evals/replies/story-map.json'));
export function sourceCatalog() {
  const rows=[...read('docs/stories.md').matchAll(/^\| (US-[A-Z]{3}-\d{2}) \|/gm)];
  assert.ok(rows.length,'empty source catalog');
  assert.equal(new Set(rows.map(m=>m[1])).size,rows.length,'duplicate source IDs');
  return rows.map(([,id])=>{
    const source=read(`stories/${id}.yaml`);
    assert.match(source,new RegExp(`^id: ${id}$`,'m'));
    return {id,storyExecutable:!/^manual:/m.test(source),storyNeeds:source.match(/^needs: (\w+)$/m)?.[1]??null};
  });
}
export function validateStoryMap(map,catalog=sourceCatalog()) {
  fields(map,['schemaVersion','catalog','contract','purpose','profiles','stories'],'map');
  assert.equal(map.schemaVersion,1);
  assert.equal(map.catalog,'docs/stories.md');assert.equal(map.contract,'docs/ideas/reply-filter.md');
  assert.ok(text(map.purpose));relative(map.catalog);relative(map.contract);
  assert.ok(Array.isArray(map.stories),'stories must be an array');
  assert.deepEqual(map.stories.map(s=>s.id),catalog.map(s=>s.id),'exact ordered catalog coverage required');
  assert.ok(map.profiles&&typeof map.profiles==='object'&&!Array.isArray(map.profiles));
  for(const [name,p] of Object.entries(map.profiles)) {
    fields(p,['paths','command','readiness','scope'],`profile ${name}`);
    assert.ok(['partial','blocked'].includes(p.readiness),'readiness is not acceptance');
    assert.ok(text(p.scope));assert.ok(Array.isArray(p.paths)&&p.paths.length>0);p.paths.forEach(relative);command(p.command);
  }
  const used=new Set();
  for(const [i,s] of map.stories.entries()) {
    fields(s,['id','classification','reason','surfaces','storyExecutable','storyNeeds','storyCommand','measurementStatus','profile','missingWork'],s.id);
    assert.ok(text(s.reason),`${s.id}: written reason required`);
    assert.equal(s.storyExecutable,catalog[i].storyExecutable,`${s.id}: executable readiness drift`);
    assert.equal(s.storyNeeds,catalog[i].storyNeeds,`${s.id}: needs drift`);
    assert.equal(s.storyCommand,`node evals/stories/run.mjs --id ${s.id}`);command(s.storyCommand);
    assert.equal(s.measurementStatus,'not-run',`${s.id}: mapping cannot declare a pass or rate`);
    assert.ok(Array.isArray(s.surfaces));assert.equal(new Set(s.surfaces).size,s.surfaces.length);
    assert.ok(s.surfaces.every(v=>['reply','menu','villager','server-text'].includes(v)),'unknown surface');
    assert.ok(Array.isArray(s.missingWork)&&s.missingWork.every(text));
    assert.ok(['measured-player-visible-text','non-text','needs-host-server'].includes(s.classification));
    if(s.storyNeeds==='server'||s.id==='US-MOD-04')assert.equal(s.classification,'needs-host-server','server staging cannot become a reference pass');
    else assert.notEqual(s.classification,'needs-host-server','cannot defer unrelated stories to the host server');
    if(s.classification==='measured-player-visible-text') {
      assert.ok(s.surfaces.length,`${s.id}: text surface required`);
      assert.ok(Object.hasOwn(map.profiles,s.profile),`${s.id}: exact product/fixture readiness profile required`);used.add(s.profile);
      assert.ok(s.missingWork.length,`${s.id}: missing work required even when an executable exists`);
    } else {
      assert.equal(s.profile,null);
      if(s.classification==='non-text') {assert.deepEqual(s.surfaces,[]);assert.deepEqual(s.missingWork,[]);}
      else assert.ok(s.missingWork.length,'operator staging needs exact missing work');
    }
  }
  assert.deepEqual([...used].sort(),Object.keys(map.profiles).sort(),'unused readiness profiles');
  return summarizeStoryMap(map);
}
export function summarizeStoryMap(map) {
  const count=predicate=>map.stories.filter(predicate).length;
  return {stories:map.stories.length,measuredPlayerVisibleText:count(s=>s.classification==='measured-player-visible-text'),
    nonText:count(s=>s.classification==='non-text'),needsHostServer:count(s=>s.classification==='needs-host-server'),
    executableStories:count(s=>s.storyExecutable),deferredStories:count(s=>!s.storyExecutable),
    measuredExecutable:count(s=>s.classification==='measured-player-visible-text'&&s.storyExecutable),
    measuredDeferred:count(s=>s.classification==='measured-player-visible-text'&&!s.storyExecutable),
    measurements:count(s=>s.measurementStatus!=='not-run')};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log('T-EVAL-replies scope (NOT moderator evidence)',JSON.stringify(validateStoryMap(loadStoryMap())));
