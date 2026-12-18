package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.nio.charset.StandardCharsets;

class StateCapTest {
    @Test void advisoryPerceptionAndContainerMemoryNeverOverflowMandatoryState() {
        var d=scene(0);d.put("near",List.of());d.put("entities",List.of());
        d.put("container_memory",List.of(Map.of("signLabel","x".repeat(4000))));
        d.put("perception",Map.of("hazards",List.of("x".repeat(4000))));
        var frame=codec.stateEvent(1,1,"h_a",d,2048);
        assertTrue(codec.text(frame).getBytes(StandardCharsets.UTF_8).length<=2048);
        var out=frame.path("params").path("data");assertTrue(out.path("truncated").asBoolean());
        assertFalse(out.has("perception"));assertTrue(out.path("container_memory").isEmpty());
        assertTrue(d.containsKey("perception"));assertTrue(d.containsKey("container_memory"));
        assertTrue(Schemas.load().validate("events/mc.state.json",frame.get("params")).isEmpty());
    }

    @Test void optionalOwnerSnapshotCannotDisplaceDelegationRosterAtMinimumCap() {
        var d=scene(0);d.put("near",List.of());d.put("entities",List.of());
        var owner=new LinkedHashMap<String,Object>();owner.put("online",true);
        owner.put("delegation_epoch","e".repeat(128));d.put("owner",owner);
        var pose=Map.of("version",1,"captured_at",1,"pos",Map.of("x",0,"y",80,"z",0),
            "yaw",0,"pitch",0,"look",Map.of("x",0,"y",0,"z",1),"looking_at",Map.of("x",1,"y",80,"z",0,"block","minecraft:stone","face","west","distance",1),
            "entity",Map.of("id","e_cow","type","minecraft:cow","distance",0.5),"under_feet",Map.of("x",0,"y",79,"z",0,"block","minecraft:stone"));
        boolean exercised=false;
        for(int count=1;count<=32;count++) {
            var delegates=new ArrayList<String>();for(int i=0;i<count;i++)delegates.add("p_"+String.format("%064d",i));
            owner.put("delegates",delegates);owner.remove("snapshot");
            if(codec.text(codec.event("mc.state",1,1,"h_a",d)).getBytes(StandardCharsets.UTF_8).length>2048)break;
            owner.put("snapshot",pose);
            if(codec.text(codec.event("mc.state",1,1,"h_a",d)).getBytes(StandardCharsets.UTF_8).length<=2048)continue;
            var frame=codec.stateEvent(1,1,"h_a",d,2048);var out=frame.path("params").path("data");
            assertTrue(codec.text(frame).getBytes(StandardCharsets.UTF_8).length<=2048);
            assertEquals(codec.mapper().valueToTree(delegates),out.path("owner").path("delegates"));
            assertFalse(out.path("owner").has("snapshot"));assertTrue(owner.containsKey("snapshot"));
            assertTrue(Schemas.load().validate("events/mc.state.json",frame.get("params")).isEmpty());exercised=true;break;
        }
        assertTrue(exercised,"fixture must cross the actual whole-frame UTF-8 minimum cap");
    }
    @Test void droppingSnapshotRestoresObservationsThatFitWithoutIt() {
        var d=scene(3);
        var owner=new LinkedHashMap<String,Object>();owner.put("online",true);
        var delegates=new ArrayList<String>();
        for(int i=0;i<16;i++)delegates.add("p_"+String.format("%064d",i));
        owner.put("delegates",delegates);d.put("owner",owner);
        var baseline=codec.stateEvent(1,1,"h_a",d,2048);
        // A schema-valid maximal snapshot pushes even the empty-observation
        // frame above the minimum cap. Compare with independent no-pose cap.
        owner.put("snapshot",Map.of("version",1,"captured_at",Long.MAX_VALUE,
            "pos",Map.of("x",123456.123456,"y",123456.123456,"z",123456.123456),
            "yaw",123.123456,"pitch",12.123456,"look",Map.of("x",.123456,"y",.123456,"z",.123456),
            "looking_at",Map.of("x",1,"y",80,"z",0,"block","minecraft:"+"s".repeat(118),"face","west","distance",1.123456),
            "entity",Map.of("id","e_"+"s".repeat(70),"type","minecraft:"+"s".repeat(118),"distance",.123456),
            "under_feet",Map.of("x",0,"y",79,"z",0,"block","minecraft:"+"s".repeat(118))));
        assertEquals(baseline, codec.sessionEvent("mc.state",1,1,"h_a",d,false,2048));
        assertTrue(owner.containsKey("snapshot"));
        var actual=codec.stateEvent(1,1,"h_a",d,2048);
        var out=actual.path("params").path("data");
        assertFalse(out.path("owner").has("snapshot"));
        for(String key:List.of("scan","entities","near"))
            assertEquals(baseline.path("params").path("data").get(key),out.get(key));
        assertTrue(out.path("near").size()>0);
        assertTrue(Schemas.load().validate("events/mc.state.json",actual.get("params")).isEmpty());
    }
    @Test void optionalPoseNeverDisplacesAnExactlyMinimumCapState() {
        var d=scene(0);d.put("near",List.of());d.put("entities",List.of());
        var owner=new LinkedHashMap<String,Object>();owner.put("online",true);d.put("owner",owner);
        boolean exercised=false;
        for(int count=1;count<=32;count++) {
            var delegates=new ArrayList<String>();for(int i=0;i<count;i++)delegates.add("p_"+String.format("%064d",i));
            owner.put("delegates",delegates);d.put("task","");
            int padding=2048-codec.text(codec.event("mc.state",1,1,"h_a",d)).getBytes(StandardCharsets.UTF_8).length;
            if(padding<0||padding>128)continue;
            d.put("task","t".repeat(padding));
            var original=codec.event("mc.state",1,1,"h_a",d);
            assertEquals(2048,codec.text(original).getBytes(StandardCharsets.UTF_8).length);
            var pose=new LinkedHashMap<String,Object>(Map.of("version",1,"captured_at",1,
                "pos",Map.of("x",0,"y",80,"z",0),"yaw",0,"pitch",0,"look",Map.of("x",0,"y",0,"z",1)));
            for(String k:List.of("looking_at","entity","under_feet"))pose.put(k,null);
            owner.put("snapshot",pose);
            var out=codec.stateEvent(1,1,"h_a",d,2048);
            assertEquals(original,out);
            assertTrue(Schemas.load().validate("events/mc.state.json",out.get("params")).isEmpty());
            exercised=true;break;
        }
        assertTrue(exercised);
    }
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
