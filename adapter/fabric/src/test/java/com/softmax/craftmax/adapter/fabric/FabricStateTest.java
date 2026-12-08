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
        assertTrue(s.claimed(owner,"minecraft:overworld",-16,-16));
        assertFalse(s.claimed(owner,"minecraft:overworld",16,0));
        assertFalse(s.claimed(owner,"minecraft:the_nether",0,0));
        assertTrue(new FabricState(dir).claimed(owner,"minecraft:overworld",0,0));
        assertThrows(IllegalArgumentException.class,()->s.claim(owner,new FabricState.Claim("minecraft:overworld",100,0)));
        assertThrows(IllegalArgumentException.class,()->s.claim(UUID.randomUUID(),new FabricState.Claim("minecraft:overworld",31,0)));
        s.claim(UUID.randomUUID(),new FabricState.Claim("minecraft:overworld",32,0));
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
        for(String name:List.of("[AI] Pip","Pip\nkill","","a b","§red","1name")) assertFalse(FabricState.validName(name));
        assertTrue(FabricState.validName("Pip"));
    }
}
