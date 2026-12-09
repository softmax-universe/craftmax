package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.objectweb.asm.Opcodes.*;
import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.custody.PaperItemGraphTest.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Pinned original field layouts, explicitly stripped executable server setup.
 * These assembled storage controls are NOT real native/production qualification. */
class PaperContainerTerminalPlanTest {
    static final String B=N+"world.level.block.entity.";
    static final Map<String,Set<String>> KEEP=Map.of(
        B+"BarrelBlockEntity",Set.of("items","maxStack"),
        B+"RandomizableContainerBlockEntity",Set.of("lootTable","lootTableSeed"),
        B+"BaseContainerBlockEntity",Set.of(),
        B+"BlockEntity",Set.of("persistentDataContainer","components"));
    static final class Loader extends FixtureLoader {
        Loader(Path path) throws IOException { super(path); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            if(!KEEP.containsKey(name)) return super.findClass(name);
            try {
                byte[] input;
                try(InputStream in=jar.getInputStream(jar.getJarEntry(name.replace('.','/')+".class"))) { input=in.readAllBytes(); }
                if(record) NativeInputs.record(this,name.replace('.','/'),input);
                String parent=switch(name) {
                    case B+"BarrelBlockEntity" -> B+"RandomizableContainerBlockEntity";
                    case B+"RandomizableContainerBlockEntity" -> B+"BaseContainerBlockEntity";
                    case B+"BaseContainerBlockEntity" -> B+"BlockEntity";
                    default -> "java.lang.Object";
                };
                String internal=name.replace('.','/'),superName=parent.replace('.','/');
                ClassWriter cw=new ClassWriter(0);cw.visit(V21,ACC_PUBLIC,internal,null,superName,null);
                new ClassReader(input).accept(new ClassVisitor(ASM9) {
                    @Override public FieldVisitor visitField(int a,String f,String d,String s,Object v) {
                        return KEEP.get(name).contains(f)?cw.visitField(a & ~ACC_FINAL,f,d,null,v):null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                PaperBlockEntityPlanTest.Loader.constructor(cw,internal,superName);cw.visitEnd();
                byte[] bytes=cw.toByteArray();return defineClass(name,bytes,0,bytes.length);
            } catch(IOException e) { throw new ClassNotFoundException(name,e); }
        }
    }
    public static class Writer {
        public void field(Field field,Object owner,Object value) throws Exception { field.set(owner,value); }
        public void list(List<Object> list,Object value) { list.set(0,value); }
    }
    static final Resource WORLD=new Resource("terminal","world"),ITEMS=new Resource("terminal","items"),
        PDC=new Resource("terminal","pdc"),HELPER=new Resource("terminal","helper");
    final PaperItemGraphTest f=new PaperItemGraphTest();
    Object barrel,data,oldHooks,writer;Class<?> writerType;List<Object> list;NativeGraph tags;
    PaperContainerTerminalPlan profile;CustodyLedger ledger;WriteBoundary boundary;
    @BeforeAll static void inputs() throws Exception {
        PaperItemGraphTest.inputs();loader.close();
        loader=new Loader(Path.of(System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"))));
    }
    @AfterAll static void close() throws Exception { PaperItemGraphTest.close(); }
    @BeforeEach @SuppressWarnings("unchecked") void setup() throws Exception {
        f.setup();
        for(String name:KEEP.keySet()) Class.forName(name,true,loader);
        barrel=node("world.level.block.entity.BarrelBlockEntity");
        Constructor<?> ctor=type("core.NonNullList").getDeclaredConstructor(List.class,Object.class);ctor.setAccessible(true);
        list=(List<Object>)ctor.newInstance(Arrays.asList(f.stack,f.stack),f.stack);
        data=Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer",true,loader).getConstructor().newInstance();
        setField(barrel,"items",list);setField(barrel,"maxStack",64);
        setField(data,"customDataTags",new HashMap<String,Object>());
        setField(barrel,"persistentDataContainer",data);setField(barrel,"components",f.prototype);
        tags=new NativeGraph(new PaperPdcGraph(data.getClass(),128),512,4096);
        profile=new PaperContainerTerminalPlan(loader,f.graph,tags);
        Field hooks=PaperContainerGraphTest.field(BoundaryHooks.class,"boundary");oldHooks=hooks.get(null);hooks.set(null,null);
        ledger=new CustodyLedger(()->true,64);boundary=new WriteBoundary(ledger,16384);BoundaryHooks.install(boundary);
        writerType=JdkUuidRegistryPlanTest.define(new StoreTransformer().transform(JdkUuidRegistryPlanTest.bytes(Writer.class)));
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { PaperContainerGraphTest.field(BoundaryHooks.class,"boundary").set(null,oldHooks); }
    static void setField(Object root,String name,Object value) throws Exception { PaperBlockEntityPlanTest.field(root,name).set(root,value); }
    BindingPlan plan() {
        BindingPlan terminal=profile.read(barrel,WORLD,ITEMS,PDC);
        List<BindingPlan.Storage> storage=new ArrayList<>(terminal.storage());
        storage.add(new BindingPlan.Storage(f.stack,Set.of(HELPER),f.graph));
        return new BindingPlan(storage,terminal.edges(),terminal.fixedStorage());
    }
    Lease acquire() { return boundary.bindAndAcquire("helper",this::plan); }
    void fieldWrite(String name,Object value) throws Exception {
        writerType.getMethod("field",Field.class,Object.class,Object.class)
            .invoke(writer,PaperBlockEntityPlanTest.field(barrel,name),barrel,value);
    }
    void listWrite(Object alias) throws Exception { writerType.getMethod("list",List.class,Object.class).invoke(writer,alias,f.stack); }
    void lost(Lease lease,Receipt old) { assertEquals(State.LOST,ledger.receipt(lease).state());assertFalse(ledger.validate(old)); }
    @Test void originalTerminalHelperAndPdcGraphsComposeWithSeparateResources() {
        BindingPlan plan=plan();assertEquals(Set.of(WORLD,ITEMS,PDC,HELPER),plan.resources());
        Lease lease=acquire();assertTrue(ledger.validate(ledger.receipt(lease)));
        assertSame(list,assertDoesNotThrow(()->PaperBlockEntityPlanTest.get(barrel,"items")));
    }
    @Test void equalOriginalListAndMetadataEdgesRevokeBeforeAcknowledgement() throws Exception {
        for(String name:List.of("items","components","persistentDataContainer","maxStack","lootTable","lootTableSeed")) {
            Lease lease=acquire();Receipt old=ledger.receipt(lease);
            fieldWrite(name,PaperBlockEntityPlanTest.get(barrel,name));lost(lease,old);ledger.release(lease);
        }
    }
    @Test void preexistingListAliasesLoseBothIndependentConsumers() throws Exception {
        List<Object> second=Arrays.asList(new PaperContainerGraphTest().elements(list));
        for(Object alias:List.of(list,list.subList(0,1),list.reversed(),second)) {
            Lease a=acquire(),b=boundary.bindAndAcquire("other",()->profile.read(barrel,
                new Resource("other","world"),new Resource("other","items"),new Resource("other","pdc")));
            Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(b);listWrite(alias);lost(a,oldA);lost(b,oldB);
            ledger.release(a);ledger.release(b);
        }
    }
    @Test void originalHelperReceiptConsumesOnceAndRetiredListAliasesStayBound() throws Exception {
        Lease lease=acquire();Receipt old=ledger.receipt(lease);Object retained=list;
        Constructor<?> ctor=type("core.NonNullList").getDeclaredConstructor(List.class,Object.class);ctor.setAccessible(true);
        Object replacement=ctor.newInstance(Arrays.asList(f.stack,f.stack),f.stack);
        ledger.helperWrite(lease,old,plan().resources(),()->true,()->fieldWrite("items",replacement));
        Receipt current=ledger.receipt(lease);assertTrue(ledger.validate(current));assertFalse(ledger.validate(old));
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(lease,old,plan().resources(),()->true,()->fail("stale setter")));
        listWrite(retained);lost(lease,current);
    }
    @Test void fixedLootAndLimitCannotBorrowHelperPermit() throws Exception {
        for(String name:List.of("maxStack","lootTable","lootTableSeed")) {
            Lease lease=acquire();Receipt old=ledger.receipt(lease);
            ledger.helperWrite(lease,old,plan().resources(),()->true,
                ()->fieldWrite(name,PaperBlockEntityPlanTest.get(barrel,name)));
            lost(lease,old);assertEquals(old.helperWrites(),ledger.receipt(lease).helperWrites());ledger.release(lease);
        }
    }
    @Test void unknownContainerLootAndMalformedStorageRefuseAtomically() throws Exception {
        assertThrows(IllegalArgumentException.class,()->profile.read(new Object(),WORLD,ITEMS,PDC));
        for(String unsupported:List.of("ChestBlockEntity","ShulkerBoxBlockEntity"))
            assertThrows(IllegalArgumentException.class,()->profile.read(node("world.level.block.entity."+unsupported),WORLD,ITEMS,PDC));
        for(String name:List.of("items","components","persistentDataContainer")) {
            Object original=PaperBlockEntityPlanTest.get(barrel,name);setField(barrel,name,null);
            assertThrows(IllegalArgumentException.class,this::acquire);assertEquals(0,boundary.boundObjects());setField(barrel,name,original);
        }
        for(int limit:List.of(0,-1,100)) {
            setField(barrel,"maxStack",limit);assertThrows(IllegalArgumentException.class,this::acquire);assertEquals(0,boundary.boundObjects());
        }
        setField(barrel,"maxStack",64);setField(barrel,"lootTableSeed",1L);
        assertThrows(IllegalArgumentException.class,this::acquire);assertEquals(0,boundary.boundObjects());
        setField(barrel,"lootTableSeed",0L);setField(barrel,"lootTable",node("resources.ResourceKey"));
        assertThrows(IllegalArgumentException.class,this::acquire);assertEquals(0,boundary.boundObjects());
    }
    @Test void unsupportedItemPublicationCannotProduceAnAcknowledgedReceipt() throws Exception {
        Lease lease=acquire();Receipt old=ledger.receipt(lease);
        var map=(Map<Object,Object>)f.patch;map.put(new Object(),Optional.of(1));
        assertThrows(Exception.class,()->ledger.helperWrite(lease,old,plan().resources(),()->true,()->listWrite(list)));
        assertFalse(ledger.validate(old));assertNotEquals(State.HELD,ledger.receipt(lease).state());
    }
    @Test void pendingAliasRefusesWholeHelperAndTerminalPlanWithoutPartialBindings() throws Exception {
        for(Object alias:List.of(list,list.subList(0,1),new PaperContainerGraphTest().elements(list),f.stack)) {
            try(Write ignored=boundary.before(alias,null,"pending terminal writer")) {
                assertThrows(IllegalStateException.class,this::acquire);assertEquals(0,boundary.boundObjects());
            }
        }
        Lease lease=acquire();assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void unrelatedContainerStorageDoesNotConsumeOriginalReceipt() throws Exception {
        Lease lease=acquire();Receipt old=ledger.receipt(lease);listWrite(new ArrayList<>(List.of(f.stack)));
        assertTrue(ledger.validate(old));assertSame(f.stack,list.getFirst());
    }
}
