package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.BlockHitResult;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Real FabricBody reach/collision and native shapes on controlled server ports, not a live server. */
class RoofClearTest {
    @TempDir Path dir;
    FabricSandboxTest f;
    final Map<BlockPos,BlockState> blocks=new HashMap<>();
    final AtomicReference<Vec3> pose=new AtomicReference<>();
    int moves;
    int refusedMoves;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new FabricSandboxTest();f.dir=dir;f.setup();
        // Run production body methods directly: spying every nested geometry call
        // records millions of stack traces and hides the fast regression signal.
        f.body=new FabricBody(f.runtime,f.body.helper,f.f.entity);
        f.runtime.bodies.put(f.body.helper.id(),f.body);
        var entity=f.f.entity;var level=f.f.level;
        pose.set(new Vec3(-1.5,69.1,.5));
        when(entity.getX()).thenAnswer(i->pose.get().x());
        when(entity.getY()).thenAnswer(i->pose.get().y());
        when(entity.getZ()).thenAnswer(i->pose.get().z());
        when(entity.position()).thenAnswer(i->nativePos(pose.get()));
        when(entity.getEyePosition()).thenAnswer(i->nativePos(pose.get()).add(0,.36,0));
        when(entity.getBoundingBox()).thenAnswer(i->{var p=pose.get();return new AABB(p.x()-.175,p.y(),p.z()-.175,p.x()+.175,p.y()+.6,p.z()+.175);});
        org.mockito.stubbing.Answer<Void> displacement=i->{
            moves++;
            // Controlled native displacement fault: a clear endpoint does not
            // guarantee progress toward it. Exercise the real NO_PATH branch.
            if(refusedMoves>0)refusedMoves--;
            else pose.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2)));
            return null;
        };
        doAnswer(displacement).when(entity).snapTo(anyDouble(),anyDouble(),anyDouble());
        doAnswer(displacement).when(entity).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
        when(level.getBlockState(any())).thenAnswer(i->blocks.getOrDefault(i.getArgument(0),Blocks.AIR.defaultBlockState()));
        when(level.noCollision(eq(entity),any(AABB.class))).thenAnswer(i->{
            AABB box=i.getArgument(1);
            return blocks.entrySet().stream().noneMatch(e->new AABB(e.getKey()).intersects(box));
        });
        when(level.clip(any())).thenAnswer(i->{
            ClipContext c=i.getArgument(0);BlockHitResult best=null;
            for(var e:blocks.entrySet()) {
                var hit=net.minecraft.world.phys.shapes.Shapes.block().clip(c.getFrom(),c.getTo(),e.getKey());
                if(hit!=null && (best==null || c.getFrom().distanceToSqr(hit.getLocation())<c.getFrom().distanceToSqr(best.getLocation())))best=hit;
            }
            return best==null?BlockHitResult.miss(c.getTo(),Direction.UP,BlockPos.containing(c.getTo())):best;
        });
        when(level.setBlock(any(),any(),anyInt())).thenAnswer(i->{
            BlockPos p=((BlockPos)i.getArgument(0)).immutable();BlockState next=i.getArgument(1);
            assertTrue(p.getY()>64,"protected floor");
            assertNull(f.body.observeCheck(new Action("guard","mc.dig",f.body.helper.id(),60,Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ()))));
            if(next.isAir())blocks.remove(p);else blocks.put(p,next);return true;
        });
    }
    static net.minecraft.world.phys.Vec3 nativePos(Vec3 p){return new net.minecraft.world.phys.Vec3(p.x(),p.y(),p.z());}
    @AfterEach void cleanup() throws Exception {f.cleanup();}
    @Test void fillsLastCeilingCellBesideFurnitureInNarrowRoom() {
        // #1090: completed shell occludes upper/level stances, furniture
        // blocks the center below, and two-block side offsets hit the walls.
        for (int x=388;x<=392;x++) for (int z=6;z<=10;z++) {
            blocks.put(new BlockPos(x,74,z),Blocks.OAK_PLANKS.defaultBlockState());
            blocks.put(new BlockPos(x,77,z),Blocks.OAK_PLANKS.defaultBlockState());
            blocks.put(new BlockPos(x,78,z),Blocks.OAK_PLANKS.defaultBlockState());
            if (x==388 || x==392 || z==6 || z==10)
                for (int y=75;y<=76;y++) blocks.put(new BlockPos(x,y,z),Blocks.OAK_PLANKS.defaultBlockState());
        }
        blocks.remove(new BlockPos(390,77,8));
        blocks.put(new BlockPos(390,75,8),Blocks.OAK_PLANKS.defaultBlockState());
        blocks.remove(new BlockPos(389,75,6));
        blocks.remove(new BlockPos(389,76,6));
        pose.set(new Vec3(387.5,79,8.5));
        var work=new AreaWork(f.body,new Action("ceiling","mc.fill_area",f.body.helper.id(),60,
            Map.of("x",390,"y",77,"z",8,"x2",390,"y2",77,"z2",8,"block","minecraft:oak_planks")));
        Result result=null;
        for (int tick=0;tick<1200 && result==null;tick++) {
            result=work.tick(tick*50L,()->true);
            clearInvocations(f.f.entity,f.f.level,f.runtime,f.player);
        }
        assertNotNull(result);
        assertEquals("area_filled",result.code(),result.toString());
        assertEquals(1,result.evidence().get("completed"));
    }
    @Test void fillsTwoEnclosedUpperStoriesFromInsideTheRoomBelow() {
        // #1090: exercise production reach/collision and AreaWork, not a
        // predicate that simply declares one selected endpoint reachable.
        for (int y : List.of(73,81))
            for (int x=386;x<=394;x++) for (int z=6;z<=10;z++)
                blocks.put(new BlockPos(x,y,z),Blocks.OAK_PLANKS.defaultBlockState());
        for (int y=74;y<=80;y++) for (int x=386;x<=394;x++) for (int z=6;z<=10;z++)
            if (x==386 || x==394 || z==6 || z==10)
                blocks.put(new BlockPos(x,y,z),Blocks.OAK_PLANKS.defaultBlockState());
        pose.set(new Vec3(388.5,77,8.5));
        for (int y : List.of(77,80)) {
            var work=new AreaWork(f.body,new Action("story-"+y,"mc.fill_area",f.body.helper.id(),60,
                Map.of("x",388,"y",y,"z",7,"x2",392,"y2",y,"z2",9,"block","minecraft:oak_planks")));
            Result result=null;
            for (int tick=0;tick<1200 && result==null;tick++) {
                result=work.tick(tick*50L,()->true);
                clearInvocations(f.f.entity,f.f.level,f.runtime,f.player);
            }
            assertNotNull(result);
            assertEquals("area_filled",result.code(),result.toString());
            assertEquals(15,result.evidence().get("completed"));
        }
    }
    @Test void hypotheticalAndActualReachShareEyeHeightAndFirstHitChecks() {
        blocks.put(new BlockPos(0,68,0),Blocks.SPRUCE_PLANKS.defaultBlockState());
        var dig=new Action("eye","mc.dig",f.body.helper.id(),60,Map.of("x",0,"y",68,"z",0));
        // Feet alone are within four blocks; raised eyes are outside reach.
        pose.set(new Vec3(.5,72.4,.5));
        assertEquals("out_of_reach",f.body.observeCheckFrom(dig,pose.get()));
        assertEquals(f.body.observeCheckFrom(dig,pose.get()),f.body.observeCheck(dig));
        pose.set(new Vec3(.5,70.1,.5));
        assertNull(f.body.observeCheckFrom(dig,pose.get()));assertNull(f.body.observeCheck(dig));
        blocks.put(new BlockPos(0,69,0),Blocks.STONE.defaultBlockState());
        assertEquals("out_of_reach",f.body.observeCheckFrom(dig,pose.get()));
        assertEquals(f.body.observeCheckFrom(dig,pose.get()),f.body.observeCheck(dig));
        when(f.f.level.mayInteract(any(),any())).thenReturn(false);
        assertEquals("not_in_claim",f.body.observeCheckFrom(dig,pose.get()));
        assertEquals("not_in_claim",f.body.observeCheck(dig));
    }
    @Test void broadClearRemovesCanopyBeforeTrunkWithoutLosingNaturalTreeEvidence() {
        pose.set(new Vec3(-1.5,69.1,.5));
        blocks.put(new BlockPos(0,64,0),Blocks.GRASS_BLOCK.defaultBlockState());
        for(int y=65;y<=67;y++)blocks.put(new BlockPos(0,y,0),Blocks.OAK_LOG.defaultBlockState());
        for(int x=-1;x<=1;x++)for(int z=-1;z<=1;z++)
            blocks.put(new BlockPos(x,68,z),Blocks.OAK_LEAVES.defaultBlockState());
        var work=new AreaWork(f.body,new Action("wooded-hill","mc.clear_area",f.body.helper.id(),60,
            Map.of("x",-1,"y",65,"z",-1,"x2",1,"y2",68,"z2",1,"floor_y",64)));
        Result result=null;
        for(int tick=0;tick<1200 && result==null;tick++) {
            result=work.tick(tick*50L,()->true);
            clearInvocations(f.f.entity,f.f.level,f.runtime,f.player);
        }
        assertNotNull(result);
        assertEquals("area_cleared",result.code(),result.toString());
        assertEquals(12,result.evidence().get("completed"));
        assertEquals(Set.of(new BlockPos(0,64,0)),blocks.keySet());
    }
    @Test void broadClearRefusesCraftedRoofWithoutWrites() {
        blocks.put(new BlockPos(0,68,0),Blocks.SPRUCE_PLANKS.defaultBlockState());
        var a=new Action("roof-protected","mc.clear_area",f.body.helper.id(),60,
            Map.of("x",0,"y",68,"z",0,"x2",0,"y2",68,"z2",0));
        var work=new AreaWork(f.body,a);Result result=null;
        for(int tick=0;tick<1200 && result==null;tick++)result=work.tick(tick*50L,()->true);
        assertNotNull(result);assertEquals("protected",result.note());
        assertEquals(0,result.evidence().get("completed"));assertEquals(1,blocks.size());
    }
    @ParameterizedTest @ValueSource(doubles={65.1,69.1,72.1})
    void clearsTwelveByTwentyTwoNaturalStoneLayerInLegalBatches(double startY) {
        pose.set(new Vec3(-1.5,startY,.5));
        refusedMoves=42;
        for(int x=0;x<12;x++)for(int z=0;z<22;z++)blocks.put(new BlockPos(x,68,z),Blocks.STONE.defaultBlockState());
        blocks.put(new BlockPos(0,64,0),Blocks.STONE.defaultBlockState());
        int changed=0;
        for(int x=0;x<12;x+=4) {
            var a=new Action("roof-"+x,"mc.clear_area",f.body.helper.id(),60,
                Map.of("x",x,"y",68,"z",0,"x2",x+3,"y2",68,"z2",21,"floor_y",64));
            var work=new AreaWork(f.body,a);Result result=null;
            for(int tick=0;tick<1200 && result==null;tick++) {
                result=work.tick(tick*50L,()->true);
                // Geometry probes are deliberately numerous; retain state, not Mockito call history.
                clearInvocations(f.f.entity,f.f.level,f.runtime,f.player);
            }
            assertNotNull(result,"bounded batch must settle");
            assertEquals("area_cleared",result.code(),"after "+changed+" cells: "+result+" pose="+pose.get());
            assertEquals(88,result.evidence().get("completed"));
            changed+=((Number)result.evidence().get("completed")).intValue();
        }
        assertEquals(264,changed);assertEquals(Set.of(new BlockPos(0,64,0)),blocks.keySet());
        assertEquals(0,refusedMoves);assertTrue(moves>42,"must recover after the stalled first flight");
    }
    @Test void fillsTwentyFiveCellRoofAboveWalledRoomByEscapingThroughSkylight() {
        for (int x = -41; x <= -37; x++) for (int z = -3; z <= 1; z++) {
            blocks.put(new BlockPos(x, 80, z), Blocks.STONE_BRICKS.defaultBlockState());
            if (x == -41 || x == -37 || z == -3 || z == 1) {
                for (int y = 81; y <= 83; y++) {
                    blocks.put(new BlockPos(x, y, z), Blocks.STONE_BRICKS.defaultBlockState());
                }
            }
        }
        pose.set(new Vec3(-38.5, 81.1, 0.5));
        var work = new AreaWork(f.body, new Action("bunker-roof", "mc.fill_area", f.body.helper.id(), 60,
            Map.of("x", -41, "y", 84, "z", -3, "x2", -37, "y2", 84, "z2", 1,
                "block", "minecraft:stone_bricks", "mode", "overwrite")));
        Result result = null;
        for (int tick = 0; tick < 1200 && result == null; tick++) {
            result = work.tick(tick * 50L, () -> true);
            clearInvocations(f.f.entity, f.f.level, f.runtime, f.player);
        }
        assertNotNull(result, "roof fill above walled room must settle");
        assertEquals("area_filled", result.code(), result.toString());
        assertEquals(25, result.evidence().get("completed"));
    }
}
