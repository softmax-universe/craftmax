package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.function.Function;
import com.softmax.craftmax.custody.CustodyLedger.Resource;
import com.softmax.craftmax.custody.PaperBlockEntityPlan.Position;

/** Native Object2ObjectOpenHashMap membership skeleton only. Values are not
 * recursively leased. The decoder is the monitor's pinned BlockPos field reader,
 * never a native hashCode/equals/getter or a user-supplied production callback. */
final class PaperFastutilRegistryPlan {
    private final Class<?> type;
    private final Field keys,values,n,mask,size,maxFill,factor,nullKey,defaultValue;
    private final int maxBuckets,maxEntries;
    PaperFastutilRegistryPlan(Object root,int maxBuckets,int maxEntries) throws ReflectiveOperationException {
        this.maxBuckets=maxBuckets; this.maxEntries=maxEntries; type=root.getClass();
        if (!type.getName().equals("it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap"))
            throw new IllegalArgumentException("exact native position map required");
        NativeInputs.verify(type,"5d1ac73503f79f76da25fe397ba2d4dfe5033271ecaa9db6ea468922eed06e93");
        Class<?> function=Class.forName("it.unimi.dsi.fastutil.objects.AbstractObject2ObjectFunction",false,type.getClassLoader());
        NativeInputs.verify(function,"5ad32b708c6c89ac422e9092da8699fb12ab56783b77ffba456664604cf97f5a");
        Class<?> hash=Class.forName("it.unimi.dsi.fastutil.HashCommon",false,type.getClassLoader());
        NativeInputs.verify(hash,"9022f1dd00ddd0c1ef98877efcb56c265bbf6317982df32363eb8e54515f64e8");
        keys=field(type,"key",Object[].class); values=field(type,"value",Object[].class);
        n=field(type,"n",int.class); mask=field(type,"mask",int.class); size=field(type,"size",int.class);
        maxFill=field(type,"maxFill",int.class); factor=field(type,"f",float.class); nullKey=field(type,"containsNullKey",boolean.class);
        defaultValue=field(function,"defRetValue",Object.class);
    }
    Map<Position,Object> read(Object root,Function<Object,Position> decode,Set<Resource> resources,List<BindingPlan.FixedStorage> fixed) {
        if (root.getClass()!=type) throw new IllegalArgumentException("position registry identity changed");
        int capacity=(Integer)get(n,root), count=(Integer)get(size,root); float f=(Float)get(factor,root);
        Object[] k=(Object[])get(keys,root),v=(Object[])get(values,root);
        if (capacity<2 || capacity>maxBuckets || (capacity & (capacity-1))!=0 || count<0 || count>maxEntries
                || !Float.isFinite(f) || f<=0 || f>1 || !Integer.valueOf(capacity-1).equals(get(mask,root))
                || !Integer.valueOf(Math.min((int)Math.ceil(capacity*(double)f),capacity-1)).equals(get(maxFill,root))
                || count>=capacity || k==null || v==null || k.getClass()!=Object[].class || v.getClass()!=Object[].class
                || k.length!=(long)capacity+1 || v.length!=k.length || !Boolean.FALSE.equals(get(nullKey,root))
                || get(defaultValue,root)!=null || k[capacity]!=null || v[capacity]!=null)
            throw new IllegalArgumentException("unsupported position registry shape/default/null key");
        Map<Position,Object> result=new HashMap<>();
        fixed.add(new BindingPlan.FixedStorage(root,resources)); fixed.add(new BindingPlan.FixedStorage(k,resources)); fixed.add(new BindingPlan.FixedStorage(v,resources));
        for (int i=0;i<capacity;i++) {
            if (k[i]==null) { if (v[i]!=null) throw new IllegalArgumentException("position registry spare value"); continue; }
            Position p=decode.apply(k[i]); int hash=(p.y()+p.z()*31)*31+p.x(); hash*=-1640531527; hash^=hash>>>16;
            int slot=hash & (capacity-1);
            while (slot!=i && k[slot]!=null) slot=(slot+1)&(capacity-1);
            if (slot!=i || v[i]==null || result.putIfAbsent(p,v[i])!=null || result.size()>maxEntries)
                throw new IllegalArgumentException("position registry probe, duplicate or value disagrees");
            fixed.add(new BindingPlan.FixedStorage(k[i],resources));
        }
        if (result.size()!=count) throw new IllegalArgumentException("position registry size disagrees");
        return result;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if (f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible()) throw new IllegalArgumentException("unsupported position registry field: "+f);
        return f;
    }
    private static Object get(Field f,Object root) {
        try { return f.get(root); } catch (IllegalAccessException e) { throw new IllegalStateException("position registry inaccessible",e); }
    }
}
