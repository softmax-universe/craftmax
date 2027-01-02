import { request as httpRequest } from 'node:http';

// Resident-daemon transport used by the active Flightdeck launcher. No process
// ownership: closing a UI connection must never stop or restart the daemon.
export class CogletDaemon {
  constructor(endpoint, { timeoutMs = 30_000 } = {}) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647)
      throw Error('Invalid daemon request timeout');
    this.timeoutMs = timeoutMs;
    this.url = new URL(endpoint);
    if (this.url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(this.url.hostname) ||
        this.url.username || this.url.password || this.url.pathname !== '/' || this.url.search || this.url.hash)
      throw Error('COGLET_DAEMON_URL must be a numeric loopback HTTP origin');
  }
  request(path, { method = 'GET', headers = {}, body, signal } = {}) {
    const routes = { GET: ['/health', '/api/stream', '/api/overview', '/api/trace', '/api/settings'],
      POST: ['/api/settings', '/api/command', '/api/helper', '/api/chat'] };
    if (!routes[method]?.includes(path)) throw Error('Unsupported daemon route');
    const forwarded = {};
    for (const name of ['content-type']) {
      if (typeof headers[name] === 'string') forwarded[name] = headers[name];
    }
    const streaming = body != null && typeof body.pipe === 'function';
    if (body != null && !streaming) {
      forwarded['content-type'] ??= 'application/json';
      forwarded['content-length'] = body.length;
    }
    return new Promise((resolve, reject) => {
      const request = httpRequest(new URL(path, this.url), { method, signal, headers: forwarded }, res => {
        if (streaming && res.statusCode >= 400) body.destroy?.();
        resolve(res);
      });
      // One wall-clock budget includes connecting, headers and the entire body;
      // a socket inactivity timeout would let a trickling response run forever.
      // SSE alone is long-lived. AbortSignal still cancels either kind of route.
      const deadline = path === '/api/stream' ? null : setTimeout(() => {
        const error = Object.assign(Error('Daemon request timed out'), { code: 'ETIMEDOUT' });
        request.destroy(error);
      }, this.timeoutMs);
      deadline?.unref();
      request.once('close', () => clearTimeout(deadline));
      request.on('error', err => { if (streaming) body.destroy?.(); reject(err); });
      if (streaming) {
        request.flushHeaders();
        body.on('error', err => request.destroy(err));
        request.on('close', () => { if (!body.destroyed) body.destroy(); });
        body.pipe(request);
      } else {
        request.end(body);
      }
    });
  }
}

export const COGLET_REVISION = '07ac94f5b919dd612309089e67e3b69ee0921106';
