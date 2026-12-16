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
  request(path, { method = 'GET', headers = {}, body, signal } = {}) {
    const routes = { GET: ['/health', '/api/stream', '/api/overview', '/api/trace'],
      POST: ['/api/command', '/api/helper', '/api/voice/hud', '/api/voice/stt', '/api/chat'] };
    if (!routes[method]?.includes(path)) throw Error('Unsupported daemon route');
    const forwarded = {};
    for (const name of ['content-type', 'x-craftmax-voice-turn', 'x-craftmax-ptt-press', 'x-craftmax-ptt-release']) {
      if (typeof headers[name] === 'string') forwarded[name] = headers[name];
    }
    if (body != null) {
      forwarded['content-type'] ??= 'application/json';
      forwarded['content-length'] = body.length;
    }
    return new Promise((resolve, reject) => {
      const request = httpRequest(new URL(path, this.url), { method, signal, headers: forwarded }, resolve);
      request.on('error', reject);
      request.end(body);
    });
  }
}

export const COGLET_REVISION = '83142345cccd6b5887812788216bbc9993b87dfe';
