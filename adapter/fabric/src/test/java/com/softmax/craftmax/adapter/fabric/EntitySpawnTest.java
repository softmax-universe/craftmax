package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** mc.spawn_entity on controlled native ports: allowlist, count cap, grounding, claim, advertisement. */
class EntitySpawnTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricRuntime runtime;
    FabricBody body;
    Endpoint original;
    final Object session=new Object();
    final List<Entity> added=new ArrayList<>();

    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest(); f.dir=dir; f.setup(); configure(true);
        when(f.level.noCollision(any(),any())).thenReturn(true);
        when(f.level.addFreshEntity(any())).thenAnswer(i->{added.add(i.getArgument(0));return true;});
    }
    void configure(boolean creative) throws Exception {
        if(original!=null) original.shutdown();
        Properties config=new Properties(); config.setProperty("port","0");
        config.setProperty("creative-helper",String.valueOf(creative)); config.setProperty("enforce-claims","true");
        config.setProperty("require-owner-online","false");
        runtime=spy(new FabricRuntime(f.runtime.server,dir,config)); original=runtime.endpoint;
        Endpoint endpoint=mock(Endpoint.class);
        var field=FabricRuntime.class.getDeclaredField("endpoint"); field.setAccessible(true); field.set(runtime,endpoint);
        when(endpoint.connected(session)).thenReturn(true); when(endpoint.statePerSMax()).thenReturn(4);
        runtime.connection=session;
        runtime.state.claim(f.body.helper.owner(),new FabricState.Claim("minecraft:overworld",0,0));
        body=spy(new FabricBody(runtime,f.body.helper,f.entity)); doReturn(null).when(body).workRefusal();
        doReturn(f.body.owner()).when(body).owner();
        runtime.bodies.put(body.helper.id(),body); runtime.state.helpers.put(body.helper.id(),body.helper);
    }
    @AfterEach void cleanup() throws Exception { if(original!=null)original.shutdown(); f.cleanup(); }
    Entity animal() { var e=mock(Entity.class); when(e.getUUID()).thenReturn(UUID.randomUUID()); return e; }
    Action act(Map<String,Object> args) { return new Action(UUID.randomUUID().toString(),"mc.spawn_entity",body.helper.id(),10,args); }
    Map<String,Object> args(String entity,int count,int x,int y,int z) { return Map.of("entity",entity,"count",count,"x",x,"y",y,"z",z); }
    Result spawn(Map<String,Object> args) { return FabricEntitySpawn.spawn(body,act(args),n->animal()); }

    @Test void advertisedOnlyInCreativeSandbox() throws Exception {
        assertTrue(runtime.operations.contains("mc.spawn_entity"));
        configure(false);
        assertFalse(runtime.operations.contains("mc.spawn_entity"));
        var out=new ArrayList<Result>(); runtime.handle(act(args("sheep",1,2,64,2)),out::add);
        assertEquals("unsupported",out.getFirst().code()); assertTrue(added.isEmpty());
    }
    @Test void allowlistIsExactlyThePassiveAnimals() {
        assertEquals(Set.of("sheep","cow","pig","chicken","rabbit","horse","donkey","turtle","fox","cat","wolf","parrot","bee",
            "axolotl","goat","camel","llama","dolphin","frog"),FabricEntitySpawn.ALLOWED);
    }
    @ParameterizedTest @ValueSource(strings={"zombie","creeper","wither","ender_dragon","tnt","minecraft:sheep","warden","iron_golem","villager","player","",
        "SHEEP","skeleton","primed_tnt","item","lightning_bolt"})
    void rejectsHostileBossAndArbitraryEntities(String id) {
        var r=spawn(args(id,1,2,64,2));
        assertEquals("rejected",r.status()); assertEquals("bad_args",r.code()); assertTrue(added.isEmpty());
    }
    @ParameterizedTest @ValueSource(ints={0,-1,9,64,1000})
    void rejectsCountOutsideOneToEight(int count) {
        assertEquals("bad_args",spawn(args("cow",count,2,64,2)).code()); assertTrue(added.isEmpty());
    }
    @Test void rejectsMissingOrNonIntegerArgs() {
        assertEquals("bad_args",spawn(Map.of("entity","cow","count",1,"x",2,"y",64)).code());
        assertEquals("bad_args",spawn(Map.of("entity","cow","count","2","x",2,"y",64,"z",2)).code());
        assertEquals("bad_args",spawn(Map.of("entity","cow","count",1.5,"x",2,"y",64,"z",2)).code());
        assertTrue(added.isEmpty());
    }
    @ParameterizedTest @ValueSource(strings={"sheep","cow","pig","chicken","rabbit","horse","donkey","fox","cat","wolf","parrot","bee","goat","camel","llama","frog"})
    void spawnsEveryLandAnimalAndReportsIdsAndPositions(String id) {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        var r=spawn(args(id,3,2,64,2));
        assertEquals("done",r.status()); assertEquals("spawned",r.code()); assertEquals(3,added.size());
        var rows=(List<?>)r.evidence().get("spawned"); assertEquals(3,rows.size());
        for(int i=0;i<3;i++) {
            var row=(Map<?,?>)rows.get(i);
            assertEquals("e_"+added.get(i).getUUID(),row.get("entity")); assertEquals(id,row.get("kind"));
            assertEquals(Map.of("x",2.5,"y",64,"z",2.5),row.get("pos"));
            verify(added.get(i)).snapTo(2.5,64,2.5);
        }
    }
    @ParameterizedTest @ValueSource(strings={"dolphin","axolotl","turtle"})
    void aquaticAnimalsRequireWaterNotLava(String id) {
        var pos = new BlockPos(2,64,2);
        when(f.level.getBlockState(pos)).thenReturn(Blocks.WATER.defaultBlockState());
        when(f.level.getBlockState(pos.above())).thenReturn(Blocks.WATER.defaultBlockState());
        assertEquals("spawned",spawn(args(id,1,2,64,2)).code());
        added.clear();
        when(f.level.getBlockState(pos)).thenReturn(Blocks.LAVA.defaultBlockState());
        assertEquals("blocked",spawn(args(id,1,2,64,2)).code()); assertTrue(added.isEmpty());
    }
    @Test void nativeFactoryCreatesPassiveAnimal() {
        when(f.level.enabledFeatures()).thenReturn(net.minecraft.world.flag.FeatureFlags.DEFAULT_FLAGS);
        when(f.level.getServer()).thenReturn(runtime.server);
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        var r=FabricEntitySpawn.spawn(body,act(args("sheep",1,2,64,2)));
        assertEquals("spawned",r.code());
        assertEquals("minecraft:sheep",net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(added.getFirst().getType()).toString());
        assertEquals(2.5,added.getFirst().getX());
    }
    @Test void nativeProtectionDenialPreventsSpawning() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        doReturn(false).when(body).nativeInteraction(any());
        assertEquals("not_in_claim",spawn(args("sheep",1,2,64,2)).code()); assertTrue(added.isEmpty());
    }
    @Test void stopInsideClaimCallbackPreventsSpawning() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        doAnswer(i->{body.cancel("stopped");return true;}).when(body).claimed(any());
        spawn(args("sheep",1,2,64,2)); assertTrue(added.isEmpty());
    }
    @Test void stopDuringAdmissionPreventsRemainingSpawns() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        doAnswer(i->{added.add(i.getArgument(0));body.cancel("stopped");return true;}).when(f.level).addFreshEntity(any());
        var r=spawn(args("sheep",8,2,64,2));
        assertEquals(1,added.size()); assertEquals(1,((List<?>)r.evidence().get("spawned")).size());
    }
    @Test void collisionRefusesBeforeAdmission() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        when(f.level.noCollision(any(),any())).thenReturn(false);
        assertEquals("blocked",spawn(args("camel",1,2,64,2)).code()); assertTrue(added.isEmpty());
    }
    @Test void maximumCountEightSpawnsEight() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals(8,((List<?>)spawn(args("sheep",8,2,64,2)).evidence().get("spawned")).size()); assertEquals(8,added.size());
    }
    @Test void rejectsUnsupportedFloorAndOccupiedCells() {
        assertEquals("blocked",spawn(args("cow",1,2,64,2)).code()); // air floor
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        when(f.level.getBlockState(new BlockPos(2,64,2))).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals("blocked",spawn(args("cow",1,2,64,2)).code());
        assertTrue(added.isEmpty());
    }
    @Test void rejectsOutsideClaimAndSandboxRadius() throws Exception {
        assertEquals("not_in_claim",spawn(args("cow",1,100,64,100)).code());
        assertEquals("not_in_claim",spawn(args("cow",1,2,200,2)).code());
        assertTrue(added.isEmpty());
    }
    @Test void failedEntityCreationOrAdmissionLeavesNoReceiptRows() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals("blocked",FabricEntitySpawn.spawn(body,act(args("cow",2,2,64,2)),n->null).code());
        when(f.level.addFreshEntity(any())).thenReturn(false);
        assertEquals("blocked",spawn(args("cow",2,2,64,2)).code());
    }
    @Test void runtimeHandleSpawnsThroughAdvertisedOp() {
        when(f.level.getBlockState(new BlockPos(2,63,2))).thenReturn(Blocks.STONE.defaultBlockState());
        var out=new ArrayList<Result>();
        try(var mocked=mockStatic(FabricEntitySpawn.class,CALLS_REAL_METHODS)) {
            mocked.when(()->FabricEntitySpawn.spawn(any(),any())).thenAnswer(i->FabricEntitySpawn.spawn(i.getArgument(0),i.getArgument(1),n->animal()));
            runtime.handle(act(args("pig",2,2,64,2)),out::add);
        }
        assertEquals("spawned",out.getFirst().code()); assertEquals(2,added.size());
    }
}
