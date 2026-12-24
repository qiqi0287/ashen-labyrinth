# -*- coding: utf-8 -*-
"""Render QA / preview images from the exported GLB files (imports the actual deliverables).

Usage:
  blender.exe -b --factory-startup --python tools/monster-assets/render_previews.py -- --monster both --quality final
  blender.exe -b --factory-startup --python tools/monster-assets/render_previews.py -- --monster ximang --quality quick

Static views go straight to docs/game/monster_assets_preview (final) or qa/quick (quick).
Animation tiles are written to qa/anim_tiles (final) or qa/quick/tiles (quick) and composed by compose_previews.py.
"""
import bpy
import sys
import os
import math
import argparse
import time
from mathutils import Vector

ROOT = os.path.dirname(os.path.abspath(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import monster_lib as L

PROJECT = os.path.abspath(os.path.join(ROOT, "..", ".."))
GLB = {
    "ximang": os.path.join(PROJECT, "game", "assets", "models", "monsters", "ximang.glb"),
    "xiyi": os.path.join(PROJECT, "game", "assets", "models", "monsters", "xiyi.glb"),
}
PREVIEW_DIR = os.path.join(PROJECT, "docs", "game", "monster_assets_preview")
TILE_DIR = os.path.join(ROOT, "qa", "anim_tiles")
QUICK_DIR = os.path.join(ROOT, "qa", "quick")
QUICK_TILE_DIR = os.path.join(QUICK_DIR, "tiles")

CONFIG = {
    "ximang": {
        "center": Vector((0.0, 0.03, 1.03)),
        "dist": 4.80,
        "lens": 66.0,
        "anims": ["Idle", "Walk", "Run", "Attack"],
        "static_action": "Idle",
        "static_t": 0.0,
        "t_loops": [0.0, 0.25, 0.5, 0.75],
        "t_oneshot": [0.0, 0.26, 0.43, 0.62],
        "tile_t": {"Idle": [0.0, 0.25, 0.5, 0.75], "Walk": [0.0, 0.25, 0.5, 0.75],
                   "Run": [0.0, 0.25, 0.5, 0.75], "Attack": [0.03, 0.24, 0.42, 0.60]},
        "tile_az": -34.0, "tile_el": 8.0, "tile_dist_scale": 1.13, "tile_center_dz": 0.06,
        "world": (0.011, 0.013, 0.019), "world_strength": 0.34, "exposure": 0.15,
        "key": ((1.0, 0.82, 0.66), 470.0), "fill": ((0.46, 0.60, 1.0), 130.0), "rim": ((0.60, 0.76, 1.0), 560.0),
        "under": None,
        "ground": "#0e1014",
    },
    "xiyi": {
        "center": Vector((0.0, 0.02, 0.98)),
        "dist": 4.55,
        "lens": 66.0,
        "anims": ["Float", "Drift", "Loom", "Dispel"],
        "static_action": "Float",
        "static_t": 0.0,
        "tile_t": {"Float": [0.0, 0.25, 0.5, 0.75], "Drift": [0.0, 0.25, 0.5, 0.75],
                   "Loom": [0.0, 0.25, 0.5, 0.75], "Dispel": [0.04, 0.22, 0.44, 0.64]},
        "tile_az": 28.0, "tile_el": 8.0, "tile_dist_scale": 1.23, "tile_center_dz": 0.12,
        "world": (0.008, 0.011, 0.017), "world_strength": 0.26, "exposure": 0.12,
        "key": ((0.82, 0.88, 1.0), 400.0), "fill": ((0.42, 0.48, 0.95), 80.0), "rim": ((0.45, 0.92, 1.0), 500.0),
        "under": ((0.22, 0.75, 1.0), 70.0),
        "ground": "#0a0e13",
    },
}

VIEWS = [
    ("front", 0.0, 4.0),
    ("three_quarter", 34.0, 12.0),
    ("side", 90.0, 5.0),
    ("back", 180.0, 6.0),
]


def clear_and_import(glb_path):
    sc = L.clear_scene()
    sc.render.fps = 30
    sc.render.fps_base = 1.0
    bpy.ops.import_scene.gltf(filepath=glb_path)
    # remove importer helper objects (e.g. the bone-shape Icosphere) that are not in the scene
    for ob in list(bpy.data.objects):
        if ob.type == "MESH" and ob.name.startswith("Icosphere"):
            bpy.data.objects.remove(ob, do_unlink=True)
    arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    return sc, arms[0], meshes


def setup_lights(cfg, center):
    def aim(obj, target):
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

    def area(name, loc, energy, size, color, shape="DISK"):
        d = bpy.data.lights.new(name, "AREA")
        d.energy = energy
        d.shape = shape
        d.size = size
        d.color = color
        o = bpy.data.objects.new(name, d)
        bpy.context.scene.collection.objects.link(o)
        o.location = Vector(loc)
        aim(o, center)
        return o
    c = Vector(center)
    area("LGT_Key", c + Vector((-2.3, -3.3, 2.1)), cfg["key"][1], 2.2, cfg["key"][0])
    area("LGT_Fill", c + Vector((2.9, -2.2, 1.0)), cfg["fill"][1], 2.8, cfg["fill"][0])
    area("LGT_Rim", c + Vector((1.4, 3.0, 2.2)), cfg["rim"][1], 1.8, cfg["rim"][0])
    area("LGT_Rim2", c + Vector((-2.4, 2.6, 1.6)), cfg["rim"][1] * 0.45, 1.6, cfg["rim"][0])
    if cfg.get("under"):
        area("LGT_Under", c + Vector((0.6, -1.2, -0.85 + c.z)), cfg["under"][1], 2.0, cfg["under"][0])


def setup_world(cfg, ground_hex=None):
    sc = bpy.context.scene
    world = bpy.data.worlds.new("W_Preview")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    bg.inputs[0].default_value = (*cfg["world"], 1.0)
    bg.inputs[1].default_value = cfg["world_strength"]
    # ground
    import bmesh
    me = bpy.data.meshes.new("PreviewGround")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=2, y_segments=2, size=18.0)
    bm.to_mesh(me)
    bm.free()
    go = bpy.data.objects.new("PreviewGround", me)
    sc.collection.objects.link(go)
    gm = bpy.data.materials.new("MAT_PreviewGround")
    gm.use_nodes = True
    b = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = L.hex_lin(ground_hex or cfg["ground"])
    b.inputs["Roughness"].default_value = 0.58
    try:
        b.inputs["Specular IOR Level"].default_value = 0.35
    except Exception:
        pass
    me.materials.append(gm)


def make_camera(cfg):
    sc = bpy.context.scene
    cam_d = bpy.data.cameras.new("CAM_Preview")
    cam_d.lens = cfg["lens"]
    cam_d.sensor_width = 36.0
    cam_d.clip_start = 0.05
    cam_d.clip_end = 100.0
    cam = bpy.data.objects.new("CAM_Preview", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def place_camera(cam, center, dist, az_deg, el_deg):
    az = math.radians(az_deg)
    el = math.radians(el_deg)
    pos = Vector(center) + Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * dist
    cam.location = pos
    cam.rotation_euler = (Vector(center) - pos).to_track_quat("-Z", "Y").to_euler()


def set_action(arm, clip):
    ad = arm.animation_data
    if ad is None:
        ad = arm.animation_data_create()
    for tr in ad.nla_tracks:
        tr.mute = True
    act = bpy.data.actions.get(clip)
    if act is None:
        raise RuntimeError("clip %s not found; have %s" % (clip, [a.name for a in bpy.data.actions]))
    ad.action = act
    try:
        if act.slots:
            ad.action_slot = act.slots[0]
    except Exception:
        pass
    return act


def set_time(arm, clip, t):
    act = set_action(arm, clip)
    f0, f1 = act.frame_range
    frame = f0 + (f1 - f0) * t
    bpy.context.scene.frame_set(int(math.floor(frame)), subframe=frame - math.floor(frame))
    bpy.context.view_layer.update()
    return frame


def configure_render(sc, quality, samples, res, exposure=0.2):
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.03
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.cycles.transparent_max_bounces = 12
    sc.cycles.transmission_bounces = 4
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.film_transparent = False
    sc.render.threads_mode = "AUTO"
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception as e:
        print("look fallback", e)
    sc.view_settings.exposure = exposure


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--monster", default="both")
    ap.add_argument("--quality", default="final", choices=["quick", "final"])
    ap.add_argument("--views", default="front,three_quarter,side,back")
    ap.add_argument("--anims", default="")
    ap.add_argument("--samples", type=int, default=0)
    ap.add_argument("--res", type=int, default=0)
    ap.add_argument("--tile-only", action="store_true")
    args = ap.parse_args(argv)
    monsters = ["ximang", "xiyi"] if args.monster == "both" else [args.monster]

    for name in monsters:
        glb = GLB[name]
        if not os.path.exists(glb):
            print("SKIP missing", glb)
            continue
        cfg = CONFIG[name]
        quick = args.quality == "quick"
        samples = args.samples or (20 if quick else 64)
        res = args.res or (620 if quick else 1000)
        tile_res = args.res or 600
        out_dir = QUICK_DIR if quick else PREVIEW_DIR
        tile_dir = QUICK_TILE_DIR if quick else TILE_DIR
        os.makedirs(out_dir, exist_ok=True)
        os.makedirs(tile_dir, exist_ok=True)
        sc, arm, meshes = clear_and_import(glb)
        print("[PREVIEW]", name, "objects", [(o.name, o.type) for o in sc.objects], "actions", [a.name for a in bpy.data.actions])
        setup_world(cfg)
        setup_lights(cfg, cfg["center"])
        cam = make_camera(cfg)
        configure_render(sc, args.quality, samples, res, cfg.get("exposure", 0.2))
        # static views
        views = [v for v in args.views.split(",") if v]
        if not args.tile_only:
            set_time(arm, cfg["static_action"], cfg["static_t"])
            for (vname, az, el) in VIEWS:
                if vname not in views:
                    continue
                place_camera(cam, cfg["center"], cfg["dist"], az, el)
                sc.render.filepath = os.path.join(out_dir, "%s_%s.png" % (name, vname))
                t0 = time.time()
                bpy.ops.render.render(write_still=True)
                print("[PREVIEW] rendered", sc.render.filepath, round(time.time() - t0, 1), "s")
        # animation tiles
        anims = [a for a in cfg["anims"] if (not args.anims or a in args.anims.split(","))]
        sc.render.resolution_x = tile_res
        sc.render.resolution_y = tile_res
        if quick:
            sc.cycles.samples = args.samples or 20
        else:
            sc.cycles.samples = args.samples or 40
        tile_center = Vector(cfg["center"]) + Vector((0.0, 0.0, cfg.get("tile_center_dz", 0.06)))
        place_camera(cam, tile_center, cfg["dist"] * cfg.get("tile_dist_scale", 1.13), cfg.get("tile_az", 30.0), cfg.get("tile_el", 9.0))
        for anim in anims:
            times = cfg["tile_t"][anim]
            for i, t in enumerate(times):
                set_time(arm, anim, t)
                sc.render.filepath = os.path.join(tile_dir, "%s_%s_%d.png" % (name, anim, i))
                t0 = time.time()
                bpy.ops.render.render(write_still=True)
                print("[PREVIEW] tile", sc.render.filepath, "t=", t, round(time.time() - t0, 1), "s")
        print("[PREVIEW] done", name)


if __name__ == "__main__":
    main()
