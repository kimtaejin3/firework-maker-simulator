"""Cycles studio previews of the exported GLBs (not of the build scene).

    blender -b --factory-startup -P blender/render_previews.py [-- fireworks_real|workshop]

Debian's Blender ships without OpenImageDenoise; when that is the one running, the
script hands over to $OIDN_BLENDER (default ~/opt/blender/blender) if it exists.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(os.path.dirname(HERE), "public", "models")
RENDERS = os.path.join(HERE, "renders")
FALLBACK_SAMPLES = int(os.environ.get("PREVIEW_SAMPLES", 768))
OIDN_BLENDER = os.environ.get("OIDN_BLENDER", os.path.expanduser("~/opt/blender/blender"))


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)


# ------------------------------------------------------------------- scene --
def bsdf_of(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def put(b, value, *names):
    for n in names:
        if n in b.inputs:
            b.inputs[n].default_value = value
            return


def load(name, loc=(0, 0, 0), yaw=0.0):
    """Import a GLB; returns {base mesh name: object}, all under one empty."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, name + ".glb"))
    root = bpy.data.objects.new(name + "_root", None)
    bpy.context.scene.collection.objects.link(root)
    out = {}
    for o in set(bpy.data.objects) - before - {root}:
        if o.parent is None:
            o.parent = root
        out[o.name.split(".")[0]] = o
    root.location, root.rotation_euler = loc, (0, 0, yaw)
    return out


def simple(name, color, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    put(bsdf_of(m), (*lin(color), 1), "Base Color")
    put(bsdf_of(m), rough, "Roughness")
    return m


def area(loc, target, size, power, color, size_y=None):
    l = bpy.data.lights.new("Area", "AREA")
    l.energy, l.color, l.size = power, lin(color), size
    if size_y:
        l.shape, l.size_y = "RECTANGLE", size_y
    o = bpy.data.objects.new("Area", l)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


def camera(loc, target, lens, fstop=None):
    c = bpy.data.cameras.new("Cam")
    c.lens = lens
    o = bpy.data.objects.new("Cam", c)
    o.location = loc
    v = Vector(target) - Vector(loc)
    o.rotation_euler = v.to_track_quat("-Z", "Y").to_euler()
    if fstop:
        c.dof.use_dof, c.dof.focus_distance, c.dof.aperture_fstop = True, v.length, fstop
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o


def cyclorama(color, floor=0.0, back=2.6, radius=1.6):
    pts = [(-9, floor), (back - radius, floor)]
    pts += [(back - radius + radius * math.sin(a), floor + radius - radius * math.cos(a)) for a in np.linspace(.08, math.pi / 2, 20)]
    pts += [(back, floor + 9)]
    v = [(x, y, z) for y, z in pts for x in (-14, 14)]
    f = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(pts) - 1)]
    me = bpy.data.meshes.new("Cyc")
    me.from_pydata(v, [], f)
    me.shade_smooth()
    me.materials.append(simple("Cyc", color, .9))
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("Cyc", me))


def setup(world, strength, exposure, size=(900, 600), samples=32):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    try:
        s.cycles.denoiser = "OPENIMAGEDENOISE"
        s.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        s.cycles.use_denoising, s.cycles.samples = True, samples
    except TypeError:
        # Distro builds (e.g. Debian's) ship without OIDN: trade time for samples.
        s.cycles.use_denoising, s.cycles.samples = False, FALLBACK_SAMPLES
        s.cycles.use_adaptive_sampling, s.cycles.adaptive_threshold = True, .008
        print(f"OpenImageDenoise not in this Blender build; using {FALLBACK_SAMPLES} samples")
    s.cycles.max_bounces, s.cycles.transmission_bounces = 12, 10
    s.cycles.sample_clamp_indirect = 2.5
    s.cycles.caustics_refractive = s.cycles.caustics_reflective = False
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = *size, 100
    s.render.image_settings.file_format = "PNG"
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    s.view_settings.exposure = exposure
    w = bpy.data.worlds.new("World")
    s.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (*lin(world), 1), strength


def render(name):
    os.makedirs(RENDERS, exist_ok=True)
    path = os.path.join(RENDERS, name)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"rendered {path} ({os.path.getsize(path) / 1024:.0f} KB)")


