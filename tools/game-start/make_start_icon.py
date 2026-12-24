from PIL import Image, ImageDraw, ImageFilter
import os, math, random

OUT = r'D:\软件工程设计\3D-Game-TermProject\game'
S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

# --- rounded-square background with subtle vertical gradient ---
grad = Image.new('RGBA', (S, S))
px = grad.load()
for y in range(S):
    t = y / (S - 1)
    r = round(7 + 15 * t)
    g = round(10 + 17 * t)
    b = round(15 + 22 * t)
    for x in range(S):
        px[x, y] = (r, g, b, 255)
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((64, 64, S - 64, S - 64), radius=188, fill=255)
img.alpha_composite(Image.composite(grad, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))

# --- soft central glow ---
glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
for radius, alpha, color in [(330, 34, (215, 157, 177)), (230, 52, (238, 184, 198)), (140, 78, (255, 232, 218))]:
    gd.ellipse((S//2-radius, S//2-radius, S//2+radius, S//2+radius), fill=color + (alpha,))
glow = glow.filter(ImageFilter.GaussianBlur(90))
img.alpha_composite(Image.composite(glow, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))

# --- helper for rounded-cap polylines ---
def cap_line(draw, pts, fill, width):
    draw.line(pts, fill=fill, width=width, joint='curve')
    r = width / 2
    for x, y in (pts[0], pts[-1]):
        draw.ellipse((x-r, y-r, x+r, y+r), fill=fill)

def ring_path(gap='bottom', box=(0, 0, S, S), width=0, gap_w=130):
    l, t, r, b = box
    cy = (t + b) / 2
    cx = (l + r) / 2
    if gap == 'bottom':
        gl, gr = cx - gap_w/2, cx + gap_w/2
        return [(gl, b), (l, b), (l, t), (r, t), (r, b), (gr, b)]
    if gap == 'top':
        gl, gr = cx - gap_w/2, cx + gap_w/2
        return [(gl, t), (l, t), (l, b), (r, b), (r, t), (gr, t)]
    if gap == 'left':
        gt, gb = cy - gap_w/2, cy + gap_w/2
        return [(l, gt), (l, t), (r, t), (r, b), (l, b), (l, gb)]
    if gap == 'right':
        gt, gb = cy - gap_w/2, cy + gap_w/2
        return [(r, gt), (r, t), (l, t), (l, b), (r, b), (r, gb)]

rings = [
    ('bottom', (190, 190, 834, 834), 52, 178),
    ('top',    (326, 326, 698, 698), 44, 126),
]

# glow layer for line art
line_glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ld = ImageDraw.Draw(line_glow)
for gap, box, width, gap_w in rings:
    pts = ring_path(gap, box, gap_w=gap_w)
    cap_line(ld, pts, (233, 193, 205, 130), width + 24)
line_glow = line_glow.filter(ImageFilter.GaussianBlur(20))
img.alpha_composite(Image.composite(line_glow, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))

# crisp-ish maze rings
lines = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ld = ImageDraw.Draw(lines)
for i, (gap, box, width, gap_w) in enumerate(rings):
    pts = ring_path(gap, box, gap_w=gap_w)
    color = (238, 209, 211, 235) if i == 0 else ((243, 224, 220, 230) if i == 1 else (255, 242, 232, 245))
    cap_line(ld, pts, color, width)
img.alpha_composite(Image.composite(lines, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))

# --- central door/orb: warm light source ---
core_glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
cg = ImageDraw.Draw(core_glow)
for rad, color in [(118, (255, 240, 224, 170)), (74, (255, 249, 238, 235)), (38, (255, 255, 252, 255))]:
    cg.ellipse((S//2-rad, S//2-rad, S//2+rad, S//2+rad), fill=color)
core_glow = core_glow.filter(ImageFilter.GaussianBlur(28))
img.alpha_composite(Image.composite(core_glow, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))
# dark doorway mark inside the light - a vertical slit/arch, feels like a gate
door = Image.new('RGBA', (S, S), (0, 0, 0, 0))
dd = ImageDraw.Draw(door)
dd.rounded_rectangle((S//2-42, S//2-74, S//2+42, S//2+70), radius=40, fill=(14, 18, 25, 225))
dd.pieslice((S//2-42, S//2-82, S//2+42, S//2+2), 180, 360, fill=(14, 18, 25, 225))
# vertical light thread in the gate
dd.line([(S//2, S//2-50), (S//2, S//2+55)], fill=(255, 246, 231, 220), width=8)
door = door.filter(ImageFilter.GaussianBlur(1.3))
img.alpha_composite(Image.composite(door, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))

# --- fine border, floating dust, vignette ---
border = Image.new('RGBA', (S, S), (0, 0, 0, 0))
bd = ImageDraw.Draw(border)
bd.rounded_rectangle((64, 64, S - 64, S - 64), radius=188, outline=(255, 255, 255, 34), width=6)
img.alpha_composite(border)

random.seed(7)
dust = Image.new('RGBA', (S, S), (0, 0, 0, 0))
dd = ImageDraw.Draw(dust)
for _ in range(38):
    x = random.randint(170, S - 170); y = random.randint(170, S - 170)
    r = random.choice([2, 3, 3, 4, 5])
    a = random.randint(28, 82)
    dd.ellipse((x-r, y-r, x+r, y+r), fill=(255, 237, 222, a))
img.alpha_composite(dust.filter(ImageFilter.GaussianBlur(0.8)))

# strengthen edge vignette
vig = Image.new('RGBA', (S, S), (0, 0, 0, 0))
vp = vig.load()
for y in range(S):
    for x in range(S):
        dx = (x - S/2) / (S/2); dy = (y - S/2) / (S/2)
        d = min(1.0, (dx*dx + dy*dy) ** 0.5)
        a = int(max(0.0, d - 0.55) * 120)
        vp[x, y] = (0, 0, 0, a)
img.alpha_composite(Image.composite(vig, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))

# --- save preview png and multi-size ico ---
# downscale with LANCZOS for text-sharpness not needed
png = img.resize((512, 512), Image.LANCZOS)
png.save(os.path.join(OUT, 'start_icon_512.png'))
img.save(os.path.join(OUT, 'start_icon.ico'), format='ICO', sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
# straight 256 png for docs
img.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, 'start_icon_256.png'))
print('icon saved')
