"""Firework Maker Simulator - asset builder (Blender 4.3, headless).

The fireworks copy real consumer pyrotechnics: unprinted kraft, cardboard, bamboo,
tissue and twisted fuse.  No logos, lettering or decorative metalwork.

    blender -b --factory-startup -P blender/build_assets.py                      # everything
    blender -b --factory-startup -P blender/build_assets.py -- shell candle      # just these
    blender -b --factory-startup -P blender/build_assets.py -- check             # validate only

Whatever is rebuilt, every GLB on disk is re-read and checked afterwards.

Everything is modelled Z-up with the front facing -Y; the glTF exporter turns
that into Y-up with the front facing +Z.  So glTF (X, Y, Z) == Blender (x, z, -y).

Parts sharing a material are merged into one named mesh, which keeps each asset
to a handful of draw calls and gives Three.js stable names to look up.
"""
import json
import math
import os
import random
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "models")
PI = math.pi
BUDGET = 7 * 1024 * 1024                           # all ten GLBs together


# ---------------------------------------------------------------- textures --
def smooth_noise(w, h, su, sv, seed):
    """Tileable noise in [0,1]; su/sv are feature sizes in pixels along u/v."""
    rng = np.random.default_rng(seed)
    fu = np.fft.rfftfreq(w)[None, :]
    fv = np.fft.fftfreq(h)[:, None]
    filt = np.exp(-2 * (PI ** 2) * ((fu * su) ** 2 + (fv * sv) ** 2))
    n = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((h, w))) * filt, s=(h, w))
    lo, hi = np.percentile(n, (1, 99))
    return np.clip((n - lo) / (hi - lo), 0, 1)


def make_image(name, rgb, non_color=False):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()
    return img


def wood_image(name, dark, light, seed, w=1024, h=512, rings=9, pores=0.35):
    """Tileable wood; grain runs along u."""
    warp = smooth_noise(w, h, w * 0.16, h * 0.07, seed)
    fine = smooth_noise(w, h, w * 0.10, 0.9, seed + 1)
    tone = smooth_noise(w, h, w * 0.30, h * 0.10, seed + 2)
    v = np.linspace(0, 1, h, endpoint=False)[:, None]
    phase = (v * rings + warp * 3.2) % 1.0
    ring = phase ** 2.2 * (1 - np.clip((phase - 0.93) / 0.07, 0, 1))  # soft early, crisp late wood
    t = 0.62 - 0.34 * ring + 0.30 * (fine - 0.5) + 0.42 * (tone - 0.5)
    pore = smooth_noise(w, h, 9, 0.55, seed + 3)
    t = t - pores * np.clip((pore - 0.80) / 0.2, 0, 1)
    t = np.clip(t, 0, 1)[..., None]
    return make_image(name, np.array(dark) * (1 - t) + np.array(light) * t)


def brushed_image():
    """glTF metallic-roughness map (G rough, B metal) with streaks along u."""
    n = 0.65 * smooth_noise(256, 256, 60, 0.7, 5) + 0.35 * smooth_noise(256, 256, 30, 3, 6)
    rgb = np.ones((256, 256, 3))
    rgb[..., 1] = 0.23 + 0.11 * n
    return make_image("T_BrushedMetal", rgb, True)


def weave_images():
    """Plain-weave linen: colour and tangent-space normal."""
    s, k = 256, 32
    y, x = np.mgrid[0:s, 0:s] / s * k
    over = (np.floor(x) + np.floor(y)) % 2
    warp = np.sin(PI * (x % 1)) ** 0.7 * np.sin(PI * (y % 1)) ** 0.25
    weft = np.sin(PI * (y % 1)) ** 0.7 * np.sin(PI * (x % 1)) ** 0.25
    hgt = np.where(over > 0, warp, weft)
    slub = smooth_noise(s, s, 14, 1.2, 21) * over + smooth_noise(s, s, 1.2, 14, 22) * (1 - over)
    t = (0.30 + 0.45 * hgt + 0.35 * (slub - 0.5))[..., None]
    col = np.array((.085, .095, .07)) * (1 - t) + np.array((.33, .345, .25)) * t
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.8
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 0.8
    n = np.dstack((-dx, -dy, np.ones_like(dx)))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return make_image("T_Linen", col), make_image("T_LinenN", n * 0.5 + 0.5, True)


