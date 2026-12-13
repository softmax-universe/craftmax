package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import com.mojang.brigadier.CommandDispatcher;
import java.util.*;
import net.minecraft.commands.CommandSourceStack;
import org.junit.jupiter.api.Test;

class CommandWiringTest {
    @Test void requiredBrigadierTreeAndOnlyMvpCapabilities() {
        net.minecraft.SharedConstants.tryDetectVersion();
        net.minecraft.server.Bootstrap.bootStrap();
        CommandDispatcher<CommandSourceStack> dispatcher=new CommandDispatcher<>();
        FabricCommands.register(dispatcher,()->null);
        var node=dispatcher.getRoot().getChild("helper"); assertNotNull(node);
        Set<String> expected=Set.of("claim","spawn","spawn-for","dismiss","status","away","open","class","kill","release","hud","mood","help");
        assertEquals(expected,node.getChildren().stream().map(n->n.getName()).collect(java.util.stream.Collectors.toSet()));
        assertEquals(Set.of("open","class","kill","release","hud","mood","spawn-for"),FabricCommands.STAFF);
        assertEquals(Set.of("mc.goto","mc.follow","mc.stop","mc.dig","mc.place","mc.take","mc.store","mc.view_container","mc.pickup","mc.query","mc.reply"),Set.copyOf(FabricRuntime.OPS));
    }
}
