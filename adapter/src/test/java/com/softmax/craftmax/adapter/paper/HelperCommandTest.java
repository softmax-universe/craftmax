package com.softmax.craftmax.adapter.paper;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.bukkit.command.CommandSender;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class HelperCommandTest {
    private final List<String> names = new ArrayList<>(List.of("Pip", "Dot"));
    private final List<String> players = new ArrayList<>(List.of("Alice", "Bob"));
    private final AtomicInteger executions = new AtomicInteger();
    private final HelperCommand command = new HelperCommand((sender, cmd, label, args) -> {
        executions.incrementAndGet();
        return false;
    }, () -> names, () -> players);

    private CommandSender sender(boolean staff, List<String> messages) {
        return (CommandSender) Proxy.newProxyInstance(CommandSender.class.getClassLoader(),
            new Class<?>[]{CommandSender.class}, (proxy, method, args) -> {
                if (method.getName().equals("hasPermission")) return staff && args[0].equals("craftmax.staff");
                if (method.getName().equals("sendMessage")) {
                    if (args[0] instanceof String text) messages.add(text);
                    else messages.addAll(List.of((String[]) args[0]));
                    return null;
                }
                throw new AssertionError("Unexpected sender call: " + method);
            });
    }

    private List<String> complete(boolean staff, String... args) {
        return command.onTabComplete(sender(staff, new ArrayList<>()), null, "helper", args);
    }

    @Test void playerAndStaffSubcommands() {
        assertEquals(List.of("spawn", "dismiss", "claim", "away", "help", "pair", "unpair", "delegate"), complete(false, ""));
        assertEquals(List.of("spawn", "dismiss", "claim", "away", "help", "pair", "unpair", "delegate", "status", "class", "kill", "release", "open", "hud"), complete(true, ""));
        assertEquals(List.of("spawn"), complete(false, "S"));
        assertEquals(List.of("spawn", "status"), complete(true, "S"));
        assertEquals(List.of(), complete(false, "sta"));
        assertEquals(List.of("status"), complete(true, "sta"));
        assertEquals(List.of(), complete(false, "k"));
        assertEquals(List.of("kill"), complete(true, "K"));
    }

    @Test void spawnUsesCurrentConfiguredNamesAndFiltersWithoutChangingSpelling() {
        assertEquals(List.of("Pip", "Dot"), complete(false, "spawn", ""));
        assertEquals(List.of("Dot"), complete(false, "spawn", "dO"));
        names.add("Moss");
        assertEquals(List.of("Moss"), complete(false, "spawn", "m"));
        assertEquals(List.of("allay", "golem"), complete(false, "spawn", "Dot", ""));
        assertEquals(List.of("golem"), complete(false, "spawn", "dot", "G"));
    }

    @Test void delegationArguments() {
        assertEquals(List.of("add","remove"),complete(false,"delegate",""));
        assertEquals(List.of("Alice","Bob"),complete(false,"delegate","remove",""));
    }

    @Test void awayAndStaffClassArguments() {
        assertEquals(List.of("on", "off"), complete(false, "away", ""));
        assertEquals(List.of("off"), complete(false, "away", "of"));
        assertEquals(List.of("Alice", "Bob"), complete(true, "class", ""));
        assertEquals(List.of("Alice"), complete(true, "class", "aL"));
        players.remove("Bob");
        assertEquals(List.of("Alice"), complete(true, "class", ""));
        assertEquals(List.of("minor", "adult"), complete(true, "class", "Alice", ""));
        assertEquals(List.of("adult"), complete(true, "class", "Alice", "A"));
        assertEquals(List.of(), complete(false, "class", ""));
        assertEquals(List.of(), complete(false, "class", "Alice", ""));
    }

    @Test void unsupportedPositionsNeverFallBackToPlayerNames() {
        assertEquals(List.of(), complete(false));
        assertEquals(List.of(), complete(false, "unknown", ""));
        assertEquals(List.of(), complete(false, "spawn", "missing"));
        assertEquals(List.of(), complete(false, "spawn", "Dot", "golem", ""));
        assertEquals(List.of(), complete(true, "class", "Alice", "minor", ""));
        assertEquals(List.of(), complete(false, "dismiss", ""));
    }

    @Test void helpAndBareCommandPrintTheSameCompactPlayerCheatSheet() {
        List<String> bare = new ArrayList<>(), help = new ArrayList<>();
        assertTrue(command.onCommand(sender(false, bare), null, "helper", new String[0]));
        assertTrue(command.onCommand(sender(false, help), null, "helper", new String[]{"help"}));
        assertEquals(bare, help);
        assertEquals(9, help.size());
        String text = String.join("\n", help);
        for (String part : List.of("claim", "spawn [name] [allay|golem]", "dismiss", "away <on|off>", "help"))
            assertTrue(text.contains("/helper " + part));
        assertFalse(text.contains("Staff:"));
        assertFalse(text.contains("kill"));
        assertEquals(0, executions.get());
    }

    @Test void staffHelpIncludesExistingRestrictedCommandsWithoutDelegating() {
        List<String> messages = new ArrayList<>();
        assertTrue(command.onCommand(sender(true, messages), null, "helper", new String[]{"HELP"}));
        String text = String.join("\n", messages);
        for (String part : List.of("status", "class <player> <minor|adult>", "kill <name|all>", "release <name|all>", "open"))
            assertTrue(text.contains(part));
        assertEquals(0, executions.get());
    }

    @Test void otherCommandsKeepTheirExistingExecutorAndReturnValue() {
        assertFalse(command.onCommand(sender(false, new ArrayList<>()), null, "helper", new String[]{"status"}));
        assertEquals(1, executions.get());
    }

    @Test void namesAreCanonicalizedCaseInsensitivelyAndUnapprovedNamesStayRejected() {
        assertEquals("Dot", HelperCommand.approvedName(names, "dot"));
        assertEquals("Dot", HelperCommand.approvedName(names, "dOt"));
        assertEquals("Pip", HelperCommand.approvedName(names, "PIP"));
        assertEquals("Pip", HelperCommand.approvedName(names, null));
        assertNull(HelperCommand.approvedName(names, "unknown"));
        assertNull(HelperCommand.approvedName(names, " Dot "));
        assertNull(HelperCommand.approvedName(List.of(), "Dot"));
        assertNull(HelperCommand.approvedName(List.of(), null));
    }

    // behavior: helpers.refused-name-lists-free-names
    private String refusal(List<String> approved, String requested, List<String> owned) {
        List<String> messages = new ArrayList<>();
        assertNull(HelperCommand.spawnName(approved, requested, owned, sender(false, messages)));
        assertEquals(1, messages.size());
        return messages.getFirst();
    }

    @Test void refusedNameListsOnlyTheApprovedNamesTheOwnerDoesNotUse() {
        var approved = List.of("Pip", "Dot", "Zip");
        assertEquals("helper: name not approved; free names: Pip, Dot, Zip", refusal(approved, "Steve", List.of()));
        assertEquals("helper: name not approved; free names: Dot", refusal(approved, "Steve", List.of("pip", "Zip")));
    }

    @Test void kindTypedAsNameShowsWhereTheKindGoes() {
        var approved = List.of("Pip", "Dot", "Zip");
        assertEquals("helper: name not approved; free names: Pip, Dot, Zip. The name goes first: /helper spawn Pip golem",
            refusal(approved, "golem", List.of()));
        assertEquals("helper: name not approved; free names: Dot, Zip. The name goes first: /helper spawn Dot allay",
            refusal(approved, "Allay", List.of("Pip")));
    }

    @Test void refusalsWithNothingToOfferStayUnderstandable() {
        var approved = List.of("Pip", "Dot");
        for (String requested : List.of("Steve", "golem"))
            assertEquals("helper: name not approved; you already use every approved name; dismiss a helper first",
                refusal(approved, requested, approved));
        assertEquals("helper: you already use every approved name; dismiss a helper first", refusal(approved, null, approved));
        assertEquals("helper: name not approved", refusal(List.of(), "golem", List.of()));
        assertEquals("helper: name not approved", refusal(List.of(), null, List.of()));
        assertEquals("helper: you already have a helper named Pip; choose another name or dismiss it first",
            refusal(approved, "pip", List.of("Pip")));
    }
}
