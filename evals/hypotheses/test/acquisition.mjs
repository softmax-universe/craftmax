// Test-local socket custody: fixture() assigns its connector only after hello.
// Register each socket at construction so failed hello cannot escape teardown.
import {createRequire} from 'node:module';
const {WebSocket}=createRequire(new URL('../../../driver/package.json',import.meta.url))('ws');

export function ownedWebSocket(lifetime) {
  return class OwnedWebSocket extends WebSocket {
    constructor(...args) {
      super(...args);
      lifetime.after(()=>new Promise(resolve=>{
        if(this.readyState===WebSocket.CLOSED) return resolve();
        this.once('close',resolve);
        this.close(); // Connector supplies closeTimeout:1000.
      }));
    }
  };
}
