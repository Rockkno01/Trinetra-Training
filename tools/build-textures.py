#!/usr/bin/env python3
"""Procedural, tileable PBR materials for the training areas (needs numpy + Pillow). Output: public/textures.
The app now ships photo scans for most of these (tools/fetch-scans.py). Run that after this script, or it will replace the scans."""
import os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

N = 1024
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')

def noise(rng, beta=1.8, lo=1, hi=512, n=N, aniso=(1, 1)):
    """periodic 1/f^beta noise, 0..1"""
    f = np.fft.rfft2(rng.standard_normal((n, n)))
    fy, fx = np.fft.fftfreq(n)[:, None] * n * aniso[1], np.fft.rfftfreq(n)[None] * n * aniso[0]
    r = np.hypot(fx, fy); m = (r >= lo) & (r <= hi)
    f *= np.where(m, 1 / np.maximum(r, 1) ** (beta / 2 + .5), 0)
    x = np.fft.irfft2(f, (n, n)); a, b = np.percentile(x, [.5, 99.5])
    return np.clip((x - a) / (b - a), 0, 1)

def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * (t[..., None] if np.ndim(a) != np.ndim(t) or np.shape(a)[-1:] == (3,) else t)
def col(h): return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float) / 255
def flat(h): return np.ones((N, N, 3)) * col(h)
def cracks(rng, w=.012):
    a = noise(rng, 2.2, 1, 40); b = noise(rng, 1.6, 2, 200)
    return 1 - ss(0, w, np.abs(a + .06 * b - .53))
def blur(h, k):
    f = np.fft.rfft2(h); fy, fx = np.fft.fftfreq(N)[:, None], np.fft.rfftfreq(N)[None]
    return np.fft.irfft2(f * np.exp(-2 * (np.pi * k) ** 2 * (fx ** 2 + fy ** 2)), (N, N))

def save(name, c, h, r, strength, size=N):
    cav = h - blur(h, 9)
    c = np.clip(c * (1 + np.clip(cav * 1.6, -.4, .25))[..., None], 0, 1)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    im = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    im(c).resize((size, size), Image.LANCZOS).save(f'{OUT}/{name}_c.webp', quality=84)
    im(n * .5 + .5).resize((size, size), Image.LANCZOS).save(f'{OUT}/{name}_n.webp', quality=88)
    im(np.dstack([np.ones_like(r), r, np.zeros_like(r)])).resize((512, 512), Image.LANCZOS).save(f'{OUT}/{name}_r.webp', quality=80)
    return name

def concrete():
    g = np.random.default_rng(1); big, mid, fine = noise(g, 2.4, 1, 24), noise(g, 1.6, 4, 200), noise(g, .4, 60, 512)
    pits = ss(.80, .9, noise(g, .9, 40, 300)); ck = cracks(g, .007) * ss(.55, .8, noise(g, 2.4, 1, 6)) * .8
    c = mix(flat('8f8a80'), flat('a9a498'), big); c = mix(c, flat('6f6a60'), ss(.6, .95, mid) * .5) * (.93 + .14 * fine)[..., None]
    y = np.arange(N) / N; form = np.zeros((N, N))
    for k in (0, .5): form += np.exp(-((((y - k + .5) % 1) - .5) / .0022) ** 2)[:, None]
    c *= (1 - .55 * ck - .3 * form)[..., None]
    return save('concrete', c, .5 + .10 * mid + .06 * fine - .3 * pits - .5 * ck - .25 * form, .78 + .16 * mid, 7)

