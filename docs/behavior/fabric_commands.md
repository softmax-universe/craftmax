# Fabric Command Behavior Contracts

Kind: contract

- **helpers.fabric-refusals-name-choices** On Fabric, a bare `/helper dismiss` by a player with no helper fails and says there is none to dismiss. With several helpers it removes nothing and lists that owner's helper names, never another owner's. A spawn with an unapproved name lists the approved names the owner does not already use. Witness: `adapter/fabric/src/test/java/com/softmax/craftmax/adapter/fabric/FabricCommandsTest.java`.
