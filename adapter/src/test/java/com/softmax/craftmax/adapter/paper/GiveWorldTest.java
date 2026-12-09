package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.event.*;
import org.bukkit.event.inventory.*;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.inventory.*;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.*;
import org.mockito.MockedStatic;

/** Exercises the actual Paper commit wiring without starting a server. */
class GiveWorldTest {
    final Mob body=mock(Mob.class);
    final Player owner=mock(Player.class);
    final World world=mock(World.class);
    final HelperInventory helper=mock(HelperInventory.class);
    final PlayerInventory recipient=mock(PlayerInventory.class);
    final Inventory bottom=mock(Inventory.class);
    final PluginManager plugins=mock(PluginManager.class);
    final ItemStack item=mock(ItemStack.class);
    final Material material=mock(Material.class);
    MockedStatic<Material> materials;
    final AtomicBoolean active=new AtomicBoolean(true), claimed=new AtomicBoolean(true);
    final Action action=new Action("give", "mc.give", "h_pip", 10, Map.of("item","minecraft:dirt","count",12));
    MockedStatic<Bukkit> bukkit;
    MockedStatic<HelperInventory> items;
    ContainerWorld port;
    @BeforeEach void setup() {
        when(body.getWorld()).thenReturn(world); when(owner.getWorld()).thenReturn(world);
        when(body.getLocation()).thenReturn(new Location(world,0,64,0));
        when(owner.getLocation()).thenReturn(new Location(world,4,64,0));
        when(body.isValid()).thenReturn(true); when(owner.isValid()).thenReturn(true); when(owner.isOnline()).thenReturn(true);
        when(owner.getInventory()).thenReturn(recipient); when(recipient.getSize()).thenReturn(41);
        materials=mockStatic(Material.class); materials.when(() -> Material.matchMaterial("minecraft:dirt")).thenReturn(material);
        when(material.getKey()).thenReturn(NamespacedKey.minecraft("dirt"));
        when(item.getType()).thenReturn(material); when(item.getAmount()).thenReturn(12); when(item.clone()).thenReturn(item);
        when(helper.snapshot()).thenReturn(new ItemStack[]{item});
        when(helper.transaction()).thenAnswer(i->new CustodyTransaction(helper,()->null));
        doAnswer(i->{ ((Runnable)i.getArgument(2)).run(); return null; })
            .when(helper).commitNative(any(),any(),any());
        when(recipient.getStorageContents()).thenReturn(new ItemStack[36]);
        when(bottom.getStorageContents()).thenReturn(Arrays.copyOf(new ItemStack[]{item},9));
        bukkit=mockStatic(Bukkit.class); bukkit.when(Bukkit::getPluginManager).thenReturn(plugins);
        bukkit.when(() -> Bukkit.createInventory(null,9,"Helper inventory")).thenReturn(bottom);
        items=mockStatic(HelperInventory.class, CALLS_REAL_METHODS);
        items.when(() -> HelperInventory.give(any(),any(),eq(material),eq(12)))
            .thenAnswer(i -> new StackSlots.Transfer<>(new ItemStack[1],new ItemStack[36],12));
        port=new ContainerWorld(body,helper,()->owner,l->claimed.get());
    }
    @AfterEach void close() { items.close(); bukkit.close(); materials.close(); }
    void noWrites() { verify(recipient,never()).setStorageContents(any()); verify(helper,never()).commitNative(any(),any(),any()); }
    @Test void commitOffersBothProtectionSurfacesAndReturnsGiven() {
        Result result=port.commit(action,active::get);
        assertEquals("given",result.code()); assertEquals(12,result.evidence().get("given"));
        verify(plugins).callEvent(isA(PlayerInteractEntityEvent.class));
        verify(plugins).callEvent(isA(InventoryOpenEvent.class)); verify(plugins).callEvent(isA(InventoryClickEvent.class));
        verify(recipient).setStorageContents(any()); verify(helper).commitNative(any(),any(),any());
    }
    @Test void offlineCrossWorldReachAndBothClaimsRefuseWithoutWrites() {
        when(owner.isOnline()).thenReturn(false); assertEquals("no_owner_online",port.check(action));
        when(owner.isOnline()).thenReturn(true); when(owner.getWorld()).thenReturn(mock(World.class)); assertEquals("no_owner_online",port.check(action));
        when(owner.getWorld()).thenReturn(world); when(owner.getLocation()).thenReturn(new Location(world,4.01,64,0)); assertEquals("out_of_reach",port.check(action));
        when(owner.getLocation()).thenReturn(new Location(world,4,64,0)); claimed.set(false); assertEquals("not_in_claim",port.check(action)); noWrites();
    }
    @Test void everyProtectionVetoFencesCommit() {
        for(Class<?> type:List.of(PlayerInteractEntityEvent.class,InventoryOpenEvent.class,InventoryClickEvent.class)) {
            doAnswer(i->{ Object event=i.getArgument(0); if(type.isInstance(event)) ((Cancellable)event).setCancelled(true); return null; }).when(plugins).callEvent(any());
            assertEquals("interrupted",port.commit(action,active::get).code()); noWrites();
        }
    }
    @Test void postCallbackCancellationOwnerMovementClaimAndSnapshotChangesFenceCommit() {
        for(Runnable mutation:List.<Runnable>of(()->active.set(false),()->claimed.set(false),
                ()->when(owner.isOnline()).thenReturn(false),
                ()->when(owner.getLocation()).thenReturn(new Location(world,5,64,0)),
                ()->when(helper.snapshot()).thenReturn(new ItemStack[1]),
                ()->when(recipient.getStorageContents()).thenReturn(new ItemStack[]{item}))) {
            active.set(true); claimed.set(true); when(owner.isOnline()).thenReturn(true);
            when(owner.getLocation()).thenReturn(new Location(world,4,64,0));
            when(helper.snapshot()).thenReturn(new ItemStack[]{item}); when(recipient.getStorageContents()).thenReturn(new ItemStack[36]);
            doAnswer(i->{ if(i.getArgument(0) instanceof InventoryClickEvent) mutation.run(); return null; }).when(plugins).callEvent(any());
            assertEquals("interrupted",port.commit(action,active::get).code()); noWrites();
        }
    }
    @Test void fullInventoryRefusesBeforeCallbacksAndWrites() {
        items.when(() -> HelperInventory.give(any(),any(),eq(material),eq(12)))
            .thenReturn(new StackSlots.Transfer<>(new ItemStack[]{item},new ItemStack[36],0));
        assertEquals("inventory_full",port.commit(action,active::get).code()); verifyNoInteractions(plugins); noWrites();
    }
}
