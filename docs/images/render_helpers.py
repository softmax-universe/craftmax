"""Render the helper figures in docs/images as blocky 3D models.

Units are Minecraft model pixels (16 px = 1 block). The allay, player and
iron golem follow the vanilla model proportions; the silicon golem is a
concept (the host server designs the real body). Run:

    python3 docs/images/render_helpers.py   # needs matplotlib + numpy
"""
from __future__ import annotations

import pathlib
import random

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_rgb
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

OUT = pathlib.Path(__file__).parent
rng = random.Random(7)

SHADE = {"top": 1.0, "bottom": 0.45, "front": 0.82, "back": 0.6, "left": 0.7, "right": 0.66}


class Scene:
    def __init__(self):
        self.polys, self.colors, self.edges = [], [], []

    def box(self, x, y, z, w, d, h, color, alpha=1.0, noise=0.06, faces=None, px=1.0):
        """Axis-aligned box from (x, y, z) with size (w, d, h); faces split into px tiles."""
        base = np.array(to_rgb(color))
        quads = {
            "top": ((x, y, z + h), (w, 0, 0), (0, d, 0)),
            "bottom": ((x, y, z), (w, 0, 0), (0, d, 0)),
            "front": ((x, y, z), (w, 0, 0), (0, 0, h)),
            "back": ((x, y + d, z), (w, 0, 0), (0, 0, h)),
            "left": ((x, y, z), (0, d, 0), (0, 0, h)),
            "right": ((x + w, y, z), (0, d, 0), (0, 0, h)),
        }
        for name, (o, u, v) in quads.items():
            if faces and name not in faces:
                continue
            o, u, v = np.array(o, float), np.array(u, float), np.array(v, float)
            nu = max(1, int(round(np.linalg.norm(u) / px)))
            nv = max(1, int(round(np.linalg.norm(v) / px)))
            for i in range(nu):
                for j in range(nv):
                    p = o + u * i / nu + v * j / nv
                    du, dv = u / nu, v / nv
                    self.polys.append([p, p + du, p + du + dv, p + dv])
                    c = np.clip(base * SHADE[name] * (1 + rng.uniform(-noise, noise)), 0, 1)
                    self.colors.append((*c, alpha))

    def render(self, path, elev=18, azim=-62, lim=None, size=(8, 5), title=None, labels=()):
        fig = plt.figure(figsize=size, dpi=160)
        ax = fig.add_subplot(projection="3d", computed_zorder=False)
        pc = Poly3DCollection(self.polys, facecolors=self.colors, edgecolors="none", linewidths=0)
        pc.set_zsort("average")
        ax.add_collection3d(pc)
        pts = np.array([p for q in self.polys for p in q])
        lo, hi = pts.min(0), pts.max(0)
        if lim:
            lo, hi = np.array(lim[0], float), np.array(lim[1], float)
        ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1]); ax.set_zlim(lo[2], hi[2])
        ax.set_box_aspect(hi - lo)
        ax.view_init(elev=elev, azim=azim)
        ax.set_proj_type("ortho")
        ax.axis("off")
        for (x, y, z, text) in labels:
            ax.text(x, y, z, text, ha="center", va="top", fontsize=7, color="#222", zorder=10)
        if title:
            fig.suptitle(title, fontsize=10, y=0.97)
        fig.subplots_adjust(0, 0, 1, 0.95 if title else 1)
        fig.savefig(path, transparent=False, facecolor="white", bbox_inches="tight", pad_inches=0.05)
        plt.close(fig)
        _autocrop(path)
        print("wrote", path)


def _autocrop(path, pad=12):
    """Trim the white margin matplotlib leaves around 3D axes."""
    img = plt.imread(path)
    ink = np.where((img[..., :3] < 0.97).any(-1))
    if not ink[0].size:
        return
    y0, y1 = max(ink[0].min() - pad, 0), min(ink[0].max() + pad, img.shape[0])
    x0, x1 = max(ink[1].min() - pad, 0), min(ink[1].max() + pad, img.shape[1])
    plt.imsave(path, img[y0:y1, x0:x1])


# --- models (origin = centre of the feet, on the ground) -------------------

