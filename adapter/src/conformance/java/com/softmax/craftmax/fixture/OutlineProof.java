package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.command.CommandSender;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;

/** Disposable native proof, invoked only by an authorized conformance operator. */
final class OutlineProof {
    static void run(JavaPlugin fixture, CommandSender sender) {
        World world=fixture.getServer().getWorlds().getFirst();
        int cx=6250,cz=6250,x=cx*16+15,z=cz*16+8,y=world.getMaxHeight()-12;
        var saved=new LinkedHashMap<org.bukkit.block.Block,org.bukkit.block.data.BlockData>();
        org.bukkit.entity.Cow cow=null;
        try {
            world.getChunkAt(cx,cz);
            world.getChunkAt(cx,cz+1);world.getChunkAt(cx+1,cz+1);
            var diagonal=world.getBlockAt(cx*16+17,y,cz*16+18);
            saved.put(diagonal,diagonal.getBlockData());diagonal.setType(Material.STONE,false);
            // The fixture is far from every player/spawn ticket. Its east neighbour
            // must actually be absent, not merely labelled unloaded in a mock.
            world.unloadChunk(cx+1,cz,false);
            if(world.isChunkLoaded(cx+1,cz)) throw new IllegalStateException("east fixture chunk still ticketed");
            var plugin=fixture.getServer().getPluginManager().getPlugin("CraftmaxAdapter");
            if(plugin==null) throw new IllegalStateException("adapter plugin not loaded");
            var owner=Class.forName("com.softmax.craftmax.adapter.paper.OwnerSnapshot",true,plugin.getClass().getClassLoader());
            var trace=owner.getDeclaredMethod("trace",World.class,Location.class,Vector.class); trace.setAccessible(true);
            var target=world.getBlockAt(x,y,z+3); saved.put(target,target.getBlockData());
            cow=world.spawn(new Location(world,cx*16+16.8,y,cz*16+17.8),org.bukkit.entity.Cow.class);
            cow.setAI(false);cow.setGravity(false);cow.setInvulnerable(true);
            var eye=new Location(world,x+.5,y+.5,z+.5);
            Set<String> before=loaded(world);
            var results=new ArrayList<String>();
            for(Material material:List.of(Material.STONE,Material.DANDELION,Material.SCAFFOLDING)) {
                target.setType(material,false);
                // Scaffolding has a selectable hole through its middle; aim at
                // its top rim, not a full-cube/collision approximation.
                var aimed=eye.clone();
                if(material==Material.SCAFFOLDING) aimed.setY(y+.95);
                var hit=hit(trace,world,aimed,new Vector(0,0,1));
                if(hit==null || !target.equals(hit.getHitBlock()) || hit.getHitBlockFace()!=org.bukkit.block.BlockFace.NORTH)
                    throw new AssertionError("positive native outline failed: "+material+" "+hit);
                results.add(material.name().toLowerCase(Locale.ROOT));
                if(!before.equals(loaded(world))) throw new AssertionError("native outline loaded a chunk: "+material);
            }
            var diagonalHit=hit(trace,world,new Location(world,cx*16+13.5,y+.5,cz*16+14.5),
                new Vector(1,0,1).normalize());
            if(diagonalHit==null || !diagonal.equals(diagonalHit.getHitBlock()) ||
                diagonalHit.getHitPosition().distance(new Vector(cx*16+13.5,y+.5,cz*16+14.5))<4.5)
                throw new AssertionError("off-ray unknown rectangle suppressed diagonal target");
            if(!before.equals(loaded(world)))throw new AssertionError("diagonal native ray loaded an off-ray chunk");
            var entityRay=owner.getDeclaredMethod("entityRay",World.class,Location.class,Vector.class,double.class,java.util.function.Predicate.class);
            entityRay.setAccessible(true);
            var selected=cow;
            var entityHit=(RayTraceResult)entityRay.invoke(null,world,
                new Location(world,cx*16+13.5,y+.5,cz*16+14.5),new Vector(1,0,1).normalize(),
                diagonalHit.getHitPosition().distance(new Vector(cx*16+13.5,y+.5,cz*16+14.5)),
                (java.util.function.Predicate<org.bukkit.entity.Entity>)e->e==selected);
            if(entityHit==null || entityHit.getHitEntity()!=cow ||
                entityHit.getHitPosition().distance(new Vector(cx*16+13.5,y+.5,cz*16+14.5))<=3.54)
                throw new AssertionError("off-ray unknown rectangle suppressed diagonal entity");
            if(!before.equals(loaded(world)))throw new AssertionError("native entity ray loaded an off-ray chunk");
            // Looking across the unloaded border must not skip it or load it.
            if(hit(trace,world,new Location(world,x-.5,y+.5,z+.5),new Vector(1,0,0))!=null)
                throw new AssertionError("unknown border was a hit");
            if(!before.equals(loaded(world)) || world.isChunkLoaded(cx+1,cz))
                throw new AssertionError("negative native ray loaded a chunk");
            sender.sendMessage("outline-proof PASS targets="+String.join(",",results)+" face=north border=unloaded chunks=unchanged diagonal=hit entity=hit target="+x+","+y+","+(z+3));
        } catch(Throwable e) {
            fixture.getLogger().log(java.util.logging.Level.SEVERE,"native outline proof failed",e);
            sender.sendMessage("outline-proof FAIL "+e);
        } finally {
            if(cow!=null)cow.remove();
            saved.forEach((block,data)->block.setBlockData(data,false));
        }
    }
    private static RayTraceResult hit(Method trace,World world,Location eye,Vector look) throws Exception {
        Object ray=trace.invoke(null,world,eye,look);
        Method accessor=ray.getClass().getDeclaredMethod("hit"); accessor.setAccessible(true);
        return (RayTraceResult)accessor.invoke(ray);
    }
    private static Set<String> loaded(World world) {
        var result=new TreeSet<String>();
        for(var chunk:world.getLoadedChunks()) result.add(chunk.getX()+","+chunk.getZ());
        return result;
    }
}
