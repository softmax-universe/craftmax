package com.softmax.craftmax.custody;

import java.util.List;
import com.softmax.craftmax.custody.ExactWriterProvenance.Frame;

/**
 * Partial production writer profile for reserve PDC set/remove ONLY. The pinned
 * Paper implementation calls Map.put/remove directly in these methods, so both
 * the semantic entry barrier and the collection call-site barrier have exactly
 * the same two-frame path. No JDK, conversion callback, subclass or trampoline
 * frame is exempted. Equipment and world writes deliberately remain denied.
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
        provenance = new ExactWriterProvenance(List.of(
            List.of(new Frame(pdcType, "set", "(Lorg/bukkit/NamespacedKey;"
                + "Lorg/bukkit/persistence/PersistentDataType;Ljava/lang/Object;)V"), anchor),
            List.of(new Frame(pdcType, "remove", "(Lorg/bukkit/NamespacedKey;)V"), anchor)));
    }

    @Override public boolean authorized() { return provenance.authorized(); }
}
