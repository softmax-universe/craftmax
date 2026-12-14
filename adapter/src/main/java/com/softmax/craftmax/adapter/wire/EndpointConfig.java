package com.softmax.craftmax.adapter.wire;

/**
 * What the endpoint serves: where it listens, the token a runtime must present, the server's name and the
 * limits it reports in the {@code hello} result. {@code pingMs} and {@code silenceMs} are the liveness timings
 * (10 s and 30 s on the wire; tests shorten them).
 */
public record EndpointConfig(
		String bind,
		int port,
		String token,
		String serverName,
		int deadlineSMax,
		int scanRadiusMax,
		int replyCharsMinor,
		int replyCharsAdult,
		long pingMs,
        long silenceMs, int actionsPerSConnection, int actionsPerSBody, int stateBytesMax, int statePerSMax) {
    public EndpointConfig(String bind, int port, String token, String serverName, int deadlineSMax,
            int scanRadiusMax, int replyCharsMinor, int replyCharsAdult, long pingMs, long silenceMs) {
        this(bind, port, token, serverName, deadlineSMax, scanRadiusMax, replyCharsMinor, replyCharsAdult,
            pingMs, silenceMs, Defaults.VALUE.get("actions_per_s_connection").asInt(),
            Defaults.VALUE.get("actions_per_s_body").asInt(), Defaults.VALUE.get("state_bytes_max").asInt(),
            Defaults.VALUE.get("state_per_s_max").asInt());
    }
    // Same fixture defaults consumed by the JS endpoint. Schemas package this resource.
    private static final class Defaults {
        static final com.fasterxml.jackson.databind.JsonNode VALUE = load();
        private static com.fasterxml.jackson.databind.JsonNode load() {
            try (var in = EndpointConfig.class.getResourceAsStream("/spec/v0.1/reference-limits.json")) {
                if (in == null) throw new IllegalStateException("missing reference limits");
                return new com.fasterxml.jackson.databind.ObjectMapper().readTree(in);
            } catch (java.io.IOException e) { throw new ExceptionInInitializerError(e); }
        }
    }
    public EndpointConfig withLimits(int connection, int body, int bytes, int states) {
        return new EndpointConfig(bind, port, token, serverName, deadlineSMax, scanRadiusMax, replyCharsMinor,
            replyCharsAdult, pingMs, silenceMs, connection, body, bytes, states);
    }


	public static final int MAX_FRAME_BYTES = 64 * 1024;
    /** Outbound area receipts retain all 2000 cells; inbound requests remain 64 KiB. */
    public static final int MAX_RESULT_BYTES = 1024 * 1024;
	public static final int OUTBOX = 1000;

	public EndpointConfig {
		if (actionsPerSConnection < 1 || actionsPerSBody < 1 || stateBytesMax < 2048 || stateBytesMax > MAX_FRAME_BYTES || statePerSMax < 1 || statePerSMax > 20)
            throw new IllegalArgumentException("invalid action/state limits");
		if (token == null || token.isBlank()) throw new IllegalArgumentException("the endpoint needs a token");
		if (serverName == null || serverName.isEmpty() || serverName.length() > 64)
			throw new IllegalArgumentException("server-name must be 1 to 64 chars");
	}

	/** The wire's defaults for everything but where to listen, the token and the name. */
	public static EndpointConfig of(String bind, int port, String token, String serverName) {
		return new EndpointConfig(bind, port, token, serverName, 60, 16, 120, 300, 10_000, 30_000);
	}

	public EndpointConfig withLiveness(long pingMs, long silenceMs) {
		return new EndpointConfig(bind, port, token, serverName, deadlineSMax, scanRadiusMax, replyCharsMinor,
				replyCharsAdult, pingMs, silenceMs, actionsPerSConnection, actionsPerSBody, stateBytesMax, statePerSMax);
	}
}
