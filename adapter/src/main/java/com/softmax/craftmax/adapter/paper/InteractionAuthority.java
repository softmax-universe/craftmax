package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.function.*;
import org.bukkit.block.Block;
import org.bukkit.entity.Player;

/** Native owner-attributed admission, in addition to helper claims and plugin events. */
final class InteractionAuthority {
    private InteractionAuthority() {}
    static Function<Action,String> guard(Function<Action,String> check, Function<Action,Block> target,
                                         Supplier<Player> owner) {
        return guard(check,target,owner,InteractionAuthority::nativeAllowed);
    }
    static Function<Action,String> guard(Function<Action,String> check, Function<Action,Block> target,
                                         Supplier<Player> owner, BiPredicate<Player,Block> allowed) {
        return action -> {
            String refusal=check.apply(action);
            if(refusal!=null) return refusal;
            Player player=owner.get();
            if(player==null) return "no_owner_online";
            Block block=target.apply(action);
            if(block==null || !block.getWorld().isChunkLoaded(block.getX()>>4,block.getZ()>>4)) return "chunk_unloaded";
            if(!allowed.test(player,block)) return "protected";
            refusal=check.apply(action);
            if(refusal!=null) return refusal;
            if(owner.get()!=player) return "authority_revoked";
            return block.getWorld().isChunkLoaded(block.getX()>>4,block.getZ()>>4)?null:"chunk_unloaded";
        };
    }
    private static boolean nativeAllowed(Player player,Block block) {
        try {
            var loader=block.getClass().getClassLoader();
            var playerType=Class.forName("net.minecraft.world.entity.Entity",true,loader);
            var posType=Class.forName("net.minecraft.core.BlockPos",true,loader);
            Object level=block.getClass().getMethod("getLevel").invoke(block);
            Object pos=block.getClass().getMethod("getPosition").invoke(block);
            Object actor=player.getClass().getMethod("getHandle").invoke(player);
            return (Boolean)level.getClass().getMethod("mayInteract",playerType,posType).invoke(level,actor,pos);
        } catch(ReflectiveOperationException e) {
            throw new IllegalStateException("Unsupported Paper interaction authority ABI",e);
        }
    }
}
