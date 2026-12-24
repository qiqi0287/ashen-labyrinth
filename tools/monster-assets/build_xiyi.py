# -*- coding: utf-8 -*-
"""Build Xiyi (希夷) - the ancient hovering soul.
Run:  blender.exe -b --factory-startup --python tools/monster-assets/build_xiyi.py
Outputs: xiyi.blend, xiyi.glb (game/assets/models/monsters), qa/xiyi_glb_summary.json
Front in Blender = -Y (exports to Three.js +Z). Origin at ground centre. Units: metres.
Bind pose: tail tip touches z=0, top of broken halo ~1.85 m; animations lift the whole spirit to hover.
"""
import bpy
import sys
import os
import math
import json
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import monster_lib as L
from monster_lib import Vector, DEG, lerp, clamp, smooth, chain_weights, merge_weights, smooth_keys, log

PROJECT = os.path.abspath(os.path.join(ROOT, "..", ".."))
TEX = os.path.join(ROOT, "textures")
OUT_GLB = os.path.join(PROJECT, "game", "assets", "models", "monsters", "xiyi.glb")
OUT_BLEND = os.path.join(ROOT, "xiyi.blend")
QA_DIR = os.path.join(ROOT, "qa")
os.makedirs(QA_DIR, exist_ok=True)
TARGET_HEIGHT = 1.85

scene = L.clear_scene()
scene.name = "Xiyi_Scene"
scene.unit_settings.system = "METRIC"


def need(name):
    p = os.path.join(TEX, name)
    if not os.path.exists(p):
        raise RuntimeError("Missing texture %s - run texture_gen.py first" % p)
    return p


def usd(tag):
    return (sum(ord(c) for c in tag) % 89) * 0.31 + 0.17


# ---------------------------------------------------------------------------
# Materials (5): semi-transparent ghost robe, emissive spirit, pale cracked mask, alpha-BLEND mist,
# and an opaque shadow material that keeps the hood interior / eye sockets dark behind the ghost cloth.
# ---------------------------------------------------------------------------
MATS = {
    "robe": L.make_material("MAT_xiyi_robe", texture_path=need("xiyi_robe.png"), roughness=0.82, specular=0.30,
                              emission_from_texture=True, emission_strength=0.30,
                              alpha_blend=True, alpha_from_texture=True, double_sided=True),
    "spirit": L.make_material("MAT_xiyi_spirit", color_hex="#1d6078", roughness=0.38, metallic=0.0,
                              emission_hex="#4fdcf5", emission_strength=0.85, double_sided=False),
    "mask": L.make_material("MAT_xiyi_mask", texture_path=need("xiyi_mask.png"), roughness=0.42,
                            emission_hex="#a8dbe8", emission_strength=0.13, double_sided=False),
    "mist": L.make_material("MAT_xiyi_mist", texture_path=need("xiyi_mist.png"), roughness=0.55, specular=0.3,
                            alpha_blend=True, alpha_from_texture=True, emission_from_texture=True, emission_strength=0.85,
                            double_sided=False),
    "void": L.make_material("MAT_xiyi_void", color_hex="#07131b", roughness=0.92, double_sided=False),
}
for k, m in MATS.items():
    m.use_backface_culling = (k != "robe")
MAT_ORDER = [MATS["robe"].name, MATS["spirit"].name, MATS["mask"].name, MATS["mist"].name, MATS["void"].name]
RB, SP, MK, MS, VD = MAT_ORDER
mb = L.MeshBuilder(MAT_ORDER)

# ---------------------------------------------------------------------------
# Design landmarks
# ---------------------------------------------------------------------------
SH = {1.0: Vector((0.185, -0.020, 1.400)), -1.0: Vector((-0.185, -0.020, 1.400))}
EL = {1.0: Vector((0.345, -0.055, 1.150)), -1.0: Vector((-0.345, -0.055, 1.150))}
WR = {1.0: Vector((0.375, -0.205, 0.925)), -1.0: Vector((-0.375, -0.205, 0.925))}
HAND_END = {1.0: Vector((0.385, -0.285, 0.800)), -1.0: Vector((-0.385, -0.285, 0.800))}
HALO_C = Vector((0.0, 0.110, 1.555))
HALO_R = 0.272
MASK_C = Vector((0.0, -0.105, 1.660))
MASK_R = (0.074, 0.042, 0.105)

TAIL_BONES = ["tail_01", "tail_02", "tail_03", "tail_04"]
TAIL_CHAIN = [Vector((0.0, 0.012, 0.950)), Vector((0.0, -0.012, 0.745)), Vector((0.032, 0.022, 0.530)),
              Vector((0.006, 0.062, 0.325)), Vector((-0.035, 0.036, 0.075)), Vector((-0.052, 0.012, 0.006))]
TAIL_N = 32
tail_pts = L.sample_chain(TAIL_CHAIN, TAIL_N)


def tail_at(t):
    f = clamp(t) * (TAIL_N - 1)
    i = min(int(math.floor(f)), TAIL_N - 2)
    return tail_pts[i].lerp(tail_pts[i + 1], f - i)


BONES = [
    ("root", (0, 0, 0), (0, 0, 0.12), None, False),
    ("pelvis", (0, 0, 0.95), (0, 0, 1.12), "root", True),
    ("spine_01", (0, 0, 1.12), (0, -0.008, 1.28), "pelvis", True),
    ("chest", (0, -0.008, 1.28), (0, -0.018, 1.44), "spine_01", True),
    ("neck", (0, -0.018, 1.44), (0, -0.030, 1.55), "chest", True),
    ("head", (0, -0.030, 1.55), (0, -0.040, 1.78), "neck", True),
    ("halo", (0, 0.105, 1.565), (0, 0.105, 1.80), "chest", True),
    ("tail_01", (0.0, 0.012, 0.950), (0.0, -0.012, 0.745), "pelvis", True),
    ("tail_02", (0.0, -0.012, 0.745), (0.032, 0.022, 0.530), "tail_01", True),
    ("tail_03", (0.032, 0.022, 0.530), (0.006, 0.062, 0.325), "tail_02", True),
    ("tail_04", (0.006, 0.062, 0.325), (-0.035, 0.036, 0.075), "tail_03", True),
]
for side, sgn in (("L", 1.0), ("R", -1.0)):
    BONES += [
        (side + "_upperarm", tuple(SH[sgn]), tuple(EL[sgn]), "chest", True),
        (side + "_forearm", tuple(EL[sgn]), tuple(WR[sgn]), side + "_upperarm", True),
        (side + "_hand", tuple(WR[sgn]), tuple(HAND_END[sgn]), side + "_forearm", True),
    ]
arm = L.build_armature("ARM_Xiyi", BONES)

