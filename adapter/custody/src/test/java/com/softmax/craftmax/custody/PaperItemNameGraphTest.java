package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import it.unimi.dsi.fastutil.objects.*;
import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.custody.PaperItemGraphTest.*;

/** Pinned-input layout composition, not native name/rendering qualification. */
class PaperItemNameGraphTest {
    static final String CHAT=N+"network.chat.", LANG=N+"locale.Language", GUAVA="com.google.common.collect.";
    static Loader names;
    static Object unsafe;
    static Method allocate;
    Object stack, prototype, patch, name, text, font, language, map;
    NativeGraph graph;
    CustodyLedger ledger;
    WriteBoundary boundary;
    Object oldHooks, writer;
    Class<?> writerType;
    static final CustodyLedger.Resource A=new CustodyLedger.Resource("item","name-a"), B=new CustodyLedger.Resource("item","name-b");

    // Retain original input descriptors/provenance but strip executable code.
    // The generated hidden sentinel proves composition ONLY, not native lambda
    // behavior. Non-interface final fields are writable fixture coordinates.
    static class Loader extends FixtureLoader {
        final JarFile guava;
        Loader(Path paper,Path guava) throws IOException { super(paper); this.guava=new JarFile(guava.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            boolean selected=name.startsWith(CHAT) || name.equals(LANG) || name.equals(LANG+"$1") || name.startsWith(GUAVA) || name.equals(N+"util.FormattedCharSequence");
            if(!selected) return super.findClass(name);
            try {
                JarFile input=name.startsWith(GUAVA)?guava:jar;
                var entry=input.getJarEntry(name.replace('.','/')+".class");
                if(entry==null) throw new ClassNotFoundException(name);
                byte[] raw; try(var in=input.getInputStream(entry)){raw=in.readAllBytes();}
                String internal=name.replace('.','/');
                boolean sequence=name.equals(N+"util.FormattedCharSequence");
                String parent=name.equals(LANG+"$1")?LANG.replace('.','/'):
                    name.equals(GUAVA+"RegularImmutableList")?"com/google/common/collect/ImmutableList":
                    name.equals(GUAVA+"ImmutableList")?"com/google/common/collect/ImmutableCollection":
                    name.equals(GUAVA+"ImmutableCollection")?"java/util/AbstractCollection":"java/lang/Object";
                ClassWriter out=new ClassWriter(0);
                String[] interfaces=name.equals(GUAVA+"ImmutableList")?new String[]{"java/util/List"}:
                    name.equals(CHAT+"contents.TranslatableContents")?new String[]{"net/minecraft/network/chat/ComponentContents"}:null;
                out.visit(Opcodes.V21,Opcodes.ACC_PUBLIC|(sequence || name.equals(CHAT+"ComponentContents")?Opcodes.ACC_INTERFACE|Opcodes.ACC_ABSTRACT:0),internal,null,parent,interfaces);
                new ClassReader(raw).accept(new ClassVisitor(Opcodes.ASM9) {
                    @Override public FieldVisitor visitField(int access,String field,String desc,String signature,Object value) {
                        boolean keep=(access&Opcodes.ACC_STATIC)==0 || field.equals("EMPTY") || field.equals("DEFAULT_FONT") || field.equals("instance");
                        return keep?out.visitField(sequence?access:access&~Opcodes.ACC_FINAL,field,desc,null,value):null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                if(sequence) {
                    out.visitMethod(Opcodes.ACC_PUBLIC|Opcodes.ACC_ABSTRACT,"accept","()Z",null,null).visitEnd();
                    MethodVisitor m=out.visitMethod(Opcodes.ACC_PUBLIC|Opcodes.ACC_STATIC,"empty","()Z",null,null);
                    m.visitCode();m.visitInsn(Opcodes.ICONST_1);m.visitInsn(Opcodes.IRETURN);m.visitMaxs(1,0);m.visitEnd();
                    m=out.visitMethod(Opcodes.ACC_PUBLIC|Opcodes.ACC_STATIC,"sentinel","()L"+internal+";",null,null);
                    m.visitCode();
                    m.visitInvokeDynamicInsn("accept","()L"+internal+";",new Handle(Opcodes.H_INVOKESTATIC,"java/lang/invoke/LambdaMetafactory","metafactory","(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodHandle;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;",false),
                        org.objectweb.asm.Type.getMethodType("()Z"),new Handle(Opcodes.H_INVOKESTATIC,internal,"empty","()Z",true),org.objectweb.asm.Type.getMethodType("()Z"));
                    m.visitInsn(Opcodes.ARETURN);m.visitMaxs(1,0);m.visitEnd();
                    m=out.visitMethod(Opcodes.ACC_STATIC,"<clinit>","()V",null,null);
                    m.visitCode();m.visitMethodInsn(Opcodes.INVOKESTATIC,internal,"sentinel","()L"+internal+";",true);
                    m.visitFieldInsn(Opcodes.PUTSTATIC,internal,"EMPTY","L"+internal+";");m.visitInsn(Opcodes.RETURN);m.visitMaxs(1,0);m.visitEnd();
                }
                out.visitEnd(); NativeInputs.record(this,internal,raw); byte[] bytes=out.toByteArray(); return defineClass(name,bytes,0,bytes.length);
            } catch(IOException e){throw new ClassNotFoundException(name,e);}
        }
        @Override public void close() throws IOException { super.close();guava.close(); }
    }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name);f.setAccessible(true);return f; }
    static Class<?> cls(String name) throws Exception {return Class.forName(name,true,names);}
    static Object object(String name) throws Exception {return allocate.invoke(unsafe,cls(name));}
    static void put(Object owner,String name,Object value) throws Exception {field(owner.getClass(),name).set(owner,value);}
    static Object value(Object owner,String name) throws Exception {return field(owner.getClass(),name).get(owner);}
    @BeforeAll static void inputs() throws Exception {
        PaperItemGraphTest.inputs();
        String libraries=System.getenv("CUSTODY_PAPER_LIBRARIES");
        Assumptions.assumeTrue(libraries!=null,"requires pinned Paper libraries");
        Path guava;try(var files=Files.walk(Path.of(libraries))){guava=files.filter(p->p.getFileName().toString().equals("guava-33.3.1-jre.jar")).findFirst().orElseThrow();}
        names=new Loader(Path.of(System.getenv("CUSTODY_PAPER_JAR")),guava);
        Class<?> u=Class.forName("sun.misc.Unsafe");unsafe=field(u,"theUnsafe").get(null);allocate=u.getMethod("allocateInstance",Class.class);
    }
    @AfterAll static void closeNames() throws Exception {if(names!=null)names.close();PaperItemGraphTest.close();}
    Object cold(String key) throws Exception {
        Object name=object(CHAT+"MutableComponent"), text=object(CHAT+"contents.TranslatableContents");
        put(text,"key",new String(key.toCharArray()));put(text,"args",new Object[0]);
        Object parts=object(GUAVA+"RegularImmutableList");put(parts,"array",new Object[0]);put(text,"decomposedParts",parts);
        put(name,"contents",text);put(name,"siblings",new ArrayList<>());put(name,"style",field(cls(CHAT+"Style"),"EMPTY").get(null));
        put(name,"visualOrderText",field(cls(N+"util.FormattedCharSequence"),"EMPTY").get(null));return name;
    }
    @BeforeEach @SuppressWarnings("unchecked") void setup() throws Exception {
        oldHooks=field(BoundaryHooks.class,"boundary").get(null);field(BoundaryHooks.class,"boundary").set(null,null);
        Object style=object(CHAT+"Style");field(style.getClass(),"EMPTY").set(null,style);
        font=object(N+"resources.ResourceLocation");put(font,"namespace",new String("minecraft".toCharArray()));put(font,"path",new String("default".toCharArray()));field(style.getClass(),"DEFAULT_FONT").set(null,font);
        cls(N+"util.FormattedCharSequence");
        language=object(LANG+"$1");map=Map.of(new String("block.minecraft.stone".toCharArray()),new String("Stone".toCharArray()),new String("other".toCharArray()),new String("Other".toCharArray()));
        put(language,"val$map1",map);field(cls(LANG),"instance").set(null,language);
        name=cold("block.minecraft.stone");text=value(name,"contents");
        PaperItemGraph reader=new PaperItemGraph(names,128);graph=new NativeGraph(reader,512,4096);
        prototype=object(N+"core.component.DataComponentMap$Builder$SimpleMap");Reference2ObjectMap<Object,Object> defaults=new Reference2ObjectArrayMap<>();
        defaults.put(field(cls(N+"core.component.DataComponents"),"ITEM_NAME").get(null),name);put(prototype,"map",defaults);
        patch=new Reference2ObjectOpenHashMap<>();Object components=object(N+"core.component.PatchedDataComponentMap");put(components,"prototype",prototype);put(components,"patch",patch);
        stack=object(N+"world.item.ItemStack");put(stack,"item",field(cls(N+"world.item.Items"),"STONE").get(null));put(stack,"components",components);
        ledger=new CustodyLedger(()->true,32);boundary=new WriteBoundary(ledger,2048);BoundaryHooks.install(boundary);
        byte[] raw;try(var in=PaperLanguagePlanTest.Writer.class.getResourceAsStream("/"+PaperLanguagePlanTest.Writer.class.getName().replace('.','/')+".class")){raw=in.readAllBytes();}
        byte[] transformed=new StoreTransformer().transform(raw);
        writerType=new ClassLoader(getClass().getClassLoader()){Class<?> define(){return defineClass(null,transformed,0,transformed.length);}}.define();writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception {field(BoundaryHooks.class,"boundary").set(null,oldHooks);}
    CustodyLedger.Lease acquire(CustodyLedger.Resource resource){return boundary.bindAndAcquire("helper",()->new BindingPlan(List.of(new BindingPlan.Storage(stack,Set.of(resource),graph)),List.of()));}
    void attempt(Field f,Object receiver) throws Exception {writerType.getMethod("field",Field.class,Object.class,Object.class).invoke(writer,f,receiver,f.get(receiver));}
    @Test void sameClosureComposesFixedNameFontLanguageStringsAndAllStaticEdges() throws Exception {
        var p=graph.project(stack,Set.of(A));
        for(Object expected:List.of(name,text,value(text,"key"),field(String.class,"value").get(value(text,"key")),font,language,map))
            assertTrue(p.dependencies().storage().stream().anyMatch(s->s.root()==expected) || p.dependencies().edges().stream().anyMatch(e->e.owner()==expected));
        for(String expected:List.of("EMPTY","DEFAULT_FONT","instance"))assertTrue(p.dependencies().edges().stream().anyMatch(e->e.field().getName().equals(expected)));
        assertTrue(ledger.validate(ledger.receipt(acquire(A))));
    }
    @Test void independentlyHeldConsumersLoseBeforeEqualStaticFontLanguageAndStringAttempts() throws Exception {
        List<Map.Entry<Field,Object>> targets=List.of(
            new AbstractMap.SimpleEntry<>(field(cls(CHAT+"Style"),"EMPTY"),null),
            new AbstractMap.SimpleEntry<>(field(cls(CHAT+"Style"),"DEFAULT_FONT"),null),
            new AbstractMap.SimpleEntry<>(field(cls(N+"util.FormattedCharSequence"),"EMPTY"),null),
            new AbstractMap.SimpleEntry<>(field(cls(LANG),"instance"),null),
            Map.entry(field(language.getClass(),"val$map1"),language),Map.entry(field(font.getClass(),"path"),font),
            Map.entry(field(String.class,"value"),value(text,"key")));
        for(var target:targets) for(boolean helper:List.of(false,true)) {
            var a=acquire(A);var b=acquire(B);var ra=ledger.receipt(a);var rb=ledger.receipt(b);
            Runnable write=()->{try{attempt(target.getKey(),target.getValue());}catch(InvocationTargetException e){assertInstanceOf(IllegalAccessException.class,e.getCause());}catch(Exception e){throw new RuntimeException(e);}};
            if(helper)ledger.helperWrite(a,ra,Set.of(A),()->true,write::run);else write.run();
            assertFalse(ledger.validate(ra));assertFalse(ledger.validate(rb));ledger.release(a);ledger.release(b);
        }
    }
    @Test void retainedTranslationKeyFontAndLanguageBytesLoseEvenUnderHelperAuthority() throws Exception {
        List<String> strings=new ArrayList<>();strings.add((String)value(text,"key"));strings.add((String)value(font,"path"));
        for(Object s:((Map<?,?>)map).keySet())strings.add((String)s);
        for(Object s:((Map<?,?>)map).values())strings.add((String)s);
        for(String s:strings)for(boolean helper:List.of(false,true)){
            var a=acquire(A);var b=acquire(B);var ra=ledger.receipt(a);var rb=ledger.receipt(b);
            byte[] bytes=(byte[])field(String.class,"value").get(s);
            Runnable write=()->{try{writerType.getMethod("bytes",byte[].class).invoke(writer,(Object)bytes);}catch(Exception e){throw new RuntimeException(e);}};
            if(helper)ledger.helperWrite(a,ra,Set.of(A),()->true,write::run);else write.run();
            assertFalse(ledger.validate(ra));assertFalse(ledger.validate(rb));ledger.release(a);ledger.release(b);
        }
    }
    @Test @SuppressWarnings("unchecked") void publicationComposesNewNameAndRetainsRemovedAliasesAndOriginalReceipt() throws Exception {
        var lease=acquire(A);var original=ledger.receipt(lease);Object replacement=cold("block.minecraft.dirt");
        Object key=field(cls(N+"core.component.DataComponents"),"ITEM_NAME").get(null);
        var defaults=(Reference2ObjectMap<Object,Object>)value(prototype,"map");
        ledger.helperWrite(lease,original,Set.of(A),()->true,()->{
            try(var ignored=boundary.before(defaults,replacement,"name publication")){defaults.put(key,replacement);}
        });
        assertTrue(ledger.validate(ledger.receipt(lease)));assertFalse(ledger.validate(original));
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(lease,original,Set.of(A),()->true,()->fail("stale write")));
        attempt(field(String.class,"value"),value(value(replacement,"contents"),"key"));assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state());
        ledger.release(lease);var next=acquire(A);var current=ledger.receipt(next);
        attempt(field(String.class,"value"),value(text,"key"));assertFalse(ledger.validate(current));
    }
    @Test void malformedNameAndLanguageRefuseAtomicallyWithoutPublishingOtherRoots() throws Exception {
        put(text,"args",new Object[]{"argument"});assertThrows(IllegalArgumentException.class,()->acquire(A));put(text,"args",new Object[0]);
        put(language,"val$map1",Map.of("single","entry"));assertThrows(IllegalArgumentException.class,()->acquire(A));put(language,"val$map1",map);
        var control=ledger.acquire("control",List.of(A));attempt(field(font.getClass(),"path"),font);assertTrue(ledger.validate(ledger.receipt(control)));ledger.release(control);
        assertTrue(ledger.validate(ledger.receipt(acquire(A))));
    }
    @Test void pendingStaticAndStringAliasAttemptsPreventAdmission() throws Exception {
        Object pending=BoundaryHooks.beforeStatic(cls(CHAT+"Style"),"DEFAULT_FONT",cls(N+"resources.ResourceLocation").descriptorString(),font,"pending font");
        try {assertThrows(IllegalStateException.class,()->acquire(A));}finally{BoundaryHooks.after(pending);}
        byte[] backing=(byte[])field(String.class,"value").get(value(text,"key"));
        try(var pendingBytes=boundary.before(backing,null,"pending name bytes")){
            assertThrows(IllegalStateException.class,()->acquire(A));
        }
        var control=ledger.acquire("control",Set.of(A));attempt(field(font.getClass(),"path"),font);assertTrue(ledger.validate(ledger.receipt(control)));ledger.release(control);
        assertTrue(ledger.validate(ledger.receipt(acquire(A))));
    }
    @Test void warmFallbackSiblingAndOversizedNameProfilesRemainClosed() throws Exception {
        put(text,"fallback","fallback");assertThrows(IllegalArgumentException.class,()->acquire(A));put(text,"fallback",null);
        put(text,"decomposedWith",language);assertThrows(IllegalArgumentException.class,()->acquire(A));put(text,"decomposedWith",null);
        Object siblings=value(name,"siblings");put(name,"siblings",new ArrayList<>(List.of(name)));assertThrows(IllegalArgumentException.class,()->acquire(A));put(name,"siblings",siblings);
        Object sentinel=value(name,"visualOrderText");put(name,"visualOrderText",null);assertThrows(IllegalArgumentException.class,()->acquire(A));put(name,"visualOrderText",sentinel);
        assertThrows(IllegalArgumentException.class,()->new PaperItemNamePlan(names,8,1024).read(List.of(name),Set.of(A)));
        assertTrue(ledger.validate(ledger.receipt(acquire(A))));
    }
}
