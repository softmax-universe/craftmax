package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned chunk-to-section STORAGE/OWNERSHIP slice, not a registered-world
 * custody producer. Call only inside WriteBoundary's plan-reader transaction.
 * Full-chunk registration, holders, block entities, global canonical metadata
 * and world lookup alternatives still need separate admission and fencing.
 * In particular a live-looking detached chunk is NOT admitted by production.
 * Fixed ancestry is projected: neither chunk nor sections are whole-object
 * bound, so unrelated dirty flags/tick counters remain writable. */
final class PaperChunkSectionPlan {
    private final Class<?> chunk, section, position;
    private final Field sections, chunkPos, level, loaded;
    private final Field locX, locZ, coordinateKey, posX, posZ, posKey;
    private final Field states;
    private final List<Field> chunkEdges, accessEdges, sectionCounts;
    private final NativeGraph paletteGraph;
    private final int maxSections;

    PaperChunkSectionPlan(Object root, int maxSections) throws ReflectiveOperationException {
        if (maxSections <= 0) throw new IllegalArgumentException("positive section bound required");
        this.maxSections = maxSections;
        ClassLoader loader = root.getClass().getClassLoader();
        chunk = pin(loader,"net.minecraft.world.level.chunk.LevelChunk","a307816d260e7006da972167e26aefd23ef1a609aa443b53830cac5f70675aef");
        Class<?> access = pin(loader,"net.minecraft.world.level.chunk.ChunkAccess","62e7cb3fe53f677550f5abdda7f775135f789cd9aae66b80e0fd2c2ad7a3d697");
        section = pin(loader,"net.minecraft.world.level.chunk.LevelChunkSection","056b6cd2684bd3210b3202ef7be84f0b28d53df52619f49bef867b902f85aaa9");
        position = pin(loader,"net.minecraft.world.level.ChunkPos","ab21e45dc0cbb7a2ec052ada92790eed29f2a3971f79fab2d6c2d95e461c04f1");
        if (root.getClass() != chunk || chunk.getSuperclass() != access)
            throw new IllegalArgumentException("exact pinned LevelChunk required");
        sections = field(access,"sections",Array.newInstance(section,0).getClass());
        chunkPos = field(access,"chunkPos",position);
        locX = field(access,"locX",int.class); locZ = field(access,"locZ",int.class);
        coordinateKey = field(access,"coordinateKey",long.class);
        posX = field(position,"x",int.class); posZ = field(position,"z",int.class); posKey = field(position,"longKey",long.class);
        level = field(chunk,"level",Class.forName("net.minecraft.server.level.ServerLevel",false,loader));
        loaded = field(chunk,"loaded",boolean.class);
        states = field(section,"states",Class.forName("net.minecraft.world.level.chunk.PalettedContainer",false,loader));
        chunkEdges = List.of(level,loaded,field(chunk,"chunkAndHolder",Class.forName(
            "ca.spottedleaf.moonrise.patches.chunk_system.scheduling.NewChunkHolder",false,loader)),
            field(chunk,"minSection",int.class),field(chunk,"maxSection",int.class),field(chunk,"debug",boolean.class),
            field(chunk,"defaultBlockState",Class.forName("net.minecraft.world.level.block.state.BlockState",false,loader)));
        accessEdges = List.of(sections,chunkPos,locX,locZ,coordinateKey,field(access,"minSection",int.class),
            field(access,"maxSection",int.class),field(access,"levelHeightAccessor",Class.forName("net.minecraft.world.level.LevelHeightAccessor",false,loader)));
        sectionCounts = List.of(field(section,"nonEmptyBlockCount",short.class),field(section,"tickingBlockCount",short.class),
            field(section,"tickingFluidCount",short.class),field(section,"specialCollidingBlocks",short.class));
        Object[] array = sectionArray(root);
        if (array.length == 0 || array[0] == null || array[0].getClass() != section)
            throw new IllegalArgumentException("missing exact native section");
        paletteGraph = new NativeGraph(new PaperPaletteGraph(get(states,array[0]),8192),32768,65536);
    }
    BindingPlan read(Object root, int expectedX, int expectedZ, Collection<Integer> selected, Resource resource) {
        if (root.getClass() != chunk || get(level,root) == null || !Boolean.TRUE.equals(get(loaded,root)))
            throw new IllegalArgumentException("chunk not loaded in a native world");
        return readSections(root,expectedX,expectedZ,selected,resource,true);
    }

