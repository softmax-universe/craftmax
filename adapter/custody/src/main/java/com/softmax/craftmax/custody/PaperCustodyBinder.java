package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Real adapter admission entry, NOT complete coverage qualification. The
 * production ledger independently refuses these candidate plans while native
 * registration/interpretation/writer qualification is incomplete. No public
 * caller may submit roots, resource names, readers or a writer predicate.
 * A selected region comes from the registered Body, not the transport caller.
 * Reserve inventory authority is the original serialized PDC, not temporary
 * ItemStacks produced by deserialization. */
final class PaperCustodyBinder {
    private static final String A="com.softmax.craftmax.adapter.paper.";
    private static final StackWalker WALKER=StackWalker.getInstance(StackWalker.Option.RETAIN_CLASS_REFERENCE);
    private final CustodyAdmission admission;
    private final NativeIdentities identities=new NativeIdentities(65_536);
    private record ItemProfile(NativeGraph items,NativeGraph tags,PaperContainerTerminalPlan containers) {}
    private final IdentityHashMap<ClassLoader,ItemProfile> itemProfiles=new IdentityHashMap<>();
    private final IdentityHashMap<ClassLoader,PaperChunkSectionPlan> sectionProfiles=new IdentityHashMap<>();

    PaperCustodyBinder(CustodyAdmission admission) { this.admission=Objects.requireNonNull(admission); }

    boolean begin(Object inventory) {
        Registration registration=registered(inventory,"beginInstruction");
        try {
            // Incoming acts do not yet carry a server-associated instruction
            // generation. Never let a later selected event grant a successor
            // that delayed work from the old instruction could adopt.
            admission.beginFirst(registration.helper(),()->{
                Registration current=registered(inventory,"beginInstruction");
                if(current.helper()!=registration.helper() || current.body()!=registration.body()
                        || current.plugin()!=registration.plugin() || current.manager()!=registration.manager())
                    throw new IllegalArgumentException("adapter registration changed before native admission");
                return candidate(current);
            });
            return true;
        } catch (IllegalArgumentException | IllegalStateException refused) {
            // Unsupported admission is not enforcement loss. In particular this
            // must NOT clear the old closed mapping or fall back to a fresh lease.
            return false;
        }
    }

    private record Registration(Object inventory,Object helper,Object plugin,Object manager,Object body) {}

    /** Authenticate BOTH the exact adapter entry frame and its real registered
     * Body/inventory membership before allowing an instruction transition. A
     * plugin's lookalike class, equal ID or detached inventory is insufficient.
     * This is only entry authentication; the candidate plan below is not yet a
     * complete continuous projection of all server/helper registries. */
    private Registration registered(Object inventory,String entry) {
        Objects.requireNonNull(inventory);
        Class<?> type=inventory.getClass();
        if (!type.getName().equals(A+"HelperInventory") || !NativeInputs.observed(type))
            throw new IllegalArgumentException("unobserved adapter inventory");
        if (!WALKER.walk(frames->frames.anyMatch(frame->frame.getDeclaringClass()==type
                && frame.getMethodName().equals(entry) && frame.getDescriptor().equals("()Z"))))
            throw new IllegalArgumentException("native adapter admission entry required");
        try {
            ClassLoader loader=type.getClassLoader();
            Class<?> pluginType=Class.forName(A+"AdapterPlugin",false,loader);
            Class<?> api=Class.forName("org.bukkit.Bukkit",false,loader);
            if(!Boolean.TRUE.equals(api.getMethod("isPrimaryThread").invoke(null)))
                throw new IllegalArgumentException("native server thread required");
            Object plugins=api.getMethod("getPluginManager").invoke(null);
            Object plugin=plugins.getClass().getMethod("getPlugin",String.class).invoke(plugins,"CraftmaxAdapter");
            if (plugin==null || plugin.getClass()!=pluginType || !NativeInputs.observed(pluginType)
                    || !Boolean.TRUE.equals(pluginType.getMethod("isEnabled").invoke(plugin)))
                throw new IllegalArgumentException("adapter is not registered and enabled");
            Object manager=get(field(pluginType,"helpers"),plugin);
            Class<?> managerType=Class.forName(A+"HelperBodies",false,loader);
            requireInstructionOrigin(type,managerType);
            if (manager==null || manager.getClass()!=managerType || get(field(managerType,"plugin"),manager)!=plugin)
                throw new IllegalArgumentException("registered helper manager disagrees");
            Object values=get(field(managerType,"bodies"),manager);
            if (values==null || values.getClass()!=LinkedHashMap.class || ((Map<?,?>)values).size()>65_536)
                throw new IllegalArgumentException("unsupported helper registry");
            Object helper=get(field(type,"body"),inventory), found=null;
            Class<?> bodyType=Class.forName(A+"HelperBodies$Body",false,loader);
            for (var item:((Map<?,?>)values).entrySet()) {
                Object body=item.getValue();
                if (item.getKey()==null || item.getKey().getClass()!=String.class || body==null || body.getClass()!=bodyType)
                    throw new IllegalArgumentException("unsupported registered body");
                if (get(field(bodyType,"inventory"),body)!=inventory) continue;
                if (found!=null || get(field(bodyType,"entity"),body)!=helper
                        || !item.getKey().equals(get(field(bodyType,"id"),body)))
                    throw new IllegalArgumentException("helper registration disagrees");
                found=body;
            }
            if (found==null) throw new IllegalArgumentException("detached helper inventory");
            return new Registration(inventory,helper,plugin,manager,found);
        } catch (ReflectiveOperationException failure) {
            throw new IllegalArgumentException("unsupported registered adapter",failure);
        }
    }

