package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned registered-chunk/holder ancestry slice. Not complete world custody:
 * server world registration, remaining cache alternatives, block entities and
 * canonical metadata still require independent projection before admission.
 * Read only inside the boundary's atomic plan reader. The supplied world must
 * ultimately come from the trusted server binder, never caller resource text. */
final class PaperChunkRegistrationPlan {
    private static final String S="net.minecraft.server.level.", M="ca.spottedleaf.moonrise.patches.chunk_system.scheduling.";
    private final Class<?> worldType, cacheType, holderType, schedulerType, managerType, vanillaType, statusType, chunkType;
    private final Field chunkLevel, chunkHolder, source, worldScheduler, cacheLevel, fullChunks;
    private final Field holderWorld, holderX, holderZ, holderScheduler, currentChunk, unloaded, status, vanilla;
    private final Field schedulerWorld, manager, managerWorld, taskScheduler, holders, vanillaHolder;
    private final int maxBuckets, maxEntries;
    private final PaperHolderCompletionPlan completionPlan;

    PaperChunkRegistrationPlan(Object chunk, int maxBuckets, int maxEntries) throws ReflectiveOperationException {
        if (maxBuckets<=0 || maxEntries<=0) throw new IllegalArgumentException("positive registration bounds required");
        this.maxBuckets=maxBuckets; this.maxEntries=maxEntries;
        ClassLoader loader=chunk.getClass().getClassLoader();
        chunkType=pin(loader,"net.minecraft.world.level.chunk.LevelChunk","a307816d260e7006da972167e26aefd23ef1a609aa443b53830cac5f70675aef");
        worldType=pin(loader,S+"ServerLevel","811b632ad400969de05b94af05475bdc654b0ef5f58f9049a0f5f0ff69e1591e");
        cacheType=pin(loader,S+"ServerChunkCache","8d68494da180b3a148fbe816a0d94f122632e8bbb785a51f021e817dc4dd849e");
        holderType=pin(loader,M+"NewChunkHolder","e53311a01aeab27d0b9dce9305133210d9a08984e8a3c653c37523a1d36f9f13");
        schedulerType=pin(loader,M+"ChunkTaskScheduler","2ad902e25cde88cd704d8320038804aa224f22cf26e161d2c664655fc7f78cc5");
        managerType=pin(loader,M+"ChunkHolderManager","eb763bdbde43b2883570c395cb499383587c17937230c22dbc5b95202df7375b");
        vanillaType=pin(loader,S+"ChunkHolder","72f2a981f539e236076b0bca8714c47680cd012997902f37886b6ef8e24f44d3");
        statusType=pin(loader,S+"FullChunkStatus","32dd3a3c92fb8bfd774e049d267e81579972d9e89d0950d0fe5a0486db548a10");
        Class<?> registry=Class.forName("ca.spottedleaf.concurrentutil.map.ConcurrentLong2ReferenceChainedHashTable",false,loader);
        chunkLevel=field(chunkType,"level",worldType); chunkHolder=field(chunkType,"chunkAndHolder",holderType);
        source=field(worldType,"chunkSource",cacheType); worldScheduler=field(worldType,"chunkTaskScheduler",schedulerType);
        cacheLevel=field(cacheType,"level",worldType); fullChunks=field(cacheType,"fullChunks",registry);
        holderWorld=field(holderType,"world",worldType); holderX=field(holderType,"chunkX",int.class); holderZ=field(holderType,"chunkZ",int.class);
        holderScheduler=field(holderType,"scheduler",schedulerType);
        currentChunk=field(holderType,"currentChunk",Class.forName("net.minecraft.world.level.chunk.ChunkAccess",false,loader));
        unloaded=field(holderType,"unloaded",boolean.class); status=field(holderType,"currentFullChunkStatus",statusType);
        vanilla=field(holderType,"vanillaChunkHolder",vanillaType); vanillaHolder=field(vanillaType,"newChunkHolder",holderType);
        schedulerWorld=field(schedulerType,"world",worldType); manager=field(schedulerType,"chunkHolderManager",managerType);
        managerWorld=field(managerType,"world",worldType); taskScheduler=field(managerType,"taskScheduler",schedulerType);
        holders=field(managerType,"chunkHolders",registry);
        completionPlan=new PaperHolderCompletionPlan(chunk);
    }

