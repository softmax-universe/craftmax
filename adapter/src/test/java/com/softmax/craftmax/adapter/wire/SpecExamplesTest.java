package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/**
 * The adapter's validator (networknt) against every example in spec/v0.1/examples/, the same files the driver's
 * validator (Ajv) checks. If the two sides disagree about a message, one of these fails.
 */
class SpecExamplesTest {
	static final Schemas SCHEMAS = Schemas.load();
	static final Codec CODEC = new Codec(SCHEMAS);
	// Preserve example numeric tokens when re-encoding the nested message: default
	// double parsing would turn a legal overflow exponent into the STRING "Infinity".
	static final ObjectMapper JSON = new ObjectMapper().enable(com.fasterxml.jackson.databind.DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
	static final Path SPEC = Path.of(System.getProperty("craftmax.spec", "../spec/v0.1"));

	static List<Path> examples(String which) throws IOException {
		try (Stream<Path> s = Files.list(SPEC.resolve("examples").resolve(which))) {
			return s.filter(p -> p.toString().endsWith(".json")).sorted().toList();
		}
	}

	@Test void thereAreExamples() throws IOException {
		assertTrue(examples("valid").size() >= 60, "valid examples");
		assertTrue(examples("invalid").size() >= 60, "invalid examples");
	}

	@TestFactory List<DynamicTest> validExamplesPass() throws IOException {
		List<DynamicTest> out = new ArrayList<>();
		for (Path p : examples("valid")) out.add(DynamicTest.dynamicTest(p.getFileName().toString(), () -> {
			JsonNode ex = JSON.readTree(p.toFile());
			JsonNode msg = ex.get("message");
			if (ex.get("direction").asText().equals("to_adapter")) {
				Inbound in = CODEC.decode(JSON.writeValueAsString(msg));
				String kind = ex.get("kind").asText();
				if (kind.equals("hello")) assertInstanceOf(Inbound.Hello.class, in, () -> in.toString());
				else assertInstanceOf(Inbound.Call.class, in, () -> in.toString());
			} else {
				assertEquals(List.of(), toRuntime(msg, ex.path("op").asText(null)));
			}
		}));
		return out;
	}

	@TestFactory List<DynamicTest> invalidExamplesFail() throws IOException {
		List<DynamicTest> out = new ArrayList<>();
		for (Path p : examples("invalid")) out.add(DynamicTest.dynamicTest(p.getFileName().toString(), () -> {
			JsonNode ex = JSON.readTree(p.toFile());
			JsonNode msg = ex.get("message");
			if (ex.get("direction").asText().equals("to_adapter")) {
				Inbound in = CODEC.decode(JSON.writeValueAsString(msg));
				Inbound.Refused r = assertInstanceOf(Inbound.Refused.class, in);
				assertEquals(ex.get("expect_code").asText(), r.error().dataCode, r.detail());
			} else {
				assertNotEquals(List.of(), toRuntime(msg, ex.path("op").asText(null)), "should be refused");
			}
		}));
		return out;
	}

	@TestFactory List<DynamicTest> logExamples() throws IOException {
		List<DynamicTest> out = new ArrayList<>();
		for (String group : List.of("valid", "invalid")) {
			try (Stream<Path> paths = Files.list(SPEC.resolve("examples/log").resolve(group))) {
				for (Path p : paths.sorted().toList()) out.add(DynamicTest.dynamicTest("log/" + group + "/" + p.getFileName(), () -> {
					List<String> errors = SCHEMAS.validate("log/record.json", JSON.readTree(p.toFile()));
					assertEquals(group.equals("valid"), errors.isEmpty(), errors.toString());
				}));
			}
		}
		return out;
	}

	/** Routes an adapter-to-runtime message as the driver does, returning the schema errors. */
	static List<String> toRuntime(JsonNode msg, String op) {
		if (!msg.isObject()) return List.of("/ must be an object");
		if (msg.has("method")) {
			if (msg.has("id")) return List.of("/ the adapter never sends requests");
			List<String> e = new ArrayList<>(SCHEMAS.validate("jsonrpc/notification.json", msg));
			if (!e.isEmpty()) return e;
			String m = msg.get("method").asText();
			if (!SCHEMAS.events().contains(m)) return List.of("unknown event " + m);
			return SCHEMAS.validate("events/" + m + ".json", msg.get("params"), "/params");
		}
		if (msg.has("error")) return SCHEMAS.validate("jsonrpc/error.json", msg);
		if (msg.has("result")) {
			List<String> e = new ArrayList<>(SCHEMAS.validate("jsonrpc/response.json", msg));
			if (!e.isEmpty()) return e;
			JsonNode r = msg.get("result");
			boolean hello = "hello".equals(op) || (op == null && r.isObject() && !r.has("status"));
			if (hello) return SCHEMAS.validate("hello/result.json", r, "/result");
			e.addAll(SCHEMAS.validate("result.schema.json", r, "/result"));
			if (op != null) {
				if (!SCHEMAS.ops().contains(op)) e.add("unknown op " + op);
				else if ("done".equals(r.path("status").asText()))
					e.addAll(SCHEMAS.validate("ops/" + op + ".json#/$defs/done", r, "/result"));
			}
			return e;
		}
		return List.of("/ is not a response, an error or a notification");
	}
}
