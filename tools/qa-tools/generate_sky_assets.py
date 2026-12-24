#!/usr/bin/env python3
# Generate the night-sky cloud and moon textures used by the game sky dome.
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'game/assets/sky'
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261222)

def norm(f):
    f = f - f.mean()
    return f / (f.std() + 1e-9)

def smooth_noise(w, h, sx, sy, seed):
    r = np.random.default_rng(seed).standard_normal((h, w))
    F = np.fft.fft2(r)
    ky = np.fft.fftfreq(h)[:, None] * h
    kx = np.fft.fftfreq(w)[None, :] * w
    filt = np.exp(-((kx / sx) ** 2 + (ky / sy) ** 2))
    f = np.fft.ifft2(F * filt).real
    return norm(f)

def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

W, H = 2048, 1024
# Large, billowing cloud banks for the night sky. The field is generated with periodic FFT noise
# in both directions so it can be tiled on the ray-plane cloud layers without seams. Broad,
# near-isotropic macro octaves establish the cloud banks; a finer detail field adds eroded,
# cauliflower-like edges. Alpha is the final density; RGB carries soft interior shading.
def bilinear_periodic(arr, X, Y):
    h, w = arr.shape
    X = np.mod(X, w); Y = np.mod(Y, h)
    x0 = np.floor(X).astype(np.int64); y0 = np.floor(Y).astype(np.int64)
    fx = (X - x0).astype(np.float32); fy = (Y - y0).astype(np.float32)
    x1 = (x0 + 1) % w; y1 = (y0 + 1) % h
    x0 %= w; y0 %= h
    return (arr[y0, x0] * (1 - fx) * (1 - fy) + arr[y0, x1] * fx * (1 - fy) +
            arr[y1, x0] * (1 - fx) * fy + arr[y1, x1] * fx * fy)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
