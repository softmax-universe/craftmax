package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Native block types on controlled server ports; not physical Fabric conformance. */
class FabricSandboxTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricRuntime runtime;
    FabricBody body;
    Endpoint original;
    ServerPlayer player;
    final Object session=new Object();

    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest(); f.dir=dir; f.setup(); player=f.body.owner();
        configure(true,false,false,null);
    }
    void configure(boolean creative,boolean claims,boolean online,CraftmaxHostSpi.ClaimPolicy hostClaims) throws Exception {
        if(original!=null) original.shutdown();
        Properties config=new Properties(); config.setProperty("port","0");
        config.setProperty("creative-helper",String.valueOf(creative));
        config.setProperty("enforce-claims",String.valueOf(claims));
        config.setProperty("require-owner-online",String.valueOf(online));
        runtime=spy(new FabricRuntime(f.runtime.server,dir,config,r->hostClaims==null?r:
            new CraftmaxHostSpi(hostClaims,r.moderator(),r.ageClasses(),null,null)));
        original=runtime.endpoint;
        Endpoint endpoint=mock(Endpoint.class);
        var field=FabricRuntime.class.getDeclaredField("endpoint"); field.setAccessible(true); field.set(runtime,endpoint);
        when(endpoint.connected(session)).thenReturn(true); when(endpoint.statePerSMax()).thenReturn(4);
        runtime.connection=session;
        body=spy(new FabricBody(runtime,f.body.helper,f.entity));
        doReturn(List.of()).when(body).scan(anyInt(),anyInt()); doReturn(List.of()).when(body).entities();
        runtime.bodies.put(body.helper.id(),body); runtime.state.helpers.put(body.helper.id(),body.helper);
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        doReturn(true).when(body).useAllowed(any(),any());
    }
    @AfterEach void cleanup() throws Exception { if(original!=null)original.shutdown(); f.cleanup(); }
    Action place(String block) { return new Action("sandbox","mc.place",body.helper.id(),10,Map.of("x",1,"y",64,"z",0,"block",block,"face","top")); }
    Action dig() { return new Action("dig","mc.dig",body.helper.id(),10,Map.of("x",1,"y",64,"z",0)); }
    Result act(String op,Map<String,Object> args) {
        var out=new ArrayList<Result>(); runtime.handle(new Action(UUID.randomUUID().toString(),op,body.helper.id(),10,args),out::add);
        return out.isEmpty()?null:out.getFirst();
    }
    void offline() {
        when(runtime.server.getPlayerList().getPlayer(body.helper.owner())).thenReturn(null);
        body.refreshOwner();
    }

    @Test void creativeRestoreRefusesStalePlacementBeforeMutation() {
        var args = new HashMap<>(place("minecraft:stone").args());
        args.put("expectedBlock", "minecraft:air");
        var restore = new Action("restore","mc.place",body.helper.id(),10,args);
        assertNull(body.check(restore,null));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.DIRT.defaultBlockState());
        // Even a fresh action snapshot sees dirt. Only the ledger expects air.
        assertNull(body.check(place("minecraft:stone"),null));
        assertEquals("target_changed",body.check(restore,null));
        var result = body.commit(restore,body.snapshot(restore),()->true);
        assertEquals("interrupted",result.code());
        assertEquals("target_changed",result.note());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }

    @Test void creativeStateExplicitlyObservesOnlyLoadedVisibleAirWithinBudget() {
        // position() reads coordinates, while visibility reads entity.position().
        // Keep both mocked ports at the same actual feet location.
        when(f.entity.getX()).thenReturn(0.0);
        when(f.entity.getY()).thenReturn(64.0);
        when(f.entity.getZ()).thenReturn(0.0);
        BlockPos hidden = new BlockPos(0,65,0), unloaded = new BlockPos(-1,64,0);
        doReturn(false).when(body).visible(any(),eq(hidden),anyDouble());
        when(f.level.hasChunkAt(unloaded)).thenReturn(false);
        // configure() stubs the normal non-air scan to empty.
        var state = body.state();
        var scan = (List<?>)state.get("scan");
        assertFalse(scan.isEmpty());
        assertTrue(scan.size() <= BlockScan.MAX_BLOCKS);
        // Assert a nearest cell: f.target can fall outside the bounded air window.
        assertTrue(scan.contains(Map.of("pos",FabricBody.pos(new BlockPos(0,64,0)),"block","minecraft:air")));
        for (var row : scan) {
            var cell = (Map<?,?>)row;
            assertEquals("minecraft:air",cell.get("block"));
            assertNotEquals(FabricBody.pos(hidden),cell.get("pos"));
            assertNotEquals(FabricBody.pos(unloaded),cell.get("pos"));
        }
        assertEquals(List.of(),state.get("near"));
    }

    @Test void defaultPolicyAllowsWholeWorldWithoutClaimButKeepsSurvivalAndOnlineGates() throws Exception {
        Properties config=new Properties(); config.setProperty("port","0");
        var defaults=new FabricRuntime(f.runtime.server,dir,config);
        try {
            defaults.state.claims.clear();
            assertFalse(defaults.creativeHelper); assertFalse(defaults.enforceClaims); assertTrue(defaults.requireOwnerOnline);
            assertFalse(defaults.awayWorkDefault);
            assertTrue(defaults.claimed(body.helper.owner(),"minecraft:overworld",new Vec3(1000,64,1000)));
        } finally {defaults.endpoint.shutdown();}
        assertTrue(f.runtime.enforceClaims); // Boundary fixtures explicitly opt in.
    }
    @Test void demoAwayDefaultAppliesOnlyWithoutAnExplicitOwnerSetting() throws Exception {
        Properties config=new Properties();config.setProperty("port","0");config.setProperty("away-work-default","true");
        var demo=new FabricRuntime(f.runtime.server,dir,config);
        try {
            assertEquals("on",new FabricBody(demo,f.body.helper,f.entity).away.setting());
            demo.state.away.put(f.body.helper.owner(),false);
            assertEquals("off",new FabricBody(demo,f.body.helper,f.entity).away.setting());
        } finally {demo.endpoint.shutdown();}
    }
    @Test @SuppressWarnings("unchecked") void creativeCapabilityOnlyAppearsWhenEnabled() throws Exception {
        runtime.appeared(body);
        var data=org.mockito.ArgumentCaptor.forClass(Map.class);
        verify(runtime).emit(eq("body.appeared"),eq(body),data.capture());
        assertEquals(true,((Map<String,Object>)data.getValue().get("capabilities")).get("creative"));
        configure(false,true,true,null); runtime.appeared(body);
        verify(runtime).emit(eq("body.appeared"),eq(body),data.capture());
        assertFalse(((Map<String,Object>)data.getValue().get("capabilities")).containsKey("creative"));
    }
    @ParameterizedTest @ValueSource(strings={"minecraft:white_concrete","minecraft:red_wool","minecraft:blue_terracotta","minecraft:quartz_block","minecraft:smooth_stone","minecraft:polished_andesite","minecraft:sea_lantern"})
    void arbitraryCreativePalettePlacesWithoutStockOrSupport(String id) {
        when(f.level.getBlockState(f.target.below())).thenReturn(Blocks.AIR.defaultBlockState());
        assertTrue(f.hand.get().isEmpty()); assertNull(body.check(place(id),null));
        assertEquals("placed",body.commit(place(id),null,()->true).code());
        verify(body).useAllowed(eq(f.target),any());
        verify(f.level).setBlock(eq(f.target),argThat(s->FabricBody.blockId(s).equals(id)),anyInt());
        assertTrue(f.hand.get().isEmpty()); verify(f.entity,never()).setItemSlot(any(),any());
    }
    @ParameterizedTest @ValueSource(strings={"minecraft:air","minecraft:cave_air","minecraft:void_air","minecraft:diamond_sword","minecraft:missing_block","invalid space"})
    void creativeRejectsNonBlockAndAirIdentifiers(String id) { assertEquals("no_item",body.check(place(id),null)); }
    @Test void creativePlacementPreservesExistingHand() {
        f.hand.set(new ItemStack(Blocks.DIRT,17));
        assertEquals("placed",body.commit(place("minecraft:dirt"),null,()->true).code());
        assertEquals(17,f.hand.get().getCount()); verify(f.entity,never()).setItemSlot(any(),any());
    }
    @Test void creativeDigCommitsOnNextTickWithoutDropsOrInventoryWrites() {
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.OBSIDIAN.defaultBlockState());
        f.hand.set(new ItemStack(Blocks.DIRT,64));
        assertEquals(1,body.breakMillis(dig())); assertNull(body.check(dig(),null));
        var work=new BlockWork(body,dig(),100);
        assertNull(work.tick(100,()->true)); verify(f.level,never()).setBlock(any(),any(),anyInt());
        assertEquals("broken",work.tick(101,()->true).code());
        verify(f.level).setBlock(f.target,Blocks.AIR.defaultBlockState(),net.minecraft.world.level.block.Block.UPDATE_ALL);
        assertEquals(64,f.hand.get().getCount()); verify(f.entity,never()).setItemSlot(any(),any());
        verify(f.level,never()).addFreshEntity(any());
    }
    @Test void creativeDigStillRejectsAirAndUnbreakable() {
        for(var block:List.of(Blocks.AIR,Blocks.BEDROCK,Blocks.BARRIER)) {
            when(f.level.getBlockState(f.target)).thenReturn(block.defaultBlockState());
            assertEquals("unbreakable",body.check(dig(),null),block.toString());
        }
    }
    @Test void survivalStockTimingAndSupportAreUnchanged() throws Exception {
        configure(false,true,true,null);
        assertEquals("no_item",body.check(place("minecraft:white_concrete"),null));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals(11250,body.breakMillis(dig()));
        f.hand.set(new ItemStack(Blocks.DIRT,64)); assertEquals("inventory_full",body.check(dig(),null));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        when(f.level.getBlockState(f.target.below())).thenReturn(Blocks.AIR.defaultBlockState());
        assertEquals("no_support",body.check(place("minecraft:dirt"),null));
    }
    @Test void displayRigsDoNotOccupyPlacementButRealEntitiesAndBodyDo() {
        when(f.level.getEntities(f.entity,new AABB(f.target))).thenReturn(List.of(mock(Display.BlockDisplay.class)));
        assertNull(body.check(place("minecraft:quartz_block"),null));
        when(f.level.getEntities(f.entity,new AABB(f.target))).thenReturn(List.of(mock(Entity.class)));
        assertEquals("occupied",body.check(place("minecraft:quartz_block"),null));
        when(f.level.getEntities(f.entity,new AABB(f.target))).thenReturn(List.of());
        when(f.entity.getBoundingBox()).thenReturn(new AABB(f.target));
        assertEquals("occupied",body.check(place("minecraft:quartz_block"),null));
    }
    @Test void wholeWorldDefaultClaimsNeedNoPersistedPlotAndRetainNativeBounds() {
        runtime.state.claims.clear(); var far=new BlockPos(1000,64,1000);
        assertTrue(body.claimed(far)); assertTrue(body.canRoam(new Vec3(1000,64,1000)));
        when(f.level.hasChunkAt(far)).thenReturn(false); assertFalse(body.claimed(far)); assertFalse(body.canRoam(new Vec3(1000,64,1000)));
        when(f.level.hasChunkAt(far)).thenReturn(true); when(f.level.isInWorldBounds(far)).thenReturn(false); assertFalse(body.claimed(far));
        when(f.level.isInWorldBounds(far)).thenReturn(true); when(f.level.getWorldBorder().isWithinBounds(far)).thenReturn(false); assertFalse(body.claimed(far));
    }
    @Test void disablingReferenceClaimsNeverBypassesHostClaimPolicy() throws Exception {
        configure(true,false,false,(o,w,p)->p.x()<2);
        assertTrue(body.claimed(f.target)); assertFalse(body.claimed(new BlockPos(2,64,0)));
        assertFalse(body.canRoam(new Vec3(2,64,0)));
        when(f.level.getBlockState(f.target.below())).thenReturn(Blocks.AIR.defaultBlockState());
        assertEquals("placed",body.commit(place("minecraft:quartz_block"),null,()->true).code());
    }
    @Test void creativeStillRequiresNativeTargetAndExistingSupportPermissions() {
        when(f.level.mayInteract(player,f.target)).thenReturn(false);
        assertEquals("not_in_claim",body.check(place("minecraft:quartz_block"),null));
        when(f.level.mayInteract(player,f.target)).thenReturn(true); when(f.level.mayInteract(player,f.target.below())).thenReturn(false);
        assertEquals("not_in_claim",body.check(place("minecraft:quartz_block"),null));
        verify(body,never()).useAllowed(any(),any());
    }
    @ParameterizedTest @ValueSource(strings={"veto","inventory","block","native","support","cancel"})
    void creativePlacementRechecksCallbacksBeforeMutation(String mode) {
        AtomicBoolean active=new AtomicBoolean(true);
        doAnswer(i->{
            switch(mode) {
                case "veto" -> {return false;}
                case "inventory" -> f.hand.set(new ItemStack(Blocks.DIRT,1));
                case "block" -> when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
                case "native" -> when(f.level.mayInteract(player,f.target)).thenReturn(false);
                case "support" -> when(f.level.mayInteract(player,f.target.below())).thenReturn(false);
                case "cancel" -> active.set(false);
                default -> fail();
            }
            return true;
        }).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(place("minecraft:quartz_block"),null,active::get).code());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void ownerPresenceOptOutBypassesAwayAdmissionButNotReplyDelivery() {
        offline(); assertEquals("owner_away",body.away.runningRefusal()); assertNull(body.workRefusal());
        assertSame(player,body.actor());
        for(int i=0;i<105;i++) assertEquals("queried",act("mc.query",Map.of("what","inventory")).code());
        assertEquals("no_owner_online",act("mc.reply",Map.of("text","Hello")).code());
    }
    @Test void coldOfflinePresenceOptOutDoesNotFabricateProtectionActor() {
        offline(); var cold=new FabricBody(runtime,body.helper,f.entity);
        assertNull(cold.workRefusal()); assertNull(cold.actor()); assertEquals("not_in_claim",cold.check(place("minecraft:quartz_block"),null));
    }
    @Test void requiredOnlineDefaultStillRefusesAwayOwner() throws Exception {
        configure(true,false,true,null); offline();
        assertEquals("owner_away",body.workRefusal()); assertEquals("owner_away",act("mc.query",Map.of("what","inventory")).code());
    }
    @Test void ownerOptOutNeverBypassesKillOpeningDisconnectOrStop() throws Exception {
        offline(); runtime.state.kills.set(body.helper.id(),true); assertEquals("killed",body.workRefusal());
        runtime.state.kills.set(body.helper.id(),false); runtime.state.opening=new StagedOpening("none",0,Set.of()); assertEquals("switched_off",body.workRefusal());
        runtime.state.opening=new StagedOpening("all",0,Set.of()); assertEquals("stopped",act("mc.stop",Map.of()).code());
        runtime.closed(session); assertEquals("disconnected",body.workRefusal());
    }
}
