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
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new FabricSandboxTest();f.dir=dir;f.setup();
        var entity=f.f.entity;var level=f.f.level;
        pose.set(new Vec3(-1.5,69.1,.5));
        when(entity.getX()).thenAnswer(i->pose.get().x());
        when(entity.getY()).thenAnswer(i->pose.get().y());
        when(entity.getZ()).thenAnswer(i->pose.get().z());
        when(entity.position()).thenAnswer(i->nativePos(pose.get()));
        when(entity.getEyePosition()).thenAnswer(i->nativePos(pose.get()).add(0,.36,0));
        when(entity.getBoundingBox()).thenAnswer(i->{var p=pose.get();return new AABB(p.x()-.175,p.y(),p.z()-.175,p.x()+.175,p.y()+.6,p.z()+.175);});
        doAnswer(i->{pose.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2)));moves++;return null;})
            .when(entity).snapTo(anyDouble(),anyDouble(),anyDouble());
        when(level.getBlockState(any())).thenAnswer(i->blocks.getOrDefault(i.getArgument(0),Blocks.AIR.defaultBlockState()));
        when(level.noCollision(eq(entity),any(AABB.class))).thenAnswer(i->{
            AABB box=i.getArgument(1);
            return blocks.entrySet().stream().noneMatch(e->e.getValue().getCollisionShape(level,e.getKey()).toAabbs().stream()
                .anyMatch(a->a.move(e.getKey()).intersects(box)));
        });
        when(level.clip(any())).thenAnswer(i->{
            ClipContext c=i.getArgument(0);BlockHitResult best=null;
            for(var e:blocks.entrySet()) {
                var hit=e.getValue().getCollisionShape(level,e.getKey()).clip(c.getFrom(),c.getTo(),e.getKey());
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
    @ParameterizedTest @ValueSource(doubles={65.1,69.1,72.1})
    void clearsTwelveByTwentyTwoSpruceRoofInLegalBatches(double startY) {
        pose.set(new Vec3(-1.5,startY,.5));
        for(int x=0;x<12;x++)for(int z=0;z<22;z++)blocks.put(new BlockPos(x,68,z),Blocks.SPRUCE_PLANKS.defaultBlockState());
        blocks.put(new BlockPos(0,64,0),Blocks.STONE.defaultBlockState());
        int changed=0;
        for(int x=0;x<12;x+=4) {
            var a=new Action("roof-"+x,"mc.clear_area",f.body.helper.id(),60,
                Map.of("x",x,"y",68,"z",0,"x2",x+3,"y2",68,"z2",21,"floor_y",64));
            var work=new AreaWork(f.body,a);Result result=null;
            for(int tick=0;tick<1200 && result==null;tick++)result=work.tick(tick*50L,()->true);
            assertNotNull(result,"bounded batch must settle");
            assertEquals("area_cleared",result.code(),"after "+changed+" cells: "+result+" pose="+pose.get());
            assertEquals(88,result.evidence().get("completed"));
            changed+=((Number)result.evidence().get("completed")).intValue();
        }
        assertEquals(264,changed);assertEquals(Set.of(new BlockPos(0,64,0)),blocks.keySet());assertTrue(moves>0);
    }
}
