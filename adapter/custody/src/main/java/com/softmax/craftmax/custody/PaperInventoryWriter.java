package com.softmax.craftmax.custody;

import java.util.List;
import java.util.ArrayList;
import com.softmax.craftmax.custody.ExactWriterProvenance.Frame;

/**
 * Partial production writer profile for reserve PDC and main-hand storage. The pinned
 * Paper implementation calls Map.put/remove directly in these methods, so both
 * the semantic entry barrier and the collection call-site barrier have exactly
 * the same two-frame path. No JDK, conversion callback, subclass or trampoline
 * frame is exempted. The equipment path is optional until its native execution
 * controls pass; world writes remain denied. This is storage provenance, not
 * qualification of the setter's conversion, verification or notification effects.
 *
 * Construction requires an already authenticated registered adapter inventory
 * class (PaperCustodyBinder owns that check); observing a definition is not
 * registration authentication. This profile neither grants custody nor certifies
 * complete native coverage. The binder attaches this partial policy to its
 * candidate; the independent production coverage gate still refuses admission.
 */
final class PaperInventoryWriter implements CustodyLedger.WriterCheck {
    private static final String INVENTORY = "com.softmax.craftmax.adapter.paper.HelperInventory";
    private static final String PDC = "org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer";
    private static final String PDC_SHA = "1c91b36e795e59cc7607af2bb3e46595f7f2311573385aba7b38c1398ce91987";
    private final ExactWriterProvenance provenance;

    PaperInventoryWriter(Class<?> registeredInventory, Class<?> pdcType) throws ClassNotFoundException {
        this(registeredInventory,pdcType,false);
    }

    PaperInventoryWriter(Class<?> registeredInventory, Class<?> pdcType, boolean mainHand) throws ClassNotFoundException {
        if (registeredInventory == null || !registeredInventory.getName().equals(INVENTORY)
                || !NativeInputs.observed(registeredInventory))
            throw new IllegalArgumentException("observed registered adapter inventory required");
        if (pdcType == null || !pdcType.getName().equals(PDC))
            throw new IllegalArgumentException("exact Paper PDC implementation required");
        // Verify actual pre-transform input, never an inherited class resource.
        NativeInputs.verify(pdcType, PDC_SHA);
        Class<?> prepared = Class.forName(INVENTORY + "$Prepared", false, registeredInventory.getClassLoader());
        if (prepared.getClassLoader() != registeredInventory.getClassLoader()
                || prepared.getEnclosingClass() != registeredInventory || !NativeInputs.observed(prepared))
            throw new IllegalArgumentException("observed inventory preparation type required");
        Frame anchor = new Frame(registeredInventory, "applyPrepared", "(L"
            + prepared.getName().replace('.', '/') + ";)V");
        List<List<Frame>> paths = new ArrayList<>(List.of(
            List.of(new Frame(pdcType, "set", "(Lorg/bukkit/NamespacedKey;"
                + "Lorg/bukkit/persistence/PersistentDataType;Ljava/lang/Object;)V"), anchor),
            List.of(new Frame(pdcType, "remove", "(Lorg/bukkit/NamespacedKey;)V"), anchor)));
        if(mainHand) {
            ClassLoader loader=pdcType.getClassLoader();
            Class<?> equipment=pin(loader,"net.minecraft.world.entity.EntityEquipment",
                "f1df75423be0246cfc58da34f54aaaf0263bb86a5be50f0f6f6a14c58deba01d");
            Class<?> living=pin(loader,"net.minecraft.world.entity.LivingEntity",
                "9228691006c21c596faa7622b2e5761cea6bfa34e139ac9328ad8732cbabdf5a");
            Class<?> craft=pin(loader,"org.bukkit.craftbukkit.inventory.CraftEntityEquipment",
                "1d2aec9f6be28a9dcea526b3c86f89e7cd092bec39553c4098ecbfb196fe3f92");
            // Both the receiver-targeted attempt fence and EnumMap.put call-site
            // have this exact path. onEquipItem, verification callbacks, item
            // conversion and foreign setters are NOT prefixes of this path.
            String slot="Lnet/minecraft/world/entity/EquipmentSlot;";
            String nativeStack="Lnet/minecraft/world/item/ItemStack;";
            String bukkitStack="Lorg/bukkit/inventory/ItemStack;";
            paths.add(List.of(
                new Frame(equipment,"set","("+slot+nativeStack+")"+nativeStack),
                new Frame(living,"setItemSlot","("+slot+nativeStack+"Z)V"),
                new Frame(craft,"setEquipment","("+slot+bukkitStack+"Z)V"),
                new Frame(craft,"setItemInMainHand","("+bukkitStack+"Z)V"),
                new Frame(craft,"setItemInMainHand","("+bukkitStack+")V"),anchor));
        }
        provenance = new ExactWriterProvenance(paths);
    }

    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader);NativeInputs.verify(type,hash);return type;
    }

    @Override public boolean authorized() { return provenance.authorized(); }
}
