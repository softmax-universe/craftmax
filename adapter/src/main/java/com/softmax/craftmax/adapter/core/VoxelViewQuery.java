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
        SpatialArgs.only(args,"min","max","slice_y");
        var a=SpatialArgs.pos(args.get("min"),"min"); var b=SpatialArgs.pos(args.get("max"),"max");
        if(a.x()>b.x() || a.y()>b.y() || a.z()>b.z()) throw new IllegalArgumentException("min must not exceed max");
        if(args.containsKey("slice_y") && args.get("slice_y")==null) throw new IllegalArgumentException("slice_y must be an integer");
        Integer sliceY=SpatialArgs.integer(args,"slice_y",a.y(),b.y(),null);
        long sx=(long)b.x()-a.x()+1,sy=(long)b.y()-a.y()+1,sz=(long)b.z()-a.z()+1;
        if(sx>MAX_SPAN || sy>MAX_SPAN || sz>MAX_SPAN) throw new IllegalArgumentException("span must be at most "+MAX_SPAN+" per axis");
        if(sx*sy*sz>MAX_VISITED) throw new IllegalArgumentException("volume must be at most "+MAX_VISITED);
        int x0=Math.max(a.x(),feet.x()-CLAMP),x1=Math.min(b.x(),feet.x()+CLAMP);
        int y0=Math.max(a.y(),feet.y()-CLAMP),y1=Math.min(b.y(),feet.y()+CLAMP);
        int z0=Math.max(a.z(),feet.z()-CLAMP),z1=Math.min(b.z(),feet.z()+CLAMP);
        boolean truncated=x0!=a.x()||x1!=b.x()||y0!=a.y()||y1!=b.y()||z0!=a.z()||z1!=b.z();
        Map<String,Object> r=new LinkedHashMap<>();
        r.put("what","voxel_projection");
        if(sliceY!=null) { r.put("slice_y",sliceY); r.put("slice_view",List.of()); }
        r.put("bounds",null);
        if(x0>x1 || y0>y1 || z0>z1) {
            r.put("truncated",true); r.put("legend",Map.of()); r.put("top_view",List.of()); r.put("side_view",List.of()); return r;
        }
        r.put("bounds",Map.of("min",Map.of("x",x0,"y",y0,"z",z0),"max",Map.of("x",x1,"y",y1,"z",z1)));
        int w=x1-x0+1,h=y1-y0+1,d=z1-z0+1;
        // Ascending y overwrites the top view. The first non-air z wins on the side.
        String[][] top=new String[d][w],side=new String[h][w];
        String[][] slice=sliceY!=null && sliceY>=y0 && sliceY<=y1?new String[d][w]:new String[0][0];
        for(int x=0;x<w;x++) for(int y=0;y<h;y++) for(int z=0;z<d;z++) {
            int X=x0+x,Y=y0+y,Z=z0+z;
            String id=port.available(X,Y,Z)?port.block(X,Y,Z):"";
            if(slice.length>0 && Y==sliceY) slice[z][x]=id;
            if(id==null) continue;
            top[z][x]=id;
            if(side[h-1-y][x]==null) side[h-1-y][x]=id;
        }
        TreeSet<String> ids=new TreeSet<>();
        for(String[][] view:List.of(top,side,slice)) for(String[] row:view)
            for(String id:row) if(id!=null && !id.isEmpty()) ids.add(id);
        Map<String,Character> glyph=new HashMap<>();
        int i=0; // Reserve three of the 64 legend entries for air, unavailable and overflow.
        for(String id:ids) glyph.put(id,i<64-3?GLYPHS.charAt(i++):'#');
        Map<String,Object> legend=new TreeMap<>();
        r.put("truncated",truncated);
        r.put("top_view",render(top,glyph,legend));
        r.put("side_view",render(side,glyph,legend));
        if(sliceY!=null) r.put("slice_view",render(slice,glyph,legend));
        r.put("legend",legend);
        return r;
    }

    private static List<String> render(String[][] view,Map<String,Character> glyph,Map<String,Object> legend) {
        List<String> rows=new ArrayList<>();
        for(String[] row:view) {
            StringBuilder line=new StringBuilder();
            for(String id:row) {
                char c=id==null?'.':id.isEmpty()?'?':glyph.get(id);
                line.append(c);
                legend.put(String.valueOf(c),c=='.'?"air":c=='?'?"unavailable":c=='#'?"other":id);
            }
            rows.add(line.toString());
        }
        return rows;
    }
}