def rgb8(hex_):
    return np.array([int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def normal_image(name, hgt, relief):
    """Tangent-space normal map from a tileable height field."""
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * relief
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * relief
    n = np.dstack((-dx, -dy, np.ones_like(dx)))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return make_image(name, n * 0.5 + 0.5, True)


def strokes(w, h, count, length, seed):
    """Loose pulp fibres: short, slightly curling strokes at every angle (tileable)."""
    rng = np.random.default_rng(seed)
    s = np.arange(int(length))[None, :]
    a = rng.uniform(0, 2 * PI, (count, 1)) + rng.normal(0, .045, (count, 1)) * s
    x = rng.uniform(0, w, (count, 1)) + np.cumsum(np.cos(a), 1)
    y = rng.uniform(0, h, (count, 1)) + np.cumsum(np.sin(a), 1)
    keep = s < rng.uniform(.3, 1, (count, 1)) * length
    out = np.zeros((h, w))
    np.add.at(out, (y.astype(int) % h, x.astype(int) % w), keep * rng.uniform(.3, 1, (count, 1)))
    return np.clip(out, 0, 1.4)


def paper_images(name, w, h, ppu, dark, light, seed, fibre=1.0, crumple=0.0, spiral=0, relief=1.0, grit=0.0):
    """Unprinted paper at `ppu` pixels per model unit: mottled pulp, stray fibres,
    optional soft creases, mineral grit, and an optional spiral-wound seam (`spiral` turns)."""
    area = w * h
    mottle = .55 * smooth_noise(w, h, ppu * .045, ppu * .045, seed) + .45 * smooth_noise(w, h, ppu * .012, ppu * .012, seed + 1)
    grain = smooth_noise(w, h, .8, .8, seed + 2)
    pale, deep = strokes(w, h, area // 260, 20, seed + 3), strokes(w, h, area // 520, 13, seed + 4)
    t = .54 + .32 * (mottle - .5) + .26 * (grain - .5) + fibre * (.34 * pale - .50 * deep)
    hgt = .30 * grain + .42 * fibre * pale + .25 * mottle
    if crumple:
        fold = np.zeros((h, w))
        for k, size in enumerate((.085, .04)):
            n = smooth_noise(w, h, ppu * size, ppu * size, seed + 10 + k)
            fold += (1 - np.abs(2 * n - 1)) ** 5 / (k + 1)
        hgt += crumple * 2.2 * fold
        t += crumple * .10 * (fold - .5)
    if grit:
        g = smooth_noise(w, h, 2.6, 2.6, seed + 20)
        hgt += grit * g
        t += grit * .55 * (g - .5) + .7 * (smooth_noise(w, h, 1.4, 1.4, seed + 21) > .93)
    if spiral:
        v, u = np.mgrid[0:h, 0:w] / np.array((h, w)).reshape(2, 1, 1)
        d = (v * spiral + u) % 1.0
        hgt += .9 * np.clip(d * w / 5, 0, 1) * np.clip((1 - d) * w / 60, 0, 1)
        t -= .13 * np.exp(-(np.minimum(d, 1 - d) * w / 2.5) ** 2)
    t = np.clip(t, 0, 1)[..., None]
    return make_image("T_" + name, rgb8(dark) * (1 - t) + rgb8(light) * t), normal_image("T_" + name + "N", hgt, relief)


def layered_images():
    """Cut end of a rolled tube: thin glued plies running along u."""
    ply = smooth_noise(256, 256, 60, 1.0, 71)
    t = np.clip(.15 + .75 * ply + .25 * (smooth_noise(256, 256, 2, 1, 72) - .5), 0, 1)[..., None]
    return make_image("T_CutBoard", rgb8("#6f5437") * (1 - t) + rgb8("#cdab7e") * t), normal_image("T_CutBoardN", ply, .9)


STICK, NODES = 1.62, (.31, .74, 1.20)              # bamboo length and joint heights


def bamboo_image():
    """Split bamboo; u runs the whole stick, so joints land on the modelled nodes."""
    w, h = 1024, 128
    t = .55 + .55 * (smooth_noise(w, h, 190, .9, 81) - .5) + .30 * (smooth_noise(w, h, 90, 14, 82) - .5)
    z = np.arange(w)[None, :] / w * STICK
    for n in NODES:
        t = t - .62 * np.exp(-((z - n) / .0035) ** 2) + .22 * np.exp(-((z - n - .012) / .007) ** 2)
    t = np.clip(t, 0, 1)[..., None]
    return make_image("T_Bamboo", rgb8("#92703c") * (1 - t) + rgb8("#dcc188") * t)


# --------------------------------------------------------------- materials --
def srgb(hex_):
    c = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def put(bsdf, value, *names):
    """Set the first socket that exists, so renamed sockets never KeyError."""
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return


def material(name, color="#ffffff", rough=0.5, metal=0.0, image=None, mr=None, normal=None,
             normal_strength=1.0, coat=0.0, coat_rough=0.1, transmission=0.0, ior=1.45,
             emission=None, strength=0.0, double=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = not double
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    put(b, (*srgb(color), 1), "Base Color")
    put(b, rough, "Roughness")
    put(b, metal, "Metallic")
    put(b, ior, "IOR")
    if coat:      # touching coat sockets otherwise exports an empty clearcoat extension
        put(b, coat, "Coat Weight", "Clearcoat")
        put(b, coat_rough, "Coat Roughness", "Clearcoat Roughness")
    put(b, transmission, "Transmission Weight", "Transmission")
    if emission:
        put(b, (*srgb(emission), 1), "Emission Color", "Emission")
        put(b, strength, "Emission Strength")

    def tex(img):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        return t
    if image:
        nt.links.new(tex(image).outputs["Color"], b.inputs["Base Color"])
    if mr:
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex(mr).outputs["Color"], sep.inputs[0])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    if normal:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex(normal).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    return m


class Mats:
    """Lazy palette: every asset pulls from the same small set of finishes."""
    WOOD = {
        "Walnut": dict(dark=(.17, .095, .058), light=(.43, .27, .175), seed=11, rough=.42),
        "DarkOak": dict(dark=(.105, .068, .048), light=(.285, .19, .13), seed=23, rough=.46),
        "Birch": dict(dark=(.69, .53, .36), light=(.90, .77, .59), seed=37, rough=.5, rings=6, pores=.12),
        "Oak": dict(dark=(.44, .30, .185), light=(.76, .575, .395), seed=41, rough=.48, rings=13),
        "Pine": dict(dark=(.67, .47, .27), light=(.90, .745, .52), seed=61, rough=.84, rings=5, pores=.10),
    }
    TONE = {
        "Kraft": ("#79603f", "#bd9f78"), "Strip": ("#866c4b", "#c9ad88"), "Pale": ("#9c835f", "#d3ba95"),
        "Card": ("#71604a", "#ab9474"), "Tissue": ("#a58d69", "#d9c3a0"), "Crimson": ("#5c2321", "#8f423b"),
        "Terracotta": ("#84492f", "#b57755"), "Clay": ("#857868", "#b5a894"), "Hemp": ("#77633f", "#c2a97c"),
        "Green": ("#3e4c36", "#7b8a66"), "Grey": ("#3d3b38", "#8a857c"), "Champagne": ("#625a4d", "#b0a590"),
        "HDPE": ("#1f1f20", "#3e3e3f"),
    }
    SHEET = {     # tileable stock, 512 px = .64 units: tone, roughness, paper_images options
        "Kraft": ("Kraft", .88, dict(seed=101)),
        "KraftStrip": ("Strip", .88, dict(seed=106, crumple=.15)),
        "KraftPale": ("Pale", .86, dict(seed=111, crumple=.3)),
        "Card": ("Card", .92, dict(seed=121, fibre=.8)),
        "CardFlute": ("Card", .92, dict(seed=121, fibre=.8, size=128, double=True)),
        "Tissue": ("Tissue", .82, dict(seed=131, fibre=.6, crumple=1.0, double=True)),
        "CrimsonPaper": ("Crimson", .80, dict(seed=141, fibre=.35)),
        "TerracottaPaper": ("Terracotta", .84, dict(seed=151, fibre=.6)),
        "Clay": ("Clay", .92, dict(seed=161, fibre=.2, size=256)),
        "Hemp": ("Hemp", .90, dict(seed=171, size=128)),
        "GreenFuse": ("Green", .86, dict(seed=181, size=128)),
        "CoatGrey": ("Grey", .92, dict(seed=191, fibre=0, size=256, relief=1.6, grit=1.6)),
        "CoatChampagne": ("Champagne", .90, dict(seed=201, fibre=0, size=256, relief=1.6, grit=1.6)),
        "HDPE": ("HDPE", .60, dict(seed=211, fibre=.25, relief=.35)),
    }
    FLAT = {
        "Brass": dict(color="#dcbc82", metal=1.0, mr="brushed"),
        "Charcoal": dict(color="#26262a", rough=.55),
        "Ink": dict(color="#121215", rough=.8),
        "Enamel": dict(color="#f6e3c2", rough=.45),
        "Leather": dict(color="#2a2b2a", rough=.62),
        "Stitch": dict(color="#cdb98f", rough=.8),
        "Crimson": dict(color="#9b2d30", rough=.6),
        "Navy": dict(color="#24385c", rough=.6),
        "Sage": dict(color="#6f8a72", rough=.65),
        "Thread": dict(color="#d8c8a6", rough=.9),
        "SteelWire": dict(color="#57534f", rough=.48, metal=.9),
        "Galvanised": dict(color="#8b8e90", rough=.50, metal=.9),
        "Cream": dict(color="#eadfc8", rough=.7),
        "Cork": dict(color="#b98b5c", rough=.9),
        "Cord": dict(color="#2c2622", rough=.85),
        "Glass": dict(color="#f6fbfa", rough=.04, transmission=1.0, ior=1.45),
        "BulbGlass": dict(color="#ffdca6", rough=.03, transmission=1.0, ior=1.2),
        "Filament": dict(color="#ffc873", rough=.5, emission="#ffb65a", strength=12.0),
        "Stardust": dict(color="#fff1cf", rough=.22, emission="#ffd68a", strength=.45),
    }

    def __init__(self):
        self.cache = {}

    def __getattr__(self, key):
        if key.startswith("_") or key == "cache":
            raise AttributeError(key)
        if key in self.cache:
            return self.cache[key]
        if key in self.WOOD:
            d = dict(self.WOOD[key])
            rough = d.pop("rough")
            m = material(key, rough=rough, image=wood_image("T_" + key, **d))
        elif key == "Linen":
            c, n = weave_images()
            m = material(key, rough=.88, image=c, normal=n, normal_strength=.7)
        elif key in self.SHEET:
            tone, rough, opt = self.SHEET[key]
            opt = dict(opt)
            size, double = opt.pop("size", 512), opt.pop("double", False)
            c, n = paper_images(key, size, size, 800, *self.TONE[tone], **opt)
            m = material(key, rough=rough, image=c, normal=n, normal_strength=.6, double=double)
        elif key == "CutBoard":
            c, n = layered_images()
            m = material(key, rough=.92, image=c, normal=n, normal_strength=.6)
        elif key == "Bamboo":
            m = material(key, rough=.72, image=bamboo_image())
        else:
            d = dict(self.FLAT[key])
            if d.get("mr"):
                d["mr"] = self.cache.setdefault("_brushed", None) or brushed_image()
                self.cache["_brushed"] = d["mr"]
            m = material(key, **d)
        self.cache[key] = m
        return m

    def wrap(self, width, height, ppu, tone, seed, **opt):
        """Plain paper cut to one label's true proportions, so 0..1 UVs never stretch it."""
        w, h = (int(round(x * ppu / 16)) * 16 for x in (width, height))
        c, n = paper_images("Wrap", w, h, ppu, *self.TONE[tone], seed, **opt)
        return material("WrapPaper", rough=.86, image=c, normal=n, normal_strength=.55)


# ---------------------------------------------------------------- outlines --
def direction(t):
    """Plan angle: 0 = front (-Y), +90deg = right (+X), +-180deg = back seam."""
    return np.array((math.sin(t), -math.cos(t)))


def circle(n=48):
    t = -PI + 2 * PI * np.arange(n) / n
    base = np.stack((np.sin(t), -np.cos(t)), 1)
    return lambda a, z: base * a


def polygon(angles, dists, corner, nc=3, nf=2):
    """Convex polygon with rounded corners; starts mid-back so the seam hides.

    `dists(a)` gives each face's distance from the centre, so changing `a`
    offsets every face equally and bevels stay parallel.
    """
    n = len(angles)

    def pts(a, z):
        d = dists(a)
        rc = corner(a) if callable(corner) else corner
        arcs = []
        for k in range(n):
            t0, t1 = angles[k], angles[(k + 1) % n]
            if t1 <= t0:
                t1 += 2 * PI
            h = (t1 - t0) / 2
            n0, n1 = direction(t0), direction(t1)
            p = np.linalg.solve(np.array((n0, n1)), np.array((d[k], d[(k + 1) % n])))
            c = p - direction((t0 + t1) / 2) * rc / math.cos(h)
            arcs.append([c + rc * direction(t0 + (t1 - t0) * i / nc) for i in range(nc + 1)])
        out = []
        for k in range(n):
            start, end = arcs[k - 1][-1], arcs[k][0]
            rng = range(nf // 2, nf) if k == 0 else range(1, nf)
            out += [start + (end - start) * i / nf for i in rng]
            out += arcs[k]
        start, end = arcs[-1][-1], arcs[0][0]
        out += [start + (end - start) * i / nf for i in range(1, nf // 2)]
        return np.array(out)
    return pts


def regular(sides, corner, nc=3, nf=2):
    ang = [-PI + 2 * PI * k / sides for k in range(sides)]
    return polygon(ang, lambda a: [a] * sides, corner, nc, nf)


def rect(ratio_x, ratio_y, corner, nc=3, nf=2):
    """Rounded rectangle: half sizes are a+ratio_x and a+ratio_y."""
    return polygon([-PI, -PI / 2, 0, PI / 2],
                   lambda a: [a + ratio_y, a + ratio_x] * 2, corner, nc, nf)


# ------------------------------------------------------------- mesh makers --
def fil(corners, seg=2):
    """Polyline of (a, z[, fillet_radius]) -> dense profile with round corners."""
    out = []
    for i, c in enumerate(corners):
        p = Vector(c[:2])
        r = c[2] if len(c) > 2 else 0
        if not r or i in (0, len(corners) - 1):
            out.append(tuple(p))
            continue
        d0 = Vector(corners[i - 1][:2]) - p
        d1 = Vector(corners[i + 1][:2]) - p
        ang = d0.angle(d1)
        cut = min(r / math.tan(ang / 2), d0.length * .49, d1.length * .49)
        a, b = p + d0.normalized() * cut, p + d1.normalized() * cut
        for k in range(seg + 1):       # quadratic blend reads as a soft hand-eased edge
            t = k / seg
            out.append(tuple(a * (1 - t) ** 2 + p * 2 * t * (1 - t) + b * t * t))
    return out


def loft(profile, outline, uv="world", scale=1.0, cap0=False, cap1=False):
    """Skin `outline` along `profile` [(a, z)].  Outside surfaces run upward,
    inside surfaces downward; a == 0 closes to a pole."""
    prof = [(max(a, 0), z) for a, z in profile]
    ref = outline(max(a for a, _ in prof), 0)
    n = len(ref)
    seg = np.linalg.norm(np.roll(ref, -1, 0) - ref, axis=1)
    arc = np.concatenate(([0], np.cumsum(seg)))
    if uv == "wrap":
        us = arc / arc[-1]
    elif uv == "metal":
        us = np.arange(n + 1) / n * 2
    else:
        us = arc / scale
    ln = [0.0]
    for (a0, z0), (a1, z1) in zip(prof, prof[1:]):
        ln.append(ln[-1] + math.hypot(a1 - a0, z1 - z0))
    if uv == "wrap":
        z0, z1 = prof[0][1], prof[-1][1]
        vs = [(z - z0) / (z1 - z0) for _, z in prof]
    else:
        vs = [x / (.25 if uv == "metal" else scale) for x in ln]

    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings = []
    for a, z in prof:
        if a < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((p[0], p[1], z)) for p in outline(a, z)])

    def face(vs_, uvs):
        f = bm.faces.new(vs_)
        for lp, c in zip(f.loops, uvs):
            lp[lay].uv = (c[1], c[0]) if uv == "vertical" else c
    for j in range(len(rings) - 1):
        lo, hi = rings[j], rings[j + 1]
        for i in range(n):
            k = (i + 1) % n
            u0, u1, v0, v1 = us[i], us[i + 1], vs[j], vs[j + 1]
            um = (u0 + u1) / 2
            if len(lo) == 1:
                face((lo[0], hi[k], hi[i]), ((um, v0), (u1, v1), (u0, v1)))
            elif len(hi) == 1:
                face((lo[i], lo[k], hi[0]), ((u0, v0), (u1, v0), (um, v1)))
            else:
                face((lo[i], lo[k], hi[k], hi[i]), ((u0, v0), (u1, v0), (u1, v1), (u0, v1)))
    for flag, ring in ((cap0, rings[0][::-1]), (cap1, rings[-1])):
        if flag:
            face(ring, [(v.co.x / scale, v.co.y / scale) for v in ring])
    return finish(bm)


def finish(bm, sharp=56, flat=False):
    bm.normal_update()
    lim = math.radians(sharp)
    for f in bm.faces:
        f.smooth = not flat
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > lim)
    me = bpy.data.meshes.new("part")
    bm.to_mesh(me)
    bm.free()
    return me


def beveled(me, width, segments=2, grain="x", scale=1.0, seed=0):
    """Angle-limited Bevel modifier, baked, then box-projected UVs along the grain."""
    ob = bpy.data.objects.new("tmp", me)
    bpy.context.scene.collection.objects.link(ob)
    if width:
        md = ob.modifiers.new("Bevel", "BEVEL")
        md.width, md.segments = width, segments
        md.limit_method, md.angle_limit = "ANGLE", math.radians(30)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    bm = bmesh.new()
    bm.from_mesh(ev.to_mesh())
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    lay = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    rnd = random.Random(seed)
    ou, ov = rnd.random(), rnd.random()
    g = "xyz".index(grain)
    bm.normal_update()
    for f in bm.faces:
        ax = max(range(3), key=lambda i: abs(f.normal[i]))
        rest = [i for i in range(3) if i != ax]
        ui = g if g in rest else rest[0]
        vi = next(i for i in rest if i != ui)
        for lp in f.loops:
            lp[lay].uv = (lp.vert.co[ui] / scale + ou, lp.vert.co[vi] / scale + ov)
    return finish(bm)


def box(x0, x1, y0, y1, z0, z1, bevel=.006, **kw):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = (x1 if v.co.x > 0 else x0, y1 if v.co.y > 0 else y0, z1 if v.co.z > 0 else z0)
    me = bpy.data.meshes.new("box")
    bm.to_mesh(me)
    bm.free()
    return beveled(me, bevel, **kw)


def slab(pts, z0, z1, bevel, **kw):
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, z0)) for x, y in pts]
    hi = [bm.verts.new((x, y, z1)) for x, y in pts]
    bm.faces.new(lo[::-1])
    bm.faces.new(hi)
    for i in range(len(pts)):
        k = (i + 1) % len(pts)
        bm.faces.new((lo[i], lo[k], hi[k], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("slab")
    bm.to_mesh(me)
    bm.free()
    return beveled(me, bevel, **kw)


def grid_mesh(rows, closed_u, closed_v, caps=False, flat=False):
    """Quads through rows of points; used by tubes and ribbons."""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    m, n = len(vs), len(vs[0])
    for j in range(m if closed_v else m - 1):
        for i in range(n if closed_u else n - 1):
            f = bm.faces.new((vs[j][i], vs[j][(i + 1) % n], vs[(j + 1) % m][(i + 1) % n], vs[(j + 1) % m][i]))
            for lp, c in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                lp[lay].uv = (c[1] / 8, c[0] / 8)
    if caps:
        bm.faces.new(vs[0][::-1])
        bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, flat=flat)


def frames(path, closed=False):
    """Twist-free (point, normal, binormal) along a path."""
    pts = [Vector(p) for p in path]
    n = len(pts)
    tang = []
    for i in range(n):
        a = pts[(i - 1) % n] if closed or i else pts[0]
        b = pts[(i + 1) % n] if closed or i < n - 1 else pts[-1]
        tang.append((b - a).normalized())
    nrm = tang[0].orthogonal().normalized()
    out = []
    for p, t in zip(pts, tang):
        nrm = (nrm - t * nrm.dot(t)).normalized()
        out.append((p, nrm, t.cross(nrm)))
    return out


def tube(path, r, sides=8, closed=False):
    rows = [[p + (nrm * math.cos(2 * PI * k / sides) + bi * math.sin(2 * PI * k / sides)) * r
             for k in range(sides)] for p, nrm, bi in frames(path, closed)]
    return grid_mesh(rows, True, closed, caps=not closed)


def twisted(path, r, turns, strands=3, sides=6):
    """Laid cord: one tube per strand, each of radius r, winding round the path."""
    fr = frames(path)
    lay = r if strands == 2 else r / math.sin(PI / strands)
    out = []
    for s in range(strands):
        ang = [2 * PI * (s / strands + turns * i / (len(fr) - 1)) for i in range(len(fr))]
        out.append(tube([p + (n * math.cos(a) + b * math.sin(a)) * lay for a, (p, n, b) in zip(ang, fr)], r, sides))
    return out


def ball(r, loc, squash=1.0, u=10, v=6):
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(loc) @ Matrix.Diagonal((1, 1, squash, 1)), verts=bm.verts)
    return finish(bm)


