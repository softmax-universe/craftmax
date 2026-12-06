package com.softmax.craftmax.adapter.wire;

/**
 * JSON-RPC protocol errors: a message that was not a valid action, so there was nothing to judge.
 * Mirrors {@code jsonrpc_errors} in spec/v0.1/codes.json (a test checks they agree).
 */
public enum ErrorCode {
	PARSE_ERROR(-32700, "parse_error", "Parse error", 0),
	BAD_MESSAGE(-32600, "bad_message", "Invalid request", 0),
	UNKNOWN_OP(-32601, "unknown_op", "Method not found", 0),
	BAD_ARGS(-32602, "bad_args", "Invalid params", 0),
	UNAUTHORIZED(-32001, "unauthorized", "Unauthorized", 4001),
	UNSUPPORTED_VERSION(-32002, "unsupported_version", "Unsupported version", 4002);

	/** Close code for a connection replaced by a newer valid {@code hello}. */
	public static final int CLOSE_REPLACED = 4003;

	public final int code;
	public final String dataCode;
	public final String message;
	/** WebSocket close code sent after the error, or 0 when the connection stays open. */
	public final int close;

	ErrorCode(int code, String dataCode, String message, int close) {
		this.code = code;
		this.dataCode = dataCode;
		this.message = message;
		this.close = close;
	}
}