macro = norm(0.50 * smooth_noise(W, H, 4.2, 3.7, 101) + 0.27 * smooth_noise(W, H, 8.5, 7.5, 202) + 0.15 * smooth_noise(W, H, 17, 15, 303) + 0.08 * smooth_noise(W, H, 34, 30, 404))
detail = norm(0.65 * smooth_noise(W, H, 64, 56, 505) + 0.35 * smooth_noise(W, H, 128, 112, 606))
macro_w = norm(macro)
detail_w = norm(bilinear_periodic(detail, xx * 1.20 + 31, yy * 1.20 + 67))
field = norm(macro_w + detail_w * 0.25)
# Dense cloud bodies with soft edges; lower threshold than the old sparse texture to fill the sky.
alpha = smoothstep(-0.25, 1.00, field) * 0.95
# Wispy veils feather the edges of the larger banks and fill the in-between sky with mist.
alpha += smoothstep(0.25, 1.50, detail_w) * smoothstep(-0.40, 0.50, macro_w) * 0.10
alpha = np.clip(alpha, 0, 1) ** 1.04
# Only a light blur so the larger texture keeps its detailed billows.
alpha_img = Image.fromarray((alpha * 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(0.9))
alpha = np.asarray(alpha_img).astype(np.float32) / 255.0
# Soft internal shading; the shader adds the moon-side silver lining.
shade = np.clip(0.84 + 0.16 * (detail_w * 0.5 + 0.5), 0, 1)
rgb = np.stack([shade * 0.94, shade * 0.97, shade], axis=-1)
cloud = np.zeros((H, W, 4), dtype=np.uint8)
cloud[..., 0] = (rgb[..., 0] * 255).astype(np.uint8)
cloud[..., 1] = (rgb[..., 1] * 255).astype(np.uint8)
cloud[..., 2] = (rgb[..., 2] * 255).astype(np.uint8)
cloud[..., 3] = (alpha * 255).astype(np.uint8)
cloud_img = Image.fromarray(cloud, 'RGBA')
cloud_img.save(OUT / 'night_clouds.png', optimize=True)
print('CLOUD_COVERAGE', float((alpha > 0.15).mean()), float((alpha > 0.5).mean()))

# Moon disc texture. It fills its texture bounds; the renderer supplies the halo and the sky shader
# samples it in a tangent-plane basis around the moon direction.
S = 512
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
cx = cy = (S - 1) / 2.0
dx = (xx - cx) / (S * 0.5)
dy = (yy - cy) / (S * 0.5)
r = np.sqrt(dx * dx + dy * dy)
disc = np.clip((0.955 - r) / 0.035, 0, 1)
# Base moon color with limb darkening, plus a faint cool-blue gradient toward the lower-left.
limb = np.clip(1.0 - r * r, 0, 1) ** 0.22
basecol = np.dstack([0.86 + 0.12 * limb, 0.90 + 0.10 * limb, 0.98 + 0.04 * limb])
basecol[..., 0] *= 0.92 + 0.08 * np.clip(-dx, 0, 1)
basecol[..., 1] *= 0.93 + 0.07 * np.clip(-dy, 0, 1)
# Craters are generated as soft, slightly darker circles.
crater = Image.new('L', (S, S), 0)
cd = ImageDraw.Draw(crater)
for i in range(34):
    ang = rng.random() * np.pi * 2.0
    rad = np.sqrt(rng.random()) * 0.78
    ox = np.cos(ang) * rad * S * 0.47 + cx
    oy = np.sin(ang) * rad * S * 0.47 + cy
    rr = (0.012 + rng.random() * 0.055) * S
    cd.ellipse((ox - rr, oy - rr, ox + rr, oy + rr), fill=int(55 + rng.random() * 105))
crater = np.asarray(crater.filter(ImageFilter.GaussianBlur(S * 0.012))).astype(np.float32) / 255.0
crater *= np.clip((0.92 - r) / 0.10, 0, 1)
basecol *= (1.0 - 0.36 * crater[..., None])
# Slight mare-like darker patches using smooth noise.
noise = norm(smooth_noise(S, S, 3.0, 3.0, 888))
basecol *= np.clip(0.86 + 0.16 * smoothstep(-0.4, 0.9, noise), 0.70, 1.15)[..., None]
moon = np.zeros((S, S, 4), dtype=np.uint8)
moon[..., 0] = np.clip(basecol[..., 0], 0, 1) * 255
moon[..., 1] = np.clip(basecol[..., 1], 0, 1) * 255
moon[..., 2] = np.clip(basecol[..., 2], 0, 1) * 255
moon[..., 3] = (disc * 255).astype(np.uint8)
Image.fromarray(moon, 'RGBA').save(OUT / 'night_moon.png', optimize=True)

# A quick visual contact sheet for the generator's own QA.
bg = Image.new('RGB', (W, H * 2), (3, 6, 12))
b = np.zeros((H, W, 4), dtype=np.uint8)
skyrow = np.linspace(0.08, 0.02, H)[:, None]
b[..., 0] = (skyrow * 255).astype(np.uint8); b[..., 1] = (skyrow * 1.3 * 255).astype(np.uint8); b[..., 2] = (skyrow * 2.2 * 255).astype(np.uint8)
for yy2 in range(H):
    b[yy2, :, 0] = int(10 + 18 * (1 - yy2 / H)); b[yy2, :, 1] = int(16 + 22 * (1 - yy2 / H)); b[yy2, :, 2] = int(30 + 34 * (1 - yy2 / H))
b[..., 3] = 255
bgi = Image.fromarray(b, 'RGBA')
bgi = Image.alpha_composite(bgi, cloud_img)
bg.paste(bgi.convert('RGB'), (0, 0))
bg.paste(cloud_img.convert('RGB'), (0, H))
bg.save(ROOT / 'docs/game' / 'sky_assets_contact.png')
print('WROTE', OUT / 'night_clouds.png', OUT / 'night_moon.png')
