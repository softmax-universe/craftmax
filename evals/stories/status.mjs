import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {loadCatalog, storyIds} from './catalog.mjs';

const repo = 'softmax-universe/craftmax';
const root = new URL('../../', import.meta.url);
const marker = /<!-- story-status:start -->[\s\S]*?<!-- story-status:end -->\n?/;

// Only the actual story step is evidence, not unit-test names or other job logs.
export function mainEvidence(run, log) {
  if (run.event !== 'push' || run.headBranch !== 'main' || run.status !== 'completed' ||
      !/^[a-f0-9]{40}$/.test(run.headSha) || !Number.isSafeInteger(run.databaseId) || run.databaseId < 1 ||
      run.url !== `https://github.com/${repo}/actions/runs/${run.databaseId}` ||
      run.workflowName !== 'demo') throw new Error('expected completed demo push on main');
  const results = [];
  let summary;
  for (const line of log.split('\n')) {
    const match = line.match(/^(?:paper-conformance|paper-stories-and-soak(?: \(stories\))?)\t(?:Three-view version-mismatch story|Three-view stories)\t\S+ (\{.*\})\r?$/);
    if (!match) continue;
    const value = JSON.parse(match[1]);
    if (value.summary) {
      if (summary) throw new Error('duplicate story summary');
      summary = value.summary;
    } else if (value.id) {
      if (!['passed','failed','skipped'].includes(value.status) || results.some(r => r.id === value.id)) throw new Error('invalid/duplicate story result');
      if (value.status === 'passed' && (!Array.isArray(value.transcript) ||
          !['owner','wire','server'].every(view => value.transcript.some(t => t.view === view && t.ok === true)) ||
          value.transcript.some(t => t.ok !== true))) throw new Error('pass lacks three-view assertions');
      results.push(value);
    }
  }
  if (!summary || summary.stories !== results.length ||
      ['passed','failed','skipped'].some(k => summary[k] !== results.filter(r => r.status === k).length)) throw new Error('missing/inconsistent story summary');
  return {run, results};
}

export function renderStatus(markdown, entries, evidence) {
  const ids = storyIds(markdown);
  if (entries.length !== ids.length || new Set(entries.map(s => s.id)).size !== ids.length || entries.some(s => !ids.includes(s.id))) throw new Error('catalog/table mismatch');
  const results = new Map(evidence.results.map(r => [r.id,r]));
  for (const result of results.values()) {
    const story = entries.find(s => s.id === result.id);
    if (!story || (Object.hasOwn(story,'manual') && result.status !== 'skipped')) throw new Error('unknown/deferred story cannot pass or fail');
  }
  const {run} = evidence;
  const note = `<!-- story-status:start -->\nStatus generated from [demo main run ${run.databaseId}](${run.url}), commit \`${run.headSha}\`.\nOnly executed stories receive pass/fail; deferred and unrun stories are not passes.\nRefresh: \`node evals/stories/status.mjs\` (GitHub read access required).\n<!-- story-status:end -->\n`;
  let output = markdown.replace(marker, '').replace(/\n*$/, '\n');
  // Header rewrite is idempotent; separator follows each story table header.
  const lines = output.split('\n');
  for (let i=0; i<lines.length; i++) {
    if (lines[i].startsWith('| ID |')) {
      lines[i] = '| ID | Story | Passes when | Tests | Built by | Status |';
      lines[i+1] = '| --- | --- | --- | --- | --- | --- |';
    }
    const match = lines[i].match(/^\| (US-[A-Z]{3}-\d{2}) \|/);
    if (!match) continue;
    const story = entries.find(s => s.id === match[1]);
    const result = results.get(story.id);
    const status = result?.status ?? (Object.hasOwn(story,'manual') ? (story.needs === 'server' ? 'deferred (needs server staging)' : 'deferred (manual)') : 'not run');
    // Tables may contain literal pipes in code; remove only our own trailing cell.
    lines[i] = lines[i].replace(/ (?:passed|failed|skipped|deferred \(needs server staging\)|deferred \(manual\)|not run) \|$/, '') + ` ${status} |`;
  }
  output = lines.join('\n');
  return output.replace(/^# User stories\n\n*/, `# User stories\n\n${note}\n`);
}

export async function main() {
  const gh = args => execFileSync('gh', args, {encoding:'utf8',maxBuffer:32*1024*1024});
  const runs = JSON.parse(gh(['run','list','-R',repo,'--workflow','demo','--branch','main','--event','push','--status','completed','--limit','1','--json','databaseId,event,headBranch,headSha,status,url,workflowName,conclusion']));
  if (runs.length !== 1) throw new Error('no completed main demo run');
  const evidence = mainEvidence(runs[0], gh(['run','view',String(runs[0].databaseId),'-R',repo,'--log']));
  const entries = await loadCatalog(root);
  const path = new URL('docs/stories.md',root);
  const output = renderStatus(await readFile(path,'utf8'), entries, evidence);
  await writeFile(path,output);
  // Persist only status/provenance, not player transcripts or credentials.
  await writeFile(new URL('evals/stories/main-status.json',root),JSON.stringify({run:evidence.run,results:evidence.results.map(({id,status})=>({id,status}))},null,2)+'\n');
  console.log(JSON.stringify({mainSha:evidence.run.headSha,run:evidence.run.databaseId,stories:entries.length,executed:evidence.results.length}));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(); } catch(error) { console.error(error.message); process.exitCode=1; }
}
