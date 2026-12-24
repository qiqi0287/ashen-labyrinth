# -*- coding: utf-8 -*-
"""Shared procedural modelling / rigging / animation helpers for the Ashen Corridor monsters.

Used by build_ximang.py and build_xiyi.py inside Blender 4.5 headless.
Geometry is generated from code (tubes, ellipsoids, ribbons, wrapped bands) and skinned
analytically (explicit per-ring weights), so no external assets or auto-weights are needed.
"""
import bpy
import math
import os
import json
import struct
import time
from mathutils import Vector, Matrix, Euler, Quaternion

DEG = math.pi / 180.0
T0 = time.time()


def log(*a):
    print("[MONSTER %6.1fs]" % (time.time() - T0), *a, flush=True)


# ---------------------------------------------------------------------------
# Small math helpers
# ---------------------------------------------------------------------------
def clamp(x, a=0.0, b=1.0):
    return a if x < a else (b if x > b else x)


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = clamp(t)
    return t * t * (3.0 - 2.0 * t)


def ease_in_out(t):
    return smooth(t)


def pulse(t):
    """0 -> 1 -> 0 over t in [0,1] (smooth)."""
    return math.sin(math.pi * clamp(t)) ** 2


def srgb_to_linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def hex_lin(h, a=1.0):
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), a)


def chain_weights(t, bones, ease=False):
    """Linear 2-bone blend along a bone chain. t in [0,1]; bones ordered along the chain."""
    if len(bones) == 1:
        return {bones[0]: 1.0}
    t = clamp(t)
    k = t * (len(bones) - 1)
    i = int(math.floor(k))
    if i >= len(bones) - 1:
        return {bones[-1]: 1.0}
    f = k - i
    if ease:
        f = smooth(f)
    if f <= 1e-6:
        return {bones[i]: 1.0}
    return {bones[i]: 1.0 - f, bones[i + 1]: f}


def merge_weights(*ws):
    """Blend several weight dicts by relative scalar factors: merge_weights((wA, 0.3), (wB, 0.7))."""
    out = {}
    total = 0.0
    for w, fac in ws:
        if fac <= 0:
            continue
        total += fac
        for b, x in w.items():
            out[b] = out.get(b, 0.0) + x * fac
    if total > 0:
        out = {b: x / total for b, x in out.items()}
    return out


def norm_weights(w):
    tot = sum(w.values())
    if tot <= 1e-9:
        raise ValueError("empty weights")
    out = {b: x / tot for b, x in w.items() if x / tot > 1e-4}
    # limit to 4 influences, renormalise
    items = sorted(out.items(), key=lambda kv: -kv[1])[:4]
    tot = sum(x for _, x in items)
    return {b: x / tot for b, x in items}


# ---------------------------------------------------------------------------
# Mesh builder
# ---------------------------------------------------------------------------
class MeshBuilder:
    def __init__(self, mat_order):
        self.mat_order = list(mat_order)
        self.verts = []
        self.faces = []
        self.face_uvs = []
        self.face_mat = []
        self.face_smooth = []
        self.vweights = []
        self.piece_stats = []

    def add(self, piece):
        """piece: dict(verts, faces, uvs, weights, mat, smooth=True, name='')"""
        base = len(self.verts)
        verts = piece["verts"]
        weights = piece["weights"]
        if isinstance(weights, dict):
            weights = [weights] * len(verts)
        assert len(weights) == len(verts), (len(weights), len(verts), piece.get("name"))
        for v in verts:
            self.verts.append((float(v[0]), float(v[1]), float(v[2])))
        for w in weights:
            self.vweights.append(norm_weights(w))
        mat_idx = self.mat_order.index(piece["mat"]) if isinstance(piece["mat"], str) else piece["mat"]
        smooth_flag = piece.get("smooth", True)
        faces = piece["faces"]
        uvs = piece.get("uvs")
        for k, f in enumerate(faces):
            self.faces.append(tuple(base + i for i in f))
            self.face_uvs.append(list(uvs[k]) if uvs is not None else [(0.0, 0.0)] * len(f))
            self.face_mat.append(mat_idx)
            self.face_smooth.append(smooth_flag)
        tris = sum(max(0, len(f) - 2) for f in faces)
        self.piece_stats.append((piece.get("name", piece["mat"]), len(verts), tris))
        return base

    def tri_count(self):
        return sum(max(0, len(f) - 2) for f in self.faces)


def piece(verts, faces, weights, mat, uvs=None, smooth=True, name="", fix_outward=False):
    if fix_outward:
        faces, uvs = _ensure_outward(verts, faces, uvs)
    return dict(verts=verts, faces=faces, uvs=uvs, weights=weights, mat=mat, smooth=smooth, name=name)


def _signed_volume(verts, faces):
    vol = 0.0
    for f in faces:
        a = Vector(verts[f[0]])
        for k in range(1, len(f) - 1):
            vol += a.dot(Vector(verts[f[k]]).cross(Vector(verts[f[k + 1]])))
    return vol / 6.0


def _ensure_outward(verts, faces, uvs):
    if _signed_volume(verts, faces) < 0.0:
        faces = [tuple(reversed(f)) for f in faces]
        if uvs is not None:
            uvs = [list(reversed(u)) for u in uvs]
    return faces, uvs


def _tangents(path):
    n = len(path)
    ts = []
    for i in range(n):
        if i == 0:
            t = path[1] - path[0]
        elif i == n - 1:
            t = path[-1] - path[-2]
        else:
            t = path[i + 1] - path[i - 1]
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        ts.append(t.normalized())
    return ts


def _frame(t, ref):
    h = Vector(ref).normalized()
    if abs(t.dot(h)) > 0.97:
        alt = Vector((1, 0, 0)) if abs(t.x) < 0.9 else Vector((0, 1, 0))
        h = alt
    a = t.cross(h)
    if a.length < 1e-7:
        h = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
        a = t.cross(h)
    a.normalize()
    b = a.cross(t).normalized()
    return a, b


