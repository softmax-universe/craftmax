package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import com.softmax.craftmax.custody.PaperBlockEntityPlan.Position;

/** Executes unmodified pinned fastutil, not a hand-modeled hash lookup. */
class PaperFastutilRegistryPlanTest {
    static class Loader extends ClassLoader implements AutoCloseable {
        final JarFile jar;
        Loader(Path path) throws IOException { super(PaperFastutilRegistryPlanTest.class.getClassLoader()); jar=new JarFile(path.toFile()); }
        @Override protected synchronized Class<?> loadClass(String name,boolean resolve) throws ClassNotFoundException {
            if (!name.startsWith("it.unimi.dsi.fastutil.")) return super.loadClass(name,resolve);
            Class<?> type=findLoadedClass(name); if (type==null) type=findClass(name); if (resolve) resolveClass(type); return type;
        }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            try {
                String internal=name.replace('.','/'); var entry=jar.getJarEntry(internal+".class");
                if (entry==null) throw new ClassNotFoundException(name);
                byte[] bytes; try (InputStream in=jar.getInputStream(entry)) { bytes=in.readAllBytes(); }
                NativeInputs.record(this,internal,bytes); return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        @Override public void close() throws IOException { jar.close(); }
    }
    record Key(int x,int y,int z) { @Override public int hashCode() { return (y+z*31)*31+x; } }
    static Loader loader;
    Object map; PaperFastutilRegistryPlan reader;
    final Resource resource=new Resource("position-registry","native");
    @BeforeAll static void open() throws Exception {
        String path=System.getenv("CUSTODY_FASTUTIL_JAR"); Assumptions.assumeTrue(path!=null,"opt-in real pinned fastutil required"); loader=new Loader(Path.of(path));
    }
    @AfterAll static void close() throws Exception { if (loader!=null) loader.close(); }
    @BeforeEach void setup() throws Exception {
        map=Class.forName("it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap",true,loader).getConstructor().newInstance();
        reader=new PaperFastutilRegistryPlan(map,8192,4096);
    }
    static Field field(Object map,String name) throws Exception {
        for (Class<?> c=map.getClass();c!=null;c=c.getSuperclass()) {
            try { var f=c.getDeclaredField(name); f.setAccessible(true); return f; } catch (NoSuchFieldException ignored) {}
        }
        throw new NoSuchFieldException(name);
    }
    static Object get(Object root,String name) throws Exception { return field(root,name).get(root); }
    static void set(Object root,String name,Object value) throws Exception { field(root,name).set(root,value); }
    void put(Object key,Object value) throws Exception { map.getClass().getMethod("put",Object.class,Object.class).invoke(map,key,value); }
    Position decode(Object value) { Key k=(Key)value; return new Position(k.x(),k.y(),k.z()); }
    Map<Position,Object> read() { return reader.read(map,this::decode,Set.of(resource),new ArrayList<>()); }
    @Test void actualNativeLookupAndSeededSignedResizeWorkloadAgree() throws Exception {
        Random random=new Random(7053); Map<Position,Object> expected=new HashMap<>();
        for (int i=0;i<1000;i++) { Key k=new Key(random.nextInt(),random.nextInt(),random.nextInt()); Object value=new Object(); put(k,value); expected.put(decode(k),value); }
        assertEquals(expected,read());
        for (var e:expected.entrySet()) assertSame(e.getValue(),map.getClass().getMethod("get",Object.class).invoke(map,new Key(e.getKey().x(),e.getKey().y(),e.getKey().z())));
    }
    @Test void malformedProbePlacementDefaultNullKeyAndSizeRefuse() throws Exception {
        put(new Key(48,64,-32),new Object()); Object[] keys=(Object[])get(map,"key"), values=(Object[])get(map,"value");
        int i=0; while (keys[i]==null) i++; int other=(i+1)&((Integer)get(map,"mask"));
        Object k=keys[i],v=values[i]; keys[i]=null; values[i]=null; keys[other]=k; values[other]=v;
        assertThrows(IllegalArgumentException.class,this::read); keys[other]=null; values[other]=null; keys[i]=k; values[i]=v;
        set(map,"defRetValue",v); assertThrows(IllegalArgumentException.class,this::read); set(map,"defRetValue",null);
        set(map,"size",2); assertThrows(IllegalArgumentException.class,this::read); set(map,"size",1);
        put(null,v); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void arraysKeysAndMapAreFixedWithoutBindingEntityValues() throws Exception {
        Key k=new Key(1,2,3); Object v=new Object(); put(k,v); List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        reader.read(map,this::decode,Set.of(resource),fixed);
        Set<Object> roots=Collections.newSetFromMap(new IdentityHashMap<>()); fixed.forEach(f -> roots.add(f.root()));
        for (Object expected:List.of(map,get(map,"key"),get(map,"value"),k)) assertTrue(roots.contains(expected)); assertFalse(roots.contains(v));
        for (Object root:roots) {
            CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(l,8192);
            Lease lease=b.bindAndAcquire("helper",new BindingPlan(List.of(),List.of(),fixed)); Receipt prior=l.receipt(lease);
            l.helperWrite(lease,prior,List.of(resource),() -> true,() -> { try (Write w=b.before(root,null,"same position registry write")) {} }); assertFalse(l.validate(prior));
        }
    }
    @Test void malformedMaskLoadFactorCapacityAndSpareSlotsDeny() throws Exception {
        put(new Key(1,2,3),new Object());
        for (var change:List.of(new Object[]{"mask",5},new Object[]{"f",Float.NaN},new Object[]{"n",3},new Object[]{"maxFill",0})) {
            String name=(String)change[0]; Object prior=get(map,name); set(map,name,change[1]); assertThrows(IllegalArgumentException.class,this::read); set(map,name,prior);
        }
        Object[] keys=(Object[])get(map,"key"),values=(Object[])get(map,"value"); int i=0; while (keys[i]!=null) i++;
        values[i]=new Object(); assertThrows(IllegalArgumentException.class,this::read);
    }
}
