package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Action;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.function.Function;
import java.util.function.Predicate;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.entity.SignBlockEntity;
import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.EventFactory;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.Container;
import net.minecraft.world.entity.item.ItemEntity;

/** Owner-attributed pre-commit callbacks, not vanilla menu clicks.
 * Every callback is followed by native snapshot and custody revalidation.
 */
public final class FabricContainerEvents {
    private FabricContainerEvents() {}
    record Cell(int x,int y,int z) {
        static Cell of(BlockPos p) {return new Cell(p.getX(),p.getY(),p.getZ());}
        BlockPos blockPos() {return new BlockPos(x,y,z);}
        Map<String,Object> pos() {return Map.of("x",x,"y",y,"z",z);}
    }
    record Remembered(UUID owner,String dimension,String kind,List<Cell> cells,Map<String,Integer> items,
                      String signLabel,long at) {
        Remembered {cells=List.copyOf(cells);items=Map.copyOf(items);}
        Map<String,Object> wire() {
            Map<String,Object> row=new LinkedHashMap<>();row.put("dimension",dimension);row.put("kind",kind);
            row.put("pos",cells.getFirst().pos());row.put("double",cells.size()==2);row.put("items",items);row.put("at",at);
            if(signLabel!=null)row.put("signLabel",signLabel);return row;
        }
    }
    /** Last observed inventories, never authorization or a live stock guarantee. Owner+dimension scoped. */
    static final class Memory {
        private final Path file;
        private List<Remembered> records=new ArrayList<>();
        Memory(Path file) throws IOException {
            this.file=file;
            if(Files.exists(file)) {
                try {
                    var saved=FabricState.JSON.readValue(file.toFile(),Remembered[].class);
                    for(var r:saved) {
                        if(r.owner==null || r.dimension==null || r.kind==null || r.cells.isEmpty() || r.cells.size()>2
                            || r.items.size()>54 || r.items.values().stream().anyMatch(n->n==null || n<1)
                            || r.signLabel!=null && r.signLabel.length()>40)throw new IllegalArgumentException();
                        records.add(r);
                    }
                    if(records.size()>1024)throw new IllegalArgumentException();
                } catch(RuntimeException e) {throw new IOException("invalid container memory",e);}
            }
        }
        void record(UUID owner,String dimension,String kind,List<Cell> cells,Map<String,Integer> items,String label,long at) throws IOException {
            if(cells.isEmpty() || cells.size()>2)throw new IllegalArgumentException("invalid container cells");
            List<Cell> canonical=cells.stream().distinct().sorted(Comparator.comparingInt(Cell::x)
                .thenComparingInt(Cell::y).thenComparingInt(Cell::z)).toList();
            List<Remembered> next=new ArrayList<>(records);
            next.removeIf(r->r.owner.equals(owner) && r.dimension.equals(dimension) && r.cells.stream().anyMatch(canonical::contains));
            while(next.stream().filter(r->r.owner.equals(owner)).count()>=128) {
                next.remove(next.stream().filter(r->r.owner.equals(owner)).findFirst().orElseThrow());
            }
            if(next.size()>=1024)next.removeFirst();
            next.add(new Remembered(owner,dimension,kind,canonical,items,label,at));
            FabricState.atomic(file,FabricState.JSON.writeValueAsBytes(next));records=next;
        }
        List<Map<String,Object>> all(UUID owner,String dimension) {
            return records.stream().filter(r->r.owner.equals(owner) && r.dimension.equals(dimension)).map(Remembered::wire).toList();
        }
    }
    /** Adjacent side or above either half, deterministic and visibility-filtered; both sign faces are world data. */
    static String signLabel(List<BlockPos> cells,Function<BlockPos,List<String>> text) {
        Set<BlockPos> visited=new HashSet<>();
        for(BlockPos cell:cells) for(Direction d:List.of(Direction.EAST,Direction.WEST,Direction.SOUTH,Direction.NORTH,Direction.UP)) {
            BlockPos p=cell.relative(d);if(cells.contains(p) || !visited.add(p))continue;
            List<String> lines=text.apply(p);if(lines==null)continue;
            String label=String.join(" ",lines.stream().map(String::strip).filter(s->!s.isEmpty()).toList());
            if(!label.isEmpty())return label.substring(0,Math.min(40,label.length()));
        }
        return null;
    }
    static void remember(Memory memory,UUID owner,ServerLevel level,List<BlockPos> cells,Container contents,Predicate<BlockPos> visible) {
        Map<String,Integer> items=new TreeMap<>();
        for(int i=0;i<contents.getContainerSize();i++) {
            var s=contents.getItem(i);if(!s.isEmpty())items.merge(BuiltInRegistries.ITEM.getKey(s.getItem()).toString(),s.getCount(),Integer::sum);
        }
        String label=signLabel(cells,p->{
            if(!level.isInWorldBounds(p) || !level.hasChunkAt(p) || !visible.test(p))return null;
            if(!(level.getBlockEntity(p) instanceof SignBlockEntity sign))return null;
            List<String> lines=new ArrayList<>();
            for(var slot:net.minecraft.world.level.block.entity.SignTextSlot.values())
                for(var line:sign.getText(slot).getMessages(false))lines.add(line.getString());
            return lines;
        });
        try { memory.record(owner,level.dimension().identifier().toString(),
            BuiltInRegistries.BLOCK.getKey(level.getBlockState(cells.getFirst()).getBlock()).toString(),
            cells.stream().map(Cell::of).toList(),items,label,System.currentTimeMillis());
        } catch(IOException e) {System.getLogger(FabricContainerEvents.class.getName()).log(System.Logger.Level.WARNING,"container memory save failed",e);}
    }
    @FunctionalInterface public interface ContainerCallback {
        boolean allow(ServerPlayer owner, BlockPos target);
    }
    @FunctionalInterface public interface PickupCallback {
        boolean allow(ServerPlayer owner, ItemEntity item);
    }
    public static final Event<ContainerCallback> OPEN = containerEvent();
    public static final Event<ContainerCallback> TRANSFER = containerEvent();
    public static final Event<PickupCallback> PICKUP = EventFactory.createArrayBacked(PickupCallback.class,
        listeners -> (owner,item) -> { for(var listener:listeners) if(!listener.allow(owner,item)) return false; return true; });
    private static Event<ContainerCallback> containerEvent() {
        return EventFactory.createArrayBacked(ContainerCallback.class,
            listeners -> (owner,target) -> { for(var listener:listeners) if(!listener.allow(owner,target)) return false; return true; });
    }
    public enum Phase { OPEN, TRANSFER }
    @FunctionalInterface public interface Before {
        boolean allow(Phase phase,ServerPlayer owner,ServerLevel level,BlockPos position,Container container,Action action);
    }
    public static final Event<Before> BEFORE=EventFactory.createArrayBacked(Before.class,listeners->(phase,owner,level,pos,container,action)->{
        for(Before listener:listeners) {
            try {if(!listener.allow(phase,owner,level,pos,container,action)) return false;}
            catch(RuntimeException failure) {return false;}
        }
        return true;
    });
}
