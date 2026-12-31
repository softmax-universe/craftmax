package com.softmax.craftmax.adapter.fabric;

import com.mojang.serialization.Codec;
import java.util.*;
import net.fabricmc.fabric.api.attachment.v1.AttachmentRegistry;
import net.fabricmc.fabric.api.attachment.v1.AttachmentTarget;
import net.fabricmc.fabric.api.attachment.v1.AttachmentType;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.item.ItemStack;

/** Server-owned cargo. Slot zero is vanilla equipment; reserves travel with entity NBT.
 * All snapshots and attachment values are detached, including component-bearing stacks.
 * No process-local reserve cache: re-adoption and callback rechecks read native custody.
 */
final class FabricCargo {
    static final class Reserve {
        static final Codec<Reserve> CODEC = ItemStack.OPTIONAL_CODEC.listOf(8,8).xmap(Reserve::new, Reserve::items);
        private final List<ItemStack> stacks;
        Reserve(List<ItemStack> stacks) {
            if(stacks.size()!=8) throw new IllegalArgumentException("eight reserve slots required");
            this.stacks=stacks.stream().map(ItemStack::copy).toList();
        }
        List<ItemStack> items() { return stacks.stream().map(ItemStack::copy).toList(); }
    }
    private static final class Attachments {
        static final AttachmentType<Reserve> RESERVE=AttachmentRegistry.createPersistent(
            Identifier.fromNamespaceAndPath("craftmax","golem_reserve"),Reserve.CODEC);
    }
    static AttachmentType<Reserve> reserveType() {return Attachments.RESERVE;}
    // Register before any entity NBT is decoded, not lazily on first helper adoption.
    static void register() { Objects.requireNonNull(reserveType()); }
    private final Mob entity;
    private final int capacity;
    FabricCargo(Mob entity,boolean golem) {this.entity=entity;capacity=golem?9:1;}
    int capacity() {return capacity;}
    ItemStack[] snapshot() {
        ItemStack[] result=new ItemStack[capacity];
        result[0]=entity.getItemBySlot(EquipmentSlot.MAINHAND).copy();
        if(capacity==9) {
            Reserve reserve=((AttachmentTarget)entity).getAttached(reserveType());
            List<ItemStack> items=reserve==null?Collections.nCopies(8,ItemStack.EMPTY):reserve.items();
            for(int i=1;i<capacity;i++)result[i]=items.get(i-1);
        }
        return result;
    }
    boolean matches(ItemStack[] before) {
        ItemStack[] current=snapshot();
        if(current.length!=before.length)return false;
        for(int i=0;i<current.length;i++)if(!ItemStack.matches(before[i],current[i]))return false;
        return true;
    }
    void write(ItemStack[] next) {
        if(next.length!=capacity)throw new IllegalArgumentException("cargo capacity mismatch");
        if(capacity==9)((AttachmentTarget)entity).setAttached(reserveType(),new Reserve(Arrays.asList(next).subList(1,9)));
        entity.setItemSlot(EquipmentSlot.MAINHAND,next[0].copy());
    }
    /** Drain native custody before spawning: item tracking callbacks may reenter cleanup. */
    boolean dropCarried() {
        ItemStack[] carried=snapshot();
        ItemStack[] empty=new ItemStack[capacity];
        Arrays.fill(empty,ItemStack.EMPTY);
        write(empty);
        var level=entity.level();
        double x=entity.getX(),y=entity.getY(),z=entity.getZ();
        try {
            for(int i=0;i<carried.length;i++) if(!carried[i].isEmpty()) {
                var item=new net.minecraft.world.entity.item.ItemEntity(level,x,y,z,carried[i].copy());
                item.setDefaultPickUpDelay();
                if(!level.addFreshEntity(item)) return false;
                carried[i]=ItemStack.EMPTY;
            }
            return true;
        } finally {
            // Only the unspawned suffix returns to persistent native custody.
            // Successful insertions must never be recreated by a later cleanup.
            write(carried);
        }
    }
    static int select(ItemStack[] items,String requested) {
        for(int i=0;i<items.length;i++)if(!items[i].isEmpty() && FabricBody.itemId(items[i]).equals(requested))return i;
        return -1;
    }
    /** Insert into matching stacks before empty slots, preserving native component identity. */
    static int insert(ItemStack[] into,ItemStack source,int wanted) {
        int moved=0;
        for(int pass=0;pass<2;pass++)for(int i=0;i<into.length && moved<wanted;i++) {
            ItemStack s=into[i];
            if(pass==0?s.isEmpty():!s.isEmpty())continue;
            if(!s.isEmpty() && !ItemStack.isSameItemSameComponents(s,source))continue;
            int n=Math.min(wanted-moved,Math.min(64,source.getMaxStackSize())-s.getCount());
            if(n>0){into[i]=source.copyWithCount(s.getCount()+n);moved+=n;}
        }
        return moved;
    }
}
