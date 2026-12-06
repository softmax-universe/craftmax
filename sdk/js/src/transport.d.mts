import tls from 'node:tls';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
export declare const PING = "{\"jsonrpc\":\"2.0\",\"method\":\"transport.ping\",\"params\":{}}";
export declare const PONG = "{\"jsonrpc\":\"2.0\",\"method\":\"transport.pong\",\"params\":{}}";
export declare function tlsOptions(config?: {}): {};
export declare class TlsSocket extends EventEmitter {
    #private;
    readyState: number;
    autoPong: boolean;
    _socket: tls.TLSSocket;
    buffer: Buffer<ArrayBuffer>;
    code: number;
    closeTimer: NodeJS.Timeout;
    /** @type {Map<Function, (...args: any[]) => void>} */
    listenersMap: Map<Function, (...args: any[]) => void>;
    constructor(url: any, options?: {});
    send(data: any): void;
    ping(): void;
    pong(): void;
    close(code?: number): void;
    terminate(): void;
    addEventListener(name: any, callback: any, options?: {}): void;
    removeEventListener(name: any, callback: any): void;
}
export declare function networkSocket(url: any, options?: {}): TlsSocket | WebSocket;