# ---------------------------------------------------------------------------
# Robe body profile + weights
# ---------------------------------------------------------------------------
ROBE_PROF = [
    (0.62, 0.036, 0.218, 0.162),
    (0.74, 0.030, 0.205, 0.150),
    (0.88, 0.020, 0.183, 0.133),
    (1.02, 0.010, 0.164, 0.119),
    (1.14, 0.005, 0.148, 0.108),
    (1.24, 0.000, 0.141, 0.103),
    (1.34, -0.010, 0.165, 0.118),
    (1.42, -0.020, 0.186, 0.124),
    (1.48, -0.022, 0.152, 0.104),
    (1.52, -0.025, 0.095, 0.075),
]


def robe_surface(z):
    if z <= ROBE_PROF[0][0]:
        _, cy, rx, ry = ROBE_PROF[0]
        return (0.0, cy, rx, ry)
    if z >= ROBE_PROF[-1][0]:
        _, cy, rx, ry = ROBE_PROF[-1]
        return (0.0, cy, rx, ry)
    for i in range(len(ROBE_PROF) - 1):
        z0, cy0, rx0, ry0 = ROBE_PROF[i]
        z1, cy1, rx1, ry1 = ROBE_PROF[i + 1]
        if z0 <= z <= z1:
            f = (z - z0) / (z1 - z0)
            return (0.0, lerp(cy0, cy1, f), lerp(rx0, rx1, f), lerp(ry0, ry1, f))
    return (0.0, ROBE_PROF[-1][1], ROBE_PROF[-1][2], ROBE_PROF[-1][3])


ROBE_W = [
    (0.60, {"pelvis": 0.55, "tail_01": 0.45}),
    (0.74, {"pelvis": 0.82, "tail_01": 0.18}),
    (0.95, {"pelvis": 1.0}),
    (1.10, {"pelvis": 0.55, "spine_01": 0.45}),
    (1.22, {"spine_01": 1.0}),
    (1.32, {"spine_01": 0.30, "chest": 0.70}),
    (1.42, {"chest": 1.0}),
    (1.52, {"chest": 0.85, "neck": 0.15}),
    (1.58, {"neck": 0.6, "head": 0.4}),
]


def robe_weights(z):
    return L.interp_weight_table(ROBE_W, z)


# ---------------------------------------------------------------------------
# Robe body (loft)
# ---------------------------------------------------------------------------
z_levels = [0.635, 0.69, 0.74, 0.81, 0.88, 0.95, 1.02, 1.08, 1.14, 1.19, 1.24, 1.29, 1.34, 1.38, 1.42, 1.455, 1.485, 1.52]
rp, rr, rw = [], [], []
for z in z_levels:
    cx, cy, rx, ry = robe_surface(z)
    rp.append(Vector((cx, cy, z)))
    rr.append((rx, ry))
    rw.append(robe_weights(z))
mb.add(L.tube(rp, rr, 16, rw, RB, v_scale=1.25, cap_start=True, cap_end=False, name="robe_body"))

# ---------------------------------------------------------------------------
# Hood (open shell with face opening, inner void, hood trim, peak)
# ---------------------------------------------------------------------------
H_RINGS = [
    (1.395, 0.010, 0.200, 0.160),
    (1.450, 0.002, 0.178, 0.160),
    (1.510, -0.004, 0.160, 0.166),
    (1.570, -0.008, 0.150, 0.173),
    (1.630, -0.008, 0.148, 0.176),
    (1.690, -0.004, 0.143, 0.172),
    (1.745, 0.006, 0.122, 0.158),
    (1.786, 0.022, 0.088, 0.130),
    (1.816, 0.048, 0.046, 0.086),
    (1.830, 0.074, 0.018, 0.036),
]
HOOD_COLS = 40
OPEN_ZC, OPEN_HZ, OPEN_A = 1.675, 0.130, 0.64


def hood_surface(z):
    if z <= H_RINGS[0][0]:
        return H_RINGS[0][1:]
    if z >= H_RINGS[-1][0]:
        return H_RINGS[-1][1:]
    for i in range(len(H_RINGS) - 1):
        z0, *a = H_RINGS[i]
        z1, *b = H_RINGS[i + 1]
        if z0 <= z <= z1:
            f = (z - z0) / (z1 - z0)
            return tuple(lerp(a[k], b[k], f) for k in range(3))
    return H_RINGS[-1][1:]


def hood_angle_open(z):
    dd = abs(z - OPEN_ZC) / OPEN_HZ
    if dd >= 1.0:
        return 0.0
    return OPEN_A * math.sqrt(1.0 - dd * dd)


def hood_pos(r, c):
    z, cy, rx, ry = H_RINGS[r]
    a = 2.0 * math.pi * c / HOOD_COLS
    return (rx * math.sin(a), cy - ry * math.cos(a), z)


def hood_skip(r, c):
    zmid = 0.5 * (H_RINGS[r][0] + H_RINGS[r + 1][0])
    a = ((c + 0.5) / HOOD_COLS) * 2.0 * math.pi
    if a > math.pi:
        a -= 2.0 * math.pi
    return abs(a) < hood_angle_open(zmid)


HOOD_W = [(1.38, {"chest": 0.55, "neck": 0.45}), (1.46, {"chest": 0.28, "neck": 0.62, "head": 0.10}),
          (1.54, {"neck": 0.42, "head": 0.58}), (1.62, {"head": 1.0})]


def hood_weights(p, r, c):
    return L.interp_weight_table(HOOD_W, p.z)


def hood_uv(r, c):
    return (c / HOOD_COLS * 2.0, (H_RINGS[r][0] - 1.38) * 1.3)


hood_piece = L.grid_surface(len(H_RINGS) - 1, HOOD_COLS, hood_pos, hood_skip, hood_weights, RB, hood_uv, name="hood_shell")
mb.add(hood_piece)
# peak tip (slightly drooping back)
mb.add(L.ellipsoid((0.0, 0.118, 1.798), (0.024, 0.070, 0.020), {"head": 1.0}, RB, seg=10, rings=6, rot=(-35.0, 0.0, 0.0), name="hood_peak"))
# inner void so the hood opening reads dark behind the mask
mb.add(L.ellipsoid((0.0, 0.002, 1.665), (0.104, 0.090, 0.155), {"head": 1.0}, VD, seg=12, rings=8, u_tiles=1, v_tiles=1, name="hood_void"))

# hood trim: rolled ribbon following the face opening boundary
loops = L.boundary_loops(hood_piece["faces"])
face_loop = None
for lp in loops:
    ys = [hood_piece["verts"][i].y for i in lp]
    zs = [hood_piece["verts"][i].z for i in lp]
    log("hood boundary loop", len(lp), "mean y", round(sum(ys) / len(ys), 3), "z", round(min(zs), 3), round(max(zs), 3))
    if min(zs) > 1.50 and sum(ys) / len(ys) < -0.05:
        if face_loop is None or len(lp) > len(face_loop):
            face_loop = lp
