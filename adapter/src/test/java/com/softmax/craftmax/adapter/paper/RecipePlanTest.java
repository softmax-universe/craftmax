package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.bukkit.Material;
import org.bukkit.inventory.*;
import org.junit.jupiter.api.Test;

class RecipePlanTest {
    final Material oak = mock(Material.class), birch = mock(Material.class), output = mock(Material.class);
    ItemStack stack(Material type, int amount) {
        ItemStack s = mock(ItemStack.class);
        int[] count = {amount};
        when(s.getType()).thenReturn(type); when(s.getAmount()).thenAnswer(i -> count[0]);
        when(s.getMaxStackSize()).thenReturn(64);
        doAnswer(i -> { count[0] = i.getArgument(0); return null; }).when(s).setAmount(anyInt());
        when(s.clone()).thenAnswer(i -> stack(type,count[0]));
        when(s.isSimilar(any())).thenAnswer(i -> ((ItemStack)i.getArgument(0)).getType() == type);
        return s;
    }
    RecipeChoice choice(Material... types) {
        RecipeChoice c = mock(RecipeChoice.class);
        when(c.test(any())).thenAnswer(i -> Arrays.asList(types).contains(((ItemStack)i.getArgument(0)).getType()));
        return c;
    }
    ShapelessRecipe recipe(int amount, RecipeChoice... choices) {
        ShapelessRecipe r = mock(ShapelessRecipe.class);
        ItemStack result = stack(output,amount);
        when(r.getResult()).thenReturn(result); when(r.getChoiceList()).thenReturn(List.of(choices)); return r;
    }
    @Test void overlappingChoicesUseCompleteMatchingRatherThanGreedy() {
        ItemStack[] before = {stack(oak,1),stack(birch,1),null};
        RecipePlan.Plan p = RecipePlan.craft(before,recipe(1,choice(oak,birch),choice(oak)),1);
        assertNull(p.refusal()); assertEquals(1,p.produced()); assertEquals(output,p.slots()[0].getType());
        assertNull(p.slots()[1]); assertEquals(1,before[0].getAmount()); assertEquals(1,before[1].getAmount());
    }
    @Test void countIsRequestedOutputRoundedUpToWholeRecipeExecutions() {
        ItemStack[] before = {stack(oak,3),null};
        RecipePlan.Plan p = RecipePlan.craft(before,recipe(4,choice(oak)),5);
        assertNull(p.refusal()); assertEquals(8,p.produced()); assertEquals(1,p.slots()[0].getAmount()); assertEquals(8,p.slots()[1].getAmount());
    }
    @Test void missingMaterialsNeverMutatesTheSource() {
        ItemStack[] before = {stack(oak,1)};
        assertEquals("missing_materials",RecipePlan.craft(before,recipe(1,choice(oak),choice(oak)),1).refusal());
        assertEquals(1,before[0].getAmount());
    }
    @Test void fullRefusalIsAtomicAndConsumedSlotCanBeReused() {
        ItemStack[] before = {stack(oak,2)};
        assertEquals("inventory_full",RecipePlan.craft(before,recipe(4,choice(oak)),1).refusal()); assertEquals(2,before[0].getAmount());
        RecipePlan.Plan p = RecipePlan.craft(new ItemStack[]{stack(oak,1)},recipe(4,choice(oak)),1);
        assertNull(p.refusal()); assertEquals(4,p.slots()[0].getAmount());
    }
    @Test void namedOrComponentBearingIngredientsAreNotSilentlyDestroyed() {
        ItemStack custom = stack(oak,64); when(custom.hasItemMeta()).thenReturn(true);
        assertEquals("missing_materials",RecipePlan.craft(new ItemStack[]{custom,null},recipe(4,choice(oak)),1).refusal());
    }
    @Test void shapeDimensionsAndShapelessSlotsDecideWorkstation() {
        ShapedRecipe shaped = mock(ShapedRecipe.class); when(shaped.getShape()).thenReturn(new String[]{"AA","AA"}); assertFalse(RecipePlan.table(shaped));
        when(shaped.getShape()).thenReturn(new String[]{"AAA"}); assertTrue(RecipePlan.table(shaped));
        when(shaped.getShape()).thenReturn(new String[]{"A","A","A"}); assertTrue(RecipePlan.table(shaped));
        assertTrue(RecipePlan.table(recipe(1,choice(oak),choice(oak),choice(oak),choice(oak),choice(oak))));
    }
    @Test void smeltConsumesOnlyTheNamedInputEvenWhenRecipeAcceptsOtherMaterials() {
        when(oak.isItem()).thenReturn(true);
        CookingRecipe<?> r = mock(FurnaceRecipe.class);
        ItemStack result = stack(output,1); RecipeChoice input = choice(oak,birch);
        when(r.getResult()).thenReturn(result);
        when(r.getInputChoice()).thenReturn(input);
        try (var helper = mockStatic(HelperInventory.class, CALLS_REAL_METHODS)) {
            helper.when(() -> HelperInventory.empty(any())).thenAnswer(i -> { ItemStack s = i.getArgument(0); return s == null || s.getAmount() <= 0; });
            ItemStack[] absent = {stack(birch,1),stack(Material.COAL,1),null};
            assertEquals("missing_materials",RecipePlan.smelt(absent,r,oak,1).refusal());
            assertEquals(1,absent[0].getAmount()); assertEquals(1,absent[1].getAmount());
            ItemStack[] mixed = {stack(birch,2),stack(oak,1),stack(Material.COAL,1),null};
            RecipePlan.Plan plan = RecipePlan.smelt(mixed,r,oak,1);
            assertNull(plan.refusal()); assertEquals(1,plan.produced());
            assertEquals(birch,plan.slots()[0].getType()); assertEquals(2,plan.slots()[0].getAmount());
            assertEquals(1,mixed[1].getAmount()); assertEquals(1,mixed[2].getAmount());
            assertEquals("missing_materials",RecipePlan.smelt(mixed,r,oak,2).refusal());
        }
    }
    @Test void smeltRequiresEnoughCarriedFuelAsWellAsInput() {
        when(oak.isItem()).thenReturn(true);
        CookingRecipe<?> r = mock(FurnaceRecipe.class); ItemStack result = stack(output,1); RecipeChoice input = choice(oak);
        when(r.getResult()).thenReturn(result); when(r.getInputChoice()).thenReturn(input);
        ItemStack[] before = {stack(oak,1),null};
        assertEquals("missing_materials",RecipePlan.smelt(before,r,oak,1).refusal()); assertEquals(1,before[0].getAmount());
        // Material.COAL.isAir() needs a running Paper registry; only that low-level
        // emptiness read is replaced here. All fuel and slot arithmetic is real.
        try (var helper = mockStatic(HelperInventory.class, CALLS_REAL_METHODS)) {
            helper.when(() -> HelperInventory.empty(any())).thenAnswer(i -> { ItemStack s = i.getArgument(0); return s == null || s.getAmount() <= 0; });
            RecipePlan.Plan p = RecipePlan.smelt(new ItemStack[]{stack(oak,9),stack(Material.COAL,2),null},r,oak,9);
            assertNull(p.refusal()); assertEquals(9,p.produced()); assertNull(p.slots()[1]);
            assertEquals("missing_materials",RecipePlan.smelt(new ItemStack[]{stack(oak,9),stack(Material.COAL,1),null},r,oak,9).refusal());
        }
    }
}
