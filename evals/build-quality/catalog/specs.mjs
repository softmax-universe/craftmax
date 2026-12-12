// Structured metadata for the 30-build library. Dimensions are inclusive voxel counts of the
// reference blueprint (x east, y up, z south); `expectedBounds.max` is also the size budget handed to
// checkCapture. Blueprints themselves live in small.mjs / buildings.mjs / compositions.mjs.
export const SPECS=[
 {
  id: "park-bench",
  name: "Park Bench",
  tier: 1,
  prompt: "Build a wooden park bench with four log legs, a plank seat and a raised backrest.",
  synonyms: [
   "bench"
  ],
  expectedBounds: {
   min: {
    x: 3,
    y: 2,
    z: 1
   },
   max: {
    x: 6,
    y: 5,
    z: 3
   }
  },
  materials: [
   "minecraft:oak_planks",
   "minecraft:spruce_log",
   "minecraft:spruce_planks"
  ],
  hardChecks: {
   minCells: 20,
   maxCells: 50,
   maxFill: 0.65,
   minSilhouette: 0.1,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "street-lamp",
  name: "Street Lamp",
  tier: 1,
  prompt: "Build a street lamp: a stone base, a thin wall-post pole and a glowing glowstone lantern head.",
  synonyms: [
   "lamp post"
  ],
  expectedBounds: {
   min: {
    x: 1,
    y: 5,
    z: 1
   },
   max: {
    x: 4,
    y: 8,
    z: 4
   }
  },
  materials: [
   "minecraft:cobblestone_wall",
   "minecraft:glowstone",
   "minecraft:stone_brick_slab",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 10,
   maxCells: 50,
   maxFill: 0.36,
   minSilhouette: 0.31,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "well",
  name: "Village Well",
  tier: 1,
  prompt: "Build a village well with a cobblestone ring, water inside, four posts and a small pitched wooden roof.",
  synonyms: [
   "water well"
  ],
  expectedBounds: {
   min: {
    x: 3,
    y: 6,
    z: 3
   },
   max: {
    x: 6,
    y: 9,
    z: 6
   }
  },
  materials: [
   "minecraft:chain",
   "minecraft:cobblestone",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:spruce_slab",
   "minecraft:water"
  ],
  hardChecks: {
   minCells: 80,
   maxCells: 150,
   maxFill: 0.51,
   minSilhouette: 0.18,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "campfire-seating",
  name: "Campfire Seating",
  tier: 1,
  prompt: "Build a campfire in a stone ring with four log benches arranged around it.",
  synonyms: [
   "campfire"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 1,
    z: 5
   },
   max: {
    x: 8,
    y: 3,
    z: 8
   }
  },
  materials: [
   "minecraft:campfire",
   "minecraft:cobblestone",
   "minecraft:fire",
   "minecraft:oak_log"
  ],
  hardChecks: {
   minCells: 10,
   maxCells: 50,
   maxFill: 0.28,
   minSilhouette: 0.45,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "gazebo-mini",
  name: "Mini Gazebo",
  tier: 1,
  prompt: "Build a small open gazebo: plank floor, four posts, fenced sides with one gap, and a stepped roof topped by a lantern.",
  synonyms: [
   "gazebo"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 6,
    z: 5
   },
   max: {
    x: 8,
    y: 9,
    z: 8
   }
  },
  materials: [
   "minecraft:lantern",
   "minecraft:oak_fence",
   "minecraft:oak_planks",
   "minecraft:spruce_log",
   "minecraft:spruce_planks"
  ],
  hardChecks: {
   minCells: 140,
   maxCells: 200,
   maxFill: 0.47,
   minSilhouette: 0.21,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 3
  }
 },
 {
  id: "oak-tree-custom",
  name: "Custom Oak Tree",
  tier: 1,
  prompt: "Build a custom oak tree with a thick trunk, root flare and a rounded, tapering leaf canopy.",
  synonyms: [
   "tree"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 6,
    z: 5
   },
   max: {
    x: 8,
    y: 9,
    z: 8
   }
  },
  materials: [
   "minecraft:oak_leaves",
   "minecraft:oak_log"
  ],
  hardChecks: {
   minCells: 100,
   maxCells: 150,
   maxFill: 0.34,
   minSilhouette: 0.33,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "stone-fountain",
  name: "Stone Fountain",
  tier: 2,
  prompt: "Build a round stone-brick fountain with a water basin, a central pedestal and a spout on top.",
  synonyms: [
   "fountain"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 3,
    z: 5
   },
   max: {
    x: 8,
    y: 6,
    z: 8
   }
  },
  materials: [
   "minecraft:chiseled_stone_bricks",
   "minecraft:stone_brick_slab",
   "minecraft:stone_bricks",
   "minecraft:water"
  ],
  hardChecks: {
   minCells: 50,
   maxCells: 100,
   maxFill: 0.32,
   minSilhouette: 0.29,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "christmas-tree",
  name: "Christmas Tree",
  tier: 2,
  prompt: "Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.",
  synonyms: [
   "christmas tree"
  ],
  expectedBounds: {
   min: {
    x: 7,
    y: 6,
    z: 7
   },
   max: {
    x: 10,
    y: 9,
    z: 10
   }
  },
  materials: [
   "minecraft:blue_wool",
   "minecraft:glowstone",
   "minecraft:red_wool",
   "minecraft:spruce_leaves",
   "minecraft:spruce_log",
   "minecraft:yellow_wool"
  ],
  hardChecks: {
   minCells: 180,
   maxCells: 250,
   maxFill: 0.36,
   minSilhouette: 0.27,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "stone-archway",
  name: "Stone Archway",
  tier: 2,
  prompt: "Build a free-standing stone-brick archway with two pillars and a keystone, wide enough to walk through.",
  synonyms: [
   "arch"
  ],
  expectedBounds: {
   min: {
    x: 7,
    y: 5,
    z: 1
   },
   max: {
    x: 10,
    y: 8,
    z: 4
   }
  },
  materials: [
   "minecraft:chiseled_stone_bricks",
   "minecraft:mossy_stone_bricks",
   "minecraft:stone_brick_stairs",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 90,
   maxCells: 150,
   maxFill: 0.63,
   minSilhouette: 0.19,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "windmill-tower",
  name: "Windmill Tower",
  tier: 2,
  prompt: "Build a windmill: a cobblestone tower with a pitched roof, a door at the front and four sails on the front face.",
  synonyms: [
   "windmill"
  ],
  expectedBounds: {
   min: {
    x: 3,
    y: 7,
    z: 4
   },
   max: {
    x: 6,
    y: 10,
    z: 7
   }
  },
  materials: [
   "minecraft:cobblestone",
   "minecraft:oak_log",
   "minecraft:oak_planks",
   "minecraft:white_wool"
  ],
  hardChecks: {
   minCells: 130,
   maxCells: 200,
   maxFill: 0.6,
   minSilhouette: 0.06,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "clock-tower",
  name: "Clock Tower",
  tier: 2,
  prompt: "Build a tall brick clock tower with stone corner posts, clock faces on the front and back, a door and a spire.",
  synonyms: [
   "clock tower"
  ],
  expectedBounds: {
   min: {
    x: 3,
    y: 12,
    z: 3
   },
   max: {
    x: 6,
    y: 15,
    z: 6
   }
  },
  materials: [
   "minecraft:black_concrete",
   "minecraft:bricks",
   "minecraft:iron_bars",
   "minecraft:quartz_block",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 170,
   maxCells: 250,
   maxFill: 0.6,
   minSilhouette: 0.1,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 3
  }
 },
 {
  id: "pixel-statue-creeper",
  name: "Creeper Pixel Statue",
  tier: 2,
  prompt: "Build a pixel-art statue of a creeper: four stubby feet, a tall body and a square head with a dark face.",
  synonyms: [
   "creeper"
  ],
  expectedBounds: {
   min: {
    x: 4,
    y: 7,
    z: 3
   },
   max: {
    x: 7,
    y: 10,
    z: 6
   }
  },
  materials: [
   "minecraft:black_concrete",
   "minecraft:green_concrete",
   "minecraft:lime_concrete"
  ],
  hardChecks: {
   minCells: 160,
   maxCells: 250,
   maxFill: 0.73,
   minSilhouette: 0.11,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "starter-cottage",
  name: "Starter Cottage",
  tier: 3,
  prompt: "Build a small starter cottage with plank walls, log corner posts, a door, windows and a brick-stair roof.",
  synonyms: [
   "cottage"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 5,
    z: 4
   },
   max: {
    x: 8,
    y: 8,
    z: 7
   }
  },
  materials: [
   "minecraft:brick_stairs",
   "minecraft:glass",
   "minecraft:oak_log",
   "minecraft:oak_planks"
  ],
  hardChecks: {
   minCells: 140,
   maxCells: 200,
   maxFill: 0.6,
   minSilhouette: 0.07,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 2
  }
 },
 {
  id: "furnished-cabin",
  name: "Furnished Cabin",
  tier: 3,
  prompt: "Build a furnished log cabin with a door, windows, a bed, a crafting table, a chest, a table and a glowing light inside.",
  synonyms: [
   "cabin"
  ],
  expectedBounds: {
   min: {
    x: 7,
    y: 7,
    z: 5
   },
   max: {
    x: 10,
    y: 10,
    z: 8
   }
  },
  materials: [
   "minecraft:chest",
   "minecraft:crafting_table",
   "minecraft:glass",
   "minecraft:glowstone",
   "minecraft:oak_fence",
   "minecraft:oak_log",
   "minecraft:oak_pressure_plate",
   "minecraft:oak_stairs",
   "minecraft:red_wool",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:white_wool"
  ],
  hardChecks: {
   minCells: 270,
   maxCells: 350,
   maxFill: 0.59,
   minSilhouette: 0.07,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.96
   },
   groundContact: true,
   minMaterials: 8
  }
 },
 {
  id: "blacksmith-forge",
  name: "Blacksmith Forge",
  tier: 3,
  prompt: "Build a blacksmith forge: cobblestone walls, a door, a brick chimney, a furnace with lava, an anvil and a cauldron inside.",
  synonyms: [
   "forge"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 6,
    z: 4
   },
   max: {
    x: 8,
    y: 9,
    z: 7
   }
  },
  materials: [
   "minecraft:anvil",
   "minecraft:bricks",
   "minecraft:cauldron",
   "minecraft:cobblestone",
   "minecraft:furnace",
   "minecraft:glass",
   "minecraft:lava",
   "minecraft:smithing_table",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 170,
   maxCells: 250,
   maxFill: 0.63,
   minSilhouette: 0.06,
   entrance: true,
   symmetric: null,
   groundContact: true,
   minMaterials: 6
  }
 },
 {
  id: "greenhouse",
  name: "Greenhouse",
  tier: 3,
  prompt: "Build a glass greenhouse with a door, a stone-brick footing and two farmland beds growing crops.",
  synonyms: [
   "greenhouse"
  ],
  expectedBounds: {
   min: {
    x: 7,
    y: 6,
    z: 4
   },
   max: {
    x: 10,
    y: 9,
    z: 7
   }
  },
  materials: [
   "minecraft:farmland",
   "minecraft:glass",
   "minecraft:oak_log",
   "minecraft:pumpkin_stem",
   "minecraft:stone_bricks",
   "minecraft:wheat"
  ],
  hardChecks: {
   minCells: 220,
   maxCells: 300,
   maxFill: 0.63,
   minSilhouette: 0.09,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "boathouse-dock",
  name: "Boathouse and Dock",
  tier: 3,
  prompt: "Build a boathouse at the end of a long wooden dock on log pilings, with a lantern at the dock tip.",
  synonyms: [
   "boathouse"
  ],
  expectedBounds: {
   min: {
    x: 3,
    y: 7,
    z: 16
   },
   max: {
    x: 6,
    y: 10,
    z: 19
   }
  },
  materials: [
   "minecraft:lantern",
   "minecraft:oak_fence",
   "minecraft:oak_planks",
   "minecraft:spruce_log",
   "minecraft:spruce_planks"
  ],
  hardChecks: {
   minCells: 210,
   maxCells: 300,
   maxFill: 0.35,
   minSilhouette: 0.27,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 3
  }
 },
 {
  id: "watchtower",
  name: "Watchtower",
  tier: 3,
  prompt: "Build a stone-brick watchtower with a ground door, a window, a crenellated lookout platform and a flag.",
  synonyms: [
   "watchtower"
  ],
  expectedBounds: {
   min: {
    x: 3,
    y: 12,
    z: 3
   },
   max: {
    x: 6,
    y: 15,
    z: 6
   }
  },
  materials: [
   "minecraft:glass",
   "minecraft:mossy_stone_bricks",
   "minecraft:oak_fence",
   "minecraft:red_wool",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 150,
   maxCells: 200,
   maxFill: 0.53,
   minSilhouette: 0.15,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.94
   },
   groundContact: true,
   minMaterials: 3
  }
 },
 {
  id: "barn-and-silo",
  name: "Barn and Silo",
  tier: 4,
  prompt: "Build a big red barn with wide front doors and windows, connected to a round iron-and-stone silo with a domed top.",
  synonyms: [
   "barn"
  ],
  expectedBounds: {
   min: {
    x: 7,
    y: 11,
    z: 12
   },
   max: {
    x: 10,
    y: 14,
    z: 15
   }
  },
  materials: [
   "minecraft:glass",
   "minecraft:iron_block",
   "minecraft:lightning_rod",
   "minecraft:oak_planks",
   "minecraft:red_terracotta",
   "minecraft:stone_bricks",
   "minecraft:white_concrete"
  ],
  hardChecks: {
   minCells: 470,
   maxCells: 650,
   maxFill: 0.38,
   minSilhouette: 0.16,
   entrance: true,
   symmetric: null,
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "library-hall",
  name: "Library Hall",
  tier: 4,
  prompt: "Build a grand library hall: wide stone-brick walls with tall windows, a columned portico entrance and bookshelves inside.",
  synonyms: [
   "library"
  ],
  expectedBounds: {
   min: {
    x: 13,
    y: 12,
    z: 7
   },
   max: {
    x: 16,
    y: 15,
    z: 10
   }
  },
  materials: [
   "minecraft:bookshelf",
   "minecraft:chiseled_stone_bricks",
   "minecraft:dark_oak_planks",
   "minecraft:glass",
   "minecraft:lantern",
   "minecraft:quartz_block",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 770,
   maxCells: 1000,
   maxFill: 0.51,
   minSilhouette: 0.09,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "two-story-villa",
  name: "Two-Story Villa",
  tier: 4,
  prompt: "Build a white two-story villa with an interior floor and staircase, a front balcony, windows and a dark roof.",
  synonyms: [
   "villa"
  ],
  expectedBounds: {
   min: {
    x: 9,
    y: 11,
    z: 9
   },
   max: {
    x: 12,
    y: 14,
    z: 12
   }
  },
  materials: [
   "minecraft:dark_oak_planks",
   "minecraft:glass",
   "minecraft:oak_fence",
   "minecraft:oak_planks",
   "minecraft:oak_stairs",
   "minecraft:red_wool",
   "minecraft:stripped_oak_log",
   "minecraft:white_concrete"
  ],
  hardChecks: {
   minCells: 580,
   maxCells: 750,
   maxFill: 0.47,
   minSilhouette: 0.13,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.95
   },
   groundContact: true,
   minMaterials: 5
  }
 },
 {
  id: "suspension-bridge",
  name: "Suspension Bridge",
  tier: 4,
  prompt: "Build a suspension bridge: a plank deck with railings between two stone abutments, two tall stone towers and chain cables.",
  synonyms: [
   "bridge"
  ],
  expectedBounds: {
   min: {
    x: 5,
    y: 13,
    z: 29
   },
   max: {
    x: 8,
    y: 16,
    z: 32
   }
  },
  materials: [
   "minecraft:chain",
   "minecraft:chiseled_stone_bricks",
   "minecraft:iron_bars",
   "minecraft:oak_fence",
   "minecraft:spruce_planks",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 450,
   maxCells: 600,
   maxFill: 0.21,
   minSilhouette: 0.35,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "amphitheater",
  name: "Amphitheater",
  tier: 4,
  prompt: "Build a stone amphitheater with a quartz stage, curved tiered seating and a back wall with pillars.",
  synonyms: [
   "amphitheater"
  ],
  expectedBounds: {
   min: {
    x: 19,
    y: 6,
    z: 12
   },
   max: {
    x: 22,
    y: 9,
    z: 15
   }
  },
  materials: [
   "minecraft:quartz_pillar",
   "minecraft:quartz_slab",
   "minecraft:smooth_quartz",
   "minecraft:smooth_stone",
   "minecraft:stone_brick",
   "minecraft:stone_bricks"
  ],
  hardChecks: {
   minCells: 610,
   maxCells: 800,
   maxFill: 0.34,
   minSilhouette: 0.22,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "lighthouse",
  name: "Lighthouse",
  tier: 4,
  prompt: "Build a lighthouse: a tapering striped tower with a ground door, a gallery, a glass lantern room with a light and a red cap.",
  synonyms: [
   "lighthouse"
  ],
  expectedBounds: {
   min: {
    x: 7,
    y: 22,
    z: 7
   },
   max: {
    x: 10,
    y: 25,
    z: 10
   }
  },
  materials: [
   "minecraft:glass",
   "minecraft:glowstone",
   "minecraft:iron_bars",
   "minecraft:lightning_rod",
   "minecraft:red_concrete",
   "minecraft:stone_bricks",
   "minecraft:white_concrete"
  ],
  hardChecks: {
   minCells: 570,
   maxCells: 750,
   maxFill: 0.38,
   minSilhouette: 0.19,
   entrance: true,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 4
  }
 },
 {
  id: "town-square",
  name: "Town Square",
  tier: 5,
  prompt: "Build a town square: a plaza with a stone fountain in the middle, a clock tower at the north, a cottage to the west and a forge to the east, all joined by paths.",
  synonyms: [
   "town square"
  ],
  expectedBounds: {
   min: {
    x: 22,
    y: 12,
    z: 16
   },
   max: {
    x: 25,
    y: 15,
    z: 19
   }
  },
  materials: [
   "minecraft:anvil",
   "minecraft:black_concrete",
   "minecraft:brick_stairs",
   "minecraft:bricks",
   "minecraft:cauldron",
   "minecraft:chiseled_stone_bricks",
   "minecraft:cobblestone",
   "minecraft:furnace",
   "minecraft:glass",
   "minecraft:gray_carpet",
   "minecraft:iron_bars",
   "minecraft:lava",
   "minecraft:light_gray_carpet",
   "minecraft:oak_log",
   "minecraft:oak_planks",
   "minecraft:quartz_block",
   "minecraft:smithing_table",
   "minecraft:stone_brick_slab",
   "minecraft:stone_bricks",
   "minecraft:water"
  ],
  hardChecks: {
   minCells: 620,
   maxCells: 800,
   maxFill: 0.17,
   minSilhouette: 0.4,
   entrance: false,
   symmetric: null,
   groundContact: true,
   minMaterials: 14
  }
 },
 {
  id: "large-park",
  name: "Large Park",
  tier: 5,
  prompt: "Build a large park with two oak trees, a gazebo, benches, street lamps and a pond, connected by walking paths.",
  synonyms: [
   "park"
  ],
  expectedBounds: {
   min: {
    x: 22,
    y: 6,
    z: 20
   },
   max: {
    x: 25,
    y: 9,
    z: 23
   }
  },
  materials: [
   "minecraft:cobblestone",
   "minecraft:cobblestone_wall",
   "minecraft:glowstone",
   "minecraft:gray_carpet",
   "minecraft:lantern",
   "minecraft:oak_fence",
   "minecraft:oak_leaves",
   "minecraft:oak_log",
   "minecraft:oak_planks",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:stone_brick_slab",
   "minecraft:stone_bricks",
   "minecraft:water"
  ],
  hardChecks: {
   minCells: 540,
   maxCells: 750,
   maxFill: 0.2,
   minSilhouette: 0.35,
   entrance: false,
   symmetric: null,
   groundContact: true,
   minMaterials: 9
  }
 },
 {
  id: "mountain-retreat-center",
  name: "Mountain Retreat Center",
  tier: 5,
  prompt: "Build a mountain retreat center: a snowy mountain backdrop with a cottage, a main lodge and a sun room around a shared plaza.",
  synonyms: [
   "retreat"
  ],
  expectedBounds: {
   min: {
    x: 23,
    y: 7,
    z: 19
   },
   max: {
    x: 26,
    y: 10,
    z: 22
   }
  },
  materials: [
   "minecraft:brick_stairs",
   "minecraft:chest",
   "minecraft:crafting_table",
   "minecraft:farmland",
   "minecraft:glass",
   "minecraft:glowstone",
   "minecraft:grass_block",
   "minecraft:gray_carpet",
   "minecraft:light_gray_carpet",
   "minecraft:oak_fence",
   "minecraft:oak_log",
   "minecraft:oak_planks",
   "minecraft:oak_pressure_plate",
   "minecraft:oak_stairs",
   "minecraft:pumpkin_stem",
   "minecraft:red_wool",
   "minecraft:snow_block",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:stone",
   "minecraft:stone_bricks",
   "minecraft:wheat",
   "minecraft:white_wool"
  ],
  hardChecks: {
   minCells: 1380,
   maxCells: 1800,
   maxFill: 0.38,
   minSilhouette: 0.18,
   entrance: false,
   symmetric: null,
   groundContact: true,
   minMaterials: 16
  }
 },
 {
  id: "homestead-farmstead",
  name: "Homestead Farmstead",
  tier: 5,
  prompt: "Build a homestead: a farmhouse, a barn with silo, a well and a crop field linked by dirt-like paths.",
  synonyms: [
   "farm"
  ],
  expectedBounds: {
   min: {
    x: 19,
    y: 11,
    z: 18
   },
   max: {
    x: 22,
    y: 14,
    z: 21
   }
  },
  materials: [
   "minecraft:brick_stairs",
   "minecraft:carrots",
   "minecraft:chain",
   "minecraft:cobblestone",
   "minecraft:farmland",
   "minecraft:glass",
   "minecraft:gray_carpet",
   "minecraft:iron_block",
   "minecraft:lightning_rod",
   "minecraft:oak_log",
   "minecraft:oak_planks",
   "minecraft:red_terracotta",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:spruce_slab",
   "minecraft:stone_bricks",
   "minecraft:water",
   "minecraft:wheat",
   "minecraft:white_concrete"
  ],
  hardChecks: {
   minCells: 840,
   maxCells: 1100,
   maxFill: 0.23,
   minSilhouette: 0.31,
   entrance: false,
   symmetric: null,
   groundContact: true,
   minMaterials: 13
  }
 },
 {
  id: "harbor-market",
  name: "Harbor Market",
  tier: 5,
  prompt: "Build a harbor market: a water basin with a boathouse pier, three market stalls on a waterfront plaza and a street lamp.",
  synonyms: [
   "harbor"
  ],
  expectedBounds: {
   min: {
    x: 22,
    y: 7,
    z: 22
   },
   max: {
    x: 25,
    y: 10,
    z: 25
   }
  },
  materials: [
   "minecraft:barrel",
   "minecraft:blue_wool",
   "minecraft:cobblestone_wall",
   "minecraft:glowstone",
   "minecraft:lantern",
   "minecraft:light_gray_carpet",
   "minecraft:melon",
   "minecraft:oak_fence",
   "minecraft:oak_planks",
   "minecraft:red_wool",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:stone_brick_slab",
   "minecraft:stone_bricks",
   "minecraft:water",
   "minecraft:white_wool"
  ],
  hardChecks: {
   minCells: 730,
   maxCells: 950,
   maxFill: 0.21,
   minSilhouette: 0.18,
   entrance: false,
   symmetric: null,
   groundContact: true,
   minMaterials: 11
  }
 },
 {
  id: "connected-twin-houses",
  name: "Connected Twin Houses",
  tier: 5,
  prompt: "Build two matching cottages joined by a garden path with a well between them.",
  synonyms: [
   "twin houses"
  ],
  expectedBounds: {
   min: {
    x: 21,
    y: 6,
    z: 5
   },
   max: {
    x: 24,
    y: 9,
    z: 8
   }
  },
  materials: [
   "minecraft:brick_stairs",
   "minecraft:chain",
   "minecraft:cobblestone",
   "minecraft:glass",
   "minecraft:gray_carpet",
   "minecraft:oak_log",
   "minecraft:oak_planks",
   "minecraft:spruce_log",
   "minecraft:spruce_planks",
   "minecraft:spruce_slab",
   "minecraft:water"
  ],
  hardChecks: {
   minCells: 380,
   maxCells: 500,
   maxFill: 0.39,
   minSilhouette: 0.24,
   entrance: false,
   symmetric: {
    axis: "x",
    threshold: 0.97
   },
   groundContact: true,
   minMaterials: 7
  }
 }
];
