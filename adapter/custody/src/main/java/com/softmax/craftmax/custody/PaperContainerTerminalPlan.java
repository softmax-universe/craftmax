package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Original single-barrel storage composition, NOT complete native custody
 * qualification. Membership, world registration/state interpretation and writer
 * policy must be composed separately in the SAME atomic admission supplier.
 * Chests (including either double-chest half), shulkers and loot alternatives
 * refuse; never silently admit one half or deserialize a replacement inventory.
 * Stable item/PDC policies are supplied by the registered binder, not a caller. */
final class PaperContainerTerminalPlan {
    private static final String B="net.minecraft.world.level.block.entity.";
    private final Class<?> barrel,nonNull,pdcType,componentMap;
    private final Field items,maxStack,lootTable,lootSeed,pdc,components;
    private final NativeGraph itemGraph,tagGraph;

    PaperContainerTerminalPlan(ClassLoader loader,NativeGraph itemGraph,NativeGraph tagGraph)
            throws ReflectiveOperationException {
        this.itemGraph=Objects.requireNonNull(itemGraph);this.tagGraph=Objects.requireNonNull(tagGraph);
        barrel=pin(loader,B+"BarrelBlockEntity","93b0dc4fba78c2dea4b633d8fa3dfc460d39cd029c0f7dd62bc1b63cd658d1bd");
        Class<?> random=pin(loader,B+"RandomizableContainerBlockEntity","66335a11a700c5a112b1940e98fd7a9bd9c221ae0ea41d0dd187d314f021bda0");
        Class<?> base=pin(loader,B+"BaseContainerBlockEntity","1837bb81415b74de0025a9cce44f51e1effef102e2eb1eaa0d225e3beb4c0f69");
        Class<?> entity=pin(loader,B+"BlockEntity","0db62d7b1d2f4e06e7ec0446b2458bb1c4631255a17f553777e1c6b5d976ee02");
        if(barrel.getSuperclass()!=random || random.getSuperclass()!=base || base.getSuperclass()!=entity)
            throw new IllegalArgumentException("unsupported barrel ancestry");
        nonNull=Class.forName("net.minecraft.core.NonNullList",false,loader);
        pdcType=Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer",false,loader);
        componentMap=Class.forName("net.minecraft.core.component.DataComponentMap",false,loader);
        items=field(barrel,"items",nonNull);maxStack=field(barrel,"maxStack",int.class);
        lootTable=field(random,"lootTable",Class.forName("net.minecraft.resources.ResourceKey",false,loader));
        lootSeed=field(random,"lootTableSeed",long.class);
        pdc=field(entity,"persistentDataContainer",pdcType);components=field(entity,"components",componentMap);
    }

    BindingPlan read(Object container,Resource world,Resource inventory,Resource metadata) {
        if(container==null || container.getClass()!=barrel)
            throw new IllegalArgumentException("only the exact single-barrel terminal profile is supported");
        Set<Resource> all=Set.of(world,inventory,metadata);
        // A nominally empty loot container is not an ordinary empty inventory.
        // Fix both edges so later loot assignment cannot borrow helper authority.
        if(get(lootTable,container)!=null || (Long)get(lootSeed,container)!=0L)
            throw new IllegalArgumentException("loot container terminal is unsupported");
        int limit=(Integer)get(maxStack,container);
        if(limit<=0 || limit>99) throw new IllegalArgumentException("unsupported container stack limit");
        Object list=get(items,container),data=get(pdc,container),map=get(components,container);
        if(list==null || list.getClass()!=nonNull || data==null || data.getClass()!=pdcType
                || map==null || !componentMap.isInstance(map))
            throw new IllegalArgumentException("missing or unsupported original container storage");
        // Distinct terminal resources prevent one-policy-per-resource conflicts
        // with chunk palettes and with serialized PDC graphs. Shared native roots
        // still carry every independent consumer's resources in the boundary.
        List<BindingPlan.Edge> edges=new ArrayList<>();
        edges.add(new BindingPlan.Edge(container,items,Set.of(inventory),itemGraph));
        edges.add(new BindingPlan.Edge(container,pdc,Set.of(metadata),tagGraph));
        edges.add(new BindingPlan.Edge(container,components,Set.of(inventory),itemGraph));
        for(Field fixed:List.of(maxStack,lootTable,lootSeed))
            edges.add(new BindingPlan.Edge(container,fixed,all,null));
        return new BindingPlan(List.of(),edges);
    }

    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader);NativeInputs.verify(type,hash);return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> expected) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=expected || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported container terminal field: "+f);
        return f;
    }
    private static Object get(Field field,Object owner) {
        try { return field.get(owner); }
        catch(IllegalAccessException failure) { throw new IllegalStateException("container storage inaccessible",failure); }
    }
}
