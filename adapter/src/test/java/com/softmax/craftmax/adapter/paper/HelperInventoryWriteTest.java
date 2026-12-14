package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.AdditionalMatchers.aryEq;
import static org.mockito.Mockito.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.inventory.*;
import org.bukkit.persistence.*;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Phase separation, not continuous-custody qualification. No permit is granted. */
class HelperInventoryWriteTest {
    private final AdapterPlugin plugin=mock(AdapterPlugin.class);
    private final IronGolem body=mock(IronGolem.class);
    private final EntityEquipment equipment=mock(EntityEquipment.class);
    private final PersistentDataContainer pdc=mock(PersistentDataContainer.class);
    private final World world=mock(World.class);
    private final HelperInventory inventory;
    HelperInventoryWriteTest() {
        org.bukkit.configuration.file.FileConfiguration config=mock(org.bukkit.configuration.file.FileConfiguration.class);
        when(config.getInt(anyString(),anyInt())).thenAnswer(i->i.getArgument(1));
        when(plugin.getConfig()).thenReturn(config);
        when(plugin.getName()).thenReturn("CraftmaxAdapter");
        when(plugin.namespace()).thenReturn("craftmaxadapter");
        when(body.getEquipment()).thenReturn(equipment);
        when(body.getPersistentDataContainer()).thenReturn(pdc);
        when(body.getWorld()).thenReturn(world);
        when(body.getLocation()).thenReturn(new Location(world,0,70,0));
        when(world.getPlayers()).thenReturn(List.of());
        inventory=new HelperInventory(plugin,body);
        clearInvocations(body,equipment,pdc,world);
    }
    private ItemStack item() {
        ItemStack item=mock(ItemStack.class);
        Material material=mock(Material.class);
        when(material.isAir()).thenReturn(false);
        when(item.getType()).thenReturn(material);
        when(item.getAmount()).thenReturn(1);
        when(item.clone()).thenReturn(item);
        return item;
    }
    @Test void preparationDoesNotWriteOrNotifyAndCommitDoesNotPrepareOrNotify() {
        ItemStack hand=item(), reserve=item(), copiedHand=item(), copiedReserve=item();
        when(hand.clone()).thenReturn(copiedHand);
        when(reserve.clone()).thenReturn(copiedReserve);
        when(copiedReserve.serializeAsBytes()).thenReturn(new byte[]{1,2,3});
        ItemStack[] slots=new ItemStack[9]; slots[0]=hand; slots[1]=reserve;
        var prepared=inventory.prepare(slots);
        verify(hand).clone(); verify(reserve).clone(); verify(copiedReserve).serializeAsBytes();
        verifyNoInteractions(equipment,pdc,world);
        clearInvocations(body,hand,reserve,copiedHand,copiedReserve);
        inventory.commitNative(prepared);
        verify(equipment).setItemInMainHand(same(copiedHand));
        verify(pdc).set(eq(new NamespacedKey(plugin,"inventory_1")),eq(PersistentDataType.BYTE_ARRAY),aryEq(new byte[]{1,2,3}));
        verify(pdc,times(7)).remove(any(org.bukkit.NamespacedKey.class));
        verifyNoInteractions(body,hand,reserve,copiedHand,copiedReserve,world);
    }
    @Test void lateSerializationFailureHasNoNativePartialEffects() {
        ItemStack hand=item(), first=item(), last=item();
        when(first.serializeAsBytes()).thenReturn(new byte[]{1});
        RuntimeException failure=new IllegalStateException("late serialization failed");
        when(last.serializeAsBytes()).thenThrow(failure);
        ItemStack[] slots=new ItemStack[9]; slots[0]=hand; slots[1]=first; slots[8]=last;
        assertSame(failure,assertThrows(IllegalStateException.class,()->inventory.write(slots)));
        verify(first).serializeAsBytes();
        verifyNoInteractions(equipment,pdc,world);
    }
    @Test void cloneFailureHasNoNativePartialEffects() {
        ItemStack last=item(); when(last.clone()).thenThrow(new IllegalStateException("clone"));
        ItemStack[] slots=new ItemStack[9]; slots[8]=last;
        assertThrows(IllegalStateException.class,()->inventory.write(slots));
        verifyNoInteractions(equipment,pdc,world);
    }
    @Test void proposalKeepsCopiesAndSerializedBytesNotCallerArrays() {
        ItemStack original=item(), copy=item(), reserve=item();
        when(original.clone()).thenReturn(copy);
        byte[] serialized={1,2}; when(reserve.serializeAsBytes()).thenReturn(serialized);
        ItemStack[] slots=new ItemStack[9]; slots[0]=original; slots[1]=reserve;
        var prepared=inventory.prepare(slots);
        slots[0]=null; slots[1]=null; serialized[0]=9;
        inventory.commitNative(prepared);
        verify(equipment).setItemInMainHand(same(copy));
        ArgumentCaptor<byte[]> bytes=ArgumentCaptor.forClass(byte[].class);
        verify(pdc).set(any(),eq(PersistentDataType.BYTE_ARRAY),bytes.capture());
        assertArrayEquals(new byte[]{1,2},bytes.getValue());
        assertNotSame(serialized,bytes.getValue());
    }
    @Test void proposalCannotBeReplayedAfterSuccess() {
        var prepared=inventory.prepare(new ItemStack[9]);
        inventory.commitNative(prepared);
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
        verify(equipment).setItemInMainHand(null); verify(pdc,times(8)).remove(any(org.bukkit.NamespacedKey.class));
    }
    @Test void proposalCannotBeReplayedAfterNativeFailure() {
        var prepared=inventory.prepare(new ItemStack[9]);
        RuntimeException failure=new IllegalStateException("native failure");
        doThrow(failure).when(pdc).remove(any(org.bukkit.NamespacedKey.class));
        assertSame(failure,assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared)));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
        verify(equipment).setItemInMainHand(null); verify(pdc).remove(any(org.bukkit.NamespacedKey.class));
        verifyNoInteractions(world);
    }
    @Test void nativeSetterCannotReenterTheSameProposal() {
        var prepared=inventory.prepare(new ItemStack[9]);
        doAnswer(call->{
            assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
            return null;
        }).when(equipment).setItemInMainHand(null);
        inventory.commitNative(prepared);
        verify(equipment).setItemInMainHand(null); verify(pdc,times(8)).remove(any(org.bukkit.NamespacedKey.class));
    }
    @Test void anotherHelperCannotConsumeOrPoisonTheProposal() {
        HelperInventory other=new HelperInventory(plugin,body);
        var prepared=inventory.prepare(new ItemStack[9]);
        assertThrows(IllegalArgumentException.class,()->other.commitNative(prepared));
        verifyNoInteractions(equipment,pdc);
        inventory.commitNative(prepared);
        verify(equipment).setItemInMainHand(null);
    }
    @Test void proposalRetainsPreparedDestinationWrappers() {
        var prepared=inventory.prepare(new ItemStack[9]);
        EntityEquipment replacement=mock(EntityEquipment.class);
        PersistentDataContainer replacementPdc=mock(PersistentDataContainer.class);
        when(body.getEquipment()).thenReturn(replacement);
        when(body.getPersistentDataContainer()).thenReturn(replacementPdc);
        clearInvocations(body);
        inventory.commitNative(prepared);
        verifyNoInteractions(body,replacement,replacementPdc);
        verify(equipment).setItemInMainHand(null); verify(pdc,times(8)).remove(any(org.bukkit.NamespacedKey.class));
        // A future binder must reject replaced ancestry; no re-resolution here
        // can disguise it as a new equal-value destination.
    }
    @Test void writeNotifiesOnlyNearbyViewersAfterEveryNativeSetter() {
        Player nearby=mock(Player.class), distant=mock(Player.class), boundary=mock(Player.class);
        when(world.getPlayers()).thenReturn(List.of(nearby,distant,boundary));
        when(nearby.getLocation()).thenReturn(new Location(world,1,70,0));
        when(distant.getLocation()).thenReturn(new Location(world,100,70,0));
        when(boundary.getLocation()).thenReturn(new Location(world,64,70,0));
        inventory.write(new ItemStack[9]);
        var order=inOrder(equipment,pdc,world,nearby);
        order.verify(equipment).setItemInMainHand(null);
        order.verify(pdc,times(8)).remove(any(org.bukkit.NamespacedKey.class));
        order.verify(world).getPlayers();
        order.verify(nearby).sendEquipmentChange(eq(body),eq(EquipmentSlot.HAND),any());
        verify(distant,never()).sendEquipmentChange(any(LivingEntity.class),any(EquipmentSlot.class),any());
        verify(boundary,never()).sendEquipmentChange(any(LivingEntity.class),any(EquipmentSlot.class),any());
    }
    @Test void invalidCapacityAndMissingDestinationsRefuseBeforeWriting() {
        assertThrows(IllegalArgumentException.class,()->inventory.prepare(null));
        assertThrows(IllegalArgumentException.class,()->inventory.prepare(new ItemStack[8]));
        when(body.getEquipment()).thenReturn(null);
        assertThrows(NullPointerException.class,()->inventory.prepare(new ItemStack[9]));
        verifyNoInteractions(equipment,pdc,world);
    }
    @Test void missingPdcOrDestinationLookupFailureHasNoNativeEffects() {
        when(body.getPersistentDataContainer()).thenReturn(null);
        assertThrows(NullPointerException.class,()->inventory.write(new ItemStack[9]));
        verifyNoInteractions(equipment,pdc,world);
        when(body.getEquipment()).thenThrow(new IllegalStateException("lookup failed"));
        assertThrows(IllegalStateException.class,()->inventory.write(new ItemStack[9]));
        verifyNoInteractions(equipment,pdc,world);
    }
    @Test void handSetterFailureConsumesProposalWithoutReserveWritesOrNotifications() {
        var prepared=inventory.prepare(new ItemStack[9]);
        doThrow(new IllegalStateException("hand failed")).when(equipment).setItemInMainHand(null);
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
        verify(equipment).setItemInMainHand(null); verifyNoInteractions(pdc,world);
        assertThrows(IllegalStateException.class,()->inventory.write(new ItemStack[9]));
        verifyNoInteractions(pdc,world);
    }
    @Test void reserveSetFailureThroughWriteDoesNotNotify() {
        ItemStack reserve=item(); when(reserve.serializeAsBytes()).thenReturn(new byte[]{1});
        ItemStack[] slots=new ItemStack[9]; slots[1]=reserve;
        doThrow(new IllegalStateException("reserve failed")).when(pdc).set(any(),eq(PersistentDataType.BYTE_ARRAY),any(byte[].class));
        assertThrows(IllegalStateException.class,()->inventory.write(slots));
        verify(equipment).setItemInMainHand(null); verify(pdc).set(any(),eq(PersistentDataType.BYTE_ARRAY),any(byte[].class));
        verifyNoInteractions(world);
    }
    @Test void nullSerializedReserveRefusesBeforeNativeWrites() {
        ItemStack reserve=item(); when(reserve.serializeAsBytes()).thenReturn(null);
        ItemStack[] slots=new ItemStack[9]; slots[8]=reserve;
        assertThrows(NullPointerException.class,()->inventory.write(slots));
        verifyNoInteractions(equipment,pdc,world);
    }
    @Test void emptyFormsNormalizeBeforeSerialization() {
        ItemStack air=item(), zero=item(), negative=item();
        when(air.getType().isAir()).thenReturn(true);
        when(zero.getAmount()).thenReturn(0); when(negative.getAmount()).thenReturn(-1);
        ItemStack[] slots=new ItemStack[9]; slots[0]=air; slots[1]=zero; slots[2]=negative;
        inventory.commitNative(inventory.prepare(slots));
        verify(equipment).setItemInMainHand(null); verify(pdc,times(8)).remove(any(org.bukkit.NamespacedKey.class));
        for(ItemStack empty:List.of(air,zero,negative)) { verify(empty,never()).clone(); verify(empty,never()).serializeAsBytes(); }
    }
    @Test void allayHasOnlyTheHandSlot() {
        Allay allay=mock(Allay.class);
        when(allay.getEquipment()).thenReturn(equipment);
        when(allay.getPersistentDataContainer()).thenReturn(pdc);
        HelperInventory one=new HelperInventory(plugin,allay);
        one.commitNative(one.prepare(new ItemStack[1]));
        verify(equipment).setItemInMainHand(null); verifyNoInteractions(pdc);
        assertThrows(IllegalArgumentException.class,()->one.prepare(new ItemStack[9]));
    }
}