def moved(me, loc=(0, 0, 0), rot=(0, 0, 0)):
    from mathutils import Euler
    me.transform(Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4())
    return me


# ----------------------------------------------------------------- assets --
FACETED = {"StardustCore"}      # keep hard facets


class Asset:
    def __init__(self, name):
        self.name, self.parts = name, {}

    def add(self, part, mat, *meshes):
        self.parts.setdefault(part, (mat, []))[1].extend(meshes)

    def build(self):
        objs = []
        for part, (mat, meshes) in self.parts.items():
            bm = bmesh.new()
            for me in meshes:
                bm.from_mesh(me)
                bpy.data.meshes.remove(me)
            for f in bm.faces:
                f.material_index = 0
            me = bpy.data.meshes.new(part)
            bm.to_mesh(me)
            bm.free()
            me.materials.append(mat)
            ob = bpy.data.objects.new(part, me)
            bpy.context.scene.collection.objects.link(ob)
            if ob.name != part or me.name != part:
                raise RuntimeError(f"name collision on {part}")
            if part not in FACETED:
                wn = ob.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
                wn.keep_sharp, wn.weight = True, 60
            objs.append(ob)
        return objs


# ------------------------------------------------- paper-and-card helpers --
def sheet(rows, facing, scale=.64, closed_u=False, closed_v=False):
    """Paper laid over a grid of points.  UVs follow real lengths; `facing(centre)`
    returns the direction the printed side should look, which fixes the winding."""
    P = np.array([[tuple(p) for p in r] for r in rows], float)
    m, n = P.shape[:2]

    def run(axis, closed):
        d = np.linalg.norm(np.roll(P, -1, axis) - P, axis=2).mean(1 - axis)
        return np.concatenate(([0], np.cumsum(d if closed else d[:-1]))) / scale
    vs, us = run(0, closed_v), run(1, closed_u)
    quads = [(j, i) for j in range(m if closed_v else m - 1) for i in range(n if closed_u else n - 1)]
    vote = 0
    for j, i in quads:
        a, b, c, d = P[j, i], P[j, (i + 1) % n], P[(j + 1) % m, (i + 1) % n], P[(j + 1) % m, i]
        vote += np.dot(np.cross(c - a, d - b), facing((a + b + c + d) / 4))
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    vv = [[bm.verts.new(p) for p in r] for r in P]
    for j, i in quads:
        c = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]
        f = bm.faces.new([vv[a % m][b % n] for a, b in (c if vote > 0 else c[::-1])])
        for lp, (a, b) in zip(f.loops, c if vote > 0 else c[::-1]):
            lp[lay].uv = (us[b], vs[a])
    return finish(bm)


def outward(c):
    return np.array((c[0], c[1], 0))


def upward(c):
    return np.array((0, 0, 1.0))


def smooth_path(ctrl, step):
    """Catmull-Rom through the control points, resampled to even spacing."""
    p = np.array(ctrl, float)
    p = np.vstack((2 * p[0] - p[1], p, 2 * p[-1] - p[-2]))
    t = np.linspace(0, 1, 40, endpoint=False)[:, None]
    seg = [.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3)
           for a, b, c, d in zip(p, p[1:], p[2:], p[3:])]
    q = np.vstack(seg + [p[-2:-1]])
    s = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))))
    at = np.linspace(0, s[-1], max(4, int(round(s[-1] / step)) + 1))
    return np.stack([np.interp(at, s, q[:, k]) for k in range(3)], 1), s[-1]


