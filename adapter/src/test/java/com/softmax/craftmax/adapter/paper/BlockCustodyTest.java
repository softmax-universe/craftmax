package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.custody.SessionFixture;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.*;
import org.mockito.MockedStatic;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual BlockWorld preview/protection/restore/final path; TEST boundary ledger. */
class BlockCustodyTest {
    final Mob body=mock(Mob.class);
    final Player owner=mock(Player.class);
    final World world=mock(World.class);
    final Block block=mock(Block.class), support=mock(Block.class);
    final BlockState old=mock(BlockState.class);
    final BlockData air=mock(BlockData.class), dirt=mock(BlockData.class);
    final EntityEquipment equipment=mock(EntityEquipment.class);
    final PluginManager plugins=mock(PluginManager.class);
    final AdapterPlugin plugin=mock(AdapterPlugin.class);
    final ItemStack item=mock(ItemStack.class);
    final ItemStack emptyHand=mock(ItemStack.class);
    final Material airType=mock(Material.class), supportType=mock(Material.class);
    final AtomicReference<ItemStack> hand=new AtomicReference<>(item);
    final AtomicReference<Material> type=new AtomicReference<>(Material.AIR);
    final AtomicReference<BlockData> data=new AtomicReference<>(air);
    MockedStatic<Bukkit> bukkit;
    MockedStatic<Material> creativeMaterials;
    MockedStatic<HelperInventory> items;
    HelperInventory inventory;
    BlockWorld port;
    SessionFixture fixture;
    final Action place=new Action("place","mc.place","h_pip",10,Map.of("x",0,"y",64,"z",1,"block","minecraft:dirt"));
    @BeforeEach void setup() {
        type.set(airType); when(airType.isAir()).thenReturn(true); when(supportType.isSolid()).thenReturn(true);
        when(emptyHand.getType()).thenReturn(airType);
        when(item.getType()).thenReturn(Material.DIRT); when(item.getAmount()).thenReturn(1); when(item.clone()).thenReturn(item);
        when(body.getEquipment()).thenReturn(equipment); when(equipment.getItemInMainHand()).thenAnswer(i->hand.get());
        when(body.getPersistentDataContainer()).thenReturn(mock(PersistentDataContainer.class));
        when(body.getWorld()).thenReturn(world); when(owner.getWorld()).thenReturn(world);
        when(body.getLocation()).thenAnswer(i->new Location(world,0,64,0));
        when(body.getEyeLocation()).thenAnswer(i->new Location(world,0,65,0)); when(body.isValid()).thenReturn(true);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.getBlockAt(0,64,1)).thenReturn(block);
        when(block.getLocation()).thenAnswer(i->new Location(world,0,64,1));
        when(block.getX()).thenReturn(0); when(block.getY()).thenReturn(64); when(block.getZ()).thenReturn(1);
        when(block.getType()).thenAnswer(i->type.get()); when(block.getBlockData()).thenAnswer(i->data.get());
        when(block.getState()).thenReturn(old); when(old.getType()).thenReturn(Material.AIR);
        when(air.getAsString()).thenReturn("minecraft:air"); when(dirt.getAsString()).thenReturn("minecraft:dirt");
        when(block.getRelative(any(BlockFace.class))).thenReturn(support); when(support.getType()).thenReturn(supportType);
        when(world.getNearbyEntities(any(org.bukkit.util.BoundingBox.class),any())).thenReturn(List.of());
        when(plugin.getConfig()).thenReturn(new YamlConfiguration());
        when(world.getPlayers()).thenReturn(List.of());
        bukkit=mockStatic(Bukkit.class); bukkit.when(Bukkit::getPluginManager).thenReturn(plugins);
        items=mockStatic(HelperInventory.class,CALLS_REAL_METHODS);
        // Paper Material.isAir/isSolid require a running registry. This modeled
        // test keeps real material identities for the supported-block guard.
        items.when(()->HelperInventory.empty(any())).thenAnswer(i->{ItemStack stack=i.getArgument(0);return stack==null || stack.getAmount()<=0;});
        items.when(()->HelperInventory.remove(any(),eq(item),eq(1))).thenAnswer(i->{ItemStack[] slots=i.getArgument(0);slots[0]=null;return 1;});
        inventory=new HelperInventory(plugin,body); fixture=new SessionFixture(body);
        doAnswer(i->{fixture.store();type.set(Material.DIRT);data.set(dirt);return null;}).when(block).setType(Material.DIRT,false);
        when(old.update(true,false)).thenAnswer(i->{fixture.store();type.set(airType);data.set(air);return true;});
        doAnswer(i->{fixture.store();ItemStack next=i.getArgument(0);hand.set(next==null?emptyHand:next);return null;}).when(equipment).setItemInMainHand(any());
        port=new BlockWorld(plugin,body,inventory,()->owner,l->true,UUID::toString,id->"adult",null,null,null);
    }
    @AfterEach void close() { if(creativeMaterials!=null) creativeMaterials.close();items.close(); bukkit.close(); }
    @Test void actualPlaceGrantsPreviewRestorationAndGroupedFinalCommit() {
        Object before=inventory.custodyReceipt();
        doAnswer(i->{
            assertInstanceOf(BlockPlaceEvent.class,i.getArgument(0));
            assertEquals(Material.DIRT,type.get());
            assertTrue(inventory.resumeCustody(inventory.custodyReceipt()),"protection is outside the permit");
            return null;
        }).when(plugins).callEvent(any());
        Result result=port.commit(place,"minecraft:air",()->true);
        assertEquals("placed",result.code());
        verify(block,times(2)).setType(Material.DIRT,false); verify(old).update(true,false);
        verify(equipment).setItemInMainHand(null); assertEquals(Material.DIRT,type.get());
        assertFalse(inventory.resumeCustody(before)); assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void identicalForeignReplacementInsideProtectionCannotRestoreOrPlaceAgain() {
        Object before=inventory.custodyReceipt();
        doAnswer(i->{fixture.foreignIdenticalStore();return null;}).when(plugins).callEvent(any());
        assertEquals("interrupted",port.commit(place,"minecraft:air",()->true).code());
        assertFalse(inventory.resumeCustody(before));
        verify(block,times(1)).setType(Material.DIRT,false); // own preview only
        verify(old,never()).update(anyBoolean(),anyBoolean()); verify(equipment,never()).setItemInMainHand(any());
    }
    private void creativeDig() {
        plugin.getConfig().set("creative-helper",true);
        type.set(supportType); data.set(dirt); when(old.getType()).thenReturn(Material.STONE);
        when(item.getType()).thenReturn(supportType);
        when(supportType.getKey()).thenReturn(NamespacedKey.minecraft("dirt"));
        doAnswer(i->{fixture.store();type.set(airType);data.set(air);return null;}).when(block).setType(Material.AIR,false);
    }
    private Action dig() { return new Action("dig","mc.dig","h_pip",10,Map.of("x",0,"y",64,"z",1)); }
    @Test void creativeDigConsumesReceiptWithoutWritingEquipmentOrPreparingStock() {
        creativeDig(); Object before=inventory.custodyReceipt();
        doAnswer(i->{assertTrue(inventory.resumeCustody(before),"callback must not borrow native permit");return null;}).when(plugins).callEvent(any());
        try(var constructed=mockConstruction(ItemStack.class)) {
            assertEquals("broken",port.commit(dig(),"minecraft:dirt",()->true).code());
        }
        verify(block).setType(Material.AIR,false); verify(equipment,never()).setItemInMainHand(any());
        assertSame(item,hand.get()); assertFalse(inventory.resumeCustody(before));
        assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void ownerOptionalCreativeDigStillUsesOriginalCustodyWithoutProtectionCallback() {
        creativeDig(); plugin.getConfig().set("require-owner-online",false);
        port=new BlockWorld(plugin,body,inventory,()->null,l->true,UUID::toString,id->"adult",null,null,null);
        Object before=inventory.custodyReceipt();
        try(var constructed=mockConstruction(ItemStack.class)) {
            assertEquals("broken",port.commit(dig(),"minecraft:dirt",()->true).code());
        }
        verify(plugins,never()).callEvent(any()); verify(block).setType(Material.AIR,false);
        verify(equipment,never()).setItemInMainHand(any()); assertSame(item,hand.get());
        assertFalse(inventory.resumeCustody(before)); assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void creativeForeignCallbackCannotRefreshWorldOnlyFinalCommit() {
        creativeDig(); Object before=inventory.custodyReceipt();
        doAnswer(i->{fixture.foreignIdenticalStore();return null;}).when(plugins).callEvent(any());
        try(var constructed=mockConstruction(ItemStack.class)) {
            assertEquals("interrupted",port.commit(dig(),"minecraft:dirt",()->true).code());
        }
        verify(block,never()).setType(Material.AIR,false); verify(equipment,never()).setItemInMainHand(any());
        assertFalse(inventory.resumeCustody(before));
    }
    private Action orientedPlace() { return new Action("oriented","mc.place","h_pip",10,
        Map.of("x",0,"y",64,"z",1,"block","minecraft:oak_log","face","east")); }
    private org.bukkit.block.data.Orientable creativeLog() {
        plugin.getConfig().set("creative-helper",true);
        when(item.getType()).thenReturn(supportType);
        when(supportType.getKey()).thenReturn(NamespacedKey.minecraft("dirt"));
        var oriented=mock(org.bukkit.block.data.Orientable.class);
        when(oriented.getAxes()).thenReturn(Set.of(Axis.X,Axis.Y,Axis.Z));
        when(oriented.getAsString()).thenReturn("minecraft:oak_log[axis=x]");
        // Modeled registry boundary: native Material block classification needs
        // a running Paper registry; this test exercises custody/orientation only.
        Material log=mock(Material.class);when(log.isBlock()).thenReturn(true);
        when(log.getKey()).thenReturn(NamespacedKey.minecraft("oak_log"));
        when(log.createBlockData()).thenReturn(oriented);
        creativeMaterials=mockStatic(Material.class);
        creativeMaterials.when(()->Material.matchMaterial("minecraft:oak_log")).thenReturn(log);
        doAnswer(i->{fixture.store();type.set(log);data.set(oriented);return null;})
            .when(block).setBlockData(oriented,false);
        return oriented;
    }
    @Test void creativeOrientedPreviewAndFinalConsumeOriginalCustodyWithoutEquipmentWrites() {
        var oriented=creativeLog();Object before=inventory.custodyReceipt();
        doAnswer(i->{assertSame(oriented,data.get());return null;}).when(plugins).callEvent(any());
        try(var constructed=mockConstruction(ItemStack.class)) {
            assertEquals("placed",port.commit(orientedPlace(),"minecraft:air",()->true).code());
        }
        verify(oriented,times(2)).setAxis(Axis.X);verify(block,times(2)).setBlockData(oriented,false);
        verify(old).update(true,false);verify(equipment,never()).setItemInMainHand(any());
        assertFalse(inventory.resumeCustody(before));assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void foreignOrientedProtectionCannotRestoreOrPerformFinalPlacement() {
        var oriented=creativeLog();Object before=inventory.custodyReceipt();
        doAnswer(i->{fixture.foreignIdenticalStore();return null;}).when(plugins).callEvent(any());
        try(var constructed=mockConstruction(ItemStack.class)) {
            assertEquals("interrupted",port.commit(orientedPlace(),"minecraft:air",()->true).code());
        }
        verify(block).setBlockData(oriented,false);verify(old,never()).update(anyBoolean(),anyBoolean());
        verify(equipment,never()).setItemInMainHand(any());assertFalse(inventory.resumeCustody(before));
    }
    @Test void orientationPreparationCannotBorrowOrRefreshNativeCustody() {
        var oriented=creativeLog();Object before=inventory.custodyReceipt();
        doAnswer(i->{fixture.foreignIdenticalStore();return null;}).when(oriented).setAxis(Axis.X);
        try(var constructed=mockConstruction(ItemStack.class)) {
            assertEquals("interrupted",port.commit(orientedPlace(),"minecraft:air",()->true).code());
        }
        verify(block,never()).setBlockData(any(BlockData.class),anyBoolean());
        verify(old,never()).update(anyBoolean(),anyBoolean());verify(equipment,never()).setItemInMainHand(any());
        assertFalse(inventory.resumeCustody(before));
    }
    @Test void cancellationRestoresOnlyUnderOwnFreshlyAdvancedReceipt() {
        doAnswer(i->{((BlockPlaceEvent)i.getArgument(0)).setCancelled(true);return null;}).when(plugins).callEvent(any());
        assertEquals("interrupted",port.commit(place,"minecraft:air",()->true).code());
        verify(old).update(true,false); verify(block,times(1)).setType(Material.DIRT,false);
        verify(equipment,never()).setItemInMainHand(any()); assertSame(airType,type.get());
        assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    private void taskCancellationDuringPreview(boolean stop) {
        BodyPort adapter=mock(BodyPort.class);when(adapter.blocks()).thenReturn(port);
        when(adapter.position()).thenReturn(new Vec3(0,64,0));
        long[] now={0};int[] acknowledgements={0};List<Result> results=new ArrayList<>();
        TaskRunner runner=new TaskRunner(adapter,()->now[0],(id,pos)->fail("no stuck"));
        doAnswer(call->{
            assertInstanceOf(BlockPlaceEvent.class,call.getArgument(0));
            assertEquals(Material.DIRT,type.get());
            if(stop) HelperTaskCustody.submit(inventory,runner,new Action("stop","mc.stop","h_pip",10,Map.of()),r->{
                assertEquals("stopped",r.code());assertSame(airType,type.get(),"Stop cannot confirm before compensation");
                assertNull(runner.activeId());acknowledgements[0]++;
            });
            else runner.cancel("stopped");
            assertTrue(results.isEmpty(),"do not publish cancellation before preview compensation");
            assertTrue(inventory.transaction().valid(),"only original authority remains for restoration");
            return null;
        }).when(plugins).callEvent(any());
        HelperTaskCustody.submit(inventory,runner,place,result->{
            assertSame(airType,type.get(),"preview restored before task completion");results.add(result);
        });
        CustodyTransaction original=inventory.transaction();now[0]=2;runner.tick();runner.tick();
        assertEquals(1,results.size());assertEquals("cancelled",results.getFirst().status());
        assertEquals("stopped",results.getFirst().code());assertNull(runner.activeId());assertFalse(original.valid());
        assertEquals(stop?1:0,acknowledgements[0],"deliver exactly one acknowledgement for each actual Stop");
        verify(old).update(true,false);verify(block).setType(Material.DIRT,false);
        verify(equipment,never()).setItemInMainHand(any());assertSame(item,hand.get());
        assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void reentrantRunnerCancellationRestoresPreviewBeforeRetiringTaskAuthority() { taskCancellationDuringPreview(false); }
    @Test void reentrantStopRestoresPreviewBeforeRetiringTaskAuthority() { taskCancellationDuringPreview(true); }
}