    /** Imposter.getSections delegates to wrapped. Even getSection's superclass
     * branch dispatches virtually through that override. Its inherited sections
     * field still exists independently; retain and fence that storage as well.
     * Never infer physical field alias identity from delegated getter results.
     * The canonical chunk and selected sections must be bound in this plan too. */
    BindingPlan readAlternative(Object root, Object canonical, int expectedX, int expectedZ,
                                Collection<Integer> selected, Resource resource) {
        try {
            ClassLoader loader = chunk.getClassLoader();
            Class<?> imposter = pin(loader,"net.minecraft.world.level.chunk.ImposterProtoChunk",
                "b2aa9a451f86ac695e1506fd0fba823a4bc298d8bb51fe0ab9ead0a8d8008754");
            Class<?> proto = pin(loader,"net.minecraft.world.level.chunk.ProtoChunk",
                "8ccc3394659831e56ba9f57c49ce08e5397a18e9561d36e26276069ba00ad62d");
            if (root == null || root.getClass() != imposter || canonical.getClass() != chunk
                    || imposter.getSuperclass() != proto || proto.getSuperclass() != sections.getDeclaringClass())
                throw new IllegalArgumentException("unsupported Imposter section ancestry");
            Field wrapped = field(imposter,"wrapped",chunk), writes = field(imposter,"allowWrites",boolean.class);
            if (get(wrapped,root) != canonical || sectionArray(root).length != sectionArray(canonical).length)
                throw new IllegalArgumentException("Imposter section origin or shape disagrees");
            for (Field f : accessEdges) {
                if (f == sections || f == chunkPos || f == locX || f == locZ || f == coordinateKey) continue;
                Object actual = get(f,root), expected = get(f,canonical);
                if (f.getType().isPrimitive() ? !Objects.equals(actual,expected) : actual != expected)
                    throw new IllegalArgumentException("Imposter section interpretation disagrees: " + f.getName());
            }
            BindingPlan own = readSections(root,expectedX,expectedZ,selected,resource,false);
            List<BindingPlan.Edge> edges = new ArrayList<>(own.edges());
            edges.add(new BindingPlan.Edge(root,wrapped,Set.of(resource),null));
            edges.add(new BindingPlan.Edge(root,writes,Set.of(resource),null));
            return new BindingPlan(own.storage(),edges,own.fixedStorage());
        } catch (ReflectiveOperationException e) {
            throw new IllegalArgumentException("unsupported Imposter section layout", e);
        }
    }

    private BindingPlan readSections(Object root, int expectedX, int expectedZ, Collection<Integer> selected,
                                     Resource resource, boolean fullChunk) {
        Object pos = get(chunkPos,root);
        long key = (expectedX & 0xffffffffL) | ((expectedZ & 0xffffffffL) << 32);
        if (pos == null || pos.getClass() != position || !Objects.equals(get(locX,root),expectedX)
                || !Objects.equals(get(locZ,root),expectedZ) || !Objects.equals(get(coordinateKey,root),key)
                || !Objects.equals(get(posX,pos),expectedX) || !Objects.equals(get(posZ,pos),expectedZ)
                || !Objects.equals(get(posKey,pos),key))
            throw new IllegalArgumentException("inconsistent chunk coordinates");
        Object[] array = sectionArray(root);
        var indices = new TreeSet<>(selected);
        if (indices.isEmpty() || indices.size() != selected.size())
            throw new IllegalArgumentException("unique nonempty section selection required");
        List<BindingPlan.Edge> edges = new ArrayList<>(); Set<Resource> resources = Set.of(resource);
        if (fullChunk) for (Field f : chunkEdges) edges.add(new BindingPlan.Edge(root,f,resources,null));
        for (Field f : accessEdges) edges.add(new BindingPlan.Edge(root,f,resources,null));
        for (int index : indices) {
            if (index < 0 || index >= array.length || array[index] == null || array[index].getClass() != section)
                throw new IllegalArgumentException("unsupported selected section");
            Object owner = array[index];
            if (get(states,owner) == null) throw new IllegalArgumentException("missing native section palette");
            edges.add(new BindingPlan.Edge(owner,states,resources,paletteGraph));
            // nonEmptyBlockCount controls AIR shortcuts in LevelChunk reads;
            // it is authoritative storage, not an unrelated tick counter.
            for (Field f : sectionCounts) edges.add(new BindingPlan.Edge(owner,f,resources,paletteGraph));
        }
        return new BindingPlan(List.of(),edges,List.of(new BindingPlan.FixedStorage(array,resources),
            new BindingPlan.FixedStorage(pos,resources)));
    }
    private Object[] sectionArray(Object root) {
        Object value = get(sections,root);
        if (value == null || value.getClass() != sections.getType() || Array.getLength(value) > maxSections)
            throw new IllegalArgumentException("unsupported section array capacity");
        return (Object[])value;
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type = Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> expected) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (f.getType()!=expected || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported chunk ownership layout: "+f);
        return f;
    }
    private static Object get(Field f,Object target) {
        try { return f.get(target); }
        catch (IllegalAccessException e) { throw new IllegalStateException("chunk ownership field inaccessible",e); }
    }
}
