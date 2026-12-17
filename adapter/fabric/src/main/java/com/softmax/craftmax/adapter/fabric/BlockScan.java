package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import java.util.function.Function;
import com.softmax.craftmax.adapter.core.Vec3;

/** Bounded nearest-first observation; visibility is evaluated at most once per candidate. */
final class BlockScan {
    static final int RADIUS = 8, MAX_BLOCKS = 128, MAX_RAYCASTS = 256;
    static final int QUERY_RADIUS = 16, QUERY_MAX_BLOCKS = 256;
    record Cell(int x, int y, int z) {
        double distanceSquared(Vec3 at) {
            double dx=x+.5-at.x(), dy=y+.5-at.y(), dz=z+.5-at.z();
            return dx*dx+dy*dy+dz*dz;
        }
    }
    static <T> List<T> scan(Vec3 at, int radius, int max,
                           Function<Cell,T> candidate, java.util.function.Predicate<Cell> visible) {
        int r=Math.max(0,Math.min(QUERY_RADIUS,radius)), limit=Math.max(0,Math.min(QUERY_MAX_BLOCKS,max));
        if(limit==0) return List.of();
        List<Cell> cells=new ArrayList<>();
        int ox=(int)Math.floor(at.x()), oy=(int)Math.floor(at.y()), oz=(int)Math.floor(at.z());
        for(int x=ox-r;x<=ox+r;x++) for(int y=oy-r;y<=oy+r;y++) for(int z=oz-r;z<=oz+r;z++) {
            Cell c=new Cell(x,y,z);
            if(c.distanceSquared(at)<=r*r) cells.add(c);
        }
        cells.sort(Comparator.comparingDouble((Cell c)->c.distanceSquared(at))
            .thenComparingInt(Cell::x).thenComparingInt(Cell::y).thenComparingInt(Cell::z));
        List<T> out=new ArrayList<>(); int rays=0;
        for(Cell c:cells) {
            T value=candidate.apply(c);
            if(value==null) continue;
            if(rays++==MAX_RAYCASTS) break;
            if(visible.test(c)) out.add(value);
            if(out.size()==limit) break;
        }
        return List.copyOf(out);
    }
}
