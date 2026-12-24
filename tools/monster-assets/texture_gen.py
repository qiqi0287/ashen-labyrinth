#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural baseColor/alpha textures for the two original monsters (Ximang / Xiyi).

Run with any Python that has numpy + Pillow (the bundled DSH runtime Python works):
    python texture_gen.py
Textures are written to ./textures/ and are deterministic (fixed seeds).
No external assets, no network access.
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "textures")
os.makedirs(OUT, exist_ok=True)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-9), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def value_noise(size, cells, rng):
    """Tileable smooth value noise (cells x cells lattice), returns [size,size] in 0..1."""
    cells = max(1, int(cells))
    g = rng.random((cells, cells)).astype(np.float32)
    xs = np.linspace(0.0, cells, size, endpoint=False, dtype=np.float32)
    x0 = np.floor(xs).astype(int) % cells
    x1 = (x0 + 1) % cells
    fx = xs - np.floor(xs)
    fx = fx * fx * (3.0 - 2.0 * fx)
    # separable interpolation (rows = y, cols = x)
    a = g[x0][:, x0] * (1 - fx)[None, :] + g[x0][:, x1] * fx[None, :]
    b = g[x1][:, x0] * (1 - fx)[None, :] + g[x1][:, x1] * fx[None, :]
    return (a * (1 - fx)[:, None] + b * fx[:, None]).astype(np.float32)


def fbm(size, cells, octaves, rng, gain=0.5, lac=2.0):
    total = np.zeros((size, size), np.float32)
    amp = 1.0
    norm = 0.0
    c = cells
    for _ in range(octaves):
        total += amp * value_noise(size, int(round(c)), rng)
        norm += amp
        amp *= gain
        c *= lac
    return total / norm


