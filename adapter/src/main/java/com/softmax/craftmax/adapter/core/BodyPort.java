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
    /** Non-loading cell availability for local navigation observations. */
    default boolean availableRoamCell(StructureQuery.Cell cell) { return false; }
    /** Fail closed unless the host supplies a claim check without reading a block. */
    default boolean claimedBlock(AreaWork.Cell cell) { return false; }
    /** Maximum cells allowed in a single composite area action (default 96). */
    default int maxAreaCells() { return 96; }
    /** True when the adapter owns single-block approach (BlockApproach); minds need not retry candidate stances. */
    default boolean autoApproachBlock() { return false; }
    /** Host policy fence, rechecked after synchronous protection callbacks. */
    /** Host-owned revision; observations never supply task authority. */
    default long authorityGeneration() { return 0; }
    default String workRefusal() { return null; }
    default BlockWork.Port blocks() { return null; }
    default ContainerWork.Port containers() { return null; }
    default SurvivalWork.Port survival() { return null; }
    default RecipeWork.Port recipes() { return null; }
}
