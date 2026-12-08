package com.softmax.craftmax.adapter.core;

/** Component-aware bounded transfer planning on an isolated slot snapshot.
 * Hosts write the proposal only after rechecking every slot and their generation. */
public final class StackSlots {
    private StackSlots() {}
    public interface Items<T> {
        boolean empty(T item);
        boolean similar(T a,T b);
        int count(T item);
        int maximum(T item);
        T amount(T item,int count);
    }
    public record Transfer<T>(T[] source, T[] destination, int given) {}
    /** Detached proposals only. Each component variant keeps its exact identity. */
    public static <T> Transfer<T> transfer(T[] source, T[] destination, int count,
            java.util.function.Predicate<T> requested, Items<T> items) {
        if (count < 1 || count > 64) throw new IllegalArgumentException("count must be 1..64");
        T[] from = source.clone(), to = destination.clone();
        int given = 0;
        for (int i = 0; i < from.length && given < count; i++) {
            T item = from[i];
            if (items.empty(item) || !requested.test(item)) continue;
            int n = receive(to, item, Math.min(items.count(item), count - given), items);
            if (n > 0) from[i] = items.amount(item, items.count(item) - n);
            given += n;
        }
        return new Transfer<>(from, to, given);
    }
    public static <T> int room(T held,T item,Items<T> items) {
        return items.empty(held)?Math.min(64,items.maximum(item)):
            items.similar(held,item)?Math.max(0,Math.min(64,items.maximum(held))-items.count(held)):0;
    }
    public static <T> int receive(T[] slots,T item,int count,Items<T> items) {
        int moved=0;
        for(int pass=0;pass<2;pass++) for(int i=0;i<slots.length && moved<count;i++) {
            if(pass==0?items.empty(slots[i]):!items.empty(slots[i])) continue;
            int n=Math.min(count-moved,room(slots[i],item,items));
            if(n<=0) continue;
            slots[i]=items.amount(item,(items.empty(slots[i])?0:items.count(slots[i]))+n); moved+=n;
        }
        return moved;
    }
    public static <T> int remove(T[] slots,T item,int count,Items<T> items) {
        int moved=0;
        for(int i=0;i<slots.length && moved<count;i++) if(!items.empty(slots[i]) && items.similar(slots[i],item)) {
            int n=Math.min(count-moved,items.count(slots[i]));
            slots[i]=items.amount(slots[i],items.count(slots[i])-n); moved+=n;
        }
        return moved;
    }
}
