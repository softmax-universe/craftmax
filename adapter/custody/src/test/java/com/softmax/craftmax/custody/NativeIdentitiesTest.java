package com.softmax.craftmax.custody;

import java.lang.ref.Reference;
import java.lang.reflect.Field;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class NativeIdentitiesTest {
    @Test void stableIdentityDoesNotUseEqualsOrRecycleIds() throws Exception {
        NativeIdentities ids=new NativeIdentities(2);
        Object a=new String("same"),b=new String("same");
        long first=ids.identity(a),second=ids.identity(b);
        assertEquals(first,ids.identity(a));assertNotEquals(first,second);
        assertThrows(IllegalStateException.class,()->ids.identity(new Object()));
        // Deterministic reference-queue delivery, not a timing-dependent GC test.
        Field field=NativeIdentities.class.getDeclaredField("values");field.setAccessible(true);
        Map<?,?> entries=(Map<?,?>)field.get(ids);
        Reference<?> key=(Reference<?>)entries.keySet().stream().filter(k->((Reference<?>)k).get()==a).findFirst().orElseThrow();
        key.clear();assertTrue(key.enqueue());
        long third=ids.identity(new Object());assertTrue(third>second);assertEquals(2,entries.size());
        assertEquals(second,ids.identity(b));
    }
    @Test void invalidCapacityAndNullIdentityRefuseWithoutAllocation() {
        assertThrows(IllegalArgumentException.class,()->new NativeIdentities(0));
        NativeIdentities ids=new NativeIdentities(1);assertThrows(NullPointerException.class,()->ids.identity(null));
        Object value=new Object();assertEquals(1,ids.identity(value));assertEquals(1,ids.identity(value));
    }
}
