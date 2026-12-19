package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Bounded, read-only surface grid around a centre. Platform-free; reads only through Port. */
public final class HeightmapQuery {
    public static final int MAX_VISITED = 8192;
    public static final int UNKNOWN_HEIGHT = -2048;
    private static final int UP = 4, FIRST_UP = 8, DOWN = 16, FIRST_DOWN = 24, LIMIT = 64;
    private HeightmapQuery() {}
    /** NATURAL=N, WATER=W, CRAFTED=C solid or placed blocks; AIR is anything passable and not water. */
    public enum Kind { AIR, WATER, NATURAL, CRAFTED }
    public interface Port {
        /** Build height, loaded chunk and claim, BEFORE any block read. */
        boolean available(int x,int y,int z);
        Kind kind(int x,int y,int z);
    }
    private static final class Bounded {
        final Port source; final Map<StructureQuery.Cell,Kind> seen=new HashMap<>(); boolean truncated;
        Bounded(Port source) {this.source=source;}
        /** null when unavailable or over budget. */
        Kind at(int x,int y,int z) {
            var c=new StructureQuery.Cell(x,y,z);
            if(seen.containsKey(c)) return seen.get(c);
            if(seen.size()>=MAX_VISITED) {truncated=true;return null;}
            Kind k=source.available(x,y,z)?source.kind(x,y,z):null;
            seen.put(c,k); return k;
        }
    }
    private static char code(Kind k) {return switch(k){case NATURAL->'N';case WATER->'W';case CRAFTED->'C';default->'U';};}

    public static Map<String,Object> observe(StructureQuery.Cell feet,Map<String,Object> args,Port source) {
        SpatialArgs.only(args,"center","radius","pad_width","pad_depth","prefer","avoid_crafted");
        int radius=SpatialArgs.integer(args,"radius",1,12,8);
        Integer padW=SpatialArgs.integer(args,"pad_width",1,16,null),padD=SpatialArgs.integer(args,"pad_depth",1,16,null);
        Object prefer=args.get("prefer");
        if(prefer!=null && !"dry".equals(prefer) && !"near_water".equals(prefer)) throw new IllegalArgumentException("prefer must be dry or near_water");
        Object avoid=args.get("avoid_crafted");
        if(avoid!=null && !(avoid instanceof Boolean)) throw new IllegalArgumentException("avoid_crafted must be boolean");
        int cx=feet.x(),cz=feet.z();
        if(args.get("center") instanceof Map<?,?> c) {
            for(Object k:c.keySet()) if(!Set.of("x","z").contains(k)) throw new IllegalArgumentException("center has unknown field");
            cx=SpatialArgs.integer(c,"x",-30000000,30000000,null); cz=SpatialArgs.integer(c,"z",-30000000,30000000,null);
            if(Math.abs(cx-feet.x())>LIMIT || Math.abs(cz-feet.z())>LIMIT) throw new IllegalArgumentException("center must be within 64 blocks of the helper");
        } else if(args.containsKey("center")) throw new IllegalArgumentException("center must be {x,z}");
        int n=2*radius+1, ox=cx-radius, oz=cz-radius;
        Bounded world=new Bounded(source);
        int[][] heights=new int[n][n]; Kind[][] kinds=new Kind[n][n];
        int ref=feet.y(); boolean first=true;
        for(int r=0;r<n;r++) for(int c=0;c<n;c++) {
            int x=ox+c,z=oz+r,y=first?ref+FIRST_UP:ref+UP,floor=y-(first?FIRST_DOWN:DOWN);
            Kind top=world.at(x,y,z);
            // A solid cap means the surface is higher: climb a bounded amount.
            for(int up=0;top!=null && top!=Kind.AIR && up<FIRST_UP;up++) top=world.at(x,++y,z);
            int found=UNKNOWN_HEIGHT; Kind surface=null;
            if(top==Kind.AIR) {
                for(int yy=y-1;yy>=floor;yy--) {
                    Kind k=world.at(x,yy,z);
                    if(k==null) break;
                    if(k!=Kind.AIR) {found=yy;surface=k;break;}
                }
            }
            heights[r][c]=found; kinds[r][c]=surface;
            if(surface!=null) {ref=found;first=false;}
        }
        List<List<Integer>> rows=new ArrayList<>(); List<String> surfaces=new ArrayList<>();
        for(int r=0;r<n;r++) {
            List<Integer> row=new ArrayList<>(); StringBuilder sb=new StringBuilder();
            for(int c=0;c<n;c++) {row.add(heights[r][c]);sb.append(kinds[r][c]==null?'U':code(kinds[r][c]));}
            rows.add(row); surfaces.add(sb.toString());
        }
        Map<String,Object> out=new LinkedHashMap<>();
        out.put("what","heightmap"); out.put("origin",Map.of("x",ox,"z",oz)); out.put("radius",radius);
        out.put("truncated",world.truncated); out.put("heights",rows); out.put("surfaces",surfaces);
        if(padW!=null || padD!=null) {
            Map<String,Object> pad=pad(heights,kinds,n,ox,oz,padW!=null?padW:padD,padD!=null?padD:padW,
                "near_water".equals(prefer),!Boolean.FALSE.equals(avoid));
            if(pad!=null) out.put("suggested_pad",pad);
        }
        return out;
    }
    private static Map<String,Object> pad(int[][] h,Kind[][] k,int n,int ox,int oz,int w,int d,boolean nearWater,boolean avoidCrafted) {
        if(w>n || d>n) return null;
        double mid=(n-1)/2.; int bestC=-1,bestR=-1,bestDelta=0,bestWater=0; double bestDist=0; int bestY=0;
        for(int r=0;r+d<=n;r++) for(int c=0;c+w<=n;c++) {
            int lo=Integer.MAX_VALUE,hi=Integer.MIN_VALUE; boolean ok=true;
            for(int i=r;i<r+d && ok;i++) for(int j=c;j<c+w;j++) {
                Kind kind=k[i][j];
                if(kind==null || kind==Kind.WATER || avoidCrafted && kind==Kind.CRAFTED) {ok=false;break;}
                lo=Math.min(lo,h[i][j]); hi=Math.max(hi,h[i][j]);
            }
            if(!ok) continue;
            int water=0;
            for(int i=Math.max(0,r-1);i<Math.min(n,r+d+1);i++) for(int j=Math.max(0,c-1);j<Math.min(n,c+w+1);j++)
                if(k[i][j]==Kind.WATER) water=1;
            double dist=Math.hypot(c+w/2.-.5-mid,r+d/2.-.5-mid);
            int delta=hi-lo, wanted=nearWater?1-water:water;
            boolean better=bestC<0 || delta<bestDelta || delta==bestDelta && (wanted<(nearWater?1-bestWater:bestWater)
                || wanted==(nearWater?1-bestWater:bestWater) && dist<bestDist);
            if(better) {bestC=c;bestR=r;bestDelta=delta;bestWater=water;bestDist=dist;bestY=hi;}
        }
        if(bestC<0) return null;
        Map<String,Object> pad=new LinkedHashMap<>();
        pad.put("x",ox+bestC); pad.put("y",bestY); pad.put("z",oz+bestR);
        pad.put("flatness_delta",bestDelta); pad.put("water_adjacent",bestWater==1);
        return pad;
    }
}
