import { networkSocket } from './transport.mjs';
export type EndpointConfig = {
    host?: string;
    port?: number;
    token_file?: string;
    auth?: 'token' | 'mtls';
    transport?: 'ws' | 'wss' | 'tls';
    url?: string;
    ca_file?: string;
    cert_file?: string;
    key_file?: string;
};
/** @typedef {{host?: string, port?: number, token_file?: string, auth?: 'token'|'mtls', transport?: 'ws'|'wss'|'tls', url?: string, ca_file?: string, cert_file?: string, key_file?: string}} EndpointConfig */
/** The endpoint and token: CRAFTMAX_* env (from `demo/server.sh env`) over the config file.
 * @param {EndpointConfig} config
 * @returns {{url: string, token: string | undefined, tls: import('node:tls').ConnectionOptions}}
 */
export declare function endpointConfig(config?: EndpointConfig): {
    url: string;
    token: string | undefined;
    tls: import('node:tls').ConnectionOptions;
};
export declare class WireError extends Error {
}
/** FIFO admission, not a token bucket: no bursts, even after a stalled timer.
 * The injected clock/timers support deterministic tests; production uses monotonic time.
 * Callbacks run at admission (and must send synchronously), but their results may settle later.
 */
export declare class ActionPacer {
    #private;
    connectionGap: number;
    bodyGap: number;
    now: () => number;
    setTimer: typeof setTimeout;
    clearTimer: typeof clearTimeout;
    queue: any[];
    lastConnection: number;
    lastBody: Map<any, any>;
    timer: NodeJS.Timeout;
    closed: WireError;
    running: boolean;
    holding: boolean;
    constructor(limits: any, { now, setTimer, clearTimer }?: {
        clearTimer?: typeof clearTimeout;
        now?: () => number;
        setTimer?: typeof setTimeout;
    });
    enqueue(body: any, send: any, { deferred }?: {
        deferred?: boolean;
    }): Promise<any>;
    close(error?: WireError): void;
}
export declare class Connector {
    #private;
    closing: boolean;
    url: string;
    diagnosticId: string;
    tls: import("tls").ConnectionOptions;
    WebSocket: new (...args: any[]) => any;
    socketFactory: typeof networkSocket;
    token: string;
    strict: boolean;
    pace: boolean;
    pacer: any;
    inbox: any[];
    waiters: any[];
    violations: any[];
    ops: Map<any, any>;
    closed: {
        code: any;
        reason: any;
    };
    n: number;
    /** @type {any} */
    ws: any;
    hello: any;
    /** textSafety.context is a synchronous authenticated HOST lookup, never wire arguments.
     * @param {{url: string, token?: string, tls?: import('node:tls').ConnectionOptions, strict?: boolean, pace?: boolean, WebSocket?: new (...args: any[]) => any, socketFactory?: typeof networkSocket, textSafety?: {root: string, context: (body: string) => any}}} options
     */
    constructor({ url, token, tls, strict, pace, WebSocket, socketFactory, textSafety }: {
        url: string;
        token?: string;
        tls?: import('node:tls').ConnectionOptions;
        strict?: boolean;
        pace?: boolean;
        WebSocket?: new (...args: any[]) => any;
        socketFactory?: typeof networkSocket;
        textSafety?: {
            root: string;
            context: (body: string) => any;
        };
    });
    /** Host specialization only. The thin client has no text-policy implementation.
     * Without an authenticated host gate every text route fails closed.
     * @param {string} root
     * @param {string} owner
     * @returns {any}
     */
    createTextGate(root: string, owner: string): any;
    /** Opens one socket (no hello). Reconnect requires a new Connector.
     * @returns {Promise<this>}
     */
    open(): Promise<this>;
    /** Opens and says hello. Resolves to the hello result.
     * A failed negotiation closes this connector's socket and rejects with the original error.
     * @param {Partial<import('./protocol.d.ts').HelloParams>} options
     * @returns {Promise<import('./protocol.d.ts').HelloResult>}
     */
    connect({ version, token, extensions, policyRevision }?: Partial<import('./protocol.d.ts').HelloParams>): Promise<import('./protocol.d.ts').HelloResult>;
    /** Single canonical request only. Text uses the same mandatory gate as act.
     * Await text sends; non-text raw writes retain their synchronous semantics.
     * Intentional malformed/hostile probes belong in test-support/fixture-client.
     */
    sendRaw(msg: any): any;
    /** Text requests are paced when enabled, even without using act(). */
    request(method: any, params: any, { id, timeoutMs }?: {
        id?: string;
        timeoutMs?: number;
    }): any;
    /**
     * @template {keyof import('./protocol.d.ts').OpArgsMap} K
     * @overload
     * @param {K} op
     * @param {string} body
     * @param {import('./protocol.d.ts').OpArgsMap[K]} args
     * @param {{deadline_s?: number, id?: string, timeoutMs?: number, admit?: () => boolean, delegation?: {player: string, epoch: string}}} [options]
     * @returns {Promise<import('./protocol.d.ts').OpResponse<K>>}
     */
    /**
     * @param {string} op
     * @param {string} body
     * @param {any} args
     * @param {{deadline_s?: number, id?: string, timeoutMs?: number, admit?: () => boolean, delegation?: {player: string, epoch: string}}} options
     */
    act<K extends keyof import('./protocol.d.ts').OpArgsMap>(op: K, body: string, args: import('./protocol.d.ts').OpArgsMap[K], options?: {
        deadline_s?: number;
        id?: string;
        timeoutMs?: number;
        admit?: () => boolean;
        delegation?: {
            player: string;
            epoch: string;
        };
    }): Promise<import('./protocol.d.ts').OpResponse<K>>;
    /** Takes the first queued message matching `pred`, waiting up to `timeoutMs`.
     * Unread ingress is limited to 1024 messages and 8 MiB of UTF-8 wire bytes.
     * Overflow clears the unusable inbox, closes ingress and rejects reads/actions
     * with WireError (adapter inbox overflow), even in non-strict mode.
     * Raw inbox is intentionally dynamic; schemas validate before public typed APIs.
     * @param {(message: any) => boolean} pred
     * @returns {Promise<any>}
     */
    next(pred?: (message: any) => boolean, { timeoutMs }?: {
        timeoutMs?: number;
    }): Promise<any>;
    /** Resolves to {code, reason} when the socket closes, or rejects after `timeoutMs`. */
    whenClosed({ timeoutMs }?: {
        timeoutMs?: number;
    }): Promise<any>;
    close(): void;
}
