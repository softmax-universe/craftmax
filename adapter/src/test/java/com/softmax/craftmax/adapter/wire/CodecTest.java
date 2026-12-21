package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class CodecTest {
    @Test void localGeometryIsNegotiatedImmutableAndSheddable() {
        var perception=Map.<String,Object>of("sky",true,"surface_y",64.0,"standing_on","minecraft:stone","in_fluid",false);
        var data=Map.<String,Object>of("perception",perception,"scan",List.of(),"entities",List.of(),"near",List.of(),"pos",Map.of("x",0,"y",64,"z",0));
        var legacy=CODEC.sessionEvent("mc.state",1,1,"h_test",data,false,false,65536);
        assertFalse(legacy.at("/params/data/perception").has("standing_on"));
        assertFalse(legacy.at("/params/data/perception").has("surface_y"));
        assertFalse(legacy.at("/params/data/perception").has("in_fluid"));
        assertTrue(legacy.at("/params/data/perception/sky").asBoolean());
        assertTrue(CODEC.sessionEvent("mc.state",1,1,"h_test",data,false,true,65536).at("/params/data/perception").has("standing_on"));
        assertTrue(perception.containsKey("standing_on"));
        assertFalse(CODEC.sessionEvent("mc.state",1,1,"h_test",data,false,true,240).at("/params/data").has("perception"));
        var result=new Result("failed","no_path","",Map.of("target_block","unknown","nearest_open",Map.of("pos",Map.of("x",0,"y",64,"z",0),"reachable",true)));
        assertTrue(CODEC.sessionResult("q",result,false).at("/result/evidence").isEmpty());
        assertTrue(CODEC.sessionResult("q",result,true).at("/result/evidence").has("target_block"));
    }

	static final Schemas SCHEMAS = SpecExamplesTest.SCHEMAS;
	static final Codec CODEC = SpecExamplesTest.CODEC;

	static Inbound.Refused refused(String text) {
		return assertInstanceOf(Inbound.Refused.class, CODEC.decode(text));
	}

    @Test void worldIdentitySurvivesStateProjection() {
        String world = "00000000-0000-0000-0000-000000000001";
        var data = Map.<String,Object>of("world_id",world);
        assertEquals(world,CODEC.sessionEvent("mc.state",1,1,"h_test",data,true,65536).at("/params/data/world_id").asText());
        assertEquals(world,CODEC.sessionEvent("mc.state",1,1,"h_test",data,false,65536).at("/params/data/world_id").asText());
    }

    @Test void legacyProjectionNeverLiesAboutOutOfRangeOwnerFlight() throws Exception {
        var json = new com.fasterxml.jackson.databind.ObjectMapper();
        var root = java.nio.file.Path.of(System.getProperty("craftmax.spec"), "examples/valid");
        for (String method : List.of("mc.heard", "mc.state")) {
            var original = json.readTree(java.nio.file.Files.readString(root.resolve("event." + method + ".owner-flight.json")));
            var data = (com.fasterxml.jackson.databind.node.ObjectNode) original.path("message").path("params").path("data");
            for (int y : new int[]{-2049, -2048, 2047, 2050}) {
                var position = method.equals("mc.state") ? data.path("owner").path("pos") : data.path("owner_pos");
                ((com.fasterxml.jackson.databind.node.ObjectNode)position).put("y", y);
                Map<String,Object> values = json.convertValue(data, new com.fasterxml.jackson.core.type.TypeReference<>() {});
                var extended = CODEC.sessionEvent(method, 1, 1, "h_test", values, true, 65536);
                assertEquals(y, method.equals("mc.state") ? extended.at("/params/data/owner/pos/y").asInt() : extended.at("/params/data/owner_pos/y").asInt());
                var legacy = CODEC.sessionEvent(method, 1, 1, "h_test", values, false, 65536);
                if (y < -2048 || y > 2047) {
                    if (method.equals("mc.heard")) assertNull(legacy);
                    else assertFalse(legacy.at("/params/data/owner").has("pos"));
                } else {
                    assertNotNull(legacy);
                    assertEquals(y, method.equals("mc.state") ? legacy.at("/params/data/owner/pos/y").asInt() : legacy.at("/params/data/owner_pos/y").asInt());
                }
                assertEquals(y, position.path("y").asInt(), "projection never mutates source");
            }
        }
    }

    @Test void ownerPresenceEpochIsNegotiatedAndDoesNotMutateSource() {
        var owner=new java.util.LinkedHashMap<String,Object>();owner.put("online",true);owner.put("presence_epoch","owner-generation");
        Map<String,Object> data=Map.of("owner",owner);
        var extended=CODEC.sessionEvent("mc.state",1,1,"h_test",data,true,65536);
        var legacy=CODEC.sessionEvent("mc.state",1,1,"h_test",data,false,65536);
        assertEquals("owner-generation",extended.at("/params/data/owner/presence_epoch").asText());
        assertFalse(legacy.at("/params/data/owner").has("presence_epoch"));assertTrue(owner.containsKey("presence_epoch"));
    }
	@Test void notJsonIsAParseErrorWithNullId() {
		for (String t : List.of("{", "not json", "", "{\"a\":1} trailing", "{\"a\":1,\"a\":2}", "NaN")) {
			Inbound.Refused r = refused(t);
			assertEquals(ErrorCode.PARSE_ERROR, r.error(), t);
			assertNull(r.id());
		}
	}

	@Test void badFramingKeepsAReadableId() {
		Inbound.Refused r = refused("{\"jsonrpc\":\"2.0\",\"id\":\"x-1\",\"method\":\"hello\",\"params\":{},\"extra\":1}");
		assertEquals(ErrorCode.BAD_MESSAGE, r.error());
		assertEquals("x-1", r.id());
		Inbound.Refused n = refused("{\"jsonrpc\":\"2.0\",\"id\":7,\"method\":\"hello\",\"params\":{}}");
		assertEquals(ErrorCode.BAD_MESSAGE, n.error());
		assertNull(n.id());
	}

	@Test void unknownMethodAndBadArgs() {
		Inbound.Refused u = refused("{\"jsonrpc\":\"2.0\",\"id\":\"a\",\"method\":\"mc.dance\",\"params\":{}}");
		assertEquals(ErrorCode.UNKNOWN_OP, u.error());
		assertEquals("mc.dance", u.method());
		Inbound.Refused b = refused("{\"jsonrpc\":\"2.0\",\"id\":\"a\",\"method\":\"mc.stop\",\"params\":{\"body\":\"h_1\",\"deadline_s\":5,\"args\":{},\"x\":1}}");
		assertEquals(ErrorCode.BAD_ARGS, b.error());
		assertTrue(b.detail().contains("/params"), b.detail());
	}

	@Test void callBecomesAnAction() {
		Inbound.Call c = assertInstanceOf(Inbound.Call.class, CODEC.decode(
				"{\"jsonrpc\":\"2.0\",\"id\":\"a-41\",\"method\":\"mc.goto\",\"params\":{\"body\":\"h_7f\",\"deadline_s\":20,\"args\":{\"x\":12,\"y\":80,\"z\":8}}}"));
		Action a = CODEC.action(c);
		assertEquals("a-41", a.id());
		assertEquals("mc.goto", a.op());
		assertEquals("h_7f", a.body());
		assertEquals(20, a.deadlineS());
		assertEquals(Map.of("x", 12, "y", 80, "z", 8), a.args());
	}

	@Test void menuNumericTypesAreFiniteAndPreserved() throws Exception {
		String template = "{\"jsonrpc\":\"2.0\",\"id\":\"numeric\",\"method\":\"menu.open\",\"params\":{\"body\":\"h_pip\",\"deadline_s\":10,\"args\":{\"title\":\"Jobs\",\"items\":[{\"slot\":0,\"icon\":\"minecraft:chest\",\"label\":\"Job\",\"job\":\"test\",\"params\":{\"n\":NUMBER}}]}}}";
		for (String number : List.of("1e309", "-1e309", "9007199254740992"))
			assertEquals(ErrorCode.BAD_ARGS, refused(template.replace("NUMBER", number)).error());
		for (String value : List.of("9007199254740991", "-9007199254740991", "1.5", "1e-100", "\"Infinity\"")) {
			Inbound.Call call = assertInstanceOf(Inbound.Call.class, CODEC.decode(template.replace("NUMBER", value)));
			Object actual = ((Map<?,?>)((Map<?,?>)((List<?>)CODEC.action(call).args().get("items")).getFirst()).get("params")).get("n");
			JsonNode roundtrip = CODEC.mapper().readTree(CODEC.text(CODEC.event("menu.chosen", 1, 1, "h_pip", Map.of("n", actual))));
			JsonNode n = roundtrip.path("params").path("data").path("n");
			if (value.startsWith("\"")) assertEquals("Infinity", n.textValue());
			else { assertTrue(n.isNumber()); assertEquals(Double.parseDouble(value), n.doubleValue()); }
		}
	}

	@Test void encodedMessagesPassTheSpec() {
		EndpointConfig cfg = EndpointConfig.of("127.0.0.1", 0, "t", "demo-a");
		assertEquals(List.of(), SpecExamplesTest.toRuntime(CODEC.helloResult("h-1", cfg), "hello"));
		assertEquals(List.of(), SpecExamplesTest.toRuntime(CODEC.result("a-1", Result.rejected("unknown_body", "no helper h_1")), "mc.goto"));
		assertEquals(List.of(), SpecExamplesTest.toRuntime(CODEC.result("a-2",
				new Result("done", "arrived", "", Map.of("pos", Map.of("x", 1, "y", 2, "z", 3)))), "mc.goto"));
		for (ErrorCode e : ErrorCode.values()) {
			assertEquals(List.of(), SpecExamplesTest.toRuntime(CODEC.error("x", e, "why"), null), e.name());
			assertEquals(List.of(), SpecExamplesTest.toRuntime(CODEC.error(null, e, null), null), e.name());
		}
		JsonNode ev = CODEC.event("body.gone", 1, 1796352000000L, "h_7f3a", Map.of("reason", "removed"));
		assertEquals(List.of(), SpecExamplesTest.toRuntime(ev, null));
	}

	@Test void errorCodesMatchCodesJson() {
		Set<String> seen = new HashSet<>();
		for (JsonNode row : SCHEMAS.codes().get("jsonrpc_errors")) {
			ErrorCode e = ErrorCode.valueOf(row.get("data_code").asText().toUpperCase());
			assertEquals(row.get("code").asInt(), e.code, e.name());
			assertEquals(row.get("close").isNull() ? 0 : row.get("close").asInt(), e.close, e.name());
			seen.add(e.name());
		}
		assertEquals(ErrorCode.values().length, seen.size());
		assertEquals("replaced", SCHEMAS.codes().get("close_codes").get(String.valueOf(ErrorCode.CLOSE_REPLACED)).asText());
	}
}