if face_loop is None:
    raise RuntimeError("hood face loop not found")
loop_pts = [Vector(hood_piece["verts"][i]) for i in face_loop]
# orient loop and append the first points to close / overlap
loop_pts = loop_pts + [loop_pts[0], loop_pts[1], loop_pts[2]]
n_lp = len(loop_pts)
trim_path, trim_w = [], []
for i in range(n_lp):
    p = loop_pts[i]
    cy, rx, ry = hood_surface(p.z)
    rad = Vector((p.x, p.y - cy, 0.0))
    if rad.length < 1e-6:
        rad = Vector((0, -1, 0))
    rad.normalize()
    trim_path.append(p + rad * 0.005)
for i in range(n_lp):
    prev = trim_path[(i - 1) % n_lp]
    nxt = trim_path[(i + 1) % n_lp]
    T = (nxt - prev)
    if T.length < 1e-7:
        T = Vector((0, 0, 1))
    T.normalize()
    cy, rx, ry = hood_surface(trim_path[i].z)
    rad = Vector((trim_path[i].x, trim_path[i].y - cy, 0.0)).normalized()
    W = rad.cross(T)
    if W.length < 1e-6:
        W = Vector((0, 1, 0))
    trim_w.append(W.normalized())
trim_widths = [0.030 + 0.006 * math.sin(i * 0.5) for i in range(n_lp)]
mb.add(L.ribbon(trim_path, trim_w, trim_widths, 0.014, {"head": 1.0}, RB, v_scale=1.6, name="hood_trim"))

# ---------------------------------------------------------------------------
# Mask (pale cracked porcelain) with dark eye sockets + glowing cyan eyes
# ---------------------------------------------------------------------------
mb.add(L.ellipsoid(MASK_C, MASK_R, {"head": 1.0}, MK, seg=18, rings=12, u_tiles=2, v_tiles=2, name="mask_face"))
# pointed chin and forehead crest + nose ridge
mb.add(L.ellipsoid((0.0, MASK_C.y - 0.020, 1.566), (0.034, 0.030, 0.036), {"head": 1.0}, MK, seg=10, rings=7, name="mask_chin"))
mb.add(L.ellipsoid((0.0, MASK_C.y + 0.004, 1.752), (0.036, 0.030, 0.030), {"head": 1.0}, MK, seg=10, rings=7, name="mask_brow_crest"))
mb.add(L.ellipsoid((0.0, MASK_C.y - 0.034, 1.648), (0.010, 0.016, 0.040), {"head": 1.0}, MK, seg=8, rings=6, name="mask_nose_ridge"))
# glowing forehead rune
mb.add(L.ellipsoid((0.0, MASK_C.y - 0.031, 1.748), (0.010, 0.007, 0.022), {"head": 1.0}, SP, seg=8, rings=6, name="mask_rune"))
# eye sockets (dark) + glowing eye slits
for side, sgn in (("L", 1.0), ("R", -1.0)):
    rot = (0.0, -16.0 * sgn, 18.0 * sgn)
    mb.add(L.ellipsoid((0.031 * sgn, MASK_C.y - 0.031, 1.679), (0.026, 0.012, 0.0145), {"head": 1.0}, VD, seg=12, rings=7, rot=rot, name="eye_socket_" + side))
    mb.add(L.ellipsoid((0.031 * sgn, MASK_C.y - 0.040, 1.678), (0.0145, 0.007, 0.0052), {"head": 1.0}, SP, seg=10, rings=6, rot=rot, name="eye_glow_" + side))
    # small cheek crack inlays (dark thin geometry)
# paper talismans hanging beside the mask from inside the hood
for (side, sgn, x0, x1, z1, wdt, seed) in [("L", 1.0, 0.082, 0.094, 1.560, 0.030, 1), ("R", -1.0, -0.078, -0.088, 1.590, 0.026, 2)]:
    pts = []
    for k in range(7):
        t = k / 6.0
        pts.append(Vector((lerp(x0, x1, t) + 0.006 * sgn * math.sin(t * 5.0 + seed), -0.172 - 0.020 * t + 0.008 * math.sin(t * 4.0 + seed), lerp(1.735, z1, t))))
    widths = [wdt * (1.0 - 0.25 * (k / 6.0)) for k in range(7)]
    wts = [merge_weights(({"head": 1.0}, 1.0 - 0.3 * (k / 6.0)), ({"neck": 1.0}, 0.3 * (k / 6.0))) for k in range(7)]
    mb.add(L.ribbon(pts, [(1, 0, 0)] * 7, widths, 0.004, wts, MK, v_scale=1.2, name="mask_talisman_" + side))

# ---------------------------------------------------------------------------
# Broken spirit halo behind the shoulders (glowing cyan, bone knobs, floating shards)
# ---------------------------------------------------------------------------
def halo_arc(a0_deg, a1_deg, radius, width, thickness, n=None, mat=SP, name="halo_arc", y=HALO_C.y, zc=HALO_C.z, uv_seed=1):
    n = n or max(6, int(abs(a1_deg - a0_deg) / 7.0) + 1)
    path, wdirs, widths = [], [], []
    for i in range(n):
        t = i / (n - 1)
        a = lerp(a0_deg, a1_deg, t) * DEG
        rad = Vector((math.cos(a), 0.0, math.sin(a)))
        path.append(Vector((HALO_C.x + radius * rad.x, y, zc + radius * rad.z)))
        wdirs.append(rad)
        widths.append(width * (0.75 + 0.25 * math.sin(math.pi * t) ** 0.6))
    return L.ribbon(path, wdirs, widths, thickness, {"halo": 1.0}, mat, v_scale=1.5, name=name, u0=0.1 * uv_seed, u1=0.1 * uv_seed + 1.0, v_offset=0.37 * uv_seed)


mb.add(halo_arc(16.0, 150.0, HALO_R, 0.038, 0.015, name="halo_arc_a", uv_seed=1))
mb.add(halo_arc(172.0, 330.0, HALO_R, 0.036, 0.015, name="halo_arc_b", uv_seed=2))
mb.add(halo_arc(154.0, 163.0, HALO_R + 0.006, 0.030, 0.013, n=4, name="halo_shard_1", uv_seed=3))
mb.add(halo_arc(335.0, 344.0, HALO_R + 0.008, 0.032, 0.013, n=4, name="halo_shard_2", uv_seed=4))
mb.add(halo_arc(350.0, 8.0, HALO_R - 0.035, 0.026, 0.012, n=6, name="halo_shard_3", uv_seed=5))
for k, (ang_deg, rr) in enumerate([(50.0, 0.016), (118.0, 0.013), (205.0, 0.015), (280.0, 0.012), (318.0, 0.014)]):
    a = ang_deg * DEG
    rad = Vector((math.cos(a), 0.0, math.sin(a)))
    mb.add(L.ellipsoid(Vector((HALO_C.x, HALO_C.y, HALO_C.z)) + rad * HALO_R, (rr, 0.014, rr), {"halo": 1.0}, MK, seg=8, rings=5, name="halo_knob"))

