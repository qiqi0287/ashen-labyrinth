#!/usr/bin/env python3
# Render an annotated overhead world map of The Ashen Labyrinth from actual game data.
# Usage: python tools/qa-tools/generate_world_overview_map.py
from pathlib import Path
import json, re, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
LAYOUT = json.loads((ROOT / 'tools/dania-maze/data/maze_layout_v2.json').read_text(encoding='utf-8'))
PLAY = (ROOT / 'game/play/play.js').read_text(encoding='utf-8')
SEALSRC = (ROOT / 'game/play/sealedRooms.js').read_text(encoding='utf-8')

CHESTS = []
for m in re.finditer(r"\{ id: '([^']+)', name: '([^']+)', zone: '([^']+)', pos_m: \[([-0-9.]+), ([-0-9.]+)\]", PLAY):
    CHESTS.append({'id': m.group(1), 'name': m.group(2), 'zone': m.group(3), 'x': float(m.group(4)), 'y': float(m.group(5))})
SHARDS = []
for m in re.finditer(r"\{\s*cell:\s*\[(\d+),\s*(\d+)\](.*?)name:\s*'([^']+)'", PLAY, re.S):
    cellx, celly = int(m.group(1)), int(m.group(2))
    extra = m.group(3)
    pm = re.search(r"pos_m:\s*\[([-0-9.]+),\s*([-0-9.]+)\]", extra)
    x, y = ((float(pm.group(1)), float(pm.group(2))) if pm else ((cellx + .5) * 3, (celly + .5) * 3))
    height = 'core tower top' if 'CORE_TOWER_TOP_Y' in extra else None
    SHARDS.append({'cell': [cellx, celly], 'name': m.group(4), 'x': x, 'y': y, 'height': height})
PASS_THROUGH = set(re.findall(r"'([A-Z]\d+)'", SEALSRC.split('PASS_THROUGH_DOOR_IDS = ')[1].split(']')[0])) if 'PASS_THROUGH_DOOR_IDS' in SEALSRC else set()
SEALS = sorted(set((m.group(1), int(m.group(2)), int(m.group(3))) for m in re.finditer(r"\['([vh])',\s*(\d+),\s*(\d+)\]", SEALSRC)))
assert len(CHESTS) == 7, CHESTS
assert len(SHARDS) == 3, SHARDS
assert len(SEALS) == 21, SEALS

# ---------- layout ----------
W, H = 3200, 2510
MAP = 1800
MX, MY = 96, 330
S = MAP / 96.0
PANEL_X, PANEL_Y, PANEL_W, PANEL_H = 2010, 330, 1094, 2030
BG = (9, 14, 20)
PANEL = (15, 23, 30)
PANEL_EDGE = (48, 67, 78)
TEXT = (228, 235, 239)
MUTED = (154, 172, 183)
DIM = (100, 120, 132)
GOLD = (255, 197, 83)
ORANGE = (255, 139, 61)
RED = (255, 86, 74)
CYAN = (83, 208, 237)
GREEN = (125, 255, 176)
WHITE = (250, 252, 253)
YELLOW = (233, 209, 133)

FONT_DIR = Path('C:/Windows/Fonts')
def font(size, bold=False):
    for name, b in [('msyhbd.ttc' if bold else 'msyh.ttc', bold), ('simhei.ttf', False)]:
        p = FONT_DIR / name
        if p.exists():
            try: return ImageFont.truetype(str(p), size)
            except Exception: pass
    return ImageFont.load_default()

F_TITLE = font(84, True); F_SUB = font(32, False); F_SUB2 = font(25, False)
F_H = font(29, True); F_H2 = font(25, True); F_ROW = font(21, False); F_ROW_B = font(21, True); F_SMALL = font(18, False)
F_ZONE = font(21, False); F_ZONE_B = font(25, True); F_ZONE_BIG = font(27, True)
F_BUILD = font(23, True); F_ICON = font(19, True); F_DOOR = font(17, True); F_EVAC = font(19, True)
F_TINY = font(16, False); F_FOOT = font(18, False)

