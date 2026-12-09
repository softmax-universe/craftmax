package com.softmax.craftmax.custody;

import java.io.*;
import java.security.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class BlockAddressIndexTest {
    static class Vector {
        int x, y, z;
        Vector(int x,int y,int z) { this.x=x; this.y=y; this.z=z; }
    }
    static class Position extends Vector {
        Position(int x,int y,int z) { super(x,y,z); }
    }
    static class MutablePosition extends Position { MutablePosition() { super(1,2,3); } }
    static class Block {
        final Object world;
        final Position position;
        Block(Object world,Position position) { this.world=world; this.position=position; }
        @Override public boolean equals(Object ignored) { throw new AssertionError("foreign equality"); }
        @Override public int hashCode() { throw new AssertionError("foreign hash"); }
    }
    static class ForeignWorld {
        @Override public boolean equals(Object ignored) { throw new AssertionError("foreign world equality"); }
        @Override public int hashCode() { throw new AssertionError("foreign world hash"); }
    }
    private String hash(Class<?> type) throws Exception {
        try (InputStream input = type.getResourceAsStream("/"+type.getName().replace('.','/')+".class")) {
            byte[] bytes = input.readAllBytes();
            NativeInputs.record(type.getClassLoader(),type.getName().replace('.','/'),bytes);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        }
    }
    private BlockAddressIndex index(int maximum) throws Exception {
        return new BlockAddressIndex(Block.class,Position.class,Vector.class,maximum,hash(Block.class),hash(Position.class),hash(Vector.class));
    }
    @Test void freshWrappersResolveByNativeWorldIdentityAndFullCoordinates() throws Exception {
        var index = index(4); Object world = new ForeignWorld(), otherWorld = new ForeignWorld();
        var first = index.project(new Block(world,new Position(-17,-64,Integer.MAX_VALUE)));
        Object identity = index.register(first);
        assertSame(identity,index.find(index.project(new Block(world,new Position(-17,-64,Integer.MAX_VALUE)))));
        assertNull(index.find(index.project(new Block(otherWorld,new Position(-17,-64,Integer.MAX_VALUE)))));
        assertNull(index.find(index.project(new Block(world,new Position(-16,-64,Integer.MAX_VALUE)))));
        assertNull(index.find(index.project(new Block(world,new Position(-17,-63,Integer.MAX_VALUE)))));
        assertNull(index.find(index.project(new Block(world,new Position(-17,-64,Integer.MIN_VALUE)))));
    }
    @Test void lookupDoesNotAllocateUnleasedCellIdentities() throws Exception {
        var index = index(1); Object world = new Object();
        for(int i=0;i<100;i++) assertNull(index.find(index.project(new Block(world,new Position(i,0,0)))));
        var first = index.project(new Block(world,new Position(0,0,0)));
        Object identity = index.register(first);
        assertSame(identity,index.register(first));
        assertThrows(IllegalStateException.class,() -> index.register(index.project(new Block(world,new Position(1,0,0)))));
        assertSame(identity,index.find(first));
    }
    @Test void addressRemainsImmutableWhenOriginalPositionIsMutated() throws Exception {
        var index = index(2); Object world = new Object(); Position pos = new Position(1,2,3);
        var projection = index.project(new Block(world,pos)); Object old = index.register(projection);
        pos.x=4;
        assertSame(old,index.find(index.project(new Block(world,new Position(1,2,3)))));
        assertNull(index.find(index.project(new Block(world,pos))));
    }
    @Test void unknownWrapperPositionAndWrongPinnedBytesAreRejected() throws Exception {
        var index = index(2);
        assertThrows(IllegalArgumentException.class,() -> index.project(new Object()));
        assertThrows(IllegalArgumentException.class,() -> index.project(new Block(new Object(),new MutablePosition())));
        assertThrows(IllegalArgumentException.class,() -> new BlockAddressIndex(Block.class,Position.class,Vector.class,2,
            "0".repeat(64),hash(Position.class),hash(Vector.class)));
        assertThrows(IllegalArgumentException.class,() -> new BlockAddressIndex(Block.class,Position.class,Vector.class,2,
            hash(Block.class),"0".repeat(64),hash(Vector.class)));
        assertThrows(IllegalArgumentException.class,() -> new BlockAddressIndex(Block.class,Position.class,Vector.class,2,
            hash(Block.class),hash(Position.class),"0".repeat(64)));
    }
}
