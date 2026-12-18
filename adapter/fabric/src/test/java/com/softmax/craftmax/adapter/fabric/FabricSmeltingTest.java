package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.world.item.*;
import net.minecraft.world.item.crafting.*;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.FurnaceBlockEntity;
import org.junit.jupiter.api.Test;

/** Native mocked ports, not physical furnace conformance. */
class FabricSmeltingTest extends NativePortTest {
    ItemStack[] stock(int input, int coal) {
        return new ItemStack[]{new ItemStack(Items.RAW_IRON,input), new ItemStack(Items.COAL,coal), ItemStack.EMPTY};
    }
    @Test void automaticallyBudgetsFuelAndNeverMutatesSnapshot() {
        var before=stock(9,2);
        var plan=FabricSmelting.plan(before,new ItemStack(Items.RAW_IRON),new ItemStack(Items.IRON_INGOT),9);
        assertNull(plan.refusal());
        assertEquals(9,before[0].getCount());assertEquals(2,before[1].getCount());
        assertEquals(9,Arrays.stream(plan.slots()).filter(s->s.is(Items.IRON_INGOT)).mapToInt(ItemStack::getCount).sum());
        assertEquals(0,Arrays.stream(plan.slots()).filter(s->s.is(Items.COAL)).mapToInt(ItemStack::getCount).sum());
        assertEquals("missing_materials",FabricSmelting.plan(stock(9,1),new ItemStack(Items.RAW_IRON),new ItemStack(Items.IRON_INGOT),9).refusal());
    }
    @Test void refusesCapacityAndCannotSpendInputAsFuelTwice() {
        assertEquals("inventory_full",FabricSmelting.plan(new ItemStack[]{new ItemStack(Items.RAW_IRON,9),new ItemStack(Items.COAL,2)},new ItemStack(Items.RAW_IRON),new ItemStack(Items.IRON_INGOT),1).refusal());
        assertEquals("missing_materials",FabricSmelting.plan(new ItemStack[]{new ItemStack(Items.COAL)},new ItemStack(Items.COAL),new ItemStack(Items.IRON_INGOT),1).refusal());
    }
    FabricCargo prepared;
    RecipeWork preparedJob() {
        prepared=mock(FabricCargo.class);
        when(prepared.snapshot()).thenReturn(stock(1,1));
        when(prepared.matches(any())).thenReturn(true);
        var manager=mock(RecipeManager.class);
        when(runtime.server.getRecipeManager()).thenReturn(manager);
        var recipe=mock(SmeltingRecipe.class);
        when(recipe.assemble(any(SingleRecipeInput.class))).thenReturn(new ItemStack(Items.IRON_INGOT));
        when(recipe.cookingTime()).thenReturn(200);
        when(manager.getRecipeFor(eq(RecipeType.SMELTING),any(SingleRecipeInput.class),eq(level)))
            .thenReturn(Optional.of(new RecipeHolder<SmeltingRecipe>(net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.RECIPE,net.minecraft.resources.Identifier.fromNamespaceAndPath("minecraft","iron_ingot")),recipe)));
        when(level.getBlockState(target)).thenReturn(Blocks.FURNACE.defaultBlockState());
        when(level.getBlockEntity(target)).thenReturn(new FurnaceBlockEntity(target,Blocks.FURNACE.defaultBlockState()));
        doReturn(null).when(body).access(any()); allowed(true);
        return new FabricSmelting(body,prepared).start(new Action("smelt","mc.smelt","h_native",30,Map.of("item","minecraft:raw_iron","count",1)));
    }
    @Test void timedCommitAndNoEarlyOrCancelledEffects() {
        var job=preparedJob();
        assertNull(job.tick(0,()->true));
        assertNull(job.tick(50,()->true));
        verify(prepared,never()).write(any());
        for(int i=2;i<200;i++) assertNull(job.tick(i*50L,()->true));
        var done=job.tick(10000,()->true);
        assertEquals("smelted",done.code());
        assertEquals(Map.of("item","minecraft:iron_ingot","count",1),done.evidence());
        verify(prepared).write(any());
        var stopped=preparedJob();
        assertNull(stopped.tick(0,()->true)); stopped.cancel();
        assertEquals("interrupted",stopped.tick(1000,()->true).code());
        verify(prepared,never()).write(any());
    }
    @Test void callbackMutationAndBusyFurnaceAbortWithoutSpending() {
        var job=preparedJob();
        doAnswer(i->{when(prepared.matches(any())).thenReturn(false);return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",job.tick(0,()->true).code());
        verify(prepared,never()).write(any());
        var busy=preparedJob();
        ((FurnaceBlockEntity)level.getBlockEntity(target)).setItem(0,new ItemStack(Items.RAW_GOLD));
        assertEquals("no_workstation",busy.tick(0,()->true).code());
        verify(prepared,never()).write(any());
    }
    RecipeWork job() {
        return new FabricSmelting(body).start(new Action("smelt", "mc.smelt", "h_native", 30,
            Map.of("item", "minecraft:raw_iron", "count", 1)));
    }
    @Test void cancellationAndPolicyFenceBeforeRecipeLookup() {
        var cancelled=job(); cancelled.cancel();
        assertEquals("interrupted",cancelled.tick(0,()->true).code());
        assertEquals("interrupted",job().tick(0,()->false).code());
        doReturn("not_in_claim").when(body).workRefusal();
        assertEquals("not_in_claim",job().tick(0,()->true).code());
        verify(runtime.server,never()).getRecipeManager();
    }
    @Test void emptyCargoCannotSmeltAndPortIsOptIn() {
        assertNull(body.recipes());
        assertEquals("missing_materials",job().tick(0,()->true).code());
        verify(runtime.server,never()).getRecipeManager();
    }
}
