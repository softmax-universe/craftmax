package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned block-entity lookup/lifecycle projection, NOT complete container
 * custody. Terminal items, canonical block metadata, server/world registration
 * and private helper commits require separate qualification. Read only inside
 * bindAndAcquire's transaction, composing all halves/chunks before publication.
 * No native getter, map API, key hashCode/equals or value callback is invoked. */
final class PaperBlockEntityPlan {
    record Position(int x, int y, int z) {}
    record Target(Position position, Object entity) { Target { Objects.requireNonNull(position); } }
    private static final String N="net.minecraft.", C=N+"world.level.chunk.", B=N+"world.level.block.entity.";
    private final Class<?> chunkType, worldType, entityType, positionType, nodeType, linkedNodeType;
    private final Set<Class<?>> containers;
    private final Field chunkLevel, chunkX, chunkZ, members, pending, captured;
    private final Field entityWorld, entityPosition, removed, state, px, py, pz;
    private final Field table, size, nodeHash, nodeKey, nodeValue, nodeNext;
    private final Field accessOrder, head, tail, before, after;
    private final int maxBuckets, maxEntries;

    PaperBlockEntityPlan(Object chunk, int maxBuckets, int maxEntries) throws ReflectiveOperationException {
        if (maxBuckets<=0 || maxEntries<=0) throw new IllegalArgumentException("positive membership bounds required");
        this.maxBuckets=maxBuckets; this.maxEntries=maxEntries;
        ClassLoader loader=Objects.requireNonNull(chunk).getClass().getClassLoader();
        chunkType=pin(loader,C+"LevelChunk","a307816d260e7006da972167e26aefd23ef1a609aa443b53830cac5f70675aef");
        Class<?> access=pin(loader,C+"ChunkAccess","62e7cb3fe53f677550f5abdda7f775135f789cd9aae66b80e0fd2c2ad7a3d697");
        worldType=pin(loader,N+"server.level.ServerLevel","811b632ad400969de05b94af05475bdc654b0ef5f58f9049a0f5f0ff69e1591e");
        Class<?> level=pin(loader,N+"world.level.Level","945332f30a3a7db4279c0095160c91411fb56eccab2a1824ab83aec948ae03a2");
        entityType=pin(loader,B+"BlockEntity","0db62d7b1d2f4e06e7ec0446b2458bb1c4631255a17f553777e1c6b5d976ee02");
        positionType=pin(loader,N+"core.BlockPos","84d8aef096fe7e4e04d10db4040b57d7325b309c9f7312d310b02b0d4a061c36");
        Class<?> vec=pin(loader,N+"core.Vec3i","471fcf4f8b0668ddf96baf807449270870330e8e8f70bff32e101f4fafebcbc7");
        containers=Set.of(pin(loader,B+"ChestBlockEntity","f55ed8b614eb3ec375d33017f59187b83d7598b9831c1586f5cc58a9480a4c76"),
            pin(loader,B+"BarrelBlockEntity","93b0dc4fba78c2dea4b633d8fa3dfc460d39cd029c0f7dd62bc1b63cd658d1bd"),
            pin(loader,B+"ShulkerBoxBlockEntity","fd3d90ed3333246ac62eda0342114017b2732b90b193b837820491e4f8465e74"));
        if (chunkType.getSuperclass()!=access || positionType.getSuperclass()!=vec || !level.isAssignableFrom(worldType))
            throw new IllegalArgumentException("unsupported membership ancestry");
        chunkLevel=field(chunkType,"level",worldType); chunkX=field(access,"locX",int.class); chunkZ=field(access,"locZ",int.class);
        members=field(access,"blockEntities",Map.class); pending=field(access,"pendingBlockEntities",Map.class);
        captured=field(level,"capturedTileEntities",Map.class);
        entityWorld=field(entityType,"level",level); entityPosition=field(entityType,"worldPosition",positionType);
        removed=field(entityType,"remove",boolean.class);
        state=field(entityType,"blockState",Class.forName(N+"world.level.block.state.BlockState",false,loader));
        px=field(vec,"x",int.class); py=field(vec,"y",int.class); pz=field(vec,"z",int.class);
        nodeType=Class.forName("java.util.HashMap$Node",false,null);
        linkedNodeType=Class.forName("java.util.LinkedHashMap$Entry",false,null);
        table=field(HashMap.class,"table",nodeType.arrayType()); size=field(HashMap.class,"size",int.class);
        nodeHash=field(nodeType,"hash",int.class); nodeKey=field(nodeType,"key",Object.class);
        nodeValue=field(nodeType,"value",Object.class); nodeNext=field(nodeType,"next",nodeType);
        accessOrder=field(LinkedHashMap.class,"accessOrder",boolean.class);
        head=field(LinkedHashMap.class,"head",linkedNodeType); tail=field(LinkedHashMap.class,"tail",linkedNodeType);
        before=field(linkedNodeType,"before",linkedNodeType); after=field(linkedNodeType,"after",linkedNodeType);
    }

