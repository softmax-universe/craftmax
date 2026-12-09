package com.softmax.craftmax.adapter.wire;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.networknt.schema.JsonSchema;
import com.networknt.schema.JsonSchemaFactory;
import com.networknt.schema.PathType;
import com.networknt.schema.SchemaLocation;
import com.networknt.schema.SchemaValidatorsConfig;
import com.networknt.schema.SpecVersion;
import com.networknt.schema.ValidationMessage;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The wire schemas in spec/v0.1/, read from this jar (they are copied in at build time, so the adapter checks
 * with the driver's exact files). Every schema is preloaded by its {@code $id}; nothing is fetched.
 * Thread-safe.
 */
public final class Schemas {
	public static final String VERSION = "0.1";
	public static final String PREFIX = "https://softmax.com/craftmax/spec/v0.1/";
	private static final String RESOURCES = "/spec/v0.1/";

	private final JsonSchemaFactory factory;
	private final SchemaValidatorsConfig config = SchemaValidatorsConfig.builder()
			.typeLoose(false).pathType(PathType.JSON_POINTER).build();
	private final Map<String, JsonSchema> compiled = new ConcurrentHashMap<>();
	private final Set<String> ops;
	private final Set<String> events;
	private final JsonNode codes;

	private Schemas(Map<String, String> files, ObjectMapper mapper) throws IOException {
		Map<String, String> byId = new HashMap<>();
		for (var e : files.entrySet()) byId.put(PREFIX + e.getKey(), e.getValue());
		factory = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012,
				b -> b.schemaLoaders(l -> l.schemas(byId)));
		JsonNode index = mapper.readTree(files.get("index.json"));
		ops = names(index.get("ops"));
		events = names(index.get("events"));
		codes = mapper.readTree(files.get("codes.json"));
		// Compile the ones every message needs now, so a broken schema fails at startup, not mid-run.
		for (String f : files.keySet()) if (mapper.readTree(files.get(f)).has("$schema")) schema(f);
	}

	/** Loads the schemas bundled in this jar (listed in spec/v0.1/files.txt). */
	public static Schemas load() {
		return Bundled.INSTANCE;
	}

	// Resources are immutable for the lifetime of this plugin classloader. Native
	// endpoints share the thread-safe compiled set, not one full copy per runtime.
	private static final class Bundled {
		private static final Schemas INSTANCE = loadBundled();
	}

	private static Schemas loadBundled() {
		try {
			ObjectMapper mapper = new ObjectMapper();
			Map<String, String> files = new HashMap<>();
			for (String line : read("files.txt").split("\n")) {
				String f = line.strip();
				if (!f.isEmpty()) files.put(f, read(f));
			}
			if (!files.containsKey("index.json")) throw new IOException("spec/v0.1/files.txt lists no index.json");
			return new Schemas(files, mapper);
		} catch (IOException e) {
			throw new UncheckedIOException("cannot load the wire schemas", e);
		}
	}

	private static String read(String name) throws IOException {
		try (InputStream in = Schemas.class.getResourceAsStream(RESOURCES + name)) {
			if (in == null) throw new IOException("missing resource " + RESOURCES + name);
			return new String(in.readAllBytes(), StandardCharsets.UTF_8);
		}
	}

	private static Set<String> names(JsonNode object) {
		Set<String> out = new TreeSet<>();
		object.fieldNames().forEachRemaining(out::add);
		return Collections.unmodifiableSet(out);
	}

	private JsonSchema schema(String location) {
		return compiled.computeIfAbsent(location, l -> factory.getSchema(SchemaLocation.of(PREFIX + l), config));
	}

	/**
	 * Validates {@code node} against a schema, by its path under spec/v0.1/ with an optional fragment
	 * ({@code ops/mc.place.json#/$defs/done}). Returns the errors, empty when it is valid. {@code prefix} is put
	 * before each error's location, to say where {@code node} sits in the message.
	 */
	public List<String> validate(String location, JsonNode node, String prefix) {
		Set<ValidationMessage> errors = schema(location).validate(node);
		List<String> out = new ArrayList<>(errors.size());
		for (ValidationMessage m : errors) {
			String where = prefix + m.getInstanceLocation().toString();
			out.add((where.isEmpty() ? "/" : where) + " " + m.getMessage());
		}
		Collections.sort(out);
		return out;
	}

	public List<String> validate(String location, JsonNode node) {
		return validate(location, node, "");
	}

	/** Action methods in this version ({@code mc.goto}, ...), from index.json. */
	public Set<String> ops() {
		return ops;
	}

	/** Event methods in this version, from index.json. */
	public Set<String> events() {
		return events;
	}

	/** codes.json, parsed. */
	public JsonNode codes() {
		return codes.deepCopy();
	}
}