def plaster():
    g = np.random.default_rng(2); big, mid, fine = noise(g, 2.4, 1, 20), noise(g, 1.7, 4, 200), noise(g, .5, 60, 512)
    trowel = noise(g, 1.5, 3, 260, aniso=(1, .35)); streak = noise(g, 1.6, 2, 400, aniso=(1, 7)); ck = cracks(g, .005) * ss(.45, .7, big)
    # limewash wears thin first, and only the most worn spots lose the skim coat, so no blotch stands out when the tile repeats
    wear = .6 * noise(g, 1.9, 3, 200) + .25 * mid + .15 * fine; thin = ss(.50, .78, wear); peel = ss(.725, .745, wear)
    paint = mix(flat('ddd2bf'), flat('cfc2ab'), big) * (.90 + .10 * fine + .10 * trowel)[..., None]
    paint = mix(paint, flat('9a8a72'), ss(.5, 1, streak) * .34); paint = mix(paint, flat('b9ab95'), thin * .55)
    c = mix(paint, mix(flat('a3937c'), flat('8f806b'), mid), peel) * (1 - .4 * ck)[..., None]
    return save('plaster', c, .6 + .05 * mid + .07 * trowel + .04 * fine - .10 * peel - .25 * ck, .84 + .10 * mid, 7)

def brick():
    g = np.random.default_rng(3); rows, cols = 16, 6; fine, mid, big = noise(g, .6, 40, 512), noise(g, 1.6, 4, 200), noise(g, 2.4, 1, 10)
    wob = (noise(g, 1.6, 4, 60) - .5) * .018
    y = (np.arange(N)[:, None] / N + 0 * mid + wob * .35) * rows; r = np.floor(y).astype(int) % rows
    x = (np.arange(N)[None] / N + wob * .3) * cols + (r % 2) * .5; k = np.floor(x).astype(int) % cols
    fx, fy = x % 1, y % 1; d = np.minimum(np.minimum(fx, 1 - fx) * (rows / cols) * 1.0, np.minimum(fy, 1 - fy))
    m = ss(.045, .11, d + (mid - .5) * .05); t = g.random((rows, cols)); tone = t[r, k]
    b = mix(flat('7d4533'), flat('97604a'), tone); b = mix(b, flat('5d3a30'), (g.random((rows, cols))[r, k] > .86) * .7)
    b = b * (.82 + .3 * mid + .1 * fine)[..., None]; mort = mix(flat('a59b8a'), flat('877d6d'), mid)
    c = mix(mort, b, m); c = mix(c, flat('c9bfae'), ss(.72, .95, big) * .25)
    return save('brick', c, .25 + m * (.42 + .1 * tone) + .1 * mid * m + .05 * fine, .88 - .1 * m * tone, 9)

def asphalt():
    g = np.random.default_rng(4); big, mid = noise(g, 2.0, 2, 24), noise(g, 1.5, 6, 200); st = noise(g, .1, 150, 420); fine = noise(g, .3, 100, 512)
    stones = ss(.55, .85, st); ck = cracks(g, .004) * ss(.5, .75, big) * .7; dust = ss(.45, .9, .6 * big + .4 * mid)
    c = mix(flat('4a4640'), flat('5c564d'), big); c = mix(c, flat('948b7c'), stones * .42); c = mix(c, flat('94836a'), dust * .42)
    c = c * (1 - .55 * ck)[..., None] * (.9 + .2 * fine)[..., None]
    return save('asphalt', c, .4 + .16 * stones + .05 * fine - .4 * ck, .93 - .06 * stones, 5)

def dirt():
    g = np.random.default_rng(5); big, mid, fine = noise(g, 2.3, 1, 16), noise(g, 1.5, 6, 260), noise(g, .3, 90, 512)
    peb = ss(.76, .86, noise(g, .2, 50, 130)); c = mix(flat('9b8360'), flat('b59b74'), big); c = mix(c, flat('74603f'), ss(.5, .95, mid) * .55)
    c = mix(c, flat('a79c8a'), peb * .7) * (.86 + .28 * fine)[..., None]
    return save('dirt', c, .35 + .25 * mid + .3 * peb + .08 * fine, .95 - .1 * peb, 6)