def fireworks_real():
    """Every firework plus the mortar, exactly as exported: plain unprinted paper."""
    setup("#fff6ee", .36, .35, (1280, 620), 24)
    bpy.context.scene.view_settings.look = "AgX - Base Contrast"          # keep kraft from going orange
    cyclorama("#d3cabd", back=4.2)
    lineup = [("firework_rocket", .25, 0), ("firework_fountain", .66, -10), ("firework_shell", .70, 0), ("firework_grand", 1.22, -20),
              ("launch_mortar", .96, -12), ("firework_candle", .16, 0), ("firework_sparkler", .37, -8)]
    gap = .20
    x = -(sum(w for _, w, _ in lineup) + gap * (len(lineup) - 1)) / 2
    for name, w, yaw in lineup:
        load(name, (x + w / 2, 0, 0), math.radians(yaw))
        x += w + gap
    area((-4.8, -4.6, 5.2), (0, 0, .6), 2.2, 520, "#ffeeda")              # key
    area((5.6, -4.8, 3.0), (.4, 0, .7), 3.6, 150, "#f3f1ff")              # fill
    area((1.6, 2.6, 4.4), (0, 0, .8), 2.0, 230, "#ffe6c8", 5.0)           # rim
    camera((0, -11.4, 3.7), (0, 0, .74), 72)
    render("preview_fireworks_real.png")


JEWELS = ["#ff4d6d", "#ffb52e", "#3ddc97", "#38a8ff", "#a06bff", "#ff8a3d"]


def workshop():
    setup("#ffe4c8", .22, .4)
    load("workshop_bench")
    wall = bpy.data.meshes.new("Wall")
    wall.from_pydata([(-9, 1.42, -2), (9, 1.42, -2), (9, 1.42, 6), (-9, 1.42, 6), (-9, -9, -2), (9, -9, -2)], [], [(0, 1, 2, 3), (4, 5, 1, 0)])
    wall.materials.append(simple("Wall", "#8a7462", .92))
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("Wall", wall))
    load("firework_rocket", (0, -.02, 0), math.radians(4))
    bulb = load("pendant_lamp", (0, -.25, 2.02))["LampBulb"]
    bulb.data.materials[0].cycles.emission_sampling = "NONE"     # visible glow only;
    bulb.visible_diffuse = bulb.visible_glossy = False           # LampGlow does the lighting
    spots = [(-1.86, -.34), (-1.55, .02), (-1.24, -.34), (1.24, -.34), (1.55, .02), (1.86, -.34)]
    for (x, y), col in zip(spots, JEWELS):
        core = load("material_jar", (x, y, 0))["StardustCore"]
        m = core.data.materials[0].copy()
        core.data.materials[0] = m
        b = bsdf_of(m)
        put(b, (*lin(col), 1), "Base Color")
        put(b, (*lin(col), 1), "Emission Color", "Emission")
        put(b, .35, "Emission Strength")
    p = bpy.data.lights.new("LampGlow", "POINT")
    p.energy, p.color, p.shadow_soft_size = 45, lin("#ffcf94"), .06
    po = bpy.data.objects.new("LampGlow", p)
    po.location = (0, -.25, 2.0)
    bpy.context.scene.collection.objects.link(po)
    area((-3.6, -3.6, 3.4), (0, .2, .3), 2.2, 330, "#ffe8d0")
    area((4.2, -3.4, 2.4), (0, .2, .2), 2.6, 80, "#dfe6ff")
    area((0, .4, 4.2), (0, .9, .8), 2.4, 90, "#ffe2c0")
    camera((.0, -7.2, 1.62), (0, 0, .98), 47)
    render("preview_workshop.png")


def has_oidn():
    try:
        bpy.context.scene.cycles.denoiser = "OPENIMAGEDENOISE"
        return True
    except TypeError:
        return False


if __name__ == "__main__":
    want = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["fireworks_real", "workshop"]
    if not has_oidn() and os.access(OIDN_BLENDER, os.X_OK) and "OIDN_HANDOVER" not in os.environ:
        print(f"no OpenImageDenoise here; rendering with {OIDN_BLENDER}", flush=True)
        os.environ["OIDN_HANDOVER"] = "1"
        os.execv(OIDN_BLENDER, [OIDN_BLENDER, "-b", "--factory-startup", "-P", os.path.abspath(__file__), "--", *want])
    try:
        for job in want:
            {"fireworks_real": fireworks_real, "workshop": workshop}[job]()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
