package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Actual Java21 String storage with transformed foreign writer attempts. */
class JdkStringPlanTest {
    static final Resource A=new Resource("inventory","string-a"), B=new Resource("world","string-b");
    static Field value, coder, hash, zero;
    Object originalHooks, writer;
    Class<?> writerType;
    CustodyLedger ledger;
    WriteBoundary boundary;
    JdkStringPlan plan;
    String latin, wide, empty, zeroHash;
    String[] texts;
    int controlGrants;

    public static class Writer {
        public void field(Field f,Object owner,Object data) throws Exception { f.set(owner,data); }
        public void array(byte[] bytes,int at) { bytes[at]=bytes[at]; }
        public void fill(byte[] bytes) { Arrays.fill(bytes,0,1,bytes[0]); }
        public void copy(byte[] bytes) { System.arraycopy(bytes,0,bytes,0,bytes.length); }
    }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name); f.setAccessible(true); return f; }
    static String fresh(String source) { return new String(source.toCharArray()); }
    @BeforeAll static void fields() throws Exception {
        value=field(String.class,"value"); coder=field(String.class,"coder"); hash=field(String.class,"hash"); zero=field(String.class,"hashIsZero");
    }
    @BeforeEach void setup() throws Exception {
        Field hooks=field(BoundaryHooks.class,"boundary"); originalHooks=hooks.get(null); hooks.set(null,null);
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,128); BoundaryHooks.install(boundary);
        plan=new JdkStringPlan(32,1024);
        latin=fresh("stone"); wide=fresh("\u4e16\u754c\ud83d\ude00"); empty=fresh(""); zeroHash=new String(new char[]{0});
        texts=new String[]{latin,wide,empty,zeroHash};
        byte[] raw;
        try(InputStream in=Writer.class.getResourceAsStream("/"+Writer.class.getName().replace('.','/')+".class")){raw=in.readAllBytes();}
        byte[] bytes=new StoreTransformer().transform(raw);
        writerType=new ClassLoader(getClass().getClassLoader()) { Class<?> define(){return defineClass(null,bytes,0,bytes.length);} }.define();
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,originalHooks); }
    byte[] bytes(String s) throws Exception { return (byte[])value.get(s); }
    void call(String name,Class<?>[] sig,Object... args) throws Exception { writerType.getMethod(name,sig).invoke(writer,args); }
    void set(Field f,Object owner,Object data) throws Exception { call("field",new Class<?>[]{Field.class,Object.class,Object.class},f,owner,data); }
    void store(byte[] bytes) throws Exception { call("array",new Class<?>[]{byte[].class,int.class},bytes,0); }
    Lease acquire() { return boundary.bindAndAcquire("helper",()->plan.read(texts,Set.of(A,B))); }
    void held(Lease l) { assertTrue(ledger.validate(ledger.receipt(l))); }
    void lost(Lease l,Receipt old) { assertEquals(State.LOST,ledger.receipt(l).state()); assertFalse(ledger.validate(old)); }
    void noPublishedFence() throws Exception {
        Lease control=ledger.acquire("bare-control",List.of(A,B));
        try {
            assertEquals(++controlGrants,ledger.receipt(control).leaseGeneration());
            for(String s:texts) if(s!=null) {
                for(Field f:List.of(value,coder,hash,zero)) { set(f,s,f.get(s)); held(control); }
                byte[] b=bytes(s); if(b!=null && b.length>0) { store(b); held(control); }
            }
            // Fixed static interpretation fields are final. A denied reflective
            // attempt still must reach its hook, without publishing a fence.
            for(BindingPlan.Edge edge:new JdkStringPlan(1,1).read(new String[0],Set.of(A)).edges()) {
                assertThrows(InvocationTargetException.class,()->set(edge.field(),null,edge.field().get(null)));
                held(control);
            }
        } finally { ledger.release(control); }
    }
    void refused() throws Exception { assertThrows(IllegalArgumentException.class,this::acquire); noPublishedFence(); }

    @Test void actualLatinUtf16EmptyZeroAndNormalCachePopulationHold() throws Exception {
        assertEquals(field(String.class,"COMPACT_STRINGS").getBoolean(null)?0:1,coder.getByte(latin));
        assertEquals(1,coder.getByte(wide));
        Lease l=acquire(); Receipt old=ledger.receipt(l);
        assertEquals("stone",latin); assertEquals('\u4e16',wide.charAt(0));
        for(String s:texts) { s.hashCode(); s.equals(fresh(s)); s.length(); s.toCharArray(); }
        assertTrue(zero.getBoolean(zeroHash)); assertEquals(0,zeroHash.hashCode());
        store(new byte[]{1}); held(l); assertTrue(ledger.validate(old));
    }
    @Test void identicalAllStringFieldsRevokeForBothEncodings() throws Exception {
        for(String s:List.of(latin,wide)) for(Field f:List.of(value,coder,hash,zero)) {
            Lease l=acquire(); Receipt old=ledger.receipt(l); set(f,s,f.get(s)); lost(l,old); ledger.release(l);
        }
    }
    @Test void equalBackingArrayDirectFillAndCopyAttemptsRevoke() throws Exception {
        for(String s:List.of(latin,wide)) for(String operation:List.of("array","fill","copy")) {
            Lease l=acquire(); Receipt old=ledger.receipt(l);
            if(operation.equals("array"))store(bytes(s)); else call(operation,new Class<?>[]{byte[].class},bytes(s));
            lost(l,old); ledger.release(l);
        }
    }
    @Test void fixedStringsAndArraysCannotBorrowHelperPermit() throws Exception {
        for(boolean backing:List.of(false,true)) {
            Lease l=acquire(); Receipt old=ledger.receipt(l);
            ledger.helperWrite(l,old,List.of(A,B),()->true,()->{
                if(backing)store(bytes(wide)); else set(hash,latin,hash.get(latin));
            });
            lost(l,old); ledger.release(l);
        }
    }
    @Test void staleReceiptCannotAuthorizeReacquiredGeneration() throws Exception {
        Lease l=acquire(); Receipt old=ledger.receipt(l); store(bytes(latin)); lost(l,old); ledger.release(l);
        Lease next=acquire(); held(next); assertTrue(ledger.receipt(next).leaseGeneration()>old.leaseGeneration());
        assertFalse(ledger.validate(old));
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(next,old,List.of(A,B),()->true,()->fail("stale writer")));
        held(next);
    }
    @Test void sharedStringAndBackingIdentitiesUnionConsumersWithoutDuplicateRoots() throws Exception {
        String alias=new String(latin); assertSame(bytes(latin),bytes(alias));
        texts=new String[]{latin,latin,alias};
        BindingPlan projection=plan.read(texts,Set.of(A,B));
        assertEquals(3,projection.fixedStorage().size());
        Lease l=acquire(); Receipt old=ledger.receipt(l); store(bytes(alias)); lost(l,old);
        assertEquals(Set.of(A,B),old.resources().stream().map(Version::resource).collect(java.util.stream.Collectors.toSet()));
    }
    @Test void nullCoderOddUtf16AndNoncanonicalLatinUtf16Refuse() throws Exception {
        byte[] original=bytes(latin); byte originalCoder=coder.getByte(latin);
        value.set(latin,null); refused(); value.set(latin,original);
        coder.setByte(latin,(byte)2); refused(); coder.setByte(latin,originalCoder);
        byte[] w=bytes(wide); value.set(wide,new byte[]{1}); refused(); value.set(wide,w);
        boolean compact=field(String.class,"COMPACT_STRINGS").getBoolean(null);
        if(compact) {
            byte[] narrow=java.nio.ByteBuffer.allocate(2).order(java.nio.ByteOrder.nativeOrder()).putChar('A').array();
            value.set(latin,narrow); coder.setByte(latin,(byte)1); refused();
            // A UTF16 empty key can match itself by identity yet fail equals
            // with ordinary "". Placement checks cannot repair this encoding.
            value.set(latin,new byte[0]); refused();
        } else {
            coder.setByte(latin,(byte)0); refused();
        }
        value.set(latin,original); coder.setByte(latin,originalCoder); held(acquire());
    }
    @Test void separateConsumerLeasesBothLoseOnEverySharedFixedAttempt() throws Exception {
        for(String name:List.of("value","coder","hash","hashIsZero","bytes")) {
            Lease a=boundary.bindAndAcquire("a",()->plan.read(new String[]{latin},Set.of(A)));
            // Distinct String wrappers exercise shared backing-array identity.
            String other=name.equals("bytes")?new String(latin):latin;
            Lease b=boundary.bindAndAcquire("b",()->plan.read(new String[]{other},Set.of(B)));
            Receipt oldA=ledger.receipt(a), oldB=ledger.receipt(b);
            if(name.equals("bytes"))store(bytes(other));
            else { Field f=field(String.class,name); set(f,latin,f.get(latin)); }
            lost(a,oldA); lost(b,oldB); ledger.release(a); ledger.release(b);
        }
    }
    @Test void forgedNonzeroHashAndZeroFlagRefuseBeforeAnyPublication() throws Exception {
        hash.setInt(latin,123); refused(); hash.setInt(latin,0);
        zero.setBoolean(latin,true); refused(); zero.setBoolean(latin,false);
        hash.setInt(zeroHash,1); refused(); hash.setInt(zeroHash,0);
        held(acquire());
    }
    @Test void cachedAndUncachedRealUtf16HashesBothAdmit() {
        wide.hashCode(); latin.hashCode(); zeroHash.hashCode(); empty.hashCode(); held(acquire());
    }
    @Test void inputAndScanBoundsAndNullRefuse() throws Exception {
        plan=new JdkStringPlan(3,1024); refused();
        plan=new JdkStringPlan(32,1); refused();
        plan=new JdkStringPlan(32,1024); texts=new String[]{latin,null}; refused();
        assertThrows(IllegalArgumentException.class,()->new JdkStringPlan(0,1));
        assertThrows(IllegalArgumentException.class,()->new JdkStringPlan(1,0));
        assertThrows(IllegalArgumentException.class,()->plan.read(texts,Set.of()));
    }
    @Test void inFlightAndCompletedReentrantWritesCannotPublish() throws Exception {
        Object token=BoundaryHooks.before(bytes(latin),null,"pending-string");
        try { assertThrows(IllegalStateException.class,this::acquire); } finally { BoundaryHooks.after(token); }
        noPublishedFence();
        assertThrows(IllegalStateException.class,()->boundary.bindAndAcquire("helper",()->{
            BindingPlan p=plan.read(texts,Set.of(A,B));
            try { store(bytes(latin)); } catch(Exception e){throw new RuntimeException(e);}
            return p;
        })); noPublishedFence(); held(acquire());
    }
    @Test void laterGraphFailureCapacityAndOverlapCannotLeakBindingsOrGeneration() throws Exception {
        NativeGraph bad=new NativeGraph(v->{throw new IllegalArgumentException("unsupported later root");},8,8);
        assertThrows(IllegalArgumentException.class,()->boundary.bindAndAcquire("helper",()->{
            BindingPlan p=plan.read(texts,Set.of(A,B));
            return new BindingPlan(List.of(new BindingPlan.Storage(new Object(),Set.of(A),bad)),p.edges(),p.fixedStorage());
        })); noPublishedFence();
        boundary=new WriteBoundary(ledger,1); field(BoundaryHooks.class,"boundary").set(null,boundary);
        assertThrows(IllegalStateException.class,this::acquire); noPublishedFence();
        boundary=new WriteBoundary(ledger,128); field(BoundaryHooks.class,"boundary").set(null,boundary);
        Lease first=ledger.acquire("overlap",List.of(A)); assertThrows(IllegalStateException.class,this::acquire);
        Lease other=ledger.acquire("other",List.of(B)); store(bytes(latin)); held(first); held(other);
        ledger.release(first); ledger.release(other); held(acquire());
    }
    @Test void staticInterpretationAttemptsRevokeEvenWhenReflectionDeniesStore() throws Exception {
        for(BindingPlan.Edge edge:plan.read(texts,Set.of(A,B)).edges()) {
            Lease l=acquire(); Receipt old=ledger.receipt(l);
            assertThrows(InvocationTargetException.class,()->set(edge.field(),null,edge.field().get(null)));
            lost(l,old); ledger.release(l);
        }
    }
}
