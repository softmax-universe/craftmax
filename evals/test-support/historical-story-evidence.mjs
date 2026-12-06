// Historical receipts describe the source that produced them, not today's tree.
// Keep exact Git object identity/hash checks; current product qualification has
// its own both-class source-hashed evidence and current-catalog tests.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export const historicalA='2332ea317aaf08b2974a7a10f6b2fde081f6f76a';
export const historicalB='93b201c48bff9568a64130c8a1d9cd04f3c127bd';
export const historicalC='46a3e1fd37f7d09af7597460f204df46991a42ec';
export function historicalSource(sha,path){
 if(!/^[a-f0-9]{40}$/.test(sha)||path.startsWith('/')||path.split('/').includes('..'))throw Error('invalid historical source');
 return execFileSync('git',['show',`${sha}:${path}`],{cwd:fileURLToPath(new URL('../../',import.meta.url))});
}
export const historicalMap=sha=>JSON.parse(historicalSource(sha,'evals/replies/story-map.json'));
export function historicalCatalog(sha){
 const docs=historicalSource(sha,'docs/stories.md').toString();
 return [...docs.matchAll(/^\| (US-[A-Z]{3}-\d{2}) \|/gm)].map(([,id])=>{
  const source=historicalSource(sha,`stories/${id}.yaml`).toString();
  return {id,storyExecutable:!/^manual:/m.test(source),storyNeeds:source.match(/^needs: (\w+)$/m)?.[1]??null};
 });
}
