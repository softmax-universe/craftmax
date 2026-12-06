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
