package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.entity.Entity;
import org.bukkit.plugin.Plugin;

/** Real original helper ID/UUID lookup only on a separate partial TEST ledger.
 * No production acquisition, schema change or operator-world entry. */
final class CustodyEntityRegistrationProbe {
    static void run(Plugin plugin,Entity helper,Class<?> support) throws Exception {
        support.getMethod("acquireEntityRegistration",Object.class).invoke(null,helper);
        ClassLoader loader=helper.getClass().getClassLoader();
        Class<?> craft=Class.forName("org.bukkit.craftbukkit.entity.CraftEntity",false,loader);
        Object handle=craft.getMethod("getHandle").invoke(helper);
        Object world=handle.getClass().getMethod("level").invoke(handle);
        support.getMethod("arm").invoke(null);
        if(helper.getWorld().getEntity(helper.getUniqueId())!=helper) throw new AssertionError("native UUID lookup disagrees");
        if(world.getClass().getMethod("getEntity",int.class).invoke(world,helper.getEntityId())!=handle) throw new AssertionError("native ID lookup disagrees");
        byte[] unrelated={1};unrelated[0]=unrelated[0];
        support.getMethod("requireHeld").invoke(null);log(plugin,support,"original-id-uuid-readers-held");support.getMethod("disarm").invoke(null);
        @SuppressWarnings("unchecked") List<Object[]> aliases=(List<Object[]>)support.getMethod("entityRegistrationAliases",Object.class).invoke(null,helper);
        for(Object[] alias:aliases) {
            Object owner=alias[0];Field f=(Field)alias[1];Object original=f.get(owner);
            support.getMethod("arm").invoke(null);
            // Attempt itself must revoke, even if a final native field denies.
            try { f.set(owner,original); } catch(IllegalAccessException denied) {}
            support.getMethod("requireLost").invoke(null);log(plugin,support,alias[2]+"-identical");support.getMethod("disarm").invoke(null);
            if(!Objects.equals(original,f.get(owner))) throw new AssertionError("probe changed field content");
        }
        @SuppressWarnings("unchecked") Map<UUID,Object> uuidMap=(Map<UUID,Object>)support.getMethod("entityUuidMap",Object.class).invoke(null,helper);
        UUID key=helper.getUniqueId(); Object originalValue=uuidMap.get(key);
        Map.Entry<UUID,Object> retained=uuidMap.entrySet().stream().filter(e->e.getKey().equals(key)).findFirst().orElseThrow();
        support.getMethod("arm").invoke(null);
        uuidMap.put(key,originalValue);
        support.getMethod("requireLost").invoke(null);log(plugin,support,"uuid-map-put-identical");support.getMethod("disarm").invoke(null);
        support.getMethod("arm").invoke(null);
        retained.setValue(originalValue);
        support.getMethod("requireLost").invoke(null);log(plugin,support,"uuid-entry-setValue-identical");support.getMethod("disarm").invoke(null);
        if(uuidMap.get(key)!=originalValue)throw new AssertionError("equal alias attempts changed registration");
        support.getMethod("arm").invoke(null);support.getMethod("requireHeld").invoke(null);
        log(plugin,support,"original-helper-and-lookup-retained");support.getMethod("disarm").invoke(null);
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-entity-registration="+operation+" "+support.getMethod("result").invoke(null));
    }
}
