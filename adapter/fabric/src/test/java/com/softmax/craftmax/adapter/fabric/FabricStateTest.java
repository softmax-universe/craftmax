package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.adapter.core.StagedOpening;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FabricStateTest {
    @TempDir Path dir;
    @Test void absentClaimIsDeniedAndClaimsSurviveRestart() throws Exception {
        UUID owner=UUID.randomUUID(); FabricState s=new FabricState(dir);
        assertFalse(s.claimed(owner,"minecraft:overworld",0,0));
        s.claim(owner,new FabricState.Claim("minecraft:overworld",0,0));
        assertTrue(s.claimed(owner,"minecraft:overworld",-8,-8));
        assertTrue(s.claimed(owner,"minecraft:overworld",7.999,7.999));
        assertFalse(s.claimed(owner,"minecraft:overworld",8,0));
        assertFalse(s.claimed(owner,"minecraft:overworld",0,8));
        assertFalse(s.claimed(owner,"minecraft:overworld",-8.001,0));
        assertFalse(s.claimed(owner,"minecraft:the_nether",0,0));
        assertTrue(new FabricState(dir).claimed(owner,"minecraft:overworld",0,0));
        assertThrows(IllegalArgumentException.class,()->s.claim(owner,new FabricState.Claim("minecraft:overworld",100,0)));
        assertThrows(IllegalArgumentException.class,()->s.claim(UUID.randomUUID(),new FabricState.Claim("minecraft:overworld",15,0)));
        s.claim(UUID.randomUUID(),new FabricState.Claim("minecraft:overworld",16,0));
    }
    @Test void killLatchesAreIndependentAndPersistedBeforeRelease() throws Exception {
        FabricState s=new FabricState(dir); s.kill("h_test",true); s.kill("all",true); s.kill("all",false);
        FabricState restored=new FabricState(dir); assertTrue(restored.kills.killed("h_test")); assertFalse(restored.kills.killed("h_other"));
        restored.kill("h_test",false); assertFalse(new FabricState(dir).kills.killed("h_test"));
    }
    @Test void invalidSnapshotsFailClosed() throws Exception {
        new FabricState(dir); Files.writeString(dir.resolve("state.json"),"{}"); assertThrows(Exception.class,()->new FabricState(dir));
        Files.writeString(dir.resolve("state.json"),"not json"); assertThrows(Exception.class,()->new FabricState(dir));
    }
    @Test void malformedKeyAndOpeningFailClosed() throws Exception {
        new FabricState(dir); Files.write(dir.resolve("player-key"),new byte[0]); assertThrows(Exception.class,()->new FabricState(dir));
    }
    @Test void incompleteOrCoercedClaimCoordinatesFailClosed() throws Exception {
        FabricState state=new FabricState(dir); UUID owner=UUID.randomUUID();
        state.claim(owner,new FabricState.Claim("minecraft:overworld",0,0));
        for(String coordinates:List.of("",",\"x\":0",",\"x\":null,\"z\":0",",\"x\":\"0\",\"z\":0",",\"x\":0.5,\"z\":0",",\"x\":2147483648,\"z\":0",",\"x\":0,\"z\":30000001")) {
            Files.writeString(dir.resolve("state.json"),"{\"globalKill\":false,\"claims\":{\""+owner+"\":{\"dimension\":\"minecraft:overworld\""+coordinates+"}},\"helpers\":{},\"classes\":{},\"killed\":[]}");
            assertThrows(java.io.IOException.class,()->new FabricState(dir),coordinates);
        }
    }
    @Test void opaqueOwnerIdStableAndMinorDefault() throws Exception {
        UUID id=UUID.randomUUID(); FabricState s=new FabricState(dir); String opaque=s.playerId(id);
        assertTrue(opaque.matches("p_[0-9a-f]{32}")); assertFalse(opaque.contains(id.toString()));
        assertEquals(opaque,new FabricState(dir).playerId(id)); assertEquals("minor",s.dataClass(id));
        s.classes.put(id,"adult"); s.save(); assertEquals("adult",new FabricState(dir).dataClass(id));
    }
    @Test void openingPersistsAndRejectsOwners() throws Exception {
        UUID owner=UUID.randomUUID(); FabricState s=new FabricState(dir); s.opening(new StagedOpening("none",0,Set.of()));
        assertFalse(new FabricState(dir).opening.allows(owner)); s.opening(new StagedOpening("list",0,Set.of(owner)));
        assertTrue(new FabricState(dir).opening.allows(owner)); assertFalse(s.opening.allows(UUID.randomUUID()));
    }
    @Test void invalidNamesCannotInjectAiTagsOrChat() {
        for(String name:List.of("[AI] Pip","Pip\nkill","","a b","§red","1name","P".repeat(25))) assertFalse(FabricState.validName(name));
        assertTrue(FabricState.validName("Pip"));
        assertTrue(FabricState.validName("P".repeat(24)));
    }
    @Test void samePlotReclaimIsIdempotentButNeverMovesOrChangesDimension() throws Exception {
        FabricState s=new FabricState(dir); UUID owner=UUID.randomUUID();
        var claim=new FabricState.Claim("minecraft:overworld",0,0);s.claim(owner,claim);
        byte[] before=Files.readAllBytes(dir.resolve("state.json"));
        s.claim(owner,claim);assertArrayEquals(before,Files.readAllBytes(dir.resolve("state.json")));
        for(var moved:List.of(new FabricState.Claim("minecraft:overworld",1,0),new FabricState.Claim("minecraft:the_nether",0,0)))
            assertThrows(IllegalArgumentException.class,()->s.claim(owner,moved));
        assertEquals(claim,new FabricState(dir).claims.get(owner));
    }
    @Test void demoOverlapRequiresExplicitOptInAndCannotSilentlyReloadAsExclusive() throws Exception {
        Files.writeString(dir.resolve("adapter.properties"),"demo-overlapping-claims=true\n");
        FabricState s=new FabricState(dir);UUID a=UUID.randomUUID(),b=UUID.randomUUID();
        s.claim(a,new FabricState.Claim("minecraft:overworld",0,0));s.claim(b,new FabricState.Claim("minecraft:overworld",5,0));
        assertEquals(2,new FabricState(dir).claims.size());
        Files.writeString(dir.resolve("adapter.properties"),"demo-overlapping-claims=false\n");
        assertThrows(java.io.IOException.class,()->new FabricState(dir));
    }
    @Test void helperChunkCustodyPersistsAcrossFreshState() throws Exception {
        var s=new FabricState(dir);var owner=UUID.randomUUID();
        var h=new FabricState.Helper("h_chunk",owner,"Pip",UUID.randomUUID(),"minecraft:overworld",1,-2);
        s.helpers.put(h.id(),h);s.save();assertEquals(h,new FabricState(dir).helpers.get(h.id()));
    }
    @Test void namePolicyUsesConfiguredSpellingAndEmptyListRejectsEverything() throws Exception {
        FabricState defaults=new FabricState(dir);assertEquals("Pip",defaults.approvedName("pIP"));
        assertEquals("Pip",defaults.approvedName(null));assertNull(defaults.approvedName("NotApproved"));
        Files.writeString(dir.resolve("adapter.properties"),"names=Zed,Dot\n");
        FabricState configured=new FabricState(dir);assertEquals("Zed",configured.approvedName(null));
        assertEquals("Dot",configured.approvedName("dot"));assertNull(configured.approvedName("Pip"));
        Files.writeString(dir.resolve("adapter.properties"),"names=\n");
        FabricState empty=new FabricState(dir);assertNull(empty.approvedName(null));assertNull(empty.approvedName("Pip"));
        Files.writeString(dir.resolve("adapter.properties"),"names=[AI] Pip\n");
        assertThrows(java.io.IOException.class,()->new FabricState(dir));
    }
}
