#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Compose the rendered animation tiles / static views into labelled preview sheets.

Run (bundled Python with Pillow):
    python tools/monster-assets/compose_previews.py
Inputs : tools/monster-assets/qa/anim_tiles/*.png  (from render_previews.py --quality final)
         docs/game/monster_assets_preview/<monster>_{front,three_quarter,side,back}.png
Outputs: docs/game/monster_assets_preview/<monster>_anim_<clip>.png and <monster>_turnaround.png
"""
import os
import sys
import json
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(ROOT, "..", ".."))
TILE_DIR = os.path.join(ROOT, "qa", "anim_tiles")
PREVIEW = os.path.join(PROJECT, "docs", "game", "monster_assets_preview")
os.makedirs(PREVIEW, exist_ok=True)

MONSTERS = {
    "ximang": {
        "title": "希盲 Ximang",
        "anims": ["Idle", "Walk", "Run", "Attack"],
        "t": {"Idle": [0.0, 0.25, 0.5, 0.75], "Walk": [0.0, 0.25, 0.5, 0.75], "Run": [0.0, 0.25, 0.5, 0.75], "Attack": [0.03, 0.24, 0.42, 0.60]},
        "cn": {"Idle": "常态 · 呼吸 / 头微晃 / 绷带尾摆", "Walk": "跛行", "Run": "前倾冲刺", "Attack": "前扑双爪抓击（单次）"},
    },
    "xiyi": {
        "title": "希夷 Xiyi",
        "anims": ["Float", "Drift", "Loom", "Dispel"],
        "t": {"Float": [0.0, 0.25, 0.5, 0.75], "Drift": [0.0, 0.25, 0.5, 0.75], "Loom": [0.0, 0.25, 0.5, 0.75], "Dispel": [0.04, 0.22, 0.44, 0.64]},
        "cn": {"Float": "常态悬浮 · 呼吸 / 手臂微动", "Drift": "漫游漂浮", "Loom": "索敌逼近 · 光环旋转", "Dispel": "被驱散 · 后仰上飘再塌缩（单次）"},
    },
}


def font(size, bold=False):
    for p in (("C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc"), "C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf"):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def load_actions(monster):
    p = os.path.join(ROOT, "qa", "%s_glb_summary.json" % monster)
    try:
        d = json.load(open(p, encoding="utf-8"))
        return {k: v for k, v in d.get("blend_scene", {}).get("actions", {}).items()}
    except Exception:
        return {}


def compose_anim_sheet(monster, clip):
    cfg = MONSTERS[monster]
    tiles = [os.path.join(TILE_DIR, "%s_%s_%d.png" % (monster, clip, i)) for i in range(4)]
    if not all(os.path.exists(p) for p in tiles):
        print("missing tiles for", monster, clip, [os.path.exists(p) for p in tiles])
        return None
    ims = [Image.open(p).convert("RGB") for p in tiles]
    T = ims[0].size[0]
    if any(im.size[0] != T for im in ims):
        ims = [im.resize((T, T), Image.LANCZOS) for im in ims]
    header, footer, pad = 62, 46, 0
    W, H = T * 2, header + T * 2 + footer
    sheet = Image.new("RGB", (W, H), (8, 10, 14))
    draw = ImageDraw.Draw(sheet)
    meta = load_actions(monster).get(clip, {})
    dur = meta.get("duration_s")
    loop = meta.get("loop")
    mode = "循环 loop" if loop else "单次 one-shot"
    dur_txt = (("%.2f" % dur).rstrip("0").rstrip(".") + " s") if isinstance(dur, (int, float)) else ""
    draw.text((22, 10), "%s · %s" % (cfg["title"], clip), font=font(27, True), fill=(226, 234, 242))
    sub = "%s  ·  %s%s  ·  30 fps  ·  in-place" % (cfg["cn"][clip], mode, ("  ·  " + dur_txt) if dur_txt else "")
    draw.text((24, 41), sub, font=font(15), fill=(150, 172, 190))
    for i, im in enumerate(ims):
        x = (i % 2) * T
        y = header + (i // 2) * T
        sheet.paste(im, (x, y))
        t = cfg["t"][clip][i]
        label = "t = %.2f  (frame %d)" % (t, int(round(t * (meta.get("frames", 0) - 1))) if meta.get("frames") else int(round(t * 30)))
        tw = draw.textlength(label, font=font(16, True))
        bar = Image.new("RGBA", (int(tw) + 22, 28), (4, 7, 11, 170))
        sheet.paste(Image.alpha_composite(sheet.crop((x + 12, y + T - 40, x + 12 + int(tw) + 22, y + T - 12)).convert("RGBA"), bar).convert("RGB"), (x + 12, y + T - 40))
        draw.text((x + 23, y + T - 38), label, font=font(16, True), fill=(214, 228, 240))
    draw.text((22, H - footer + 12), "灰幕回廊 · 余烬试炼  |  tools/monster-assets  |  rendered from the exported GLB (Blender Cycles, AgX)", font=font(14), fill=(110, 128, 146))
    out = os.path.join(PREVIEW, "%s_anim_%s.png" % (monster, clip.lower()))
    sheet.save(out, optimize=True)
    print("wrote", out, sheet.size)
    return out


def compose_turnaround(monster):
    cfg = MONSTERS[monster]
    names = ["front", "three_quarter", "side", "back"]
    labels = ["正面 front", "四分之三 three-quarter", "侧面 side", "背面 back"]
    paths = [os.path.join(PREVIEW, "%s_%s.png" % (monster, n)) for n in names]
    if not all(os.path.exists(p) for p in paths):
        print("missing static views for", monster)
        return None
    ims = [Image.open(p).convert("RGB") for p in paths]
    T = 600
    ims = [im.resize((T, T), Image.LANCZOS) for im in ims]
    header, footer = 62, 40
    W, H = T * 2, header + T * 2 + footer
    sheet = Image.new("RGB", (W, H), (8, 10, 14))
    draw = ImageDraw.Draw(sheet)
    draw.text((22, 8), "%s · 四视图 turnaround" % cfg["title"], font=font(28, True), fill=(226, 234, 242))
    draw.text((24, 40), "dark-fantasy stylised monster · 正面 = Blender -Y / glTF +Z · height %.2f m" % (2.05 if monster == "ximang" else 1.85), font=font(15), fill=(150, 172, 190))
    for i, im in enumerate(ims):
        x, y = (i % 2) * T, header + (i // 2) * T
        sheet.paste(im, (x, y))
        draw.text((x + 16, y + 12), labels[i], font=font(18, True), fill=(222, 232, 242))
    draw.text((22, H - footer + 10), "灰幕回廊 · 余烬试炼  |  tools/monster-assets  |  rendered from the exported GLB (Blender Cycles, AgX)", font=font(14), fill=(110, 128, 146))
    out = os.path.join(PREVIEW, "%s_turnaround.png" % monster)
    sheet.save(out, optimize=True)
    print("wrote", out, sheet.size)
    return out


if __name__ == "__main__":
    for monster in ("ximang", "xiyi"):
        for clip in MONSTERS[monster]["anims"]:
            compose_anim_sheet(monster, clip)
        compose_turnaround(monster)