# ---------------------------------------------------------------------------
# Sleeves, arms, long spectral hands
# ---------------------------------------------------------------------------
for side, sgn in (("L", 1.0), ("R", -1.0)):
    up, fo, ha = side + "_upperarm", side + "_forearm", side + "_hand"
    S, E, W, HE = SH[sgn], EL[sgn], WR[sgn], HAND_END[sgn]
    # inner spectral arm (mostly hidden in the sleeve)
    arm_path = [S.lerp(E, 0.08), S.lerp(E, 0.55), E, E.lerp(W, 0.5), W]
    arm_rad = [(0.046, 0.046), (0.041, 0.041), (0.040, 0.040), (0.034, 0.034), (0.027, 0.027)]
    arm_w = [{up: 0.7, "chest": 0.3}, {up: 1.0}, {up: 0.5, fo: 0.5}, {fo: 1.0}, {fo: 0.65, ha: 0.35}]
    mb.add(L.tube(arm_path, arm_rad, 8, arm_w, SP, v_scale=2.0, name="spectral_arm_" + side))
    # wide bell sleeve (open at the wrist, double-sided robe material)
    sl_path = [S.lerp(E, 0.10), S.lerp(E, 0.58), E, E.lerp(W, 0.46), E.lerp(W, 0.86)]
    sl_rad = [(0.086, 0.080), (0.068, 0.066), (0.080, 0.076), (0.108, 0.092), (0.136, 0.106)]
    sl_w = [{up: 0.68, "chest": 0.32}, {up: 1.0}, {up: 0.5, fo: 0.5}, {fo: 1.0}, {fo: 0.85, ha: 0.15}]
    mb.add(L.tube(sl_path, sl_rad, 14, sl_w, RB, v_scale=1.25, cap_start=True, cap_end=False, name="sleeve_" + side))
    # sleeve cuff roll
    cuff_c = E.lerp(W, 0.86)
    cuff_T = (W - E).normalized()
    mb.add(L.limb_band(E, W, 0.86, 0.136, 0.106, 0.042, 0.014, 0.006, {fo: 0.85, ha: 0.15}, RB, turns=1.04, slope=0.05, n=22, phase=0.0, v_scale=1.3, name="sleeve_cuff_" + side, uv_seed=usd("cuff" + side)))
    # ragged sleeve tatters hanging from the cuff
    for k in range(3):
        ang = (k - 1) * 1.05 + 0.35
        attach = E.lerp(W, 0.74) + Vector((math.sin(ang) * 0.095, -math.cos(ang) * 0.075 - 0.01, 0.02))
        wfn = lambda t: merge_weights(({fo: 1.0}, 1.0 - 0.35 * t), ({ha: 0.6, fo: 0.4}, 0.35 * t))
        mb.add(L.ragged_ribbon(attach, down=Vector((0.10 * sgn + 0.08 * math.sin(ang), 0.10 * math.cos(ang), -1.0)), right=(1, 0, 0.15),
                               normal=(0.3 * sgn, -0.9, 0.1), length=0.30 - 0.05 * k, width=0.092 - 0.018 * k, thickness=0.008,
                               weights=wfn, mat=RB, n=8, taper=0.42, rag=0.34, seed=51 + k * 7 + (17 if sgn < 0 else 0), twist=0.5,
                               ripple=0.022, v_scale=1.25, name="sleeve_tatter_" + side))
    # shoulder drape tatter
    mb.add(L.ragged_ribbon(S + Vector((0.035 * sgn, -0.01, 0.025)), down=Vector((0.35 * sgn, 0.06, -1.0)), right=(1, 0, 0.25),
                           normal=(0.4 * sgn, -0.85, 0.15), length=0.27, width=0.085, thickness=0.008,
                           weights=lambda t: merge_weights(({up: 0.75, "chest": 0.25}, 1.0), ({up: 1.0}, 0.0)),
                           mat=RB, n=8, taper=0.45, rag=0.32, seed=73 + int(sgn * 3), twist=0.45, ripple=0.020, v_scale=1.25, name="shoulder_tatter_" + side))
    # --- hand ---
    Hc = W + Vector((0.008 * sgn, -0.045, -0.055))
    mb.add(L.ellipsoid(Hc, (0.031, 0.022, 0.050), {ha: 1.0}, SP, seg=10, rings=7, rot=(16, 0, -8 * sgn), name="palm_" + side))
    fingers = [(-0.021, -1.0, 0.94), (-0.007, -0.3, 1.05), (0.007, 0.35, 1.08), (0.021, 1.0, 0.92)]
    for (dx, spread, ln) in fingers:
        p0 = Vector((Hc.x + dx, Hc.y - 0.004, Hc.z - 0.040))
        p1 = p0 + Vector((spread * 0.012, -0.034, -0.050 * ln))
        p2 = p1 + Vector((spread * 0.014, -0.036, -0.030 * ln))
        p3 = p2 + Vector((spread * 0.004, -0.022, 0.006 * ln))
        mb.add(L.tube([p0, p1, p2, p3], [(0.0112, 0.0112), (0.0100, 0.0100), (0.0082, 0.0082), (0.0022, 0.0022)], 6, {ha: 1.0}, SP, v_scale=4.0, name="soul_finger_" + side))
    # thumb
    t0 = Vector((Hc.x - 0.024 * sgn, Hc.y - 0.010, Hc.z + 0.004))
    t1 = t0 + Vector((-0.026 * sgn, -0.022, -0.032))
    t2 = t1 + Vector((-0.006 * sgn, -0.020, -0.026))
    mb.add(L.tube([t0, t1, t2], [(0.0115, 0.0115), (0.0095, 0.0095), (0.0025, 0.0025)], 6, {ha: 1.0}, SP, v_scale=4.0, name="soul_thumb_" + side))

# ---------------------------------------------------------------------------
# Robe layers: front/back tabard, mantle tatters, hem tatters
# ---------------------------------------------------------------------------
def w_body(t):
    """Top (chest) -> bottom (pelvis) weights along a hanging strip."""
    return chain_weights(1.0 - t, ["pelvis", "spine_01", "chest"])


def w_body_short(t):
    return chain_weights(1.0 - t, ["spine_01", "chest"])


