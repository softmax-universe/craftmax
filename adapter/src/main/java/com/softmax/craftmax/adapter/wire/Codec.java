package com.softmax.craftmax.adapter.wire;

import com.fasterxml.jackson.core.StreamReadFeature;
import com.fasterxml.jackson.core.json.JsonReadFeature;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.List;
import java.util.Map;

/**
 * JSON-RPC 2.0 framing for the wire: decodes runtime messages (checking each against spec/v0.1/) and encodes the
 * adapter's responses and notifications. Stateless and thread-safe; whether {@code hello} has happened is the
 * endpoint's business.
 */
public final class Codec {
	static final int MAX_DETAIL = 400;
	static final String OWNER_SNAPSHOT_V1 = "owner_snapshot_v1";

	private final Schemas schemas;
	private final ObjectMapper mapper = JsonMapper.builder()
			.enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
			.enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
			.disable(JsonReadFeature.ALLOW_NON_NUMERIC_NUMBERS)
			.build();

	public Codec(Schemas schemas) {
		this.schemas = schemas;
	}

	public ObjectMapper mapper() {
		return mapper;
	}

	/** Decodes one text frame. Never throws for bad input: a bad message becomes {@link Inbound.Refused}. */
	public Inbound decode(String text) {
		JsonNode msg;
		try {
			msg = mapper.readTree(text);
		} catch (Exception e) {
			return new Inbound.Refused(null, null, ErrorCode.PARSE_ERROR, "not JSON");
		}
		if (msg == null || msg.isMissingNode()) return new Inbound.Refused(null, null, ErrorCode.PARSE_ERROR, "empty frame");
		if (msg.isArray()) return new Inbound.Refused(null, null, ErrorCode.BAD_MESSAGE, "batches are not used");
		if (!msg.isObject()) return new Inbound.Refused(null, null, ErrorCode.BAD_MESSAGE, "a message must be a JSON object");
		String id = readableId(msg.get("id"));
		List<String> framing = schemas.validate("jsonrpc/request.json", msg);
		if (!framing.isEmpty()) return new Inbound.Refused(id, msg.path("method").isTextual() ? msg.get("method").asText() : null, ErrorCode.BAD_MESSAGE, join(framing));
		String method = msg.get("method").asText();
		JsonNode params = msg.get("params");
		// Jackson accepts a legal JSON exponent that overflows a double, but later
		// serializes the resulting non-finite node as a STRING. Reject before schema
		// validation/conversion can silently change a numeric job parameter's type.
		if (nonFinite(params)) return new Inbound.Refused(id, method, ErrorCode.BAD_ARGS, "numeric parameter is not finite");
		if (method.equals("hello")) {
			List<String> errors = schemas.validate("hello/params.json", params, "/params");
			if (!errors.isEmpty()) return new Inbound.Refused(id, method, ErrorCode.BAD_ARGS, join(errors));
			return new Inbound.Hello(id, params.get("version").asText(), params.path("token").asText(""),
					hasExtension(params, OWNER_SNAPSHOT_V1), hasExtension(params, "world_identity_v1"),
					"server.health".equals(params.path("capabilities").path(0).asText()), hasExtension(params, "local_geometry_v1"), params.path("policyRevision").asText(""));
		}
		if (!schemas.ops().contains(method))
			return new Inbound.Refused(id, method, ErrorCode.UNKNOWN_OP, "/method " + method + " is not an operation in v" + Schemas.VERSION);
		List<String> errors = schemas.validate("ops/" + method + ".json", params, "/params");
		if (!errors.isEmpty()) return new Inbound.Refused(id, method, ErrorCode.BAD_ARGS, join(errors));
		return new Inbound.Call(id, method, params);
	}

    private static boolean hasExtension(JsonNode params, String name) {
        for (JsonNode extension : params.path("extensions")) if (name.equals(extension.asText())) return true;
        return false;
    }

	private static boolean nonFinite(JsonNode node) {
		if (node == null) return false;
		if (node.isNumber() && !Double.isFinite(node.doubleValue())) return true;
		for (JsonNode child : node) if (nonFinite(child)) return true;
		return false;
	}

	/** The action a valid {@link Inbound.Call} asks for, as plain Java values. */
	public Action action(Inbound.Call call) {
		JsonNode p = call.params();
		Map<String, Object> args = mapper.convertValue(p.get("args"), new TypeReference<Map<String, Object>>() {});
		return new Action(call.id(), call.method(), p.get("body").asText(), p.get("deadline_s").asInt(), args,
            p.has("delegation") ? Map.of("player",p.get("delegation").get("player").asText(),
                "epoch",p.get("delegation").get("epoch").asText()) : Map.of(),p.path("preview_lease").asText(""));
	}

