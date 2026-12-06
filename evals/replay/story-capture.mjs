// Private story host capture. No world actions, credentials or model dispatch here.
import {fileURLToPath} from 'node:url';
import {MindTape,readTape} from './mind.mjs';
import {capturePath} from './capture-path.mjs';
export {capturePath} from './capture-path.mjs';
const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";

/** Seal the exact observed input prefix on normal teardown, even after a story
 * assertion/dispatch failure. This proves decisions for that prefix only, NOT
 * completion of a story or delivery of an action. Capture errors remain invalid.
 */
export class StoryCapture {
  #tape; #steps = 0; #info; #closed = false;
  constructor(path, options) {
    path = capturePath(path);
    this.#tape = new MindTape(path, options);
    this.#info = {status:'incomplete',scope:'host-input-prefix',path,body:options.body,steps:0};
  }
  advance(event) {
    if (this.#closed) throw Error('story capture closed');
    try {
      const out = this.#tape.advance(event);
      this.#steps++;
      return out;
    } catch {
      this.#closed = true;
      this.#tape.close();
      this.#info.status = 'invalid';
      // Do not leak reducer/parser errors containing private input.
      throw Error('story capture failed; no further actions dispatched');
    }
  }
  invalidate() {this.#closed=true;this.#tape.close();this.#info.status='invalid';delete this.#info.command;}
  finish() {
    if (this.#closed) return;
    this.#closed = true;
    this.#info.steps = this.#steps;
    if (!this.#steps) {this.#tape.close(); return;}
    try {
      const expectedSha256 = this.#tape.finish();
      const saved = readTape(this.#info.path,{expectedSha256});
      if (saved.header.body !== this.#info.body || saved.steps.length !== this.#steps)
        throw Error('story capture changed');
      this.#info.status = 'recorded';
      // Absolute paths, individually shell-quoted; safe outside the checkout too.
      this.#info.command = [process.execPath,fileURLToPath(new URL('./run.mjs',import.meta.url)),
        'mind',this.#info.path,'--body',this.#info.body].map(quote).join(' ');
    } catch {
      this.#info.status = 'invalid';
      throw Error('story capture finalization failed');
    }
  }
  info() {return {...this.#info,steps:this.#steps};}
}