    BindingPlan read(Object chunk, Object world, Collection<Target> targets, Resource resource) {
        exact(chunk,chunkType); exact(world,worldType); same(get(chunkLevel,chunk),world);
        if (targets.isEmpty() || targets.size()>maxEntries) throw new IllegalArgumentException("bounded nonempty targets required");
        Set<Resource> resources=Set.of(resource);
        List<BindingPlan.Edge> edges=new ArrayList<>(); List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        Map<Position,Object> live=projectMap(get(members,chunk),resources,fixed);
        Map<Position,Object> queued=projectMap(get(pending,chunk),resources,fixed);
        Map<Position,Object> overrides=projectMap(get(captured,world),resources,fixed);
        add(edges,chunk,resources,chunkLevel,chunkX,chunkZ,members,pending); add(edges,world,resources,captured);
        Set<Position> selected=new HashSet<>();
        int x=(Integer)get(chunkX,chunk), z=(Integer)get(chunkZ,chunk);
        for (Target target:targets) {
            Position p=target.position();
            if (!selected.add(p) || p.x()>>4!=x || p.z()>>4!=z)
                throw new IllegalArgumentException("duplicate or out-of-chunk target");
            // Do not admit a selected pending/captured entry even when its value
            // happens to equal the live entity. Future promotion is not authority.
            if (queued.containsKey(p) || overrides.containsKey(p))
                throw new IllegalArgumentException("selected pending/captured block entity");
            same(live.get(p),target.entity());
            Object entity=target.entity();
            if (entity==null) continue;
            if (!containers.contains(entity.getClass()) || !entityType.isInstance(entity)
                    || !Boolean.FALSE.equals(get(removed,entity)))
                throw new IllegalArgumentException("unsupported or removed native container");
            same(get(entityWorld,entity),world);
            if (!position(get(entityPosition,entity)).equals(p)) throw new IllegalArgumentException("entity position disagrees");
            add(edges,entity,resources,entityWorld,entityPosition,removed,state);
            fixed.add(new BindingPlan.FixedStorage(get(entityPosition,entity),resources));
        }
        return new BindingPlan(List.of(),edges,fixed);
    }

    private Map<Position,Object> projectMap(Object map, Set<Resource> resources, List<BindingPlan.FixedStorage> fixed) {
        if (map!=null && map.getClass().getName().equals("it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap")) {
            try { return new PaperFastutilRegistryPlan(map,maxBuckets,maxEntries).read(map,this::position,resources,fixed); }
            catch (ReflectiveOperationException e) { throw new IllegalArgumentException("unsupported native membership map",e); }
        }
        if (map==null || map.getClass()!=HashMap.class && map.getClass()!=LinkedHashMap.class)
            throw new IllegalArgumentException("exact supported membership map required");
        boolean linked=map.getClass()==LinkedHashMap.class;
        if (linked && !Boolean.FALSE.equals(get(accessOrder,map)))
            throw new IllegalArgumentException("access-order membership map not supported");
        int count=(Integer)get(size,map);
        if (count<0 || count>maxEntries) throw new IllegalArgumentException("membership entry bound exceeded");
        Object[] buckets=(Object[])get(table,map);
        if (buckets==null && count!=0 || buckets!=null && (buckets.getClass()!=nodeType.arrayType()
                || buckets.length==0 || buckets.length>maxBuckets || (buckets.length & (buckets.length-1))!=0))
            throw new IllegalArgumentException("unsupported membership table capacity");
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        Map<Position,Object> result=new HashMap<>();
        fixed.add(new BindingPlan.FixedStorage(map,resources));
        if (buckets!=null) {
            fixed.add(new BindingPlan.FixedStorage(buckets,resources));
            for (int i=0;i<buckets.length;i++) for (Object node=buckets[i];node!=null;node=get(nodeNext,node)) {
                if (node.getClass()!=(linked?linkedNodeType:nodeType) || !seen.add(node) || seen.size()>maxEntries)
                    throw new IllegalArgumentException("unsupported membership node, cycle or bound");
                Object key=get(nodeKey,node), value=get(nodeValue,node); Position p=position(key);
                int hash=(p.y()+p.z()*31)*31+p.x(); hash^=hash>>>16;
                if (!Integer.valueOf(hash).equals(get(nodeHash,node)) || (hash & (buckets.length-1))!=i
                        || value==null || result.putIfAbsent(p,value)!=null)
                    throw new IllegalArgumentException("membership hash, bucket, duplicate or value disagrees");
                fixed.add(new BindingPlan.FixedStorage(node,resources));
                fixed.add(new BindingPlan.FixedStorage(key,resources));
            }
        }
        if (seen.size()!=count) throw new IllegalArgumentException("membership size disagrees");
        if (linked) {
            Set<Object> ordered=Collections.newSetFromMap(new IdentityHashMap<>()); Object previous=null;
            for (Object node=get(head,map);node!=null;node=get(after,node)) {
                if (!seen.contains(node) || !ordered.add(node) || get(before,node)!=previous)
                    throw new IllegalArgumentException("membership order links disagree");
                previous=node;
            }
            if (ordered.size()!=count || get(tail,map)!=previous) throw new IllegalArgumentException("membership order endpoints disagree");
        }
        return result;
    }
    private Position position(Object key) {
        exact(key,positionType);
        return new Position((Integer)get(px,key),(Integer)get(py,key),(Integer)get(pz,key));
    }
    private static void add(List<BindingPlan.Edge> edges,Object owner,Set<Resource> resources,Field... fields) {
        for (Field f:fields) edges.add(new BindingPlan.Edge(owner,f,resources,null));
    }
    private static void exact(Object value,Class<?> type) {
        if (value==null || value.getClass()!=type) throw new IllegalArgumentException("exact native membership type required: "+type.getName());
    }
    private static void same(Object value,Object expected) {
        if (value!=expected) throw new IllegalArgumentException("native membership identity disagrees");
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if (f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported membership field: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("membership field inaccessible",e); }
    }
}
