package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Headless-safe orthographic ASCII slices of a small loaded+claimed box. */
public final class VoxelViewQuery {
    public static final int MAX_VISITED = 8192, MAX_SPAN = 24, CLAMP = 64;
    private static final String GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private VoxelViewQuery() {}
    public interface Port {
        /** Build height, loaded chunk and claim, BEFORE any block read. */
        boolean available(int x,int y,int z);
        /** Block resource ID, or null for air. */
        String block(int x,int y,int z);
    }
    public static Map<String,Object> observe(StructureQuery.Cell feet,Map<String,Object> args,Port port) {
        SpatialArgs.only(args,"min","max");
        var a=SpatialArgs.pos(args.get("min"),"min"); var b=SpatialArgs.pos(args.get("max"),"max");
        if(a.x()>b.x() || a.y()>b.y() || a.z()>b.z()) throw new IllegalArgumentException("min must not exceed max");
        long sx=(long)b.x()-a.x()+1,sy=(long)b.y()-a.y()+1,sz=(long)b.z()-a.z()+1;
        if(sx>MAX_SPAN || sy>MAX_SPAN || sz>MAX_SPAN) throw new IllegalArgumentException("span must be at most "+MAX_SPAN+" per axis");
        if(sx*sy*sz>MAX_VISITED) throw new IllegalArgumentException("volume must be at most "+MAX_VISITED);
        int x0=Math.max(a.x(),feet.x()-CLAMP),x1=Math.min(b.x(),feet.x()+CLAMP);
        int y0=Math.max(a.y(),feet.y()-CLAMP),y1=Math.min(b.y(),feet.y()+CLAMP);
        int z0=Math.max(a.z(),feet.z()-CLAMP),z1=Math.min(b.z(),feet.z()+CLAMP);
        boolean truncated=x0!=a.x()||x1!=b.x()||y0!=a.y()||y1!=b.y()||z0!=a.z()||z1!=b.z();
        Map<String,Object> r=new LinkedHashMap<>();
        r.put("what","voxel_projection");
        if(x0>x1 || y0>y1 || z0>z1) {
            r.put("truncated",true); r.put("legend",Map.of()); r.put("top_view",List.of()); r.put("side_view",List.of()); return r;
        }
        int w=x1-x0+1,h=y1-y0+1,d=z1-z0+1;
        String[][][] cell=new String[w][h][d]; // null=air, ""=unavailable
        int reads=0;
        for(int x=0;x<w;x++) for(int y=0;y<h;y++) for(int z=0;z<d;z++) {
            int X=x0+x,Y=y0+y,Z=z0+z;
            reads++;
            if(!port.available(X,Y,Z)) {cell[x][y][z]="";continue;}
            cell[x][y][z]=port.block(X,Y,Z);
        }
        TreeSet<String> ids=new TreeSet<>();
        for(String[][] p:cell) for(String[] q:p) for(String s:q) if(s!=null && !s.isEmpty()) ids.add(s);
        Map<String,Character> glyph=new HashMap<>(); int i=0;
        for(String id:ids) glyph.put(id,i<GLYPHS.length()?GLYPHS.charAt(i++):'#');
        Set<Character> used=new TreeSet<>();
        List<String> top=new ArrayList<>(),side=new ArrayList<>();
        for(int z=0;z<d;z++) {
            StringBuilder sb=new StringBuilder();
            for(int x=0;x<w;x++) {
                char c='.'; 
                for(int y=h-1;y>=0;y--) { String s=cell[x][y][z]; if(s==null) continue; c=s.isEmpty()?'?':glyph.get(s); break; }
                sb.append(c); used.add(c);
            }
            top.add(sb.toString());
        }
        for(int y=h-1;y>=0;y--) {
            StringBuilder sb=new StringBuilder();
            for(int x=0;x<w;x++) {
                char c='.';
                for(int z=0;z<d;z++) { String s=cell[x][y][z]; if(s==null) continue; c=s.isEmpty()?'?':glyph.get(s); break; }
                sb.append(c); used.add(c);
            }
            side.add(sb.toString());
        }
        Map<String,Object> legend=new LinkedHashMap<>();
        for(char c:used) legend.put(String.valueOf(c),c=='.'?"air":c=='?'?"unavailable":c=='#'?"other":null);
        for(var e:glyph.entrySet()) legend.put(String.valueOf(e.getValue()),e.getKey());
        legend.values().removeIf(Objects::isNull);
        r.put("truncated",truncated); r.put("legend",legend); r.put("top_view",top); r.put("side_view",side);
        return r;
    }
}
