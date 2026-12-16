import { request as httpRequest } from 'node:http';

// Resident-daemon transport used by the active Flightdeck launcher. No process
// ownership: closing a UI connection must never stop or restart the daemon.
export class CogletDaemon {
  constructor(endpoint) {
    this.url = new URL(endpoint);
    if (this.url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(this.url.hostname) ||
        this.url.username || this.url.password || this.url.pathname !== '/' || this.url.search || this.url.hash)
      throw Error('COGLET_DAEMON_URL must be a numeric loopback HTTP origin');
  }
  request(path, { method = 'GET', body, signal } = {}) {
    if (!['/health', '/api/stream', '/api/command', '/api/overview', '/api/trace'].includes(path)) throw Error('Unsupported daemon route');
    return new Promise((resolve, reject) => {
      const request = httpRequest(new URL(path, this.url), { method, signal, headers: body ? {
        'content-type': 'application/json', 'content-length': body.length
      } : {} }, resolve);
      request.on('error', reject);
      request.end(body);
    });
  }
}

export const COGLET_REVISION = '9f4495f97588b57a5c3456413504f1a56164f7a6';