def weave(size, threads, rng=None):
    """Tileable plain-weave height field in 0..1."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    tx = xx * threads
    ty = yy * threads
    ix = np.floor(tx).astype(int)
    iy = np.floor(ty).astype(int)
    wx = 0.5 + 0.5 * np.sin(2 * np.pi * (tx - np.floor(tx)))
    wy = 0.5 + 0.5 * np.sin(2 * np.pi * (ty - np.floor(ty)))
    over = ((ix + iy) % 2 == 0)
    w = np.where(over, wx, wy)
    if rng is not None:
        w = w * (0.85 + 0.3 * rng.random((size, size)).astype(np.float32))
    return w.astype(np.float32)


def hexcol(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float32)


def mix(a, b, t):
    if np.ndim(a) == 1:
        a = a[None, None, :]
    if np.ndim(b) == 1:
        b = b[None, None, :]
    t = t[..., None] if t.ndim == 2 else t
    return a * (1.0 - t) + b * t


def save_rgb(name, rgb, size):
    rgb = np.clip(rgb, 0.0, 1.0)
    img = Image.fromarray((rgb * 255.0 + 0.5).astype(np.uint8), "RGB")
    if img.size != (size, size):
        img = img.resize((size, size), Image.LANCZOS)
    img.save(os.path.join(OUT, name), optimize=True)
    print("wrote", name, img.size)


def save_rgba(name, rgb, alpha, size):
    rgb = np.clip(rgb, 0.0, 1.0)
    alpha = np.clip(alpha, 0.0, 1.0)
    arr = np.dstack([rgb, alpha[..., None]])
    img = Image.fromarray((arr * 255.0 + 0.5).astype(np.uint8), "RGBA").resize((size, size), Image.LANCZOS)
    img.save(os.path.join(OUT, name), optimize=True)
    print("wrote", name, img.size)


# ---------------------------------------------------------------------------
# Ximang textures
# ---------------------------------------------------------------------------
def make_ximang_bandage(size=1024):
    rng = np.random.default_rng(1101)
    base = hexcol("#9b927d")
    cloth = weave(size, 128, rng)
    fibre = rng.random((size, size)).astype(np.float32)
    col = base[None, None, :] * (0.80 + 0.28 * cloth[..., None]) * (0.92 + 0.14 * fibre[..., None])
    # long soft creases along the wrap direction (vertical in UV = along the bandage length)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    crease = 0.5 + 0.5 * np.sin(2 * np.pi * (xx * 5 + 0.35 * np.sin(2 * np.pi * yy * 2) + 0.15 * np.sin(2 * np.pi * yy * 5)))
    col *= (0.87 + 0.13 * crease[..., None])
    # broad grime / age yellowing
    n1 = fbm(size, 3, 5, rng)
    n2 = fbm(size, 9, 4, rng)
    n3 = fbm(size, 24, 3, rng)
    grime = smoothstep(0.42, 0.74, n1 * 0.65 + n2 * 0.35)
    col = mix(col, col * np.array([0.58, 0.51, 0.42], np.float32), grime * 0.88)
    soot = smoothstep(0.60, 0.84, fbm(size, 6, 4, rng))
    col = mix(col, hexcol("#2b2721"), soot * 0.46)
    # dried blood / rust stains with ragged edges
    stain_src = fbm(size, 3, 5, rng, gain=0.55)
    stain = smoothstep(0.605, 0.675, stain_src + (n3 - 0.5) * 0.07)
    ragged = smoothstep(0.35, 0.62, fbm(size, 22, 3, rng))
    stain = stain * (0.55 + 0.45 * ragged)
    col = mix(col, hexcol("#3f1812"), stain * 0.84)
    darker = smoothstep(0.70, 0.80, stain_src)
    col = mix(col, hexcol("#28120e"), darker * 0.60)
    # grimy dark edge accumulation in creases
    col *= (1.0 - 0.16 * smoothstep(0.62, 0.85, n3 * 0.5 + grime * 0.5))[..., None]
    # small dark specks
    speck = (rng.random((size, size)) > 0.997).astype(np.float32)
    speck_img = Image.fromarray((speck * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    speck = np.asarray(speck_img, np.float32) / 255.0
    col *= (1.0 - 0.55 * np.clip(speck * 3.0, 0, 1))[..., None]
    save_rgb("ximang_bandage.png", col, size)


def make_ximang_skin(size=512):
    rng = np.random.default_rng(1207)
    base = hexcol("#6c6961")
    n1 = fbm(size, 3, 5, rng)
    n2 = fbm(size, 10, 4, rng)
    n3 = fbm(size, 40, 2, rng)
    col = base[None, None, :] * (0.78 + 0.36 * n1[..., None])
    # cold bruised / necrotic mottling
    bruise = smoothstep(0.52, 0.72, n2 * 0.7 + n1 * 0.3)
    col = mix(col, hexcol("#3d4050"), bruise * 0.62)
    sick = smoothstep(0.58, 0.78, n1 * 0.5 + n3 * 0.5)
    col = mix(col, hexcol("#4c4f43"), sick * 0.5)
    # veins: thin ridged noise
    ridged = 1.0 - np.abs(fbm(size, 7, 3, rng) * 2.0 - 1.0)
    veins = smoothstep(0.955, 0.995, ridged) * smoothstep(0.38, 0.68, fbm(size, 4, 2, rng))
    col = mix(col, hexcol("#3a3844"), veins * 0.5)
    col *= (0.9 + 0.16 * n3[..., None])
    save_rgb("ximang_skin.png", col, size)


def make_ximang_cloth(size=512):
    rng = np.random.default_rng(1313)
    base = hexcol("#2f110e")
    cloth = weave(size, 74, rng)
    n1 = fbm(size, 3, 5, rng)
    n2 = fbm(size, 12, 3, rng)
    col = base[None, None, :] * (0.72 + 0.50 * cloth[..., None])
    # worn lighter threads and dusty grime
    worn = smoothstep(0.52, 0.76, n1 * 0.6 + cloth * 0.4)
    col = mix(col, hexcol("#4c2119"), worn * 0.50)
    grime = smoothstep(0.55, 0.80, n2 * 0.5 + (1 - n1) * 0.5)
    col = mix(col, hexcol("#130c0b"), grime * 0.80)
    # dried highlights / stains
    col = mix(col, hexcol("#2a0f0d"), smoothstep(0.6, 0.8, fbm(size, 5, 4, rng)) * 0.45)
    save_rgb("ximang_cloth.png", col, size)


def crack_mask(size, n_cracks, rng, width=1, blur=0.6, dark=1):
    """Tileable-ish crack lines drawn with PIL, returns float mask 0..1."""
    ss = 2
    img = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(img)
    S = size * ss
    for _ in range(n_cracks):
        x = rng.random() * S
        y = rng.random() * S
        ang = rng.random() * np.pi * 2
        pts = [(x, y)]
        steps = int(rng.integers(4, 11))
        for _s in range(steps):
            ang += (rng.random() - 0.5) * 1.3
            step = rng.random() * 0.06 * S + 0.012 * S
            x += np.cos(ang) * step
            y += np.sin(ang) * step
            pts.append((x, y))
            if rng.random() < 0.22:  # branch
                bx, by = x, y
                ba = ang + (rng.random() - 0.5) * 2.0
                bpts = [(bx, by)]
                for _b in range(int(rng.integers(2, 5))):
                    ba += (rng.random() - 0.5) * 1.1
                    bs = rng.random() * 0.03 * S + 0.008 * S
                    bx += np.cos(ba) * bs
                    by += np.sin(ba) * bs
                    bpts.append((bx, by))
                for ox in (-S, 0, S):
                    for oy in (-S, 0, S):
                        d.line([(px + ox, py + oy) for px, py in bpts], fill=255, width=max(1, int(width * ss * 0.65)))
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                d.line([(px + ox, py + oy) for px, py in pts], fill=255, width=width * ss)
    img = img.resize((size, size), Image.LANCZOS)
    if blur > 0:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img, np.float32) / 255.0


def make_ximang_bone(size=512):
    rng = np.random.default_rng(1411)
    base = hexcol("#b3a17e")
    n1 = fbm(size, 4, 5, rng)
    n2 = fbm(size, 16, 3, rng)
    col = base[None, None, :] * (0.80 + 0.30 * n1[..., None]) * (0.94 + 0.12 * n2[..., None])
    # brown stained roots / yellowed patches
    yellow = smoothstep(0.50, 0.78, fbm(size, 3, 5, rng))
    col = mix(col, hexcol("#7b643e"), yellow * 0.66)
    dark = smoothstep(0.60, 0.82, fbm(size, 6, 4, rng))
    col = mix(col, hexcol("#45331f"), dark * 0.6)
    cracks = crack_mask(size, 12, rng, width=1, blur=0.6)
    col = mix(col, hexcol("#3a2c1e"), np.clip(cracks * 1.5, 0, 1) * 0.55)
    pores = (rng.random((size, size)) > 0.9985).astype(np.float32)
    pores = np.asarray(Image.fromarray((pores * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)), np.float32) / 255.0
    col *= (1.0 - 0.5 * np.clip(pores * 3.0, 0, 1))[..., None]
    # subtle vertical enamel streaks
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    streak = 0.5 + 0.5 * np.sin(2 * np.pi * (xx * 11 + 0.2 * np.sin(2 * np.pi * yy * 3)))
    col *= (0.95 + 0.08 * streak[..., None])
    save_rgb("ximang_bone.png", col, size)


# ---------------------------------------------------------------------------
# Xiyi textures
# ---------------------------------------------------------------------------
def draw_glyphs(size, cell=8, seed=7):
    """Tileable sheet of ancient-looking rune glyphs (L mask) + circle lattice."""
    rng = np.random.default_rng(seed)
    ss = 2
    S = size * ss
    img = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(img)
    step = S / cell
    pad = step * 0.20
    lw = max(2, int(SS_THICK * ss))
    for gy in range(cell):
        for gx in range(cell):
            cx = (gx + 0.5) * step
            cy = (gy + 0.5) * step
            x0, y0 = cx - step / 2 + pad, cy - step / 2 + pad
            x1, y1 = cx + step / 2 - pad, cy + step / 2 - pad
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            kind = int(rng.integers(0, 7))
            strokes = []
            if kind == 0:   # horizontal bars
                strokes = [[(x0, y0 + (y1 - y0) * t), (x1, y0 + (y1 - y0) * t)] for t in (0.2, 0.5, 0.8)]
                strokes.append([(mx, y0), (mx, y1)])
            elif kind == 1:  # vertical + hook
                strokes = [[(mx, y0), (mx, y1)], [(mx, y0), (x1, y0 + (y1 - y0) * 0.35)], [(mx, y1), (x0, y1 - (y1 - y0) * 0.3)]]
            elif kind == 2:  # diamond
                strokes = [[(mx, y0), (x1, my), (mx, y1), (x0, my), (mx, y0)], [(x0, my), (x1, my)]]
            elif kind == 3:  # circle + core
                d.ellipse([x0, y0, x1, y1], outline=255, width=lw)
                d.line([(mx, my - step * 0.12), (mx, my + step * 0.12)], fill=255, width=lw)
            elif kind == 4:  # zigzag
                strokes = [[(x0, y0), (mx, my), (x1, y0)], [(x0, y1), (mx, my), (x1, y1)], [(mx, my), (mx, y1)]]
            elif kind == 5:  # T with dot
                strokes = [[(x0, y0), (x1, y0)], [(mx, y0), (mx, y1)]]
                d.ellipse([mx - step * 0.07, y1 - step * 0.14, mx + step * 0.07, y1], fill=255)
            else:            # two brackets
                strokes = [[(x1, y0), (x0, y0), (x0, y1), (x1, y1)], [(mx, my), (x1, my)]]
            for st in strokes:
                d.line(st, fill=255, width=lw, joint="curve")
    img = img.resize((size, size), Image.LANCZOS)
    return np.asarray(img, np.float32) / 255.0


SS_THICK = 1.6


def make_xiyi_robe(size=1024):
    rng = np.random.default_rng(2203)
    base = hexcol("#0c232e")
    cloth = weave(size, 120, rng)
    n1 = fbm(size, 3, 5, rng)
    n2 = fbm(size, 10, 4, rng)
    n3 = fbm(size, 30, 2, rng)
    col = base[None, None, :] * (0.74 + 0.40 * cloth[..., None]) * (0.86 + 0.26 * n1[..., None])
    # faded teal folds / patina
    patina = smoothstep(0.50, 0.78, n2 * 0.65 + n1 * 0.35)
    col = mix(col, hexcol("#18414d"), patina * 0.60)
    # woven glyph bands: 2 rows + border lines (tileable)
    glyph = draw_glyphs(size, cell=6, seed=11)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    band_mask = np.zeros((size, size), np.float32)
    for cy, hh in ((0.24, 0.10), (0.72, 0.07)):
        band_mask = np.maximum(band_mask, smoothstep(hh, hh * 0.82, np.abs(yy - cy) * 1.0))
    border = np.zeros((size, size), np.float32)
    for cy in (0.13, 0.35, 0.63, 0.81):
        border = np.maximum(border, smoothstep(0.006, 0.002, np.abs(yy - cy)))
    glyph_gain = glyph * band_mask
    # make glyphs look thread-worn
    wear = smoothstep(0.30, 0.62, fbm(size, 28, 3, rng))
    glyph_col = hexcol("#79b3ad")
    col = mix(col, glyph_col, np.clip(glyph_gain * (0.45 + 0.35 * wear), 0, 1) * 0.58)
    col = mix(col, hexcol("#7f9f99"), np.clip(border * (0.35 + 0.35 * wear), 0, 1) * 0.40)
    # grime, soot, wear
    grime = smoothstep(0.55, 0.80, n2 * 0.45 + (1 - n1) * 0.55)
    col = mix(col, hexcol("#05131a"), grime * 0.64)
    dust = smoothstep(0.62, 0.84, n3 * 0.6 + patina * 0.4)
    col = mix(col, hexcol("#55334a"), dust * 0.20)
    col *= (0.93 + 0.12 * n3[..., None])
    # v1.9.1 ghost-cloth translucency: a large-scale, tileable alpha variation stays with the robe
    # texture and is exported as the baseColorTexture alpha (no extra material/texture).
    alpha = np.clip(0.36 + 0.45 * n1, 0.50, 0.69)
    save_rgba("xiyi_robe.png", col, alpha, size)


def make_xiyi_mask(size=512):
    rng = np.random.default_rng(2309)
    base = hexcol("#d6d0c0")
    n1 = fbm(size, 3, 5, rng)
    n2 = fbm(size, 14, 3, rng)
    n3 = fbm(size, 40, 2, rng)
    col = base[None, None, :] * (0.82 + 0.26 * n1[..., None]) * (0.96 + 0.08 * n3[..., None])
    # cold blue-grey porcelain shading
    shade = smoothstep(0.45, 0.78, n2 * 0.6 + n1 * 0.4)
    col = mix(col, hexcol("#97a6a8"), shade * 0.45)
    # aged ochre stains
    stain = smoothstep(0.62, 0.85, fbm(size, 4, 5, rng))
    col = mix(col, hexcol("#8d7a5c"), stain * 0.45)
    # fine crack network + stronger principal cracks
    c1 = crack_mask(size, 5, rng, width=1, blur=0.6)
    c2 = crack_mask(size, 20, rng, width=1, blur=0.5)
    col = mix(col, hexcol("#454a4b"), np.clip(c1 * 1.6 + c2 * 0.9, 0, 1) * 0.58)
    save_rgb("xiyi_mask.png", col, size)


def make_xiyi_mist(size=1024):
    """RGBA, u across ribbon (edges fade to alpha 0), v along ribbon (tileable streaks)."""
    rng = np.random.default_rng(2411)
    H = W = size
    # anisotropic noise: stretched along v (rows) -> wispy vertical streaks
    def streak_noise(cells_u, cells_v, octaves=4):
        total = np.zeros((H, W), np.float32)
        amp, norm = 1.0, 0.0
        cu, cv = cells_u, cells_v
        for _ in range(octaves):
            # build stretched lattice noise manually
            gu = rng.random((int(cv), int(cu))).astype(np.float32)
            ys = np.linspace(0, int(cv), H, endpoint=False, dtype=np.float32)
            xs = np.linspace(0, int(cu), W, endpoint=False, dtype=np.float32)
            y0 = np.floor(ys).astype(int) % int(cv); y1 = (y0 + 1) % int(cv)
            x0 = np.floor(xs).astype(int) % int(cu); x1 = (x0 + 1) % int(cu)
            fy = ys - np.floor(ys); fy = fy * fy * (3 - 2 * fy)
            fx = xs - np.floor(xs); fx = fx * fx * (3 - 2 * fx)
            a = gu[y0][:, x0] * (1 - fx)[None, :] + gu[y0][:, x1] * fx[None, :]
            b = gu[y1][:, x0] * (1 - fx)[None, :] + gu[y1][:, x1] * fx[None, :]
            total += amp * (a * (1 - fy)[:, None] + b * fy[:, None])
            norm += amp; amp *= 0.55; cu *= 2; cv *= 2
        return total / norm
    streaks = streak_noise(3, 2, 4)
    fine = streak_noise(10, 7, 3)
    cloud = fbm(size, 4, 4, rng)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32) / size
    edge = np.sin(np.pi * np.clip(xx, 0, 1)) ** 0.75
    # wispy filaments drifting sideways a bit
    wisps = smoothstep(0.34, 0.72, streaks * 0.6 + fine * 0.25 + cloud * 0.15)
    alpha = edge * (0.18 + 0.70 * wisps)
    alpha *= (0.80 + 0.20 * smoothstep(0.25, 0.7, cloud))
    # color: deep teal -> luminous cyan-white at the brightest wisps
    deep = hexcol("#0f4c78")
    mid = hexcol("#2aa5d6")
    glow = hexcol("#9eeeff")
    col = mix(deep[None, None, :] * np.ones((H, W, 1), np.float32), mid, np.clip(wisps * 1.1, 0, 1))
    col = mix(col, glow, smoothstep(0.62, 0.92, wisps * 0.7 + fine * 0.3))
    # subtle vertical fade variation (soft bands) but tileable: use integer cycles
    col *= (0.86 + 0.22 * (0.5 + 0.5 * np.sin(2 * np.pi * (xx * 1 + 0.1 * np.sin(2 * np.pi * yy * 3)))))[..., None]
    save_rgba("xiyi_mist.png", col, alpha, size)


def contact_sheet():
    names = ["ximang_bandage.png", "ximang_skin.png", "ximang_cloth.png", "ximang_bone.png",
             "xiyi_robe.png", "xiyi_mask.png", "xiyi_mist.png"]
    cell = 256
    sheet = Image.new("RGB", (cell * 4, cell * 2), (24, 24, 28))
    for i, n in enumerate(names):
        p = os.path.join(OUT, n)
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        bg = Image.new("RGBA", (cell, cell), (40, 44, 52, 255))
        bg.alpha_composite(im)
        sheet.paste(bg.convert("RGB"), ((i % 4) * cell, (i // 4) * cell))
    sheet.save(os.path.join(OUT, "_contact.png"))
    print("wrote _contact.png")


if __name__ == "__main__":
    make_ximang_bandage()
    make_ximang_skin()
    make_ximang_cloth()
    make_ximang_bone()
    make_xiyi_robe()
    make_xiyi_mask()
    make_xiyi_mist()
    contact_sheet()
