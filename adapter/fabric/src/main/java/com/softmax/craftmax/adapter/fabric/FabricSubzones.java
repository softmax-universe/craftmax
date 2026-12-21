package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import net.minecraft.core.BlockPos;

/** Volatile, server-thread-only coordination. Reservations never grant claim authority. */
final class FabricSubzones {
    record Zone(FabricBody body, String dimension, String name, BlockPos min, BlockPos max) {
        boolean contains(BlockPos p) {
            return p.getX()>=min.getX() && p.getX()<=max.getX()
                && p.getY()>=min.getY() && p.getY()<=max.getY()
                && p.getZ()>=min.getZ() && p.getZ()<=max.getZ();
        }
        boolean overlaps(Zone z) {
            return dimension.equals(z.dimension) && min.getX()<=z.max.getX() && max.getX()>=z.min.getX()
                && min.getY()<=z.max.getY() && max.getY()>=z.min.getY()
                && min.getZ()<=z.max.getZ() && max.getZ()>=z.min.getZ();
        }
    }
    private final Map<UUID,List<Zone>> owners = new HashMap<>();
    String fence(FabricBody body, BlockPos p) {
        return owners.getOrDefault(body.helper.owner(),List.of()).stream()
            .anyMatch(z->!z.body.helper.id().equals(body.helper.id()) && z.dimension.equals(body.dimension()) && z.contains(p)) ? "subzone_conflict" : null;
    }
    // Native neighbor updates may remove attachments across a reservation boundary.
    // Conservatively leave a one-cell shell untouched by sibling block writers.
    String blockFence(FabricBody body, BlockPos p) {
        for(BlockPos neighbor:BlockPos.betweenClosed(p.offset(-1,-1,-1),p.offset(1,1,1))) {
            String refusal=fence(body,neighbor); if(refusal!=null)return refusal;
        }
        return null;
    }
    void release(FabricBody body) {
        var zones=owners.get(body.helper.owner());
        if(zones==null)return;
        zones.removeIf(z->z.body==body);
        if(zones.isEmpty())owners.remove(body.helper.owner());
    }
    private final Set<FabricBody> admitting = new HashSet<>();
    Result claim(FabricBody body, Action action) {
        body.runtime.assertThread();
        if(!admitting.add(body))return Result.rejected("busy","subzone admission in progress");
        try {return admit(body,action);} finally {admitting.remove(body);}
    }
    private Result admit(FabricBody body, Action action) {
        long generation=body.generation();Object session=body.runtime.connection;
        if(!body.custody(generation,session))return Result.rejected("authority_revoked","subzone custody lost");
        var args=action.args();
        if(!(args.get("name") instanceof String name) || !name.matches("[A-Za-z][A-Za-z0-9_-]{0,47}"))
            return Result.rejected("bad_args","invalid subzone name");
        if(Boolean.TRUE.equals(args.get("release"))) {
            var zones=owners.get(body.helper.owner());
            if(zones!=null) {
                zones.removeIf(z->z.body==body && z.name.equals(name));
                if(zones.isEmpty())owners.remove(body.helper.owner());
            }
            return done(name,true);
        }
        BlockPos min,max;
        try { min=point(args.get("min"));max=point(args.get("max")); }
        catch(IllegalArgumentException e) {return Result.rejected("bad_args","integer min/max required");}
        long volume=1;
        for(long span:new long[]{(long)max.getX()-min.getX()+1,(long)max.getY()-min.getY()+1,(long)max.getZ()-min.getZ()+1}) {
            if(span<1 || span>96)return Result.rejected("invalid_region","ordered bounds with spans <=96 required");
            volume*=span;
        }
        if(volume>32768)return Result.rejected("invalid_region","subzone exceeds 32768 cells");
        var zone=new Zone(body,body.dimension(),name,min,max);
        // Check every cell: a custom host claim need not be rectangular. Never load chunks.
        for(BlockPos p:BlockPos.betweenClosed(min,max)) {
            if(!body.level().isInWorldBounds(p) || body.level().getChunkSource().getChunkNow(p.getX()>>4,p.getZ()>>4)==null || !body.claimed(p) || !body.nativeInteraction(p))return Result.rejected("not_in_claim","subzone outside available claim");
            if(!body.custody(generation,session))return Result.rejected("authority_revoked","subzone custody lost");
        }
        // Host claim callbacks are reentrant. Read the table only after all callbacks finish.
        var zones=owners.getOrDefault(body.helper.owner(),List.of());
        for(var z:zones) {
            if(z.body==body && z.name.equals(name) && z.equals(zone))return done(name,false);
            if(z.name.equals(name) || z.overlaps(zone))return Result.rejected("subzone_conflict","name or cells already reserved");
        }
        if(zones.stream().filter(z->z.body==body).count()>=16)return Result.rejected("busy","16 subzones per body maximum");
        owners.computeIfAbsent(body.helper.owner(),k->new ArrayList<>()).add(zone);
        return done(name,false);
    }
    private static BlockPos point(Object value) {
        if(!(value instanceof Map<?,?> m))throw new IllegalArgumentException();
        return new BlockPos(integer(m.get("x")),integer(m.get("y")),integer(m.get("z")));
    }
    private static int integer(Object value) {
        if(!(value instanceof Number n) || !Double.isFinite(n.doubleValue()) || n.doubleValue()!=n.intValue())throw new IllegalArgumentException();
        return n.intValue();
    }
    private static Result done(String name,boolean released) {
        return new Result("done","subzone_claimed","",Map.of("name",name,"released",released));
    }
}
