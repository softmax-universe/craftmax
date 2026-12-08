package com.softmax.craftmax.adapter.fabric;

import com.mojang.math.Transformation;
import com.softmax.craftmax.adapter.fabric.mixin.*;
import java.util.*;
import net.minecraft.world.entity.*;
import net.minecraft.world.level.block.Blocks;
import org.joml.*;

/** Disposable vanilla display geometry; the scaled IronGolem is the authoritative body/fallback. */
final class FabricGolemRig implements AutoCloseable {
    // offset xyz and scale xyz, in world blocks. Head, torso, arms, legs.
    static final float[][] PARTS={{-.25f,.95f,-.25f,.5f,.4f,.5f},{-.3f,.5f,-.2f,.6f,.5f,.4f},
        {-.5f,.4f,-.13f,.18f,.55f,.26f},{.32f,.4f,-.13f,.18f,.55f,.26f},
        {-.27f,0,-.16f,.22f,.5f,.32f},{.05f,0,-.16f,.22f,.5f,.32f}};
    final FabricBody body;
    final java.util.function.Supplier<Display.BlockDisplay> factory;
    final List<Display.BlockDisplay> parts=new ArrayList<>();
    private boolean attempted,failed;
    FabricGolemRig(FabricBody body){this(body,()->EntityTypes.BLOCK_DISPLAY.create(body.level(),EntitySpawnReason.COMMAND));}
    FabricGolemRig(FabricBody body,java.util.function.Supplier<Display.BlockDisplay> factory){this.body=body;this.factory=factory;}
    boolean owns(Entity e){return parts.stream().anyMatch(p->p==e);}
    void tick(){
        if(!attempted){
            attempted=true;
            try {
                for(float[] p:PARTS){
                    Display.BlockDisplay display=factory.get();
                    if(display==null)throw new IllegalStateException("display unavailable");
                    display.addTag("craftmax.rig");display.setNoGravity(true);display.setPermanentlyInvulnerable(true);
                    ((BlockDisplayAccess)display).craftmax$block(Blocks.QUARTZ_BLOCK.defaultBlockState());
                    ((DisplayAccess)display).craftmax$transform(new Transformation(new Vector3f(p[0],p[1],p[2]),new Quaternionf(),new Vector3f(p[3],p[4],p[5]),new Quaternionf()));
                    display.snapTo(body.entity.getX(),body.entity.getY(),body.entity.getZ());
                    parts.add(display);
                    if(!body.level().addFreshEntity(display))throw new IllegalStateException("display spawn refused");
                }
            }catch(RuntimeException e){close();failed=true;}
        }
        if(failed)return;
        if(parts.stream().anyMatch(Entity::isRemoved)){close();failed=true;return;}
        body.entity.setInvisible(true);
        for(Display.BlockDisplay part:parts){part.setYRot(body.entity.getYRot());part.snapTo(body.entity.getX(),body.entity.getY(),body.entity.getZ());}
    }
    @Override public void close(){for(Display.BlockDisplay part:List.copyOf(parts))part.discard();parts.clear();body.entity.setInvisible(false);}
}
