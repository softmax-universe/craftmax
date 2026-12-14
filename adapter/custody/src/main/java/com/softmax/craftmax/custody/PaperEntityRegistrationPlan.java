package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned helper identity lookup projection, not complete server admission.
 * Both authoritative ID and UUID lookup alternatives, world/lookup backlinks,
 * original wrapper and lifecycle interpretation are fixed dependencies of ALL
 * consuming resources. Values in the registries are identities, not whole entity
 * graphs. Compose inside the complete binder's ONE atomic supplier. Spatial and
 * iteration registries and server/plugin registration still need composition. */
final class PaperEntityRegistrationPlan {
    private static final String E="net.minecraft.world.entity.", C="org.bukkit.craftbukkit.entity.";
    private static final String L="ca.spottedleaf.moonrise.patches.chunk_system.level.entity.";
    private final Class<?> craft, entity, world, lookup, serverLookup, status;
    private final Map<Class<?>,Class<?>> wrappers=new IdentityHashMap<>();
    private final Field handle, wrapper, level, id, uuid, valid, removed, chunkStatus, updating;
    private final Field worldLookup, lookupWorld, serverWorld, byId, byUuid;
    private final int maxBuckets, maxEntries;
    private final JdkUuidRegistryPlan uuids;
    private final Class<?> visibility;
    private final Field ordinal,accessible,ticking;

