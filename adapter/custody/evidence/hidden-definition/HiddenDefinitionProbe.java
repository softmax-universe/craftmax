package com.softmax.craftmax.custody;
import java.lang.invoke.*;
import java.util.*;
import java.util.function.Consumer;
import com.softmax.craftmax.custody.shaded.asm.*;
public class HiddenDefinitionProbe {
  public static class Factory {
    public static Object make(byte[] bytes) throws Throwable {
      return MethodHandles.lookup().defineHiddenClass(bytes,true).lookupClass().getConstructor().newInstance();
    }
  }
  public static void main(String[] args) throws Exception {
    var ledger = new CustodyLedger(() -> true,16);
    var boundary = new WriteBoundary(ledger,32);
    BoundaryHooks.install(boundary);
    ClassWriter cw = new ClassWriter(0);
    String name="com/softmax/craftmax/custody/HiddenConsumer";
    cw.visit(65,1,name,null,"java/lang/Object",new String[]{"java/util/function/Consumer"});
    var m=cw.visitMethod(1,"<init>","()V",null,null);m.visitCode();m.visitVarInsn(25,0);
    m.visitMethodInsn(183,"java/lang/Object","<init>","()V",false);m.visitInsn(177);m.visitMaxs(1,1);m.visitEnd();
    m=cw.visitMethod(1,"accept","(Ljava/lang/Object;)V",null,null);m.visitCode();m.visitVarInsn(25,1);
    m.visitTypeInsn(192,"[I");m.visitInsn(3);m.visitInsn(4);m.visitInsn(79);m.visitInsn(177);m.visitMaxs(3,2);m.visitEnd();cw.visitEnd();
    byte[] factory;
    try(var in=Factory.class.getResourceAsStream("/"+Factory.class.getName().replace('.','/')+".class")) {
      factory=new StoreTransformer().transform(in.readAllBytes());
    }
    Class<?> loaded=new ClassLoader(HiddenDefinitionProbe.class.getClassLoader()) {
      Class<?> define() {return defineClass(null,factory,0,factory.length);}
    }.define();
    int[] storage={1};var resource=new CustodyLedger.Resource("hidden-negative","array");
    boundary.bind(storage,List.of(resource));var lease=ledger.acquire("test-helper",List.of(resource));
    var before=ledger.receipt(lease);
    @SuppressWarnings("unchecked") Consumer<Object> hidden=(Consumer<Object>)loaded.getMethod("make",byte[].class).invoke(null,(Object)cw.toByteArray());
    hidden.accept(storage);
    System.out.println("transformedFactory=true hidden="+hidden.getClass().isHidden()+" contents="+storage[0]+" state="+ledger.receipt(lease).state()+" originalReceiptValid="+ledger.validate(before));
  }
}