TABARDS = [
    # attach, down, normal, right, length, width, seed, weight_fn, taper
    ((0.0, -0.132, 1.365), (0.0, -0.09, -1.0), (0, -1, 0.05), (1, 0, 0), 0.66, 0.132, 101, w_body, 0.84),
    ((0.105, -0.108, 1.335), (0.07, -0.07, -1.0), (0.55, -0.82, 0.1), (1, 0, 0.1), 0.55, 0.072, 103, w_body, 0.62),
    ((-0.105, -0.108, 1.335), (-0.07, -0.07, -1.0), (-0.55, -0.82, 0.1), (1, 0, 0.1), 0.60, 0.070, 107, w_body, 0.60),
    ((0.075, 0.108, 1.355), (0.04, 0.11, -1.0), (0.45, 0.89, 0.1), (1, 0, 0.1), 0.62, 0.110, 109, w_body, 0.78),
    ((-0.075, 0.108, 1.355), (-0.04, 0.11, -1.0), (-0.45, 0.89, 0.1), (1, 0, 0.1), 0.66, 0.112, 113, w_body, 0.80),
]
for (attach, downv, normalv, rightv, ln, wdt, seed, wfn, tpr) in TABARDS:
    mb.add(L.ragged_ribbon(Vector(attach), Vector(downv), Vector(rightv), Vector(normalv), length=ln, width=wdt, thickness=0.008,
                           weights=wfn, mat=RB, n=10, taper=tpr, rag=0.22, seed=seed, twist=0.30, ripple=0.022, v_scale=1.25, name="tabard"))

# mantle tatters around shoulders (leave front centre open for tabard + gem)
MANTLE_ANGLES = [-2.62, -1.85, -1.15, -0.62, 0.62, 1.15, 1.85, 2.62, 3.14]
for i, ang in enumerate(MANTLE_ANGLES):
    za = 1.405
    cx, cy, rx, ry = robe_surface(za)
    ax, ay = (rx + 0.028) * math.sin(ang), cy - (ry + 0.028) * math.cos(ang)
    attach = Vector((ax, ay, za))
    right = Vector((math.cos(ang), math.sin(ang), 0.0))
    normal = Vector((math.sin(ang), -math.cos(ang), 0.0))
    down = Vector((0.20 * normal.x, 0.20 * normal.y, -1.0)).normalized()
    ln = 0.26 + 0.06 * abs(math.sin(ang * 1.7 + i)) + (0.04 if abs(ang) > 1.0 else 0.0)
    wfn = lambda t: merge_weights(({"chest": 1.0}, 1.0 - 0.35 * t), ({"spine_01": 1.0}, 0.35 * t))
    mb.add(L.ragged_ribbon(attach, down, right, normal, length=ln, width=0.108 + 0.02 * math.sin(i * 2.3), thickness=0.008,
                           weights=wfn, mat=RB, n=8, taper=0.48, rag=0.34, seed=131 + i * 11, twist=0.42, ripple=0.024,
                           v_scale=1.25, name="mantle_tatter"))

# hem tatters (ragged strips hanging from the robe hem, following pelvis/tail_01)
HEM_ANGLES = [-2.70, -2.05, -1.40, -0.80, -0.22, 0.35, 0.95, 1.55, 2.15, 2.72, 3.14]
for i, ang in enumerate(HEM_ANGLES):
    za = 0.665
    cx, cy, rx, ry = robe_surface(0.66)
    ax, ay = (rx + 0.004) * math.sin(ang), cy - (ry + 0.004) * math.cos(ang)
    attach = Vector((ax, ay, za))
    right = Vector((math.cos(ang), math.sin(ang), 0.0))
    normal = Vector((math.sin(ang), -math.cos(ang), 0.0))
    down = Vector((0.10 * normal.x, 0.10 * normal.y, -1.0)).normalized()
    ln = 0.16 + 0.07 * abs(math.sin(ang * 2.1 + i * 0.7)) + 0.025 * (i % 3)
    wfn = lambda t: merge_weights(({"pelvis": 0.75, "tail_01": 0.25}, 1.0 - t), ({"pelvis": 0.25, "tail_01": 0.75}, t))
    mb.add(L.ragged_ribbon(attach, down, right, normal, length=ln, width=0.082 + 0.020 * math.sin(i * 1.9), thickness=0.008,
                           weights=wfn, mat=RB, n=8, taper=0.40, rag=0.40, seed=171 + i * 13, twist=0.50, ripple=0.030,
                           v_scale=1.25, name="hem_tatter"))

# glowing spirit seal on the chest tabard
mb.add(L.ellipsoid((0.0, -0.158, 1.286), (0.030, 0.012, 0.044), {"chest": 0.6, "spine_01": 0.4}, SP, seg=10, rings=7, name="chest_seal"))
for dx, dz, rr in [(-0.036, 0.0, 0.010), (0.036, 0.0, 0.010), (0.0, -0.050, 0.008), (0.0, 0.050, 0.008)]:
    mb.add(L.ellipsoid((dx, -0.158, 1.286 + dz), (rr, 0.008, rr), {"chest": 0.6, "spine_01": 0.4}, SP, seg=8, rings=5, name="seal_stud"))

# ---------------------------------------------------------------------------
# Tail: opaque trailing cloth strips + alpha-BLEND mist ribbons converging to the ground
# ---------------------------------------------------------------------------
def tail_weights(t, top_blend=0.30):
    w = chain_weights(t, TAIL_BONES)
    if t < 0.16:
        w = merge_weights((w, 1.0), ({"pelvis": 1.0}, top_blend * (1.0 - t / 0.16)))
    return w


# three long ragged robes trailing from inside the hem
for k, (ang, ln, w0, seed) in enumerate([(0.55, 0.34, 0.075, 201), (2.35, 0.30, 0.068, 207), (4.05, 0.38, 0.080, 213)]):
    cx, cy, rx, ry = robe_surface(0.70)
    attach = Vector(((rx * 0.62) * math.sin(ang), cy - (ry * 0.62) * math.cos(ang), 0.67))
    right = Vector((math.cos(ang + 0.6), math.sin(ang + 0.6), 0.0))
    normal = Vector((math.sin(ang), -math.cos(ang), 0.0))
    wfn = lambda t: chain_weights(min(1.0, 0.18 + 0.82 * t), TAIL_BONES)
    mb.add(L.ragged_ribbon(attach, down=Vector((0.18 * normal.x, 0.18 * normal.y, -1.0)), right=right, normal=normal,
                           length=ln, width=w0, thickness=0.008, weights=wfn, mat=RB, n=9, taper=0.38, rag=0.34,
                           seed=seed, twist=0.55, ripple=0.030, v_scale=1.25, name="tail_cloth_trail"))