ZONE_COLORS = {
    'outer_ring': (19, 27, 34), 'inner_ring': (25, 35, 43), 'avenue': (32, 43, 49),
    'corridor': (25, 34, 41), 'evac': (22, 45, 39), 'evac_link': (27, 48, 43),
    'core': (55, 44, 32), 'landmark_plaza': (38, 39, 38), 'open_room': (43, 38, 29),
    'drop_court': (44, 31, 40), 'supply': (36, 39, 29), 'armory': (56, 32, 30),
    'hive': (46, 30, 56), 'hive_throat': (37, 27, 48),
}
PAINT = {
    'core_court': (55, 44, 32), 'n_plaza': (24, 47, 58), 'e_plaza': (58, 34, 27),
    's_plaza': (26, 48, 36), 'w_plaza': (55, 29, 39),
    'bell_court': (48, 45, 32), 'workshop_court': (53, 40, 29),
    'quench_court': (51, 31, 26), 'muster_yard': (39, 43, 29),
    'ne_drop': (57, 37, 25), 'nw_drop': (23, 44, 54), 'sw_drop': (56, 28, 47), 'se_drop': (32, 45, 29),
    'n_evac': (24, 49, 43), 's_evac': (24, 49, 43), 'e_evac': (24, 49, 43), 'w_evac': (24, 49, 43),
}
PRIORITY = {'outer_ring': 0, 'inner_ring': 1, 'avenue': 2, 'corridor': 3, 'evac_link': 4, 'evac': 5,
            'drop_court': 6, 'supply': 7, 'armory': 8, 'hive': 9, 'hive_throat': 10, 'core': 11,
            'landmark_plaza': 12, 'open_room': 13}

def P(x, y):
    return (MX + x * S, MY + (96 - y) * S)
def rect_px(x0, x1, y0, y1):
    a = P(x0, y1); b = P(x1, y0); return (a[0], a[1], b[0], b[1])