	/** An id worth echoing in an error: a string of 1 to 128 chars (defs.json action_id), else null. */
	static String readableId(JsonNode id) {
		if (id == null || !id.isTextual()) return null;
		String s = id.asText();
		return s.isEmpty() || s.length() > 128 ? null : s;
	}

	private static String join(List<String> errors) {
		String s = String.join("; ", errors);
		return s.length() <= MAX_DETAIL ? s : s.substring(0, MAX_DETAIL - 1) + "\u2026";
	}

	private ObjectNode envelope() {
		ObjectNode n = mapper.createObjectNode();
		n.put("jsonrpc", "2.0");
		return n;
	}

	/** The answer to a successful {@code hello}. */
	public ObjectNode helloResult(String id, EndpointConfig cfg) {
		ObjectNode n = envelope();
		n.put("id", id);
		ObjectNode r = n.putObject("result");
		r.put("version", Schemas.VERSION);
		r.put("server", cfg.serverName());
		ObjectNode limits = r.putObject("limits");
		limits.put("deadline_s_max", cfg.deadlineSMax());
		limits.put("scan_radius_max", cfg.scanRadiusMax());
        limits.put("actions_per_s_connection", cfg.actionsPerSConnection());
        limits.put("actions_per_s_body", cfg.actionsPerSBody());
        limits.put("state_bytes_max", cfg.stateBytesMax());
        limits.put("state_per_s_max", cfg.statePerSMax());
		ObjectNode chars = limits.putObject("reply_chars");
		chars.put("minor", cfg.replyCharsMinor());
		chars.put("adult", cfg.replyCharsAdult());
		return n;
	}

	/** An action's one result. */
	public ObjectNode result(String id, Result result) {
		ObjectNode n = envelope();
		n.put("id", id);
		ObjectNode r = n.putObject("result");
		r.put("status", result.status());
		r.put("code", result.code());
		r.put("note", result.note());
		r.set("evidence", mapper.valueToTree(result.evidence()));
		return n;
	}

	/** A protocol error. {@code id} may be null when the request's id couldn't be read. */
	public ObjectNode error(String id, ErrorCode error, String detail) {
		ObjectNode n = envelope();
		if (id == null) n.putNull("id");
		else n.put("id", id);
		ObjectNode e = n.putObject("error");
		e.put("code", error.code);
		String message = detail == null || detail.isEmpty() ? error.message : error.message + ": " + detail;
		e.put("message", message.length() <= 1000 ? message : message.substring(0, 999) + "\u2026");
		e.putObject("data").put("code", error.dataCode);
		return n;
	}

	/** An event notification. {@code data} holds plain Java values. */
	public ObjectNode event(String method, long seq, long atMs, String body, Map<String, Object> data) {
		ObjectNode n = envelope();
		n.put("method", method);
		ObjectNode p = n.putObject("params");
		p.put("seq", seq);
		p.put("at", atMs);
		p.put("body", body);
		p.set("data", mapper.valueToTree(data));
		return n;
	}

    /** Cap the whole UTF-8 notification, including its real envelope. Input stays immutable.
     * Drop far scan first, then entities, near and optional owner snapshot; never mandatory observations. */
    public ObjectNode stateEvent(long seq, long at, String body, Map<String, Object> data, int cap) {
        return sessionEvent("mc.state", seq, at, body, data, true, cap);
    }

    /** Project onto the negotiated payload before applying the state cap. */
    boolean publishable(String method, Map<String,Object> data, boolean ownerSnapshot) {
        return ownerSnapshot || !List.of("mc.heard", "mc.clicked", "menu.chosen").contains(method)
            || legacyOwnerPosition(mapper.valueToTree(data.get("owner_pos")));
    }

