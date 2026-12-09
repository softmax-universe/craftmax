package com.softmax.craftmax.custody;

import java.io.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Executes real transformed JDK mutation call sites against retained aliases. */
class FixedMapAliasTest {
    public static final class Hooks {
        static WriteBoundary boundary;
        public static Object before(Object value,Object reference,String site) { return boundary.before(value,reference,site); }
        public static void after(Object token) { ((Write)token).close(); }
        public static void failed(Object token) { ((Write)token).failed(); }
    }
    Class<?> writer;
    final Resource resource=new Resource("fixed-map","membership");
    @BeforeEach void setup() throws Exception {
        byte[] input;
        try (InputStream in=getClass().getResourceAsStream("fixture/MapAliasWriter.class")) { input=in.readAllBytes(); }
        byte[] transformed=new StoreTransformer().transform(input); ClassWriter out=new ClassWriter(0);
        new ClassReader(transformed).accept(new ClassVisitor(Opcodes.ASM9,out) {
            @Override public MethodVisitor visitMethod(int a,String n,String d,String s,String[] e) {
                return new MethodVisitor(Opcodes.ASM9,super.visitMethod(a,n,d,s,e)) {
                    @Override public void visitMethodInsn(int op,String owner,String name,String desc,boolean iface) {
                        if (owner.equals(Type.getInternalName(BoundaryHooks.class))) owner=Type.getInternalName(Hooks.class);
                        super.visitMethodInsn(op,owner,name,desc,iface);
                    }
                };
            }
        },0);
        byte[] bytes=out.toByteArray(); writer=new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null,bytes,0,bytes.length); }
        }.define();
    }
    Object call(String name,Class<?>[] types,Object... args) throws Exception { return writer.getMethod(name,types).invoke(null,args); }
    record Operation(String method,Class<?> type,Object receiver,Object argument) {}
    void verify(Map<Object,Object> map,Operation op,boolean helper) throws Exception {
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,1024); Hooks.boundary=boundary;
        var fixed=new ArrayList<BindingPlan.FixedStorage>(); fixed.add(new BindingPlan.FixedStorage(map,Set.of(resource)));
        for (var entry:map.entrySet()) fixed.add(new BindingPlan.FixedStorage(entry,Set.of(resource)));
        Lease lease=boundary.bindAndAcquire("helper",new BindingPlan(List.of(),List.of(),fixed)); Receipt prior=ledger.receipt(lease);
        CustodyLedger.Mutation action=() -> {
            if (op.type()==Iterator.class) call(op.method(),new Class<?>[]{Iterator.class},op.receiver());
            else call(op.method(),new Class<?>[]{op.type(),Object.class},op.receiver(),op.argument());
        };
        if (helper) ledger.helperWrite(lease,prior,List.of(resource),() -> true,action); else action.run();
        assertFalse(ledger.validate(prior),op.method()+" "+op.receiver().getClass()); assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void retainedAndFreshHashAndLinkedViewsAndIteratorsCannotBorrowHelperAuthority() throws Exception {
        for (boolean linked:List.of(false,true)) for (boolean helper:List.of(false,true)) for (int kind=0;kind<9;kind++) {
            Map<Object,Object> map=linked?new LinkedHashMap<>():new HashMap<>(); Object key=new Object(),value=new Object(); map.put(key,value);
            Object receiver; Operation op;
            if (kind<3) {
                Collection<?> view=kind==0?map.keySet():kind==1?map.values():map.entrySet();
                Object argument=kind==0?key:kind==1?value:map.entrySet().iterator().next();
                op=new Operation("removeCollection",Collection.class,view,argument);
            } else if (kind<6) {
                Iterator<?> it=kind==3?map.keySet().iterator():kind==4?map.values().iterator():map.entrySet().iterator(); it.next();
                op=new Operation("removeIterator",Iterator.class,it,null);
            } else if (kind==6) op=new Operation("setEntry",Map.Entry.class,map.entrySet().iterator().next(),value);
            else if (kind==7) op=new Operation("removeMap",Map.class,Collections.synchronizedMap(map),key);
            else op=new Operation("removeMap",Map.class,Collections.checkedMap(map,Object.class,Object.class),key);
            verify(map,op,helper);
            if (kind!=6) assertTrue(map.isEmpty(),"actual removal did not execute");
        }
    }
    @Test void nestedCheckedSynchronizedAndReversedAliasesReachFixedMapOrEntry() throws Exception {
        for (int kind=0;kind<8;kind++) {
            LinkedHashMap<Object,Object> map=new LinkedHashMap<>(); Object key=new Object(),value=new Object(); map.put(key,value);
            Map<Object,Object> checked=Collections.checkedMap(map,Object.class,Object.class);
            Operation op=switch(kind) {
                case 0 -> new Operation("removeCollection",Collection.class,Collections.checkedCollection(Collections.synchronizedCollection(map.keySet()),Object.class),key);
                case 1 -> new Operation("removeCollection",Collection.class,Collections.synchronizedCollection(checked.entrySet()),checked.entrySet().iterator().next());
                case 2 -> new Operation("removeMap",Map.class,map.reversed(),key);
                case 3 -> new Operation("removeCollection",Collection.class,map.sequencedKeySet().reversed(),key);
                case 4 -> new Operation("removeCollection",Collection.class,map.sequencedValues().reversed(),value);
                case 5 -> new Operation("setEntry",Map.Entry.class,checked.entrySet().iterator().next(),value);
                default -> {
                    Iterator<?> it=kind==6?Collections.checkedCollection(map.keySet(),Object.class).iterator():checked.entrySet().iterator(); it.next();
                    yield new Operation("removeIterator",Iterator.class,it,null);
                }
            };
            verify(map,op,true); if (kind!=5) assertTrue(map.isEmpty());
        }
    }
    @Test void sequencedMapEqualStoresPollsAndRetainedMethodReferenceAreInstrumented() throws Exception {
        for (String method:List.of("putFirst","putLast","pollFirstEntry","pollLastEntry","retainedPoll")) {
            LinkedHashMap<Object,Object> map=new LinkedHashMap<>(); Object key=new Object(),value=new Object(); map.put(key,value);
            Runnable retained=method.equals("retainedPoll")?(Runnable)call("retainedPoll",new Class<?>[]{SequencedMap.class},map.reversed()):null;
            CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,64); Hooks.boundary=boundary;
            Lease lease=boundary.bindAndAcquire("helper",new BindingPlan(List.of(),List.of(),List.of(new BindingPlan.FixedStorage(map,Set.of(resource)))));
            Receipt prior=ledger.receipt(lease);
            if (retained!=null) retained.run();
            else if (method.startsWith("put")) call(method,new Class<?>[]{SequencedMap.class,Object.class,Object.class},map.reversed(),key,value);
            else call(method,new Class<?>[]{SequencedMap.class},map.reversed());
            assertFalse(ledger.validate(prior),method); assertEquals(State.LOST,ledger.receipt(lease).state());
        }
    }
    @Test void decoratorResolutionAlsoInvalidatesSeparateTerminalResourceOnTheSameMap() throws Exception {
        HashMap<Object,Object> map=new HashMap<>(); Object key=new Object(),value=new Object(); map.put(key,value);
        var terminal=new Resource("fixed-map","terminal-composition");
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,64); Hooks.boundary=boundary;
        boundary.bindGraph(map,List.of(terminal),new NativeGraph(ignored -> List.of(),64,64));
        Lease terminalLease=ledger.acquire("terminal",List.of(terminal)); Receipt originalTerminal=ledger.receipt(terminalLease);
        Lease fixed=boundary.bindAndAcquire("fixed",new BindingPlan(List.of(),List.of(),List.of(new BindingPlan.FixedStorage(map,Set.of(resource)))));
        Receipt originalFixed=ledger.receipt(fixed);
        call("removeMap",new Class<?>[]{Map.class,Object.class},Collections.checkedMap(map,Object.class,Object.class),key);
        assertTrue(map.isEmpty()); assertFalse(ledger.validate(originalFixed)); assertFalse(ledger.validate(originalTerminal));
    }
    @Test void unrelatedViewMutationAndReaderAccessKeepOriginalReceipt() throws Exception {
        HashMap<Object,Object> map=new HashMap<>(); Object key=new Object(),value=new Object(); map.put(key,value);
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,64); Hooks.boundary=boundary;
        Lease lease=boundary.bindAndAcquire("helper",new BindingPlan(List.of(),List.of(),List.of(new BindingPlan.FixedStorage(map,Set.of(resource)))));
        Receipt prior=ledger.receipt(lease); HashMap<Object,Object> other=new HashMap<>(); other.put(key,value);
        call("removeCollection",new Class<?>[]{Collection.class,Object.class},other.keySet(),key);
        assertSame(value,map.get(key)); assertSame(key,map.keySet().iterator().next()); assertTrue(ledger.validate(prior));
    }
}
