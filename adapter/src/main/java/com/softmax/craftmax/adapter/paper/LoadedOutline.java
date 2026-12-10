package com.softmax.craftmax.adapter.paper;

import java.lang.reflect.*;
import org.bukkit.*;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;

/**
 * Paper's native OUTLINE/empty-context clip over a guarded BlockGetter. The public
 * Bukkit ray guards traversal cells but shape implementations can read neighbours
 * through a loading getter. Keep those actual reads guarded, rather than requiring
 * an entire one-block halo (which hides valid targets along loaded chunk edges).
 * Reflection keeps the server-agnostic/API-only build independent of a server jar.
 * This seam is qualified against the pinned, Mojang-mapped Paper runtime.
 */
final class LoadedOutline {
    private LoadedOutline() {}
    record Ray(RayTraceResult hit, double distance) {}
    private static final class Unknown extends RuntimeException {
        Unknown() { super(null,null,false,false); }
    }
    private static Object call(Method m, Object receiver, Object... args) throws Throwable {
        try { return m.invoke(receiver,args); }
        catch (InvocationTargetException e) { throw e.getCause(); }
    }
    private static final ClassValue<Bridge> BRIDGES = new ClassValue<>() {
        @Override protected Bridge computeValue(Class<?> world) {
            try { return new Bridge(world); }
            catch (ReflectiveOperationException e) {
                throw new IllegalStateException("Unsupported Paper native outline ABI",e);
            }
        }
    };
    static Ray trace(World world, Location eye, Vector look, double distance) {
        if (distance<=0) return new Ray(null,0);
        try { return BRIDGES.get(world.getClass()).trace(world,eye,look,distance); }
        catch (RuntimeException e) { throw e; }
        catch (Throwable e) { throw new IllegalStateException("Paper guarded outline failed",e); }
    }
    private static final class Bridge {
        final Class<?> getter, pos, vec, context;
        final Method handle, state, entity, x, y, z, clip, convert;
        final Constructor<?> vector, clipContext;
        final Object outline, noFluid, empty;
        Bridge(Class<?> world) throws ReflectiveOperationException {
            var loader=world.getClassLoader();
            getter=Class.forName("net.minecraft.world.level.BlockGetter",true,loader);
            pos=Class.forName("net.minecraft.core.BlockPos",true,loader);
            vec=Class.forName("net.minecraft.world.phys.Vec3",true,loader);
            context=Class.forName("net.minecraft.world.level.ClipContext",true,loader);
            var blockMode=Class.forName("net.minecraft.world.level.ClipContext$Block",true,loader);
            var fluidMode=Class.forName("net.minecraft.world.level.ClipContext$Fluid",true,loader);
            var collision=Class.forName("net.minecraft.world.phys.shapes.CollisionContext",true,loader);
            handle=world.getMethod("getHandle");
            state=getter.getMethod("getBlockStateIfLoaded",pos);
            entity=getter.getMethod("getBlockEntity",pos);
            x=pos.getMethod("getX"); y=pos.getMethod("getY"); z=pos.getMethod("getZ");
            vector=vec.getConstructor(double.class,double.class,double.class);
            clipContext=context.getConstructor(vec,vec,blockMode,fluidMode,collision);
            outline=blockMode.getField("OUTLINE").get(null);
            noFluid=fluidMode.getField("NONE").get(null);
            empty=collision.getMethod("empty").invoke(null);
            clip=getter.getMethod("clip",context);
            var levelAccessor=Class.forName("net.minecraft.world.level.LevelAccessor",true,loader);
            var hit=Class.forName("net.minecraft.world.phys.HitResult",true,loader);
            convert=Class.forName("org.bukkit.craftbukkit.util.CraftRayTraceResult",true,loader)
                .getMethod("convertFromInternal",levelAccessor,hit);
        }
        Ray trace(World world, Location eye, Vector look, double distance) throws Throwable {
            Object level=call(handle,world);
            // The entry of the current traversal cell, NOT a shape's neighbour,
            // bounds entity visibility if that shape cannot be known without loading.
            double[] known={distance};
            Object view=Proxy.newProxyInstance(getter.getClassLoader(),new Class<?>[]{getter},(proxy,m,args)->{
                String name=m.getName();
                if (name.equals("clip") && args.length>=2 && pos.isInstance(args[1]))
                    known[0]=entry(eye,look,args[1]);
                if (name.equals("getBlockState") || name.equals("getBlockStateIfLoaded")
                    || name.equals("getFluidState") || name.equals("getFluidIfLoaded") || name.equals("getBlockEntity")) {
                    Object p=args[0];
                    int bx=(int)call(x,p), bz=(int)call(z,p);
                    if (!world.isChunkLoaded(bx>>4,bz>>4)) throw new Unknown();
                    Object s=call(state,level,p);
                    if (s==null) throw new Unknown();
                    if (name.equals("getBlockEntity")) return call(entity,level,p);
                    if (name.equals("getFluidState") || name.equals("getFluidIfLoaded"))
                        return call(s.getClass().getMethod("getFluidState"),s);
                    return s;
                }
                if (m.isDefault()) return InvocationHandler.invokeDefault(proxy,m,args);
                if (name.equals("getHeight") || name.equals("getMinY")) return call(m,level,args);
                // Do not accidentally delegate a new native read API to the loading world.
                throw new UnsupportedOperationException("Unqualified BlockGetter method: "+m);
            });
            Object from=vector.newInstance(eye.getX(),eye.getY(),eye.getZ());
            Object to=vector.newInstance(eye.getX()+look.getX()*distance,eye.getY()+look.getY()*distance,eye.getZ()+look.getZ()*distance);
            Object c=clipContext.newInstance(from,to,outline,noFluid,empty);
            try {
                Object hit=call(clip,view,c);
                var result=(RayTraceResult)call(convert,null,level,hit);
                return new Ray(result,result==null?distance:result.getHitPosition().distance(eye.toVector()));
            } catch (Unknown unknown) { return new Ray(null,Math.max(0,Math.min(distance,known[0]))); }
        }
        double entry(Location eye, Vector look, Object p) throws Throwable {
            double t=0;
            double[] start={eye.getX(),eye.getY(),eye.getZ()}, direction={look.getX(),look.getY(),look.getZ()};
            int[] cell={(int)call(x,p),(int)call(y,p),(int)call(z,p)};
            for(int i=0;i<3;i++) if(direction[i]!=0)
                t=Math.max(t,(cell[i]+(direction[i]<0?1:0)-start[i])/direction[i]);
            return t;
        }
    }
}