    private static void requireInstructionOrigin(Class<?> inventory,Class<?> manager) {
        boolean allowed=WALKER.walk(frames->{
            Iterator<StackWalker.StackFrame> cursor=frames.iterator();boolean seen=false;
            while(cursor.hasNext()) {
                var frame=cursor.next();Class<?> type=frame.getDeclaringClass();
                if(!seen) { if(type==inventory && frame.getMethodName().equals("beginInstruction")) seen=true;continue; }
                if(type.getClassLoader()==null) continue;
                if(type==manager) return frame.getMethodName().equals("heard")
                    && frame.getDescriptor().equals("(Ljava/util/UUID;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V");
                return type.getEnclosingClass()==manager && type.isAnonymousClass() && NativeInputs.observed(type)
                    && frame.getMethodName().equals("chosen")
                    && frame.getDescriptor().equals("(Ljava/lang/String;Ljava/lang/String;Ljava/util/Map;)V");
            }
            return false;
        });
        if(!allowed) throw new IllegalArgumentException("registered selected-region instruction origin required");
    }

    /** Run ONLY inside the atomic boundary supplier. Resolve ordinary live roots
     * first, then compose native section/holder/membership and original equipment
     * + PDC storage in ONE candidate. Incomplete profiles must fail as a whole.
     * No stripped prototype, fixture ledger, or test support is used here. */
    private CustodyAdmission.Resolved candidate(Registration registration) {
        try {
            Object helper=registration.helper(); ClassLoader loader=helper.getClass().getClassLoader();
            Class<?> craftEntity=pin(loader,"org.bukkit.craftbukkit.entity.CraftEntity",
                "e5764849bde6b5448a6c284545d9372a218ecdf8952422859778a27895821cad");
            if (!craftEntity.isInstance(helper)) throw new IllegalArgumentException("unsupported helper wrapper");
            Object entity=get(field(craftEntity,"entity"),helper);
            Class<?> entityType=pin(loader,"net.minecraft.world.entity.Entity",
                "a85c90ac98d621419f698230cf6cc45be9c25cf84e3c89fd7235770c308b98ab");
            Class<?> living=pin(loader,"net.minecraft.world.entity.LivingEntity",
                "9228691006c21c596faa7622b2e5761cea6bfa34e139ac9328ad8732cbabdf5a");
            if (!living.isInstance(entity)) throw new IllegalArgumentException("unsupported native helper");
            Object nativeWorld=get(field(entityType,"level"),entity);
            Class<?> level=pin(loader,"net.minecraft.world.level.Level",
                "945332f30a3a7db4279c0095160c91411fb56eccab2a1824ab83aec948ae03a2");
            Object world=get(field(level,"world"),nativeWorld);
            Class<?> craftWorld=pin(loader,"org.bukkit.craftbukkit.CraftWorld",
                "7be0a7791b373c4aeb4ce8de3986fb98423c4c1c79d6a18aee05ef646e90f59c");
            if (world==null || world.getClass()!=craftWorld || get(field(craftWorld,"world"),world)!=nativeWorld)
                throw new IllegalArgumentException("world wrapper backlink disagrees");
            Object region=get(field(registration.body().getClass(),"region"),registration.body());
            int[] bounds=region(region);
            long worldId=identity(nativeWorld), helperId=identity(entity);
            List<BindingPlan> plans=new ArrayList<>();
            Resource equipmentResource=new Resource("native-equipment",Long.toString(helperId));
            Resource pdcResource=new Resource("native-pdc",Long.toString(helperId));
            Object pdc=get(field(craftEntity,"persistentDataContainer"),helper);
            ItemProfile profile=itemProfiles.get(loader);
            if(profile==null) {
                if(itemProfiles.size()>=256) throw new IllegalStateException("native profile capacity exhausted");
                NativeGraph itemGraph=new NativeGraph(new PaperItemGraph(loader,8192),32768,65536);
                NativeGraph tagGraph=new NativeGraph(new PaperPdcGraph(pdc.getClass(),8192),32768,65536);
                profile=new ItemProfile(itemGraph,tagGraph,new PaperContainerTerminalPlan(loader,itemGraph,tagGraph));
                itemProfiles.put(loader,profile);
            }
            NativeGraph items=profile.items(),tags=profile.tags();
            plans.add(new BindingPlan(List.of(),List.of(
                new BindingPlan.Edge(entity,field(living,"equipment"),Set.of(equipmentResource),items),
                new BindingPlan.Edge(helper,field(craftEntity,"persistentDataContainer"),Set.of(pdcResource),tags),
                new BindingPlan.Edge(helper,field(craftEntity,"entity"),Set.of(equipmentResource,pdcResource),null),
                new BindingPlan.Edge(entity,field(entityType,"level"),Set.of(equipmentResource,pdcResource),null))));
            Map<Long,Object> chunks=new LinkedHashMap<>();
            Map<Long,Set<Integer>> sections=new LinkedHashMap<>();
            Map<Long,List<PaperBlockEntityPlan.Target>> targets=new LinkedHashMap<>();
            Class<?> serverLevel=Class.forName("net.minecraft.server.level.ServerLevel",false,loader);
            Object cache=get(field(serverLevel,"chunkSource"),nativeWorld);
            Object fullChunks=get(field(cache.getClass(),"fullChunks"),cache);
            Method lookup=fullChunks.getClass().getMethod("get",long.class);
            Method at=craftWorld.getMethod("getBlockAt",int.class,int.class,int.class);
            int minimum=(Integer)craftWorld.getMethod("getMinHeight").invoke(world);
            int maximum=(Integer)craftWorld.getMethod("getMaxHeight").invoke(world);
            if(bounds[1]<minimum || bounds[4]>=maximum) throw new IllegalArgumentException("region outside native world");
            List<BindingPlan.Block> blocks=new ArrayList<>();
            for(int x=bounds[0];x<=bounds[3];x++) for(int y=bounds[1];y<=bounds[4];y++) for(int z=bounds[2];z<=bounds[5];z++) {
                int cx=x>>4,cz=z>>4; long key=(cx&0xffffffffL)|((cz&0xffffffffL)<<32);
                Object chunk=chunks.get(key);
                if(chunk==null) {
                    // Resolve only the existing authoritative full-chunk entry.
                    // CraftChunk has no zero-argument getHandle on pinned Paper;
                    // its status-taking getter may load/promote and is not used.
                    chunk=lookup.invoke(fullChunks,key);
                    if(chunk==null) throw new IllegalArgumentException("region chunk is unloaded");
                    chunks.put(key,chunk);
                }
                sections.computeIfAbsent(key,ignored->new TreeSet<>()).add((y>>4)-(minimum>>4));
                Resource resource=worldResource(worldId,cx,cz);
                Object block=at.invoke(world,x,y,z);
                blocks.add(new BindingPlan.Block(block,Set.of(resource)));
                // Read exact live/pending membership, not CraftBlockState snapshots.
                Map<?,?> members=(Map<?,?>)get(field(chunk.getClass().getSuperclass(),"blockEntities"),chunk);
                Object entityAt=null;
                for(var entry:members.entrySet()) {
                    Object pos=entry.getKey(); Class<?> vec=pos.getClass().getSuperclass();
                    if((Integer)get(field(vec,"x"),pos)==x && (Integer)get(field(vec,"y"),pos)==y
                            && (Integer)get(field(vec,"z"),pos)==z) { entityAt=entry.getValue(); break; }
                }
                // Compose exact original single-barrel storage in this SAME
                // supplier. Other entities, either chest half and unsupported
                // ordinary items still refuse the whole candidate, never narrow it.
                if(entityAt!=null) {
                    long containerId=identity(entityAt);
                    plans.add(profile.containers().read(entityAt,resource,
                        new Resource("native-container-items",Long.toString(containerId)),
                        new Resource("native-container-pdc",Long.toString(containerId))));
                }
                targets.computeIfAbsent(key,ignored->new ArrayList<>()).add(
                    new PaperBlockEntityPlan.Target(new PaperBlockEntityPlan.Position(x,y,z),entityAt));
            }
            for(var entry:chunks.entrySet()) {
                long key=entry.getKey(); int x=(int)key,z=(int)(key>>>32); Object chunk=entry.getValue();
                Resource resource=worldResource(worldId,x,z);
                PaperChunkSectionPlan sectionPlan=sectionProfiles.get(loader);
                if(sectionPlan==null) {
                    if(sectionProfiles.size()>=256) throw new IllegalStateException("native section profile capacity exhausted");
                    sectionPlan=new PaperChunkSectionPlan(chunk,64);sectionProfiles.put(loader,sectionPlan);
                }
                plans.add(new PaperChunkRegistrationPlan(chunk,65536,32768)
                    .readWithSections(chunk,nativeWorld,x,z,sections.get(key),resource,sectionPlan));
                plans.add(new PaperBlockEntityPlan(chunk,65536,32768).read(chunk,nativeWorld,targets.get(key),resource));
            }
            Set<Resource> allResources=new HashSet<>(Set.of(equipmentResource,pdcResource));
            for(BindingPlan.Block block:blocks) allResources.addAll(block.resources());
            for(BindingPlan nativePlan:plans) allResources.addAll(nativePlan.resources());
            // Bind BOTH native lookup alternatives and original lifecycle/backlinks
            // in the SAME supplier as world/equipment/PDC, for every consumer.
            plans.add(new PaperEntityRegistrationPlan(helper,65536,32768).read(helper,nativeWorld,allResources));
            BindingPlan plan=join(plans,blocks);
            // Exact reserve-PDC paths are now implemented, not a package or
            // caller permit. This partial policy still DENIES equipment/world
            // writes. The independent production coverage gate remains OFF;
            // constructing a candidate is not a complete native qualification.
            return new CustodyAdmission.Resolved(plan,
                new PaperInventoryWriter(registration.inventory().getClass(),pdc.getClass()));
        } catch (ReflectiveOperationException | java.io.IOException | java.security.NoSuchAlgorithmException failure) {
            throw new IllegalArgumentException("unsupported native custody candidate",failure);
        }
    }

