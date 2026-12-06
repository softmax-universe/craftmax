import {isDeepStrictEqual} from 'node:util';
import {validateStory} from './catalog.mjs';

export function matches(actual, expected) {
  if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
    return actual !== null && typeof actual === 'object' && Object.entries(expected).every(([k,v]) => Object.hasOwn(actual,k) && matches(actual[k],v));
  }
  return isDeepStrictEqual(actual,expected);
}

export function observationMatches(story, step, observed) {
  return story.fixture === 'paper-connection' && step.view === 'server'
    ? typeof observed?.players === 'string' && observed.players.includes(step.expect.includes)
    : matches(observed,step.expect);
}

/** Views come from independent collectors. A missing view or a failed assertion is never a pass.
 * The injected session is test-only; CLI always selects the real Paper fixture.
 */
export async function executeStory(story, createSession, options = {}) {
  validateStory(story);
  if (Object.hasOwn(story,'manual')) return {id:story.id,status:'skipped',reason:`${story.needs==='server'?'needs: server; ':''}${story.manual}`,transcript:[]};
  const transcript = [];
  let session, result;
  const controller = new AbortController();
  let timer;
  try {
    const expired = new Promise((_,reject) => {
      timer = setTimeout(() => {
        const error = new Error(`story timed out after ${story.timeoutMs}ms`);
        controller.abort(error); reject(error);
      },story.timeoutMs);
    });
    // Synchronous factory owns resources from creation, so finally can always close them.
    session = createSession(story, options);
    const work = async () => {
      for (const [index,step] of story.steps.entries()) {
        controller.signal.throwIfAborted();
        const observed = await session.collect(step,{signal:controller.signal});
        controller.signal.throwIfAborted();
        const ok = observationMatches(story,step,observed);
        transcript.push({step:index+1,view:step.view,observed,expected:step.expect,ok});
        // Claims probes continue to collect independent views even when the rule is broken.
        if (!ok && story.fixture !== 'paper-claims') throw new Error(`${step.view} assertion failed at step ${index+1}`);
      }
    };
    await Promise.race([work(),expired]);
    const failed = transcript.some(t=>!t.ok);
    result = {id:story.id,status:failed?'failed':'passed',...(failed?{reason:'three-view claims assertion failed'}:{}),transcript};
  } catch (error) {
    result = {id:story.id,status:'failed',reason:error.message,transcript};
  } finally {
    clearTimeout(timer);
    controller.abort(new Error('story finished'));
    if (session) {
      try { await session.close(); }
      catch { result = {id:story.id,status:'failed',reason:'story cleanup or capture finalization failed',transcript}; }
      const replay = session.replay?.();
      if (replay) {
        result.replay = replay;
        if (replay.status !== 'recorded') {result.status = 'failed'; result.reason = 'story capture incomplete or invalid';}
      }
    }
  }
  return result;
}
