package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.io.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.objectweb.asm.Opcodes.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Pinned layouts, deliberately stripped initialization. Live Paper is a separate
 * gate: these tests do not qualify production acquisition. */
class PaperHolderCompletionPlanTest {
    static final String M=PaperChunkRegistrationPlanTest.M;
    static final String C="net.minecraft.world.level.chunk.";
    static final String[] STATUSES={"EMPTY","STRUCTURE_STARTS","STRUCTURE_REFERENCES","BIOMES","NOISE","SURFACE","CARVERS","FEATURES","INITIALIZE_LIGHT","LIGHT","SPAWN","FULL"};
    static final Map<String,Set<String>> KEEP=Map.of(
        M+"NewChunkHolder",Set.of("chunkCompletions","lastChunkCompletion","currentGenStatus","ALL_STATUSES","CHUNK_COMPLETION_ARRAY_HANDLE"),
        M+"NewChunkHolder$ChunkCompletion",Set.of("chunk","genStatus"),
        C+"status.ChunkStatus",statusFields(),
        C+"ImposterProtoChunk",Set.of("wrapped","allowWrites"));
    static Set<String> statusFields() { Set<String> names=new HashSet<>(List.of(STATUSES)); names.add("index"); return Set.copyOf(names); }
    static class Loader extends PaperChunkSectionPlanTest.LayoutLoader {
        Loader(Path paper) throws IOException { super(paper); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            if (!KEEP.containsKey(name)) return super.findClass(name);
            try {
                String internal=name.replace('.','/');
                byte[] input; try (InputStream in=jar.getInputStream(jar.getJarEntry(internal+".class"))) { input=in.readAllBytes(); }
                if (record) NativeInputs.record(this,internal,input);
                return defineLayout(name,input,KEEP.get(name));
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        Class<?> defineLayout(String name,byte[] input,Set<String> fields) {
            String internal=name.replace('.','/'); ClassWriter cw=new ClassWriter(0);
            String parent=name.equals(C+"ImposterProtoChunk")?(C+"ChunkAccess").replace('.','/'):"java/lang/Object";
            cw.visit(V21,ACC_PUBLIC,internal,null,parent,null);
            new ClassReader(input).accept(new ClassVisitor(ASM9) {
                @Override public FieldVisitor visitField(int access,String field,String desc,String sig,Object value) {
                    return fields.contains(field)?cw.visitField(access,field,desc,null,value):null;
                }
            },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
            boolean status=name.equals(C+"status.ChunkStatus");
            MethodVisitor ctor=cw.visitMethod(ACC_PUBLIC,"<init>",status?"(I)V":"()V",null,null); ctor.visitCode();
            ctor.visitVarInsn(ALOAD,0); ctor.visitMethodInsn(INVOKESPECIAL,parent,"<init>","()V",false);
            if (status) { ctor.visitVarInsn(ALOAD,0); ctor.visitVarInsn(ILOAD,1); ctor.visitFieldInsn(PUTFIELD,internal,"index","I"); }
            ctor.visitInsn(RETURN); ctor.visitMaxs(2,status?2:1); ctor.visitEnd();
            if (status) {
                MethodVisitor m=cw.visitMethod(ACC_STATIC,"<clinit>","()V",null,null); m.visitCode();
                for (int i=0;i<STATUSES.length;i++) {
                    m.visitTypeInsn(NEW,internal); m.visitInsn(DUP); m.visitIntInsn(BIPUSH,i);
                    m.visitMethodInsn(INVOKESPECIAL,internal,"<init>","(I)V",false);
                    m.visitFieldInsn(PUTSTATIC,internal,STATUSES[i],"L"+internal+";");
                }
                m.visitInsn(RETURN); m.visitMaxs(3,0); m.visitEnd();
            } else if (name.equals(M+"NewChunkHolder")) {
                String st=(C+"status.ChunkStatus").replace('.','/');
                MethodVisitor m=cw.visitMethod(ACC_STATIC,"<clinit>","()V",null,null); m.visitCode();
                m.visitIntInsn(BIPUSH,STATUSES.length); m.visitTypeInsn(ANEWARRAY,st);
                for (int i=0;i<STATUSES.length;i++) {
                    m.visitInsn(DUP); m.visitIntInsn(BIPUSH,i); m.visitFieldInsn(GETSTATIC,st,STATUSES[i],"L"+st+";"); m.visitInsn(AASTORE);
                }
                m.visitFieldInsn(PUTSTATIC,internal,"ALL_STATUSES","[L"+st+";");
                m.visitLdcInsn(org.objectweb.asm.Type.getObjectType("[L"+internal+"$ChunkCompletion;"));
                m.visitMethodInsn(INVOKESTATIC,"java/lang/invoke/MethodHandles","arrayElementVarHandle","(Ljava/lang/Class;)Ljava/lang/invoke/VarHandle;",false);
                m.visitFieldInsn(PUTSTATIC,internal,"CHUNK_COMPLETION_ARRAY_HANDLE","Ljava/lang/invoke/VarHandle;");
                m.visitInsn(RETURN); m.visitMaxs(4,0); m.visitEnd();
            }
            cw.visitEnd(); byte[] bytes=cw.toByteArray(); return defineClass(name,bytes,0,bytes.length);
        }
    }
    static Loader loader;
    Object chunk,holder,imposter,last; Object[] completions,statuses;
    PaperHolderCompletionPlan reader;
    final Resource resource=new Resource("holder-completion-layout","world/3/-2");
    static Class<?> type(String name) throws Exception { return Class.forName(name,true,loader); }
    static Object node(String name) throws Exception { return type(name).getConstructor().newInstance(); }
    static Field field(Object owner,String name) throws Exception { Field f=(owner instanceof Class<?> c?c:owner.getClass()).getDeclaredField(name); f.setAccessible(true); return f; }
    static Object get(Object owner,String name) throws Exception { return field(owner,name).get(owner instanceof Class<?>?null:owner); }
    static void set(Object owner,String name,Object value) throws Exception { field(owner,name).set(owner instanceof Class<?>?null:owner,value); }
    @BeforeAll static void open() throws Exception {
        String paper=System.getenv("CUSTODY_PAPER_JAR"); Assumptions.assumeTrue(paper!=null,"opt-in pinned Paper required");
        loader=new Loader(Path.of(paper));
    }
    @AfterAll static void close() throws Exception { if (loader!=null) loader.close(); }
    @BeforeEach void setup() throws Exception {
        chunk=node(C+"LevelChunk"); holder=node(M+"NewChunkHolder");
        populate(holder,chunk,loader);
        statuses=(Object[])get(type(M+"NewChunkHolder"),"ALL_STATUSES");
        completions=(Object[])get(holder,"chunkCompletions"); last=get(holder,"lastChunkCompletion");
        imposter=get(completions[0],"chunk"); reader=new PaperHolderCompletionPlan(chunk);
    }
    static void populate(Object holder,Object chunk,ClassLoader loader) throws Exception {
        Object imposter=Class.forName(C+"ImposterProtoChunk",true,loader).getConstructor().newInstance();
        set(imposter,"wrapped",chunk); set(imposter,"allowWrites",false);
        Object[] statuses=(Object[])get(Class.forName(M+"NewChunkHolder",true,loader),"ALL_STATUSES");
        Class<?> completion=Class.forName(M+"NewChunkHolder$ChunkCompletion",true,loader);
        Object[] completions=(Object[])Array.newInstance(completion,STATUSES.length);
        for (int i=0;i<STATUSES.length;i++) {
            Object c=completion.getConstructor().newInstance(); set(c,"chunk",i==STATUSES.length-1?chunk:imposter); set(c,"genStatus",statuses[i]); completions[i]=c;
        }
        set(holder,"chunkCompletions",completions); set(holder,"lastChunkCompletion",completions[STATUSES.length-1]);
        set(holder,"currentGenStatus",statuses[STATUSES.length-1]);
    }
    Object completion(Object value,Object status) throws Exception {
        Object c=node(M+"NewChunkHolder$ChunkCompletion"); set(c,"chunk",value); set(c,"genStatus",status); return c;
    }
    BindingPlan read() { return reader.read(holder,chunk,resource); }
    @Test void coherentFullAndWrappedEarlierCompletionsAreAcceptedWithoutRecursingChunks() {
        BindingPlan plan=read(); assertEquals(Set.of(resource),plan.resources()); assertTrue(plan.storage().isEmpty());
        assertTrue(plan.fixedStorage().stream().noneMatch(f -> f.root()==chunk || f.root()==holder));
    }
    @Test void explicitMandatoryFieldsAndFixedRootsCannotDisappearFromTheProjection() throws Exception {
        var expected=new IdentityHashMap<Object,Set<String>>();
        expected.put(holder,Set.of("chunkCompletions","lastChunkCompletion","currentGenStatus"));
        expected.put(imposter,Set.of("wrapped","allowWrites"));
        for (Object s:statuses) expected.put(s,Set.of("index"));
        for (Object c:completions) expected.put(c,Set.of("chunk","genStatus"));
        var actual=new IdentityHashMap<Object,Set<String>>();
        BindingPlan plan=read();
        for (BindingPlan.Edge e:plan.edges()) {
            assertNull(e.graph()); assertEquals(Set.of(resource),e.resources());
            actual.computeIfAbsent(e.owner(),ignored -> new HashSet<>()).add(e.field().getName());
        }
        assertEquals(expected.size(),actual.size());
        expected.forEach((owner,fields) -> assertEquals(fields,actual.get(owner)));
        Set<Object> fixed=Collections.newSetFromMap(new IdentityHashMap<>());
        for (BindingPlan.FixedStorage f:plan.fixedStorage()) fixed.add(f.root());
        Set<Object> expectedFixed=Collections.newSetFromMap(new IdentityHashMap<>());
        expectedFixed.addAll(List.of(holder.getClass(),statuses[0].getClass(),statuses,completions));
        assertEquals(expectedFixed,fixed);
    }
    @Test void distinctLatestRecordWithTheSameNativeChunkAndFullStatusIsAcceptedAndWatched() throws Exception {
        Object equivalent=completion(chunk,statuses[11]); set(holder,"lastChunkCompletion",equivalent);
        BindingPlan plan=read();
        assertTrue(plan.edges().stream().anyMatch(e -> e.owner()==equivalent && e.field().getName().equals("chunk")));
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,512);
        Lease lease=boundary.bindAndAcquire("helper",this::read); Receipt prior=ledger.receipt(lease);
        Field f=field(equivalent,"chunk");
        try (Write ignored=boundary.beforeField(equivalent,f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),chunk,"equivalent latest record")) {}
        assertFalse(ledger.validate(prior));
    }
    @Test void staleExpectedReceiptCannotRefreshAfterCompletionReplacementAndReacquisition() throws Exception {
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,512);
        Lease first=boundary.bindAndAcquire("helper",this::read); Receipt prior=ledger.receipt(first);
        try (Write ignored=boundary.before(completions,null,"identical completion replacement")) {}
        ledger.release(first);
        Lease next=boundary.bindAndAcquire("helper",this::read); Receipt current=ledger.receipt(next);
        assertFalse(ledger.validate(prior)); assertTrue(ledger.validate(current));
        assertTrue(current.leaseGeneration()>prior.leaseGeneration());
        assertThrows(IllegalStateException.class,() -> ledger.helperWrite(next,prior,List.of(resource),() -> true,
            () -> fail("stale completion receipt executed helper commit")));
        assertTrue(ledger.validate(current));
    }
    @Test void nullMissingWrongLengthAndMismatchedFullCompletionDeny() throws Exception {
        set(holder,"chunkCompletions",null); assertThrows(IllegalArgumentException.class,this::read); set(holder,"chunkCompletions",completions);
        set(holder,"lastChunkCompletion",null); assertThrows(IllegalArgumentException.class,this::read); set(holder,"lastChunkCompletion",last);
        set(holder,"chunkCompletions",Array.newInstance(last.getClass(),STATUSES.length-1)); assertThrows(IllegalArgumentException.class,this::read);
        set(holder,"chunkCompletions",completions); completions[11]=completion(node(C+"LevelChunk"),statuses[11]); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void detachedLastChunkWrongStatusAndWrappedChunkDeny() throws Exception {
        set(last,"chunk",node(C+"LevelChunk")); assertThrows(IllegalArgumentException.class,this::read); set(last,"chunk",chunk);
        set(last,"genStatus",statuses[10]); assertThrows(IllegalArgumentException.class,this::read); set(last,"genStatus",statuses[11]);
        set(imposter,"wrapped",node(C+"LevelChunk")); assertThrows(IllegalArgumentException.class,this::read); set(imposter,"wrapped",chunk);
        set(holder,"currentGenStatus",statuses[10]); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void lowerCompletionNullWrongIndexOrUnwrappedOtherChunkDeny() throws Exception {
        Object before=completions[4]; completions[4]=null; assertThrows(IllegalArgumentException.class,this::read);
        completions[4]=completion(imposter,statuses[3]); assertThrows(IllegalArgumentException.class,this::read);
        completions[4]=completion(node(C+"LevelChunk"),statuses[4]); assertThrows(IllegalArgumentException.class,this::read);
        completions[4]=before; assertNotNull(read());
    }
    @Test void canonicalStatusArrayAndIndexCorruptionDenyAndRestore() throws Exception {
        Object before=statuses[3]; statuses[3]=statuses[2];
        try { assertThrows(IllegalArgumentException.class,this::read); } finally { statuses[3]=before; }
        Field index=field(before,"index"); index.setInt(before,8);
        try { assertThrows(IllegalArgumentException.class,this::read); } finally { index.setInt(before,3); }
        assertNotNull(read());
    }
    @Test void everyFixedFieldAndArrayIsValueIndependentAndCannotBorrowHelperAuthority() throws Exception {
        BindingPlan plan=read();
        for (BindingPlan.Edge e:plan.edges()) {
            CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,512);
            Lease lease=boundary.bindAndAcquire("helper",this::read); Receipt old=ledger.receipt(lease); Field f=e.field();
            Object value=f.getType().isPrimitive()?null:f.get(Modifier.isStatic(f.getModifiers())?null:e.owner());
            ledger.helperWrite(lease,old,List.of(resource),() -> true,() -> {
                try (Write ignored=boundary.beforeField(e.owner(),f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),value,"same completion edge")) {}
            });
            assertFalse(ledger.validate(old),f.toString()); assertEquals(State.LOST,ledger.receipt(lease).state(),f.toString());
        }
        for (Object array:List.of(completions,statuses,holder.getClass(),statuses[0].getClass())) {
            CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,512);
            Lease lease=boundary.bindAndAcquire("helper",this::read); Receipt old=ledger.receipt(lease);
            ledger.helperWrite(lease,old,List.of(resource),() -> true,() -> {
                try (Write ignored=boundary.before(array,null,"same completion slot or static owner")) {}
            });
            assertFalse(ledger.validate(old));
        }
    }
    void unpublished(CustodyLedger ledger,WriteBoundary boundary) {
        Lease control=ledger.acquire("unpublished-control",List.of(resource)); Receipt prior=ledger.receipt(control);
        for (BindingPlan.Edge e:read().edges()) {
            Field f=e.field();
            try (Write ignored=boundary.beforeField(e.owner(),f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),null,"failed plan must leave no field authority")) {}
            assertTrue(ledger.validate(prior),f.toString());
        }
        for (Object root:List.of(completions,statuses,holder.getClass(),statuses[0].getClass())) {
            try (Write ignored=boundary.before(root,null,"failed plan must leave no fixed authority")) {}
            assertTrue(ledger.validate(prior));
        }
        ledger.release(control);
    }
    @Test void initialInflightWriteAndCapacityDenialPublishNothing() {
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(ledger,512);
        try (Write ignored=boundary.before(completions,null,"initial completion writer")) {
            assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",this::read));
            assertEquals(0,boundary.boundObjects());
        }
        unpublished(ledger,boundary);
        WriteBoundary small=new WriteBoundary(ledger,1);
        assertThrows(IllegalStateException.class,() -> small.bindAndAcquire("helper",this::read)); assertEquals(0,small.boundObjects());
        unpublished(ledger,small);
        assertTrue(ledger.validate(ledger.receipt(boundary.bindAndAcquire("helper",this::read))));
    }
}
