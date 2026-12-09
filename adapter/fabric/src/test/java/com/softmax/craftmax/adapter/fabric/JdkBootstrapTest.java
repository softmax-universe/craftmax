package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class JdkBootstrapTest {
    @TempDir Path dir;
    Path script() { return Path.of(System.getProperty("craftmax.root"),"demo/jdk.sh"); }
    Path executable(String name,String text) throws Exception {
        Path p=dir.resolve(name); Files.writeString(p,"#!/bin/bash\n"+text+"\n");
        Files.setPosixFilePermissions(p,PosixFilePermissions.fromString("rwx------"));return p;
    }
    record Run(int status,String output) {}
    Run run(Map<String,String> env,String... args) throws Exception {
        List<String> command=new ArrayList<>(List.of("/bin/bash",script().toString()));command.addAll(List.of(args));
        ProcessBuilder b=new ProcessBuilder(command).redirectErrorStream(true);
        b.environment().put("XDG_CACHE_HOME",dir.resolve("cache").toString()); b.environment().putAll(env);
        Process p=b.start(); assertTrue(p.waitFor(15,java.util.concurrent.TimeUnit.SECONDS));
        return new Run(p.exitValue(),new String(p.getInputStream().readAllBytes()));
    }
    @Test void defaultIs21AndExplicit25UsesOnlyMatchingJava() throws Exception {
        Path java=executable("java","printf '    java.specification.version = %s\\n' \"$FIXTURE_MAJOR\" >&2");
        executable("javac","printf 'javac %s.0.1\\n' \"$FIXTURE_MAJOR\"");
        for(String major:List.of("21","25")) {
            Map<String,String> env=Map.of("JAVA",java.toString(),"FIXTURE_MAJOR",major);
            Run r=major.equals("21")?run(env):run(env,"--major","25");
            assertEquals(0,r.status(),r.output()); assertEquals(java.toRealPath(),Path.of(r.output().strip()).toRealPath());
            Run home=major.equals("21")?run(env,"home"):run(env,"--major","25","home");
            assertEquals(0,home.status(),home.output()); assertEquals(dir.getParent().toRealPath(),Path.of(home.output().strip()).toRealPath());
        }
    }
    @Test void invalidOptionsFailBeforeDownload() throws Exception {
        for(String[] args:List.of(new String[]{"--major"},new String[]{"--major","24"},new String[]{"--major","25","home","extra"},new String[]{"unknown"}))
            assertEquals(2,run(Map.of(),args).status());
    }
    @Test void runtimeWithoutUsableMatchingCompilerFallsBackToPinnedJdk() throws Exception {
        executable("java","printf 'java.specification.version = 25\\n' >&2");
        executable("curl","printf 'PINNED_JDK_FALLBACK\\n'; exit 42");
        Map<String,String> env=Map.of("JAVA",dir.resolve("java").toString(),"PATH",dir+":/usr/bin:/bin");
        for(String compiler:List.of("missing","printf 'javac 21.0.1\\n'","printf 'javac 25.0.1\\n'; exit 1")) {
            if(!compiler.equals("missing")) executable("javac",compiler);
            Run result=run(env,"--major","25","home");
            assertEquals(1,result.status(),result.output()); assertTrue(result.output().contains("PINNED_JDK_FALLBACK"),result.output());
        }
    }
    @Test void allFour25PlatformsChoosePinnedAdoptiumReleaseAndFailClearlyOnDownloadError() throws Exception {
        executable("java","printf 'java.specification.version = 17\\n' >&2");
        executable("uname","if [ \"$1\" = -s ]; then printf '%s\\n' \"$FIXTURE_OS\"; else printf '%s\\n' \"$FIXTURE_ARCH\"; fi");
        executable("curl","printf '%s\\n' \"$*\"; exit 42");
        for(String[] row:List.of(new String[]{"Linux","x86_64","x64_linux"},new String[]{"Linux","aarch64","aarch64_linux"},new String[]{"Darwin","x86_64","x64_mac"},new String[]{"Darwin","arm64","aarch64_mac"})) {
            Run r=run(Map.of("JAVA",dir.resolve("java").toString(),"PATH",dir+":/usr/bin:/bin","FIXTURE_OS",row[0],"FIXTURE_ARCH",row[1]),"--major","25","home");
            assertEquals(1,r.status(),r.output());
            assertTrue(r.output().contains("https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jdk_"+row[2]+"_hotspot_25.0.5.1_2.tar.gz"),r.output());
            assertTrue(r.output().contains("download of"),r.output());
        }
    }
}
