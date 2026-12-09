package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;

/** Pinned block-palette STORAGE closure, not a world/chunk lifecycle binder or
 * production qualification. Admit a whole palette, never independent cells that
 * share its storage. Registry/state/configuration metadata is external to this
 * local closure; production qualification must separately protect that metadata.
 * No virtual methods or caller-provided collection implementations are invoked.
 * Read only under the ledger's quiescent binding lock. */
final class PaperPaletteGraph implements NativeGraph.Reader {
    private final Map<Class<?>, List<Field>> fields = new IdentityHashMap<>();
    private final Class<?> state, container, data, linear, single, hash, global, bits, zero, crude;
    private final Field registry, linearRegistry, singleRegistry, hashRegistry, globalRegistry;
    private final Field containerData, dataStorage, dataPalette, dataRaw;
    private final Field singleValue, singleRaw, linearValues, hashValues;
    private final Field crudeKeys, crudeValues, crudeById, crudeReference, bitsData;
    private final Object stateRegistry;
    private final int maxChildren;

    PaperPaletteGraph(Object root, int maxChildren) throws ReflectiveOperationException {
        if (maxChildren <= 0) throw new IllegalArgumentException("positive child bound required");
        this.maxChildren = maxChildren;
        ClassLoader loader = root.getClass().getClassLoader();
        container = pin(loader, "world.level.chunk.PalettedContainer", "e903bf4e24d1455a7e7a957531b5893908301159d83e69342f68194c5d8f7150");
        data = pin(loader, "world.level.chunk.PalettedContainer$Data", "be853d9d77c269bfa34bc74a246f26b1583bbc59343208d8280389868d6504e1");
        linear = pin(loader, "world.level.chunk.LinearPalette", "4fd84f581e5a4e319942d6d9a3ed24c542efef505cf6482b7bfb6f7b56952425");
        single = pin(loader, "world.level.chunk.SingleValuePalette", "4a0126e3e7cc423558c38fca0df36c4a04e905cd4f8342f9dc669ddd00595ab9");
        hash = pin(loader, "world.level.chunk.HashMapPalette", "a4ade3a275434f742d47c9ec45ad3921852b4d53596855b9a61e8085a92378a1");
        global = pin(loader, "world.level.chunk.GlobalPalette", "ea3939b54e8b5b38e2d6afd02a6c9ac95937f5a6f02c9b487c1bacbf4d27d66a");
        bits = pin(loader, "util.SimpleBitStorage", "a03aa2660ef60c5d6033ef01e647d4e6475a236891a19e1a7421675e0da50705");
        zero = pin(loader, "util.ZeroBitStorage", "98b8e45a0a4929dd5594e3136c68d058f7bf7200ea08014aba25f038c64813f2");
        crude = pin(loader, "util.CrudeIncrementalIntIdentityHashBiMap", "cb4020cb8c6abc99420c8899a892a997fa7516822a812429d76c08b4576b52ab");
        state = pin(loader, "world.level.block.state.BlockState", "9e2afb82a529a6c44e725b613843b93c2b4d004a4263a8c722480a9f1b88abb5");
        Class<?> idMap = Class.forName("net.minecraft.core.IdMap", false, loader);
        Class<?> palette = Class.forName("net.minecraft.world.level.chunk.Palette", false, loader);
        Class<?> bitStorage = Class.forName("net.minecraft.util.BitStorage", false, loader);
        registry = field(container, "registry", idMap);
        if (root.getClass() != container) throw new IllegalArgumentException("exact block palette root required");
        stateRegistry = get(registry, root);
        if (stateRegistry == null) throw new IllegalArgumentException("null block state registry");
        containerData = field(container, "data", data);
        dataStorage = field(data, "storage", bitStorage); dataPalette = field(data, "palette", palette);
        dataRaw = field(data, "moonrise$palette", Object[].class);
        singleValue = field(single, "value", Object.class); singleRaw = field(single, "rawPalette", Object[].class);
        linearValues = field(linear, "values", Object[].class); hashValues = field(hash, "values", crude);
        linearRegistry = field(linear, "registry", idMap); singleRegistry = field(single, "registry", idMap);
        hashRegistry = field(hash, "registry", idMap);
        globalRegistry = field(global, "registry", idMap);
        bitsData = field(bits, "data", long[].class);
        crudeKeys = field(crude, "keys", Object[].class); crudeValues = field(crude, "values", int[].class);
        crudeById = field(crude, "byId", Object[].class);
        crudeReference = field(crude, "reference", Class.forName("ca.spottedleaf.moonrise.patches.fast_palette.FastPaletteData", false, loader));
        fields.put(container, List.of(containerData, field(container, "presetValues", Object[].class)));
        fields.put(data, List.of(dataStorage, dataPalette, dataRaw));
        fields.put(single, List.of(singleValue, singleRaw)); fields.put(linear, List.of(linearValues));
        fields.put(hash, List.of(hashValues)); fields.put(global, List.of());
        fields.put(bits, List.of(bitsData)); fields.put(zero, List.of());
        fields.put(crude, List.of(crudeKeys, crudeValues, crudeById, crudeReference));
    }
    private static Class<?> pin(ClassLoader loader, String suffix, String sha) throws ClassNotFoundException {
        Class<?> type = Class.forName("net.minecraft." + suffix, false, loader);
        NativeInputs.verify(type, sha); return type;
    }
    private static Field field(Class<?> owner, String name, Class<?> expected) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (f.getType() != expected || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported palette storage layout: " + f);
        return f;
    }
    private static Object get(Field f, Object target) {
        try { return f.get(target); }
        catch (IllegalAccessException e) { throw new IllegalStateException("palette storage inaccessible", e); }
    }
    private void sameRegistry(Field f, Object target) {
        if (get(f, target) != stateRegistry) throw new IllegalArgumentException("foreign palette registry");
    }
    @Override public List<Object> children(Object value) {
        Class<?> type = value.getClass();
        if (type == state) return List.of(); // external canonical metadata, NOT a world-state proof
        if (type == long[].class || type == int[].class) {
            if (Array.getLength(value) > maxChildren) throw new IllegalArgumentException("palette array capacity exceeded");
            return List.of();
        }
        if (type.isArray() && !type.getComponentType().isPrimitive()) {
            Object[] array = (Object[]) value;
            if (array.length > maxChildren) throw new IllegalArgumentException("palette array capacity exceeded");
            // ALL capacity is examined, including spare slots and old aliases.
            List<Object> children = new ArrayList<>(array.length);
            for (Object element : array) {
                if (element != null && element.getClass() != state)
                    throw new IllegalArgumentException("non-block-state palette element");
                children.add(element);
            }
            return children;
        }
        List<Field> storage = fields.get(type);
        if (storage == null) throw new IllegalArgumentException("unsupported palette storage node: " + type.getName());
        if (type == container) {
            sameRegistry(registry, value);
            if (get(containerData, value) == null) throw new IllegalArgumentException("null palette data");
        } else if (type == linear) sameRegistry(linearRegistry, value);
        else if (type == hash) sameRegistry(hashRegistry, value);
        else if (type == single) sameRegistry(singleRegistry, value);
        else if (type == global) sameRegistry(globalRegistry, value);
        else if (type == data) {
            Object s = get(dataStorage, value), p = get(dataPalette, value);
            if (s == null || (s.getClass() != bits && s.getClass() != zero) || p == null
                || (p.getClass() != single && p.getClass() != linear && p.getClass() != hash && p.getClass() != global))
                throw new IllegalArgumentException("unsupported palette data storage");
        } else if (type == crude) {
            Object reference = get(crudeReference, value);
            if (reference != null && reference.getClass() != data) throw new IllegalArgumentException("foreign palette backreference");
            if (get(crudeKeys, value) == null || get(crudeValues, value) == null || get(crudeById, value) == null)
                throw new IllegalArgumentException("null palette index storage");
        } else if (type == bits && get(bitsData, value) == null) throw new IllegalArgumentException("null palette bit storage");
        List<Object> result = new ArrayList<>(storage.size());
        for (Field f : storage) result.add(get(f, value));
        return result;
    }
}
