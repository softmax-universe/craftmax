package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real block states and Fabric writer on controlled world ports, not live conformance. */
class FabricPlacementRailsTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricBody body;
    Map<BlockPos,BlockState> world;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest();f.dir=dir;f.setup();body=f.body;
        world=new HashMap<>();
        when(f.level.getBlockState(any())).thenAnswer(i->world.getOrDefault(i.getArgument(0),Blocks.AIR.defaultBlockState()));
        when(f.level.setBlock(any(),any(),anyInt())).thenAnswer(i->{world.put(i.getArgument(0),i.getArgument(1));return true;});
        f.hand.set(new ItemStack(Blocks.DIRT,32));
        doReturn(true).when(body).useAllowed(any(),any());
    }
    @AfterEach void cleanup() throws Exception {f.cleanup();}
    Action action(String id,String op,BlockPos p) {
        return new Action(id,op,"h_native",60,Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ(),"block","minecraft:dirt"));
    }
    @Test void prefersNonInteractiveSupportAndRespectsExplicitFaceAndClaims() {
        var p=f.target;
        for(var interactive:List.of(Blocks.CHEST,Blocks.CRAFTING_TABLE,Blocks.OAK_DOOR)) {
            world.clear();world.put(p.below(),interactive.defaultBlockState());world.put(p.east(),Blocks.STONE.defaultBlockState());
            Action a=action("support","mc.place",p);
            assertEquals(p.east(),body.support(a));
            assertEquals("placed",body.commit(a,null,()->true).code());
            verify(body,atLeastOnce()).useAllowed(eq(p.east()),eq(Direction.WEST));
            world.remove(p);
            var explicit=new LinkedHashMap<>(a.args());explicit.put("face","top");
            BlockPos expected=interactive==Blocks.CRAFTING_TABLE?p.below():null;
            assertEquals(expected,body.support(new Action("face","mc.place","h_native",60,explicit)));
        }
        world.clear();world.put(p.east(),Blocks.STONE.defaultBlockState());
        doReturn(false).when(body).claimed(p.east());
        assertNull(body.support(action("denied","mc.place",p)));
    }
    @Test void roofSpanBridgesFromFarPillarDespiteNearestUnsupportedCorner() {
        world.put(new BlockPos(0,63,0),Blocks.STONE.defaultBlockState());
        doReturn(new Vec3(3,65,0)).when(body).position();
        when(f.entity.getBoundingBox()).thenReturn(new AABB(3,65,0,3.5,65.6,.5));
        var area=new AreaWork(body,new Action("roof","mc.fill_area","h_native",60,
            Map.of("x",0,"y",64,"z",0,"x2",3,"y2",64,"z2",0,"block","minecraft:dirt")));
        Result result=null;
        for(int i=0;i<40 && result==null;i++)result=area.tick(i*50,()->true);
        assertNotNull(result);assertEquals("done",result.status(),result.toString());assertEquals(4,result.evidence().get("completed"));
        for(int x=0;x<4;x++)assertEquals(Blocks.DIRT.defaultBlockState(),world.get(new BlockPos(x,64,0)));
        assertEquals(28,f.hand.get().getCount());
    }
    @Test void nativeSelfOverlapStepsClearBeforePlacementButOtherEntityDoesNotMoveBody() {
        var at=new java.util.concurrent.atomic.AtomicReference<>(new Vec3(1.5,64,.5));
        doAnswer(i->at.get()).when(body).position();
        when(f.entity.getBoundingBox()).thenAnswer(i->{var p=at.get();return new AABB(p.x()-.3,p.y(),p.z()-.3,p.x()+.3,p.y()+.6,p.z()+.3);});
        doReturn(false).when(body).blocked(any());
        doAnswer(i->{at.set(i.getArgument(0));return null;}).when(body).move(any());
        world.put(f.target.below(),Blocks.STONE.defaultBlockState());
        var results=new ArrayList<Result>();long[] clock={0};
        var runner=new TaskRunner(body,()->clock[0],(id,p)->fail());
        runner.submit(action("self","mc.place",f.target),results::add);
        for(int i=0;i<50 && results.isEmpty();i++){clock[0]+=50;runner.tick();}
        assertEquals("placed",results.getFirst().code());assertFalse(body.selfOverlap(action("probe","mc.place",f.target)));
        assertEquals(Blocks.DIRT.defaultBlockState(),world.get(f.target));
    }
    void tree() {
        world.put(f.target.below(),Blocks.GRASS_BLOCK.defaultBlockState());
        for(int y=0;y<3;y++)world.put(f.target.above(y),Blocks.OAK_LOG.defaultBlockState());
        world.put(f.target.above(2).east(),Blocks.OAK_LEAVES.defaultBlockState().setValue(BlockStateProperties.PERSISTENT,false));
    }
    @Test void naturalTreeCanBeHarvestedTopDownWhileLogCabinAndPersistentLeavesAreProtected() {
        f.hand.set(ItemStack.EMPTY);tree();
        for(int y=2;y>=0;y--) {
            var result=body.commit(action("tree","mc.dig",f.target.above(y)),null,()->true);
            assertEquals("broken",result.code(),result.toString());
        }
        for(String kind:List.of("cabin","persistent","horizontal","guarded")) {
            world.clear();body.resources.forget();tree();
            switch(kind) {
                case "cabin" -> world.put(f.target.east(),Blocks.OAK_PLANKS.defaultBlockState());
                case "persistent" -> world.put(f.target.above(2).east(),Blocks.OAK_LEAVES.defaultBlockState().setValue(BlockStateProperties.PERSISTENT,true));
                case "horizontal" -> world.put(f.target,Blocks.OAK_LOG.defaultBlockState().setValue(BlockStateProperties.AXIS,Direction.Axis.X));
                case "guarded" -> when(f.level.hasChunkAt(f.target.west())).thenReturn(false);
            }
            assertEquals("protected",body.check(action(kind,"mc.dig",f.target),null),kind);
            assertEquals(Blocks.OAK_LOG,world.get(f.target).getBlock());
        }
    }
    /** Leaves are not survival-diggable; the creative clear path checks them, then removes them. */
    void clearLeaf(String id,BlockPos p) {
        body.check(action(id,"mc.dig",p),null);
        world.remove(p);
    }
    @Test void treePartlyClearedByEarlierParcelRemainsClearableByLaterParcel() {
        f.hand.set(ItemStack.EMPTY);tree();
        // Parcel 1 (own action id) takes the canopy and top log; the idle runner then resets.
        clearLeaf("parcel-1",f.target.above(2).east());
        assertEquals("broken",body.commit(action("parcel-1","mc.dig",f.target.above(2)),null,()->true).code());
        body.resources.reset();
        // Parcel 2 reaches a bare two-log stump with no leaves: previously "protected".
        for(int y=1;y>=0;y--) {
            var result=body.commit(action("parcel-2","mc.dig",f.target.above(y)),null,()->true);
            assertEquals("broken",result.code(),result.toString());
        }
        // Canopy-only first parcel, then the bare trunk.
        world.clear();tree();body.resources.forget();
        clearLeaf("leaves-1",f.target.above(2).east());
        body.resources.reset();
        for(int y=2;y>=0;y--)
            assertEquals("broken",body.commit(action("trunk-2","mc.dig",f.target.above(y)),null,()->true).code());
        // Memory never overrides protection: a bare unvalidated trunk, or a built neighbor, stays protected.
        world.clear();tree();body.resources.forget();world.remove(f.target.above(2).east());
        assertEquals("protected",body.check(action("bare","mc.dig",f.target),null));
        world.clear();tree();body.resources.forget();
        assertEquals("broken",body.commit(action("p1","mc.dig",f.target.above(2)),null,()->true).code());
        body.resources.reset();
        world.put(f.target.west(),Blocks.OAK_PLANKS.defaultBlockState());
        assertEquals("protected",body.check(action("p2","mc.dig",f.target.above(1)),null));
    }
    /** #1047: a parcel boundary can fall between a validated tree's root log and the logs above it. */
    @Test void validatedTreeWhoseRootLogWasClearedByEarlierParcelRemainsClearable() {
        f.hand.set(ItemStack.EMPTY);tree();
        // Parcel 1 validates the tree via its canopy, then takes the canopy and the root log only.
        clearLeaf("parcel-1",f.target.above(2).east());
        assertEquals("broken",body.commit(action("parcel-1","mc.dig",f.target),null,()->true).code());
        body.resources.reset();
        // Parcel 2 reaches the floating, leafless upper logs: no longer grounded or leafy.
        for(int y=2;y>=1;y--)
            assertEquals("broken",body.commit(action("parcel-2","mc.dig",f.target.above(y)),null,()->true).code());
        // Without prior validation the same floating stump is still protected.
        world.clear();tree();body.resources.forget();
        world.remove(f.target.above(2).east());world.remove(f.target);
        assertEquals("protected",body.check(action("bare","mc.dig",f.target.above(1)),null));
    }
    @Test void canopyWitnessStillRequiresLiveSafetyAcrossParcels() {
        tree();
        var resources=new FabricNaturalResources(body);
        var leaf=f.target.above(2).east();
        assertNull(resources.check("clear",leaf,world.get(leaf)));
        world.remove(leaf);
        assertNull(resources.check("clear",f.target,world.get(f.target)));
        world.put(f.target.west(),Blocks.OAK_PLANKS.defaultBlockState());
        assertEquals("protected",resources.check("clear",f.target,world.get(f.target)));
        world.remove(f.target.west());
        assertNull(resources.check("next-clear",f.target,world.get(f.target)));
        tree();
        assertNull(resources.check("clear",leaf,world.get(leaf)));
        world.remove(leaf);
        resources.reset();
        assertNull(resources.check("clear",f.target,world.get(f.target)));

    }
    @Test void rememberedStumpDoesNotAuthorizeNewAttachedBeam() {
        tree();
        var resources=new FabricNaturalResources(body);
        var leaf=f.target.above(2).east();
        assertNull(resources.check("canopy",leaf,world.get(leaf)));
        world.remove(leaf);
        world.put(f.target.east(),Blocks.OAK_LOG.defaultBlockState());
        resources.reset();
        assertEquals("protected",resources.check("next",f.target.east(),world.get(f.target.east())));
        assertEquals("protected",resources.check("next",f.target,world.get(f.target)));
    }
    @Test void isolatedLeafCheckCannotAuthorizeFuturePillar() {
        var resources=new FabricNaturalResources(body);
        var leaf=f.target.above().east();
        world.put(leaf,Blocks.OAK_LEAVES.defaultBlockState());
        resources.check("leaf",leaf,world.get(leaf));
        world.remove(leaf);
        world.put(f.target.below(),Blocks.DIRT.defaultBlockState());
        world.put(f.target,Blocks.OAK_LOG.defaultBlockState());
        world.put(f.target.above(),Blocks.OAK_LOG.defaultBlockState());
        resources.reset();
        assertEquals("protected",resources.check("pillar",f.target,world.get(f.target)));
    }
    @Test void naturalOreDoesNotStopLevelingButCraftedMineralBlocksRemainProtected() {
        for(var ore:List.of(Blocks.COAL_ORE,Blocks.IRON_ORE,Blocks.COPPER_ORE,Blocks.GOLD_ORE,
            Blocks.REDSTONE_ORE,Blocks.EMERALD_ORE,Blocks.LAPIS_ORE,Blocks.DIAMOND_ORE,
            Blocks.DEEPSLATE_COAL_ORE,Blocks.DEEPSLATE_IRON_ORE,Blocks.DEEPSLATE_COPPER_ORE,
            Blocks.DEEPSLATE_GOLD_ORE,Blocks.DEEPSLATE_REDSTONE_ORE,Blocks.DEEPSLATE_EMERALD_ORE,
            Blocks.DEEPSLATE_LAPIS_ORE,Blocks.DEEPSLATE_DIAMOND_ORE,
            Blocks.NETHER_GOLD_ORE,Blocks.NETHER_QUARTZ_ORE,Blocks.ANCIENT_DEBRIS)) {
            world.clear();world.put(f.target,ore.defaultBlockState());
            var dig=new Action("ore","mc.dig","h_native",60,Map.of("x",f.target.getX(),
                "y",f.target.getY(),"z",f.target.getZ(),"naturalOnly",true));
            assertTrue(FabricNaturalResources.natural(world.get(f.target)),ore.toString());
            assertNull(body.resources.check(dig.id(),f.target,world.get(f.target)),ore.toString());
            world.put(f.target.above(),ore.defaultBlockState());
            world.put(f.target,Blocks.STONE.defaultBlockState());
            assertNull(body.resources.check(dig.id(),f.target,world.get(f.target)),"ore above: "+ore);
        }
        for(var crafted:List.of(Blocks.IRON_BLOCK,Blocks.GOLD_BLOCK,Blocks.DIAMOND_BLOCK)) {
            world.clear();world.put(f.target,crafted.defaultBlockState());
            assertFalse(FabricNaturalResources.natural(world.get(f.target)),crafted.toString());
        }
    }
    @Test void forestFloraAndNaturalPaletteDoNotProtectDirt() {
        for(var block:List.of(Blocks.LEAF_LITTER,Blocks.WILDFLOWERS,Blocks.BUSH,Blocks.FIREFLY_BUSH,
            Blocks.PINK_PETALS,Blocks.PEONY,Blocks.ROSE_BUSH,Blocks.LILAC,Blocks.SUNFLOWER,
            Blocks.AZURE_BLUET,Blocks.OXEYE_DAISY,Blocks.CORNFLOWER,Blocks.LILY_OF_THE_VALLEY,
            Blocks.ALLIUM,Blocks.BLUE_ORCHID,Blocks.SWEET_BERRY_BUSH,Blocks.SUGAR_CANE,
            Blocks.PUMPKIN,Blocks.MELON,Blocks.COCOA,Blocks.SANDSTONE,Blocks.RED_SANDSTONE,
            Blocks.TERRACOTTA,Blocks.MOSSY_COBBLESTONE,Blocks.PALE_HANGING_MOSS)) {
            world.clear();world.put(f.target,Blocks.DIRT.defaultBlockState());
            world.put(f.target.above(),block.defaultBlockState());
            assertTrue(FabricNaturalResources.natural(block.defaultBlockState()),block.toString());
            assertNull(body.check(action("flora-"+block,"mc.dig",f.target),null),block.toString());
        }
    }
    @Test void adjacentForestTrunksAndTwoByTwoBranchesAreHarvestable() {
        f.hand.set(ItemStack.EMPTY);
        when(f.entity.position()).thenReturn(new net.minecraft.world.phys.Vec3(1.5,65,.5));
        when(f.entity.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(1.5,66,.5));
        for(int spacing:List.of(1,2)) {
            world.clear();tree();
            var other=f.target.east(spacing);
            world.put(other.below(),Blocks.DIRT.defaultBlockState());
            for(int y=0;y<3;y++)world.put(other.above(y),Blocks.OAK_LOG.defaultBlockState());
            world.put(other.above(3),Blocks.OAK_LEAVES.defaultBlockState());
            for(var base:List.of(f.target,other))for(int y=2;y>=0;y--) {
                var result=body.commit(action("adjacent-"+spacing,"mc.dig",base.above(y)),null,()->true);
                assertEquals("broken",result.code(),result.toString());
            }
        }
        world.clear();
        for(int x=0;x<2;x++)for(int z=0;z<2;z++) {
            var base=f.target.offset(x,0,z);world.put(base.below(),Blocks.DIRT.defaultBlockState());
            for(int y=0;y<3;y++)world.put(base.above(y),Blocks.OAK_LOG.defaultBlockState());
        }
        var branch=f.target.above(2).west();
        world.put(branch,Blocks.OAK_LOG.defaultBlockState().setValue(BlockStateProperties.AXIS,Direction.Axis.X));
        world.put(branch.west(),Blocks.OAK_LEAVES.defaultBlockState());
        assertEquals("broken",body.commit(action("branched","mc.dig",branch),null,()->true).code());
        for(int y=2;y>=0;y--)for(int x=0;x<2;x++)for(int z=0;z<2;z++) {
            var result=body.commit(action("branched","mc.dig",f.target.offset(x,y,z)),null,()->true);
            assertEquals("broken",result.code(),result.toString());
        }
    }
    @Test void naturalCanopyNeverOverridesCraftedOrPersistentNeighbors() {
        f.hand.set(ItemStack.EMPTY);
        for(var block:List.of(Blocks.OAK_PLANKS,Blocks.CRAFTING_TABLE,Blocks.CHEST,Blocks.OAK_LEAVES)) {
            world.clear();tree();
            var state=block.defaultBlockState();
            if(block==Blocks.OAK_LEAVES)state=state.setValue(BlockStateProperties.PERSISTENT,true);
            world.put(f.target.west(),state);
            assertEquals("protected",body.check(action("neighbor-"+block,"mc.dig",f.target),null));
            assertFalse(FabricNaturalResources.natural(state));
        }
        world.clear();tree();
        assertNull(body.check(action("late-neighbor","mc.dig",f.target),null));
        world.put(f.target.west(),Blocks.OAK_PLANKS.defaultBlockState());
        assertEquals("protected",body.check(action("late-neighbor","mc.dig",f.target),null));
    }
    @Test void groundUnderNaturalTreeIsAllowedButLogRoofsAndPersistentLeavesAreProtected() {
        tree();
        var resources=new FabricNaturalResources(body);
        assertFalse(resources.builtAbove(f.target.below()));
        world.clear();world.put(f.target,Blocks.DIRT.defaultBlockState());
        world.put(f.target.above(),Blocks.OAK_LOG.defaultBlockState().setValue(BlockStateProperties.AXIS,Direction.Axis.X));
        assertTrue(resources.builtAbove(f.target));
        world.put(f.target.above(),Blocks.OAK_LEAVES.defaultBlockState().setValue(BlockStateProperties.PERSISTENT,true));
        assertTrue(resources.builtAbove(f.target));
    }
    @Test void skyAboveClaimedTopCellIsAirButUnknownAndForeignEvidenceStillDenies() {
        var top=new BlockPos(f.target.getX(),319,f.target.getZ());
        when(f.level.getMaxY()).thenReturn(319);
        when(f.level.isOutsideBuildHeight(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getY()>319);
        doAnswer(i->((BlockPos)i.getArgument(0)).getY()<=319).when(body).claimed(any());
        var resources=new FabricNaturalResources(body);
        assertFalse(resources.builtAbove(top));
        verify(f.level,never()).getBlockState(top.above());
        doReturn(false).when(body).claimed(top);
        assertTrue(resources.builtAbove(top));
        doReturn(false).when(body).claimed(f.target.above());
        assertTrue(resources.builtAbove(f.target));
    }
    @Test void builtAboveProtectsGroundAndRechecksNewBuildAtCommit() {
        world.put(f.target,Blocks.DIRT.defaultBlockState());
        for(int height:List.of(1,2)) {
            world.put(f.target.above(height),Blocks.OAK_PLANKS.defaultBlockState());
            assertEquals("protected",body.check(action("base","mc.dig",f.target),null));
            world.remove(f.target.above(height));
        }
        var a=action("late","mc.dig",f.target);
        var work=new BlockWork(body,a,0);
        world.put(f.target.above(),Blocks.CRAFTING_TABLE.defaultBlockState());
        assertEquals("protected",work.tick(10000,()->true).note());
        assertEquals(Blocks.DIRT.defaultBlockState(),world.get(f.target));
    }
}