def zone_cells(z):
    if z.get('cells'):
        return [(int(c[0]), int(c[1])) for c in z['cells']]
    r = z.get('rect_cells')
    if not r: return []
    x0, x1, y0, y1 = r
    return [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
def zone_rect_world(z):
    r = z.get('rect_cells')
    if r:
        x0, x1, y0, y1 = r
        return (x0 * 3, (x1 + 1) * 3, y0 * 3, (y1 + 1) * 3)
    cells = zone_cells(z); xs = [c[0] for c in cells]; ys = [c[1] for c in cells]
    return (min(xs) * 3, (max(xs) + 1) * 3, min(ys) * 3, (max(ys) + 1) * 3)

# ---------- base image ----------
img = Image.new('RGB', (W, H), BG)
d = ImageDraw.Draw(img)
# subtle background glow
bg = Image.new('RGBA', (W, H), (0, 0, 0, 0)); bd = ImageDraw.Draw(bg)
for i in range(40):
    a = int(2 + i * 0.25)
    bd.ellipse((140 + i * 18, 180 + i * 13, 2300 - i * 18, 2220 - i * 13), outline=(70, 93, 110, 6))
img = Image.alpha_composite(img.convert('RGBA'), bg); d = ImageDraw.Draw(img)

# map backdrop + faint grid
d.rounded_rectangle((MX - 18, MY - 18, MX + MAP + 18, MY + MAP + 18), radius=18, fill=(10, 17, 24, 255), outline=(49, 68, 79), width=2)
for a in range(0, 97, 12):
    x = MX + a * S; y = MY + (96 - a) * S
    d.line([(x, MY), (x, MY + MAP)], fill=(33, 48, 58), width=1)
    d.line([(MX, y), (MX + MAP, y)], fill=(33, 48, 58), width=1)

# floors
features_hidden = []  # placeholder if need
zones_sorted = sorted(LAYOUT['zones'], key=lambda z: PRIORITY.get(z.get('type'), 20))
for z in zones_sorted:
    if z.get('type') in ('outer_ring', 'inner_ring', 'evac_link') and not z.get('cells') and not z.get('rect_cells'):
        continue
    col = PAINT.get(z['id']) or ZONE_COLORS.get(z.get('type'), (30, 40, 47))
    # rings are cells; rect zones fill all at once (keeps floors seamless)
    if z.get('type') in ('outer_ring', 'inner_ring') or z.get('cells'):
        for (cx, cy) in zone_cells(z):
            d.rectangle((MX + cx * 3 * S, MY + (96 - (cy + 1) * 3) * S, MX + (cx + 1) * 3 * S, MY + (96 - cy * 3) * S), fill=col)
    else:
        x0, x1, y0, y1 = zone_rect_world(z)
        if x1 > x0 and y1 > y0:
            d.rectangle(rect_px(x0, x1, y0, y1), fill=col)
# walkable map backdrop outside cells
# map edge dark border
d.rectangle((MX, MY, MX + MAP, MY + MAP), outline=(70, 92, 106), width=2)

# walls
v_walls = LAYOUT['walls']['v']; h_walls = LAYOUT['walls']['h']
wall_col = (178, 190, 194); wall_dark = (2, 7, 11)
for ix in range(len(v_walls)):
    for iy, on in enumerate(v_walls[ix]):
        if on:
            a = P(ix * 3, iy * 3); b = P(ix * 3, (iy + 1) * 3)
            d.line([a, b], fill=wall_dark, width=9)
for ix in range(len(h_walls)):
    for iy, on in enumerate(h_walls[ix]):
        if on:
            a = P(ix * 3, iy * 3); b = P((ix + 1) * 3, iy * 3)
            d.line([a, b], fill=wall_dark, width=9)
for ix in range(len(v_walls)):
    for iy, on in enumerate(v_walls[ix]):
        if on:
            a = P(ix * 3, iy * 3); b = P(ix * 3, (iy + 1) * 3)
            d.line([a, b], fill=wall_col, width=5)
for ix in range(len(h_walls)):
    for iy, on in enumerate(h_walls[ix]):
        if on:
            a = P(ix * 3, iy * 3); b = P((ix + 1) * 3, iy * 3)
            d.line([a, b], fill=wall_col, width=5)
# outer boundary wall
d.rectangle((MX - 7, MY - 7, MX + MAP + 7, MY + MAP + 7), outline=(127, 147, 156), width=10)
# coordinate ticks
for a in range(0, 97, 12):
    x = MX + a * S; y = MY + (96 - a) * S
    d.line([(x, MY + MAP + 8), (x, MY + MAP + 20)], fill=(144, 162, 173), width=2)
    d.text((x, MY + MAP + 27), str(a), font=F_TINY, fill=MUTED, anchor='mt')
    d.line([(MX - 20, y), (MX - 8, y)], fill=(144, 162, 173), width=2)
    d.text((MX - 28, y), str(a), font=F_TINY, fill=MUTED, anchor='rm')
d.text((MX + MAP / 2, MY + MAP + 62), 'X（米）→', font=F_TINY, fill=MUTED, anchor='mt')
# rotated Y axis label
ylab = Image.new('RGBA', (250, 30), (0, 0, 0, 0)); yd = ImageDraw.Draw(ylab)
yd.text((125, 15), 'Y（米） 北 ↑', font=F_TINY, fill=MUTED, anchor='mm')
ylab = ylab.rotate(90, expand=True)
img.alpha_composite(ylab, (38, int(MY + MAP / 2 - 125)))
d = ImageDraw.Draw(img)
# scale bar
sbx, sby = MX + 28, MY + MAP - 48
d.rounded_rectangle((sbx - 12, sby - 34, sbx + 258, sby + 22), radius=10, fill=(9, 15, 22, 220), outline=(45, 64, 76))
d.line([(sbx, sby), (sbx + 24 * S, sby)], fill=WHITE, width=4)
d.line([(sbx, sby - 6), (sbx, sby + 6)], fill=WHITE, width=3); d.line([(sbx + 12 * S, sby - 5), (sbx + 12 * S, sby + 5)], fill=WHITE, width=2); d.line([(sbx + 24 * S, sby - 6), (sbx + 24 * S, sby + 6)], fill=WHITE, width=3)
d.text((sbx, sby - 30), '0', font=F_TINY, fill=MUTED, anchor='mt'); d.text((sbx + 24 * S, sby - 30), '24 m', font=F_TINY, fill=MUTED, anchor='mt')

# zone labels
ROOM_LABELS = {
    'bell_court': (20.1, 62.6), 'workshop_court': (36.2, 32.8), 'quench_court': (71.1, 63.3), 'muster_yard': (69.6, 15.4),
    'core_court': (48.0, 54.5), 'n_plaza': (48.0, 79.0), 'e_plaza': (73.5, 55.6),
    's_plaza': (48.0, 28.2), 'w_plaza': (22.5, 55.6),
    'sw_drop': (7.5, 4.7),
}
SKIP_ZONE_LABEL = {'outer_ring', 'inner_ring', 'hive_throat', 'n_evac_conn', 's_evac_conn', 'e_evac_conn', 'w_evac_conn'}
for z in LAYOUT['zones']:
    if z['id'] in SKIP_ZONE_LABEL: continue
    x0, x1, y0, y1 = zone_rect_world(z)
    if x1 <= x0: continue
    if z['id'] in ROOM_LABELS: lx, ly = ROOM_LABELS[z['id']]
    else: lx, ly = (x0 + x1) / 2, (y0 + y1) / 2
    is_main = z.get('type') in ('open_room', 'landmark_plaza', 'core')
    fp = F_ZONE_BIG if is_main else F_ZONE
    col = (212, 222, 227) if is_main else (143, 163, 174)
    # dark stroke for legibility
    d.text(P(lx, ly), z['name_zh'], font=fp, fill=col, anchor='mm', stroke_width=3, stroke_fill=(8, 13, 19))

# markers (glow) and shapes
markers = Image.new('RGBA', (W, H), (0, 0, 0, 0)); md = ImageDraw.Draw(markers)
labels = Image.new('RGBA', (W, H), (0, 0, 0, 0)); ld = ImageDraw.Draw(labels)

def dash_line(draw, a, b, fill, width, dash=14, gap=9):
    dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy)
    if L < 0.1: return
    ux, uy = dx / L, dy / L; t = 0
    while t < L:
        e = min(L, t + dash)
        draw.line([(a[0] + ux * t, a[1] + uy * t), (a[0] + ux * e, a[1] + uy * e)], fill=fill, width=width)
        t += dash + gap

