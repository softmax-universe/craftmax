package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.adapter.core.StagedOpening;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FabricStateTest {
    @TempDir Path dir;
    static final FabricState.Perception.Cell FEET=new FabricState.Perception.Cell(0,64,0);
    static final FabricState.Perception.Block AIR=new FabricState.Perception.Block("minecraft:air",false,true);
    static final FabricState.Perception.Block STONE=new FabricState.Perception.Block("minecraft:stone",true,false);
    static class ScanWorld implements FabricState.Perception.Port {
        final Map<FabricState.Perception.Cell,FabricState.Perception.Block> blocks=new HashMap<>();
        final Set<FabricState.Perception.Cell> hidden=new HashSet<>(),unloaded=new HashSet<>();
        int reads,rays;
        public FabricState.Perception.Block block(FabricState.Perception.Cell p) {
            reads++;return unloaded.contains(p)?null:blocks.getOrDefault(p,p.y()<64?STONE:AIR);
        }
        public boolean visible(FabricState.Perception.Cell p) {rays++;return !hidden.contains(p);}
        void put(int x,int y,int z,String id) {blocks.put(new FabricState.Perception.Cell(x,y,z),new FabricState.Perception.Block("minecraft:"+id,true,false));}
    }
    @Test void hazardsPoiAndCacheAreBoundedVisibleAndDimensionLocal() {
        var world=new ScanWorld();world.put(1,64,0,"lava");world.put(2,64,0,"fire");world.put(3,64,0,"cactus");
        world.put(4,64,0,"oak_bed");world.put(5,64,0,"crafting_table");world.put(6,64,0,"chest");
        world.hidden.add(new FabricState.Perception.Cell(2,64,0));
        var cache=new FabricState.Perception();var first=cache.scan("overworld",FEET,100,world);
        assertEquals(2,((List<?>)first.get("hazards")).size());assertEquals(3,((List<?>)first.get("poi")).size());
        int reads=world.reads;assertSame(first,cache.scan("overworld",FEET.offset(1,0,0),129,world));assertEquals(reads,world.reads);
        assertNotSame(first,cache.scan("overworld",FEET,130,world));
        var second=cache.scan("overworld",FEET,130,world);
        assertNotSame(second,cache.scan("overworld",FEET.offset(2,0,0),130,world));
        assertNotSame(second,cache.scan("nether",FEET,130,world));
        for(int x=-10;x<=10;x++)for(int z=-10;z<=10;z++)world.put(x,64,z,"lava");
        world.rays=0;var bounded=new FabricState.Perception().scan("overworld",FEET,0,world);
        assertEquals(12,((List<?>)bounded.get("hazards")).size());assertTrue(world.rays<=44);
    }
    @Test void cliffDetectionRequiresThreeBlocksAndKnownWalkableVisibleColumn() {
        var world=new ScanWorld();
        for(int x:List.of(-1,1,2)) for(int y=63;y>=58;y--)world.blocks.put(new FabricState.Perception.Cell(x,y,0),AIR);
        world.blocks.put(new FabricState.Perception.Cell(-1,61,0),STONE);
        var cliff=new FabricState.Perception.Cell(1,64,0);world.blocks.put(cliff.offset(0,-4,0),STONE);
        var drops=FabricState.Perception.drops(FEET,world);assertEquals(2,drops.size());
        assertEquals(3,drops.getFirst().get("depth"));assertEquals(6,drops.get(1).get("depth"));
        world.hidden.add(cliff);assertEquals(1,FabricState.Perception.drops(FEET,world).size());
        world.unloaded.add(new FabricState.Perception.Cell(2,62,0));assertTrue(FabricState.Perception.drops(FEET,world).isEmpty());
        world.hidden.clear();world.blocks.put(cliff.offset(0,-1,0),new FabricState.Perception.Block("minecraft:water",false,false));
        assertTrue(FabricState.Perception.drops(FEET,world).isEmpty());
    }
    @Test void scanFailuresAreUnknownNotAnEmptySafeWorld() {
        var world=new ScanWorld() {@Override public FabricState.Perception.Block block(FabricState.Perception.Cell p) {throw new IllegalStateException();}};
        assertEquals(true,new FabricState.Perception().scan("overworld",FEET,0,world).get("failed"));
    }
    @Test void containerMemoryDeduplicatesBothHalvesAndPersistsOwnerAndDimensionScope() throws Exception {
        var state=new FabricState(dir);var owner=UUID.randomUUID();var other=UUID.randomUUID();
        var a=new FabricContainerEvents.Cell(0,64,0);var b=new FabricContainerEvents.Cell(1,64,0);
        state.containers.record(owner,"minecraft:overworld","minecraft:chest",List.of(a),Map.of("minecraft:stone",2),null,1);
        state.containers.record(owner,"minecraft:overworld","minecraft:chest",List.of(a,b),Map.of("minecraft:stone",5),"Stone",2);
        state.containers.record(owner,"minecraft:overworld","minecraft:chest",List.of(b,a),Map.of("minecraft:stone",7),"Stone",3);
        var rows=new FabricState(dir).containers.all(owner,"minecraft:overworld");assertEquals(1,rows.size());
        assertEquals(a.pos(),rows.getFirst().get("pos"));assertEquals(Map.of("minecraft:stone",7),rows.getFirst().get("items"));
        assertEquals("Stone",rows.getFirst().get("signLabel"));assertEquals(true,rows.getFirst().get("double"));
        assertTrue(state.containers.all(other,"minecraft:overworld").isEmpty());assertTrue(state.containers.all(owner,"minecraft:the_nether").isEmpty());
        state.containers.record(owner,"minecraft:overworld","minecraft:chest",List.of(b),Map.of(),null,4);
        assertEquals(1,state.containers.all(owner,"minecraft:overworld").size());
        assertEquals(false,state.containers.all(owner,"minecraft:overworld").getFirst().get("double"));
        assertFalse(state.containers.all(owner,"minecraft:overworld").getFirst().containsKey("signLabel"));
    }
    @Test void signLabelsAssociateWithEitherHalfAndOnlyAdjacentSigns() {
        var a=new net.minecraft.core.BlockPos(0,64,0);var b=a.east();
        var signs=new HashMap<net.minecraft.core.BlockPos,List<String>>();signs.put(b.east(),List.of("  Building ",""," Stone "));
        assertEquals("Building Stone",FabricContainerEvents.signLabel(List.of(a,b),signs::get));
        signs.clear();signs.put(a.above(),List.of("x".repeat(50)));assertEquals("x".repeat(40),FabricContainerEvents.signLabel(List.of(a),signs::get));
        signs.clear();signs.put(a.below(),List.of("Invisible below"));assertNull(FabricContainerEvents.signLabel(List.of(a),signs::get));
    }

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
    @Test void creativeBoundsCover50SquareAndRestoreStrictBoundsOnProfileChange() throws Exception {
        Properties config=new Properties(); config.setProperty("profile","creative-sandbox");
        FabricState s=new FabricState(dir,config); UUID owner=UUID.randomUUID();
        s.claim(owner,new FabricState.Claim("minecraft:overworld",100,-100));
        assertEquals(64,s.claimRadius);
        for(int x=75;x<125;x++) for(int z=-125;z<-75;z++) assertTrue(s.claimed(owner,"minecraft:overworld",x,z));
        assertTrue(s.claimed(owner,"minecraft:overworld",36,-164));
        assertTrue(s.claimed(owner,"minecraft:overworld",163.999,-36.001));
        assertFalse(s.claimed(owner,"minecraft:overworld",164,-100));
        assertFalse(s.claimed(owner,"minecraft:overworld",100,-36));
        assertFalse(s.claimed(owner,"minecraft:overworld",35.999,-100));
        assertFalse(s.claimed(owner,"minecraft:the_nether",100,-100));
        assertTrue(new FabricState(dir,config).claimed(owner,"minecraft:overworld",150,-100));
        assertThrows(IllegalArgumentException.class,()->s.claim(UUID.randomUUID(),new FabricState.Claim("minecraft:overworld",227,-100)));
        s.claim(UUID.randomUUID(),new FabricState.Claim("minecraft:overworld",228,-100));
        config.setProperty("profile","conformance"); config.setProperty("claim-radius","256");
        FabricState strict=new FabricState(dir,config);
        assertEquals(8,strict.claimRadius);
        assertTrue(strict.claimed(owner,"minecraft:overworld",92,-108));
        assertFalse(strict.claimed(owner,"minecraft:overworld",108,-100));
        assertFalse(strict.claimed(owner,"minecraft:overworld",100,-92));
        assertFalse(strict.claimed(owner,"minecraft:overworld",150,-100));
    }
    @Test void onlyExplicitCreativeProfileAcceptsRadiusOverride() throws Exception {
        Properties config=new Properties(); config.setProperty("claim-radius","128");
        for(String profile:List.of("conformance","multiplayer","unknown")) {
            config.setProperty("profile",profile); assertEquals(8,FabricState.claimRadius(config));
        }
        config.setProperty("profile","creative-sandbox"); assertEquals(128,FabricState.claimRadius(config));
        for(String bad:List.of("0","7","4097","-1","x","1.5","2147483648")) {
            config.setProperty("claim-radius",bad); assertThrows(java.io.IOException.class,()->new FabricState(dir,config));
        }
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
