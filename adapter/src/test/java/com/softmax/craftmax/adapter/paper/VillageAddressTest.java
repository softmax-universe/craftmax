package com.softmax.craftmax.adapter.paper;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class VillageAddressTest {
    @Test void addressesRequireAnExactNameAndSeparator() {
        assertTrue(AiVillagers.addressedTo("Tavi, hello", "Tavi"));
        assertTrue(AiVillagers.addressedTo("tavi: how is the forge?", "Tavi"));
        assertTrue(AiVillagers.addressedTo("Tavi hello", "Tavi"));
        assertFalse(AiVillagers.addressedTo("Tavish, hello", "Tavi"));
        assertFalse(AiVillagers.addressedTo("hello Tavi", "Tavi"));
        assertFalse(AiVillagers.addressedTo("Tavi", "Tavi"));
        assertFalse(AiVillagers.addressedTo("", "Tavi"));
    }
}