# ---------------------------------------------------------------------------
# Primitives
# ---------------------------------------------------------------------------
def tube(path, radii, sides, weights, mat, ref=(0.0, -1.0, 0.0), v_scale=2.0, u_tiles=None,
         cap_start=True, cap_end=True, smooth_shade=True, twist=0.0, name="tube", u_offset=0.0, v_offset=0.0):
    """Closed lofted tube along a polyline. radii: scalar or (r_a, r_b) along frame axes a/b."""
    path = [Vector(p) for p in path]
    n = len(path)
    rr = []
    for r in radii:
        if isinstance(r, (int, float)):
            rr.append((float(r), float(r)))
        else:
            rr.append((float(r[0]), float(r[1])))
    if isinstance(weights, dict):
        weights = [weights] * n
    if callable(weights):
        weights = [weights(p) for p in path]
    assert len(weights) == n, "weights length mismatch"
    tans = _tangents(path)
    frames = []
    for i in range(n):
        t = tans[i]
        if i == 0:
            a, b = _frame(t, ref)
        else:
            # keep frame smoothly aligned with reference hint (recompute; robust for our paths)
            a, b = _frame(t, ref)
        frames.append((a, b))
    lens = [0.0]
    for i in range(1, n):
        lens.append(lens[-1] + (path[i] - path[i - 1]).length)
    if u_tiles is None:
        mean_r0 = sum(r[0] for r in rr) / n
        mean_r1 = sum(r[1] for r in rr) / n
        circ = math.pi * (mean_r0 + mean_r1)
        u_tiles = max(1, int(round(circ * v_scale)))
    verts = []
    vweights = []
    rings = []
    ring_uv_u = []
    for i in range(n):
        a, b = frames[i]
        r0, r1 = rr[i]
        ring = []
        for j in range(sides):
            ang = 2.0 * math.pi * j / sides + twist * i
            p = path[i] + a * (r0 * math.cos(ang)) + b * (r1 * math.sin(ang))
            ring.append(len(verts))
            verts.append(p)
            vweights.append(weights[i])
        rings.append(ring)
    faces = []
    uvs = []
    for i in range(n - 1):
        v0 = lens[i] * v_scale + v_offset
        v1 = lens[i + 1] * v_scale + v_offset
        for j in range(sides):
            j2 = (j + 1) % sides
            u0 = u_offset + u_tiles * j / sides
            u1 = u_offset + u_tiles * (j + 1) / sides
            faces.append((rings[i][j], rings[i + 1][j], rings[i + 1][j2], rings[i][j2]))
            uvs.append([(u0, v0), (u0, v1), (u1, v1), (u1, v0)])
    if cap_start:
        c = len(verts)
        verts.append(path[0].copy())
        vweights.append(weights[0])
        for j in range(sides):
            j2 = (j + 1) % sides
            faces.append((c, rings[0][j], rings[0][j2]))
            uvs.append([(0.5, 0.5), (u_tiles * j / sides, 0.0), (u_tiles * (j + 1) / sides, 0.0)])
    if cap_end:
        c = len(verts)
        verts.append(path[-1].copy())
        vweights.append(weights[-1])
        for j in range(sides):
            j2 = (j + 1) % sides
            faces.append((c, rings[-1][j2], rings[-1][j]))
            uvs.append([(0.5, 0.5), (u_tiles * (j + 1) / sides, 1.0), (u_tiles * j / sides, 1.0)])
    closed = cap_start and cap_end
    if closed:
        faces, uvs = _ensure_outward(verts, faces, uvs)
    return piece(verts, faces, vweights, mat, uvs, smooth_shade, name)


def capsule(p0, p1, r0, r1, sides, weights, mat, ref=(0.0, -1.0, 0.0), n_mid=1, v_scale=2.0, name="capsule", bend=(0, 0, 0)):
    p0 = Vector(p0)
    p1 = Vector(p1)
    path = []
    radii = []
    for i in range(n_mid + 2):
        t = i / (n_mid + 1)
        p = p0.lerp(p1, t)
        # optional bend (offset bulging along the middle)
        if bend != (0, 0, 0):
            p = p + Vector(bend) * math.sin(math.pi * t)
        path.append(p)
        radii.append(lerp(r0, r1, t))
    if isinstance(weights, dict):
        weights = [weights] * len(path)
    return tube(path, radii, sides, weights, mat, ref=ref, v_scale=v_scale, name=name)


