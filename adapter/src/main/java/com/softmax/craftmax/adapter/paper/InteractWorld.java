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
    private final InteractionPulses.Port release;
    private final Supplier<ItemStack> flint;
    private final BiConsumer<Block,BlockData> writer;
    private Action currentAction;
    private Map<String,Object> progress=Map.of();

    InteractWorld(Function<Action,String> check, Function<Action,Block> target, Supplier<Player> owner,
                  BooleanSupplier creative, Consumer<PlayerInteractEvent> events, InteractionPulses.Port release, Supplier<ItemStack> flint) {
        this(InteractionAuthority.guard(check,target,owner),target,owner,creative,events,release,flint,InteractionPhysics::write);
    }
    InteractWorld(Function<Action,String> check, Function<Action,Block> target, Supplier<Player> owner,
                  BooleanSupplier creative, Consumer<PlayerInteractEvent> events, InteractionPulses.Port release,
                  Supplier<ItemStack> flint, BiConsumer<Block,BlockData> writer) {
        this.writer=writer;
        this.check=check; this.target=target; this.owner=owner; this.creative=creative; this.events=events; this.release=release; this.flint=flint;
    }
    private Result refuse(String code) {
        return progress.isEmpty()?Result.rejected(code,"interaction refused"):
            new Result("failed","interrupted","interaction may have partially committed: "+code,progress);
    }
    Map<String,Object> evidence(Action action) { return action==currentAction?progress:Map.of(); }
    static Map<String,Object> state(BlockData data) {
        var out=new LinkedHashMap<String,Object>();
        out.put("block",data.getMaterial().getKey().toString()); out.put("state",data.getAsString());
        if(data instanceof Powerable p) out.put("powered",p.isPowered());
        if(data instanceof Openable o) out.put("open",o.isOpen());
        return out;
    }
    static boolean supported(BlockData data) {
        // Vanilla hand interaction cannot open metal doors/trapdoors, even in creative.
        if(data.getMaterial()==Material.IRON_DOOR || data.getMaterial()==Material.IRON_TRAPDOOR) return false;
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
        currentAction=a; progress=Map.of();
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
        if(pulse && !(data instanceof Switch || data instanceof Observer)) return refuse("unsupported");
        Player actor=owner.get(); if(actor==null) return refuse("no_owner_online");
        var event=new PlayerInteractEvent(actor,org.bukkit.event.block.Action.RIGHT_CLICK_BLOCK,
            action.equals("ignite")?flint.get():null,b,BlockFace.UP,EquipmentSlot.HAND);
        events.accept(event);
        if(!active.getAsBoolean()) return null;
        if(event.useInteractedBlock()==Event.Result.DENY || event.useItemInHand()==Event.Result.DENY) return refuse("protected");
        gate=check.apply(a); if(gate!=null) return refuse(gate);
        // Protection callbacks can synchronously revoke authority or change the partner claim.
        if(other!=null) {
            gate=check.apply(partnerAction);
            if(gate!=null) return refuse(gate);
            var partnerEvent=new PlayerInteractEvent(actor,org.bukkit.event.block.Action.RIGHT_CLICK_BLOCK,
                null,other,BlockFace.UP,EquipmentSlot.HAND);
            events.accept(partnerEvent);
            if(!active.getAsBoolean()) return null;
            if(partnerEvent.useInteractedBlock()==Event.Result.DENY || partnerEvent.useItemInHand()==Event.Result.DENY) return refuse("protected");
            gate=check.apply(a); if(gate!=null) return refuse(gate);
            gate=check.apply(partnerAction); if(gate!=null) return refuse(gate);
        }
        if(owner.get()!=actor || !b.getBlockData().equals(data) || (other!=null && !other.getBlockData().equals(otherData))) return refuse("target_changed");
        if(!active.getAsBoolean()) return null;
        var before=state(data);
        BlockData next=toggle(data);
        if(pulse) {
            if(((Powerable)data).isPowered()) return refuse("blocked");
            next=data.clone(); ((Powerable)next).setPowered(true);
        }
        progress=Map.of("pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ()),
            "action",action,"before",before,"attempted",1);
        if(pulse) {
            // Activation admits its bounded release as one effect, like a vanilla button.
            // Stop/deadline/owner loss must not turn an admitted pulse into a latch.
            // Never overwrite a different block/state installed by another actor.
            long duration=b.getType()==Material.STONE_BUTTON || b.getType()==Material.POLISHED_BLACKSTONE_BUTTON?20L:
                b.getType().name().endsWith("_BUTTON")?30L:2L;
            release.start(b,data,next,duration);
        } else writer.accept(b,next);
        if(!active.getAsBoolean()) return null;
        gate=check.apply(a); if(gate!=null) return refuse(gate);
        if(other!=null && next instanceof Openable opened) {
            if(!active.getAsBoolean()) return null;
            gate=check.apply(partnerAction); if(gate!=null) return refuse(gate);
            if(!b.getBlockData().equals(next)) return refuse("target_changed");
            BlockData partner=otherData.clone(); ((Openable)partner).setOpen(opened.isOpen());
            BlockData actual=other.getBlockData();
            // Applying physics may already have synchronized the other half.
            if(owner.get()!=actor || (!actual.equals(otherData) && !actual.equals(partner))) return refuse("target_changed");
            if(!actual.equals(partner)) other.setBlockData(partner,true);
        }
        if(!active.getAsBoolean()) return null;
        gate=check.apply(a); if(gate!=null) return refuse(gate);
        if(next instanceof NoteBlock note && active.getAsBoolean() && check.apply(a)==null)
            b.getWorld().playNote(b.getLocation(),note.getInstrument(),note.getNote());
        if(!active.getAsBoolean()) return null;
        gate=check.apply(a); if(gate!=null) return refuse(gate);
        BlockData actual=b.getBlockData();
        if(owner.get()!=actor || !confirmed(next,actual)
            || (pulse && (!(actual instanceof Powerable power) || !power.isPowered()))) return refuse("target_changed");
        if(other!=null) {
            gate=check.apply(partnerAction); if(gate!=null) return refuse(gate);
            if(!confirmed(next,other.getBlockData())) return refuse("target_changed");
        }
        return done(a,b,before,actual);
    }
    /** Physics may legitimately change unrelated state (e.g. comparator power), not the requested setting. */
    private static boolean confirmed(BlockData expected,BlockData actual) {
        if(expected.getMaterial()!=actual.getMaterial()) return false;
        if(expected instanceof org.bukkit.block.data.type.Comparator e)
            return actual instanceof org.bukkit.block.data.type.Comparator a && e.getMode()==a.getMode();
        if(expected instanceof Repeater e) return actual instanceof Repeater a && e.getDelay()==a.getDelay();
        if(expected instanceof NoteBlock e) return actual instanceof NoteBlock a && e.getNote().equals(a.getNote());
        if(expected instanceof Openable e) return actual instanceof Openable a && e.isOpen()==a.isOpen();
        if(expected instanceof Powerable e) return actual instanceof Powerable a && e.isPowered()==a.isPowered();
        return expected.equals(actual);
    }
    private Result done(Action a,Block b,Map<String,Object> prior,BlockData actual) {
        var after=state(actual);
        progress=Map.of("pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ()),
            "action",a.args().getOrDefault("action","toggle"),"before",prior,"after",after,"changed",prior.equals(after)?0:1);
        return new Result("done","interacted","",progress);
    }
}