def fuse(ctrl, r=.0062, pitch=.062, seed=0, fray=True):
    """Three-ply twisted fuse (outer radius 2.155 r) with a few loose fibres at the tip."""
    path, length = smooth_path(ctrl, pitch / 9)
    out = twisted(path, r, length / pitch)
    if fray:
        rnd = random.Random(seed)
        tip, d = Vector(path[-1]), Vector(path[-1] - path[-2]).normalized()
        for _ in range(7):
            side = Vector([rnd.uniform(-1, 1) for _ in range(3)]) * .55
            a = tip - d * .006 + side * r
            out.append(tube([a, a + (d + side * .5) * .012, a + (d + side * 1.2) * rnd.uniform(.018, .030)], .0011, 4))
    return out


def ring(r, z, thick, sides=6, n=40, wob=0.0):
    pts = [(*(direction(2 * PI * i / n) * r), z + wob * math.sin(4 * PI * i / n)) for i in range(n)]
    return tube(pts, thick, sides, closed=True)


def lapped(n, step):
    """Circle whose radius creeps up by `step` over one turn: a rolled sheet's lap."""
    base = circle(n)(1, 0)
    creep = (np.arange(n) / (n - 1))[:, None]
    return lambda a, z: base * (a + step * creep * min(1, a / .03))


def pleated(n, depth, seed, folds=(9, 14, 23)):
    """Hand-gathered paper: uneven pleats whose relative depth is depth(z)."""
    rnd = random.Random(seed)
    t = -PI + 2 * PI * np.arange(n) / n
    wave = sum(np.cos(k * t + rnd.uniform(0, 6)) / (1 + .35 * i) for i, k in enumerate(folds)) / 2.2
    base = circle(n)(1, 0)
    return lambda a, z: base * (a * (1 + depth(z) * wave))[:, None]


def uv_scaled(me, su, sv):
    for d in me.uv_layers[0].data:
        d.uv = (d.uv[0] * su, d.uv[1] * sv)
    return me


def hull(points):
    """Counter-clockwise convex hull: the line a taut strip of tape takes."""
    pts = sorted({(round(float(x), 7), round(float(y), 7)) for x, y in points})

    def half(seq):
        h = []
        for p in seq:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(p)
        return h[:-1]
    return np.array(half(pts) + half(pts[::-1]))


# --------------------------------------------------------------- fireworks --
def shell(M):
    """Festival aerial shell: a pasted kraft ball, nothing else."""
    A = Asset("firework_shell")
    R, zc, n = .34, .336, 72
    C = circle(n)
    lat = np.linspace(-PI / 2, PI / 2, 37)
    prof = [(R * math.cos(a), max(zc + R * math.sin(a), 0)) for a in lat]
    prof[0], prof[-1] = (0, 0), (0, zc + R)
    A.add("PaperShell", M.Kraft, loft(prof, C, scale=2 * PI * R / 4))
    # gummed strips pasted pole to pole, each lapping the one before it
    half, reach = .066 / R, math.radians(59)
    rnd = random.Random(4)
    for k in range(8):
        az = PI * (k + .35) / 8
        d, w = np.array((math.cos(az), math.sin(az), 0)), np.array((-math.sin(az), math.cos(az), 0))
        for pole in (1, -1):
            rows, wob = [], [rnd.uniform(0, 6) for _ in range(4)]
            for ph in np.linspace(-reach, reach, 29):
                b = np.clip((1 - abs(ph) / math.radians(53)) / .6, 0, 1)
                off = .0013 * (k + 1) * (.45 + .55 * b * b * (3 - 2 * b))
                e0 = -half * (1 + .05 * math.sin(7 * ph + wob[0]) + .03 * math.sin(19 * ph + wob[1]))
                e1 = half * (1 + .05 * math.sin(6 * ph + wob[2]) + .03 * math.sin(17 * ph + wob[3]))
                row = []
                for be, o in [(e0, -.002), (e0, off)] + [(e0 + (e1 - e0) * q / 4, off) for q in (1, 2, 3)] + [(e1, off), (e1, -.002)]:
                    p = ((d * math.sin(ph) + np.array((0, 0, pole * math.cos(ph)))) * math.cos(be) + w * math.sin(be)) * (R + o)
                    row.append((p[0], p[1], max(p[2] + zc, 0)))
                rows.append(row)
            part = ("TapeStrips", M.Kraft) if k not in (1, 4, 6) else ("TapeStripsPale", M.KraftStrip)
            A.add(*part, sheet(rows, lambda c: c - np.array((0, 0, zc))))
    # equatorial wrap: hugs the middle 60 % of the ball
    H, lift = .6 * R, .0068
    zs = np.linspace(-1, 1, 23) * H
    wrap = [(math.sqrt(R * R - z * z) + lift, zc + z) for z in zs]
    wrap = [(wrap[0][0] - .004, wrap[0][1] - .0012)] + wrap + [(wrap[-1][0] - .004, wrap[-1][1] + .0012)]
    A.add("WrapSurface", M.wrap(2 * PI * R, 2 * H, 520, "Kraft", 5), loft(wrap, C, "wrap"))
    # torn paper collar gathered round the fuse
    Rc = R + .0115

    def cap(a):
        return zc + math.sqrt(Rc * Rc - a * a)
    base, torn = pleated(64, lambda z: .035 + .05 * float(z > cap(.03)), 8), []
    for a in (.092, .0915, .075, .058, .042, .030):
        torn.append((a, cap(a) - (.006 if a == .092 else 0)))
    torn += [(.0235, cap(0) + .012), (.0200, cap(0) + .028), (.0192, cap(0) + .044), (.0225, cap(0) + .056), (.0195, cap(0) + .0555), (.0165, cap(0) + .040)]
    A.add("FuseCollar", M.KraftPale, loft(torn, base, scale=.64))
    for dz in (.026, .0305, .035):
        A.add("Thread", M.Thread, ring(.0212, cap(0) + dz, .0024, wob=.0010))
    zt = cap(0)
    A.add("Fuse", M.Hemp, *fuse([(0, 0, zt), (0, 0, zt + .05), (.012, -.006, zt + .10), (.045, -.018, zt + .145), (.090, -.026, zt + .158)], .0072, .07, 1))
    return A


def rocket(M):
    """Sky rocket: rolled tube, paper cone, long split-bamboo stick."""
    A = Asset("firework_rocket")
    R, z0, z1, C = .105, 1.045, 1.625, circle(52)
    A.add("WrapSurface", M.wrap(2 * PI * R, z1 - z0, 800, "Kraft", 15),
          loft([(R - .0012, z0), (R, z0 + .002), (R, z0 + .2), (R, z1 - .2), (R, z1)], C, "wrap"))
    # rolled cone, a hair proud of the tube, with its glued lap on the front right
    H, rb = .205, R + .0012
    cone = [(R - .002, z1 - .003), (rb, z1 - .003), (rb, z1 + .004)]
    cone += [(rb * (1 - t ** 1.22) + .007 * t, z1 + .004 + (H - .009) * t) for t in np.linspace(.06, 1, 14)]
    cone += [(.0045, z1 + H - .0015), (0, z1 + H)]
    A.add("NoseCone", M.CrimsonPaper, moved(loft(cone, lapped(56, .0022), scale=.64), rot=(0, 0, math.radians(-128))))
    # cardboard choke set up inside the tube
    A.add("Choke", M.CutBoard, loft([(.082, z0 + .032), (.086, z0 + .001), (R - .0012, z0)], C, scale=.3))
    A.add("ClayPlug", M.Clay, loft([(.0, z0 + .030), (.083, z0 + .030)], C, scale=.3))
    A.add("Fuse", M.GreenFuse, *fuse([(0, 0, z0 + .03), (0, -.002, z0 - .02), (.010, -.016, z0 - .075), (.004, -.034, z0 - .130), (-.018, -.040, z0 - .175)], .0056, .05, 2))
    # stick: slim chamfered lath with slightly swollen joints
    sx, a = R + .0095, .011
    prof = [(0, 0), (a - .002, 0), (a, .003)]
    for z in NODES:
        prof += [(a, z - .014), (a + .0011, z - .003), (a + .0005, z), (a + .0011, z + .003), (a, z + .014)]
    prof += [(a, STICK - .003), (a - .002, STICK), (0, STICK)]
    lath = loft(prof, rect(-.004, 0, .0022, 1, 2), "vertical", STICK)
    A.add("BambooStick", M.Bamboo, moved(uv_scaled(lath, 1, 12), (sx, 0, 0)))
    # kraft tape pulled tight over tube and stick together
    corners = [(sx + i * .0072, j * .0112) for i in (-1, 1) for j in (-1, 1)]
    line = hull([tuple(p) for p in circle(64)(R + .0002, 0)] + corners)
    line = np.vstack((line, line[:1]))
    s = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))))
    at = np.linspace(0, s[-1], 97)[:-1]
    line = np.stack([np.interp(at, s, line[:, k]) for k in (0, 1)], 1)
    tan = np.roll(line, -1, 0) - np.roll(line, 1, 0)
    out = np.stack((tan[:, 1], -tan[:, 0]), 1) / np.linalg.norm(tan, axis=1, keepdims=True)
    ang = np.arctan2(line[:, 0], -line[:, 1])
    rnd = random.Random(6)
    for zc, hh, tilt, end in ((z0 + .105, .029, .030, -.85), (z1 - .095, .029, -.024, .35)):
        def strip(idx, d0, d1):
            rows = []
            for i in idx:
                p, o, e = line[i], out[i], [rnd.uniform(-.0008, .0008) for _ in range(2)]
                rows.append([(*(p + o * d), zc + tilt * p[0] + z) for d, z in
                             ((d0, -hh + e[0]), (d1, -hh + e[0]), (d1, 0), (d1, hh + e[1]), (d0, hh + e[1]))])
            return rows
        A.add("PaperTape", M.KraftPale, sheet(strip(range(96), 0, .0015), outward, closed_v=True))
        lap = sorted((i for i in range(96) if end - 1.4 < ang[i] < end), key=lambda i: ang[i])
        A.add("PaperTape", M.KraftPale, sheet(strip(lap, .001, .0030), outward))
    return A


