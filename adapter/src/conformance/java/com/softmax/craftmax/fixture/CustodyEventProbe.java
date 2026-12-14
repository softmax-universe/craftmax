package com.softmax.craftmax.fixture;

import java.lang.reflect.Modifier;
import java.nio.file.Path;
import java.nio.file.Files;
import java.util.*;
import java.util.jar.JarFile;
import org.bukkit.*;
import org.bukkit.block.Chest;
import org.bukkit.entity.IronGolem;
import org.bukkit.event.*;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.RegisteredListener;

/**
 * Opt-in disposable negative qualification probe. Cancelling every API event
 * cannot protect native setters. This probe must NEVER qualify a custody grant.
 * Run only on the owned demo world, with -Dcraftmax.custody.eventProbe=true.
 */
final class CustodyEventProbe {
    private final ProtectionFixture plugin;
    private final Listener listener = new Listener() {};
    private final Map<String, Integer> observed = new TreeMap<>();
    private final Set<HandlerList> handlers = Collections.newSetFromMap(new IdentityHashMap<>());
    private boolean active;
    private final boolean nativeProbe = Boolean.getBoolean("craftmax.custody.nativeProbe");
    private int eventClasses;

    private CustodyEventProbe(ProtectionFixture plugin) { this.plugin = plugin; }

    static void schedule(ProtectionFixture plugin) {
        if (!Boolean.getBoolean("craftmax.custody.eventProbe")) return;
        // Delayed only for startup, not a soak/continuity qualification window.
        plugin.getServer().getScheduler().runTaskLater(plugin, () -> new CustodyEventProbe(plugin).run(), 100L);
    }