def mist_ribbon(phase, turns, r_amp, w0, w1, t_start, t_end, seed, width_n=26, name="mist_ribbon"):
    pts, wds, widths, wts = [], [], [], []
    for k in range(width_n):
        u = k / (width_n - 1)
        tt = clamp(lerp(t_start, t_end, u))
        base = tail_at(tt)
        # keep the mist tucked inside the robe above the hem, then let it swirl out below
        reveal = 0.12 + 0.88 * smooth((tt - 0.10) / 0.26)
        amp = (r_amp * (0.24 + 0.76 * max(0.0, 1.0 - 0.72 * tt)) ** 0.9 + 0.010) * reveal
        a = phase + turns * 2.0 * math.pi * tt
        dx = amp * math.cos(a) + 0.014 * math.sin(u * 6.0 + seed)
        dy = amp * math.sin(a) + 0.014 * math.cos(u * 5.0 + seed * 1.7)
        p = Vector((base.x + dx, base.y + dy, max(0.004, base.z + 0.010 * math.sin(u * 7.0 + seed))))
        pts.append(p)
        wd = Vector((-math.sin(a + 0.6), math.cos(a + 0.6), 0.28)).normalized()
        wds.append(wd)
        widths.append(lerp(w0, w1, u ** 0.85) * (1.0 + 0.14 * math.sin(u * 8.0 + seed)))
        wts.append(tail_weights(tt, 0.35))
    return L.ribbon(pts, wds, widths, 0.005, wts, MS, v_scale=1.6, name=name)


MIST_SPECS = [
    # phase, turns, r_amp, w0, w1, t_start, t_end, seed
    (0.20, 1.85, 0.130, 0.185, 0.070, 0.0, 1.00, 301),
    (1.10, 1.65, 0.120, 0.160, 0.060, 0.02, 0.99, 307),
    (1.95, 2.05, 0.125, 0.175, 0.062, 0.0, 1.00, 311),
    (2.85, 1.60, 0.115, 0.150, 0.055, 0.04, 0.98, 317),
    (3.70, 2.10, 0.130, 0.165, 0.058, 0.0, 1.00, 323),
    (4.55, 1.75, 0.110, 0.140, 0.052, 0.03, 0.97, 329),
    (5.35, 2.25, 0.120, 0.130, 0.048, 0.05, 0.94, 331),
    (0.65, 2.45, 0.135, 0.120, 0.044, 0.08, 0.90, 337),
]
for (phase, turns, r_amp, w0, w1, ts, te, seed) in MIST_SPECS:
    mb.add(mist_ribbon(phase, turns, r_amp, w0, w1, ts, te, seed, name="mist_ribbon"))

# ---------------------------------------------------------------------------
# Finalize mesh
# ---------------------------------------------------------------------------
mesh_obj = L.finalize_mesh(mb, "SM_Xiyi", arm)
log("piece count", len(mb.piece_stats), "tris(builder)", mb.tri_count())


def edit_rig(arm_obj, mesh_obj, translate=(0, 0, 0), scale=1.0, pivot=(0, 0, 0)):
    pv = Vector(pivot)
    tv = Vector(translate)
    for v in mesh_obj.data.vertices:
        v.co = pv + (v.co - pv) * scale + tv
    mesh_obj.data.update()
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in arm_obj.data.edit_bones:
        eb.head = pv + (eb.head - pv) * scale + tv
        eb.tail = pv + (eb.tail - pv) * scale + tv
    bpy.ops.object.mode_set(mode="OBJECT")


info0 = L.scene_info(arm, mesh_obj)
log("raw bbox", info0["bbox_min"], info0["bbox_max"], "height", info0["height"])
edit_rig(arm, mesh_obj, translate=(0, 0, -info0["bbox_min"][2]))
info1 = L.scene_info(arm, mesh_obj)
f = TARGET_HEIGHT / info1["height"]
edit_rig(arm, mesh_obj, scale=f, pivot=(0, 0, 0))
# keep the non-deforming root bone exactly at the world origin (ground level)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
for eb in arm.data.edit_bones:
    if eb.name == "root":
        eb.head = Vector((0, 0, 0))
        eb.tail = Vector((0, 0, 0.12 * f))
bpy.ops.object.mode_set(mode="OBJECT")
info = L.scene_info(arm, mesh_obj)
log("final bbox", info["bbox_min"], info["bbox_max"], "height", info["height"], "scale", round(f, 4))

# ---------------------------------------------------------------------------
# Animations: Float / Drift / Loom / Dispel (30 fps, in-place)
# ---------------------------------------------------------------------------
anim = L.Animator(arm)
HOVER = 0.050


def sway(w, ph):
    return math.sin(w + ph)


# ---- Float (96 frames = 3.2 s, loop) ----
def anim_float(t):
    w = 2.0 * math.pi * t
    rot = {
        "pelvis": (1.4 * sway(w, 0.2), 1.2 * sway(w, 0.6), 1.6 * sway(w, 0.0)),
        "spine_01": (1.2 * sway(w, 0.5), -0.8 * sway(w, 0.4), -1.0 * sway(w, 0.3)),
        "chest": (-1.7 * sway(w, 0.8), -0.6 * sway(w, 0.5), -0.8 * sway(w, 0.6)),
        "neck": (1.0 * sway(w, 1.0), 0.4 * sway(w, 0.7), 1.6 * sway(w, 0.4)),
        "head": (1.3 * sway(w, 1.2) + 0.5 * math.sin(2 * w + 0.4), 1.6 * sway(w, 0.9), 3.4 * sway(w, 0.7)),
        "halo": (2.5 * sway(w, 0.3), 8.0 * sway(w, 0.5), 3.0 * sway(w, 0.1)),
        "L_upperarm": (-7.0 + 2.6 * sway(w, 0.3), -9.0 + 2.4 * sway(w, 0.0), 1.5 * sway(w, 0.5)),
        "L_forearm": (-20.0 + 3.5 * sway(w, 0.7), 3.0 * sway(w, 0.2), 0.0),
        "L_hand": (-8.0 + 5.0 * sway(w, 1.0), 0.0, 4.0 * sway(w, 0.4)),
        "R_upperarm": (-6.0 + 2.6 * sway(w, 0.8), 9.0 - 2.4 * sway(w, 0.5), -1.5 * sway(w, 1.0)),
        "R_forearm": (-22.0 + 3.5 * sway(w, 1.2), -3.0 * sway(w, 0.7), 0.0),
        "R_hand": (-8.0 + 5.0 * sway(w, 1.5), 0.0, -4.0 * sway(w, 0.9)),
        "tail_01": (5.0 + 3.0 * sway(w, 0.1), 0.0, 5.0 * sway(w, -0.3)),
        "tail_02": (2.0 * sway(w, -0.3), 0.0, 8.0 * sway(w, -0.8)),
        "tail_03": (3.0 * sway(w, -0.7), 0.0, 10.0 * sway(w, -1.3)),
        "tail_04": (4.0 * sway(w, -1.1), 0.0, 12.0 * sway(w, -1.8)),
    }
    loc = {"root": (0.0, 0.0, 0.0), "pelvis": (0.005 * sway(w, 0.3), 0.004 * sway(w, 0.9), HOVER + 0.030 * sway(w, 0.0) + 0.008 * math.sin(2 * w + 0.6))}
    return {"rot": rot, "loc": loc}


