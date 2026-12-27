#!/usr/bin/env python3
"""Photo-scanned surfaces and sky from Poly Haven (CC0). Needs numpy + Pillow and access to dl.polyhaven.org.
Each scan is colour-matched to the generated material it replaces, so baked light and building tints still fit. Output: public/textures."""
import io, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')
BASE = 'https://dl.polyhaven.org/file/ph-assets'
# material: scan, target mean sRGB, how much of the scan's own hue to keep (0..1), contrast
SCANS = {
    'plaster': ('white_plaster_02', (206, 194, 173), .35, 1.15),
    'brick': ('red_brick_03', (128, 88, 72), .6, 1.0),
    'concrete': ('concrete_wall_008', (150, 143, 131), .3, 1.1),
    'asphalt': ('asphalt_04', (94, 89, 81), .2, 1.2),
    'dirt': ('brown_mud_dry', (160, 134, 99), .4, .85),
    'wood': ('brown_planks_03', (150, 116, 78), .15, 1.0),
}
SKY = 'kloofendal_48d_partly_cloudy_puresky'
get = lambda u: urllib.request.urlopen(u, timeout=90).read()
lin = lambda s: np.where(s <= .04045, s / 12.92, ((s + .055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - .055)
u8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))

def surface(item):
    name, (scan, target, hue, contrast) = item
    tex = lambda k: Image.open(io.BytesIO(get(f'{BASE}/Textures/jpg/1k/{scan}/{scan}_{k}_1k.jpg'))).convert('RGB')
    c = lin(np.asarray(tex('diff')) / 255); t = lin(np.array(target) / 255); m = c.mean((0, 1)); grey = c.mean(2, keepdims=True)
    own = c / m * t; flat = grey / grey.mean() * t; c = own * hue + flat * (1 - hue); c = np.clip(c / t, 1e-4, None) ** contrast * t; c *= t / c.mean((0, 1))
    u8(srgb(c)).save(f'{OUT}/{name}_c.webp', quality=84); tex('nor_gl').save(f'{OUT}/{name}_n.webp', quality=86); tex('rough').resize((512, 512), Image.LANCZOS).save(f'{OUT}/{name}_r.webp', quality=80)
    return f'{name} <- {scan}'

def radiance(d):
    i = d.index(b'\n\n') + 2; j = d.index(b'\n', i); t = d[i:j].split(); h, w = int(t[1]), int(t[3]); a = np.frombuffer(d, np.uint8)[j + 1:]; k = 0; o = np.empty((h // 2, w, 4), np.uint8)
    for y in range(h // 2):  # only the half above the horizon
        k += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(a[k]); k += 1
                if n > 128: o[y, x:x + n - 128, c] = a[k]; k += 1; x += n - 128
                else: o[y, x:x + n, c] = a[k:k + n]; k += n; x += n
    return o[..., :3] * np.exp2(o[..., 3:].astype(float) - 136)

def sky():
    h = radiance(get(f'{BASE}/HDRIs/hdr/4k/{SKY}_4k.hdr')); L = h.mean(2); y, x = np.unravel_index(L.argmax(), L.shape); v = h / np.median(L)
    v = np.minimum(v, 19); u8((v / (1 + v)) ** (1 / 2.2)).save(f'{OUT}/sky.webp', quality=88)  # decoded in src/world/sky.js
    return f'sky <- {SKY}, sun at u={x / L.shape[1]:.3f}, elevation {90 - 90 * y / L.shape[0]:.0f}'

if __name__ == '__main__':
    with ThreadPoolExecutor(4) as ex:
        for r in ex.map(lambda f: f(), [*[lambda i=i: surface(i) for i in SCANS.items()], sky]): print(r)
