// Trusted-local transport to the pinned Coglet library embedding, not an actuator.
import { CogletProcess } from './coglet-host.mjs';
import { fileURLToPath } from 'node:url';
export class FlightPrimitives {
  constructor({bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url))} = {}) {
    this.process = new CogletProcess({bin,args:['--flight-primitives'],maxResponseBytes:262144,maxPending:512});
  }
  request(command) { return this.process.request(command); }
  close() { return this.process.close(); }
}