# ---- Drift (80 frames = 2.67 s, loop): gliding roam, leaning forward, robes trailing ----
def anim_drift(t):
    w = 2.0 * math.pi * t
    rot = {
        "pelvis": (7.0 + 1.8 * sway(w, 0.2) + 1.0 * math.sin(2 * w + 0.4), 3.0 * sway(w, 0.5), 4.0 * sway(w, 0.0)),
        "spine_01": (3.5 + 1.0 * sway(2 * w, 0.6), -1.5 * sway(w, 0.5), -2.0 * sway(w, 0.4)),
        "chest": (2.5 + 1.4 * sway(2 * w, 0.9), -1.0 * sway(w, 0.6), -2.4 * sway(w, 0.7)),
        "neck": (-4.0 + 1.0 * sway(w, 0.6), 0.0, 1.8 * sway(w, 0.3)),
        "head": (-6.0 + 1.4 * sway(2 * w, 0.2), 2.0 * sway(w, 0.8), 3.0 * sway(w, 0.5)),
        "halo": (5.0 * sway(w, 0.4), 26.0 * sway(w, 0.1), 4.0 * sway(w, 0.9)),
        "L_upperarm": (16.0 + 4.0 * sway(w, 0.4), -14.0 + 2.5 * sway(w, 0.9), 3.0 * sway(w, 0.2)),
        "L_forearm": (-24.0 + 5.0 * sway(w, 0.8), 4.0 * sway(w, 0.4), 0.0),
        "L_hand": (4.0 + 4.0 * sway(w, 1.1), 0.0, 5.0 * sway(w, 0.6)),
        "R_upperarm": (16.0 + 4.0 * sway(w, 1.0), 14.0 - 2.5 * sway(w, 0.5), -3.0 * sway(w, 0.8)),
        "R_forearm": (-24.0 + 5.0 * sway(w, 1.4), -4.0 * sway(w, 1.0), 0.0),
        "R_hand": (4.0 + 4.0 * sway(w, 1.7), 0.0, -5.0 * sway(w, 1.2)),
        "tail_01": (12.0 + 3.0 * sway(w, 0.2), 0.0, 8.0 * sway(w, -0.4)),
        "tail_02": (6.0 + 3.0 * sway(w, -0.2), 0.0, 11.0 * sway(w, -0.9)),
        "tail_03": (6.0 * sway(w, -0.6), 0.0, 13.0 * sway(w, -1.4)),
        "tail_04": (7.0 * sway(w, -1.0), 0.0, 15.0 * sway(w, -1.9)),
    }
    loc = {"root": (0.0, 0.0, 0.0), "pelvis": (0.030 * sway(w, 0.0), 0.012 * sway(w, 0.7), HOVER + 0.034 + 0.026 * sway(2 * w, 0.3))}
    return {"rot": rot, "loc": loc}


# ---- Loom (48 frames = 1.6 s, loop): alert, leaning in with spread claws, halo spins ----
def anim_loom(t):
    w = 2.0 * math.pi * t
    pulse_w = 0.5 - 0.5 * math.cos(2 * w)  # 0..1..0 twice per loop
    rot = {
        "pelvis": (9.0 + 2.2 * sway(2 * w, 0.2), 1.5 * sway(w, 0.4), 2.5 * sway(w, 0.0)),
        "spine_01": (5.0 + 1.4 * sway(2 * w, 0.5), -1.0 * sway(w, 0.3), -1.5 * sway(w, 0.2)),
        "chest": (4.0 + 1.6 * sway(2 * w, 0.8), -0.8 * sway(w, 0.4), -1.8 * sway(w, 0.5)),
        "neck": (-5.0 + 1.0 * sway(2 * w, 0.9), 0.0, 1.4 * sway(w, 0.2)),
        "head": (-7.0 + 1.5 * sway(2 * w, 1.1), 2.2 * sway(w, 0.7), 2.6 * sway(w, 0.4)),
        "halo": (0.0, 360.0 * t, 0.0),
        "L_upperarm": (-36.0 - 5.0 * pulse_w, -34.0 - 5.0 * sway(w, 0.2), 4.0 * sway(w, 0.5)),
        "L_forearm": (-52.0 - 7.0 * sway(w, 0.6), 6.0, 0.0),
        "L_hand": (-16.0 + 7.0 * sway(2 * w, 0.4), 0.0, 6.0 * sway(w, 0.6)),
        "R_upperarm": (-36.0 - 5.0 * pulse_w, 34.0 + 5.0 * sway(w, 0.7), -4.0 * sway(w, 1.0)),
        "R_forearm": (-52.0 - 7.0 * sway(w, 1.1), -6.0, 0.0),
        "R_hand": (-16.0 + 7.0 * sway(2 * w, 0.9), 0.0, -6.0 * sway(w, 1.1)),
        "tail_01": (10.0 + 4.0 * sway(2 * w, 0.3), 0.0, 7.0 * sway(w, -0.3)),
        "tail_02": (4.0 + 4.0 * sway(2 * w, -0.1), 0.0, 10.0 * sway(w, -0.7)),
        "tail_03": (4.0 * sway(2 * w, -0.5), 0.0, 13.0 * sway(w, -1.1)),
        "tail_04": (5.0 * sway(2 * w, -0.9), 0.0, 16.0 * sway(w, -1.5)),
    }
    loc = {"root": (0.0, 0.0, 0.0), "pelvis": (0.0, -0.020, HOVER + 0.040 + 0.022 * sway(2 * w, 0.0))}
    return {"rot": rot, "loc": loc}


# ---- Dispel (60 frames = 2.0 s, one-shot): recoil -> rise & unravel -> collapse -> settle ----
IDLE0 = anim_float(0.0)
P_NEUTRAL = {"rot": dict(IDLE0["rot"]), "loc": dict(IDLE0["loc"])}


def key_pose(rot_over, pelvis_loc, base=None):
    r = dict(base if base is not None else IDLE0["rot"])
    if rot_over is not None:
        r.update(rot_over)
    return {"rot": r, "loc": {"root": (0.0, 0.0, 0.0), "pelvis": pelvis_loc}}


P_RECOIL = key_pose({
    "pelvis": (-8.0, 0.0, -5.0), "spine_01": (-7.0, 0.0, -4.0), "chest": (-9.0, 0.0, -5.0),
    "neck": (-10.0, 0.0, 4.0), "head": (-18.0, -5.0, 8.0), "halo": (-14.0, 20.0, -10.0),
    "L_upperarm": (-72.0, -38.0, 0.0), "L_forearm": (-48.0, 0.0, 0.0), "L_hand": (-22.0, 0.0, 0.0),
    "R_upperarm": (-64.0, 36.0, 0.0), "R_forearm": (-52.0, 0.0, 0.0), "R_hand": (-22.0, 0.0, 0.0),
    "tail_01": (-6.0, 0.0, 9.0), "tail_02": (-4.0, 0.0, 12.0), "tail_03": (4.0, 0.0, 14.0), "tail_04": (8.0, 0.0, 16.0),
}, (0.0, 0.045, HOVER + 0.055))