def ellipsoid(center, radii, weights, mat, seg=14, rings=8, rot=None, u_tiles=2, v_tiles=2,
              smooth_shade=True, name="ellipsoid", u_offset=0.0, v_offset=0.0):
    """UV-sphere style ellipsoid. rot: 3x3 Matrix or (rx,ry,rz) degrees (world axes)."""
    center = Vector(center)
    if isinstance(radii, (int, float)):
        radii = (radii, radii, radii)
    rx, ry, rz = radii
    R = None
    if rot is not None:
        if isinstance(rot, Matrix):
            R = rot.to_3x3()
        else:
            R = Euler((rot[0] * DEG, rot[1] * DEG, rot[2] * DEG), "XYZ").to_matrix()
    if callable(weights):
        wf = weights
    else:
        wf = lambda p: weights

    def place(p):
        q = Vector((p.x * rx, p.y * ry, p.z * rz))
        if R is not None:
            q = R @ q
        return center + q

    verts = []
    vweights = []
    # top pole
    ptop = place(Vector((0, 0, 1)))
    verts.append(ptop)
    vweights.append(wf(ptop))
    ring_ids = []
    for k in range(1, rings):
        lat = math.pi * k / rings
        sl, cl = math.sin(lat), math.cos(lat)
        ids = []
        for j in range(seg):
            lon = 2.0 * math.pi * j / seg
            p = place(Vector((sl * math.cos(lon), sl * math.sin(lon), cl)))
            ids.append(len(verts))
            verts.append(p)
            vweights.append(wf(p))
        ring_ids.append(ids)
    pbot = place(Vector((0, 0, -1)))
    bot_id = len(verts)
    verts.append(pbot)
    vweights.append(wf(pbot))
    faces = []
    uvs = []

    def uv(j, k):
        return (u_offset + u_tiles * j / seg, v_offset + v_tiles * (1.0 - k / rings))

    for j in range(seg):
        j2 = (j + 1) % seg
        faces.append((0, ring_ids[0][j], ring_ids[0][j2]))
        uvs.append([uv(j + 0.5, 0), uv(j, 1), uv(j + 1, 1)])
    for k in range(len(ring_ids) - 1):
        ra = ring_ids[k]
        rb = ring_ids[k + 1]
        for j in range(seg):
            j2 = (j + 1) % seg
            faces.append((ra[j], rb[j], rb[j2], ra[j2]))
            uvs.append([uv(j, k + 1), uv(j, k + 2), uv(j + 1, k + 2), uv(j + 1, k + 1)])
    kl = len(ring_ids)
    for j in range(seg):
        j2 = (j + 1) % seg
        faces.append((bot_id, ring_ids[-1][j2], ring_ids[-1][j]))
        uvs.append([uv(j + 0.5, rings), uv(j + 1, kl), uv(j, kl)])
    faces, uvs = _ensure_outward(verts, faces, uvs)
    return piece(verts, faces, vweights, mat, uvs, smooth_shade, name)