def pill(draw, xy, text, fnt, fill=(9, 15, 22, 232), outline=None, text_fill=WHITE, pad_x=9, pad_y=5, width=2):
    x, y = xy; bb = draw.textbbox((0, 0), text, font=fnt)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    box = (x - tw / 2 - pad_x, y - th / 2 - pad_y, x + tw / 2 + pad_x, y + th / 2 + pad_y)
    draw.rounded_rectangle(box, radius=8, fill=fill, outline=outline, width=width)
    draw.text((x, y - 1), text, font=fnt, fill=text_fill, anchor='mm')
    return box

def chest_icon(draw, x, y, scale=1.0):
    w, h = 34 * scale, 28 * scale
    # glow halo
    draw.ellipse((x - 25, y - 22, x + 25, y + 25), fill=(255, 179, 67, 36))
    # body
    draw.rounded_rectangle((x - w / 2, y - h / 2 + 3, x + w / 2, y + h / 2), radius=5, fill=(107, 64, 28, 255), outline=GOLD, width=3)
    # lid dome
    draw.pieslice((x - w / 2, y - h / 2 - 3, x + w / 2, y + h / 2 + 10), 180, 360, fill=(139, 87, 36, 255), outline=GOLD, width=3)
    # bands and lock
    draw.rectangle((x - w / 2, y - 1, x + w / 2, y + 4), fill=(215, 152, 49, 255))
    draw.rectangle((x - 5, y - 3, x + 5, y + 10), fill=(247, 202, 104, 255), outline=(76, 47, 21, 255), width=1)
    draw.ellipse((x - 3, y + 1, x + 3, y + 7), fill=(27, 34, 40, 255))

def core_icon(draw, x, y, r=20, color=CYAN):
    draw.ellipse((x - r - 11, y - r - 11, x + r + 11, y + r + 11), fill=(color[0], color[1], color[2], 42))
    draw.ellipse((x - r, y - r, x + r, y + r), fill=(15, 25, 33, 245), outline=color, width=3)
    pts = [(x, y - r), (x + r * .72, y), (x, y + r), (x - r * .72, y)]
    draw.polygon(pts, fill=(42, 91, 104, 255), outline=color)
    draw.line([pts[0], pts[2]], fill=(190, 244, 255, 230), width=2)
    draw.line([pts[3], pts[1]], fill=(190, 244, 255, 230), width=2)
    draw.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(239, 252, 255, 255))

def building_highlight(draw, rect, fill, outline, width=6, radius=14, dashed=False):
    x0, y0, x1, y1 = rect
    if dashed:
        # dashed rectangle
        for a, b in [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]:
            dash_line(draw, a, b, outline, width, dash=10, gap=6)
    else:
        draw.rounded_rectangle((x0, y0, x1, y1), radius=radius, fill=fill, outline=outline, width=width)
        # inner corner ticks
        tick = min(18, max(8, (x1 - x0) * .15))
        c = (255, 198, 120, 230)
        for cx, cy, sx, sy in [(x0, y0, 1, 1), (x1, y0, -1, 1), (x1, y1, -1, -1), (x0, y1, 1, -1)]:
            draw.line([(cx, cy + sy * tick), (cx, cy), (cx + sx * tick, cy)], fill=c, width=3)

# room features: dashed outlines in yellow, subtle fill
for f in LAYOUT.get('room_features', []):
    r = f.get('footprint_rect_m')
    if not r: continue
    x0, y0, x1, y1 = r
    rect = rect_px(x0, x1, y0, y1)
    md.rounded_rectangle(rect, radius=4, fill=(108, 96, 49, 50), outline=YELLOW, width=2)
    # dashed-like inner details drawn as corner brackets
    for a, b in [((rect[0], rect[1]), (rect[2], rect[1])), ((rect[2], rect[1]), (rect[2], rect[3]))]:
        pass

# landmarks filled + outlined (orange highlights)
LANDMARKS = LAYOUT.get('landmarks', [])

for lm in LANDMARKS:
    r = lm.get('footprint_rect_m')
    if not r:
        cx, cy = lm['center_m']; w, h = lm['footprint_m']; x0, x1, y0, y1 = cx - w/2, cx + w/2, cy - h/2, cy + h/2
    else:
        x0, y0, x1, y1 = r
    if lm.get('id') == 'core_spire':
        # Runtime-expanded Core Tower: 19.2 m square footprint centred on the old spire.
        x0, y0, x1, y1 = 43.2, 43.2, 52.8, 52.8
    rect = rect_px(x0, x1, y0, y1)
    building_highlight(md, rect, (255, 138, 56, 52), (255, 157, 78, 255), width=7, radius=10)

# seals (red dashed walls)
for kind, ix, iy in SEALS:
    if kind == 'v': a = P(ix * 3, iy * 3); b = P(ix * 3, (iy + 1) * 3)
    else: a = P(ix * 3, iy * 3); b = P((ix + 1) * 3, iy * 3)
    dash_line(md, a, b, (255, 90, 76, 255), 9, dash=13, gap=8)

