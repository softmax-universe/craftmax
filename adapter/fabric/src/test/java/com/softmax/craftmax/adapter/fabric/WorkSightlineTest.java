package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real FabricBody reach with native collision and fluid shapes on controlled server ports. */
class WorkSightlineTest {
    @TempDir Path dir;
    FabricSandboxTest f;
    final Map<BlockPos,BlockState> blocks=new HashMap<>();
    static final BlockPos TARGET=new BlockPos(0,66,0);
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new FabricSandboxTest();f.dir=dir;f.setup();
        f.body=new FabricBody(f.runtime,f.body.helper,f.f.entity);
        f.runtime.bodies.put(f.body.helper.id(),f.body);
        var level=f.f.level;
        when(f.f.entity.position()).thenReturn(new Vec3(.5,68.1,.5));
        when(f.f.entity.getEyePosition()).thenReturn(new Vec3(.5,68.46,.5));
        when(level.getBlockState(any())).thenAnswer(i->state(i.getArgument(0)));
        when(level.getFluidState(any())).thenAnswer(i->state(i.getArgument(0)).getFluidState());
        // Ask the production ClipContext for each shape, so its fluid policy is under test.
        when(level.clip(any())).thenAnswer(i->{
            ClipContext c=i.getArgument(0);BlockHitResult best=null;
            for(var e:blocks.entrySet()) {
                var p=e.getKey();var s=e.getValue();
                for(var shape:List.of(c.getBlockShape(s,level,p),c.getFluidShape(s.getFluidState(),level,p))) {
                    var hit=shape.clip(c.getFrom(),c.getTo(),p);
                    if(hit!=null && (best==null || c.getFrom().distanceToSqr(hit.getLocation())<c.getFrom().distanceToSqr(best.getLocation())))best=hit;
                }
            }
            return best==null?BlockHitResult.miss(c.getTo(),Direction.UP,BlockPos.containing(c.getTo())):best;
        });
    }
    @AfterEach void cleanup() throws Exception {f.cleanup();}
    BlockState state(BlockPos p){return blocks.getOrDefault(p,Blocks.AIR.defaultBlockState());}
    String reach() {
        return f.body.observeCheck(new Action("sight","mc.place",f.body.helper.id(),60,
            Map.of("x",TARGET.getX(),"y",TARGET.getY(),"z",TARGET.getZ())));
    }
    @Test void workReachesThroughWaterAsVanillaTargetingDoes() {
        blocks.put(TARGET.above(),Blocks.WATER.defaultBlockState());
        assertNull(reach());
        blocks.put(TARGET,Blocks.WATER.defaultBlockState());
        assertNull(reach());
    }
    @Test void cellWalledByWaterAndSolidsIsReachableFromSomeStance() {
        // A fountain core: stone above and behind, placed water on the other three sides.
        blocks.put(TARGET,Blocks.STONE_BRICKS.defaultBlockState());
        blocks.put(TARGET.above(),Blocks.STONE_BRICKS.defaultBlockState());
        blocks.put(TARGET.below(),Blocks.STONE.defaultBlockState());
        blocks.put(TARGET.south(),Blocks.STONE_BRICKS.defaultBlockState());
        for (var side:List.of(TARGET.north(),TARGET.east(),TARGET.west()))
            blocks.put(side,Blocks.WATER.defaultBlockState());
        var place=new Action("core","mc.place",f.body.helper.id(),60,Map.of("x",0,"y",66,"z",0));
        assertNull(f.body.observeCheckFrom(place,new com.softmax.craftmax.adapter.core.Vec3(.5,66.1,-1.5)));
    }
    @Test void targetWithSixSolidNeighboursStaysHidden() {
        for (var d:Direction.values()) blocks.put(TARGET.relative(d),Blocks.SPRUCE_LEAVES.defaultBlockState());
        blocks.put(TARGET,Blocks.SPRUCE_LEAVES.defaultBlockState());
        var place=new Action("star","mc.place",f.body.helper.id(),60,Map.of("x",0,"y",66,"z",0));
        for (var d:Direction.values()) for (int reach=1;reach<=3;reach++) {
            var p=TARGET.relative(d,reach);
            assertEquals("out_of_reach",f.body.observeCheckFrom(place,
                new com.softmax.craftmax.adapter.core.Vec3(p.getX()+.5,p.getY()+.1,p.getZ()+.5)),d+" "+reach);
        }
    }
    @Test void solidAndWaterloggedBlocksAndLavaStillOcclude() {
        for (var occluder:List.of(Blocks.STONE.defaultBlockState(),Blocks.OAK_LEAVES.defaultBlockState(),
                Blocks.LAVA.defaultBlockState(),Blocks.OAK_SLAB.defaultBlockState()
                    .setValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.WATERLOGGED,true))) {
            blocks.put(TARGET.above(),occluder);
            assertEquals("out_of_reach",reach(),occluder.toString());
        }
        // Water in front of an occluder must not let the ray skip past it.
        blocks.put(TARGET.above(),Blocks.STONE.defaultBlockState());
        blocks.put(TARGET.above(2),Blocks.WATER.defaultBlockState());
        assertEquals("out_of_reach",reach());
    }
    @Test void observationSightIsUnchanged() {
        blocks.put(TARGET.above(),Blocks.WATER.defaultBlockState());
        assertFalse(f.body.visible(Vec3.atCenterOf(TARGET),TARGET,4));
    }
}
