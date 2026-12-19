package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Strict argument parsing shared by the bounded spatial queries. Throws IllegalArgumentException. */
final class SpatialArgs {
    private SpatialArgs() {}
    static void only(Map<String,Object> args,String... allowed) {
        Set<String> ok=new HashSet<>(Arrays.asList(allowed)); ok.add("what");
        for(String k:args.keySet()) if(!ok.contains(k)) throw new IllegalArgumentException("unknown argument: "+k);
    }
    static Integer integer(Map<?,?> m,String key,int lo,int hi,Integer fallback) {
        Object v=m.get(key);
        if(v==null) return fallback;
        if(!(v instanceof Number n) || n.doubleValue()!=Math.rint(n.doubleValue()) || n.doubleValue()<lo || n.doubleValue()>hi)
            throw new IllegalArgumentException(key+" must be an integer in "+lo+".."+hi);
        return n.intValue();
    }
    static StructureQuery.Cell pos(Object v,String key) {
        if(!(v instanceof Map<?,?> m)) throw new IllegalArgumentException(key+" must be a position");
        for(Object k:m.keySet()) if(!Set.of("x","y","z").contains(k)) throw new IllegalArgumentException(key+" has unknown field");
        return new StructureQuery.Cell(integer(m,"x",-30000000,30000000,null),integer(m,"y",-2048,2048,null),integer(m,"z",-30000000,30000000,null));
    }
}
