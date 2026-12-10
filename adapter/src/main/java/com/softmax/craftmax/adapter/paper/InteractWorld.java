package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.*;
import java.util.function.*;
import org.bukkit.Material;
import org.bukkit.block.*;
import org.bukkit.block.data.*;
import org.bukkit.block.data.type.*;
import org.bukkit.block.data.type.Observer;
import org.bukkit.entity.Player;
import org.bukkit.event.Event;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;

/** Stationary, protected interaction with bounded, native-style pulse release. */
final class InteractWorld {
    private final Function<Action,String> check;
    private final Function<Action,Block> target;
    private final Supplier<Player> owner;
    private final BooleanSupplier creative;
    private final Consumer<PlayerInteractEvent> events;
    private final BiConsumer<Runnable,Long> release;

    InteractWorld(Function<Action,String> check, Function<Action,Block> target, Supplier<Player> owner,
                  BooleanSupplier creative, Consumer<PlayerInteractEvent> events, BiConsumer<Runnable,Long> release) {
        this.check=check; this.target=target; this.owner=owner; this.creative=creative; this.events=events; this.release=release;
    }
    private static Result refuse(String code) { return Result.rejected(code,"interaction refused"); }
    static Map<String,Object> state(BlockData data) {
        var out=new LinkedHashMap<String,Object>();
        out.put("block",data.getMaterial().getKey().toString()); out.put("state",data.getAsString());
        if(data instanceof Powerable p) out.put("powered",p.isPowered());
        if(data instanceof Openable o) out.put("open",o.isOpen());
        return out;
    }
    static boolean supported(BlockData data) {
        return data instanceof Switch || data instanceof Door || data instanceof TrapDoor || data instanceof Gate
            || data instanceof NoteBlock || data instanceof org.bukkit.block.data.type.Comparator || data instanceof Repeater
            || data instanceof Observer;
    }
    static BlockData toggle(BlockData data) {
        BlockData next=data.clone();
        if(next instanceof org.bukkit.block.data.type.Comparator c)
            c.setMode(c.getMode()==org.bukkit.block.data.type.Comparator.Mode.COMPARE ? org.bukkit.block.data.type.Comparator.Mode.SUBTRACT : org.bukkit.block.data.type.Comparator.Mode.COMPARE);
        else if(next instanceof Repeater r) r.setDelay(r.getDelay()==r.getMaximumDelay()?r.getMinimumDelay():r.getDelay()+1);
        else if(next instanceof NoteBlock n) n.setNote(new org.bukkit.Note((n.getNote().getId()+1)%25));
        else if(next instanceof Openable o) o.setOpen(!o.isOpen());
        else if(next instanceof Powerable p) p.setPowered(!p.isPowered());
        return next;
    }
    Result commit(Action a, BooleanSupplier active) {
        if(!active.getAsBoolean()) return null;
        String gate=check.apply(a); if(gate!=null) return refuse(gate);
        if(a.args().containsKey("open")) return refuse("unsupported"); // legacy player-only gate setting
        String action=(String)a.args().getOrDefault("action","toggle");
        if(!Set.of("toggle","pulse","ignite").contains(action)) return refuse("unsupported");
        Block b=target.apply(a);
        BlockData data=b.getBlockData();
        if(!supported(data)) return refuse("unsupported");
        // Multi-block doors need both halves authorized BEFORE reading the partner.
        Block other=null; BlockData otherData=null; Action partnerAction=null;
        if(data instanceof Door door) {
            int dy=door.getHalf()==Bisected.Half.TOP?-1:1;
            var args=new HashMap<>(a.args()); args.put("y",((Number)args.get("y")).intValue()+dy);
            Action partner=new Action(a.id(),a.op(),a.body(),a.deadlineS(),args);
            partnerAction=partner;
            gate=check.apply(partner); if(gate!=null) return refuse(gate);
            other=target.apply(partner); otherData=other.getBlockData();
            if(!(otherData instanceof Door d) || d.getHalf()==door.getHalf() || otherData.getMaterial()!=data.getMaterial()) return refuse("target_changed");
        }
        boolean pulse=action.equals("pulse") || action.equals("ignite") || (data instanceof Switch && b.getType()!=Material.LEVER);
        if(action.equals("ignite") && (!creative.getAsBoolean() || !(data instanceof Observer))) return refuse("unsupported");
        if(data instanceof Observer && (!creative.getAsBoolean() || !pulse)) return refuse("unsupported");
        if(pulse && (!(data instanceof Powerable) || data instanceof Openable)) return refuse("unsupported");
        Player actor=owner.get(); if(actor==null) return refuse("no_owner_online");
        var event=new PlayerInteractEvent(actor,org.bukkit.event.block.Action.RIGHT_CLICK_BLOCK,
            action.equals("ignite")?new ItemStack(Material.FLINT_AND_STEEL):null,b,BlockFace.UP,EquipmentSlot.HAND);
        events.accept(event);
        if(!active.getAsBoolean()) return null;
        if(event.useInteractedBlock()==Event.Result.DENY || event.useItemInHand()==Event.Result.DENY) return refuse("protected");
        gate=check.apply(a); if(gate!=null) return refuse(gate);
        if(owner.get()!=actor || !b.getBlockData().equals(data) || (other!=null && !other.getBlockData().equals(otherData))) return refuse("target_changed");
        // Protection callbacks can synchronously revoke authority or change the partner claim.
        if(other!=null) {
            var args=new HashMap<>(a.args()); args.put("y",other.getY());
            gate=check.apply(new Action(a.id(),a.op(),a.body(),a.deadlineS(),args));
            if(gate!=null) return refuse(gate);
        }
        if(!active.getAsBoolean()) return null;
        var before=state(data);
        BlockData next=toggle(data);
        if(pulse) {
            if(((Powerable)data).isPowered()) return refuse("blocked");
            next=data.clone(); ((Powerable)next).setPowered(true);
        }
        b.setBlockData(next,true);
        if(pulse) {
            // Activation admits its bounded release as one effect, like a vanilla button.
            // Stop/deadline/owner loss must not turn an admitted pulse into a latch.
            // Never overwrite a different block/state installed by another actor.
            BlockData written=next.clone(), original=data.clone();
            long duration=b.getType().name().endsWith("_BUTTON")?20L:2L;
            release.accept(()->{
                if(b.getWorld().isChunkLoaded(b.getX()>>4,b.getZ()>>4)
                    && b.getBlockData().equals(written)) b.setBlockData(original,true);
            },duration);
        }
        if(other!=null && next instanceof Openable opened) {
            if(!active.getAsBoolean()) return null;
            gate=check.apply(partnerAction); if(gate!=null) return refuse(gate);
            BlockData partner=otherData.clone(); ((Openable)partner).setOpen(opened.isOpen());
            BlockData actual=other.getBlockData();
            // Applying physics may already have synchronized the other half.
            if(owner.get()!=actor || (!actual.equals(otherData) && !actual.equals(partner))) return refuse("target_changed");
            if(!actual.equals(partner)) other.setBlockData(partner,true);
        }
        if(next instanceof NoteBlock note && active.getAsBoolean() && check.apply(a)==null)
            b.getWorld().playNote(b.getLocation(),note.getInstrument(),note.getNote());
        return done(a,b,before);
    }
    private Result done(Action a,Block b,Map<String,Object> prior) {
        var after=state(b.getBlockData());
        return new Result("done","interacted","",Map.of("pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ()),
            "action",a.args().getOrDefault("action","toggle"),"before",prior,"after",after,"changed",prior.equals(after)?0:1));
    }
}
