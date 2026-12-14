import { Connector } from './client.mjs';
export declare class AgentSession {
    #private;
    connector: Connector;
    capacity: number;
    helpers: Map<any, any>;
    history: any[];
    cursor: number;
    listeners: Set<any>;
    closed: boolean;
    fault: any;
    pump: Promise<void>;
    /** @param {Connector} [connector] */
    constructor(connector?: Connector, capacity?: number);
    /** Synchronous host observation hook, before inbox removal. */
    ingest(message: any): void;
    connect(): Promise<this>;
    observe(message: any): void;
    check(): void;
    /** @param {string} [id]
     * @returns {string}
     */
    body(id?: string): string;
    /**
     * @template {keyof import('./protocol.d.ts').OpArgsMap} K
     * @param {K} op
     * @param {string | undefined} body
     * @param {import('./protocol.d.ts').OpArgsMap[K]} args
     * @param {{admit?: () => boolean}} [admission] Host-only final-write guard, never wire data.
     * @returns {Promise<import('./protocol.d.ts').OpResponse<K>>}
     */
    request<K extends keyof import('./protocol.d.ts').OpArgsMap>(op: K, body: string | undefined, args: import('./protocol.d.ts').OpArgsMap[K], deadline_s?: number, admission?: {
        admit?: () => boolean;
    }): Promise<import('./protocol.d.ts').OpResponse<K>>;
    /**
     * @template {keyof import('./protocol.d.ts').OpArgsMap} K
     * @param {K} op
     * @param {string | undefined} body
     * @param {import('./protocol.d.ts').OpArgsMap[K]} args
     * @param {{admit?: () => boolean}} [admission]
     * @returns {Promise<import('./protocol.d.ts').OpResult<K>>}
     */
    act<K extends keyof import('./protocol.d.ts').OpArgsMap>(op: K, body: string | undefined, args: import('./protocol.d.ts').OpArgsMap[K], deadline_s?: number, admission?: {
        admit?: () => boolean;
    }): Promise<import('./protocol.d.ts').OpResult<K>>;
    /**
     * @template {keyof import('./protocol.d.ts').EventDataMap} [K=keyof import('./protocol.d.ts').EventDataMap]
     * @param {{cursor?: number, op?: K, wait_s?: number}} options
     * @returns {Promise<{events: Array<import('./protocol.d.ts').WireEvent<K> & {cursor: number}>, cursor: number, truncated: boolean}>}
     */
    events<K extends keyof import('./protocol.d.ts').EventDataMap = keyof import('./protocol.d.ts').EventDataMap>({ cursor, op, wait_s }?: {
        cursor?: number;
        op?: K;
        wait_s?: number;
    }): Promise<{
        events: Array<import('./protocol.d.ts').WireEvent<K> & {
            cursor: number;
        }>;
        cursor: number;
        truncated: boolean;
    }>;
    close(): void;
}