    PaperEntityRegistrationPlan(Object helper,int maxBuckets,int maxEntries) throws ReflectiveOperationException {
        if(maxBuckets<=0 || maxEntries<=0) throw new IllegalArgumentException("positive entity registry bounds required");
        this.maxBuckets=maxBuckets;this.maxEntries=maxEntries;
        ClassLoader loader=helper.getClass().getClassLoader();
        craft=pin(loader,C+"CraftEntity","e5764849bde6b5448a6c284545d9372a218ecdf8952422859778a27895821cad");
        entity=pin(loader,E+"Entity","a85c90ac98d621419f698230cf6cc45be9c25cf84e3c89fd7235770c308b98ab");
        Class<?> baseWorld=pin(loader,"net.minecraft.world.level.Level","945332f30a3a7db4279c0095160c91411fb56eccab2a1824ab83aec948ae03a2");
        world=pin(loader,"net.minecraft.server.level.ServerLevel","811b632ad400969de05b94af05475bdc654b0ef5f58f9049a0f5f0ff69e1591e");
        lookup=pin(loader,L+"EntityLookup","5bfbc8949247a3cc7476fd35ac134886ceea75cd9cc4f11cffd440ba8d5deee2");
        serverLookup=pin(loader,L+"server.ServerEntityLookup","4bc1216f23bc40ba48874744b8242c60d997a4e50f23c879b72a190583f7e437");
        status=pin(loader,"net.minecraft.server.level.FullChunkStatus","32dd3a3c92fb8bfd774e049d267e81579972d9e89d0950d0fe5a0486db548a10");
        visibility=pin(loader,"net.minecraft.world.level.entity.Visibility","200409a27b932b4d3946584a2bf52643f70c19fb71777a720160f144498034e9");
        ordinal=field(Enum.class,"ordinal",int.class);accessible=field(visibility,"accessible",boolean.class);ticking=field(visibility,"ticking",boolean.class);
        helper(loader,"animal.allay.Allay","CraftAllay","870f2a15052be5ad38fc5a2916b406bc9570d10ebd02b098a8eb41bb64775bb1","2fd0f1edc2b272cc335ee91fa9a7b084b340aae533e1637e4d3e0884c87cb0c3");
        helper(loader,"animal.IronGolem","CraftIronGolem","80ba8d357232f4930a9da9a0634f9765a093177d19168bf5701c1b205a46687e","adacf325d1241d3f41c7e6b597ccf35349854c0a38df3018bf52100825acabb4");
        handle=field(craft,"entity",entity); wrapper=field(entity,"bukkitEntity",craft);
        level=field(entity,"level",baseWorld);id=field(entity,"id",int.class);uuid=field(entity,"uuid",UUID.class);
        valid=field(entity,"valid",boolean.class);removed=field(entity,"removalReason",Class.forName(E+"Entity$RemovalReason",false,loader));
        chunkStatus=field(entity,"chunkStatus",status);updating=field(entity,"updatingSectionStatus",boolean.class);
        worldLookup=field(baseWorld,"entityLookup",lookup);lookupWorld=field(lookup,"world",baseWorld);
        serverWorld=field(serverLookup,"serverWorld",world);
        byId=field(lookup,"entityById",Class.forName(LongRegistry.NAME,false,loader));
        byUuid=field(lookup,"entityByUUID",ConcurrentHashMap.class);
        uuids=new JdkUuidRegistryPlan(maxBuckets,maxEntries);
    }
    // Keep the production dependency literal independent of test classes.
    private static final class LongRegistry {
        static final String NAME="ca.spottedleaf.concurrentutil.map.ConcurrentLong2ReferenceChainedHashTable";
    }
    private void helper(ClassLoader loader,String nativeName,String wrapperName,String nativeHash,String wrapperHash) throws ClassNotFoundException {
        Class<?> type=pin(loader,E+nativeName,nativeHash), api=pin(loader,C+wrapperName,wrapperHash);
        if(!entity.isAssignableFrom(type) || !craft.isAssignableFrom(api)) throw new IllegalArgumentException("unsupported helper ancestry");
        wrappers.put(api,type);
    }
    BindingPlan read(Object helper,Object expectedWorld,Set<Resource> consumers) {
        if(helper==null || !wrappers.containsKey(helper.getClass())) throw new IllegalArgumentException("exact pinned helper wrapper required");
        Object nativeEntity=get(handle,helper);exact(nativeEntity,wrappers.get(helper.getClass()));exact(expectedWorld,world);
        same(get(wrapper,nativeEntity),helper);same(get(level,nativeEntity),expectedWorld);
        if(!Boolean.TRUE.equals(get(valid,nativeEntity)) || get(removed,nativeEntity)!=null || !Boolean.FALSE.equals(get(updating,nativeEntity)))
            throw new IllegalArgumentException("helper removed, invalid or changing section status");
        Object fullStatus=get(chunkStatus,nativeEntity);exact(fullStatus,status);
        List<Object> interpretation=interpretation(fullStatus);
        Object nativeLookup=get(worldLookup,expectedWorld);exact(nativeLookup,serverLookup);
        if(serverLookup.getSuperclass()!=lookup) throw new IllegalArgumentException("unsupported lookup ancestry");
        same(get(lookupWorld,nativeLookup),expectedWorld);same(get(serverWorld,nativeLookup),expectedWorld);
        Object idMap=get(byId,nativeLookup),uuidMap=get(byUuid,nativeLookup), key=get(uuid,nativeEntity);
        exact(key,UUID.class);
        if(idMap==null || uuidMap==null) throw new IllegalArgumentException("missing authoritative entity lookup");
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("entity lookup needs consumers");
        List<BindingPlan.Edge> edges=new ArrayList<>();List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        try {
            for(Resource resource:resources) {
                BindingPlan ids=new PaperLongRegistryPlan(idMap,maxBuckets,maxEntries).read(idMap,(Integer)get(id,nativeEntity),nativeEntity,resource);
                edges.addAll(ids.edges());fixed.addAll(ids.fixedStorage());
            }
        } catch(ReflectiveOperationException failure) { throw new IllegalArgumentException("unsupported entity ID registry",failure); }
        BindingPlan ids=uuids.read(uuidMap,(UUID)key,nativeEntity,resources);edges.addAll(ids.edges());fixed.addAll(ids.fixedStorage());
        add(edges,helper,resources,handle);
        add(edges,nativeEntity,resources,wrapper,level,id,uuid,valid,removed,chunkStatus,updating);
        add(edges,expectedWorld,resources,worldLookup);
        add(edges,nativeLookup,resources,lookupWorld,serverWorld,byId,byUuid);
        for(Object dependency:interpretation) fixed.add(new BindingPlan.FixedStorage(dependency,resources));
        return new BindingPlan(List.of(),edges,fixed);
    }
    /** Native get(ID/UUID) masks through ordinal thresholds and Visibility flags.
     * Names alone do not qualify these mutable interpretation objects. */
    private List<Object> interpretation(Object selected) {
        List<Object> fixed=new ArrayList<>(List.of(status,visibility));
        int selectedIndex=-1;
        try {
            String[] names={"INACCESSIBLE","FULL","BLOCK_TICKING","ENTITY_TICKING"};
            for(int i=0;i<names.length;i++) {
                Object value=constant(status,names[i]);
                if((Integer)get(ordinal,value)!=i) throw new IllegalArgumentException("noncanonical full status ordinal");
                if(value==selected) selectedIndex=i;fixed.add(value);
            }
            String[] namesVisibility={"HIDDEN","TRACKED","TICKING"};
            for(int i=0;i<namesVisibility.length;i++) {
                Object value=constant(visibility,namesVisibility[i]);
                if((Integer)get(ordinal,value)!=i || !Boolean.valueOf(i>0).equals(get(accessible,value))
                        || !Boolean.valueOf(i==2).equals(get(ticking,value))) throw new IllegalArgumentException("noncanonical visibility interpretation");
                fixed.add(value);
            }
        } catch(ReflectiveOperationException failure) { throw new IllegalArgumentException("unsupported lookup interpretation",failure); }
        if(selectedIndex<1) throw new IllegalArgumentException("helper lookup is inaccessible");
        return fixed;
    }
    private static Object constant(Class<?> type,String name) throws ReflectiveOperationException {
        Field f=type.getDeclaredField(name);
        if(f.getType()!=type || !Modifier.isStatic(f.getModifiers()) || !Modifier.isFinal(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported native enum constant");
        Object value=f.get(null);exact(value,type);return value;
    }
    private static void add(List<BindingPlan.Edge> edges,Object owner,Set<Resource> resources,Field... fields) {
        for(Field field:fields) edges.add(new BindingPlan.Edge(owner,field,resources,null));
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader);NativeInputs.verify(type,hash);return type;
    }
    private static Field field(Class<?> type,String name,Class<?> expected) throws NoSuchFieldException {
        Field field=type.getDeclaredField(name);
        if(field.getType()!=expected || Modifier.isStatic(field.getModifiers()) || !field.trySetAccessible()) throw new IllegalArgumentException("unsupported entity field: "+field);
        return field;
    }
    private static Object get(Field field,Object owner) {
        try { return field.get(owner); } catch(IllegalAccessException failure) { throw new IllegalStateException("entity field inaccessible",failure); }
    }
    private static void exact(Object value,Class<?> type) {
        if(value==null || value.getClass()!=type) throw new IllegalArgumentException("exact native entity registration required: "+type.getName());
    }
    private static void same(Object actual,Object expected) {
        if(actual!=expected) throw new IllegalArgumentException("native helper registration disagrees");
    }
}
