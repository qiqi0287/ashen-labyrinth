#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Numeric animation QA on the exported GLBs (no Blender needed).
Checks: loop seam (first == last pose), quaternion continuity (no sign flips), unit quaternions,
root horizontal/vertical motion, and pelvis drift for each clip.
Run:  python tools/monster-assets/qa/glb_anim_qa.py
"""
import os
import json
import math
import struct

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(ROOT, "..", "..", ".."))
GLBS = {
    "ximang": os.path.join(PROJECT, "game", "assets", "models", "monsters", "ximang.glb"),
    "xiyi": os.path.join(PROJECT, "game", "assets", "models", "monsters", "xiyi.glb"),
}
LOOPS = {"Idle", "Walk", "Run", "Float", "Drift", "Loom"}
ONESHOT = {"Attack", "Dispel"}
CSIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
CFMT = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load_glb(path):
    with open(path, "rb") as fh:
        magic, ver, total = struct.unpack("<4sII", fh.read(12))
        clen, ctype = struct.unpack("<II", fh.read(8))
        j = json.loads(fh.read(clen).decode("utf-8"))
        blen, btype = struct.unpack("<II", fh.read(8))
        blob = fh.read(blen)
    return j, blob, total


def read_accessor(j, blob, idx):
    acc = j["accessors"][idx]
    bv = j["bufferViews"][acc["bufferView"]]
    n = NCOMP[acc["type"]]
    ct = acc["componentType"]
    count = acc["count"]
    size = CSIZE[ct] * n
    stride = bv.get("byteStride", size)
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    fmt = "<" + CFMT[ct] * n
    out = []
    for i in range(count):
        vals = struct.unpack_from(fmt, blob, off + i * stride)
        out.append(vals[0] if n == 1 else list(vals))
    return out


def quat_angle(a, b):
    """Numerically stable rotation angle (degrees) between unit quaternions."""
    d = sum(x * y for x, y in zip(a, b))
    if d >= 0:
        qa, qb = a, b
    else:
        qa, qb = a, [-x for x in b]
    diff = math.sqrt(sum((x - y) ** 2 for x, y in zip(qa, qb)))
    summ = math.sqrt(sum((x + y) ** 2 for x, y in zip(qa, qb)))
    return math.degrees(4.0 * math.atan2(diff, summ))


def vec_diff(a, b):
    if isinstance(a, (int, float)):
        return abs(a - b)
    return max(abs(x - y) for x, y in zip(a, b))


def analyse(name, path):
    j, blob, total = load_glb(path)
    nodes = j["nodes"]
    res = {"file": path, "bytes": total, "animations": {}}
    for anim in j.get("animations", []):
        an = anim.get("name")
        info = {"duration_s": 0.0, "channels": len(anim["channels"]), "loop": an in LOOPS, "one_shot": an in ONESHOT}
        max_seam = {"rot_deg": 0.0, "pos_m": 0.0}
        min_qdot = 1.0
        max_qnorm_err = 0.0
        root = {"horiz_range_m": 0.0, "vert_range_m": 0.0}
        pelvis = {"horiz_range_m": 0.0, "vert_range_m": 0.0, "end_to_start_m": 0.0, "horiz_end_to_start_m": 0.0}
        seam_node = None
        for ch in anim["channels"]:
            tgt = ch["target"]
            nname = nodes[tgt["node"]].get("name", "?")
            p = tgt["path"]
            smp = anim["samplers"][ch["sampler"]]
            times = read_accessor(j, blob, smp["input"])
            vals = read_accessor(j, blob, smp["output"])
            info["duration_s"] = max(info["duration_s"], max(times))
            if p == "rotation":
                prev = None
                for v in vals:
                    n = math.sqrt(sum(x * x for x in v))
                    max_qnorm_err = max(max_qnorm_err, abs(n - 1.0))
                    if prev is not None:
                        dot = sum(x * y for x, y in zip(prev, v))
                        min_qdot = min(min_qdot, dot)
                    prev = v
                ang = quat_angle(vals[0], vals[-1])
                if ang > max_seam["rot_deg"]:
                    max_seam["rot_deg"] = ang
                    seam_node = "%s.rotation" % nname
            elif p == "translation":
                d = vec_diff(vals[0], vals[-1])
                if d > max_seam["pos_m"]:
                    max_seam["pos_m"] = d
                    seam_node = "%s.translation" % nname
                xs = [v[0] for v in vals]
                ys = [v[1] for v in vals]
                zs = [v[2] for v in vals]
                hr = max(math.hypot(x - vals[0][0], z - vals[0][2]) for x, y, z in vals)
                vr = max(ys) - min(ys)
                if nname == "root":
                    root = {"horiz_range_m": round(max(hr, max(abs(x - vals[0][0]) for x in xs), max(abs(z - vals[0][2]) for z in zs)), 6), "vert_range_m": round(vr, 6)}
                if nname == "pelvis":
                    horiz = math.sqrt((xs[-1] - xs[0]) ** 2 + (zs[-1] - zs[0]) ** 2)
                    pelvis = {"horiz_range_m": round(max(math.hypot(x - xs[0], z - zs[0]) for x, z in zip(xs, zs)), 4), "vert_range_m": round(vr, 4),
                              "end_to_start_m": round(vec_diff(vals[0], vals[-1]), 6), "horiz_end_to_start_m": round(horiz, 6)}
            elif p == "scale":
                d = vec_diff(vals[0], vals[-1])
                max_seam["pos_m"] = max(max_seam["pos_m"], d)
        info["first_last_pose_diff"] = {"rot_deg": round(max_seam["rot_deg"], 4), "pos_or_scale": round(max_seam["pos_m"], 6), "node": seam_node}
        info["quat_min_consecutive_dot"] = round(min_qdot, 5)
        info["quat_max_norm_error"] = round(max_qnorm_err, 6)
        info["root"] = root
        info["pelvis"] = pelvis
        if an in LOOPS:
            info["loop_seam_ok"] = bool(max_seam["rot_deg"] < 0.1 and max_seam["pos_m"] < 2e-4 and min_qdot > 0.0)
        else:
            info["returns_to_start_pose"] = bool(max_seam["rot_deg"] < 0.1 and max_seam["pos_m"] < 2e-3)
        info["quat_continuity_ok"] = bool(min_qdot > 0.0 and max_qnorm_err < 1e-3)
        info["in_place_ok"] = bool(root["horiz_range_m"] < 1e-6 and root["vert_range_m"] < 1e-6 and info["quat_continuity_ok"])
        res["animations"][an] = info
    res["all_ok"] = all(a["in_place_ok"] and (a.get("loop_seam_ok") or a.get("returns_to_start_pose")) for a in res["animations"].values())
    return res


if __name__ == "__main__":
    out = {}
    ok = True
    for name, path in GLBS.items():
        r = analyse(name, path)
        out[name] = r
        print("===", name, "all_ok=", r["all_ok"])
        for an, a in sorted(r["animations"].items()):
            print("  %-7s dur=%.3fs channels=%d seam_rot=%.4fdeg seam_pos=%.6f min_qdot=%.5f root_h=%.6f pelvis_h=%.4f pelvis_end_start=%.6f %s" % (
                an, a["duration_s"], a["channels"], a["first_last_pose_diff"]["rot_deg"], a["first_last_pose_diff"]["pos_or_scale"],
                a["quat_min_consecutive_dot"], a["root"]["horiz_range_m"], a["pelvis"]["horiz_range_m"], a["pelvis"]["horiz_end_to_start_m"],
                ("loop_ok=%s" % a.get("loop_seam_ok")) if a["loop"] else ("one_shot_end_ok=%s" % a.get("returns_to_start_pose"))))
            ok = ok and a["in_place_ok"] and (a.get("loop_seam_ok") or a.get("returns_to_start_pose"))
    out["all_ok"] = bool(ok)
    json.dump(out, open(os.path.join(ROOT, "anim_qa_report.json"), "w", encoding="utf-8"), indent=2)
    print("ANIM_QA", "PASS" if ok else "FAIL")
