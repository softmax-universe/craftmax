package com.softmax.craftmax.adapter.core;

/** Server-thread world access for movement. No platform types cross this boundary. */
public interface BodyPort {
    Vec3 position();
    void move(Vec3 to);
    /** True when the host owns ground navigation rather than the flying stepper. */
    default boolean walks() { return false; }
    default void navigate(Vec3 target,double radius,long now,java.util.function.BooleanSupplier active) {}
    default void stopNavigation() {}
    /** A tick-local observation, null when safe. No model or wire round-trip. */
    default String reflex() { return null; }
    default void reflexStep(String reason, long now, java.util.function.BooleanSupplier active) {}
    /** Recovery effects must use the same claim/material/inventory rails as explicit work. */
    default void recoverNavigation(String rung, Vec3 goal, long now, java.util.function.BooleanSupplier active) {
        if (active.getAsBoolean()) stopNavigation();
    }
    /** Final-hop fence; hosts with synchronous policy callbacks must recheck at commit. */
    default void move(Vec3 to, java.util.function.BooleanSupplier active) {
        if (active.getAsBoolean() && !blocked(to) && active.getAsBoolean()) move(to);
    }
    /** Cosmetic owner-arrival pose, still fenced by the current movement task. */
    default void faceTravelTarget(Vec3 target, java.util.function.BooleanSupplier active) {}
    boolean blocked(Vec3 at);
    /** Host-validated standing pose for area walking; flyers need only free space. */
    default boolean areaApproachAllowed(Vec3 at) { return !blocked(at); }
    String ownerId();
    /** Null when the owner is offline or in another world. */
    Vec3 ownerPosition();
    /** Resolve a current same-world target by its observed wire ID; null if unavailable. */
    default Vec3 targetPosition(String id) { return ownerId().equals(id) ? ownerPosition() : null; }
    /** Host-enabled creative travel, still subject to roam, collision and work policy. */
    default boolean fastTravel() { return false; }
    default void prepareTravel(Vec3 target) {}
    /** Fresh adapter-captured owner command context; null when unavailable. */
    default java.util.Map<String,Object> ownerSnapshot() { return null; }
    boolean canRoam(Vec3 to);
    /** Fail closed unless the host supplies a claim check without reading a block. */
    default boolean claimedBlock(AreaWork.Cell cell) { return false; }
    /** Maximum cells allowed in a single composite area action (default AreaWork.DEFAULT_CELLS). */
    default int maxAreaCells() { return AreaWork.DEFAULT_CELLS; }
    /** Host policy fence, rechecked after synchronous protection callbacks. */
    default String workRefusal() { return null; }
    default BlockWork.Port blocks() { return null; }
    default ContainerWork.Port containers() { return null; }
    default SurvivalWork.Port survival() { return null; }
    default RecipeWork.Port recipes() { return null; }
}