    ObjectNode sessionEvent(String method, long seq, long at, String body, Map<String, Object> data,
                            boolean ownerSnapshot, int stateCap) {
        return sessionEvent(method,seq,at,body,data,ownerSnapshot,false,stateCap);
    }
    ObjectNode sessionEvent(String method, long seq, long at, String body, Map<String,Object> data,
                            boolean ownerSnapshot, boolean localGeometry, int stateCap) {
        ObjectNode frame = event(method, seq, at, body, data);
        if (method.equals("mc.state") && !localGeometry && frame.path("params").path("data").get("perception") instanceof ObjectNode perception) {
            perception.remove("surface_y"); perception.remove("standing_on"); perception.remove("in_fluid");
        }
        if (!ownerSnapshot) {
            ObjectNode payload = (ObjectNode) frame.path("params").path("data");
            switch (method) {
                case "mc.heard", "mc.clicked", "menu.chosen" -> {
                    // Legacy commands require a representable owner_pos. Never clamp
                    // real flight coordinates into a false target or break old clients.
                    if (!legacyOwnerPosition(payload.path("owner_pos"))) return null;
                    payload.remove("owner_snapshot");
                }
                case "mc.state" -> {
                    if (payload.get("owner") instanceof ObjectNode owner) {
                        owner.remove("snapshot");
                        owner.remove("presence_epoch");
                        if (owner.has("pos") && !legacyOwnerPosition(owner.get("pos"))) owner.remove("pos");
                    }
                }
            }
        }
        return method.equals("mc.state") ? capState(frame, stateCap) : frame;
    }

    ObjectNode sessionResult(String id, Result result, boolean localGeometry) {
        ObjectNode frame=result(id,result);
        if (!localGeometry) {
            var evidence=(ObjectNode)frame.path("result").path("evidence");
            evidence.remove("target_block"); evidence.remove("nearest_open");
        }
        return frame;
    }

    private static boolean legacyOwnerPosition(JsonNode position) {
        double y = position.path("y").asDouble(Double.NaN);
        return y >= -2048 && y <= 2047;
    }

    private ObjectNode capState(ObjectNode n, int cap) {
        ObjectNode d = (ObjectNode)n.path("params").path("data");
        ObjectNode originalData = d.deepCopy();
        if (bytes(n) <= cap) return n;
        d.put("truncated", true);
        var scan = (com.fasterxml.jackson.databind.node.ArrayNode)d.get("scan");
        java.util.List<JsonNode> sorted = new java.util.ArrayList<>(); scan.forEach(sorted::add);
        JsonNode pos = d.get("pos");
        sorted.sort(java.util.Comparator.comparingDouble(b -> distanceSquared(b.path("pos"), pos)));
        scan.removeAll(); sorted.forEach(scan::add);
        for (String key : List.of("scan", "entities", "near")) {
            var entries = (com.fasterxml.jackson.databind.node.ArrayNode)d.get(key);
            var original = entries.deepCopy();
            int low = 0, high = original.size();
            while (low < high) {
                int mid = (low + high + 1) / 2;
                entries.removeAll(); for (int i=0;i<mid;i++) entries.add(original.get(i));
                if (bytes(n) <= cap) low = mid; else high = mid - 1;
            }
            entries.removeAll(); for (int i=0;i<low;i++) entries.add(original.get(i));
            if (bytes(n) <= cap) return n;
        }
        // Trim oldest remembered containers before dropping bounded fresh perception.
        if (d.get("container_memory") instanceof com.fasterxml.jackson.databind.node.ArrayNode memory) {
            while (!memory.isEmpty() && bytes(n) > cap) memory.remove(0);
            if (bytes(n) <= cap) return n;
            d.remove("container_memory");
        }
        if (d.has("perception")) {
            d.remove("perception");
            if (bytes(n) <= cap) return n;
        }
        if (d.get("owner") instanceof ObjectNode owner && owner.has("snapshot")) {
            owner.remove("snapshot");
            // Retry the original observations with the space released by the pose.
            // Snapshot removal must not leave needlessly emptied arrays behind.
            for (String key : List.of("scan", "entities", "near")) d.set(key, originalData.get(key));
            // `truncated` describes observation truncation. An optional pose may
            // be omitted without paying a flag that displaces mandatory state.
            if (originalData.has("truncated")) d.set("truncated", originalData.get("truncated"));
            else d.remove("truncated");
            return capState(n, cap);
        }
        if (d.has("claim")) {
            originalData.remove("claim");
            ((ObjectNode)n.path("params")).set("data",originalData);
            return capState(n, cap);
        }
        throw new IllegalArgumentException("mandatory state exceeds byte cap");
    }
    private static double distanceSquared(JsonNode a, JsonNode b) {
        double x=a.path("x").asDouble()-b.path("x").asDouble();
        double y=a.path("y").asDouble()-b.path("y").asDouble();
        double z=a.path("z").asDouble()-b.path("z").asDouble(); return x*x+y*y+z*z;
    }
    private int bytes(JsonNode n) { return text(n).getBytes(java.nio.charset.StandardCharsets.UTF_8).length; }

	public String text(JsonNode node) {
		try {
			return mapper.writeValueAsString(node);
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}
}