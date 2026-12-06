// @ts-check
// Product policy specialization; all wire logic lives in the client SDK.
import {Connector as WireConnector} from '@softmax/craftmax-client';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
export {endpointConfig, WireError, ActionPacer} from '@softmax/craftmax-client';
export class Connector extends WireConnector {
  createTextGate(root, owner) { return new OwnerTextGate(root, owner); }
}
