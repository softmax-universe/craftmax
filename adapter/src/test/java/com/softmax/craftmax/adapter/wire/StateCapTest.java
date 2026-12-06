package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.nio.charset.StandardCharsets;

class StateCapTest {
    final Codec codec=new Codec(Schemas.load());
    Map<String,Object> scene(int n) {
        Map<String,Object> d=new LinkedHashMap<>();
        d.put("pos",Map.of("x",0,"y",80,"z",0)); d.put("hp",20);
        d.put("inventory",List.of(Map.of("item","minecraft:dirt","count",64)));
        d.put("owner",Map.of("online",true,"pos",Map.of("x",1,"y",80,"z",0)));
        d.put("task","moving"); d.put("near",List.of(Map.of("pos",Map.of("x",1,"y",80,"z",0),"block","minecraft:stone")));
        List<Object> scan=new ArrayList<>();
        for(int i=n-1;i>=0;i--) scan.add(Map.of("pos",Map.of("x",i%100,"y",80+i/100,"z",0),"block","minecraft:diamond_block"));
        d.put("scan",scan); d.put("entities",List.of(Map.of("kind","minecraft:cow","pos",Map.of("x",2,"y",80,"z",0))));
        return d;
    }
    @Test void fiveThousandVisibleObservationsFitWholeUtf8EnvelopeAndKeepMandatoryFields() {
        var input=scene(5000); input.put("task", "行".repeat(128));
        var capped=codec.stateEvent(Long.MAX_VALUE,Long.MAX_VALUE,"h_"+"x".repeat(70),input,16384);
        assertTrue(codec.text(capped).getBytes(StandardCharsets.UTF_8).length<=16384);
        var d=capped.path("params").path("data"); assertTrue(d.path("truncated").asBoolean());
        for(String key:List.of("pos","hp","inventory","owner","task","near","entities")) assertEquals(codec.mapper().valueToTree(input.get(key)),d.get(key));
        assertEquals(5000,((List<?>)input.get("scan")).size());
        assertEquals(0,d.path("scan").get(0).path("pos").path("x").asInt());
        assertTrue(d.path("scan").size()<5000);
        assertTrue(Schemas.load().validate("events/mc.state.json", capped.get("params")).isEmpty());
        // The input's coordinates are synthetic observations, not a claim about Paper visibility.
    }
    @Test void smallStateIsUnchangedAndEntitiesThenNearAreOnlyFallbacks() {
        var input=scene(1); assertFalse(codec.stateEvent(1,1,"h_a",input,16384).path("params").path("data").has("truncated"));
        var d=scene(5000); List<Object> entities=new ArrayList<>();
        for(int i=0;i<128;i++) entities.add(Map.of("kind","minecraft:cow","pos",Map.of("x",i,"y",80,"z",0)));
        d.put("entities",entities);
        var capped=codec.stateEvent(1,1,"h_a",d,2048); var out=capped.path("params").path("data");
        assertTrue(codec.text(capped).getBytes(StandardCharsets.UTF_8).length<=2048);
        assertEquals(0,out.path("scan").size()); assertTrue(out.path("entities").size()<128);
        assertEquals(codec.mapper().valueToTree(d.get("near")),out.get("near"));
        assertTrue(Schemas.load().validate("events/mc.state.json",capped.get("params")).isEmpty());
    }
}