def fountain(M):
    """Cone fountain glued to a square of corrugated board."""
    A = Asset("firework_fountain")
    h, zb = .325, .025
    A.add("BaseBoard", M.Card, box(-h, h, -h, h, 0, .0035, 0, scale=.64), box(-h, h, -h, h, zb - .0035, zb, .0008, scale=.64, seed=2))
    xs = np.linspace(-h + .002, h - .002, 19 * 8 + 1)
    A.add("Fluting", M.CardFlute, sheet([[(x, -h + .0015, z), (x, h - .0015, z)] for x, z in
                                         zip(xs, .0125 + .0088 * np.cos(np.arange(len(xs)) * PI / 4))], upward))
    r0, r1, zt, C = .26, .055, zb + 1.05, circle(64)
    A.add("WrapSurface", M.wrap(2 * PI * .19, zt - zb, 620, "Kraft", 25),
          loft([(r0 + (r1 - r0) * t, zb + (zt - zb) * t) for t in np.linspace(0, 1, 13)], C, "wrap"))
    # gummed tape folded from the cone on to the board
    foot = pleated(64, lambda z: .010 * float(z < zb + .004), 12)
    A.add("BaseTape", M.KraftPale, loft([(.292, zb), (.2915, zb + .0014), (.268, zb + .0022), (.2615, zb + .006), (.2572, zb + .030), (.2535, zb + .0305)], foot, scale=.64))
    # tissue drawn over the mouth, pinched and tied

    def gather(z):
        return float(np.interp(z, (zt - .035, zt, zt + .02, zt + .038, zt + .085), (.012, .035, .11, .16, .34)))
    seal = [(.0640, zt - .0365), (.0632, zt - .036), (.0600, zt - .012), (.0575, zt + .001), (.050, zt + .011), (.034, zt + .021), (.0195, zt + .031),
            (.0155, zt + .039), (.0175, zt + .047), (.026, zt + .060), (.035, zt + .074), (.042, zt + .086)]
    top = loft(seal, pleated(96, gather, 31), scale=.64)
    for v in top.vertices:                         # ragged, softly flopping edge
        k = max(0, (v.co.z - zt - .047) / .039)
        a = math.atan2(v.co.y, v.co.x)
        v.co.z += k * (.010 * math.sin(3 * a + 1) + .006 * math.sin(11 * a) + .004 * math.sin(23 * a + 2))
    A.add("TissueSeal", M.Tissue, top)
    for dz in (.0355, .0395, .0435):
        A.add("Thread", M.Thread, ring(.0190, zt + dz, .0022, wob=.001))
    A.add("Fuse", M.GreenFuse, *fuse([(0, 0, zt + .03), (0, 0, zt + .09), (.008, -.006, zt + .145), (.036, -.016, zt + .19), (.072, -.020, zt + .205)], .0060, .054, 3))
    return A


def grand(M):
    """Multi-shot cake: plain carton, sixteen tubes, torn cover paper, side fuse."""
    A = Asset("firework_grand")
    a, top, floor = .475, .68, .52
    S = rect(0, 0, .010, 3, 4)
    A.add("WrapSurface", M.wrap(8 * a, top, 400, "Kraft", 35),
          loft([(a - .0015, 0), (a, .002), (a, top * .35), (a, top * .7), (a, top - .002), (a - .0015, top)], S, "wrap"))
    A.add("Carton", M.Card, loft([(a - .0015, top), (a - .0135, top), (a - .015, top - .002), (a - .015, floor)], S, scale=.64),
          loft([(a - .015, floor), (a - .0152, floor)], S, scale=.64, cap1=True),
          loft([(0, 0), (a - .0015, 0)], S, scale=.64))
    rnd = random.Random(12)
    ro, ri, pitch, tc = .1115, .0925, .2275, circle(40)
    for i in range(4):
        for j in range(4):
            x, y, zr = (i - 1.5) * pitch, (j - 1.5) * pitch, .634 + rnd.uniform(-.005, .004)
            spot = dict(loc=(x, y, 0), rot=(0, 0, rnd.uniform(0, 6)))
            A.add("LaunchTubes", M.Card, moved(loft([(ro, floor), (ro, zr - .0015)], tc, scale=.64), **spot),
                  moved(loft([(ri, zr - .0015), (ri, floor + .006), (0, floor + .006)], tc, scale=.64), **spot))
            A.add("TubeRims", M.CutBoard, moved(loft([(ro, zr - .0015), (ro - .0015, zr), (ri + .0015, zr), (ri, zr - .0015)], tc, scale=.25), **spot))
    # cover paper, torn open: a creased border still glued inside the carton
    fine = rect(0, 0, .010, 3, 52)
    edge = fine(a - .0145, 0)
    N = len(edge)
    th = np.arange(N) / N * 2 * PI
    waves = [(k, rnd.uniform(.25, 1), rnd.uniform(0, 6)) for k in (3, 5, 8, 13, 21, 34, 55)]
    depth = .100 + sum(.026 * m / (k ** .32) * np.sin(k * th + p) for k, m, p in waves)
    dirs = [(rnd.uniform(0, PI), rnd.uniform(28, 95), rnd.uniform(0, 6)) for _ in range(7)]

    def crease(p):
        return sum(abs(math.sin((p[0] * math.cos(q) + p[1] * math.sin(q)) * f + o)) for q, f, o in dirs) / len(dirs) - .64
    rows = []
    for t in np.linspace(0, 1, 9):
        row = []
        for i in range(N):
            p = edge[i] * (1 - depth[i] * t / (a - .0145))
            z = .669 - .019 * math.sin(t * PI / 2) + .032 * crease(p) * min(1, t * 3) + .012 * max(0, t - .75) * 4 * (.5 + .5 * math.sin(9 * th[i] + 1))
            row.append((p[0], p[1], max(z, .6405)))
        rows.append(row)
    A.add("CoverPaper", M.Tissue, sheet(rows, upward, closed_u=True))
    # safety fuse leaves the front wall, runs round the lower right corner under tape
    r, zf = .0062, .118
    o = r * 2.155
    e = a + o
    A.add("Fuse", M.GreenFuse, *fuse([(.262, -a + .012, .150), (.285, -e, .142), (.330, -e, .126), (.400, -e, zf), (a - .012, -e, zf), (e - .006, -e + .006, zf),
                                      (e, -a + .014, zf), (e, -.405, zf), (e + .012, -.365, .126), (e + .042, -.345, .158), (e + .052, -.365, .200)], r, .056, 4))
    plan = [((x, -a), (0, -1)) for x in np.linspace(.352, a - .010, 12)]
    plan += [((a - .010 + .010 * math.sin(q), -a + .010 - .010 * math.cos(q)), (math.sin(q), -math.cos(q))) for q in np.linspace(0, PI / 2, 7)[1:]]
    plan += [((a, y), (1, 0)) for y in np.linspace(-a + .010, -.415, 7)[1:]]
    rows = []
    for (x, y), (nx, ny) in plan:
        e0, e1 = rnd.uniform(-.0015, .0015), rnd.uniform(-.0015, .0015)
        row = [(x, y, zf - .047 + e0)]
        for s in np.linspace(-1, 1, 19):
            d = .0014 + (2 * o + .0002) * min(1, 1.30 * math.exp(-(s * .046 / .0185) ** 2))
            row.append((x + nx * d, y + ny * d, zf + s * .047 + (e0 if s < 0 else e1)))
        rows.append(row + [(x, y, zf + .047 + e1)])
    A.add("PaperTape", M.KraftPale, sheet(rows, outward))
    return A


def candle(M):
    """Roman candle: one long spiral-wound paper tube."""
    A = Asset("firework_candle")
    R, z0, z1, C = .068, .012, 1.470, circle(44)
    crimp = pleated(66, lambda z: .035 * float(z < .010), 41, (11, 17, 22))
    A.add("BottomPlug", M.Clay, loft([(0, .0), (.050, .0), (.0605, .0025), (.0655, .008), (.0665, .016)], crimp, scale=.3))
    A.add("WrapSurface", M.wrap(2 * PI * R, z1 - z0, 640, "Kraft", 45, spiral=3),
          loft([(R - .0012, z0), (R, z0 + .002)] + [(R, z) for z in np.linspace(.2, 1.3, 5)] + [(R, z1)], C, "wrap"))
    # paper cap: rolled skirt, top folded down in uneven pleats
    skirt = lapped(56, .0016)
    A.add("TopCap", M.TerracottaPaper, moved(loft([(R - .001, 1.448), (R + .0022, 1.448), (R + .0024, 1.500), (R + .0022, 1.538)], skirt, scale=.64), rot=(0, 0, math.radians(-130))))
    fold = pleated(88, lambda z: float(np.interp(z, (1.536, 1.544, 1.553), (.006, .05, .10))), 43, (12, 19, 27))
    A.add("TopCap", M.TerracottaPaper, loft([(R + .0036, 1.536), (R + .0015, 1.5425), (.060, 1.5460), (.042, 1.5475), (.026, 1.5495), (.0175, 1.556), (.0160, 1.570), (.0180, 1.576), (.0145, 1.574)], fold, scale=.64))
    A.add("Fuse", M.GreenFuse, *fuse([(0, 0, 1.545), (0, 0, 1.59), (-.006, -.005, 1.632), (-.028, -.014, 1.668), (-.058, -.018, 1.680)], .0058, .052, 5))
    return A


