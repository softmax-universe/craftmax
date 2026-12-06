package com.softmax.craftmax.adapter.core;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The one result of an action: {@code status} ({@code done}, {@code rejected}, {@code failed}, {@code cancelled},
 * {@code timed_out}), a stable {@code code}, a {@code note} for people and the {@code evidence}. Evidence values are
 * plain Java values (maps, lists, strings, numbers, null) so core/ needs no JSON library.
 */
public record Result(String status, String code, String note, Map<String, Object> evidence) {
	public Result {
		evidence = java.util.Collections.unmodifiableMap(new LinkedHashMap<>(evidence));
	}

	public static Result rejected(String code, String note) {
		return new Result("rejected", code, note, Map.of());
	}
}