    private static BindingPlan join(List<BindingPlan> plans,List<BindingPlan.Block> blocks) {
        List<BindingPlan.Storage> storage=new ArrayList<>(); List<BindingPlan.Edge> edges=new ArrayList<>();
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        for(BindingPlan plan:plans) { storage.addAll(plan.storage());edges.addAll(plan.edges());fixed.addAll(plan.fixedStorage()); }
        return new BindingPlan(storage,edges,fixed,blocks);
    }
    private long identity(Object value) { return identities.identity(value); }
    private static Resource worldResource(long world,int x,int z) {
        return new Resource("native-chunk",world+"/"+x+"/"+z);
    }
    private static int[] region(Object box) throws ReflectiveOperationException {
        if(box==null || !box.getClass().getName().equals("com.softmax.craftmax.adapter.core.RegionSelection$Box")
                || !NativeInputs.observed(box.getClass())) throw new IllegalArgumentException("registered selected region required");
        Object min=get(field(box.getClass(),"min"),box),max=get(field(box.getClass(),"max"),box);
        if(min==null || max==null || min.getClass()!=max.getClass() || !NativeInputs.observed(min.getClass()))
            throw new IllegalArgumentException("unsupported region points");
        int[] result=new int[6]; int i=0;
        for(Object point:List.of(min,max)) for(String axis:List.of("x","y","z")) result[i++]=(Integer)get(field(point.getClass(),axis),point);
        long volume=1;
        for(i=0;i<3;i++) { long width=(long)result[i+3]-result[i]+1;
            if(width<=0 || width>96 || result[i+3]==Integer.MAX_VALUE) throw new IllegalArgumentException("bounded region required");
            volume*=width;
        }
        if(volume>96) throw new IllegalArgumentException("region exceeds selected-cell bound");
        return result;
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader);NativeInputs.verify(type,hash);return type;
    }
    private static Field field(Class<?> type,String name) throws NoSuchFieldException {
        Field field=type.getDeclaredField(name);
        if(Modifier.isStatic(field.getModifiers()) || !field.trySetAccessible()) throw new IllegalArgumentException("unsupported native field");
        return field;
    }
    private static Object get(Field field,Object owner) throws IllegalAccessException { return field.get(owner); }
}