def sparkler(M):
    """Eight wire sparklers in a flat kraft sleeve."""
    A = Asset("firework_sparkler")
    a, h, thin = .172, .72, -.137
    flat = rect(0, thin, .005, 2, 8)

    def S(k, z):                                   # the filled pouch bellies out a little
        p = flat(k, z).copy()
        p[:, 1] *= 1 + .28 * np.clip(1 - (p[:, 0] / a) ** 2, 0, 1) * (.35 + .65 * math.sin(PI * np.clip(z / h, 0, 1)))
        return p
    A.add("WrapSurface", M.wrap(.86, h, 720, "Kraft", 55, crumple=.35), loft([(a, z) for z in np.linspace(0, h, 13)], S, "wrap"))
    lip = .0028
    A.add("SleeveInner", M.KraftPale, loft([(a, h), (a - lip, h)] + [(a - lip, z) for z in np.linspace(h - .03, .37, 5)], S, scale=.64),
          loft([(a - lip, .37), (a - lip - .0002, .37)], S, scale=.64, cap1=True),
          loft([(a - .0002, 0), (a, 0)], S, scale=.64, cap0=True))
    rnd = random.Random(19)
    for i in range(8):
        s = (i - 3.5) / 3.5
        y = .0135 * (-1) ** i
        foot = Vector((.118 * s, y, .385))
        tip = Vector((.158 * s + rnd.uniform(-.008, .008), y + rnd.uniform(-.008, .008), 1.38 - (0 if i == 3 else rnd.uniform(.012, .062))))
        bow = Vector((rnd.uniform(-.004, .004), rnd.uniform(-.004, .004), 0))

        def span(t0, t1, k):
            return [foot.lerp(tip, t) + bow * math.sin(PI * t) for t in np.linspace(t0, t1, k)]
        A.add("Wire", M.SteelWire, tube(span(0, .42, 8), .0080, 10))
        rows = []
        L = 96
        for q, (p, n, b) in enumerate(frames(span(.40, 1, L))):
            e = min(q, L - 1 - q)                  # dipped ends taper off
            rr = .0168 * (.45, .66, .80, .89, .95, .98, 1)[min(e, 6)]
            rows.append([p + (n * math.cos(t) + b * math.sin(t)) * rr * rnd.uniform(.89, 1.08) for t in [2 * PI * k / 9 for k in range(9)]])
        A.add(*(("CoatingChampagne", M.CoatChampagne) if i % 3 == 1 else ("CoatingGrey", M.CoatGrey)), uv_scaled(grid_mesh(rows, True, False, caps=True), .5, 1))
    return A


def mortar(M):
    """Beach mortar: HDPE tube bracketed to a raw pine base."""
    A = Asset("launch_mortar")
    C, w, zb, H = circle(72), .41, .05, 1.15
    for k in range(4):
        y0 = -w + k * w / 2
        A.add("PineBase", M.Pine, box(-w, w, y0 + (.0015 if k else 0), y0 + w / 2 - (.0015 if k < 3 else 0), 0, zb, .005, seed=k + 3, scale=.9))
    A.add("MortarTube", M.HDPE,
          loft(fil([(.272, zb), (.280, zb, .004), (.280, .5), (.280, H, .008), (.240, H, .008), (.240, .6), (.240, zb + .02)], 3), C, scale=2 * PI * .28 / 3))
    A.add("BoreFloor", M.Card, loft([(.2405, zb + .021), (0, zb + .021)], C, scale=.64))
    hexa = regular(6, .0008, 1, 2)
    for k in range(4):
        spin = (0, 0, PI / 4 + k * PI / 2)
        for bx in (box(.2805, .2855, -.030, .030, zb, zb + .135, .0015), box(.2805, .385, -.030, .030, zb, zb + .005, .0015)):
            A.add("Brackets", M.Galvanised, moved(bx, rot=spin))
        for z in (zb + .060, zb + .108):
            head = loft([(.0085, 0), (.0085, .0065), (.0070, .0080), (0, .0082)], hexa, scale=.2)
            A.add("Bolts", M.SteelWire, moved(moved(head, (.2855, 0, z), (0, PI / 2, 0)), rot=spin))
        for x in (.325, .362):
            washer = loft([(.0135, 0), (.0135, .0018), (.0085, .0018), (.0085, .0085), (.0070, .0100), (0, .0102)], hexa, scale=.2)
            A.add("Bolts", M.SteelWire, moved(moved(washer, (x, 0, zb + .005)), rot=spin))
    return A


def spool(A, M, x, y, z, s, thread, name):
    c = circle(20)
    for za in (0, .150):
        A.add("Birch", M.Birch, moved(loft([(r * s, h * s) for r, h in fil(
            [(0, za), (.060, za, .004), (.066, za + .006, .004), (.066, za + .018, .004), (.060, za + .024, .004), (0, za + .024)], 1)],
            c, scale=.4), (x, y, z)))
    prof = [(.030 * s, .022 * s)]
    for i in range(12):
        zc = .026 + (i + .5) * .0102
        prof += [((.050 + .003 * math.sin(PI * k / 3)) * s, (zc + (k / 3 - .5) * .0102) * s) for k in range(1, 3)]
    prof.append((.030 * s, .152 * s))
    A.add(name, thread, moved(loft(prof, circle(20), "metal"), (x, y, z)))
    A.add("SpoolBore", M.Ink, moved(loft([(.016 * s, .1742 * s), (.0, .1744 * s)], circle(12), "metal"), (x, y, z)))