    private void install() throws Exception {
        Path api = Path.of(Event.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        try (JarFile jar = new JarFile(api.toFile())) {
            for (String entry : jar.stream().map(e -> e.getName()).sorted().toList()) {
                if (!entry.endsWith(".class") || entry.contains("$") || !entry.contains("/event/")) continue;
                Class<?> type = Class.forName(entry.substring(0, entry.length() - 6).replace('/', '.'), false, Event.class.getClassLoader());
                if (!Event.class.isAssignableFrom(type) || Modifier.isAbstract(type.getModifiers())) continue;
                var method = type.getMethod("getHandlerList");
                HandlerList list = (HandlerList) method.invoke(null);
                eventClasses++;
                if (!handlers.add(list)) continue;
                list.register(new RegisteredListener(listener, (unused, event) -> {
                    if (!active) return;
                    observed.merge(event.getClass().getName(), 1, Integer::sum);
                    if (event instanceof Cancellable cancellable) cancellable.setCancelled(true);
                }, EventPriority.HIGHEST, plugin, false));
            }
        }
        if (eventClasses == 0) throw new IllegalStateException("no API event classes registered");
    }

    private void run() {
        IronGolem body = null;
        boolean touched = false, complete = false;
        var world = plugin.getServer().getWorlds().getFirst();
        var left = world.getBlockAt(1000, 80, 1000);
        var right = left.getRelative(1, 0, 0);
        try {
            // Require the runner's fresh owned directory, not just a JVM flag.
            Path root = Path.of(System.getProperty("craftmax.custody.eventProbeRoot", "")).toRealPath();
            require(world.getWorldFolder().toPath().toRealPath().getParent().equals(root), "wrong probe world root");
            require(Files.readString(root.resolve(".custody-event-probe")).equals("disposable-event-probe\n"), "missing disposable marker");
            if (Boolean.getBoolean("craftmax.custody.ordinaryItemProbe")) {
                require(nativeProbe, "ordinary diagnostic requires native monitor");
                Class<?> diagnostic=Class.forName("com.softmax.craftmax.custody.NativeOrdinaryItemProbe",true,null);
                Object observation=diagnostic.getMethod("inspect",ClassLoader.class).invoke(null,plugin.getClass().getClassLoader());
                plugin.getLogger().info("CUSTODY_ORDINARY_ITEM_PROBE "+observation);
                return;
            }
            require(left.getType().isAir() && right.getType().isAir(), "probe cells must be empty");
            install();
            touched = true;
            left.setBlockData(Bukkit.createBlockData("minecraft:chest[facing=north,type=left]"), false);
            right.setBlockData(Bukkit.createBlockData("minecraft:chest[facing=north,type=right]"), false);
            ((Chest) left.getState()).getBlockInventory().setItem(0, new ItemStack(Material.STONE, 7));
            ((Chest) right.getState()).getBlockInventory().setItem(0, new ItemStack(Material.GLASS, 5));
            Inventory combined = ((Chest) left.getState()).getInventory();
            require(combined.getHolder() instanceof org.bukkit.block.DoubleChest, "double chest required");
            require(combined.getSize() == 54, "both chest halves must be present");
            // Positive listener control: prove registration/cancellation works,
            // so empty native-write observations cannot be a dead probe.
            var control = new org.bukkit.event.inventory.InventoryMoveItemEvent(
                ((Chest) left.getState()).getBlockInventory(), new ItemStack(Material.STONE),
                ((Chest) right.getState()).getBlockInventory(), true);
            active = true;
            try { Bukkit.getPluginManager().callEvent(control); }
            finally { active = false; }
            require(control.isCancelled(), "listener cancellation control failed");
            require(observed.getOrDefault(control.getClass().getName(), 0) == 1, "listener dispatch control failed");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE control=InventoryMoveItemEvent cancelled=true observed=1");
            if (nativeProbe) {
                nativeBind("bindBlock", left); nativeBind("bindBlock", right);
                nativeBind("bindIdentity", nativeInventory(((Chest) left.getState()).getBlockInventory()));
                nativeBind("bindIdentity", nativeInventory(((Chest) right.getState()).getBlockInventory()));
                nativeCall("arm");
                ((Chest) left.getState()).getInventory(); ((Chest) right.getState()).getInventory();
                nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-unrelated=detached-chest-snapshots " + nativeCall("result"));
                nativeCall("disarm");
                nativeCall("arm");
                world.getBlockAt(1010, 80, 1000).setType(Material.AIR, false);
                nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-unrelated=other-world-cell " + nativeCall("result"));
                nativeCall("disarm");
            }
            replacement(combined, false, left, right);
            combined = ((Chest) left.getState()).getInventory();
            replacement(combined, true, left, right);

            body = world.spawn(new Location(world, 1005.5, 80, 1000.5), IronGolem.class);
            body.setAI(false);
            body.getEquipment().setItemInMainHand(new ItemStack(Material.STONE, 7));
            IronGolem target = body;
            Object handle = body.getClass().getMethod("getHandle").invoke(body);
            Object oldHand = handle.getClass().getMethod("getMainHandItem").invoke(handle);
            if (nativeProbe) {
                Class<?> living = Class.forName("net.minecraft.world.entity.LivingEntity", true, handle.getClass().getClassLoader());
                var equipmentField = living.getDeclaredField("equipment"); equipmentField.setAccessible(true);
                nativeBind("bindIdentity", equipmentField.get(handle));
                Object unrelated = equipmentField.getType().getConstructor().newInstance();
                nativeCall("arm"); unrelated.getClass().getMethod("clear").invoke(unrelated); nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-unrelated=other-equipment " + nativeCall("result"));
                nativeCall("disarm");
            }
            attempt("equipment-identical", () -> target.getEquipment().setItemInMainHand(new ItemStack(Material.STONE, 7)));
            require(body.getEquipment().getItemInMainHand().equals(new ItemStack(Material.STONE, 7)), "equipment contents changed");
            require(oldHand != handle.getClass().getMethod("getMainHandItem").invoke(handle), "equipment native identity unchanged");
            NamespacedKey key = new NamespacedKey(plugin, "custody_probe");
            var pdc = body.getPersistentDataContainer();
            pdc.set(key, PersistentDataType.BYTE_ARRAY, new byte[]{1, 2, 3});
            var tags = (Map<?, ?>) pdc.getClass().getMethod("getRaw").invoke(pdc);
            Object oldTag = tags.get(key.toString());
            if (nativeProbe) nativeBind("bindPdc", pdc);
            attempt("pdc-identical", () -> pdc.set(key, PersistentDataType.BYTE_ARRAY, new byte[]{1, 2, 3}));
            require(Arrays.equals(pdc.get(key, PersistentDataType.BYTE_ARRAY), new byte[]{1, 2, 3}), "PDC contents changed");
            require(oldTag != null && oldTag != tags.get(key.toString()), "PDC native tag identity unchanged");
            attempt("pdc-remove", () -> pdc.remove(key));
            require(!pdc.has(key), "PDC remove was denied");
            var source = body.getEquipment().getItemInMainHand().getItemMeta().getPersistentDataContainer();
            source.set(key, PersistentDataType.BYTE_ARRAY, new byte[]{4, 5});
            attempt("pdc-copyTo", () -> source.copyTo(pdc, true));
            require(Arrays.equals(pdc.get(key, PersistentDataType.BYTE_ARRAY), new byte[]{4, 5}), "PDC copy was denied");
            if (nativeProbe) {
                var unrelated = body.getEquipment().getItemInMainHand().getItemMeta().getPersistentDataContainer();
                nativeCall("arm");
                unrelated.set(key, PersistentDataType.BYTE_ARRAY, new byte[]{7, 8});
                pdc.copyTo(unrelated, true); // source read must not revoke source custody
                nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-unrelated=other-pdc-and-copy-source " + nativeCall("result"));
                nativeCall("disarm");
                nativeCall("arm");
                Class.forName("com.softmax.craftmax.custody.NativeProbeSupport", true, null)
                    .getMethod("helper", Class.class, Class.class, Runnable.class)
                    .invoke(null, CustodyEventProbe.class, pdc.getClass(),
                        (Runnable) () -> nativePdcCommit(pdc, key, new byte[]{4, 5}));
                nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-helper=exact-pdc-commit " + nativeCall("result"));
                nativeCall("disarm");
                // The test-only native PDC graph binder now watches retained
                // backing aliases; production custody still remains unqualified.
                nativeCall("arm");
                Object tag = tags.get(key.toString());
                byte[] alias = (byte[]) tag.getClass().getMethod("getAsByteArray").invoke(tag);
                byte original = alias[0];
                alias[0] = (byte) (original + 1);
                nativeCall("requireLost"); // synchronous, before ABA restoration
                alias[0] = original;
                require(Arrays.equals(pdc.get(key, PersistentDataType.BYTE_ARRAY), new byte[]{4, 5}), "ABA did not restore values");
                nativeCall("requireLost");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=retained-pdc-byte-array-ABA " + nativeCall("result"));
                nativeCall("disarm");
                nativeGraphChecks(pdc, key);
                CustodyPdcStringProbe.run(plugin,pdc,Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyEmptyComponentProbe.run(plugin,handle.getClass().getMethod("getMainHandItem").invoke(handle),Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyResourceLocationProbe.run(plugin,handle.getClass().getClassLoader(),Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyItemNameProbe.run(plugin,handle.getClass().getMethod("getMainHandItem").invoke(handle),Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyEnchantmentsProbe.run(plugin,handle.getClass().getMethod("getMainHandItem").invoke(handle),Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                if(!Boolean.getBoolean("craftmax.custody.skipRarityProbe"))
                    CustodyRarityProbe.run(plugin,handle.getClass().getClassLoader(),Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                nativeItemStorageChecks(handle.getClass().getMethod("getMainHandItem").invoke(handle));
                nativeStaticInterpretationChecks(handle.getClass().getClassLoader());
                nativePaletteStorageChecks(left);
                nativePdcOwnerChecks(body);
                nativeBlockEntityChecks(left,right);
                var lifecycle = (List<?>) Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
                    .getMethod("instructionLifecycle",Object.class,Class.class,Class.class,Runnable.class,Runnable.class)
                    .invoke(null,body,CustodyEventProbe.class,pdc.getClass(),
                        (Runnable) ()->nativePdcCommit(pdc,key,new byte[]{4,5}),
                        (Runnable) ()->pdc.set(key,PersistentDataType.BYTE_ARRAY,new byte[]{4,5}));
                require(Arrays.equals(pdc.get(key,PersistentDataType.BYTE_ARRAY),new byte[]{4,5}),"lifecycle changed PDC content");
                for(Object observation:lifecycle)
                    plugin.getLogger().info("CUSTODY_EVENT_PROBE native-instruction="+observation);
                CustodyEntityRegistrationProbe.run(plugin,body,Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyContainerListProbe.run(plugin,world,Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyBarrelTerminalProbe.run(plugin,world,Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                CustodyEquipmentWriterProbe.run(plugin,world,Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null));
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-transformed=" + nativeCall("transformed"));
            }
            complete = true;
        } catch (Throwable failure) {
            plugin.getLogger().log(java.util.logging.Level.SEVERE, "CUSTODY_EVENT_PROBE FAIL", failure);
        } finally {
            active = false;
            if (nativeProbe) nativeCall("disarm");
            for (HandlerList list : handlers) list.unregister(listener);
            if (body != null) body.remove();
            if (touched) {
                left.setType(Material.AIR, false);
                right.setType(Material.AIR, false);
            }
        }
        if (complete) plugin.getLogger().info("CUSTODY_EVENT_PROBE PASS negative-qualification eventClasses=" + eventClasses
            + " handlerLists=" + handlers.size() + " server=" + Bukkit.getVersion()
            + " productionGrants=false");
    }

    private void replacement(Inventory combined, boolean otherHalf, org.bukkit.block.Block left,
                             org.bukkit.block.Block right) throws Exception {
        var doubleChest = (org.bukkit.block.DoubleChest) combined.getHolder();
        var holder = (org.bukkit.block.Container) (otherHalf ? doubleChest.getRightSide() : doubleChest.getLeftSide());
        var block = holder.getBlock();
        Object before = nativeInventory(((Chest) block.getState()).getBlockInventory());
        ItemStack[] contents = Arrays.stream(combined.getStorageContents()).map(i -> i == null ? null : i.clone()).toArray(ItemStack[]::new);
        var leftData = left.getBlockData().clone();
        var rightData = right.getBlockData().clone();
        attempt(otherHalf ? "fixture-replace-right" : "fixture-replace-left",
            arm -> plugin.replaceInventory(combined, otherHalf, arm));
        Object after = nativeInventory(((Chest) block.getState()).getBlockInventory());
        require(before != after, "fixture did not replace native inventory identity");
        require(leftData.equals(left.getBlockData()) && rightData.equals(right.getBlockData()), "block data not identical");
        require(Arrays.equals(contents, ((Chest) left.getState()).getInventory().getStorageContents()), "inventory contents not identical");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE identity-replaced=" + (otherHalf ? "right" : "left") + " contents-identical=true");
    }

    private Object nativeInventory(Inventory inventory) throws Exception {
        return inventory.getClass().getMethod("getInventory").invoke(inventory);
    }

    private void attempt(String name, Runnable write) {
        attempt(name, arm -> { arm.run(); write.run(); });
    }

    private void attempt(String name, java.util.function.Consumer<Runnable> write) {
        observed.clear();
        int[] arms = {0};
        Runnable arm = () -> {
            require(++arms[0] == 1, "duplicate write-boundary arm");
            if (nativeProbe) {
                nativeCall("arm");
                nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-grant=" + name + " " + nativeCall("result"));
            }
        };
        active = true;
        try { write.accept(arm); }
        finally { active = false; }
        require(arms[0] == 1, "missing write-boundary arm");
        if (nativeProbe) {
            nativeCall("requireLost");
            if (name.startsWith("fixture-replace-"))
                require(nativeCall("result").toString().contains("reason=foreign write at org/bukkit/craftbukkit/block/CraftBlock.setType("),
                    "replacement loss must be attributed to actual setType, not snapshot load: " + nativeCall("result"));
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-revoked=" + name + " " + nativeCall("result"));
            nativeCall("disarm");
        }
        plugin.getLogger().info("CUSTODY_EVENT_PROBE operation=" + name + " events=" + observed);
        require(observed.isEmpty(), "expected the direct setter to bypass API events: " + name);
    }

    @SuppressWarnings("unchecked")
    private void nativeGraphChecks(org.bukkit.persistence.PersistentDataContainer pdc, NamespacedKey key) throws Exception {
        ClassLoader loader = pdc.getClass().getClassLoader();
        Class<?> tagType = Class.forName("net.minecraft.nbt.Tag", true, loader);
        Class<?> compoundType = Class.forName("net.minecraft.nbt.CompoundTag", true, loader);
        Class<?> listType = Class.forName("net.minecraft.nbt.ListTag", true, loader);
        Map<String,Object> raw = (Map<String,Object>)pdc.getClass().getMethod("getRaw").invoke(pdc);
        Object compound = compoundType.getConstructor().newInstance();
        int[] ints = {7,8}; long[] longs = {9,10}; byte[] bytes = {11,12};
        Object intTag = Class.forName("net.minecraft.nbt.IntArrayTag", true, loader).getConstructor(int[].class).newInstance((Object)ints);
        Object longTag = Class.forName("net.minecraft.nbt.LongArrayTag", true, loader).getConstructor(long[].class).newInstance((Object)longs);
        Object byteTag = Class.forName("net.minecraft.nbt.ByteArrayTag", true, loader).getConstructor(byte[].class).newInstance((Object)bytes);
        compoundType.getMethod("put", String.class, tagType).invoke(compound, "ints", intTag);
        compoundType.getMethod("put", String.class, tagType).invoke(compound, "longs", longTag);
        compoundType.getMethod("put", String.class, tagType).invoke(compound, "bytes", byteTag);
        Object list = listType.getConstructor(List.class).newInstance(new ArrayList<>(List.of(compound)));
        // Publish a fully prebuilt nested tag graph via an actual JDK map call.
        // No rebinding call follows: post-write closure must find all descendants.
        raw.put(key + "_nested", list);
        nativeCall("arm");
        ints[0] = ints[0];
        nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=nested-int-array-identical " + nativeCall("result"));
        nativeCall("disarm");
        nativeCall("arm");
        longs[0] = longs[0];
        nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=nested-long-array-identical " + nativeCall("result"));
        nativeCall("disarm");
        var tagsField = compoundType.getDeclaredField("tags"); tagsField.setAccessible(true);
        Object nestedMap = tagsField.get(compound);
        for (String fieldName : List.of("key", "value")) {
            var field = nestedMap.getClass().getDeclaredField(fieldName); field.setAccessible(true);
            Object[] backing = (Object[]) field.get(nestedMap);
            nativeCall("arm");
            backing[0] = backing[0];
            nativeCall("requireLost");
            require(nativeCall("result").toString().contains("CustodyEventProbe.nativeGraphChecks("), "wrong native backing-array loss attribution");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=fastutil-" + fieldName + "-backing-array-identical " + nativeCall("result"));
            nativeCall("disarm");
        }
        // Replacement must not discard the old graph's identity bindings.
        raw.remove(key + "_nested");
        nativeCall("arm");
        bytes[0] = bytes[0];
        nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=removed-old-nested-byte-array " + nativeCall("result"));
        nativeCall("disarm");
        // Retained list aliases are still native storage after root removal.
        var listField = listType.getDeclaredField("list"); listField.setAccessible(true);
        ListIterator<Object> listIterator = ((List<Object>)listField.get(list)).listIterator();
        listIterator.next(); nativeCall("arm");
        listIterator.set(compound); nativeCall("requireLost");
        require(nativeCall("result").toString().contains("call:java/util/ListIterator.set"), "wrong list iterator loss attribution");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=retained-list-iterator-identical " + nativeCall("result"));
        nativeCall("disarm");
        // A retained method reference executes in a JVM hidden lambda class,
        // not an ordinary transformed caller. Its bootstrap target must be
        // redirected to an instrumented bridge BEFORE the lease is acquired.
        raw.put(key + "_reference", byteTag);
        java.util.function.BiFunction<String,Object,Object> putReference = raw::put;
        nativeCall("arm"); putReference.apply(key + "_reference", byteTag); nativeCall("requireLost");
        require(nativeCall("result").toString().contains("$craftmax$custody$indirect$"), "method reference bypassed its visible bridge");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=retained-pdc-map-reference-identical " + nativeCall("result"));
        nativeCall("disarm");
        Object currentTag = raw.get(key + "_reference");
        nativeCall("arm");
        Map.class.getMethod("put", Object.class, Object.class).invoke(raw, key + "_reference", currentTag);
        nativeCall("requireLost");
        require(nativeCall("result").toString().contains("call:java/lang/reflect/Method.invoke"), "reflection bypassed destination fence");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=reflected-pdc-map-identical " + nativeCall("result"));
        nativeCall("disarm");
        raw.put(key + "_iterator", byteTag);
        Iterator<Map.Entry<String,Object>> iterator = raw.entrySet().iterator();
        while (iterator.hasNext()) if (iterator.next().getKey().equals(key + "_iterator")) break;
        nativeCall("arm"); iterator.remove(); nativeCall("requireLost");
        require(nativeCall("result").toString().contains("call:java/util/Iterator.remove"), "wrong map iterator loss attribution");
        require(!raw.containsKey(key + "_iterator"), "iterator did not remove target");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alias-fenced=raw-pdc-map-iterator-remove " + nativeCall("result"));
        nativeCall("disarm");
    }

    private static void nativePdcCommit(org.bukkit.persistence.PersistentDataContainer pdc,
                                        NamespacedKey key, byte[] value) {
        pdc.set(key, PersistentDataType.BYTE_ARRAY, value);
    }

    private void nativeItemStorageChecks(Object source) throws Exception {
        Class<?> support = Class.forName("com.softmax.craftmax.custody.NativeProbeSupport", true, null);
        Object item = support.getMethod("prepareItem", Object.class).invoke(null, source);
        var count = item.getClass().getDeclaredField("count"); count.setAccessible(true);
        int original = count.getInt(item);
        nativeCall("arm");
        count.setInt(item, original);
        nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-item=actual-empty-prototype-identical-count " + nativeCall("result"));
        nativeCall("disarm");
        nativeCall("arm");
        support.getMethod("itemHelper", Class.class, Object.class, Runnable.class).invoke(null,
            CustodyEventProbe.class, item, (Runnable) () -> nativeItemCommit(item, original + 1));
        nativeCall("requireHeld");
        require(count.getInt(item) == original + 1, "actual native helper did not write item count");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-item=actual-empty-prototype-helper-and-stale-denial " + nativeCall("result"));
        nativeCall("disarm");
    }

    private static void nativeItemCommit(Object item, int count) {
        try { item.getClass().getMethod("setCount", int.class).invoke(item, count); }
        catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }

    private void nativeStaticInterpretationChecks(ClassLoader loader) throws Exception {
        Class<?> language=Class.forName("net.minecraft.locale.Language",true,loader);
        Class<?> support=Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null);
        var acquire=support.getMethod("acquireLanguage",Class.class);
        var current=language.getMethod("getInstance");
        Object original=current.invoke(null);
        require(original!=null,"language instance absent");
        var active=language.getDeclaredField("instance"); active.setAccessible(true);
        acquire.invoke(null,language);
        require(current.invoke(null)==original,"language reader changed identity"); nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-static=actual-language-reader-held " + nativeCall("result"));
        nativeLanguageCommit(language,original); nativeCall("requireLost");
        require(current.invoke(null)==original,"equal language injection changed identity");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-static=actual-language-identical-inject-lost " + nativeCall("result"));
        nativeCall("disarm");
        acquire.invoke(null,language);
        active.set(null,original); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-static=actual-language-identical-reflection-lost " + nativeCall("result"));
        nativeCall("disarm");
        acquire.invoke(null,language);
        support.getMethod("languageHelper",Class.class,Class.class,Runnable.class).invoke(null,
            CustodyEventProbe.class,language,(Runnable) () -> nativeLanguageCommit(language,original));
        nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-static=actual-language-helper-cannot-borrow-lost " + nativeCall("result"));
        require(current.invoke(null)==original,"helper changed language identity");
        nativeCall("disarm");
        CustodyLanguageProbe.run(plugin,language,support);
    }
    private static void nativeLanguageCommit(Class<?> language,Object value) {
        try { language.getMethod("inject",language).invoke(null,value); }
        catch (ReflectiveOperationException failure) { throw new IllegalStateException(failure); }
    }

    private void nativePaletteStorageChecks(org.bukkit.block.Block block) throws Exception {
        Object level = block.getWorld().getClass().getMethod("getHandle").invoke(block.getWorld());
        Object chunk = level.getClass().getMethod("getChunk",int.class,int.class).invoke(level,block.getX() >> 4,block.getZ() >> 4);
        Object[] sections = (Object[]) chunk.getClass().getMethod("getSections").invoke(chunk);
        int sectionIndex = (int) chunk.getClass().getMethod("getSectionIndex",int.class).invoke(chunk,block.getY());
        Object section = sections[sectionIndex];
        Object palette = section.getClass().getField("states").get(section);
        Object data = palette.getClass().getField("data").get(palette);
        Object storage = data.getClass().getMethod("storage").invoke(data);
        long[] raw = (long[]) storage.getClass().getMethod("getRaw").invoke(storage);
        require(raw.length > 0,"real world palette must have nonzero bit storage");
        nativeBind("bindPalette",palette);
        nativeCall("arm");
        raw[0] = raw[0];
        nativeCall("requireLost");
        require(nativeCall("result").toString().contains("CustodyEventProbe.nativePaletteStorageChecks("),"wrong palette raw-array attribution");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-palette=actual-world-identical-raw-long stateEvidence=" + nativeCall("result"));
        nativeCall("disarm");

        Object originalState = palette.getClass().getMethod("get",int.class,int.class,int.class).invoke(palette,0,0,0);
        nativeCall("arm");
        Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("paletteHelper",Class.class,Object.class,Runnable.class)
            .invoke(null,CustodyEventProbe.class,palette,(Runnable) () -> nativePaletteCommit(palette,originalState));
        nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-palette=actual-world-helper-and-stale-denial stateEvidence=" + nativeCall("result"));
        nativeCall("disarm");

        // No root rebind after publication; both generations of aliases count.
        var backing = storage.getClass().getDeclaredField("data"); backing.setAccessible(true);
        long[] replacement = raw.clone(); backing.set(storage,replacement);
        nativeCall("arm"); raw[0] = raw[0]; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-palette=retained-old-world-long stateEvidence=" + nativeCall("result"));
        nativeCall("disarm");
        nativeCall("arm"); replacement[0] = replacement[0]; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-palette=published-world-long stateEvidence=" + nativeCall("result"));
        nativeCall("disarm");
        nativeHashPaletteChecks(palette);
        nativeSectionOwnerChecks(section);
        nativeChunkSectionChecks(chunk,sectionIndex);
        nativeChunkRegistrationChecks(chunk,sectionIndex);
    }

    private void nativeChunkSectionChecks(Object chunk, int sectionIndex) throws Exception {
        Class<?> access = chunk.getClass().getSuperclass();
        var sectionsField = access.getDeclaredField("sections"); sectionsField.setAccessible(true);
        var dirty = access.getDeclaredField("unsaved"); dirty.setAccessible(true);
        Object[] sections = (Object[])sectionsField.get(chunk); Object section = sections[sectionIndex];
        var count = section.getClass().getDeclaredField("nonEmptyBlockCount"); count.setAccessible(true);
        var loaded = chunk.getClass().getDeclaredField("loaded"); loaded.setAccessible(true);
        Class<?> support = Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null);
        var acquire = support.getMethod("acquireChunk",Object.class,int.class);
        acquire.invoke(null,chunk,sectionIndex);
        dirty.setBoolean(chunk,dirty.getBoolean(chunk)); nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-chunk=unrelated-dirty-flag " + nativeCall("result"));
        count.setShort(section,count.getShort(section)); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-chunk=authoritative-identical-count " + nativeCall("result"));
        nativeCall("disarm");

        acquire.invoke(null,chunk,sectionIndex);
        sectionsField.set(chunk,sections); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-chunk=identical-sections-edge " + nativeCall("result"));
        nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex);
        sections[sectionIndex]=sections[sectionIndex]; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-chunk=identical-section-array-entry " + nativeCall("result"));
        nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex);
        loaded.setBoolean(chunk,loaded.getBoolean(chunk)); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-chunk=identical-loaded-lifecycle-edge " + nativeCall("result"));
        nativeCall("disarm");

        acquire.invoke(null,chunk,sectionIndex);
        short original = count.getShort(section);
        support.getMethod("chunkCountHelper",Class.class,Runnable.class).invoke(null,CustodyEventProbe.class,
            (Runnable) () -> nativeChunkCountCommit(section,count,original));
        nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-chunk=helper-count-and-stale-denial " + nativeCall("result"));
        nativeCall("disarm");
    }

    private void nativeChunkRegistrationChecks(Object chunk, int sectionIndex) throws Exception {
        var levelField = chunk.getClass().getDeclaredField("level"); levelField.setAccessible(true);
        Object world = levelField.get(chunk);
        var sourceField = world.getClass().getDeclaredField("chunkSource"); sourceField.setAccessible(true);
        Object source = sourceField.get(world);
        var registryField = source.getClass().getDeclaredField("fullChunks"); registryField.setAccessible(true);
        Object registry = registryField.get(source);
        var tableField = registry.getClass().getDeclaredField("table"); tableField.setAccessible(true);
        Object[] table = (Object[])tableField.get(registry);
        var holderField = chunk.getClass().getDeclaredField("chunkAndHolder"); holderField.setAccessible(true);
        Object holder = holderField.get(chunk);
        var current = holder.getClass().getDeclaredField("currentChunk"); current.setAccessible(true);
        var unload = holder.getClass().getDeclaredField("unloaded"); unload.setAccessible(true);
        var status = holder.getClass().getDeclaredField("currentFullChunkStatus"); status.setAccessible(true);
        var dirty = chunk.getClass().getSuperclass().getDeclaredField("unsaved"); dirty.setAccessible(true);
        var access = chunk.getClass().getSuperclass();
        var x = access.getDeclaredField("locX"); var z = access.getDeclaredField("locZ"); x.setAccessible(true); z.setAccessible(true);
        long key = (x.getInt(chunk)&0xffffffffL) | ((z.getInt(chunk)&0xffffffffL)<<32);
        var acquire = Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("acquireRegisteredChunk",Object.class,int.class);
        acquire.invoke(null,chunk,sectionIndex);
        dirty.setBoolean(chunk,dirty.getBoolean(chunk)); nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=unrelated-dirty-flag " + nativeCall("result"));
        current.set(holder,chunk); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=identical-holder-chunk " + nativeCall("result")); nativeCall("disarm");
        for (var field : List.of(unload,status)) {
            acquire.invoke(null,chunk,sectionIndex); field.set(holder,field.get(holder)); nativeCall("requireLost");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=identical-"+field.getName()+" " + nativeCall("result")); nativeCall("disarm");
        }
        acquire.invoke(null,chunk,sectionIndex); sourceField.set(world,source); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=identical-world-cache " + nativeCall("result")); nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex); tableField.set(registry,table); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=identical-registry-table " + nativeCall("result")); nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex); table[0]=table[0]; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=identical-bucket " + nativeCall("result")); nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex);
        // The actual pinned implementation writes value through a VarHandle even
        // when put publishes the exact same registered native chunk identity.
        registry.getClass().getMethod("put",long.class,Object.class).invoke(registry,key,chunk); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-registration=identical-native-map-put " + nativeCall("result")); nativeCall("disarm");
        for (String name : List.of("lastChunkCompletion","chunkCompletions","currentGenStatus")) {
            var field=holder.getClass().getDeclaredField(name); field.setAccessible(true);
            acquire.invoke(null,chunk,sectionIndex); field.set(holder,field.get(holder)); nativeCall("requireLost");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-completion=identical-"+name+" " + nativeCall("result")); nativeCall("disarm");
        }
        var completionsField=holder.getClass().getDeclaredField("chunkCompletions"); completionsField.setAccessible(true);
        Object[] completions=(Object[])completionsField.get(holder);
        acquire.invoke(null,chunk,sectionIndex); completions[0]=completions[0]; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-completion=identical-completion-entry " + nativeCall("result")); nativeCall("disarm");
        var statusesField=holder.getClass().getDeclaredField("ALL_STATUSES"); statusesField.setAccessible(true);
        Object[] statuses=(Object[])statusesField.get(null);
        acquire.invoke(null,chunk,sectionIndex); statuses[0]=statuses[0]; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-completion=identical-status-entry " + nativeCall("result")); nativeCall("disarm");
        var index=statuses[0].getClass().getDeclaredField("index"); index.setAccessible(true);
        acquire.invoke(null,chunk,sectionIndex); index.setInt(statuses[0],index.getInt(statuses[0])); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-completion=identical-status-index " + nativeCall("result")); nativeCall("disarm");
        Object earlier=completions[0].getClass().getMethod("chunk").invoke(completions[0]);
        for (String name : List.of("wrapped","allowWrites")) {
            var field=earlier.getClass().getDeclaredField(name); field.setAccessible(true);
            acquire.invoke(null,chunk,sectionIndex); field.set(earlier,field.get(earlier)); nativeCall("requireLost");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-completion=identical-imposter-"+name+" " + nativeCall("result")); nativeCall("disarm");
        }
        // Real getters must agree with the server-owned roots without revoking
        // a grant merely for harmless reads through Paper's holder delegates.
        acquire.invoke(null,chunk,sectionIndex);
        Object vanilla=holder.getClass().getField("vanillaChunkHolder").get(holder);
        Object latest=vanilla.getClass().getMethod("getLatestChunk").invoke(vanilla);
        Object full=vanilla.getClass().getMethod("getChunkIfPresentUnchecked",statuses[0].getClass()).invoke(vanilla,statuses[statuses.length-1]);
        if (latest!=chunk || full!=chunk) throw new AssertionError("holder getters disagree with leased native chunk");
        for (int i=0;i<statuses.length-1;i++) {
            Object lower=vanilla.getClass().getMethod("getChunkIfPresentUnchecked",statuses[0].getClass()).invoke(vanilla,statuses[i]);
            if (lower!=completions[i].getClass().getMethod("chunk").invoke(completions[i])
                    || lower.getClass().getMethod("getWrapped").invoke(lower)!=chunk)
                throw new AssertionError("earlier-status holder delegate disagrees with leased chunk");
        }
        nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-completion=actual-holder-readers " + nativeCall("result")); nativeCall("disarm");
        nativeAlternativeSectionChecks(chunk,sectionIndex,earlier,acquire);
        nativeAtomicAddressChecks(chunk,sectionIndex,world);
    }

    private void nativeAlternativeSectionChecks(Object chunk, int sectionIndex, Object earlier,
                                                java.lang.reflect.Method acquire) throws Exception {
        Class<?> access=chunk.getClass().getSuperclass();
        var sectionsField=access.getDeclaredField("sections"); sectionsField.setAccessible(true);
        Object[] canonical=(Object[])sectionsField.get(chunk), own=(Object[])sectionsField.get(earlier);
        Object ownSection=own[sectionIndex];
        var writes=earlier.getClass().getDeclaredField("allowWrites"); writes.setAccessible(true);
        boolean originalWrites=writes.getBoolean(earlier);
        try {
            for (boolean allow : new boolean[]{false,true}) {
                writes.setBoolean(earlier,allow);
                acquire.invoke(null,chunk,sectionIndex);
                // The invokespecial superclass branch still calls getSections
                // virtually, hence BOTH flag values read the wrapped sections.
                Object resolved=earlier.getClass().getMethod("getSection",int.class).invoke(earlier,sectionIndex);
                if (resolved!=canonical[sectionIndex]
                        || earlier.getClass().getMethod("getSections").invoke(earlier)!=canonical
                        || sectionsField.get(earlier)!=own)
                    throw new AssertionError("Imposter physical/delegated section readers disagree: allowWrites="+allow);
                nativeCall("requireHeld");
                plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alternative=actual-section-readers-"+allow+" " + nativeCall("result"));
                nativeCall("disarm");
            }
        } finally {
            nativeCall("disarm"); writes.setBoolean(earlier,originalWrites);
        }
        acquire.invoke(null,chunk,sectionIndex); sectionsField.set(earlier,own); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alternative=identical-own-sections-edge " + nativeCall("result")); nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex); own[sectionIndex]=ownSection; nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alternative=identical-own-section-slot " + nativeCall("result")); nativeCall("disarm");
        var count=ownSection.getClass().getDeclaredField("nonEmptyBlockCount"); count.setAccessible(true);
        acquire.invoke(null,chunk,sectionIndex); count.setShort(ownSection,count.getShort(ownSection)); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alternative=identical-own-count " + nativeCall("result")); nativeCall("disarm");
        var states=ownSection.getClass().getDeclaredField("states"); states.setAccessible(true);
        Object palette=states.get(ownSection); var data=palette.getClass().getDeclaredField("data"); data.setAccessible(true);
        Object dataRoot=data.get(palette), storage=dataRoot.getClass().getMethod("storage").invoke(dataRoot);
        // Empty native sections use ZeroBitStorage. The exact storage receiver
        // attempt still fences before an equal-value/native shortcut can return.
        acquire.invoke(null,chunk,sectionIndex);
        storage.getClass().getMethod("set",int.class,int.class).invoke(storage,0,0); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alternative=actual-own-storage-set " + nativeCall("result")); nativeCall("disarm");
        acquire.invoke(null,chunk,sectionIndex);
        Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("chunkCountHelper",Class.class,Runnable.class).invoke(null,CustodyEventProbe.class,
                (Runnable) () -> nativeChunkCountCommit(ownSection,count,shortValue(count,ownSection)));
        nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-alternative=helper-own-count-and-stale-denial " + nativeCall("result")); nativeCall("disarm");
    }
    private static short shortValue(java.lang.reflect.Field field,Object owner) {
        try { return field.getShort(owner); } catch (IllegalAccessException e) { throw new IllegalStateException(e); }
    }
    private void nativeAtomicAddressChecks(Object chunk, int sectionIndex, Object world) throws Exception {
        Class<?> access=chunk.getClass().getSuperclass();
        var x=access.getDeclaredField("locX"); var z=access.getDeclaredField("locZ");
        var min=chunk.getClass().getDeclaredField("minSection");
        for (var f:List.of(x,z,min)) f.setAccessible(true);
        org.bukkit.World bukkit=(org.bukkit.World)world.getClass().getMethod("getWorld").invoke(world);
        int bx=(x.getInt(chunk)<<4)+1, by=((min.getInt(chunk)+sectionIndex)<<4)+8, bz=(z.getInt(chunk)<<4)+1;
        var block=bukkit.getBlockAt(bx,by,bz);
        var acquire=Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("acquireRegisteredBlock",Object.class,int.class,Object.class);
        acquire.invoke(null,chunk,sectionIndex,block);
        bukkit.getBlockAt(bx,by,bz).getBlockData(); nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-address=atomic-reader-and-palette " + nativeCall("result"));
        // A fresh ephemeral wrapper, with exactly identical contents.
        var fresh=bukkit.getBlockAt(bx,by,bz); fresh.setBlockData(fresh.getBlockData(),false); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-address=identical-fresh-wrapper-set " + nativeCall("result")); nativeCall("disarm");
    }

    @SuppressWarnings("unchecked")
    private void nativeBlockEntityChecks(org.bukkit.block.Block left, org.bukkit.block.Block right) throws Exception {
        Object world=left.getWorld().getClass().getMethod("getHandle").invoke(left.getWorld());
        Object chunk=world.getClass().getMethod("getChunk",int.class,int.class).invoke(world,left.getX()>>4,left.getZ()>>4);
        var acquire=Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("acquireBlockEntities",Object.class,Object[].class);
        Object[] entities={nativeInventory(((Chest)left.getState()).getBlockInventory()),nativeInventory(((Chest)right.getState()).getBlockInventory())};
        var membersField=memberField(chunk,"blockEntities");
        Map<Object,Object> members=(Map<Object,Object>)membersField.get(chunk);
        Class<?> base=Class.forName("net.minecraft.world.level.block.entity.BlockEntity",false,chunk.getClass().getClassLoader());
        var position=base.getDeclaredField("worldPosition"); position.setAccessible(true);
        Object lp=position.get(entities[0]), rp=position.get(entities[1]);
        // Retain aliases BEFORE publication. A direct node store must not rely
        // on the owning map's public mutator being called again.
        Map.Entry<Object,Object> retained=members.entrySet().stream().filter(e -> e.getKey().equals(lp)).findFirst().orElseThrow();
        acquire.invoke(null,chunk,entities);
        require(members.get(lp)==entities[0] && members.get(rp)==entities[1],"membership map readers disagree");
        Class<?> posType=lp.getClass();
        require(world.getClass().getMethod("getBlockEntity",posType).invoke(world,lp)==entities[0]
            && chunk.getClass().getMethod("getBlockEntity",posType).invoke(chunk,rp)==entities[1],"actual native membership readers disagree");
        nativeCall("requireHeld"); membershipResult("actual-readers",false);
        for (int i=0;i<entities.length;i++) {
            acquire.invoke(null,chunk,entities); members.put(i==0?lp:rp,entities[i]);
            membershipResult(i==0?"identical-map-put-left":"identical-map-put-right",true);
        }
        acquire.invoke(null,chunk,entities); retained.setValue(retained.getValue()); membershipResult("retained-entry-identical",true);
        for (String name:List.of("level","worldPosition","remove","blockState")) {
            var f=base.getDeclaredField(name); f.setAccessible(true);
            acquire.invoke(null,chunk,entities); f.set(entities[1],f.get(entities[1])); membershipResult("identical-entity-"+name,true);
        }
        for (String name:List.of("blockEntities","pendingBlockEntities")) {
            var f=memberField(chunk,name); acquire.invoke(null,chunk,entities); f.set(chunk,f.get(chunk)); membershipResult("identical-"+name,true);
        }
        var captured=memberField(world,"capturedTileEntities");
        acquire.invoke(null,chunk,entities); captured.set(world,captured.get(world)); membershipResult("identical-capturedTileEntities",true);
        var keys=members.keySet();
        acquire.invoke(null,chunk,entities); require(keys.remove(rp),"retained view did not remove selected entity");
        membershipResult("retained-key-view-remove",true); members.put(rp,entities[1]);
        var iterator=members.entrySet().iterator(); Object removedKey=null, removedValue=null;
        while (iterator.hasNext()) { var e=iterator.next(); if (e.getKey().equals(lp)) { removedKey=e.getKey(); removedValue=e.getValue(); break; } }
        require(removedKey!=null,"retained iterator target absent");
        acquire.invoke(null,chunk,entities); iterator.remove(); membershipResult("retained-iterator-remove",true); members.put(removedKey,removedValue);
        for (boolean other:List.of(false,true)) {
            Inventory combined=((Chest)left.getState()).getInventory();
            var doubleChest=(org.bukkit.block.DoubleChest)combined.getHolder();
            var selected=(org.bukkit.block.Container)(other?doubleChest.getRightSide():doubleChest.getLeftSide());
            var selectedBlock=selected.getBlock();
            Object selectedBefore=nativeInventory(((Chest)selectedBlock.getState()).getBlockInventory());
            ItemStack[] before=Arrays.stream(combined.getStorageContents()).map(i -> i==null?null:i.clone()).toArray(ItemStack[]::new);
            Object[] original={nativeInventory(((Chest)left.getState()).getBlockInventory()),nativeInventory(((Chest)right.getState()).getBlockInventory())};
            plugin.replaceInventory(combined,other,() -> {
                try { acquire.invoke(null,chunk,original); }
                catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
            });
            nativeCall("requireLost");
            require(Arrays.equals(before,((Chest)left.getState()).getInventory().getStorageContents()),"replacement changed contents");
            require(selectedBefore!=nativeInventory(((Chest)selectedBlock.getState()).getBlockInventory()),"replacement retained identity");
            membershipResult(other?"fixture-replace-right":"fixture-replace-left",true);
        }
    }
    private static java.lang.reflect.Field memberField(Object owner,String name) throws Exception {
        for (Class<?> c=owner.getClass();c!=null;c=c.getSuperclass()) {
            try { var f=c.getDeclaredField(name); f.setAccessible(true); return f; } catch (NoSuchFieldException ignored) {}
        }
        throw new NoSuchFieldException(name);
    }
    private void membershipResult(String name,boolean lost) {
        nativeCall(lost?"requireLost":"requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-membership="+name+" "+nativeCall("result")); nativeCall("disarm");
    }

    private static void nativeChunkCountCommit(Object section, java.lang.reflect.Field count, short value) {
        try { count.setShort(section,value); }
        catch (IllegalAccessException e) { throw new IllegalStateException(e); }
    }

    private void nativePdcOwnerChecks(IronGolem body) throws Exception {
        Class<?> craft = Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,body.getClass().getClassLoader());
        var field = craft.getDeclaredField("persistentDataContainer"); field.setAccessible(true);
        Object pdc = field.get(body);
        nativeBind("bindPdcOwner",body);
        nativeCall("arm"); body.setTicksLived(body.getTicksLived()+1); nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner=unrelated-entity-tick " + nativeCall("result"));
        field.set(body,pdc); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner=identical-pdc-edge " + nativeCall("result"));
        nativeCall("disarm");
        nativeCall("arm");
        Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("ownerHelper",Class.class,boolean.class,Runnable.class)
            .invoke(null,CustodyEventProbe.class,false,(Runnable) () -> nativeOwnerCommit(body,field,pdc));
        nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner=helper-identical-pdc-edge " + nativeCall("result"));
        nativeCall("disarm");
    }

    private void nativeSectionOwnerChecks(Object section) throws Exception {
        var field = section.getClass().getField("states"); field.setAccessible(true);
        Object oldPalette = field.get(section);
        Object oldData = oldPalette.getClass().getField("data").get(oldPalette);
        Object oldStorage = oldData.getClass().getMethod("storage").invoke(oldData);
        long[] oldRaw = (long[])oldStorage.getClass().getMethod("getRaw").invoke(oldStorage);
        Object next = oldPalette.getClass().getMethod("copy").invoke(oldPalette);
        nativeBind("bindSectionOwner",section);
        nativeCall("arm");
        section.getClass().getMethod("recalcBlockCounts").invoke(section); nativeCall("requireHeld");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner=unrelated-section-counts " + nativeCall("result"));
        field.set(section,oldPalette); nativeCall("requireLost");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner=identical-section-states-edge " + nativeCall("result"));
        nativeCall("disarm");
        nativeCall("arm");
        Class.forName("com.softmax.craftmax.custody.NativeProbeSupport",true,null)
            .getMethod("ownerHelper",Class.class,boolean.class,Runnable.class)
            .invoke(null,CustodyEventProbe.class,true,(Runnable) () -> nativeOwnerCommit(section,field,next));
        nativeCall("requireHeld");
        require(field.get(section)==next,"helper did not publish replacement palette");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner=helper-section-replacement " + nativeCall("result"));
        nativeCall("disarm");
        Object nextData = next.getClass().getField("data").get(next);
        Object nextStorage = nextData.getClass().getMethod("storage").invoke(nextData);
        long[] nextRaw = (long[])nextStorage.getClass().getMethod("getRaw").invoke(nextStorage);
        for (boolean old : List.of(true,false)) {
            nativeCall("arm"); long[] words = old ? oldRaw : nextRaw; words[0]=words[0]; nativeCall("requireLost");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-owner="+(old?"retained-old-section-alias":"published-new-section-alias")+" "+nativeCall("result"));
            nativeCall("disarm");
        }
    }

    private static void nativeOwnerCommit(Object owner, java.lang.reflect.Field field, Object value) {
        try { field.set(owner,value); }
        catch (IllegalAccessException e) { throw new IllegalStateException(e); }
    }

    private void nativeHashPaletteChecks(Object original) throws Exception {
        // Actual NMS copy and ordinary native publication, not stripped layouts
        // or reflective construction. Grow the already-bound detached copy so
        // the reader must discover its replacement Data/index/arrays itself.
        Object copy = original.getClass().getMethod("copy").invoke(original);
        nativeBind("bindPalette",copy);
        ClassLoader loader = copy.getClass().getClassLoader();
        Class<?> blocks = Class.forName("net.minecraft.world.level.block.Blocks",true,loader);
        Class<?> block = Class.forName("net.minecraft.world.level.block.Block",true,loader);
        int count = 0;
        for (var field : blocks.getDeclaredFields()) {
            if (field.getType() != block || !Modifier.isStatic(field.getModifiers())) continue;
            Object state = block.getMethod("defaultBlockState").invoke(field.get(null));
            nativePaletteCommit(copy,state);
            if (++count == 40) break;
        }
        require(count == 40,"insufficient native states for hash palette growth");
        Object data = copy.getClass().getField("data").get(copy);
        Object palette = data.getClass().getMethod("palette").invoke(data);
        require(palette.getClass().getName().equals("net.minecraft.world.level.chunk.HashMapPalette"),"actual palette did not grow into hash storage");
        var mapField = palette.getClass().getDeclaredField("values"); mapField.setAccessible(true);
        Object map = mapField.get(palette);
        for (String name : List.of("keys","values","byId")) {
            var f = map.getClass().getDeclaredField(name); f.setAccessible(true); Object array = f.get(map);
            nativeCall("arm");
            if (array instanceof int[] ints) ints[0] = ints[0];
            else { Object[] refs = (Object[]) array; refs[0] = refs[0]; }
            nativeCall("requireLost");
            require(nativeCall("result").toString().contains("CustodyEventProbe.nativeHashPaletteChecks("),"wrong native hash-array attribution");
            plugin.getLogger().info("CUSTODY_EVENT_PROBE native-palette=actual-grown-hash-"+name+" stateEvidence="+nativeCall("result"));
            nativeCall("disarm");
        }
    }

    private static void nativePaletteCommit(Object palette,Object state) {
        try { palette.getClass().getMethod("set",int.class,int.class,int.class,Object.class).invoke(palette,0,0,0,state); }
        catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }

    private static void nativeBind(String method, Object target) throws ReflectiveOperationException {
        Class.forName("com.softmax.craftmax.custody.NativeProbeSupport", true, null)
            .getMethod(method, Object.class).invoke(null, target);
    }

    private static Object nativeCall(String method) {
        try {
            return Class.forName("com.softmax.craftmax.custody.NativeProbeSupport", true, null)
                .getMethod(method).invoke(null);
        } catch (ReflectiveOperationException failure) { throw new IllegalStateException("native probe " + method, failure); }
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }
}
