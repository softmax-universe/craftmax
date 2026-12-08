package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import java.lang.invoke.*;
import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;

class InstrumentedHandlesTest {
    public static class Target {
        public static int value;
        public static int read(int[] array) { return array[0]; }
        public static int write(int[] array) { array[0] = array[0]; return array[0]; }
        public static native int nativeRead(int[] array);
    }
    public static class Caller {
        public static Object invoke(MethodHandle handle, Object argument) throws Throwable {
            return handle.asType(MethodType.methodType(Object.class,Object.class)).invokeExact(argument);
        }
    }
    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private Field installed;
    private Object prior;
    private Class<?> target, caller;
    private static Class<?> transformed(Class<?> source) throws Exception {
        byte[] raw;
        try (var input = source.getResourceAsStream("/"+source.getName().replace('.','/')+".class")) { raw=input.readAllBytes(); }
        byte[] bytes = new StoreTransformer().transform(raw);
        var loader = new ClassLoader(source.getClassLoader()) {
            Class<?> define() { return defineClass(source.getName(), bytes,0,bytes.length); }
        };
        Class<?> defined = loader.define();
        NativeInputs.record(loader,source.getName().replace('.','/'),raw);
        return defined;
    }
    @BeforeEach void setup() throws Exception {
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,256);
        installed=BoundaryHooks.class.getDeclaredField("boundary"); installed.setAccessible(true);
        prior=installed.get(null); installed.set(null,boundary);
        target=transformed(Target.class); caller=transformed(Caller.class);
    }
    @AfterEach void restore() throws Exception { installed.set(null,prior); }
    private MethodHandle method(String name) throws Exception {
        return MethodHandles.lookup().findStatic(target,name,MethodType.methodType(int.class,int[].class));
    }
    @Test void adaptedInstrumentedReaderRetainsGrantButIdenticalWriterLosesItAtActualTarget() throws Exception {
        int[] array={1}; var resource=new CustodyLedger.Resource("test","handle-target");
        boundary.bind(array,List.of(resource)); var lease=ledger.acquire("helper",List.of(resource));
        var receipt=ledger.receipt(lease);
        var invoke=caller.getMethod("invoke",MethodHandle.class,Object.class);
        assertEquals(1,invoke.invoke(null,method("read"),array));
        assertTrue(ledger.validate(receipt));
        assertEquals(1,invoke.invoke(null,method("write"),array));
        var lost=ledger.receipt(lease); assertEquals(CustodyLedger.State.LOST,lost.state());
        assertFalse(ledger.validate(receipt)); assertTrue(lost.reason().contains("Target.write"),lost.toString());
        assertEquals(1,array[0]);
    }
    @Test void unobservedNativeBootstrapFieldAndConstructorHandlesNeverBecomeSafeViaAdaptation() throws Exception {
        assertFalse(InstrumentedHandles.safe(MethodHandles.lookup().findStatic(Target.class,"read",MethodType.methodType(int.class,int[].class))));
        assertFalse(InstrumentedHandles.safe(method("nativeRead")));
        var setter=MethodHandles.lookup().findStaticSetter(target,"value",int.class);
        assertFalse(InstrumentedHandles.safe(setter));
        assertFalse(InstrumentedHandles.safe(BoundaryHooks.handleasType(setter,MethodType.methodType(void.class,Object.class))));
        assertFalse(InstrumentedHandles.safe(MethodHandles.lookup().findConstructor(target,MethodType.methodType(void.class))));
        assertFalse(InstrumentedHandles.safe(MethodHandles.lookup().findStatic(Arrays.class,"fill",MethodType.methodType(void.class,int[].class,int.class))));
    }
    @Test void onlyActualAdaptationsOfObservedMethodsCarryTargetProvenance() throws Exception {
        MethodHandle read=method("read");
        assertTrue(InstrumentedHandles.safe(read));
        assertTrue(InstrumentedHandles.safe(BoundaryHooks.handleasType(read,MethodType.methodType(Object.class,Object.class))));
        assertTrue(InstrumentedHandles.safe(BoundaryHooks.handlebindTo(read,new int[]{1})));
        assertTrue(InstrumentedHandles.safe(BoundaryHooks.handleasFixedArity(read)));
        var spread=BoundaryHooks.handleasSpreader(read,int[][].class,1);
        assertTrue(InstrumentedHandles.safe(spread));
        assertTrue(InstrumentedHandles.safe(BoundaryHooks.handleasCollector(spread,int[][].class,1)));
        assertTrue(InstrumentedHandles.safe(BoundaryHooks.handleasVarargsCollector(read,int[].class)));
    }
}
