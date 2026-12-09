package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.custody.SessionFixture;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.*;
import org.bukkit.inventory.*;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.*;
import org.mockito.MockedStatic;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** The till interaction precedes survivalChange; admission must precede BOTH. */
class SurvivalCustodyTest {
    final Mob body=mock(Mob.class);
    final Player owner=mock(Player.class);
    final World world=mock(World.class);
    final Block soil=mock(Block.class), plant=mock(Block.class);
    final HelperInventory inventory=mock(HelperInventory.class);
    final ItemStack seed=mock(ItemStack.class), hoe=mock(ItemStack.class);
    final Material hoeType=mock(Material.class), airType=mock(Material.class);
    final PluginManager plugins=mock(PluginManager.class);
    final AdapterPlugin plugin=mock(AdapterPlugin.class);
    final AtomicReference<CustodyGuard> guard=new AtomicReference<>();
    final Supplier<CustodyGuard> lookup=()->{
        if(guard.get()==null) guard.set(CustodyGuard.find(body));
        return guard.get();
    };
    MockedStatic<Bukkit> bukkit;
    MockedStatic<HelperInventory> items;
    BlockWorld port;
    final Action till=new Action("till","mc.till_sow","h_pip",10,Map.of("x",0,"y",64,"z",1,"seed","minecraft:wheat_seeds"));
    @BeforeEach void setup() {
        when(body.getWorld()).thenReturn(world); when(owner.getWorld()).thenReturn(world);
        when(body.getLocation()).thenReturn(new Location(world,0,64,0));
        when(body.getEyeLocation()).thenReturn(new Location(world,0,65,0));
        when(body.isValid()).thenReturn(true); when(owner.isOnline()).thenReturn(true);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(0,64,1)).thenReturn(soil); when(world.getBlockAt(0,65,1)).thenReturn(plant);
        when(soil.getX()).thenReturn(0); when(soil.getY()).thenReturn(64); when(soil.getZ()).thenReturn(1);
        when(soil.getLocation()).thenAnswer(i->new Location(world,0,64,1));
        when(plant.getLocation()).thenAnswer(i->new Location(world,0,65,1));
        when(soil.getType()).thenReturn(Material.DIRT); when(plant.getType()).thenReturn(airType); when(airType.isAir()).thenReturn(true);
        when(soil.getBlockData()).thenReturn(mock(BlockData.class)); when(plant.getBlockData()).thenReturn(mock(BlockData.class));
        when(seed.getType()).thenReturn(Material.WHEAT_SEEDS); when(seed.getAmount()).thenReturn(1); when(seed.clone()).thenReturn(seed);
        when(hoe.getType()).thenReturn(hoeType); when(hoeType.name()).thenReturn("IRON_HOE");
        when(hoe.getAmount()).thenReturn(1); when(hoe.clone()).thenReturn(hoe); when(hoe.getItemMeta()).thenReturn(mock(ItemMeta.class));
        when(inventory.snapshot()).thenReturn(new ItemStack[]{seed,hoe});
        when(inventory.transaction()).thenAnswer(i->new CustodyTransaction(inventory,lookup));
        items=mockStatic(HelperInventory.class,CALLS_REAL_METHODS);
        items.when(()->HelperInventory.empty(any())).thenAnswer(i->{ItemStack item=i.getArgument(0);return item==null || item.getAmount()<=0;});
        bukkit=mockStatic(Bukkit.class); bukkit.when(Bukkit::getPluginManager).thenReturn(plugins);
        when(plugin.getConfig()).thenReturn(new org.bukkit.configuration.file.YamlConfiguration());
        port=new BlockWorld(plugin,body,inventory,()->owner,l->true,UUID::toString,id->"adult",null,null,null);
    }
    @AfterEach void close() { bukkit.close(); items.close(); }
    void noNativeWrites() {
        verify(soil,never()).setBlockData(any(),anyBoolean());
        verify(inventory,never()).commitNative(any(),any(),any());
    }
    @Test void bindingInstalledByTillInteractionCannotUpgradeAnUnleasedOperation() {
        doAnswer(i->{new SessionFixture(body);return null;}).when(plugins).callEvent(any());
        assertEquals("interrupted",port.commit(till,()->true).code());
        verify(plugins).callEvent(isA(org.bukkit.event.player.PlayerInteractEvent.class)); noNativeWrites();
    }
    @Test void equalContentHelperCommitDuringTillInteractionCannotRefreshOriginalObservation() throws Exception {
        SessionFixture fixture=new SessionFixture(body);
        doAnswer(i->{fixture.interveningHelperCommit();return null;}).when(plugins).callEvent(any());
        assertEquals("interrupted",port.commit(till,()->true).code()); noNativeWrites();
    }
    @Test void equalForeignStoreDuringTillInteractionCannotResume() {
        SessionFixture fixture=new SessionFixture(body);
        doAnswer(i->{fixture.foreignIdenticalStore();return null;}).when(plugins).callEvent(any());
        assertEquals("interrupted",port.commit(till,()->true).code()); noNativeWrites();
    }
}