def wood():
    g = np.random.default_rng(6); P = 6; x = np.arange(N) / N * P; k = np.floor(x).astype(int) % P
    grain, big, fine = noise(g, 1.3, 4, 512, aniso=(1, 14)), noise(g, 2.2, 1, 20), noise(g, .4, 60, 512, aniso=(1, 5))
    tone = g.random(P)[k][None] * np.ones((N, 1)); off = (g.random(P) * N).astype(int); gr = np.empty_like(grain)
    for j in range(N): gr[:, j] = np.roll(grain[:, j], off[k[j]])
    gap = 1 - ss(.012, .035, np.minimum(x % 1, 1 - x % 1))[None] * np.ones((N, 1))
    c = mix(flat('9a7448'), flat('b98f5c'), tone); c = mix(c, flat('5f4326'), ss(.45, .95, gr) * .6); c = mix(c, flat('8f8778'), ss(.5, 1, big) * .35)
    c = c * (.92 + .16 * fine)[..., None] * (1 - .8 * gap)[..., None]
    return save('wood', c, .6 - .16 * gr - .55 * gap + .05 * tone, .72 + .16 * gr, 6)

def corrugated():
    g = np.random.default_rng(7); x = np.arange(N) / N; w = np.sin(x * 2 * np.pi * 16)[None] * np.ones((N, 1))
    big, mid, st, fine = noise(g, 2.2, 1, 20), noise(g, 1.6, 6, 200), noise(g, 1.5, 3, 300, aniso=(1, 6)), noise(g, .4, 60, 512)
    rust = ss(.62, .82, .55 * st + .45 * mid); c = mix(flat('8d9698'), flat('a9b0af'), big)
    c = mix(c, mix(flat('7a4424'), flat('9c6237'), mid), rust) * (.86 + .1 * w + .1 * fine)[..., None]
    return save('corrugated', c, .5 + .42 * w + .04 * mid * rust, .42 + .45 * rust + .08 * fine, 5)

def gunmetal():
    g = np.random.default_rng(8); fine, mid, scr = noise(g, .2, 90, 512), noise(g, 1.7, 4, 200), noise(g, .8, 20, 512, aniso=(9, 1))
    s = ss(.86, .97, scr); c = np.ones((N, N, 3)) * .82 * (.92 + .12 * fine)[..., None]; c = c + (s * .15)[..., None]
    return save('gunmetal', c, .5 + .12 * fine - .1 * s, np.clip(.46 + .16 * mid + .08 * fine - .14 * s, 0, 1), 2.2, 512)

def leaves():
    g = np.random.default_rng(9); S = 1024; im = Image.new('RGBA', (S, S), (62, 74, 34, 0)); d = ImageDraw.Draw(im)
    for _ in range(26):
        a = g.uniform(0, 6.283); r = g.uniform(.2, .44) * S; d.line([(S / 2, S / 2), (S / 2 + np.cos(a) * r, S / 2 + np.sin(a) * r)], fill=(74, 58, 38, 255), width=4)
    for _ in range(760):
        r = S * .47 * np.sqrt(g.random()); a = g.uniform(0, 6.283); cx, cy = S / 2 + np.cos(a) * r, S / 2 + np.sin(a) * r
        t, L, W, v = g.uniform(0, 6.283), g.uniform(30, 62), g.uniform(9, 17), g.uniform(.6, 1.25)
        u = np.linspace(0, 1, 7); prof = np.sin(u * np.pi) ** .7 * W; ca, sa = np.cos(t), np.sin(t)
        P = [(cx + ca * L * q - sa * p, cy + sa * L * q + ca * p) for q, p in zip(u, prof)] + [(cx + ca * L * q + sa * p, cy + sa * L * q - ca * p) for q, p in zip(u[::-1], prof[::-1])]
        b = np.array([[88, 108, 46], [104, 116, 52], [70, 92, 40], [128, 124, 62]][g.integers(4)]) * v
        d.polygon(P, fill=tuple(int(min(255, z)) for z in b) + (255,))
    im.resize((512, 512), Image.LANCZOS).save(f'{OUT}/leaves.webp', quality=86); return 'leaves'

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor() as ex:
        for f in [ex.submit(j) for j in (concrete, plaster, brick, asphalt, dirt, wood, corrugated, gunmetal, leaves)]: print(f.result())