# doors
door_label_jobs = []
evac_label_jobs = []
pass_label_jobs = []
for door in LAYOUT['interactive_doors']:
    did = door['id']; edge = door['edge']; portal = door.get('portal') or {}; cx, cy = (portal.get('center_m') or [0, 0])[:2]
    if door.get('group') == 'phase3_evac':
        # boundary evacuation gate; big green line
        # determine boundary segment orientation from edge
        if edge[1] in ('N', 'S'):
            a = P(cx - 5.2, cy); b = P(cx + 5.2, cy)
        else:
            a = P(cx, cy - 5.2); b = P(cx, cy + 5.2)
        md.line([a, b], fill=(125, 255, 176, 255), width=13)
        md.ellipse((a[0] - 12, a[1] - 12, a[0] + 12, a[1] + 12), fill=(16, 54, 38, 255), outline=GREEN, width=4)
        md.ellipse((b[0] - 12, b[1] - 12, b[0] + 12, b[1] + 12), fill=(16, 54, 38, 255), outline=GREEN, width=4)
        evac_label_jobs.append((door, (cx, cy)))
        continue
    if edge[0] == 'boundary':
        continue
    kind, ix, iy = edge
    if kind == 'v': a = P(ix * 3, iy * 3); b = P(ix * 3, (iy + 1) * 3)
    else: a = P(ix * 3, iy * 3); b = P((ix + 1) * 3, iy * 3)
    if did in PASS_THROUGH:
        # open shortcut: cyan, slimmer, hollow end circles
        md.line([a, b], fill=(83, 208, 237, 235), width=6)
        md.ellipse((a[0] - 6, a[1] - 6, a[0] + 6, a[1] + 6), fill=(8, 20, 28, 255), outline=CYAN, width=2)
        md.ellipse((b[0] - 6, b[1] - 6, b[0] + 6, b[1] + 6), fill=(8, 20, 28, 255), outline=CYAN, width=2)
        pass_label_jobs.append((door, (cx, cy)))
    else:
        md.line([a, b], fill=(255, 197, 83, 255), width=12)
        # door leaf pivot hints
        md.ellipse((a[0] - 9, a[1] - 9, a[0] + 9, a[1] + 9), fill=(33, 26, 13, 255), outline=GOLD, width=3)
        md.ellipse((b[0] - 9, b[1] - 9, b[0] + 9, b[1] + 9), fill=(33, 26, 13, 255), outline=GOLD, width=3)
        door_label_jobs.append((door, (cx, cy)))

CHEST_SHORT = {
    'chest_bell': '钟楼院宝箱', 'chest_workshop': '匠坊院宝箱', 'chest_quench': '淬火井院宝箱',
    'chest_muster': '堆场院宝箱', 'chest_high': '高台宝箱', 'chest_armory_nw': '西北军械室宝箱', 'chest_armory_se': '东南军械室宝箱',
}
# chest icons
for i, c in enumerate(CHESTS, 1):
    x, y = P(c['x'], c['y'])
    chest_icon(md, x, y, 1.14)
    ld.ellipse((x - 11, y + 1, x + 11, y + 19), fill=(15, 19, 23, 255))
    ld.text((x, y + 9), str(i), font=F_ICON, fill=(255, 238, 192), anchor='mm')

# core icons
for i, s in enumerate(SHARDS, 1):
    x, y = P(s['x'], s['y'])
    core_icon(md, x, y, 23)
    ld.text((x, y + 1), str(i), font=F_ICON, fill=(243, 254, 255), anchor='mm')

# start marker
sx, sy = P(9, 9)
md.ellipse((sx - 20, sy - 20, sx + 20, sy + 20), fill=(28, 106, 116, 255))
md.ellipse((sx - 12, sy - 12, sx + 12, sy + 12), fill=(207, 252, 255, 255))
md.line([(sx, sy - 33), (sx, sy - 22)], fill=CYAN, width=4); md.line([(sx + 33, sy), (sx + 22, sy)], fill=CYAN, width=4)
md.line([(sx, sy + 33), (sx, sy + 22)], fill=CYAN, width=4); md.line([(sx - 33, sy), (sx - 22, sy)], fill=CYAN, width=4)
ld.text((sx, sy - 36), '起点', font=F_H2, fill=(190, 247, 255), anchor='mm', stroke_width=4, stroke_fill=(6, 12, 18))

# layer order: soft glow -> markers -> labels (crisp)
glow = markers.filter(ImageFilter.GaussianBlur(16))
img = Image.alpha_composite(img, glow)
img = Image.alpha_composite(img, markers)
img = Image.alpha_composite(img, labels)
d = ImageDraw.Draw(img)

