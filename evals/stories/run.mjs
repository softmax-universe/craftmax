import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {loadCatalog,coverage,ID} from './catalog.mjs';
import {executeStory} from './execute.mjs';
import {storyFactory} from './factory.mjs';
import {storyBinding,replayCensus} from '../replay/story-census.mjs';

const root = new URL('../../',import.meta.url);
export async function main(args=process.argv.slice(2)) {
  const {values} = parseArgs({args,options:{id:{type:'string'},'replay-census':{type:'boolean',default:false},'replay-tape':{type:'string'},mind:{type:'string',default:'script'},'data-class':{type:'string',default:'minor'},'check-coverage':{type:'boolean',default:false}}});
  if(!['minor','adult'].includes(values['data-class']))throw Error('invalid --data-class');
  if (values.mind !== 'script') throw new Error('--mind real is not wired yet; recorded-reply integration only, never a live provider');
  if (values['replay-tape'] !== undefined && values['check-coverage']) throw new Error('capture requires execution');
  if (values.id !== undefined && !ID.test(values.id)) throw new Error('invalid --id');
  if (values.id && values['check-coverage']) throw new Error('--id and --check-coverage are mutually exclusive');
  const entries = await loadCatalog(root);
  if(values['replay-census']) {
    if(values.id||values['replay-tape']!==undefined||values['check-coverage'])throw Error('replay census requires no execution flags');
    console.log(JSON.stringify({stories:replayCensus(entries)}));return 0;
  }
  if (values['check-coverage']) {
    console.log(JSON.stringify({coverage:'passed',...coverage(entries)}));
    return 0;
  }
  const selected = values.id ? entries.filter(s => s.id===values.id) : entries;
  if (!selected.length) throw new Error(`unknown story: ${values.id}`);
  if (values['replay-tape'] !== undefined) {
    if(!values['replay-tape'] || !values.id || storyBinding(selected[0]).mode==='manual')
      throw new Error('--replay-tape requires one executable story ID (manual/batch capture unsupported)');
    const binding=storyBinding(selected[0]);
    if(binding.mode==='unsupported')throw new Error(`story replay unsupported for ${selected[0].id}: ${binding.reason}`);
  }
  const replayPath = values['replay-tape'] === undefined ? undefined
    : (await import('../replay/story-capture.mjs')).capturePath(values['replay-tape']);
  // Lazy import keeps manual/coverage runs independent of Minecraft and credentials.
  const factories={};
  const results = [];
  for (const story of selected) {
    let factory;
    if (!Object.hasOwn(story,'manual')) {
      if(!factories[story.fixture])factories[story.fixture]=await storyFactory(story.fixture);
      factory=factories[story.fixture];
    }
    const selectedStory=structuredClone(story);
    // Expectations remain exact for the authenticated class, not hard-coded minor.
    for(const step of selectedStory.steps??[])if(step.expect?.data_class==='minor')step.expect.data_class=values['data-class'];
    const result = await executeStory(selectedStory,factory,{replayPath,dataClass:values['data-class']});
    results.push(result);
    console.log(JSON.stringify(result));
  }
  const summary = {stories:results.length,passed:results.filter(r=>r.status==='passed').length,failed:results.filter(r=>r.status==='failed').length,skipped:results.filter(r=>r.status==='skipped').length};
  console.log(JSON.stringify({summary}));
  // An explicitly selected manual story must not look like executable proof to CI.
  return summary.failed ? 1 : values.id && summary.skipped ? 2 : 0;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}