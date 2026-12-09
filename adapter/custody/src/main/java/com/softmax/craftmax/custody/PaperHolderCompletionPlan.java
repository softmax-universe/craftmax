package com.softmax.craftmax.custody;

import java.lang.invoke.VarHandle;
import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned holder lookup-alternative projection, not complete world custody.
 * GenerationChunkHolder.getLatestChunk reads lastChunkCompletion, while its
 * status-specific lookup reads chunkCompletions[ChunkStatus.getIndex()]. Both
 * must resolve to the selected native chunk, including the earlier-status
 * ImposterProtoChunk delegates. Run inside bindAndAcquire's plan reader. No
 * native getters, maps, equals/hashCode, or application callbacks are invoked. */
final class PaperHolderCompletionPlan {
    private static final String M="ca.spottedleaf.moonrise.patches.chunk_system.scheduling.";
    private static final String C="net.minecraft.world.level.chunk.";
    private static final String[] STATUS_NAMES={"EMPTY","STRUCTURE_STARTS","STRUCTURE_REFERENCES","BIOMES","NOISE","SURFACE","CARVERS","FEATURES","INITIALIZE_LIGHT","LIGHT","SPAWN","FULL"};
    private final Class<?> chunkType, holderType, completionType, statusType, imposterType;
    private final Field completions, last, currentStatus, allStatuses, arrayHandle;
    private final Field completedChunk, completedStatus, index, wrapped, allowWrites;
    private final List<Field> canonicalStatuses;

    PaperHolderCompletionPlan(Object chunk) throws ReflectiveOperationException {
        ClassLoader loader=Objects.requireNonNull(chunk).getClass().getClassLoader();
        chunkType=pin(loader,C+"LevelChunk","a307816d260e7006da972167e26aefd23ef1a609aa443b53830cac5f70675aef");
        holderType=pin(loader,M+"NewChunkHolder","e53311a01aeab27d0b9dce9305133210d9a08984e8a3c653c37523a1d36f9f13");
        completionType=pin(loader,M+"NewChunkHolder$ChunkCompletion","dac6d4835e349cab5bdf2895a815617a6963666d9c03ab74f09b2c23f856f36d");
        statusType=pin(loader,C+"status.ChunkStatus","cfbbc1e9b4da7f1c9ad6e7ab2958d01f621fc8f20f08a26f764d482979293173");
        imposterType=pin(loader,C+"ImposterProtoChunk","b2aa9a451f86ac695e1506fd0fba823a4bc298d8bb51fe0ab9ead0a8d8008754");
        Class<?> access=Class.forName(C+"ChunkAccess",false,loader);
        completions=field(holderType,"chunkCompletions",completionType.arrayType(),false);
        last=field(holderType,"lastChunkCompletion",completionType,false);
        currentStatus=field(holderType,"currentGenStatus",statusType,false);
        allStatuses=field(holderType,"ALL_STATUSES",statusType.arrayType(),true);
        arrayHandle=field(holderType,"CHUNK_COMPLETION_ARRAY_HANDLE",VarHandle.class,true);
        completedChunk=field(completionType,"chunk",access,false);
        completedStatus=field(completionType,"genStatus",statusType,false);
        index=field(statusType,"index",int.class,false);
        wrapped=field(imposterType,"wrapped",chunkType,false);
        allowWrites=field(imposterType,"allowWrites",boolean.class,false);
        List<Field> fields=new ArrayList<>();
        for (String name:STATUS_NAMES) fields.add(field(statusType,name,statusType,true));
        canonicalStatuses=List.copyOf(fields);
    }