# door badges (drawn crisp over markers)
DOOR_LABEL_POS = {
    'WD01': (15.8, 62.9), 'WD02': (27.5, 70.3), 'WD03': (28.1, 32.7), 'WD04': (34.5, 24.8),
    'WD05': (67.0, 59.6), 'WD06': (70.5, 23.2), 'WD07': (73.5, 10.0),
    'S06': (25.1, 74.5), 'S07': (58.0, 23.7),
    'S01': (79.7, 26.6), 'S02': (40.5, 12.7), 'S03': (28.2, 43.1), 'S04': (37.2, 67.0), 'S05': (72.4, 55.2),
    'EVAC_N': (48, 91.6), 'EVAC_S': (48, 4.2), 'EVAC_E': (91.8, 48), 'EVAC_W': (4.2, 48),
}
EVAC_SHORT = {'EVAC_N': '撤离门 · 北', 'EVAC_S': '撤离门 · 南', 'EVAC_E': '撤离门 · 东', 'EVAC_W': '撤离门 · 西'}
for door, (cx, cy) in door_label_jobs:
    lx, ly = DOOR_LABEL_POS.get(door['id'], (cx, cy))
    p = P(lx, ly)
    pill(d, p, door['id'], F_DOOR, fill=(38, 28, 10, 242), outline=GOLD, text_fill=(255, 232, 167), pad_x=8, pad_y=4, width=2)
for door, (cx, cy) in pass_label_jobs:
    lx, ly = DOOR_LABEL_POS.get(door['id'], (cx, cy))
    p = P(lx, ly)
    pill(d, p, door['id'], F_DOOR, fill=(9, 24, 31, 240), outline=(72, 165, 190), text_fill=(151, 225, 241), pad_x=8, pad_y=4, width=2)
for door, (cx, cy) in evac_label_jobs:
    lx, ly = DOOR_LABEL_POS.get(door['id'], (cx, cy))
    p = P(lx, ly)
    pill(d, p, EVAC_SHORT.get(door['id'], door['id']), F_EVAC, fill=(10, 35, 26, 245), outline=GREEN, text_fill=(185, 255, 214), pad_x=10, pad_y=5, width=2)

# building labels
for lm in LANDMARKS:
    x, y = P(*lm['center_m'])
    label = lm['name_zh']
    pill(d, (x, y), label, F_BUILD, fill=(31, 22, 13, 232), outline=(244, 154, 79), text_fill=(255, 206, 151), pad_x=10, pad_y=6, width=2)
# room feature labels
FEATURE_LABEL_POS = {'bell_frame': (26.4, 58.2), 'smithy': (32.3, 36.6), 'quench_well': (73.9, 59.3), 'muster_crane': (73.7, 21.9)}
for f in LAYOUT.get('room_features', []):
    p = P(*FEATURE_LABEL_POS.get(f['id'], f['center_m']))
    pill(d, p, f['name_zh'], F_TINY, fill=(26, 24, 14, 228), outline=(190, 166, 95), text_fill=(227, 210, 154), pad_x=7, pad_y=3, width=1)

# ---------- header ----------
d = ImageDraw.Draw(img)
d.text((MX - 6, 66), '灰幕回廊 · 余烬试炼', font=F_TITLE, fill=WHITE)
d.text((MX + 2, 172), '全图俯瞰 · 门 / 宝箱 / 关键建筑高亮', font=F_SUB, fill=(184, 201, 210))
d.text((MX + 2, 220), 'THE ASHEN LABYRINTH — WORLD OVERVIEW', font=F_SUB2, fill=(91, 116, 130))
# header stat pill
stats = '3 核心   ·   7 宝箱   ·   9 室内门 + 4 撤离门   ·   5 常开捷径   ·   21 段封墙   ·   5 座关键建筑'
bb = d.textbbox((0, 0), stats, font=F_ROW_B)
spx = W - 88 - (bb[2] - bb[0]) - 44
d.rounded_rectangle((spx, 150, W - 88, 246), radius=46, fill=(17, 27, 35), outline=(60, 88, 103), width=2)
d.text((spx + 22, 198), stats, font=F_ROW_B, fill=(214, 227, 235), anchor='lm')
# compass on map top-right, inside the header area right of map
nx, ny = MX + MAP - 68, MY - 82
d.ellipse((nx - 34, ny - 34, nx + 34, ny + 34), fill=(16, 26, 34), outline=(90, 120, 136), width=2)
d.polygon([(nx, ny - 28), (nx + 10, ny + 6), (nx, ny - 2), (nx - 10, ny + 6)], fill=(255, 112, 84))
d.text((nx, ny + 17), 'N', font=F_SMALL, fill=WHITE, anchor='mm')
# map title small label
d.rounded_rectangle((MX + 22, MY + 22, MX + 370, MY + 78), radius=12, fill=(7, 12, 18, 220), outline=(46, 64, 77), width=2)
d.text((MX + 38, MY + 49), '灰幕回廊 · 首层全图 96 × 96 m', font=F_ROW_B, fill=(201, 215, 224), anchor='lm')