def ribbon(path, width_dirs, widths, thickness, weights, mat, u_tiles=1.0, v_scale=2.0,
           smooth_shade=True, name="ribbon", u0=0.0, u1=1.0, v_offset=0.0, caps=True, twists=None):
    """Closed thin ribbon (4-corner extruded strip) along a polyline.
    path: centers; width_dirs: unit-ish vectors (one per point or one for all); widths: scalar/list; thickness > 0."""
    path = [Vector(p) for p in path]
    n = len(path)
    if isinstance(width_dirs, (list, tuple)) and len(width_dirs) == n and hasattr(width_dirs[0], "__len__"):
        wds = [Vector(w).normalized() for w in width_dirs]
    else:
        wds = [Vector(width_dirs).normalized()] * n
    if isinstance(widths, (int, float)):
        widths = [float(widths)] * n
    elif callable(widths):
        widths = [widths(i / (n - 1)) for i in range(n)]
    if isinstance(weights, dict):
        weights = [weights] * n
    if callable(weights):
        weights = [weights(i / (n - 1)) for i in range(n)]
    tans = _tangents(path)
    lens = [0.0]
    for i in range(1, n):
        lens.append(lens[-1] + (path[i] - path[i - 1]).length)
    verts = []
    vweights = []
    corners = []  # per i: 4 vertex ids (+N+W, +N-W, -N-W, -N+W)
    for i in range(n):
        T = tans[i]
        W = wds[i]
        if twists is not None:
            ang = twists[i]
            # rotate W around T
            W = (Quaternion(T, ang) @ W).normalized()
        N = T.cross(W)
        if N.length < 1e-7:
            N = Vector((0, 0, 1))
        N.normalize()
        C = path[i]
        hw = widths[i] * 0.5
        ht = thickness * 0.5
        pts = [C + N * ht + W * hw, C + N * ht - W * hw, C - N * ht - W * hw, C - N * ht + W * hw]
        ids = []
        for p in pts:
            ids.append(len(verts))
            verts.append(p)
            vweights.append(weights[i])
        corners.append(ids)
    faces = []
    uvs = []

    def vcoord(i):
        return lens[i] * v_scale + v_offset

    for i in range(n - 1):
        a = corners[i]
        b = corners[i + 1]
        v0, v1 = vcoord(i), vcoord(i + 1)
        # top (+N)
        faces.append((a[0], a[1], b[1], b[0]))
        uvs.append([(u1, v0), (u0, v0), (u0, v1), (u1, v1)])
        # bottom (-N)
        faces.append((a[2], a[3], b[3], b[2]))
        uvs.append([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
        # side +W
        faces.append((a[0], a[3], b[3], b[0]))
        uvs.append([(0.04, v0), (0.0, v0), (0.0, v1), (0.04, v1)])
        # side -W
        faces.append((a[1], a[2], b[2], b[1]))
        uvs.append([(0.04, v0), (0.0, v0), (0.0, v1), (0.04, v1)])
    if caps:
        a = corners[0]
        b = corners[-1]
        v0 = vcoord(0)
        v1 = vcoord(n - 1)
        faces.append((a[0], a[3], a[2], a[1]))
        uvs.append([(u1, v0), (u0, v0), (u0, v0 + 0.03), (u1, v0 + 0.03)])
        faces.append((b[0], b[1], b[2], b[3]))
        uvs.append([(u1, v1), (u0, v1), (u0, v1 + 0.03), (u1, v1 + 0.03)])
    faces, uvs = _ensure_outward(verts, faces, uvs)
    return piece(verts, faces, vweights, mat, uvs, smooth_shade, name)


def wrap_band(surface_fn, z0, width, thickness, offset, slope_x, slope_y, weights, mat,
              a0=-0.25 * math.pi, a1=2.3 * math.pi, segments=26, phase=0.0, v_scale=2.0,
              u_tiles=1.0, name="wrap", wave=0.0, width_fn=None, z_fn=None, uv_seed=0):
    """A bandage/cloth band wrapped around a body-of-revolution-ish surface.
    surface_fn(z) -> (cx, cy, rx, ry). Front is -Y at phase 0. Band runs a0..a1 (radians)."""
    path = []
    widths = []
    for i in range(segments + 1):
        t = i / segments
        a = a0 + (a1 - a0) * t + phase
        cx, cy, rx, ry = surface_fn(z0)
        x0 = rx * math.sin(a)
        y0 = -ry * math.cos(a)
        z = (z_fn(t) if z_fn else z0) + slope_x * x0 + slope_y * y0 + wave * math.sin(3.0 * a + phase * 2.0)
        cx2, cy2, rx2, ry2 = surface_fn(z)
        x = cx2 + (rx2 + offset) * math.sin(a)
        y = cy2 - (ry2 + offset) * math.cos(a)
        path.append(Vector((x, y, z)))
        widths.append(width * (width_fn(t) if width_fn else 1.0))
    if callable(weights):
        weights = [weights(p) for p in path]
    us = _hash(uv_seed * 1.37 + 0.11) * 1.0
    vs = _hash(uv_seed * 2.71 + 0.37) * 2.0
    return ribbon(path, [(0, 0, 1)] * len(path), widths, thickness, weights, mat,
                  u_tiles=u_tiles, v_scale=v_scale, name=name, u0=us, u1=us + u_tiles, v_offset=vs)


def arc_band(center, radii, u_axis, v_axis, angle0_deg, angle1_deg, n_pts, width, thickness, offset,
             weights, mat, width_scalar_fn=None, v_scale=2.0, name="arc", uv_seed=0):
    """Strip hugging an ellipsoid along an arc in the plane spanned by u_axis / v_axis."""
    center = Vector(center)
    radii = Vector(radii)
    u = Vector(u_axis).normalized()
    v = Vector(v_axis).normalized()
    path = []
    wdirs = []
    widths = []
    for i in range(n_pts):
        t = i / (n_pts - 1)
        ang = lerp(angle0_deg, angle1_deg, t) * DEG
        dirv = (u * math.cos(ang) + v * math.sin(ang))
        core = Vector((dirv.x * radii.x, dirv.y * radii.y, dirv.z * radii.z))
        P = center + core
        rad = P - center
        if rad.length < 1e-7:
            rad = dirv
        rad.normalize()
        path.append(P + rad * offset)
        T = (center + Vector(((u * -math.sin(ang) + v * math.cos(ang)).x * radii.x,
                              (u * -math.sin(ang) + v * math.cos(ang)).y * radii.y,
                              (u * -math.sin(ang) + v * math.cos(ang)).z * radii.z))) - P
        Tn = T.normalized()
        W = Tn.cross(rad)
        if W.length < 1e-6:
            W = Vector((0, 1, 0))
        wdirs.append(W.normalized())
        widths.append(width * (width_scalar_fn(t) if width_scalar_fn else 1.0))
    if callable(weights):
        weights = [weights(i / (n_pts - 1)) for i in range(n_pts)]
    us = _hash(uv_seed * 1.37 + 0.11)
    vs = _hash(uv_seed * 2.71 + 0.37) * 2.0
    return ribbon(path, wdirs, widths, thickness, weights, mat, v_scale=v_scale, name=name, u0=us, u1=us + 1.0, v_offset=vs)


def boundary_loops(faces):
    """Ordered boundary loops of a (possibly open) mesh given by faces."""
    from collections import defaultdict
    edge_faces = defaultdict(list)
    for fi, f in enumerate(faces):
        L = len(f)
        for k in range(L):
            a, b = f[k], f[(k + 1) % L]
            edge_faces[(min(a, b), max(a, b))].append((a, b, fi))
    nxt = defaultdict(list)
    for key, lst in edge_faces.items():
        if len(lst) == 1:
            a, b, fi = lst[0]
            nxt[a].append(b)
    loops = []
    used = set()
    for start in list(nxt.keys()):
        if start in used:
            continue
        loop = [start]
        used.add(start)
        cur = start
        while True:
            candidates = [b for b in nxt.get(cur, []) if b not in used]
            if not candidates:
                break
            nxtv = candidates[0]
            loop.append(nxtv)
            used.add(nxtv)
            if nxtv == start:
                break
            cur = nxtv
        if len(loop) > 3:
            if loop[-1] == loop[0]:
                loop = loop[:-1]
            loops.append(loop)
    return loops


def grid_surface(rows, cols, pos_fn, skip_fn, weight_fn, mat, uv_fn, name="grid", flip=False):
    """Open parametric grid surface. pos_fn(r,c) -> point, where r in 0..rows, c in 0..cols-1 (c wraps)."""
    verts = []
    vweights = []
    ids = [[0] * cols for _ in range(rows + 1)]
    for r in range(rows + 1):
        for c in range(cols):
            p = Vector(pos_fn(r, c))
            ids[r][c] = len(verts)
            verts.append(p)
            vweights.append(weight_fn(p, r, c))
    faces = []
    uvs = []
    for r in range(rows):
        for c in range(cols):
            c2 = (c + 1) % cols
            if skip_fn(r, c):
                continue
            f = (ids[r][c], ids[r][c2], ids[r + 1][c2], ids[r + 1][c])
            if flip:
                f = tuple(reversed(f))
            faces.append(f)
            uvs.append([uv_fn(r, c), uv_fn(r, c + 1), uv_fn(r + 1, c + 1), uv_fn(r + 1, c)])
    return piece(verts, faces, vweights, mat, uvs, True, name)


def ragged_ribbon(attach, down, right, normal, length, width, thickness, weights, mat, n=8,
                  taper=0.55, rag=0.22, seed=0, twist=0.35, ripple=0.018, v_scale=2.0, name="rag",
                  length_fn=None):
    """A hanging ragged cloth strip built from a ribbon path. weights: dict or callable(t)."""
    attach = Vector(attach)
    down = Vector(down).normalized()
    right = Vector(right).normalized()
    normal = Vector(normal).normalized()
    rnd = _hash(seed)
    path = []
    widths = []
    final_dirs = []
    for i in range(n):
        t = i / (n - 1)
        wig = math.sin(t * 3.1 + rnd * 6.0) * rag * 0.5 + math.sin(t * 7.0 + rnd * 2.0) * rag * 0.22
        side = math.sin(t * 2.4 + rnd * 5.0) * ripple * 1.6
        out = math.sin(t * math.pi) * ripple * (0.6 + 0.4 * rnd) + math.sin(t * 4.0 + rnd) * ripple * 0.3
        L = length * (length_fn(t) if length_fn else 1.0)
        p = attach + down * (L * t) + right * (side + wig * 0.05) + normal * out
        path.append(p)
        widths.append(width * lerp(1.0, taper, smooth(t)) * (1.0 + 0.10 * math.sin(t * 5.0 + rnd * 3.0)))
        ang = (rnd - 0.5) * twist * 2.0 * t + 0.15 * math.sin(t * 3.0 + rnd * 4.0)
        final_dirs.append((Matrix.Rotation(ang, 3, down) @ right).normalized())
    return ribbon(path, final_dirs, widths, thickness, weights, mat, v_scale=v_scale, name=name)


def _hash(seed):
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)



def limb_band(p0, p1, t_pos, r_side, r_ref, width, thickness, offset, weights, mat, turns=1.12, slope=0.0,
              n=18, ref=(0.0, -1.0, 0.0), phase=0.0, width_fn=None, v_scale=2.0, name="limbwrap", uv_seed=0):
    """Spiral band wrapping a limb axis p0->p1 (arms / legs / neck)."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    axis = p1 - p0
    T = axis.normalized()
    A, B = _frame(T, ref)
    center = p0 + axis * t_pos
    path = []
    widths = []
    for i in range(n + 1):
        u = i / n
        a = phase + 2.0 * math.pi * turns * u
        axial = slope * (math.cos(a) * r_side) + slope * 0.4 * (math.sin(a) * r_ref)
        P = center + A * ((r_side + offset) * math.cos(a)) + B * ((r_ref + offset) * math.sin(a)) + T * axial
        path.append(P)
        widths.append(width * (width_fn(u) if width_fn else 1.0))
    if callable(weights):
        weights = [weights(i / n) for i in range(n + 1)]
    us = _hash(uv_seed * 1.37 + 0.11)
    vs = _hash(uv_seed * 2.71 + 0.37) * 2.0
    return ribbon(path, [T] * len(path), widths, thickness, weights, mat, u_tiles=1.0, v_scale=v_scale, name=name, u0=us, u1=us + 1.0, v_offset=vs)


def sample_chain(points, n):
    """Catmull-Rom resample of a polyline to n points (endpoints preserved)."""
    pts = [Vector(p) for p in points]
    m = len(pts)
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    segs = m - 1
    out = []
    for k in range(n):
        u = k / (n - 1) * segs
        i = min(int(math.floor(u)), segs - 1)
        f = u - i
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        f2 = f * f
        f3 = f2 * f
        out.append(0.5 * ((2.0 * p1) + (-p0 + p2) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f3))
    return out


def interp_weight_table(table, x):
    """table: list of (x, weight_dict) sorted by x. Linear interpolation; clamps outside."""
    if x <= table[0][0]:
        return dict(table[0][1])
    if x >= table[-1][0]:
        return dict(table[-1][1])
    for i in range(len(table) - 1):
        x0, w0 = table[i]
        x1, w1 = table[i + 1]
        if x0 <= x <= x1:
            f = (x - x0) / (x1 - x0) if x1 > x0 else 0.0
            out = {}
            for b, v in w0.items():
                out[b] = out.get(b, 0.0) + v * (1.0 - f)
            for b, v in w1.items():
                out[b] = out.get(b, 0.0) + v * f
            return {b: v for b, v in out.items() if v > 1e-4}
    return dict(table[-1][1])


def smooth_keys(t, keys):
    """keys: list of (time, value) with value a dict ('rot'/'loc') or number/tuple. Smoothstep interpolation."""
    if t <= keys[0][0]:
        return keys[0][1]
    if t >= keys[-1][0]:
        return keys[-1][1]
    for i in range(len(keys) - 1):
        t0, v0 = keys[i]
        t1, v1 = keys[i + 1]
        if t0 <= t <= t1:
            f = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
            f = f * f * (3.0 - 2.0 * f)
            if isinstance(v0, dict):
                out = {}
                for sec in ("rot", "loc"):
                    a = v0.get(sec) or {}
                    b = v1.get(sec) or {}
                    names = set(a.keys()) | set(b.keys())
                    res = {}
                    for nme in names:
                        pa = a.get(nme, (0.0, 0.0, 0.0))
                        pb = b.get(nme, (0.0, 0.0, 0.0))
                        res[nme] = tuple(pa[k] + (pb[k] - pa[k]) * f for k in range(3))
                    if res:
                        out[sec] = res
                return out
            if isinstance(v0, (int, float)):
                return v0 + (v1 - v0) * f
            return tuple(v0[k] + (v1[k] - v0[k]) * f for k in range(len(v0)))
    return keys[-1][1]


# ---------------------------------------------------------------------------
# Blender object helpers
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = 30
    sc.render.fps_base = 1.0
    return sc


def make_material(name, color_hex=None, roughness=0.8, metallic=0.0, emission_hex=None, emission_strength=0.0,
                  texture_path=None, alpha_blend=False, double_sided=False, alpha_from_texture=False,
                  emission_from_texture=False, base_alpha=1.0, specular=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    if color_hex:
        bsdf.inputs["Base Color"].default_value = hex_lin(color_hex)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    # NOTE: "Specular IOR Level" is intentionally left at its default (0.5) so the exporter
    # does not need the KHR_materials_specular extension; plain metallic-roughness PBR only.
    tex_node = None
    if texture_path:
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = bpy.data.images.load(texture_path, check_existing=True)
        tex_node.image.colorspace_settings.name = "sRGB"
        tex_node.location = (-420, 200)
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    if emission_hex:
        bsdf.inputs["Emission Color"].default_value = hex_lin(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if emission_from_texture and tex_node is not None:
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha_blend or alpha_from_texture:
        if tex_node is not None:
            nt.links.new(tex_node.outputs["Alpha"], bsdf.inputs["Alpha"])
        bsdf.inputs["Alpha"].default_value = base_alpha
    if alpha_blend:
        try:
            mat.blend_method = "BLEND"
        except Exception as e:
            log("blend_method", e)
        try:
            mat.surface_render_method = "BLENDED"
        except Exception as e:
            log("surface_render_method", e)
        try:
            mat.show_transparent_back = True
        except Exception:
            pass
    mat.use_backface_culling = not double_sided
    mat["gltf_double_sided"] = bool(double_sided)
    return mat


def build_armature(name, bone_specs, collection=None):
    """bone_specs: list of (name, head, tail, parent_or_None, deform_bool). Returns armature object."""
    arm_data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, arm_data)
    (collection or bpy.context.scene.collection).objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = {}
    for spec in bone_specs:
        bname, head, tail, parent = spec[0], spec[1], spec[2], spec[3]
        deform = spec[4] if len(spec) > 4 else True
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.roll = 0.0
        if parent:
            eb.parent = ebs[parent]
            eb.use_connect = False
        eb.use_deform = deform
        ebs[bname] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.show_in_front = True
    arm_data.display_type = "OCTAHEDRAL"
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


def finalize_mesh(mb, name, arm, collection=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(mb.verts, [], mb.faces)
    mesh.update()
    # materials in mat_order
    for mname in mb.mat_order:
        mesh.materials.append(bpy.data.materials[mname])
    # per-polygon data
    for p, mi, sm in zip(mesh.polygons, mb.face_mat, mb.face_smooth):
        p.material_index = mi
        p.use_smooth = sm
    # UVs
    uv = mesh.uv_layers.new(name="UVMap")
    data = uv.data
    li = 0
    for k, f in enumerate(mb.faces):
        fuv = mb.face_uvs[k]
        for c in range(len(f)):
            data[li].uv = fuv[c]
            li += 1
    mesh.uv_layers.active = uv
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.scene.collection).objects.link(obj)
    # vertex groups (batched by weight)
    groups = {}
    batches = {}
    for vi, w in enumerate(mb.vweights):
        for b, x in w.items():
            if b not in groups:
                groups[b] = obj.vertex_groups.new(name=b)
            key = (b, round(x, 5))
            batches.setdefault(key, []).append(vi)
    for (b, x), idxs in batches.items():
        groups[b].add(idxs, x, "REPLACE")
    obj.parent = arm
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    mod.use_vertex_groups = True
    # mesh stats
    mesh.calc_loop_triangles()
    log("MESH", name, "verts", len(mesh.vertices), "tris", len(mesh.loop_triangles), "materials", len(mesh.materials), "groups", len(groups))
    return obj


def scene_info(arm, mesh_obj):
    bbox = [Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))]
    for v in mesh_obj.data.vertices:
        p = mesh_obj.matrix_world @ v.co
        for i in range(3):
            bbox[0][i] = min(bbox[0][i], p[i])
            bbox[1][i] = max(bbox[1][i], p[i])
    return {
        "verts": len(mesh_obj.data.vertices),
        "tris": sum(len(p.vertices) - 2 for p in mesh_obj.data.polygons),
        "bbox_min": [round(x, 4) for x in bbox[0]],
        "bbox_max": [round(x, 4) for x in bbox[1]],
        "height": round(bbox[1].z - bbox[0].z, 4),
        "bones": len(arm.data.bones),
    }


# ---------------------------------------------------------------------------
# Animation baking
# ---------------------------------------------------------------------------
class Animator:
    def __init__(self, arm):
        self.arm = arm
        if arm.animation_data is None:
            arm.animation_data_create()
        self.rest_R = {b.name: b.matrix_local.to_3x3().normalized() for b in arm.data.bones}
        self.bone_names = [b.name for b in arm.data.bones]
        self.meta = {}

    def _reset(self):
        for pb in self.arm.pose.bones:
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

    def apply_pose(self, pose):
        """pose: {'rot': {bone: (rx,ry,rz) deg world-aligned}, 'loc': {bone: (dx,dy,dz) m world-aligned}}"""
        self._reset()
        for bname, ang in (pose.get("rot") or {}).items():
            rx, ry, rz = ang
            R0 = self.rest_R[bname]
            D = Euler((rx * DEG, ry * DEG, rz * DEG), "XYZ").to_matrix()
            self.arm.pose.bones[bname].rotation_quaternion = (R0.inverted() @ D @ R0).to_quaternion()
        for bname, off in (pose.get("loc") or {}).items():
            R0 = self.rest_R[bname]
            self.arm.pose.bones[bname].location = R0.inverted() @ Vector(off)

    def bake_action(self, name, n_frames, pose_fn, loop=True, loc_bones=("root", "pelvis")):
        """Keys every frame from 1 to n_frames+1. For loops the last frame repeats the first."""
        ad = self.arm.animation_data
        ad.action = None
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        ad.action = act
        try:
            if hasattr(ad, "action_slot") and len(act.slots) == 0:
                slot = act.slots.new(id_type="OBJECT", name=self.arm.name)
                ad.action_slot = slot
        except Exception as e:
            log("slot pre-create skipped", e)
        loc_set = set(loc_bones)
        prev_q = {}
        for f in range(1, n_frames + 2):
            if loop:
                t = ((f - 1) % n_frames) / n_frames
            else:
                t = (f - 1) / n_frames
            pose = pose_fn(t)
            self.apply_pose(pose)
            for pb in self.arm.pose.bones:
                # keep consecutive quaternion keys in the same hemisphere (q and -q encode the same
                # rotation, but a sign flip would break component-wise interpolation between frames)
                q = pb.rotation_quaternion.copy()
                pq = prev_q.get(pb.name)
                if pq is not None and q.dot(pq) < 0.0:
                    q.negate()
                    pb.rotation_quaternion = q
                prev_q[pb.name] = q
                pb.keyframe_insert(data_path="rotation_quaternion", frame=f, group=pb.name)
            for bname in loc_set:
                self.arm.pose.bones[bname].keyframe_insert(data_path="location", frame=f, group=bname)
        # linear interpolation on densely baked keys
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"
        act.use_frame_range = True
        act.frame_start = 1
        act.frame_end = n_frames + 1
        try:
            act.use_cyclic = bool(loop)
        except Exception:
            pass
        act["loop"] = bool(loop)
        act["fps"] = 30
        self.meta[name] = {"frames": n_frames + 1, "duration_s": round(n_frames / 30.0, 4), "loop": bool(loop)}
        log("ACTION", name, "frames", n_frames + 1, "duration", round(n_frames / 30.0, 3), "loop", loop, "fcurves", len(act.fcurves))
        return act

    def set_active(self, name):
        ad = self.arm.animation_data
        act = bpy.data.actions[name]
        ad.action = act
        try:
            slots = list(act.slots)
            if slots:
                ad.action_slot = slots[0]
        except Exception as e:
            log("set_active slot", e)
        return act


# ---------------------------------------------------------------------------
# Preview scene (kept in the .blend; never exported)
# ---------------------------------------------------------------------------
def add_preview_scene(arm, center=(0, 0, 1.0), radius=2.4, ground=True, bg=(0.012, 0.015, 0.02), world_strength=0.35,
                      key_color=(1.0, 0.86, 0.72), fill_color=(0.55, 0.68, 1.0), rim_color=(0.65, 0.8, 1.0)):
    sc = bpy.context.scene
    world = bpy.data.worlds.new("W_MonsterPreview")
    sc.world = world
    world.use_nodes = True
    bg_node = world.node_tree.nodes["Background"]
    bg_node.inputs[0].default_value = (*bg, 1.0)
    bg_node.inputs[1].default_value = world_strength
    col = bpy.data.collections.new("COL_Preview")
    sc.collection.children.link(col)

    def aim(obj, target):
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

    cam_d = bpy.data.cameras.new("CAM_Preview")
    cam = bpy.data.objects.new("CAM_Preview", cam_d)
    col.objects.link(cam)
    cam_d.lens = 55
    cam.location = Vector((radius * 0.95, -radius * 2.0, radius * 0.95))
    aim(cam, center)
    sc.camera = cam

    def area(name, loc, energy, size, color):
        d = bpy.data.lights.new(name, "AREA")
        d.energy = energy
        d.shape = "DISK"
        d.size = size
        d.color = color
        o = bpy.data.objects.new(name, d)
        col.objects.link(o)
        o.location = loc
        aim(o, center)
        return o
    area("LGT_Key", (-2.2, -3.2, center[2] + 2.2), 520, 2.2, key_color)
    area("LGT_Fill", (3.0, -2.0, center[2] + 0.8), 180, 2.6, fill_color)
    area("LGT_Rim", (1.2, 3.0, center[2] + 2.0), 420, 1.8, rim_color)
    if ground:
        import bmesh
        me = bpy.data.meshes.new("PreviewGround")
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=4, size=8.0)
        bm.to_mesh(me)
        bm.free()
        go = bpy.data.objects.new("PreviewGround", me)
        col.objects.link(go)
        gm = bpy.data.materials.new("MAT_PreviewGround")
        gm.use_nodes = True
        b = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = hex_lin("#15181d")
        b.inputs["Roughness"].default_value = 0.62
        me.materials.append(gm)
    return col


# ---------------------------------------------------------------------------
# Export + QA
# ---------------------------------------------------------------------------
def export_glb(glb_path, arm, mesh_obj, actions):
    os.makedirs(os.path.dirname(glb_path), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    arm.hide_render = False
    mesh_obj.hide_render = False
    arm.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_range=False,
        export_force_sampling=True,
        export_anim_slide_to_zero=True,
        export_optimize_animation_size=False,
        export_optimize_animation_keep_anim_armature=True,
        export_anim_single_armature=True,
        export_bake_animation=False,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_skins=True,
        export_morph=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_extras=True,
        export_cameras=False,
        export_lights=False,
        export_def_bones=False,
    )
    log("EXPORTED", glb_path, os.path.getsize(glb_path), "bytes")



def finalize_glb_animations(glb_path):
    """Post-process the exported GLB animation samplers in place:
    - enforce quaternion hemisphere continuity (dot(q[i], q[i-1]) >= 0) per rotation channel
    - snap the last key of every clip to its first key when they already agree within a small
      tolerance, so loop seams and one-shot end poses are numerically exact.
    Only float data inside existing bufferViews is rewritten; file layout/size does not change.
    """
    with open(glb_path, "rb") as fh:
        raw = fh.read()
    magic, version, total = struct.unpack_from("<4sII", raw, 0)
    assert magic == b"glTF"
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    j = json.loads(raw[20:20 + jlen].decode("utf-8"))
    boff = 20 + jlen
    blen, btype = struct.unpack_from("<II", raw, boff)
    bstart = boff + 8
    blob = bytearray(raw[bstart:bstart + blen])
    changed = 0
    for anim in j.get("animations", []):
        for ch in anim.get("channels", []):
            path = ch["target"]["path"]
            if path not in ("rotation", "translation", "scale"):
                continue
            smp = anim["samplers"][ch["sampler"]]
            acc = j["accessors"][smp["output"]]
            assert acc["componentType"] == 5126
            ncomp = {"rotation": 4, "translation": 3, "scale": 3}[path]
            bv = j["bufferViews"][acc["bufferView"]]
            stride = bv.get("byteStride", ncomp * 4)
            base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
            n = acc["count"]
            vals = [list(struct.unpack_from("<" + "f" * ncomp, blob, base + i * stride)) for i in range(n)]
            if n < 2:
                continue
            if path == "rotation":
                for i in range(1, n):
                    if sum(x * y for x, y in zip(vals[i], vals[i - 1])) < 0.0:
                        vals[i] = [-x for x in vals[i]]
                        changed += 1
                dot = abs(sum(x * y for x, y in zip(vals[0], vals[-1])))
                ang = math.degrees(2.0 * math.acos(min(1.0, max(-1.0, dot))))
                if ang < 0.5:
                    sgn = 1.0 if sum(x * y for x, y in zip(vals[0], vals[-2])) >= 0.0 else -1.0
                    vals[-1] = [sgn * x for x in vals[0]]
            else:
                diff = max(abs(x - y) for x, y in zip(vals[0], vals[-1]))
                if diff < 1e-3:
                    vals[-1] = list(vals[0])
            for i, v in enumerate(vals):
                struct.pack_into("<" + "f" * ncomp, blob, base + i * stride, *v)
    new = raw[:bstart] + bytes(blob) + raw[bstart + blen:]
    assert len(new) == len(raw)
    with open(glb_path, "wb") as fh:
        fh.write(new)
    log("GLB animation samplers post-processed (quaternion continuity + exact seams), flips fixed:", changed)


def parse_glb(glb_path):
    with open(glb_path, "rb") as fh:
        magic, ver, total = struct.unpack("<4sII", fh.read(12))
        assert magic == b"glTF"
        clen, ctype = struct.unpack("<II", fh.read(8))
        j = json.loads(fh.read(clen).decode("utf-8"))
        blen, btype = struct.unpack("<II", fh.read(8))
        bin_data = fh.read(blen)
    return j, bin_data, total


def glb_summary(glb_path):
    j, bin_data, total = parse_glb(glb_path)
    acc = j["accessors"]
    anims = []
    for a in j.get("animations", []):
        tmax = 0.0
        for s in a.get("samplers", []):
            A = acc[s["input"]]
            if "max" in A:
                tmax = max(tmax, A["max"][0])
        anims.append({"name": a.get("name"), "duration_s": round(tmax, 4), "channels": len(a.get("channels", []))})
    prims = []
    total_tris = 0
    total_verts = 0
    bb_min = [1e9] * 3
    bb_max = [-1e9] * 3
    for m in j.get("meshes", []):
        for p in m.get("primitives", []):
            pa = p["attributes"]["POSITION"]
            A = acc[pa]
            vc = A["count"]
            tris = int(acc[p["indices"]]["count"] / 3) if "indices" in p else int(vc / 3)
            total_tris += tris
            total_verts += vc
            for i in range(3):
                if "min" in A:
                    bb_min[i] = min(bb_min[i], A["min"][i])
                    bb_max[i] = max(bb_max[i], A["max"][i])
            prims.append({"material": j["materials"][p["material"]]["name"] if "material" in p else None, "tris": tris, "verts": vc,
                          "skinned": "JOINTS_0" in p["attributes"], "has_uv": "TEXCOORD_0" in p["attributes"]})
    mats = []
    for m in j.get("materials", []):
        pm = m.get("pbrMetallicRoughness", {})
        mats.append({
            "name": m.get("name"),
            "alphaMode": m.get("alphaMode", "OPAQUE"),
            "doubleSided": m.get("doubleSided", False),
            "baseColorTexture": pm.get("baseColorTexture", {}).get("index") if "baseColorTexture" in pm else None,
            "baseColorFactor": pm.get("baseColorFactor"),
            "roughness": pm.get("roughnessFactor"), "metallic": pm.get("metallicFactor"),
            "emissiveFactor": m.get("emissiveFactor"),
            "extensions": list(m.get("extensions", {}).keys()),
        })
    images = []
    for im in j.get("images", []):
        bv = j["bufferViews"][im["bufferView"]] if "bufferView" in im else None
        images.append({"name": im.get("name"), "mimeType": im.get("mimeType"), "bytes": bv["byteLength"] if bv else None})
    nodes = []
    for n in j.get("nodes", []):
        if "mesh" in n or "skin" in n or "children" in n:
            nodes.append({"name": n.get("name"), "mesh": n.get("mesh"), "skin": n.get("skin"), "children": n.get("children"), "translation": n.get("translation"), "rotation": n.get("rotation")})
    out = {
        "file": os.path.abspath(glb_path),
        "bytes": total,
        "generator": j.get("asset", {}).get("generator"),
        "extensionsUsed": j.get("extensionsUsed", []),
        "animations": anims,
        "mesh_primitives": prims,
        "tris": total_tris,
        "vertex_records": total_verts,
        "position_bounds_min": [round(x, 4) for x in bb_min],
        "position_bounds_max": [round(x, 4) for x in bb_max],
        "height": round(bb_max[1] - bb_min[1], 4),
        "materials": mats,
        "images": images,
        "texture_count": len(j.get("textures", [])),
        "skins": [{"name": s.get("name"), "joints": len(s.get("joints", []))} for s in j.get("skins", [])],
        "key_nodes": nodes,
        "has_skins": bool(j.get("skins")),
    }
    return out
