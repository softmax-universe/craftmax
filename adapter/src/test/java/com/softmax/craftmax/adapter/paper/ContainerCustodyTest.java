package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.custody.SessionFixture;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.*;
import org.bukkit.event.inventory.*;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.*;
import org.mockito.MockedStatic;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual ContainerWorld + HelperInventory; boundary stores use a TEST ledger.
 * Native ProtectionFixture coverage remains a separate pinned-Paper proof. */
class ContainerCustodyTest {
    final Mob body=mock(Mob.class);
    final Player owner=mock(Player.class);
    final World world=mock(World.class);
    final Block block=mock(Block.class);
    final Barrel barrel=mock(Barrel.class);
    final Inventory original=mock(Inventory.class), replacement=mock(Inventory.class), bottom=mock(Inventory.class);
    final EntityEquipment equipment=mock(EntityEquipment.class);
    final PersistentDataContainer pdc=mock(PersistentDataContainer.class);
    final PluginManager plugins=mock(PluginManager.class);
    final ItemStack item=mock(ItemStack.class);
    final Material material=mock(Material.class);
    final BlockData blockData=mock(BlockData.class);
    final AtomicReference<ItemStack> hand=new AtomicReference<>(item);
    final AtomicReference<Inventory> current=new AtomicReference<>(original);
    MockedStatic<Bukkit> bukkit;
    MockedStatic<Material> materials;
    MockedStatic<HelperInventory> items;
    HelperInventory inventory;
    ContainerWorld port;
    SessionFixture fixture;
    final Action store=new Action("store","mc.store","h_pip",10,Map.of("x",0,"y",64,"z",1,"item","minecraft:dirt","count",1));
    @BeforeEach void setup() {
        materials=mockStatic(Material.class);
        materials.when(()->Material.matchMaterial("minecraft:dirt")).thenReturn(material);
        when(material.getKey()).thenReturn(NamespacedKey.minecraft("dirt"));
        when(item.getType()).thenReturn(material); when(item.getAmount()).thenReturn(1);
        when(item.getMaxStackSize()).thenReturn(64); when(item.clone()).thenReturn(item);
        when(body.getEquipment()).thenReturn(equipment); when(equipment.getItemInMainHand()).thenAnswer(i->hand.get());
        when(body.getPersistentDataContainer()).thenReturn(pdc);
        when(body.getWorld()).thenReturn(world); when(owner.getWorld()).thenReturn(world);
        when(body.getLocation()).thenReturn(new Location(world,0,64,0));
        when(body.getEyeLocation()).thenReturn(new Location(world,0,65,0));
        when(body.isValid()).thenReturn(true);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.getBlockAt(0,64,1)).thenReturn(block);
        when(block.getLocation()).thenAnswer(i->new Location(world,0,64,1));
        when(block.getState()).thenReturn(barrel); when(block.getBlockData()).thenReturn(blockData);
        when(blockData.getAsString()).thenReturn("minecraft:barrel[facing=north,open=false]");
        when(barrel.getInventory()).thenAnswer(i->current.get());
        for(Inventory inv:List.of(original,replacement)) {
            when(inv.getStorageContents()).thenReturn(new ItemStack[27]);
            when(inv.getSize()).thenReturn(27); when(inv.getMaxStackSize()).thenReturn(64);
        }
        when(bottom.getStorageContents()).thenReturn(Arrays.copyOf(new ItemStack[]{item},9));
        bukkit=mockStatic(Bukkit.class);
        bukkit.when(Bukkit::getPluginManager).thenReturn(plugins);
        bukkit.when(()->Bukkit.createInventory(null,9,"Helper inventory")).thenReturn(bottom);
        items=mockStatic(HelperInventory.class,CALLS_REAL_METHODS);
        items.when(()->HelperInventory.remove(any(),eq(item),eq(1))).thenAnswer(i->{
            ItemStack[] slots=i.getArgument(0); slots[0]=null; return 1;
        });
        inventory=new HelperInventory(null,body);
        port=new ContainerWorld(body,inventory,()->owner,l->true);
    }
    void bind() {
        fixture=new SessionFixture(body);
        doAnswer(i->{fixture.store();hand.set(i.getArgument(0));return null;}).when(equipment).setItemInMainHand(any());
        doAnswer(i->{fixture.store();return null;}).when(original).setStorageContents(any());
    }
    @AfterEach void close() { items.close(); bukkit.close(); materials.close(); }
    @Test void actualStoreConsumesOneOriginalReceiptAcrossContainerAndEquipment() {
        bind(); Object before=inventory.custodyReceipt();
        Result result=port.commit(store,()->true);
        assertEquals("stored",result.code());
        verify(original).setStorageContents(any()); verify(replacement,never()).setStorageContents(any());
        verify(equipment).setItemInMainHand(null);
        assertFalse(inventory.resumeCustody(before)); assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void identicalContentsReplacementDuringClickRefusesWithoutResolvingFreshAuthority() {
        bind(); Object before=inventory.custodyReceipt();
        doAnswer(i->{
            if(i.getArgument(0) instanceof InventoryClickEvent) {
                fixture.foreignIdenticalStore(); current.set(replacement);
            }
            return null;
        }).when(plugins).callEvent(any());
        Result result=port.commit(store,()->true);
        assertEquals("interrupted",result.code()); assertFalse(inventory.resumeCustody(before));
        verify(original,never()).setStorageContents(any()); verify(replacement,never()).setStorageContents(any());
        verify(equipment,never()).setItemInMainHand(any());
        assertEquals("interrupted",port.commit(store,()->true).code());
    }
    @Test void containerViewAlsoRefusesAnIdenticalForeignReplacement() {
        bind();
        doAnswer(i->{fixture.foreignIdenticalStore(); current.set(replacement);return null;}).when(plugins).callEvent(any());
        Action view=new Action("view","mc.view_container","h_pip",10,Map.of("x",0,"y",64,"z",1));
        assertEquals("interrupted",port.commit(view,()->true).code());
        verify(original,never()).setStorageContents(any()); verify(equipment,never()).setItemInMainHand(any());
    }
    @Test void lateBindingDuringCallbacksCannotUpgradeAnOrdinaryOperation() {
        doAnswer(i->{if(i.getArgument(0) instanceof InventoryClickEvent) bind();return null;}).when(plugins).callEvent(any());
        assertEquals("interrupted",port.commit(store,()->true).code());
        verify(original,never()).setStorageContents(any()); verify(equipment,never()).setItemInMainHand(any());
    }
}