    BindingPlan read(Object chunk, Object world, int x, int z, Resource resource) {
        exact(chunk,chunkType); exact(world,worldType);
        same(get(chunkLevel,chunk),world);
        Object cache=get(source,world), scheduler=get(worldScheduler,world), holder=get(chunkHolder,chunk);
        exact(cache,cacheType); exact(scheduler,schedulerType); exact(holder,holderType);
        same(get(cacheLevel,cache),world); same(get(schedulerWorld,scheduler),world);
        same(get(holderWorld,holder),world); same(get(holderScheduler,holder),scheduler);
        same(get(currentChunk,holder),chunk);
        if (!Objects.equals(get(holderX,holder),x) || !Objects.equals(get(holderZ,holder),z)
                || !Boolean.FALSE.equals(get(unloaded,holder)))
            throw new IllegalArgumentException("holder coordinates or lifecycle disagree");
        Object fullStatus=get(status,holder); exact(fullStatus,statusType);
        if (!(fullStatus instanceof Enum<?> e) || !Set.of("FULL","BLOCK_TICKING","ENTITY_TICKING").contains(e.name()))
            throw new IllegalArgumentException("holder not full");
        Object vanillaRoot=get(vanilla,holder); exact(vanillaRoot,vanillaType); same(get(vanillaHolder,vanillaRoot),holder);
        Object managerRoot=get(manager,scheduler); exact(managerRoot,managerType);
        same(get(managerWorld,managerRoot),world); same(get(taskScheduler,managerRoot),scheduler);
        Object fullRegistry=get(fullChunks,cache), holderRegistry=get(holders,managerRoot);
        if (fullRegistry==null || holderRegistry==null) throw new IllegalArgumentException("missing native registries");
        long key=(x & 0xffffffffL) | ((z & 0xffffffffL)<<32);
        BindingPlan fullPlan=registry(fullRegistry,key,chunk,resource);
        BindingPlan holderPlan=registry(holderRegistry,key,holder,resource);
        BindingPlan completion=completionPlan.read(holder,chunk,resource);
        List<BindingPlan.Edge> edges=new ArrayList<>(fullPlan.edges()); edges.addAll(holderPlan.edges());
        edges.addAll(completion.edges());
        Set<Resource> resources=Set.of(resource);
        add(edges,chunk,resources,chunkLevel,chunkHolder);
        add(edges,world,resources,source,worldScheduler);
        add(edges,cache,resources,cacheLevel,fullChunks);
        add(edges,holder,resources,holderWorld,holderX,holderZ,holderScheduler,currentChunk,unloaded,status,vanilla);
        add(edges,vanillaRoot,resources,vanillaHolder);
        add(edges,scheduler,resources,schedulerWorld,manager);
        add(edges,managerRoot,resources,managerWorld,taskScheduler,holders);
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>(fullPlan.fixedStorage()); fixed.addAll(holderPlan.fixedStorage());
        fixed.addAll(completion.fixedStorage());
        fixed.add(new BindingPlan.FixedStorage(fullStatus,resources)); fixed.add(new BindingPlan.FixedStorage(statusType,resources));
        return new BindingPlan(List.of(),edges,fixed);
    }
    /** Include canonical and superclass section alternatives, not just holder
     * identity. This still needs server registration and terminal inventories. */
    BindingPlan readWithSections(Object chunk, Object world, int x, int z, Collection<Integer> selected,
                                 Resource resource, PaperChunkSectionPlan sectionPlan) {
        BindingPlan ancestry = read(chunk,world,x,z,resource);
        BindingPlan sections = completionPlan.readWithSections(get(chunkHolder,chunk),chunk,x,z,selected,resource,sectionPlan);
        List<BindingPlan.Edge> edges = new ArrayList<>(ancestry.edges()); edges.addAll(sections.edges());
        List<BindingPlan.FixedStorage> fixed = new ArrayList<>(ancestry.fixedStorage()); fixed.addAll(sections.fixedStorage());
        return new BindingPlan(sections.storage(),edges,fixed);
    }

    private BindingPlan registry(Object map,long key,Object expected,Resource resource) {
        try { return new PaperLongRegistryPlan(map,maxBuckets,maxEntries).read(map,key,expected,resource); }
        catch (ReflectiveOperationException e) { throw new IllegalArgumentException("unsupported registration layout",e); }
    }
    private static void add(List<BindingPlan.Edge> edges,Object owner,Set<Resource> resources,Field... fields) {
        for (Field f:fields) edges.add(new BindingPlan.Edge(owner,f,resources,null));
    }
    private static void exact(Object root,Class<?> type) {
        if (root==null || root.getClass()!=type) throw new IllegalArgumentException("exact native registration type required: "+type.getName());
    }
    private static void same(Object actual,Object expected) {
        if (actual!=expected) throw new IllegalArgumentException("native registration identity disagrees");
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if (f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported registration field: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("registration field inaccessible",e); }
    }
}
