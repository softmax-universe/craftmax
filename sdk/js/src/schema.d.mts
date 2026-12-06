export declare const VERSION = "0.1";
export declare const SPEC_DIR: string;
export declare const DIRECTIONS: readonly string[];
/** Every schema file in the spec, keyed by its path relative to spec/v0.1/. */
export declare const schemas: Map<any, any>;
export declare const codes: any;
export declare const index: any;
/** Action methods, derived from the files in spec/v0.1/ops/. */
export declare const opNames: () => any[];
/** Event methods, derived from the files in spec/v0.1/events/. */
export declare const eventNames: () => any[];
/** The params schema of an action (body, deadline_s, args); args is properties.args. */
export declare const actionSchema: (op: any) => any;
/** The params schema of an event (seq, at, body, data). */
export declare const eventSchema: (name: any) => any;
/** 'task' (one at a time per helper) or 'instant'. */
export declare const opKind: (op: any) => any;
/** The id of a schema file, for resolving its relative $refs. */
export declare const schemaId: (path: any) => any;
/** TLS framing controls are not helper events or actions. */
export declare function validateTransport(msg: any, direction: any): {
    ok: boolean;
    errors: any;
};
/** Validate a private log envelope, separate from endpoint message validation. */
export declare function validateLogRecord(record: any): {
    ok: boolean;
    errors: any;
};
/** Validate the params of an action request. */
export declare function validateParams(op: any, params: any): {
    ok: boolean;
    errors: any;
};
/** Validate the params of an event notification. */
export declare function validateEvent(name: any, params: any): {
    ok: boolean;
    errors: any;
};
/**
 * Validate the `result` member of an action's response. With an op, a done
 * result must also carry that op's done code and evidence.
 */
export declare function validateResult(op: any, result: any): {
    ok: boolean;
    errors: any;
};
/**
 * Validate one wire message.
 * Returns {ok, kind, method, code, errors}. kind is one of hello, action,
 * hello_result, result, error, event, or batch/invalid/unknown/request when
 * the message can't be routed. code (to_adapter only) is the data.code the
 * adapter answers a refused message with: bad_message, unknown_op or bad_args.
 */
/**
 * @param {string} direction
 * @param {any} msg
 * @param {{op?: string}} options
 */
export declare function validateMessage(direction: string, msg: any, { op }?: {
    op?: string;
}): {
    ok: any;
    kind: any;
    method: any;
    code: any;
    errors: any;
};