    BindingPlan read(Object holder,Object chunk,Resource resource) {
        exact(holder,holderType); exact(chunk,chunkType);
        Object[] nativeStatuses=(Object[])get(allStatuses,holderType);
        Object[] nativeCompletions=(Object[])get(completions,holder);
        if (nativeStatuses==null || nativeStatuses.getClass()!=statusType.arrayType() || nativeStatuses.length!=STATUS_NAMES.length
                || nativeCompletions==null || nativeCompletions.getClass()!=completionType.arrayType() || nativeCompletions.length!=STATUS_NAMES.length)
            throw new IllegalArgumentException("unsupported holder completion array shape");
        Object handle=get(arrayHandle,holderType);
        if (!(handle instanceof VarHandle vh) || vh.varType()!=completionType
                || !vh.coordinateTypes().equals(List.of(completionType.arrayType(),int.class)))
            throw new IllegalArgumentException("unsupported holder completion accessor");
        Set<Resource> resources=Set.of(resource);
        List<BindingPlan.Edge> edges=new ArrayList<>();
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        add(edges,holder,resources,completions,last,currentStatus);
        // Static writes are keyed by the actual declaring Class identity. Fix
        // that identity (rather than pretending it is an instance owner edge).
        fixed.add(new BindingPlan.FixedStorage(holderType,resources));
        fixed.add(new BindingPlan.FixedStorage(statusType,resources));
        fixed.add(new BindingPlan.FixedStorage(nativeStatuses,resources));
        fixed.add(new BindingPlan.FixedStorage(nativeCompletions,resources));
        // Record/wrapper owning fields are fixed; never recursively walk
        // their chunk or world referents. Retained old aliases remain fenced.
        for (int i=0;i<STATUS_NAMES.length;i++) {
            Object status=get(canonicalStatuses.get(i),statusType); exact(status,statusType);
            same(nativeStatuses[i],status);
            if (!Integer.valueOf(i).equals(get(index,status)))
                throw new IllegalArgumentException("canonical status index disagrees");
            add(edges,status,resources,index);
            Object completion=nativeCompletions[i]; exact(completion,completionType);
            same(get(completedStatus,completion),status);
            Object resolved=get(completedChunk,completion);
            if (i==STATUS_NAMES.length-1) same(resolved,chunk);
            else {
                exact(resolved,imposterType); same(get(wrapped,resolved),chunk);
                add(edges,resolved,resources,wrapped,allowWrites);
            }
            add(edges,completion,resources,completedChunk,completedStatus);
        }
        Object full=nativeStatuses[STATUS_NAMES.length-1]; same(get(currentStatus,holder),full);
        Object latest=get(last,holder); exact(latest,completionType);
        same(get(completedStatus,latest),full); same(get(completedChunk,latest),chunk);
        add(edges,latest,resources,completedChunk,completedStatus);
        return new BindingPlan(List.of(),edges,fixed);
    }
    /** Compose holder lookup metadata and BOTH section-reading alternatives
     * under the caller's one atomic native plan transaction. */
    BindingPlan readWithSections(Object holder, Object chunk, int x, int z, Collection<Integer> selected,
                                 Resource resource, PaperChunkSectionPlan sectionPlan) {
        BindingPlan lookup = read(holder,chunk,resource);
        BindingPlan canonical = sectionPlan.read(chunk,x,z,selected,resource);
        List<BindingPlan.Edge> edges = new ArrayList<>(lookup.edges()); edges.addAll(canonical.edges());
        List<BindingPlan.FixedStorage> fixed = new ArrayList<>(lookup.fixedStorage()); fixed.addAll(canonical.fixedStorage());
        Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Object completion : (Object[])get(completions,holder)) {
            Object alternative = get(completedChunk,completion);
            if (alternative == chunk || !seen.add(alternative)) continue;
            BindingPlan own = sectionPlan.readAlternative(alternative,chunk,x,z,selected,resource);
            edges.addAll(own.edges()); fixed.addAll(own.fixedStorage());
        }
        return new BindingPlan(canonical.storage(),edges,fixed);
    }

    private static void add(List<BindingPlan.Edge> edges,Object owner,Set<Resource> resources,Field... fields) {
        for (Field f:fields) edges.add(new BindingPlan.Edge(owner,f,resources,null));
    }
    private static void exact(Object value,Class<?> type) {
        if (value==null || value.getClass()!=type) throw new IllegalArgumentException("exact native completion type required: "+type.getName());
    }
    private static void same(Object value,Object expected) {
        if (value!=expected) throw new IllegalArgumentException("native completion identity disagrees");
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type,boolean isStatic) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if (f.getType()!=type || Modifier.isStatic(f.getModifiers())!=isStatic || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported completion field: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(Modifier.isStatic(f.getModifiers())?null:owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("completion field inaccessible",e); }
    }
}