# ---------- side panel ----------
d.rounded_rectangle((PANEL_X, PANEL_Y, PANEL_X + PANEL_W, PANEL_Y + PANEL_H), radius=22, fill=PANEL, outline=PANEL_EDGE, width=2)
px = PANEL_X + 42; pr = PANEL_X + PANEL_W - 42
y = PANEL_Y + 36

def section(title, y0):
    d.text((px, y0), title, font=F_H, fill=(235, 241, 244))
    d.line([(px, y0 + 40), (pr, y0 + 40)], fill=(42, 61, 73), width=2)
    return y0 + 58

def row(icon_fn, text, y0, color=TEXT, fnt=F_ROW, h=42, sub=None):
    icon_fn(px + 22, y0 + 20)
    d.text((px + 56, y0 + 20), text, font=fnt, fill=color, anchor='lm')
    if sub:
        d.text((pr, y0 + 20), sub, font=F_SMALL, fill=MUTED, anchor='rm')
    return y0 + h

def legend_icon(kind, x, y):
    if kind == 'door':
        d.line([(x - 18, y), (x + 18, y)], fill=GOLD, width=8); d.ellipse((x - 8, y - 8, x + 8, y + 8), fill=(33, 22, 12), outline=GOLD, width=2)
    elif kind == 'evac':
        d.line([(x - 18, y), (x + 18, y)], fill=GREEN, width=8); d.ellipse((x - 8, y - 8, x + 8, y + 8), fill=(12, 39, 28), outline=GREEN, width=2)
    elif kind == 'pass':
        d.line([(x - 18, y), (x + 18, y)], fill=CYAN, width=4); d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(8, 22, 30), outline=CYAN, width=2)
    elif kind == 'seal':
        dash_line(d, (x - 18, y), (x + 18, y), RED, 7, dash=8, gap=5)
    elif kind == 'chest':
        chest_icon(d, x, y, 0.7)
    elif kind == 'core':
        core_icon(d, x, y, 13)
    elif kind == 'building':
        d.rounded_rectangle((x - 18, y - 13, x + 18, y + 13), radius=4, fill=(255, 138, 56, 60), outline=ORANGE, width=3)
    elif kind == 'feature':
        d.rounded_rectangle((x - 17, y - 12, x + 17, y + 12), radius=3, fill=(108, 96, 49, 60), outline=YELLOW, width=2)
    elif kind == 'start':
        d.ellipse((x - 10, y - 10, x + 10, y + 10), fill=(31, 112, 124), outline=CYAN, width=2); d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=WHITE)
    elif kind == 'xray':
        pass

y = section('图例', y)
legend = [('door', '可交互门', 'WD01–07 · S06/S07'), ('evac', '撤离门', '3 枚核心后开启'),
          ('pass', '常开捷径', 'S01–S05'), ('seal', '封墙（真实门禁）', '21 段'),
          ('chest', '宝箱', '7 个'), ('core', '余烬核心', '3 枚'),
          ('building', '关键建筑', '5 座'), ('feature', '院落设施', '4 处')]