def bench(M):
    A = Asset("workshop_bench")
    W, D, T = 2.3, 1.05, .12
    G = 1.0                                       # world size of one oak tile
    # ---- tabletop: five planks between breadboard ends, top exactly at 0
    e, pw = .17, 2 * D / 5
    for i in range(5):
        A.add("Tabletop", M.Oak, box(-W + e, W - e, -D + i * pw, -D + (i + 1) * pw, -T, 0, .011, grain="x", scale=G, seed=i))
    for k, s in enumerate((-1, 1)):
        x0, x1 = sorted((s * W, s * (W - e)))
        A.add("Tabletop", M.Oak, box(x0, x1, -D, D, -T, 0, .009, grain="y", scale=G, seed=20 + k))
    # ---- apron with three recessed drawers
    fy, zt, zb = -.93, -T, -.50
    A.add("Frame", M.Oak,
          box(-2.0, 2.0, fy, fy + .05, zt - .045, zt, .004, scale=G, seed=30),
          box(-2.0, 2.0, fy, fy + .05, zb, zb + .05, .006, scale=G, seed=31),
          box(-2.0, 2.0, .86, .91, zb, zt, .006, scale=G, seed=32))
    for s in (-1, 1):
        A.add("Frame", M.Oak, box(s * 1.98 - .025, s * 1.98 + .025, -.85, .86, zb, zt, .006, grain="y", scale=G, seed=33 + s))
    A.add("DrawerGap", M.Ink, box(-1.95, 1.95, fy + .046, fy + .07, zb + .02, zt - .02, 0))
    edges = [-1.90, -.645, .645, 1.90]
    for i, x in enumerate(edges[1:3]):
        A.add("Frame", M.Oak, box(x - .035, x + .035, fy, fy + .05, zb + .045, zt - .04, .004, grain="z", scale=G, seed=40 + i))
    for i in range(3):
        x0 = edges[i] + (.041 if i else .006)
        x1 = edges[i + 1] - (.041 if i < 2 else .006)
        z0, z1 = zb + .056, zt - .051
        A.add("Drawers", M.Walnut, box(x0, x1, fy + .014, fy + .05, z0, z1, .007, segments=3, scale=.8, seed=50 + i))
        xm, zm = (x0 + x1) / 2, (z0 + z1) / 2
        for px in ((xm - .30, xm + .30) if i == 1 else (xm,)):
            knob = fil([(.034, 0), (.034, .006, .002), (.014, .010, .004), (.012, .026, .008), (.029, .040, .008), (.029, .050, .008), (0, .056)])
            A.add("BenchBrass", M.Brass, moved(loft(knob, circle(20), "metal"), (px, fy + .014, zm), (PI / 2, 0, 0)))
    # ---- tapered legs with brass sabots, slatted lower shelf
    for sx in (-1, 1):
        for sy in (-1, 1):
            lx, ly = sx * 1.99, sy * .87
            A.add("Frame", M.Oak, moved(loft(fil([(.050, -1.90), (.080, -.62, .1), (.080, zt)]), rect(0, 0, .014, 3, 2), "vertical", G), (lx, ly, 0)))
            A.add("BenchBrass", M.Brass, moved(loft(fil([(.044, -2.0), (.049, -2.0, .003), (.054, -1.88, .003), (.048, -1.876)]),
                                                    rect(0, 0, .014, 3, 2), "metal", cap0=True), (lx, ly, 0)))
        A.add("Frame", M.Oak, box(sx * 1.99 - .03, sx * 1.99 + .03, -.82, .82, -1.60, -1.52, .008, grain="y", scale=G, seed=60 + sx))
    for i in range(6):
        yc = -.68 + i * .272
        A.add("Frame", M.Oak, box(-2.02, 2.02, yc - .115, yc + .115, -1.52, -1.485, .006, scale=G, seed=70 + i))
    # ---- crafting mat: linen field, stitched leather border, brass corner tacks
    hx, hy, bw = .95, .575, .062
    R = rect(hx - hy, 0, .045, 5, 2)
    A.add("MatLinen", M.Linen, loft([(hy - .02, 0), (hy - .02, .004)], rect(hx - hy, 0, .03, 4, 2), scale=.34, cap1=True))
    A.add("MatLeather", M.Leather, loft(fil([(hy, 0), (hy, .0065, .003), (hy - bw, .0065, .002), (hy - bw, .0035)]), R, scale=.3))
    for off in (.012,):
        ring = R(hy - off, 0)
        nxt = np.vstack((ring, ring[:1]))
        cum = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(nxt, axis=0), axis=1))))
        n = int(cum[-1] / .034)
        bm = bmesh.new()
        bm.loops.layers.uv.new("UVMap")
        for i in range(n):
            s = cum[-1] * i / n
            p = np.array([np.interp(s, cum, nxt[:, j]) for j in (0, 1)])
            q = np.array([np.interp(min(s + .002, cum[-1]), cum, nxt[:, j]) for j in (0, 1)])
            d = (q - p) / max(np.linalg.norm(q - p), 1e-9)
            m = np.array((d[1], -d[0]))
            b = [bm.verts.new((*(p + d * u + m * v), z)) for u, v, z in
                 ((-.010, 0, .0060), (0, -.0024, .0062), (.010, 0, .0060), (0, .0024, .0062), (-.005, 0, .0084), (.005, 0, .0084))]
            for f in ((0, 4, 1), (1, 4, 5), (1, 5, 2), (2, 5, 3), (3, 5, 4), (3, 4, 0)):
                bm.faces.new([b[k] for k in f])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            if f.normal.z < 0:
                f.normal_flip()
        A.add("MatStitch", M.Stitch, finish(bm, 80))
    for sx in (-1, 1):
        for sy in (-1, 1):
            A.add("BenchBrass", M.Brass, moved(loft(fil([(.017, .006), (.017, .009, .002), (.010, .0135, .004), (0, .0145)]), circle(20), "metal"),
                                               (sx * (hx - .036), sy * (hy - .036), 0)))
    # ---- back atelier shelf (Blender +y == glTF -Z)
    y0, y1, sh, top = 1.06, 1.35, .80, 1.56
    for sx in (-1, 1):
        side = [(y1, -T), (y1, top)] + [(y0 + .09 - .09 * math.sin(a), top - .16 + .16 * math.cos(a)) for a in np.linspace(0, PI / 2, 7)] + [(y0, -T)]
        me = slab(side, -.024, .024, .005, grain="y", scale=G, seed=80 + sx)     # drawn in (depth, height)
        me.transform(Matrix(((0, 0, 1, sx * 2.02), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
        A.add("Shelf", M.Oak, me)
    A.add("Shelf", M.Oak,
          box(-2.0, 2.0, y0 + .015, y1 - .02, sh - .045, sh, .008, segments=3, scale=G, seed=90),
          box(-2.0, 2.0, y0 + .055, y1 - .02, top - .075, top - .035, .008, segments=3, scale=G, seed=91),
          box(-2.0, 2.0, y1 - .055, y1 - .02, sh - .125, sh - .04, .006, scale=G, seed=92))
    n = 20
    for i in range(n):
        x = -1.995 + 3.99 * i / n
        A.add("BackPanel", M.DarkOak, box(x, x + 3.99 / n, y1 - .022, y1 - .002, -T, top - .05, .005, grain="z", scale=.8, seed=100 + i))
    rail = y0 + .035
    A.add("BenchBrass", M.Brass, tube([(-1.99, rail, sh + .055), (1.99, rail, sh + .055)], .0065, 10))
    for i in range(7):
        A.add("BenchBrass", M.Brass, moved(loft(fil([(.013, 0), (.013, .005, .002), (.005, .012, .003), (.005, .048), (.010, .055, .005), (.005, .064), (0, .066)], 1),
                                                circle(10), "metal"), (-1.86 + i * .62, rail, sh)))
    # caddy of paper rolls, right
    cx, cy = 1.36, 1.205
    K = rect(.235, 0, .018, 3, 2)
    A.add("Birch", M.Birch, moved(loft(fil([(.080, 0), (.088, 0, .004), (.092, .19), (.078, .19), (.078, .03)]), K, scale=.6), (cx, cy, sh)))
    A.add("BenchBrass", M.Brass, moved(loft(fil([(.088, .176), (.0955, .176, .003), (.0965, .197, .003), (.077, .197, .003), (.0765, .176)]), K, "metal"), (cx, cy, sh)))
    A.add("SpoolBore", M.Ink, moved(loft([(.079, .029), (.079, .030)], K, cap1=True), (cx, cy, sh)))
    rolls = [(-.255, .02, .50, "Crimson"), (-.155, -.022, .43, "Cream"), (-.055, .022, .56, "Navy"),
             (.050, -.018, .47, "Sage"), (.150, .020, .53, "Cream"), (.252, -.012, .45, "Crimson")]
    for i, (rx, ry, h, col) in enumerate(rolls):
        r = .041 + .004 * (i % 2)
        prof = fil([(r, .0), (r, h, .003), (r - .007, h, .002), (r - .012, h - .10)], 2)
        spiral = [(rr * math.cos(t), rr * math.sin(t), h - .004) for t in np.linspace(0, 4 * PI, 36) for rr in (r - .009 - .0011 * t,)]
        lean = (.035 * (-1) ** i, .05 * math.sin(i * 2.1), 0)
        A.add("Roll" + col, getattr(M, col), moved(loft(prof, circle(28), scale=.3), (cx + rx, cy + ry, sh + .035), lean),
              moved(tube(spiral, .0016, 4), (cx + rx, cy + ry, sh + .035), lean))
        A.add("BenchBrass", M.Brass, moved(loft(fil([(r, h * .66), (r + .0015, h * .66, .001), (r + .0015, h * .66 + .018, .001), (r, h * .66 + .018)], 2),
                                                circle(28), "metal"), (cx + rx, cy + ry, sh + .035), lean))
    # shelf left: gift boxes and spools
    for bx, bz, w, d, h, col in ((-1.45, sh, .20, .095, .13, "Navy"), (-1.47, sh + .13, .15, .08, .095, "Cream")):
        A.add("Roll" + col, getattr(M, col), box(bx - w, bx + w, cy - d, cy + d, bz, bz + h * .66, .004),
              box(bx - w - .004, bx + w + .004, cy - d - .004, cy + d + .004, bz + h * .62, bz + h, .005))
        A.add("BenchBrass", M.Brass, box(bx - .014, bx + .014, cy - d - .0062, cy + d + .0062, bz + .001, bz + h + .0022, .0015))
    spool(A, M, -1.03, cy, sh, 1.0, M.Crimson, "RollCrimson")
    spool(A, M, -.86, cy + .01, sh, .82, M.Sage, "RollSage")
    # bench props, along the back edge
    spool(A, M, -1.05, .74, 0, 1.35, M.Crimson, "RollCrimson")
    spool(A, M, -.83, .82, 0, 1.0, M.Navy, "RollNavy")
    for s in (-1, 1):
        blade = [(-.035, -.011 * s), (.045, -.013 * s), (.235, .003 * s), (.246, .009 * s), (.232, .011 * s), (.02, .012 * s), (-.035, .010 * s)]
        parts = [slab(blade, .006 if s > 0 else .0115, .0115 if s > 0 else .017, .0016)]
        parts.append(tube([(-.028, 0, .0115), (-.060, .010 * s, .0115), (-.092, .022 * s, .0115), (-.118, .034 * s, .0115)], .0075, 10))
        parts.append(tube([(-.165 + .054 * math.cos(t), .046 * s + .034 * math.sin(t) - .010 * s * math.cos(t), .0115)
                           for t in np.linspace(0, 2 * PI, 28, endpoint=False)], .0085, 10, closed=True))
        for p in parts:
            moved(p, (0, 0, 0), (0, 0, s * .15))
            moved(p, (.98, .74, 0), (0, 0, math.radians(196)))
            A.add("BenchBrass", M.Brass, p)
    A.add("BenchBrass", M.Brass, moved(loft(fil([(.011, .016), (.011, .020, .002), (0, .0215)]), circle(16), "metal"), (.98, .74, 0)))
    return A


def lamp(M):
    A = Asset("pendant_lamp")
    C = circle(60)
    R, H = .42, .40

    def dome(k, r=R, h=H):                         # full shoulder easing into a slim neck
        t = k * PI / 2
        return (.052 + (r - .052) * math.cos(t) ** .82, h * math.sin(t) ** 1.12)
    prof = [dome(i / 20) for i in range(20)] + [(.052, H)]
    A.add("LampShade", M.Charcoal, loft([(a, max(z, .004)) for a, z in prof], C, "metal"))
    inner = [dome(i / 16, R - .010, H - .010) for i in range(16)] + [(.050, H - .010)]
    A.add("LampInterior", M.Enamel, loft([(a, max(z, .004)) for a, z in inner][::-1], C, "metal"))
    A.add("Brass", M.Brass,
          loft(fil([(R - .012, .010), (R - .011, 0, .003), (R + .001, 0, .004), (R + .003, .014, .003), (R - .004, .017)]), C, "metal"),
          loft(fil([(.050, .386), (.074, .386, .003), (.076, .400, .003), (.060, .408, .004), (.052, .430, .008), (.052, .474, .004),
                    (.044, .482, .003), (.044, .492, .003), (.030, .512, .010), (.016, .550, .004), (.008, .550)]), circle(40), "metal"),
          loft(fil([(.022, .185), (.034, .185, .003), (.036, .196, .003), (.036, .262, .004), (.028, .270, .003), (.014, .275), (.014, .395)]), circle(32), "metal"))
    bulb = fil([(0, .018), (.030, .018, .02), (.064, .062, .035), (.056, .120, .03), (.030, .160, .02), (.027, .192)], 6)
    A.add("BulbGlass", M.BulbGlass, loft(bulb, circle(32), "metal"))
    pts = []
    for i in range(72):                            # squirrel-cage filament
        t = 2 * PI * i / 72
        r = .030 + .006 * math.cos(6 * t)
        pts.append((r * math.sin(t), -r * math.cos(t), .100 + .042 * math.cos(6 * t)))
    A.add("LampBulb", M.Filament, tube(pts, .0032, 6, closed=True),
          tube([(0, 0, .195), (0, 0, .15), (.008, 0, .142), (.024, 0, .142)], .002, 5))
    for k in range(3):
        cord = [(.0062 * math.cos(z * 46 + k * 2 * PI / 3), .0062 * math.sin(z * 46 + k * 2 * PI / 3), z) for z in np.linspace(.545, 1.7982, 72)]
        A.add("Cord", M.Cord, tube(cord, .0068, 5))
    return A


def jar(M):
    A = Asset("material_jar")
    P = regular(10, lambda a: .20 * a, 3, 2)
    Cn = circle(len(P(1, 0)))

    def shape(a, z):                               # soft facets that melt into a round shoulder
        k = np.clip((z - .185) / .035, 0, 1)
        k = k * k * (3 - 2 * k)
        return P(a, z) * (1 - k) + Cn(a, z) * k
    A.add("JarGlass", M.Glass, loft(
        fil([(.060, .005), (.070, 0, .004), (.0905, 0, .013), (.0905, .192, .03), (.060, .226, .016), (.056, .240, .006), (.056, .262, .004),
             (.050, .262, .002), (.050, .230, .012), (.0845, .188, .03), (.0845, .012, .012), (.04, .012)], 3), shape, "world", .4, cap0=True, cap1=True))
    A.add("JarBrass", M.Brass, loft(fil([(.0565, .232), (.0635, .232, .003), (.0655, .238, .002), (.0655, .250, .003), (.062, .256, .002), (.0565, .256)]),
                                    circle(48), "metal"))
    A.add("JarCork", M.Cork, loft(fil([(0, .236), (.0465, .236, .004), (.0495, .262), (.0555, .266, .003), (.0585, .312, .007), (0, .320)], 3), circle(40), scale=.2))
    # inner stardust: faceted mound, crystal cluster, loose sparkles
    rnd = random.Random(7)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings = []
    for r, z in ((.076, .0145), (.078, .030), (.064, .048), (.042, .061), (.020, .068)):
        rings.append([bm.verts.new((r * (1 + rnd.uniform(-.07, .02)) * math.cos(a), r * (1 + rnd.uniform(-.07, .02)) * math.sin(a), z + rnd.uniform(-.004, .005) * (z > .02)))
                      for a in [2 * PI * (i + .5 * (len(rings) % 2)) / 16 for i in range(16)]])
    for lo, hi in zip(rings, rings[1:]):
        for i in range(16):
            k = (i + 1) % 16
            bm.faces.new((lo[i], lo[k], hi[i]))
            bm.faces.new((lo[k], hi[k], hi[i]))
    bm.faces.new(rings[-1])
    bm.faces.new(rings[0][::-1])

    def crystal(base, axis, r, h):
        q = Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized())
        ringv = [[bm.verts.new(Vector(base) + q @ Vector((rr * math.cos(PI / 3 * i), rr * math.sin(PI / 3 * i), z))) for i in range(6)]
                 for rr, z in ((r * .82, 0), (r, h * .70))]
        tip = bm.verts.new(Vector(base) + q @ Vector((r * .15, 0, h)))
        for i in range(6):
            k = (i + 1) % 6
            bm.faces.new((ringv[0][i], ringv[0][k], ringv[1][k], ringv[1][i]))
            bm.faces.new((ringv[1][i], ringv[1][k], tip))
    crystal((0, 0, .045), (.06, .05, 1), .0175, .128)
    for i in range(7):
        a = 2 * PI * i / 7 + .3
        crystal((.024 * math.cos(a), .024 * math.sin(a), .042), (.42 * math.cos(a), .42 * math.sin(a), 1), rnd.uniform(.009, .0125), rnd.uniform(.060, .098))
    for i in range(22):
        a, r = rnd.uniform(0, 2 * PI), .070 * math.sqrt(rnd.uniform(.25, .95))
        z = .068 - .034 * (r / .070) ** 2.2
        g = bmesh.ops.create_uvsphere(bm, u_segments=4, v_segments=2, radius=rnd.uniform(.0045, .0075))
        bmesh.ops.scale(bm, vec=(1, 1, 1.4), verts=g["verts"])
        bmesh.ops.translate(bm, vec=(r * math.cos(a), r * math.sin(a), z), verts=g["verts"])
    for f in bm.faces:
        for lp in f.loops:
            lp[lay].uv = (lp.vert.co.x * 5 + .5, lp.vert.co.z * 5)
    A.add("StardustCore", M.Stardust, finish(bm, flat=True))
    return A


# ------------------------------------------------------ export and checking --
def read_glb(path):
    """Minimal GLB reader: name -> dict(pos, uv, tris, nprims) in glTF space."""
    raw = open(path, "rb").read()
    jl = struct.unpack_from("<I", raw, 12)[0]
    g = json.loads(raw[20:20 + jl])
    blob = raw[28 + jl:]

    def acc(i):
        a = g["accessors"][i]
        bv = g["bufferViews"][a["bufferView"]]
        dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}[a["componentType"]]
        w = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        return np.frombuffer(blob, dt, a["count"] * w, bv.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, w)
    res = {}
    for nd in g["nodes"]:
        if "mesh" not in nd:
            continue
        for key in ("translation", "rotation", "scale", "matrix"):
            assert key not in nd, f"{nd['name']} has an unapplied {key}"
        prims = g["meshes"][nd["mesh"]]["primitives"]
        p = prims[0]
        res[nd["name"]] = dict(nprims=len(prims), pos=acc(p["attributes"]["POSITION"]),
                               uv=acc(p["attributes"]["TEXCOORD_0"]) if "TEXCOORD_0" in p["attributes"] else None,
                               tris=acc(p["indices"]).reshape(-1, 3))
    return res


def check_wrap(w):
    """u=0.5 on +Z reading left-to-right, no seam in front, v spans bottom-to-top."""
    pos, uv, tri = w["pos"], w["uv"], w["tris"]
    assert w["nprims"] == 1, "WrapSurface must be a single primitive"
    assert np.allclose(uv.min(0), 0, atol=1e-4) and np.allclose(uv.max(0), 1, atol=1e-4), (uv.min(0), uv.max(0))
    front = (pos[:, 2] > 0) & (np.abs(pos[:, 0]) < 1e-5)
    assert front.any() and np.allclose(uv[front, 0], .5, atol=1e-4), "front is not u=0.5"
    assert (np.ptp(uv[tri][:, :, 0], axis=1) < .2).all(), "a triangle spans the seam"
    near = (pos[:, 2] > 0) & (np.abs(uv[:, 0] - .5) < .2)
    side = near & (np.abs(pos[:, 0]) > 1e-5)
    assert (np.sign(pos[side, 0]) == np.sign(uv[side, 0] - .5)).all(), "label would be mirrored"
    y = pos[:, 1]
    # glTF stores v top-down, so Blender's bottom-to-top v is 1 - stored
    assert np.allclose(1 - uv[:, 1], (y - y.min()) / np.ptp(y), atol=1e-3), "v is not linear bottom-to-top"
    e1, e2 = pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]]
    assert (np.linalg.norm(np.cross(e1, e2), axis=1) > 1e-12).all(), "degenerate triangles"
    return y.min(), y.max()