def ground(s, x0, x1, y0, y1):
    for bx in range(int(x0) // 16 * 16, int(x1), 16):
        for by in range(int(y0) // 16 * 16, int(y1), 16):
            s.box(bx, by, -4, 16, 16, 4, "#6aa84f", noise=0.12, faces={"top", "front", "left", "right"}, px=2)


def player(s, cx, cy, s_=1.0):
    k = s_
    def b(x, y, z, w, d, h, c, **kw):
        s.box(cx + x * k, cy + y * k, z * k, w * k, d * k, h * k, c, px=k, **kw)
    b(-4, -1, 0, 4, 4, 12, "#3b4aa0")   # legs
    b(0, -1, 0, 4, 4, 12, "#3b4aa0")
    b(-4, -2, 12, 8, 4, 12, "#2aa6a6")  # shirt
    b(-8, -2, 12, 4, 4, 12, "#c8946b")  # arms
    b(4, -2, 12, 4, 4, 12, "#c8946b")
    b(-4, -4, 24, 8, 8, 8, "#c8946b")   # head
    b(-4, -4.05, 30, 8, 0.1, 2, "#3b2a1a", faces={"front"})  # hair fringe
    b(-3, -4.05, 27, 1.5, 0.1, 1, "#ffffff", faces={"front"})
    b(1.5, -4.05, 27, 1.5, 0.1, 1, "#ffffff", faces={"front"})


def allay(s, cx, cy, hover=14, k=1.0):
    def b(x, y, z, w, d, h, c, **kw):
        s.box(cx + x * k, cy + y * k, (hover + z) * k, w * k, d * k, h * k, c, px=k, **kw)
    blue, pale = "#58c8f0", "#bdefff"
    b(-1.5, -1, 0, 3, 2, 5, blue)               # body
    b(-2.5, -0.5, 1.5, 1, 1, 3.5, blue)          # arms
    b(1.5, -0.5, 1.5, 1, 1, 3.5, blue)
    b(-2.5, -2.5, 5, 5, 5, 5, pale)              # head
    b(-1.6, -2.55, 6.5, 1, 0.05, 1.4, "#1d3f73", faces={"front"})   # eyes
    b(0.6, -2.55, 6.5, 1, 0.05, 1.4, "#1d3f73", faces={"front"})
    b(-0.5, 1, 1.5, 0.2, 7, 6, "#d6f6ff", alpha=0.55, noise=0.02)  # wings
    b(0.3, 1, 1.5, 0.2, 7, 6, "#d6f6ff", alpha=0.55, noise=0.02)


def iron_golem(s, cx, cy, k=1.0, vines=True):
    def b(x, y, z, w, d, h, c, **kw):
        s.box(cx + x * k, cy + y * k, z * k, w * k, d * k, h * k, c, px=max(k, 1), **kw)
    iron, dark = "#d8d2c8", "#9c958a"
    b(-7.5, -2.5, 0, 6, 5, 16, iron)          # legs
    b(1.5, -2.5, 0, 6, 5, 16, iron)
    b(-4.5, -3, 16, 9, 6, 5, dark)            # waist
    b(-9, -5.5, 21, 18, 11, 12, iron)         # chest
    b(-13, -3, 3, 4, 6, 30, iron)             # long arms
    b(9, -3, 3, 4, 6, 30, iron)
    b(-4, -7.5, 33, 8, 8, 10, iron)           # head
    b(-1, -9.5, 34, 2, 2, 4, dark)            # nose
    b(-3, -7.55, 38, 2, 0.05, 1, "#7a1010", faces={"front"})  # eyes
    b(1, -7.55, 38, 2, 0.05, 1, "#7a1010", faces={"front"})
    if vines:
        for (x, z, h) in [(-8, 22, 6), (4, 24, 8), (-12.9, 10, 9)]:
            b(x, -5.6 if x > -12 else -3.05, z, 2, 0.05, h, "#4c8a2e", faces={"front"})


def silicon_golem(s, cx, cy, k=1.0):
    """Concept: quartz body, glass visor, observer eye, redstone trim; fits 0.6 x 1.8 blocks."""
    def b(x, y, z, w, d, h, c, **kw):
        s.box(cx + x * k, cy + y * k, z * k, w * k, d * k, h * k, c, px=max(k, 1) / 2, **kw)
    quartz, quartz2, red = "#efe9e1", "#d9d0c4", "#c0281e"
    b(-3.5, -1.5, 0, 3, 3, 8, quartz2)          # legs
    b(0.5, -1.5, 0, 3, 3, 8, quartz2)
    b(-3.5, -2.5, 8, 7, 5, 9, quartz)           # body (pillar)
    b(-3.6, -2.55, 12, 7.2, 5.1, 1, red)        # redstone belt
    b(-4.8, -1.5, 9, 1.3, 3, 8, quartz2)        # arms
    b(3.5, -1.5, 9, 1.3, 3, 8, quartz2)
    b(-3, -3, 17, 6, 6, 7, quartz)              # head
    b(-3.05, -3.05, 19, 6.1, 1.0, 3, "#9fe3f0", alpha=0.6, noise=0.02)  # glass visor
    b(-1, -3.15, 19.5, 2, 0.1, 2, "#5a5a5a", faces={"front"})          # observer face
    b(-0.4, -3.2, 20.2, 0.8, 0.1, 0.8, "#ff3a2a", faces={"front"})     # its red eye
    b(-0.5, -0.5, 24, 1, 1, 2, red)             # redstone antenna nub


def doorway(s, cx, cy):
    oak = "#8a6a3c"
    s.box(cx - 10, cy - 2, 0, 2, 4, 34, oak, px=2)
    s.box(cx + 8, cy - 2, 0, 2, 4, 34, oak, px=2)
    s.box(cx - 10, cy - 2, 32, 20, 4, 2, oak, px=2)


# --- figures ----------------------------------------------------------------

def lineup():
    s = Scene()
    ground(s, -16, 192, -16, 16)
    xs = {"player": 0, "allay": 40, "silicon": 80, "half": 120, "iron": 168}
    player(s, xs["player"], 0)
    allay(s, xs["allay"], 0)
    silicon_golem(s, xs["silicon"], 0)
    iron_golem(s, xs["half"], 0, k=0.5)
    iron_golem(s, xs["iron"], 0)
    labels = [
        (xs["player"], -8, -6, "Player\n(1.8 blocks)"),
        (xs["allay"], -8, -6, "Allay\n(vanilla, flies)"),
        (xs["silicon"], -8, -6, "Silicon golem\n(concept)"),
        (xs["half"], -8, -6, "Half-size\niron golem\n(fallback)"),
        (xs["iron"], -8, -6, "Iron golem\n(vanilla, for scale)"),
    ]
    s.render(OUT / "helpers-lineup.png", elev=12, azim=-80, size=(10, 4), labels=labels)


def silicon_closeup():
    s = Scene()
    ground(s, -16, 16, -16, 16)
    doorway(s, 0, 6)
    silicon_golem(s, 0, 0)
    s.render(OUT / "silicon-golem.png", elev=16, azim=-58, size=(5, 6),
             labels=[(0, -12, -6, "Silicon golem concept (about 0.6 × 1.6 blocks)\nwalking through a 1 × 2 doorway")])


def allay_closeup():
    s = Scene()
    ground(s, -16, 32, -16, 16)
    # a half-built roof the allay is working on
    for i, x in enumerate(range(0, 32, 4)):
        s.box(x, 4, 18 + min(i, 7 - i) * 2, 4, 8, 2, "#8f563b", px=2)
    s.box(0, 4, 0, 2, 8, 18, "#6b4a2b", px=2)
    s.box(30, 4, 0, 2, 8, 18, "#6b4a2b", px=2)
    allay(s, 14, -2, hover=19, k=1.2)
    s.box(12.5, -5.5, 24.5, 3, 3, 3, "#8f563b", px=1)  # the plank it carries
    s.box(-14, -5, 0, 8, 8, 8, "#9c6b30", px=2)  # chest it hauls from
    s.render(OUT / "allay-building.png", elev=18, azim=-55, size=(6, 4.5),
             labels=[(8, -14, -6, "Allay helper bringing blocks to a roof (vanilla mob)")])


if __name__ == "__main__":
    lineup()
    silicon_closeup()
    allay_closeup()