for i, (kind, label, sub) in enumerate(legend):
    col = i % 2; row_y = y + (i // 2) * 54
    cx = px + col * 520
    legend_icon(kind, cx + 22, row_y + 20)
    d.text((cx + 56, row_y + 20), label, font=F_ROW_B, fill=TEXT, anchor='lm')
    d.text((cx + 320, row_y + 20), sub, font=F_SMALL, fill=MUTED, anchor='rm')
y += 4 * 54 + 18

# door rules
y = section('门禁说明（运行时状态）', y)
rules = [
    ('钟楼院', 'WD01 / WD02 两入口；封 A01 东拱门与南口'),
    ('匠坊院', 'WD03 / WD04；封 A02 东拱门'),
    ('淬火井院 + 熔炉院侧翼', 'WD05 唯一入口；S05 常开连接'),
    ('堆场院', 'WD06 / WD07；封 A04 东拱门'),
    ('西北 / 东南军械室', 'S06 / S07 铁闸门唯一入口'),
    ('S01–S05', '五扇原捷径闸门现为常开通道'),
    ('封墙', '共 21 段；双门院落两扇门都是真入口，但不能绕墙进入'),
]
for a, b in rules:
    d.text((px, y + 18), a, font=F_ROW_B, fill=(232, 220, 188), anchor='lm')
    d.text((px + 320, y + 18), b, font=F_ROW, fill=MUTED, anchor='lm')
    y += 40
y += 12

# chest list
y = section('宝箱（靠近 / 对准 E）白眼 100%', y)
for i, c in enumerate(CHESTS, 1):
    d.ellipse((px + 4, y + 8, px + 36, y + 40), fill=(113, 75, 31), outline=GOLD, width=2)
    d.text((px + 20, y + 24), str(i), font=F_ICON, fill=(255, 240, 203), anchor='mm')
    d.text((px + 52, y + 24), CHEST_SHORT.get(c['id'], c['name']), font=F_ROW, fill=TEXT, anchor='lm')
    notes = {'chest_bell':'钟楼院', 'chest_workshop':'匠坊院', 'chest_quench':'淬火井院', 'chest_muster':'堆场院',
             'chest_high':'高台（沿台阶上台）', 'chest_armory_nw':'S06 门内', 'chest_armory_se':'S07 门内'}
    d.text((pr, y + 24), notes.get(c['id'], ''), font=F_SMALL, fill=MUTED, anchor='rm')
    y += 40
y += 10

# core list
y = section('余烬核心', y)
for i, s in enumerate(SHARDS, 1):
    core_icon(d, px + 22, y + 22, 14)
    d.text((px + 56, y + 22), f'{i}  {s["name"]}', font=F_ROW, fill=TEXT, anchor='lm')
    notes = {1: '匠坊院 · 露天锻炉旁', 2: '核心塔顶层祭台（登塔）', 3: '南侧撤离门前'}
    d.text((pr, y + 22), notes[i], font=F_SMALL, fill=MUTED, anchor='rm')
    y += 44
y += 8

# buildings
y = section('关键建筑（橙框高亮）', y)
for i, lm in enumerate(LANDMARKS, 1):
    d.rounded_rectangle((px + 4, y + 10, px + 38, y + 36), radius=4, fill=(255, 138, 56, 55), outline=ORANGE, width=2)
    d.text((px + 21, y + 23), str(i), font=F_TINY, fill=(255, 213, 168), anchor='mm')
    d.text((px + 52, y + 23), lm['name_zh'], font=F_ROW_B, fill=TEXT, anchor='lm')
    note = '可进入 · 2 层 + 顶层' if lm.get('id') == 'core_spire' else f'高 {lm.get("height_m", "-")} m'
    d.text((pr, y + 23), note, font=F_SMALL, fill=(255, 205, 133) if lm.get('id') == 'core_spire' else MUTED, anchor='rm')
    y += 38
    if lm.get('id') == 'core_spire':
        d.text((px + 52, y - 4), '运行时扩建：19.2 m 见方、15 m 高；东/南入口，西阶上中层，东阶登顶。', font=F_SMALL, fill=(205, 188, 151))
        y += 32
# features
d.text((px, y + 12), '院落设施：铜钟架 · 露天锻炉 · 淬火井 · 堆场吊架', font=F_SMALL, fill=(210, 195, 141))
y += 44
d.text((px, y + 8), '橙色实线框 = 关键建筑；黄色虚线框 = 院落设施。', font=F_SMALL, fill=MUTED)
y += 40
# reading guide
y = section('读图提示 / 开局路线', y)
tips = [
    ('起点', '青色圆点：西南落点庭院（9, 9）'),
    ('编号', '蓝色菱形 = 核心 1–3；金色宝箱 = 宝箱 1–7；与右侧清单对应'),
    ('门禁', '金色线 = 可交互门；红色虚线 = 封墙；绿色边 = 撤离门'),
    ('路线', '起点 → 匠坊院核心 → 核心塔顶层核心 → 南侧撤离门前核心'),
    ('提示', 'S01–S05 已改为常开捷径；双门院落仍有两个真实入口'),
]
for a, b in tips:
    d.text((px, y + 18), a, font=F_ROW_B, fill=(232, 220, 188), anchor='lm')
    d.text((px + 100, y + 18), b, font=F_ROW, fill=MUTED, anchor='lm')
    y += 38
# legend foot
d.text((pr, PANEL_Y + PANEL_H - 34), '灰烬在夜色里回响。', font=F_SMALL, fill=(94, 116, 129), anchor='rm')

# ---------- footer ----------
fy = 2446
d.line([(MX - 6, fy - 22), (W - 88, fy - 22)], fill=(38, 55, 67), width=2)
d.text((MX - 4, fy), '数据来源：tools/dania-maze/data/maze_layout_v2.json · game/play/play.js（核心/宝箱）· game/play/coreTower.js（核心塔）· game/play/sealedRooms.js（21 段封墙与常开捷径）', font=F_FOOT, fill=(111, 134, 147))
d.text((W - 88, fy), 'Generated from game data · 2026-12-22', font=F_FOOT, fill=(91, 114, 128), anchor='ra')

# save
out = ROOT / 'docs/game/world_overview_map.png'
out.parent.mkdir(parents=True, exist_ok=True)
img.convert('RGB').save(out, optimize=True)
print('WROTE', out, img.size)
print('CHESTS', len(CHESTS), 'SHARDS', len(SHARDS), 'SEALS', len(SEALS), 'PASS', sorted(PASS_THROUGH))
