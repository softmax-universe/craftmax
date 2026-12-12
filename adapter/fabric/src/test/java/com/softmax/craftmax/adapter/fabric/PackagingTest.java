package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class PackagingTest {
    @TempDir Path dir;
    @Test void wrapperLauncherIsPublishedGradle9WithPinnedDistribution() throws Exception {
        Path wrapper=Path.of(System.getProperty("craftmax.root"),"adapter/fabric/gradle/wrapper");
        assertEquals("238e777fcddd7e34f9708186085def2abd6e08e658505b38718d79d74c21abd5",
            HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(wrapper.resolve("gradle-wrapper.jar")))));
        Properties p=new Properties(); try(var input=Files.newInputStream(wrapper.resolve("gradle-wrapper.properties"))) { p.load(input); }
        assertEquals("https://services.gradle.org/distributions/gradle-9.8.0-bin.zip",p.getProperty("distributionUrl"));
        assertEquals("bafd5ce9cfaea0fbccfdc8439a1ac42fbd4cd9c89dc9a988228d8a2639a58e6c",p.getProperty("distributionSha256Sum"));
    }
    @Test void relocatedSchemasLoadWithOnlyPackagedDependencies() throws Exception {
        Path probe=dir.resolve("Probe.java");
        Files.writeString(probe,"class Probe { public static void main(String[] args) throws Exception { var schemas=com.softmax.craftmax.adapter.wire.Schemas.load(); if(schemas==null)throw new AssertionError(); System.out.println(\"SCHEMAS_OK\"); } }");
        String slf4j=Path.of(org.slf4j.LoggerFactory.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toString();
        var p=new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","java").toString(),"--class-path",System.getProperty("craftmax.jar")+java.io.File.pathSeparator+slf4j,probe.toString()).redirectErrorStream(true).start();
        assertTrue(p.waitFor(30,java.util.concurrent.TimeUnit.SECONDS)); String output=new String(p.getInputStream().readAllBytes());
        assertEquals(0,p.exitValue(),output); assertTrue(output.contains("SCHEMAS_OK"),output);
    }
    @Test void serverOnlyNativeModWithPrivateDependencyNamespaces() throws Exception {
        try(JarFile jar=new JarFile(System.getProperty("craftmax.jar"))) {
            var mod=new ObjectMapper().readTree(jar.getInputStream(jar.getJarEntry("fabric.mod.json")));
            assertEquals("server",mod.path("environment").asText()); assertFalse(mod.path("entrypoints").has("client"));
            assertEquals("26.4",mod.path("depends").path("minecraft").asText());
            assertEquals(Files.readString(Path.of(System.getProperty("craftmax.root"),"LICENSE")),new String(jar.getInputStream(jar.getJarEntry("META-INF/CRAFTMAX-LICENSE")).readAllBytes(),java.nio.charset.StandardCharsets.UTF_8));
            for(String file:List.of("FabricBody","FabricRuntime","FabricCommands","CraftmaxFabric")) assertNotNull(jar.getJarEntry("com/softmax/craftmax/adapter/fabric/"+file+".class"));
            for(String file:List.of("core/TaskRunner.class","wire/Endpoint.class")) assertNotNull(jar.getJarEntry("com/softmax/craftmax/adapter/"+file));
            for(String prefix:List.of("org/java_websocket/","com/networknt/","com/fasterxml/","org/yaml/snakeyaml/","org/slf4j/","net/minecraft/","net/fabricmc/"))
                assertFalse(jar.stream().anyMatch(e->e.getName().startsWith(prefix)),prefix);
            for(String file:List.of("java_websocket/WebSocket.class","networknt/schema/JsonSchema.class","fasterxml/jackson/databind/ObjectMapper.class","snakeyaml/Yaml.class"))
                assertNotNull(jar.getJarEntry("com/softmax/craftmax/adapter/fabric/shaded/"+file),file);
            assertNotNull(jar.getJarEntry("craftmax.mixins.json")); assertNotNull(jar.getJarEntry("spec/v0.1/files.txt"));
            var mixins=new ObjectMapper().readTree(jar.getInputStream(jar.getJarEntry("craftmax.mixins.json")));
            assertTrue(mixins.path("required").asBoolean());
            for(String name:List.of("AllayMixin","CommandsMixin")) {
                assertTrue(mixins.path("mixins").toString().contains("\""+name+"\""));
                assertNotNull(jar.getJarEntry("com/softmax/craftmax/adapter/fabric/mixin/"+name+".class"));
            }
            Set<String> names=new HashSet<>(); jar.stream().forEach(e->assertTrue(names.add(e.getName()),e.getName()));
            byte[] entry=jar.getInputStream(jar.getJarEntry("com/softmax/craftmax/adapter/fabric/CraftmaxFabric.class")).readAllBytes();
            assertEquals(69,((entry[6]&255)<<8)|(entry[7]&255));
            byte[] core=jar.getInputStream(jar.getJarEntry("com/softmax/craftmax/adapter/core/TaskRunner.class")).readAllBytes();
            assertEquals(65,((core[6]&255)<<8)|(core[7]&255));
        }
    }
}
