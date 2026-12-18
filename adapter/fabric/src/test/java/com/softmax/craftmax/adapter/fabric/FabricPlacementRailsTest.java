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
            world.clear();tree();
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
