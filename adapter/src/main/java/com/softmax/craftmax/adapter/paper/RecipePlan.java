package com.softmax.craftmax.adapter.paper;

import java.util.*;
import org.bukkit.Material;
import org.bukkit.inventory.*;

/** Detached all-or-nothing inventory arithmetic. Never touches an entity or tile. */
final class RecipePlan {
    record Plan(ItemStack[] slots, int produced, String refusal) {}
    private RecipePlan() {}

    static List<RecipeChoice> ingredients(Recipe recipe) {
        List<RecipeChoice> out = new ArrayList<>();
        if (recipe instanceof ShapedRecipe shaped) {
            Map<Character,RecipeChoice> choices = shaped.getChoiceMap();
            for (String row : shaped.getShape()) for (char c : row.toCharArray()) {
                RecipeChoice choice = choices.get(c);
                if (choice != null) out.add(choice);
            }
        } else if (recipe instanceof ShapelessRecipe shapeless) out.addAll(shapeless.getChoiceList());
        else if (recipe instanceof StonecuttingRecipe stone) out.add(stone.getInputChoice());
        else if (recipe instanceof CookingRecipe<?> cooking) out.add(cooking.getInputChoice());
        return out;
    }
    static boolean table(Recipe recipe) {
        if (recipe instanceof ShapedRecipe s) return s.getShape().length > 2 || Arrays.stream(s.getShape()).anyMatch(row -> row.length() > 2);
        return recipe instanceof ShapelessRecipe s && s.getChoiceList().size() > 4;
    }
    static Plan craft(ItemStack[] before, Recipe recipe, int requested) {
        ItemStack result = recipe.getResult();
        int times = (requested + result.getAmount() - 1) / result.getAmount();
        return plan(before, ingredients(recipe), times, result, times * result.getAmount(), 0);
    }
    static Plan smelt(ItemStack[] before, CookingRecipe<?> recipe, Material input, int count) {
        // The request names an input, not a recipe tag: never substitute another
        // matching material (e.g. birch logs for requested oak charcoal input).
        // Coal and charcoal have the same eight-item capacity in all three stations.
        // Deliberately no lava/container fuels or implicit gathering/refuelling.
        return plan(before, List.of(new RecipeChoice.MaterialChoice(input)), count, recipe.getResult(), count * recipe.getResult().getAmount(), (count + 7) / 8);
    }
    private static Plan plan(ItemStack[] before, List<RecipeChoice> choices, int times, ItemStack result, int produced, int fuel) {
        if (choices.isEmpty() || choices.size() > 9 || times < 1 || times > 64 || produced > 4096)
            return new Plan(null, 0, "missing_materials");
        ItemStack[] next = HelperInventory.cloneSlots(before);
        int[] used = allocate(before, choices, times);
        if (used == null) return new Plan(null, 0, "missing_materials");
        for (int i = 0; i < next.length; i++) if (used[i] > 0) {
            next[i].setAmount(next[i].getAmount() - used[i]);
            next[i] = HelperInventory.copy(next[i]);
        }
        for (int i = 0; i < next.length && fuel > 0; i++) {
            ItemStack s = next[i];
            if (HelperInventory.empty(s) || s.hasItemMeta() || (s.getType() != Material.COAL && s.getType() != Material.CHARCOAL)) continue;
            int n = Math.min(fuel, s.getAmount()); fuel -= n;
            s.setAmount(s.getAmount() - n); next[i] = HelperInventory.copy(s);
        }
        if (fuel != 0) return new Plan(null, 0, "missing_materials");
        // Return buckets/bottles/etc. too; output capacity includes every remainder.
        for (int i = 0; i < before.length; i++) if (used[i] > 0) {
            Material remainder = before[i].getType().getCraftingRemainingItem();
            if (remainder != null && HelperInventory.receive(next, new ItemStack(remainder), used[i]) != used[i])
                return new Plan(null, 0, "inventory_full");
        }
        if (HelperInventory.receive(next, result, produced) != produced) return new Plan(null, 0, "inventory_full");
        return new Plan(next, produced, null);
    }
    /** Small integral max-flow avoids greedy tag-choice starvation (e.g. oak + any planks). */
    static int[] allocate(ItemStack[] slots, List<RecipeChoice> choices, int times) {
        int n = choices.size(), m = slots.length, sink = n + m + 1, size = sink + 1;
        int[][] residual = new int[size][size];
        for (int i = 0; i < n; i++) {
            residual[0][1+i] = times;
            for (int j = 0; j < m; j++) {
                ItemStack s = slots[j];
                if (!HelperInventory.empty(s) && !s.hasItemMeta() && choices.get(i).test(s)) residual[1+i][1+n+j] = n * times;
            }
        }
        for (int j = 0; j < m; j++) residual[1+n+j][sink] = HelperInventory.empty(slots[j]) ? 0 : slots[j].getAmount();
        int flow = 0;
        while (true) {
            int[] parent = new int[size]; Arrays.fill(parent, -1); parent[0] = 0;
            ArrayDeque<Integer> queue = new ArrayDeque<>(); queue.add(0);
            while (!queue.isEmpty() && parent[sink] < 0) {
                int u = queue.remove();
                for (int v = 1; v < size; v++) if (parent[v] < 0 && residual[u][v] > 0) { parent[v] = u; queue.add(v); }
            }
            if (parent[sink] < 0) break;
            int amount = Integer.MAX_VALUE;
            for (int v = sink; v != 0; v = parent[v]) amount = Math.min(amount, residual[parent[v]][v]);
            for (int v = sink; v != 0; v = parent[v]) { residual[parent[v]][v] -= amount; residual[v][parent[v]] += amount; }
            flow += amount;
        }
        if (flow != n * times) return null;
        int[] used = new int[m];
        for (int j = 0; j < m; j++) used[j] = residual[sink][1+n+j];
        return used;
    }
}
