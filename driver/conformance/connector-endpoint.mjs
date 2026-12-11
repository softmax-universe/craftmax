// Disposable conformance only, never a production transport-policy exception.
import {FaultProxy} from '../src/faultproxy.mjs';

// The production Connector only admits cleartext WS on loopback. Keep that
// invariant while bridging the fixture's selected WS/WSS/TLS adapter hop and CA.
export async function connectorEndpoint(t, endpoint) {
  const proxy=await new FaultProxy({upstream:endpoint.url,tls:endpoint.tls}).start();
  t.after(()=>proxy.close());
  return {...endpoint,url:proxy.url};
}
