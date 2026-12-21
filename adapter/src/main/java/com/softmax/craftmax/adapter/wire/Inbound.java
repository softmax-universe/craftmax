package com.softmax.craftmax.adapter.wire;

import com.fasterxml.jackson.databind.JsonNode;

/** A decoded runtime-to-adapter message. */
public sealed interface Inbound {
	/** A {@code hello} request whose params passed the schema. The token and version are not checked yet. */
	record Hello(String id, String version, String token, boolean ownerSnapshot, boolean worldIdentity, boolean serverHealth, boolean localGeometry, String policyRevision) implements Inbound {}

	/** An action request whose params passed its operation's schema. */
	record Call(String id, String method, JsonNode params) implements Inbound {}

	/**
	 * A message answered with a protocol error. {@code id} is the request's id when it could be read, else null;
	 * {@code method} likewise. {@code detail} says what was wrong, for people.
	 */
	record Refused(String id, String method, ErrorCode error, String detail) implements Inbound {}
}