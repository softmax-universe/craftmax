package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** networknt parity with the driver's strict state-discriminated preview checks. */
class PreviewEvidenceTest {
    private static Map<String, ObjectNode> previews() throws Exception {
        ObjectNode page = (ObjectNode) SpecExamplesTest.JSON.readTree("""
            {"id":"preview-example","digest":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
             "revision":"r1","source":{"x":-6,"y":78,"z":7},"count":1,
             "cells":[{"x":0,"y":78,"z":0,"block":"minecraft:stone"}],"cursor":0,"next_cursor":null}
            """);
        Map<String, ObjectNode> out = new LinkedHashMap<>();
        ObjectNode upload = SpecExamplesTest.JSON.createObjectNode().put("state", "uploading")
            .put("upload", "upload-example").put("revision", "r1").put("count", 1).put("received", 0);
        upload.set("source", page.get("source"));
        out.put("uploading", upload);
        out.put("draft", page.deepCopy().put("state", "draft"));
        out.put("confirmed", page.deepCopy().put("state", "confirmed").put("approval", "approval-example"));
        ObjectNode leased = page.deepCopy().put("state", "leased").put("lease", "lease-example");
        leased.putObject("context");
        out.put("leased", leased);
        out.put("cancelled", SpecExamplesTest.JSON.createObjectNode().put("state", "cancelled"));
        return out;
    }

    private static void check(ObjectNode preview, boolean valid) {
        ObjectNode result = SpecExamplesTest.JSON.createObjectNode()
            .put("status", "done").put("code", "previewed").put("note", "");
        result.putObject("evidence").set("preview", preview);
        ObjectNode response = SpecExamplesTest.JSON.createObjectNode()
            .put("jsonrpc", "2.0").put("id", "preview-schema");
        response.set("result", result);
        var errors = SpecExamplesTest.toRuntime(response, "mc.preview");
        assertEquals(valid, errors.isEmpty(), () -> preview + " errors: " + errors);
    }

    @TestFactory List<DynamicTest> exactNativeStateFields() throws Exception {
        Map<String, ObjectNode> previews = previews();
        ObjectNode allFields = SpecExamplesTest.JSON.createObjectNode();
        previews.values().forEach(allFields::setAll);
        allFields.put("unexpected", true);
        List<DynamicTest> tests = new ArrayList<>();
        previews.forEach((state, preview) -> {
            tests.add(DynamicTest.dynamicTest(state + " native shape", () -> check(preview, true)));
            if (!state.equals("cancelled")) tests.add(DynamicTest.dynamicTest(state + " creative null source",
                () -> check(preview.deepCopy().putNull("source"), true)));
            preview.fieldNames().forEachRemaining(field -> {
                ObjectNode missing = preview.deepCopy();
                missing.remove(field);
                tests.add(DynamicTest.dynamicTest(state + " missing " + field, () -> check(missing, false)));
            });
            allFields.fields().forEachRemaining(field -> {
                if (preview.has(field.getKey())) return;
                ObjectNode extra = preview.deepCopy();
                extra.set(field.getKey(), field.getValue());
                tests.add(DynamicTest.dynamicTest(state + " with " + field.getKey(), () -> check(extra, false)));
            });
            if (!state.equals("cancelled")) tests.add(DynamicTest.dynamicTest(state + " state alone",
                () -> check(SpecExamplesTest.JSON.createObjectNode().put("state", state), false)));
        });
        return tests;
    }

    @TestFactory List<DynamicTest> pagedFieldConstraints() throws Exception {
        Map<String, ObjectNode> previews = previews();
        ObjectNode invalid = (ObjectNode) SpecExamplesTest.JSON.readTree("""
            {"digest":"not-a-digest","revision":"","source":{"x":0,"y":0},"count":0,
             "cursor":-1,"next_cursor":"64"}
            """);
        var oversized = invalid.putArray("cells");
        for (int i = 0; i < 65; i++) oversized.add(previews.get("draft").get("cells").get(0));
        List<DynamicTest> tests = new ArrayList<>();
        for (String state : List.of("draft", "confirmed", "leased")) {
            ObjectNode preview = previews.get(state);
            tests.add(DynamicTest.dynamicTest(state + " first page",
                () -> check(preview.deepCopy().put("count", 4096).put("next_cursor", 64), true)));
            ObjectNode empty = preview.deepCopy().put("cursor", 1);
            empty.putArray("cells");
            tests.add(DynamicTest.dynamicTest(state + " terminal empty page", () -> check(empty, true)));
            invalid.fields().forEachRemaining(field -> {
                ObjectNode bad = preview.deepCopy();
                bad.set(field.getKey(), field.getValue());
                tests.add(DynamicTest.dynamicTest(state + " invalid " + field.getKey(), () -> check(bad, false)));
            });
        }
        tests.add(DynamicTest.dynamicTest("negative received",
            () -> check(previews.get("uploading").deepCopy().put("received", -1), false)));
        tests.add(DynamicTest.dynamicTest("null context",
            () -> check(previews.get("leased").deepCopy().putNull("context"), false)));
        return tests;
    }
}