# expected glTF bounds: (min y, max y, max width in x, required mesh, max KB)
SPEC = {
    "firework_rocket": (0, 1.83, .26, "WrapSurface", 700),
    "firework_fountain": (0, 1.305, .66, "WrapSurface", 1000),
    "firework_grand": (0, .68, 1.04, "WrapSurface", 1300),
    "firework_shell": (0, .86, .70, "WrapSurface", 900),
    "firework_candle": (0, 1.70, .19, "WrapSurface", 700),
    "firework_sparkler": (0, 1.38, .37, "WrapSurface", 900),
    "launch_mortar": (0, 1.15, .82, "MortarTube", 900),
    "workshop_bench": (None, None, 4.7, "Tabletop", None),
    "pendant_lamp": (0, 1.80, .90, "LampBulb", None),
    "material_jar": (0, .32, .195, "StardustCore", None),
}
BUILDERS = dict(rocket=rocket, fountain=fountain, grand=grand, shell=shell, candle=candle, sparkler=sparkler, mortar=mortar,
                bench=bench, lamp=lamp, jar=jar)


def export(fn):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    asset = fn(Mats())
    for o in asset.build():
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, asset.name + ".glb"), export_format="GLB", use_selection=True, export_apply=True,
        export_yup=True, export_image_format="JPEG", export_jpeg_quality=82, export_animations=False, export_skins=False,
        export_morph=False, export_cameras=False, export_lights=False)


def check(name):
    """Validate one exported GLB against SPEC; returns its size in bytes."""
    path = os.path.join(OUT, name + ".glb")
    got = read_glb(path)
    ymin, ymax, wmax, need, kb = SPEC[name]
    lo = np.min([m["pos"].min(0) for m in got.values()], 0)
    hi = np.max([m["pos"].max(0) for m in got.values()], 0)
    size = os.path.getsize(path)
    tris = sum(len(m["tris"]) for m in got.values())
    print(f"\n[{name}] {size / 1024:.0f} KB, {tris} tris, {len(got)} meshes: {', '.join(got)}")
    print(f"  bounds  x {lo[0]:.3f}..{hi[0]:.3f}  y {lo[1]:.4f}..{hi[1]:.4f}  z {lo[2]:.3f}..{hi[2]:.3f}")
    assert need in got, f"{need} missing from {name}"
    assert all(m["uv"] is not None for m in got.values()), "mesh without UVs"
    assert hi[0] - lo[0] <= wmax + 1e-4, "too wide"
    assert kb is None or size <= kb * 1024, f"over {kb} KB"
    if ymin is not None:
        assert abs(lo[1] - ymin) < 2e-3 and abs(hi[1] - ymax) < .02, "height off spec"
    if need == "WrapSurface":
        a, b = check_wrap(got["WrapSurface"])
        print(f"  WrapSurface OK  y {a:.3f}..{b:.3f}, front u=0.5, seam at back")
    elif need == "Tabletop":
        t = got["Tabletop"]["pos"]
        print("  Tabletop min/max", t.min(0).round(4), t.max(0).round(4))
        assert abs(t[:, 1].max()) < 1e-6 and np.allclose(np.ptp(t, 0), (4.6, .12, 2.1), atol=1e-4)
    else:
        assert got[need]["nprims"] == 1
        print(f"  {need} OK")
    return size


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(BUILDERS)
    unknown = set(args) - set(BUILDERS) - {"check"}
    assert not unknown, f"unknown target {sorted(unknown)}; choose from {', '.join(BUILDERS)}, check"
    os.makedirs(OUT, exist_ok=True)
    for key in args:
        if key != "check":
            export(BUILDERS[key])
    total = sum(check(name) for name in SPEC)
    print(f"\nTOTAL {total / 1024:.0f} KB of {BUDGET / 1024:.0f} KB, all {len(SPEC)} GLBs pass")
    assert total < BUDGET


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)               # Blender otherwise exits 0 on script errors
