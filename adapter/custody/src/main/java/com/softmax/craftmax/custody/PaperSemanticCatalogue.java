package com.softmax.craftmax.custody;

/** Exact pinned pre-transform inputs, embedded because bootstrap append does not
 * provide ordinary application resource loading. NOT a coverage certificate. */
final class PaperSemanticCatalogue {
    static final String INPUTS = """
        # Exact pre-transform bytes and executable method descriptors: Paper 1.21.8 build60.
        # This is a partial native attempt catalogue, NOT a qualification certificate.
        net/minecraft/world/level/chunk/LevelChunk.sha256=a307816d260e7006da972167e26aefd23ef1a609aa443b53830cac5f70675aef
        net/minecraft/world/level/chunk/LevelChunk.methods=clearAllBlockEntities()V|removeBlockEntity(Lnet/minecraft/core/BlockPos;)V|replaceWithPacketData(Lnet/minecraft/network/FriendlyByteBuf;Ljava/util/Map;Ljava/util/function/Consumer;)V|setBlockEntity(Lnet/minecraft/world/level/block/entity/BlockEntity;)V|setBlockState(Lnet/minecraft/core/BlockPos;Lnet/minecraft/world/level/block/state/BlockState;I)Lnet/minecraft/world/level/block/state/BlockState;
        net/minecraft/world/level/chunk/LevelChunkSection.sha256=056b6cd2684bd3210b3202ef7be84f0b28d53df52619f49bef867b902f85aaa9
        net/minecraft/world/level/chunk/LevelChunkSection.methods=read(Lnet/minecraft/network/FriendlyByteBuf;)V|setBlockState(IIILnet/minecraft/world/level/block/state/BlockState;)Lnet/minecraft/world/level/block/state/BlockState;|setBlockState(IIILnet/minecraft/world/level/block/state/BlockState;Z)Lnet/minecraft/world/level/block/state/BlockState;
        net/minecraft/world/level/chunk/PalettedContainer.sha256=e903bf4e24d1455a7e7a957531b5893908301159d83e69342f68194c5d8f7150
        net/minecraft/world/level/chunk/PalettedContainer.methods=getAndSet(IIILjava/lang/Object;)Ljava/lang/Object;|getAndSet(ILjava/lang/Object;)Ljava/lang/Object;|getAndSetUnchecked(IIILjava/lang/Object;)Ljava/lang/Object;|onResize(ILjava/lang/Object;)I|read(Lnet/minecraft/network/FriendlyByteBuf;)V|set(IIILjava/lang/Object;)V|set(ILjava/lang/Object;)V
        net/minecraft/util/ZeroBitStorage.sha256=98b8e45a0a4929dd5594e3136c68d058f7bf7200ea08014aba25f038c64813f2
        net/minecraft/util/ZeroBitStorage.methods=getAndSet(II)I|set(II)V
        net/minecraft/util/SimpleBitStorage.sha256=a03aa2660ef60c5d6033ef01e647d4e6475a236891a19e1a7421675e0da50705
        net/minecraft/util/SimpleBitStorage.methods=getAndSet(II)I|set(II)V
        net/minecraft/world/entity/EntityEquipment.sha256=f1df75423be0246cfc58da34f54aaaf0263bb86a5be50f0f6f6a14c58deba01d
        net/minecraft/world/entity/EntityEquipment.methods=clear()V|dropAll(Lnet/minecraft/world/entity/LivingEntity;)V|set(Lnet/minecraft/world/entity/EquipmentSlot;Lnet/minecraft/world/item/ItemStack;)Lnet/minecraft/world/item/ItemStack;|setAll(Lnet/minecraft/world/entity/EntityEquipment;)V
        net/minecraft/world/level/block/entity/BaseContainerBlockEntity.sha256=1837bb81415b74de0025a9cce44f51e1effef102e2eb1eaa0d225e3beb4c0f69
        net/minecraft/world/level/block/entity/BaseContainerBlockEntity.methods=clearContent()V|removeItem(II)Lnet/minecraft/world/item/ItemStack;|removeItemNoUpdate(I)Lnet/minecraft/world/item/ItemStack;|setItem(ILnet/minecraft/world/item/ItemStack;)V
        net/minecraft/world/level/block/entity/RandomizableContainerBlockEntity.sha256=66335a11a700c5a112b1940e98fd7a9bd9c221ae0ea41d0dd187d314f021bda0
        net/minecraft/world/level/block/entity/RandomizableContainerBlockEntity.methods=removeItem(II)Lnet/minecraft/world/item/ItemStack;|removeItemNoUpdate(I)Lnet/minecraft/world/item/ItemStack;|setItem(ILnet/minecraft/world/item/ItemStack;)V
        net/minecraft/world/level/block/entity/ChestBlockEntity.sha256=f55ed8b614eb3ec375d33017f59187b83d7598b9831c1586f5cc58a9480a4c76
        net/minecraft/world/level/block/entity/ChestBlockEntity.methods=loadAdditional(Lnet/minecraft/world/level/storage/ValueInput;)V|setItems(Lnet/minecraft/core/NonNullList;)V|swapContents(Lnet/minecraft/world/level/block/entity/ChestBlockEntity;Lnet/minecraft/world/level/block/entity/ChestBlockEntity;)V
        net/minecraft/core/NonNullList.sha256=9dce351ed05f362e98e9dede08612f6cf41cfc985668ce4d7ffa300af96efba3
        net/minecraft/core/NonNullList.methods=add(ILjava/lang/Object;)V|clear()V|remove(I)Ljava/lang/Object;|set(ILjava/lang/Object;)Ljava/lang/Object;
        org/bukkit/craftbukkit/block/CraftBlock.sha256=1bf7bfb84cfb5c14f7dfdd94d8539ae9e689f863b95effba3186cb3d64d438ef
        org/bukkit/craftbukkit/block/CraftBlock.methods=setBlockData(Lorg/bukkit/block/data/BlockData;)V|setBlockData(Lorg/bukkit/block/data/BlockData;Z)V|setType(Lorg/bukkit/Material;)V|setType(Lorg/bukkit/Material;Z)V
        org/bukkit/craftbukkit/persistence/CraftPersistentDataContainer.sha256=1c91b36e795e59cc7607af2bb3e46595f7f2311573385aba7b38c1398ce91987
        org/bukkit/craftbukkit/persistence/CraftPersistentDataContainer.methods=clear()V|copyTo(Lorg/bukkit/persistence/PersistentDataContainer;Z)V|put(Ljava/lang/String;Lnet/minecraft/nbt/Tag;)V|putAll(Ljava/util/Map;)V|putAll(Lnet/minecraft/nbt/CompoundTag;)V|readFromBytes([BZ)V|remove(Lorg/bukkit/NamespacedKey;)V|set(Lorg/bukkit/NamespacedKey;Lorg/bukkit/persistence/PersistentDataType;Ljava/lang/Object;)V
        # Targets default to receiver (-1); destination argument indices override it.
        net/minecraft/world/level/block/entity/ChestBlockEntity.targets.swapContents=0,1
        org/bukkit/craftbukkit/persistence/CraftPersistentDataContainer.targets.copyTo=0
        """;
}
