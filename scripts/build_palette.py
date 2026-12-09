#!/usr/bin/env python3
"""Regenerate reference RGB data from a locally supplied, pinned vanilla client jar.
No download or model access. Texture pixels are not redistributed.
"""
import hashlib
import io
import json
from pathlib import Path
import sys
import zipfile
from typing import cast
from PIL import Image

CLIENT_SHA1 = "a19d9badbea944a4369fd0059e53bf7286597576"  # Mojang 1.21.8
ROOT = Path(__file__).resolve().parents[1]
LEGACY = "dirt stone cobblestone oak_planks glass grass_block iron_block deepslate netherrack diamond_block gold_block emerald_block".split()
COLOURS = "white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black".split()
PLANKS = "spruce birch jungle acacia dark_oak mangrove cherry pale_oak bamboo crimson warped".split()
STONE = "granite polished_granite diorite polished_diorite andesite polished_andesite cobbled_deepslate polished_deepslate deepslate_bricks deepslate_tiles stone_bricks mossy_stone_bricks cracked_stone_bricks chiseled_stone_bricks sandstone cut_sandstone chiseled_sandstone smooth_sandstone red_sandstone cut_red_sandstone chiseled_red_sandstone smooth_red_sandstone tuff polished_tuff tuff_bricks calcite blackstone polished_blackstone polished_blackstone_bricks bricks mud_bricks end_stone end_stone_bricks obsidian crying_obsidian quartz_block smooth_quartz quartz_bricks terracotta clay".split()
BLOCKS = sorted(set(LEGACY + [f"{c}_{kind}" for kind in ["wool", "concrete", "terracotta"] for c in COLOURS]
                    + [f"{wood}_planks" for wood in PLANKS] + STONE))


def generate(path):
    raw = Path(path).read_bytes()
    if hashlib.sha1(raw).hexdigest() != CLIENT_SHA1:
        raise ValueError("expected the pinned vanilla 1.21.8 client jar")
    with zipfile.ZipFile(io.BytesIO(raw)) as jar:
        def model(name):
            data = json.loads(jar.read(f"assets/minecraft/models/{name.removeprefix('minecraft:')}.json"))
            parent = model(data["parent"]) if "parent" in data else {}
            return {**parent, **data, "textures": {**parent.get("textures", {}), **data.get("textures", {})}}

        def mean(name):
            data = model(f"block/{name}")
            textures = data["textures"]
            # Six equally weighted cube faces; grass overlay tint is intentionally not applied.
            faces = data["elements"][0]["faces"]
            values = []
            for face in faces.values():
                texture = face["texture"]
                while texture.startswith("#"):
                    texture = textures[texture[1:]]
                image = Image.open(io.BytesIO(jar.read(f"assets/minecraft/textures/{texture.removeprefix('minecraft:')}.png"))).convert("RGBA")
                pixels = [cast(tuple[int, int, int, int], image.getpixel((x, y)))
                          for y in range(image.height) for x in range(image.width)]
                alpha = sum(p[3] for p in pixels)
                values.append([sum(p[c] * p[3] for p in pixels) / alpha for c in range(3)])
            return [int(sum(v[c] for v in values) / len(values) + 0.5) for c in range(3)]

        return {"version": 1, "minecraft": "1.21.8", "clientSha1": CLIENT_SHA1,
                "method": "Rounded sRGB byte mean, alpha-weighted pixels, equal six base faces; no biome tint, overlay, lighting or resource pack. All animation frames averaged.",
                "blocks": {f"minecraft:{name}": mean(name) for name in BLOCKS}}


if __name__ == "__main__":
    output = ROOT / "minds/core/build-palette.json"
    output.write_text(json.dumps(generate(sys.argv[1]), indent=2) + "\n")
    print(f"wrote {output}: {len(BLOCKS)} blocks")