P_RISE = key_pose({
    "pelvis": (-12.0, 0.0, 4.0), "spine_01": (-9.0, 0.0, 3.0), "chest": (-11.0, 0.0, 4.0),
    "neck": (-14.0, 0.0, -4.0), "head": (-24.0, 4.0, -6.0), "halo": (-22.0, 80.0, 8.0),
    "L_upperarm": (-118.0, -46.0, 0.0), "L_forearm": (-30.0, 0.0, 0.0), "L_hand": (-28.0, 0.0, 0.0),
    "R_upperarm": (-106.0, 44.0, 0.0), "R_forearm": (-36.0, 0.0, 0.0), "R_hand": (-28.0, 0.0, 0.0),
    "tail_01": (16.0, 0.0, -6.0), "tail_02": (12.0, 0.0, -9.0), "tail_03": (10.0, 0.0, -12.0), "tail_04": (8.0, 0.0, -14.0),
}, (0.0, 0.010, HOVER + 0.270))

P_COLLAPSE = key_pose({
    "pelvis": (17.0, 0.0, 2.0), "spine_01": (14.0, 0.0, 1.0), "chest": (12.0, 0.0, 2.0),
    "neck": (10.0, 0.0, -2.0), "head": (16.0, -3.0, -4.0), "halo": (24.0, 130.0, 6.0),
    "L_upperarm": (-24.0, -12.0, 0.0), "L_forearm": (-64.0, 0.0, 0.0), "L_hand": (-18.0, 0.0, 0.0),
    "R_upperarm": (-22.0, 12.0, 0.0), "R_forearm": (-62.0, 0.0, 0.0), "R_hand": (-18.0, 0.0, 0.0),
    "tail_01": (18.0, 0.0, 5.0), "tail_02": (12.0, 0.0, 8.0), "tail_03": (8.0, 0.0, 10.0), "tail_04": (4.0, 0.0, 10.0),
}, (0.0, 0.005, -0.050))

P_DRIFT_BACK = key_pose({
    "pelvis": (5.0, 0.0, 0.0), "spine_01": (4.0, 0.0, 0.0), "chest": (2.0, 0.0, 0.0),
    "neck": (2.0, 0.0, 0.0), "head": (3.0, 0.0, 0.0), "halo": (8.0, 170.0, 0.0),
    "L_upperarm": (-12.0, -12.0, 0.0), "L_forearm": (-34.0, 0.0, 0.0), "L_hand": (-10.0, 0.0, 0.0),
    "R_upperarm": (-11.0, 12.0, 0.0), "R_forearm": (-33.0, 0.0, 0.0), "R_hand": (-10.0, 0.0, 0.0),
    "tail_01": (8.0, 0.0, 2.0), "tail_02": (4.0, 0.0, 3.0), "tail_03": (2.0, 0.0, 4.0), "tail_04": (2.0, 0.0, 4.0),
}, (0.0, 0.005, 0.005))
# halo end orientation: 170 deg offset would leave the halo rotated after the clip; return it toward 180/0 smoothly
P_DRIFT_BACK["rot"]["halo"] = (4.0, 180.0, 0.0)
# settle back into the exact Float frame-0 pose while the halo completes its 360 degree turn
IDLE0_HALO = IDLE0["rot"]["halo"]
P_SETTLE = key_pose({"halo": (IDLE0_HALO[0], IDLE0_HALO[1] + 360.0, IDLE0_HALO[2])}, IDLE0["loc"]["pelvis"])

DISPEL_KEYS = [(0.0, P_NEUTRAL), (0.20, P_RECOIL), (0.42, P_RISE), (0.62, P_COLLAPSE), (0.82, P_DRIFT_BACK), (1.0, P_SETTLE)]


def anim_dispel(t):
    return smooth_keys(t, DISPEL_KEYS)


anim.bake_action("Float", 96, anim_float, loop=True)
anim.bake_action("Drift", 80, anim_drift, loop=True)
anim.bake_action("Loom", 48, anim_loom, loop=True)
anim.bake_action("Dispel", 60, anim_dispel, loop=False)

arm["asset"] = "xiyi"
arm["name_cn"] = "希夷"
arm["facing_blender"] = "-Y"
arm["facing_gltf"] = "+Z"
arm["height_target_m"] = TARGET_HEIGHT
arm["actions"] = "Float,Drift,Loom,Dispel"

# ---------------------------------------------------------------------------
# Preview scene, save .blend, export GLB, QA summary
# ---------------------------------------------------------------------------
L.add_preview_scene(arm, center=(0, 0, 1.0), radius=2.3, bg=(0.010, 0.014, 0.022), world_strength=0.34,
                    key_color=(0.62, 0.86, 1.0), fill_color=(0.45, 0.55, 0.95), rim_color=(0.45, 0.95, 1.0))
anim.set_active("Float")
scene.frame_set(1)
bpy.context.view_layer.update()

bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
log("SAVED_BLEND", OUT_BLEND)

L.export_glb(OUT_GLB, arm, mesh_obj, ["Float", "Drift", "Loom", "Dispel"])
L.finalize_glb_animations(OUT_GLB)

summary = L.glb_summary(OUT_GLB)
summary["blend_scene"] = {
    "mesh": L.scene_info(arm, mesh_obj),
    "materials": {k: {"name": v.name, "blend_method": getattr(v, "blend_method", None), "texture": (v.node_tree.nodes.get("Image Texture").image.name if v.node_tree.nodes.get("Image Texture") else None)} for k, v in MATS.items()},
    "actions": anim.meta,
    "design": "Xiyi - ancient hovering soul: broken glowing halo, deep hood with cracked pale mask and cyan eye slits, semi-transparent rune-patterned ghost robe with a faint cyan inner glow, spectral hands, lower body dissolving into alpha-blended mist ribbons.",
}
with open(os.path.join(QA_DIR, "xiyi_glb_summary.json"), "w", encoding="utf-8") as fh:
    json.dump(summary, fh, ensure_ascii=False, indent=2)
log("SUMMARY", json.dumps({"tris": summary["tris"], "vertex_records": summary["vertex_records"], "bytes": summary["bytes"],
                           "height": summary["height"], "animations": [a["name"] for a in summary["animations"]],
                           "materials": [(m["name"], m["alphaMode"]) for m in summary["materials"]],
                           "images": len(summary["images"])}, ensure_ascii=False))
log("DONE xiyi")
