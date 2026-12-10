package com.softmax.craftmax.custody;

import java.lang.instrument.*;
import java.security.ProtectionDomain;
import java.util.*;

/** TEST-ONLY bootstrap support. Absent from both production monitor jars.
 * The test ledger deliberately tests a partial semantic catalogue in isolation;
 * it is not MonitorRuntime's hard-disabled production ledger.
 */
public final class NativeProbeSupport {
    private static final CustodyLedger LEDGER = new CustodyLedger(() -> true, 16);
    private static final CustodyLedger.Resource RESOURCE = new CustodyLedger.Resource("probe", "pdc-storage");
    private static final CustodyLedger.Resource API_RESOURCE = new CustodyLedger.Resource("probe", "native-api-targets");
    private static final CustodyLedger.Resource ITEM_RESOURCE = new CustodyLedger.Resource("probe", "native-item-storage");
    private static final CustodyLedger.Resource STATIC_RESOURCE = new CustodyLedger.Resource("probe", "native-static-interpretation-edge");
    private static final CustodyLedger.Resource PALETTE_RESOURCE = new CustodyLedger.Resource("probe", "native-palette-storage");
    private static final CustodyLedger.Resource CHUNK_RESOURCE = new CustodyLedger.Resource("probe", "native-chunk-section-ownership");
    private static PaperChunkSectionPlan chunkPlan;
    public static void acquireChunk(Object chunk, int sectionIndex) throws Exception {
        if (lease != null) { LEDGER.release(lease); lease = null; }
        if (chunkPlan == null) chunkPlan = new PaperChunkSectionPlan(chunk,64);
        Class<?> access = chunk.getClass().getSuperclass();
        var x = access.getDeclaredField("locX"); var z = access.getDeclaredField("locZ");
        x.setAccessible(true); z.setAccessible(true);
        int expectedX = x.getInt(chunk), expectedZ = z.getInt(chunk);
        retryBinding(() -> {
            lease = BOUNDARY.bindAndAcquire("test-helper", () -> chunkPlan.read(chunk,expectedX,expectedZ,List.of(sectionIndex),CHUNK_RESOURCE));
        });
        old = LEDGER.receipt(lease); requireHeld();
    }
    public static void acquireRegisteredChunk(Object chunk, int sectionIndex) throws Exception {
        acquireRegisteredBlock(chunk,sectionIndex,null);
    }
    public static void acquireRegisteredBlock(Object chunk, int sectionIndex, Object block) throws Exception {
        if (lease != null) { LEDGER.release(lease); lease = null; }
        if (chunkPlan == null) chunkPlan = new PaperChunkSectionPlan(chunk,64);
        var registration = new PaperChunkRegistrationPlan(chunk,262144,65536);
        var level = chunk.getClass().getDeclaredField("level"); level.setAccessible(true);
        Object world = level.get(chunk);
        Class<?> access = chunk.getClass().getSuperclass();
        var x = access.getDeclaredField("locX"); var z = access.getDeclaredField("locZ");
        x.setAccessible(true); z.setAccessible(true);
        int expectedX = x.getInt(chunk), expectedZ = z.getInt(chunk);
        retryBinding(() -> lease = BOUNDARY.bindAndAcquire("test-helper", () -> {
            BindingPlan ancestry = registration.readWithSections(chunk,world,expectedX,expectedZ,List.of(sectionIndex),CHUNK_RESOURCE,chunkPlan);
            return new BindingPlan(ancestry.storage(),ancestry.edges(),ancestry.fixedStorage(),
                block == null ? List.of() : List.of(new BindingPlan.Block(block,Set.of(CHUNK_RESOURCE))));
        }));
        old = LEDGER.receipt(lease); requireHeld();
    }
    public static void acquireBlockEntities(Object chunk, Object[] entities) throws Exception {
        acquireBlockEntities(chunk,entities,false);
    }
    private static final CustodyLedger.Resource TERMINAL_ITEMS = new CustodyLedger.Resource("probe","barrel-items");
    private static final CustodyLedger.Resource TERMINAL_PDC = new CustodyLedger.Resource("probe","barrel-pdc");
    private static PaperContainerTerminalPlan terminalPlan;
    /** Same production terminal composer + chunk/membership plans, still a
     * partial TEST ledger, NOT registered-helper or production grant evidence. */
    public static void acquireBarrelTerminal(Object chunk,Object barrel) throws Exception {
        if(itemGraph==null) itemGraph=new NativeGraph(new PaperItemGraph(barrel.getClass().getClassLoader(),8192),16384,32768);
        if(terminalPlan==null) {
            Class<?> data=Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer",false,barrel.getClass().getClassLoader());
            NativeGraph tags=new NativeGraph(new PaperPdcGraph(data,8192),16384,32768);
            terminalPlan=new PaperContainerTerminalPlan(barrel.getClass().getClassLoader(),itemGraph,tags);
        }
        acquireBlockEntities(chunk,new Object[]{barrel},true);
    }
    private static void acquireBlockEntities(Object chunk,Object[] entities,boolean terminals) throws Exception {
        if (lease != null) { LEDGER.release(lease); lease = null; }
        var membership = new PaperBlockEntityPlan(chunk,262144,65536);
        var registration = new PaperChunkRegistrationPlan(chunk,262144,65536);
        if (chunkPlan == null) chunkPlan = new PaperChunkSectionPlan(chunk,64);
        Class<?> access = chunk.getClass().getSuperclass();
        var x=access.getDeclaredField("locX"); var z=access.getDeclaredField("locZ");
        var min=chunk.getClass().getDeclaredField("minSection");
        var level=chunk.getClass().getDeclaredField("level");
        for (var f:List.of(x,z,min,level)) f.setAccessible(true);
        Object world=level.get(chunk); int cx=x.getInt(chunk), cz=z.getInt(chunk), minSection=min.getInt(chunk);
        ClassLoader loader=chunk.getClass().getClassLoader();
        var pos=Class.forName("net.minecraft.world.level.block.entity.BlockEntity",false,loader).getDeclaredField("worldPosition"); pos.setAccessible(true);
        Class<?> vec=Class.forName("net.minecraft.core.Vec3i",false,loader);
        var px=vec.getDeclaredField("x"); var py=vec.getDeclaredField("y"); var pz=vec.getDeclaredField("z");
        for (var f:List.of(px,py,pz)) f.setAccessible(true);
        List<PaperBlockEntityPlan.Target> targets=new ArrayList<>(); Set<Integer> sections=new TreeSet<>();
        for (Object entity:entities) {
            Object p=pos.get(entity); int y=py.getInt(p);
            targets.add(new PaperBlockEntityPlan.Target(new PaperBlockEntityPlan.Position(px.getInt(p),y,pz.getInt(p)),entity));
            sections.add((y>>4)-minSection);
        }
        retryBinding(() -> lease=BOUNDARY.bindAndAcquire("test-helper",() -> {
            BindingPlan a=registration.readWithSections(chunk,world,cx,cz,sections,CHUNK_RESOURCE,chunkPlan);
            BindingPlan c=membership.read(chunk,world,targets,CHUNK_RESOURCE);
            List<BindingPlan.Edge> edges=new ArrayList<>(a.edges()); edges.addAll(c.edges());
            List<BindingPlan.FixedStorage> fixed=new ArrayList<>(a.fixedStorage()); fixed.addAll(c.fixedStorage());
            if(terminals) for(Object entity:entities) {
                BindingPlan terminal=terminalPlan.read(entity,CHUNK_RESOURCE,TERMINAL_ITEMS,TERMINAL_PDC);
                edges.addAll(terminal.edges());fixed.addAll(terminal.fixedStorage());
            }
            return new BindingPlan(a.storage(),edges,fixed);
        }));
        old=LEDGER.receipt(lease); requireHeld();
    }
    public static void chunkCountHelper(Class<?> anchor, Runnable commit) throws Exception {
        var provenance = new WriterProvenance(anchor,"nativeChunkCountCommit",
            "(Ljava/lang/Object;Ljava/lang/reflect/Field;S)V",List.of());
        var prior = LEDGER.receipt(lease);
        LEDGER.helperWrite(lease,prior,List.of(CHUNK_RESOURCE),provenance,commit::run);
        old = LEDGER.receipt(lease); requireHeld();
        if (LEDGER.validate(prior) || old.sequence() <= prior.sequence()) throw new AssertionError("chunk count sequence did not advance");
        try {
            LEDGER.helperWrite(lease,prior,List.of(CHUNK_RESOURCE),provenance,
                () -> { throw new AssertionError("stale chunk receipt executed native commit"); });
            throw new AssertionError("stale chunk receipt refreshed");
        } catch (IllegalStateException expected) { }
        requireHeld();
    }
    private static NativeGraph paletteGraph;
    public static void bindPalette(Object palette) throws Exception {
        if (paletteGraph == null) paletteGraph = new NativeGraph(new PaperPaletteGraph(palette,8192),32768,65536);
        retryBinding(() -> BOUNDARY.bindGraph(palette,List.of(PALETTE_RESOURCE),paletteGraph));
    }
    public static void bindSectionOwner(Object section) throws Exception {
        var field = section.getClass().getField("states");
        Object palette = field.get(section);
        if (paletteGraph == null) paletteGraph = new NativeGraph(new PaperPaletteGraph(palette,8192),32768,65536);
        retryBinding(() -> BOUNDARY.bindField(section,field,List.of(PALETTE_RESOURCE),paletteGraph));
    }
    public static void bindPdcOwner(Object craftEntity) throws Exception {
        Class<?> owner = Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,craftEntity.getClass().getClassLoader());
        var field = owner.getDeclaredField("persistentDataContainer"); field.setAccessible(true);
        Object pdc = field.get(craftEntity);
        if (pdcGraph == null) pdcGraph = new NativeGraph(new PaperPdcGraph(pdc.getClass(),8192),16384,32768);
        retryBinding(() -> BOUNDARY.bindField(craftEntity,field,List.of(RESOURCE),pdcGraph));
    }
    public static void ownerHelper(Class<?> anchor, boolean palette, Runnable commit) throws Exception {
        var provenance = new WriterProvenance(anchor,"nativeOwnerCommit",
            "(Ljava/lang/Object;Ljava/lang/reflect/Field;Ljava/lang/Object;)V",List.of());
        var prior = old;
        commitAtQuiescence(prior,List.of(palette ? PALETTE_RESOURCE : RESOURCE),provenance,commit::run);
        old = LEDGER.receipt(lease); requireHeld();
        if (LEDGER.validate(prior) || old.sequence() <= prior.sequence()) throw new AssertionError("owner edge did not fence sequence");
    }
    public static void paletteHelper(Class<?> anchor, Object palette, Runnable commit) throws Exception {
        ClassLoader loader = palette.getClass().getClassLoader();
        List<Class<?>> nativeTypes = new ArrayList<>();
        for (String name : List.of("world.level.chunk.PalettedContainer", "world.level.chunk.PalettedContainer$Data",
                "world.level.chunk.LinearPalette", "world.level.chunk.SingleValuePalette", "world.level.chunk.HashMapPalette",
                "world.level.chunk.GlobalPalette", "util.SimpleBitStorage", "util.ZeroBitStorage", "util.CrudeIncrementalIntIdentityHashBiMap"))
            nativeTypes.add(Class.forName("net.minecraft."+name,false,loader));
        var provenance = new WriterProvenance(anchor,"nativePaletteCommit","(Ljava/lang/Object;Ljava/lang/Object;)V",nativeTypes);
        var prior = LEDGER.receipt(lease);
        LEDGER.helperWrite(lease,prior,List.of(PALETTE_RESOURCE),provenance,commit::run);
        old = LEDGER.receipt(lease); requireHeld();
        if (LEDGER.validate(prior) || old.sequence() <= prior.sequence()) throw new AssertionError("palette sequence did not fence old receipt");
        try {
            LEDGER.helperWrite(lease,prior,List.of(PALETTE_RESOURCE),provenance,
                () -> { throw new AssertionError("stale palette receipt executed mutation"); });
            throw new AssertionError("stale palette receipt refreshed");
        } catch (IllegalStateException expected) { }
        requireHeld();
    }
    /** TEST-only default table/String projection; NOT rendered caches or
     * normal item admission. No production ledger used. */
    public static void acquireLanguage(Class<?> language) throws Exception {
        if (!language.getName().equals("net.minecraft.locale.Language")) throw new IllegalArgumentException("not pinned Language");
        NativeInputs.verify(language,"1183c3611eb61c6530447c0696cea1fe7d2071c11ebf4435ac6945aa6fb33c2c");
        var field = language.getDeclaredField("instance");
        if (field.getType()!=language || !java.lang.reflect.Modifier.isStatic(field.getModifiers()))
            throw new IllegalArgumentException("unexpected language instance layout");
        if (lease!=null) { LEDGER.release(lease); lease=null; }
        var dependency=new PaperLanguagePlan(language.getClassLoader(),65_536,1_000_000);
        retryBinding(() -> lease=BOUNDARY.bindAndAcquire("test-static-dependency",()->dependency.read(Set.of(STATIC_RESOURCE))));
        old=LEDGER.receipt(lease); requireHeld();
    }
    public static void languageHelper(Class<?> anchor, Class<?> language, Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeLanguageCommit","(Ljava/lang/Class;Ljava/lang/Object;)V",List.of(language));
        LEDGER.helperWrite(lease,prior,List.of(STATIC_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("fixed static metadata borrowed helper authority");
    }
    public static void languageTableHelper(Class<?> anchor, Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeTranslationCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(STATIC_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("fixed language table borrowed helper authority");
    }
    public static void pdcStringAliasHelper(Class<?> anchor,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeStringCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("fixed PDC String borrowed helper authority");
    }
    public static void pdcStringHelper(Class<?> anchor,Class<?> nativeType,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativePdcStringCommit",
            "(Lorg/bukkit/persistence/PersistentDataContainer;Lorg/bukkit/NamespacedKey;Ljava/lang/String;)V",List.of(nativeType));
        commitAtQuiescence(prior,List.of(RESOURCE),provenance,commit::run);
        var current=LEDGER.receipt(lease); requireValid(current);
        if(current.sequence()<=prior.sequence() || LEDGER.validate(prior)) throw new AssertionError("PDC String commit did not consume receipt");
        try {
            LEDGER.helperWrite(lease,prior,List.of(RESOURCE),provenance,()->{throw new AssertionError("stale PDC String setter executed");});
            throw new AssertionError("stale PDC String receipt refreshed");
        } catch(IllegalStateException expected) { }
        requireValid(current); old=current;
    }
    /** TEST-only retained-alias inspection. java.util is opened to this
     * bootstrap probe, NOT to plugin modules or the production adapter. */
    public static java.lang.reflect.Field[] languageTableFields(Object map) throws Exception {
        if(map.getClass()!=Class.forName("java.util.ImmutableCollections$MapN",false,null))
            throw new IllegalArgumentException("not exact bootstrap table");
        var table=map.getClass().getDeclaredField("table"); table.setAccessible(true);
        var size=map.getClass().getDeclaredField("size"); size.setAccessible(true);
        return new java.lang.reflect.Field[]{table,size};
    }
    /** TEST-only retained String aliases. The module opens to the bootstrap
     * monitor do NOT open java.lang to plugin modules. Never ship this lender. */
    public static java.lang.reflect.Field[] languageStringFields() throws Exception {
        var result=new java.lang.reflect.Field[4]; int i=0;
        for(String name:List.of("value","coder","hash","hashIsZero")) {
            var f=String.class.getDeclaredField(name); f.setAccessible(true); result[i++]=f;
        }
        return result;
    }
    private static NativeGraph itemGraph;
    /** Original empty native chest list, with complete supported EMPTY stack
     * closure. Partial TEST ledger: no world/lifecycle/ordinary-item grant. */
    public static Object acquireContainerList(Object container) throws Exception {
        disarm();
        ClassLoader loader=container.getClass().getClassLoader();
        var items=container.getClass().getDeclaredField("items");items.setAccessible(true);
        if(itemGraph==null) itemGraph=new NativeGraph(new PaperItemGraph(loader,8192),16384,32768);
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-container-list",()->new BindingPlan(List.of(),List.of(
            new BindingPlan.Edge(container,items,Set.of(ITEM_RESOURCE),itemGraph)))));
        old=LEDGER.receipt(lease);requireHeld();return items.get(container);
    }
    public static Object[] containerBacking(Object list) throws Exception {
        var delegateField=list.getClass().getDeclaredField("list");delegateField.setAccessible(true);
        Object delegate=delegateField.get(list);
        var array=delegate.getClass().getDeclaredField(delegate.getClass()==ArrayList.class?"elementData":"a");array.setAccessible(true);
        return (Object[])array.get(delegate);
    }
    public static void containerListHelper(Class<?> anchor,Object list,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeContainerListCommit",
            "(Ljava/util/List;Ljava/lang/Object;)V",List.of(list.getClass()));
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE),provenance,commit::run);
        var current=LEDGER.receipt(lease);requireValid(current);
        if(current.sequence()<=prior.sequence() || LEDGER.validate(prior)) throw new AssertionError("container list receipt not consumed");
        try {
            LEDGER.helperWrite(lease,prior,List.of(ITEM_RESOURCE),provenance,()->{throw new AssertionError("stale container setter executed");});
            throw new AssertionError("stale container receipt refreshed");
        } catch(IllegalStateException expected) { }
        old=current;
    }
    public static void barrelTerminalHelper(Class<?> anchor,Object list,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeBarrelCommit","(Ljava/util/List;Ljava/lang/Object;)V",List.of(list.getClass()));
        commitAtQuiescence(prior,List.of(CHUNK_RESOURCE,TERMINAL_ITEMS,TERMINAL_PDC),provenance,commit::run);
        var current=LEDGER.receipt(lease);requireValid(current);
        if(current.sequence()<=prior.sequence() || LEDGER.validate(prior)) throw new AssertionError("barrel terminal receipt not consumed");
        try {
            LEDGER.helperWrite(lease,prior,List.of(TERMINAL_ITEMS),provenance,()->{throw new AssertionError("stale barrel setter executed");});
            throw new AssertionError("stale barrel receipt refreshed");
        } catch(IllegalStateException expected) { }
        old=current;
    }
    /** Deliberately narrow actual-NMS fixture: ordinary rich prototypes are NOT
     * qualified. Use the real empty prototype/patch implementation to execute
     * the supported storage closure, not stripped field-layout test doubles. */
    public static Object prepareItem(Object source) throws Exception {
        Class<?> type = source.getClass(); ClassLoader loader = type.getClassLoader();
        Object item = type.getMethod("copy").invoke(source);
        Class<?> map = Class.forName("net.minecraft.core.component.DataComponentMap", true, loader);
        Class<?> patched = Class.forName("net.minecraft.core.component.PatchedDataComponentMap", true, loader);
        var components = type.getDeclaredField("components"); components.setAccessible(true);
        components.set(item, patched.getConstructor(map).newInstance(map.getField("EMPTY").get(null)));
        if (itemGraph == null) itemGraph = new NativeGraph(new PaperItemGraph(loader, 8192), 16384, 32768);
        retryBinding(() -> BOUNDARY.bindGraph(item, List.of(ITEM_RESOURCE), itemGraph));
        return item;
    }
    public static void itemHelper(Class<?> anchor, Object item, Runnable commit) throws Exception {
        var provenance = new WriterProvenance(anchor, "nativeItemCommit", "(Ljava/lang/Object;I)V", List.of(item.getClass()));
        var prior = LEDGER.receipt(lease);
        LEDGER.helperWrite(lease, prior, List.of(ITEM_RESOURCE), provenance, commit::run);
        var current = LEDGER.receipt(lease);
        requireValid(current);
        if (LEDGER.validate(prior) || current.sequence() <= prior.sequence())
            throw new AssertionError("exact actual item helper commit failed: " + result());
        try {
            LEDGER.helperWrite(lease, prior, List.of(ITEM_RESOURCE), provenance,
                () -> { throw new AssertionError("stale expected receipt ran native mutation"); });
            throw new AssertionError("stale expected receipt was refreshed");
        } catch (IllegalStateException expected) { }
        requireValid(current);
        old = current;
    }
    /** TEST-only selected ordinary model profile; no production/session issuance. */
    public static java.lang.reflect.Field[] rarityJdkFields() throws Exception {
        var name=Enum.class.getDeclaredField("name"); var ordinal=Enum.class.getDeclaredField("ordinal");
        var rgb=Integer.class.getDeclaredField("value");
        for(var f:List.of(name,ordinal,rgb)) f.setAccessible(true);
        return new java.lang.reflect.Field[]{name,ordinal,rgb};
    }
    public static void acquireRarities(Object[] values) throws Exception {
        if(values.length==0) throw new IllegalArgumentException("test rarities required");
        var plan=new PaperRarityPlan(values[0].getClass().getClassLoader(),128,8192);
        if(lease!=null) { LEDGER.release(lease); lease=null; }
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-rarity",()->plan.read(Arrays.asList(values),Set.of(ITEM_RESOURCE))));
        old=LEDGER.receipt(lease); requireHeld();
    }
    public static void rarityHelper(Class<?> anchor,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeRarityCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("rarity borrowed helper authority");
    }
    public static void acquireResourceLocations(Object[] locations) throws Exception {
        if(locations.length==0) throw new IllegalArgumentException("test locations required");
        var plan=new PaperResourceLocationPlan(locations[0].getClass().getClassLoader(),128,8192);
        if(lease!=null) { LEDGER.release(lease); lease=null; }
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-resource-locations",()->plan.read(Arrays.asList(locations),Set.of(ITEM_RESOURCE))));
        old=LEDGER.receipt(lease); requireHeld();
    }
    public static void resourceLocationHelper(Class<?> anchor,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeLocationCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("resource location borrowed helper authority");
    }
    public static void acquireEmptyComponents(Object[] defaults) throws Exception {
        if(defaults.length==0) throw new IllegalArgumentException("test defaults required");
        var plan=new PaperEmptyComponentPlan(defaults[0].getClass().getClassLoader(),128);
        if(lease!=null) { LEDGER.release(lease); lease=null; }
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-empty-defaults",()->plan.read(Arrays.asList(defaults),Set.of(ITEM_RESOURCE))));
        old=LEDGER.receipt(lease); requireHeld();
    }
    /** TEST-only retained vanilla empty enchantment closure, not full item admission. */
    public static Object[] acquireEmptyEnchantments(Object value) throws Exception {
        var plan=new PaperEmptyEnchantmentsPlan(value.getClass().getClassLoader(),128);
        if(lease!=null) { LEDGER.release(lease); lease=null; }
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-empty-enchantments",()->plan.read(List.of(value),Set.of(ITEM_RESOURCE))));
        old=LEDGER.receipt(lease); requireHeld();
        return plan.nodes(value).toArray();
    }
    /** TEST-only cold original name profile, never production issuance. */
    public static Object[] acquireItemName(Object value) throws Exception {
        var plan=new PaperItemNamePlan(value.getClass().getClassLoader(),256,16777216);
        if(lease!=null) { LEDGER.release(lease); lease=null; }
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-cold-item-name",()->plan.read(List.of(value),Set.of(ITEM_RESOURCE))));
        old=LEDGER.receipt(lease); requireHeld();
        return plan.nodes(value).toArray();
    }
    public static java.lang.reflect.Field[] itemNameFields(Object value) {
        var result=new java.util.ArrayList<java.lang.reflect.Field>();
        for(Class<?> type=value.getClass();type!=Object.class;type=type.getSuperclass())
            for(var field:type.getDeclaredFields()) if(!java.lang.reflect.Modifier.isStatic(field.getModifiers())) {
                if(!field.trySetAccessible()) throw new IllegalArgumentException("inaccessible TEST name alias");
                result.add(field);
            }
        return result.toArray(java.lang.reflect.Field[]::new);
    }
    public static void itemNameHelper(Class<?> anchor,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeNameCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("item name borrowed helper authority");
    }
    public static void emptyEnchantmentsHelper(Class<?> anchor,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeEnchantmentsCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("empty enchantments borrowed helper authority");
    }
    public static java.lang.reflect.Field[] emptyComponentFields(Object attributes,Object tooltip) throws Exception {
        var a=attributes.getClass().getDeclaredField("modifiers");
        var h=tooltip.getClass().getDeclaredField("hiddenComponents");
        var flag=tooltip.getClass().getDeclaredField("hideTooltip");
        for(var f:List.of(a,h,flag)) f.setAccessible(true);
        Object list=a.get(attributes);
        var elements=list.getClass().getDeclaredField("elements"); var nullable=list.getClass().getDeclaredField("allowNulls");
        elements.setAccessible(true); nullable.setAccessible(true);
        return new java.lang.reflect.Field[]{a,h,flag,elements,nullable};
    }
    public static void emptyComponentHelper(Class<?> anchor,Runnable commit) throws Exception {
        var prior=old;
        var provenance=new WriterProvenance(anchor,"nativeEmptyCommit",
            "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;)V",List.of());
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE),provenance,commit::run);
        requireLost();
        if(LEDGER.validate(prior)) throw new AssertionError("empty default borrowed helper authority");
    }
    public static void acquireEntityRegistration(Object helper) throws Exception {
        if(lease!=null) { LEDGER.release(lease);lease=null; }
        ClassLoader loader=helper.getClass().getClassLoader();
        var entity=Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,loader).getDeclaredField("entity");entity.setAccessible(true);
        var level=Class.forName("net.minecraft.world.entity.Entity",false,loader).getDeclaredField("level");level.setAccessible(true);
        Object world=level.get(entity.get(helper));var plan=new PaperEntityRegistrationPlan(helper,262144,65536);
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-entity-lookup",()->plan.read(helper,world,Set.of(ITEM_RESOURCE))));
        old=LEDGER.receipt(lease);requireHeld();
    }
    /** TEST-only reflective aliases. No lender exists in the production jar. */
    public static List<Object[]> entityRegistrationAliases(Object helper) throws Exception {
        ClassLoader loader=helper.getClass().getClassLoader();List<Object[]> result=new ArrayList<>();
        Class<?> craft=Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,loader);
        Class<?> entity=Class.forName("net.minecraft.world.entity.Entity",false,loader);
        Class<?> level=Class.forName("net.minecraft.world.level.Level",false,loader);
        Class<?> lookup=Class.forName("ca.spottedleaf.moonrise.patches.chunk_system.level.entity.EntityLookup",false,loader);
        var handle=craft.getDeclaredField("entity");handle.setAccessible(true);Object nativeEntity=handle.get(helper);
        var worldField=entity.getDeclaredField("level");worldField.setAccessible(true);Object world=worldField.get(nativeEntity);
        var lookupField=level.getDeclaredField("entityLookup");lookupField.setAccessible(true);Object nativeLookup=lookupField.get(world);
        for(Object[] owner:new Object[][]{{helper,craft,new String[]{"entity"}},
                {nativeEntity,entity,new String[]{"bukkitEntity","level","id","uuid","valid","removalReason","chunkStatus","updatingSectionStatus"}},
                {world,level,new String[]{"entityLookup"}},
                {nativeLookup,lookup,new String[]{"world","entityById","entityByUUID"}},
                {nativeLookup,nativeLookup.getClass(),new String[]{"serverWorld"}}}) {
            for(String name:(String[])owner[2]) { var f=((Class<?>)owner[1]).getDeclaredField(name);f.setAccessible(true);result.add(new Object[]{owner[0],f,name}); }
        }
        var uuidField=entity.getDeclaredField("uuid");uuidField.setAccessible(true);Object uuid=uuidField.get(nativeEntity);
        for(String name:List.of("mostSigBits","leastSigBits")) { var f=UUID.class.getDeclaredField(name);f.setAccessible(true);result.add(new Object[]{uuid,f,name}); }
        return result;
    }
    /** Original authoritative map only for disposable TEST fixture equal writes. */
    public static Object entityUuidMap(Object helper) throws Exception {
        ClassLoader loader=helper.getClass().getClassLoader();
        var handle=Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,loader).getDeclaredField("entity");handle.setAccessible(true);
        var level=Class.forName("net.minecraft.world.entity.Entity",false,loader).getDeclaredField("level");level.setAccessible(true);
        var lookup=Class.forName("net.minecraft.world.level.Level",false,loader).getDeclaredField("entityLookup");lookup.setAccessible(true);
        var map=Class.forName("ca.spottedleaf.moonrise.patches.chunk_system.level.entity.EntityLookup",false,loader).getDeclaredField("entityByUUID");map.setAccessible(true);
        return map.get(lookup.get(level.get(handle.get(helper))));
    }
    public static void bindBlock(Object block) { retryBinding(() -> BOUNDARY.bindBlock(block, List.of(API_RESOURCE))); }
    public static void bindIdentity(Object storage) { retryBinding(() -> BOUNDARY.bind(storage, List.of(API_RESOURCE))); }
    private static void retryBinding(Runnable binding) {
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            try { binding.run(); return; }
            catch (IllegalStateException e) {
                if (!"native mutations are still in flight".equals(e.getMessage()) || System.nanoTime() >= deadline) throw e;
                Thread.yield();
            }
        }
    }
    private static CustodyLedger.Lease lease;
    private static CustodyLedger.Receipt old;
    // The real resume consumer class, backed by this explicitly TEST-only
    // ledger. This does not turn the partial native binder into production
    // qualification. Its denied writer policy cannot grant a native permit.
    private static CustodySession resumeObservation;
    private static final Set<String> transformed = new TreeSet<>();
    private static volatile Throwable failure;
    private static final WriteBoundary BOUNDARY = new WriteBoundary(LEDGER, 262_144);
    private static NativeGraph pdcGraph;
    public static void bindPdc(Object pdc) throws Exception {
        if (pdcGraph == null) pdcGraph = new NativeGraph(new PaperPdcGraph(pdc.getClass(), 8192), 16384, 32768);
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            try { BOUNDARY.bindGraph(pdc, List.of(RESOURCE), pdcGraph); return; }
            catch (IllegalStateException e) {
                if (!"native mutations are still in flight".equals(e.getMessage()) || System.nanoTime() >= deadline) throw e;
                Thread.yield();
            }
        }
    }
    public static void start(Instrumentation instrumentation) {
        if (NativeProbeSupport.class.getClassLoader() != null) throw new IllegalStateException("not bootstrap");
        JdkStorageGraph.open(instrumentation);
        MonitorRuntime.requireStartupCensus(instrumentation, "com.softmax.craftmax.custody.probe.NativeProbeAgent");
        try { HiddenDefinitions.install(instrumentation, () -> LEDGER.stop("probe hidden-definition coverage lost")); }
        catch (Exception failure) { throw new IllegalStateException("probe hidden-definition interception failed", failure); }
        BoundaryHooks.install(BOUNDARY);
        PaperSemanticTransformer semantic = new PaperSemanticTransformer();
        StoreTransformer stores = new StoreTransformer();
        instrumentation.addTransformer(new ClassFileTransformer() {
            @Override public byte[] transform(ClassLoader loader, String name, Class<?> redefining,
                                               ProtectionDomain domain, byte[] bytes) {
                if (!MonitorRuntime.eligible(loader, name)) return null;
                try {
                    if (redefining != null) throw new IllegalStateException("redefinition");
                    byte[] result = stores.transform(semantic.transform(name, bytes, loader), loader);
                    if (NativeInputs.watches(name)) NativeInputs.record(loader, name, bytes);
                    if (semantic.owners().contains(name)) synchronized (transformed) { transformed.add(name); }
                    return result;
                } catch (Throwable e) {
                    failure = e; LEDGER.stop("probe transform failure");
                    e.printStackTrace(); return null;
                }
            }
        });
    }
    public static void arm() {
        if (failure != null) throw new IllegalStateException("native probe transformer failed", failure);
        if (lease != null) LEDGER.release(lease);
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            try {
                synchronized (LEDGER) {
                    lease = LEDGER.acquire("test-helper", List.of(RESOURCE, API_RESOURCE, ITEM_RESOURCE, PALETTE_RESOURCE));
                    old = LEDGER.receipt(lease);
                    if (!LEDGER.validate(old)) throw new AssertionError("positive test grant invalid: " + result());
                    resumeObservation = new CustodySession(lease,LEDGER,lease,
                        old.resources().stream().map(CustodyLedger.Version::resource).toList(),()->false);
                    if (!resumeObservation.resume(old)) throw new AssertionError("native original receipt cannot resume");
                }
                break;
            }
            catch (IllegalStateException e) {
                if (!"native mutations are still in flight".equals(e.getMessage()) || System.nanoTime() >= deadline) throw e;
                Thread.yield();
            }
        }
    }
    public static String result() {
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            synchronized (LEDGER) {
                var receipt = LEDGER.receipt(lease);
                boolean valid = LEDGER.validate(old);
                // requireHeld and this logger are separate calls. Another
                // unrelated writer can begin between them. Sample the SAME
                // unchanged observation at quiescence, without reacquisition
                // or refreshing old. Changed/lost receipts report immediately;
                // persistent contention still reports invalid at the deadline.
                boolean contention = receipt.state() == CustodyLedger.State.HELD
                    && receipt.equals(old) && !valid;
                if (!contention || System.nanoTime() >= deadline)
                    return "state=" + receipt.state() + " oldValid=" + valid
                        + " generation=" + receipt.leaseGeneration() + " sequence=" + receipt.sequence()
                        + " attempts=" + receipt.foreignAttempts() + " reason=" + receipt.reason();
            }
            Thread.yield();
        }
    }
    public static void requireLost() {
        if (LEDGER.receipt(lease).state() != CustodyLedger.State.LOST || LEDGER.validate(old))
            throw new AssertionError("native attempt did not synchronously invalidate custody: " + result());
        if (resumeObservation != null && resumeObservation.resume(resumeObservation.expected()))
            throw new AssertionError("native foreign write left original resume authority valid");
    }
    public static void requireHeld() {
        requireValid(old);
    }
    // TEST observation only. Wait for unrelated in-flight activity using the
    // SAME receipt; a changed/lost sequence cannot be refreshed or retried.
    static void requireValid(CustodyLedger.Receipt expected) {
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            synchronized (LEDGER) {
                if (LEDGER.validate(expected)) return;
                // Global in-flight exclusion is temporary refusal, not lease
                // loss. Never refresh/reacquire or tolerate a changed receipt.
                if (!LEDGER.receipt(lease).equals(expected) || System.nanoTime() >= deadline)
                    throw new AssertionError("unexpected test lease loss/contention: expected=" + expected
                        + " current=" + LEDGER.receipt(lease));
            }
            Thread.yield();
        }
    }
    /** TEST-only scheduling: wait ONLY before entry, using the SAME original
     * receipt, and hold the ledger lock across compare-and-commit. Never retry
     * a native mutation or refresh an observation. Production is unchanged. */
    static void commitAtQuiescence(CustodyLedger.Receipt expected, Collection<CustodyLedger.Resource> resources,
                                   CustodyLedger.WriterCheck writer, CustodyLedger.Mutation commit) throws Exception {
        long deadline=System.nanoTime()+2_000_000_000L;
        while(true) {
            synchronized(LEDGER) {
                if(LEDGER.validate(expected)) {
                    LEDGER.helperWrite(lease,expected,resources,writer,commit);
                    return;
                }
                if(!LEDGER.receipt(lease).equals(expected) || System.nanoTime()>=deadline)
                    throw new IllegalStateException("test helper original receipt unavailable");
            }
            Thread.yield();
        }
    }
    public static void helper(Class<?> anchor, Class<?> nativeType, Runnable commit) throws Exception {
        var provenance = new WriterProvenance(anchor, "nativePdcCommit",
            "(Lorg/bukkit/persistence/PersistentDataContainer;Lorg/bukkit/NamespacedKey;[B)V", List.of(nativeType));
        var prior = LEDGER.receipt(lease);
        LEDGER.helperWrite(lease, prior, List.of(RESOURCE), provenance, commit::run);
        var current = LEDGER.receipt(lease);
        requireValid(current);
        if (current.state() != CustodyLedger.State.HELD || current.helperWrites() <= prior.helperWrites()
            || current.sequence() <= prior.sequence() || LEDGER.validate(prior))
            throw new AssertionError("exact native helper commit failed: " + result());
        old = current;
    }
    /** Actual empty helper equipment/PDC, using production graph and writer
     * primitives on the partial TEST ledger. Never a production session. */
    public static void acquireEquipment(Object helper) throws Exception {
        disarm();
        ClassLoader loader=helper.getClass().getClassLoader();
        Class<?> craft=Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,loader);
        var nativeField=craft.getDeclaredField("entity"); nativeField.setAccessible(true);
        Object entity=nativeField.get(helper);
        Class<?> living=Class.forName("net.minecraft.world.entity.LivingEntity",false,loader);
        var equipment=living.getDeclaredField("equipment"); equipment.setAccessible(true);
        var pdc=craft.getDeclaredField("persistentDataContainer"); pdc.setAccessible(true);
        if(itemGraph==null) itemGraph=new NativeGraph(new PaperItemGraph(loader,8192),16384,32768);
        if(pdcGraph==null) pdcGraph=new NativeGraph(new PaperPdcGraph(pdc.get(helper).getClass(),8192),16384,32768);
        retryBinding(()->lease=BOUNDARY.bindAndAcquire("test-equipment-writer",()->equipmentPlan(helper,entity,equipment,pdc)));
        old=LEDGER.receipt(lease); requireHeld();
    }
    private static BindingPlan equipmentPlan(Object helper,Object entity,java.lang.reflect.Field equipment,
                                              java.lang.reflect.Field pdc) {
        return new BindingPlan(List.of(),List.of(
            new BindingPlan.Edge(entity,equipment,Set.of(ITEM_RESOURCE),itemGraph),
            new BindingPlan.Edge(helper,pdc,Set.of(RESOURCE),pdcGraph)));
    }
    /** Partial TEST admission, using the real registry and adapter discovery.
     * Retry only pre-entry contention, NEVER an admitted transaction or setter. */
    public static String equipmentTransaction(Object helper,Class<?> inventory,Class<?> pdcType,Runnable transaction) throws Exception {
        acquireEquipment(helper);disarm(); // resolve/pin the same original graph readers
        ClassLoader loader=helper.getClass().getClassLoader();
        var craft=Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,loader);
        var nativeField=craft.getDeclaredField("entity");nativeField.setAccessible(true);
        Object entity=nativeField.get(helper);
        var equipment=Class.forName("net.minecraft.world.entity.LivingEntity",false,loader).getDeclaredField("equipment");
        var pdc=craft.getDeclaredField("persistentDataContainer");equipment.setAccessible(true);pdc.setAccessible(true);
        var writer=new PaperInventoryWriter(inventory,pdcType,true);
        long deadline=System.nanoTime()+2_000_000_000L;
        while(true) {
            synchronized(LEDGER) {
                boolean ready;
                try { LEDGER.bindingStamp();ready=true; }
                catch(IllegalStateException refused) {
                    if(!"native mutations are still in flight".equals(refused.getMessage()) || System.nanoTime()>=deadline) throw refused;
                    ready=false;
                }
                if(ready) return NativeEquipmentTransactionProbe.run(LEDGER,BOUNDARY,helper,
                    ()->equipmentPlan(helper,entity,equipment,pdc),writer,transaction);
            }
            Thread.yield();
        }
    }
    public static void equipmentHelper(Class<?> inventory,Class<?> pdc,boolean mainHand,Runnable commit) throws Exception {
        var writer=new PaperInventoryWriter(inventory,pdc,mainHand);
        var prior=old;
        commitAtQuiescence(prior,List.of(ITEM_RESOURCE,RESOURCE),writer,commit::run);
        var current=LEDGER.receipt(lease);
        if(mainHand) {
            requireValid(current);
            if(current.sequence()<=prior.sequence() || current.helperWrites()<=prior.helperWrites() || LEDGER.validate(prior))
                throw new AssertionError("equipment commit did not consume original receipt");
            try {
                LEDGER.helperWrite(lease,prior,List.of(ITEM_RESOURCE,RESOURCE),writer,
                    ()->{throw new AssertionError("stale equipment receipt executed");});
                throw new AssertionError("stale equipment receipt accepted");
            } catch(IllegalStateException expected) { }
            try {
                LEDGER.helperWrite(lease,null,List.of(ITEM_RESOURCE,RESOURCE),writer,
                    ()->{throw new AssertionError("missing equipment receipt executed");});
                throw new AssertionError("missing equipment receipt accepted");
            } catch(NullPointerException expected) { }
            old=current; requireHeld();
        } else requireLost();
    }
    public static void disarm() { if (lease != null) LEDGER.release(lease); lease = null; resumeObservation = null; }
    public static List<String> instructionLifecycle(Object helper, Class<?> anchor, Class<?> nativeType,
                                                     Runnable commit, Runnable foreignIdentical) throws Exception {
        disarm();
        var provenance = new WriterProvenance(anchor,"nativePdcCommit",
            "(Lorg/bukkit/persistence/PersistentDataContainer;Lorg/bukkit/NamespacedKey;[B)V",List.of(nativeType));
        long deadline = System.nanoTime()+2_000_000_000L;
        while (true) {
            synchronized (LEDGER) {
                boolean ready;
                try { LEDGER.bindingStamp(); ready = true; }
                catch (IllegalStateException refused) {
                    if (!"native mutations are still in flight".equals(refused.getMessage()) || System.nanoTime()>=deadline) throw refused;
                    ready = false;
                }
                // Retry ONLY pre-entry contention. No exception after admission
                // or a native setter may replay this one-use lifecycle.
                if (ready) return NativeInstructionProbe.run(LEDGER,RESOURCE,helper,provenance,commit,foreignIdentical);
            }
            Thread.yield();
        }
    }
    public static String transformed() { synchronized (transformed) { return transformed.toString(); } }
}
