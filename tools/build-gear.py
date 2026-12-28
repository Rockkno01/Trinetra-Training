# Makes vests, backpacks, scarves, caps and glasses in Blender, cut to fit each person, and paints and shades them.
# usage: blender -b --factory-startup -P tools/build-gear.py -- <folder> <person> [render]
#   <folder>/base/<person>.glb     the person as FBX2glTF writes them (build-humans makes these)
#   <folder>/skin/<person>_*.png   optional pictures of body and head, only for the test render
# writes <folder>/gear/<person>.json (shape and which bones it follows) and _color.png, _normal.png
# Work is done in metres, standing on z = 0, facing -y, with the person's left at +x.
import bpy, sys, json, math, os
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

ROOT, WHO, RENDER = sys.argv[sys.argv.index('--') + 1], sys.argv[sys.argv.index('--') + 2], 'render' in sys.argv
SIZE = 1024
rgb = lambda h: np.array([(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255])
OUTFIT = {
    'man_e': dict(vest=dict(cloth=0x4a4b3c, web=0x3c3d31, load='full'), cap=dict(cloth=0x3a3d3f)),
    'man_f': dict(pack=dict(cloth=0x2f3a45, trim=0x1d2328)),
    'man_g': dict(vest=dict(cloth=0x8a7a5c, web=0x74664b, load='light')),
    'man_h': dict(scarf=dict(cloth=0x5b6156, up=True), cap=dict(cloth=0x6d6149)),
    'woman_c': dict(pack=dict(cloth=0x5d5a45, trim=0x37352a), glasses=dict(cloth=0x141416)),
}[WHO]
rnd = np.random.default_rng(sum(map(ord, WHO)))

# ---------- the person
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f'{ROOT}/base/{WHO}.glb')
body = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.vertex_groups)); arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not body: bpy.data.objects.remove(o)
arm.data.pose_position = 'REST'; me = body.data
W = np.array(body.matrix_world); raw = np.array([v.co for v in me.vertices]); pts = raw @ W[:3, :3].T + W[:3, 3]
clean = lambda n: n.replace('Bip01 ', '').replace('Bip01_', '').replace(' ', '_')
groups = [clean(g.name) for g in body.vertex_groups]; weights = [{groups[g.group]: g.weight for g in v.groups if g.weight > 0} for v in me.vertices]; main = [max(w, key=w.get) if w else '' for w in weights]
centre = lambda *names: np.mean([pts[i] for i in range(len(pts)) if main[i] in names], axis=0)
snap = lambda v: np.eye(3)[np.argmax(np.abs(v))] * np.sign(v[np.argmax(np.abs(v))])
up = snap(centre('Head') - centre('L_Foot', 'R_Foot')); left = snap(centre('L_UpperArm') - centre('R_UpperArm')); back = np.cross(up, left); C = np.array([left, back, up])  # rows: canonical axes
P = pts @ C.T; shift = np.array([(P[:, 0].min() + P[:, 0].max()) / 2, np.median([P[i, 1] for i in range(len(P)) if main[i] in ('Spine1', 'Spine2')]), P[:, 2].min()]); P = P - shift
tris = []; mats = [clean(m.name).split('_')[-1] for m in me.materials]
me.calc_loop_triangles(); T = np.array([t.vertices for t in me.loop_triangles]); TM = [mats[t.material_index] for t in me.loop_triangles]
ARM = ('UpperArm', 'Forearm', 'Hand', 'Finger'); is_arm = np.array([any(a in m for a in ARM) for m in main]); is_head = np.array([m in ('Head', 'Neck') or 'Eye' in m or 'Jaw' in m or 'Lip' in m or 'Cheek' in m for m in main])
tree = lambda keep: BVHTree.FromPolygons([Vector(p) for p in P], [tuple(int(i) for i in t) for t, k in zip(T, keep) if k])
torso = tree([not is_arm[t].any() and TM[i] == 'body' and not is_head[t].all() for i, t in enumerate(T)]); clothed = tree([not is_arm[t].all() and TM[i] == 'body' and not any(main[k] == 'Head' for k in t) for i, t in enumerate(T)]); shirt = tree([TM[i] == 'body' and not is_arm[t].all() for i, t in enumerate(T)]); skin = tree([TM[i] == 'head' for i in range(len(T))]); allbody = tree([True] * len(T))
bone = {n: P[[i for i in range(len(P)) if main[i] == n]] for n in set(main) if n}
zneck = bone['Neck'][:, 2].min(); zwaist = bone['Pelvis'][:, 2].max(); arms = P[[i for i in range(len(P)) if 'UpperArm' in main[i]]]; zpit = arms[:, 2].min() - .02
hd = P[[i for i in range(len(P)) if main[i] == 'Head' or 'Eye' in main[i]]]; ztop = hd[:, 2].max()
print('##', WHO, 'height %.2f neck %.2f waist %.2f armpit %.2f' % (P[:, 2].max(), zneck, zwaist, zpit), 'materials', mats)

# ---------- measuring: how far out the clothes reach, all round, at every height
def blur(a, s, wrap):
    k = np.exp(-.5 * (np.arange(-int(3 * s) - 1, int(3 * s) + 2) / max(s, .01)) ** 2); k /= k.sum(); r = len(k) // 2
    f = lambda v: np.convolve(np.concatenate([v[-r:], v, v[:r]]) if wrap else np.concatenate([[v[0]] * r, v, [v[-1]] * r]), k, 'valid'); return f
def smooth(R, sa, sz): R = np.apply_along_axis(blur(None, sa, True), 1, R); return np.apply_along_axis(blur(None, sz, False), 0, R)
class Wrap:  # a smooth shell round an upright axis. a: angle from the front, towards the left
    def __init__(s, tr, axis, z0, z1, n=48, m=144, sa=3, sz=2, rounds=3):
        s.z = np.linspace(z0, z1, n); s.m = m; s.c = np.array([axis(z) for z in s.z]); R = np.full((n, m), np.nan)
        for i, z in enumerate(s.z):
            for j in range(m):
                a = 2 * math.pi * j / m; d = Vector((math.sin(a), -math.cos(a), 0)); o = Vector((s.c[i][0], s.c[i][1], z)); h = tr.ray_cast(o + d * 1.2, -d, 1.2)
                if h[0] is not None: R[i, j] = (h[0] - o).dot(d)
        for i in range(n):  # gaps where the arms were
            ok = np.where(~np.isnan(R[i]))[0]
            if len(ok): R[i] = np.interp(np.arange(m), np.concatenate([ok - m, ok, ok + m]), np.tile(R[i][ok], 3))
        for i in range(n):
            if np.isnan(R[i]).any(): j = min((k for k in range(n) if not np.isnan(R[k]).any()), key=lambda k: abs(k - i)); R[i] = R[j]
        s.raw = R.copy()
        for _ in range(rounds): R = np.maximum(smooth(R, sa, sz), R * .5 + smooth(R, sa, sz) * .5)
        s.R = smooth(R, sa * .6, sz * .6); s.arc()
    def arc(s):  # distance along the surface from the front, at every height
        s.L = []
        for i in range(len(s.z)): a = np.linspace(-math.pi, math.pi, 289); r = np.interp(a % (2 * math.pi), np.linspace(0, 2 * math.pi, s.m + 1), np.append(s.R[i], s.R[i][0])); x, y = r * np.sin(a), -r * np.cos(a); l = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))]); s.L.append((a, l - l[144], l[-1]))
    def row(s, z): f = np.clip((z - s.z[0]) / (s.z[-1] - s.z[0]) * (len(s.z) - 1), 0, len(s.z) - 1.001); return int(f), f - int(f)
    def at(s, a, z, off=0):
        i, k = s.row(z); f = (a % (2 * math.pi)) / (2 * math.pi) * s.m; j = int(f) % s.m; g = f - int(f); q = lambda r: r[j] * (1 - g) + r[(j + 1) % s.m] * g; r = q(s.R[i]) * (1 - k) + q(s.R[i + 1]) * k + off; c = s.c[i] * (1 - k) + s.c[i + 1] * k
        return np.array([c[0] + r * math.sin(a), c[1] - r * math.cos(a), z])
    def angle(s, d, z, behind=False):  # the angle at a distance d (towards the left) from the middle of the front, or of the back
        i, _ = s.row(z); a, l, tot = s.L[i]
        if behind: d = tot / 2 - d; d = d - tot if d > tot / 2 else d
        return float(np.interp(d, l, a))
    def normal(s, a, z): e = .02; n = np.cross(s.at(a + e, z) - s.at(a - e, z), s.at(a, z + .008) - s.at(a, z - .008)); return n / np.linalg.norm(n)
    def spot(s, d, z, off=0, behind=False): a = s.angle(d, z, behind); return s.at(a, z) + s.normal(a, z) * off

# ---------- the sheet everything is painted on. h is height in metres, turned into a normal map at the end
col = np.zeros((SIZE, SIZE, 3)) + .2; hgt = np.zeros((SIZE, SIZE)); used = np.zeros((SIZE, SIZE), bool); shelf = [4, 4, 0]; PX = 980.  # pixels a metre
def noise(h, w, s):  # soft random pattern, s pixels across
    a = rnd.standard_normal((max(2, int(h / s) + 3), max(2, int(w / s) + 3))); y = np.linspace(0, a.shape[0] - 1.01, h); x = np.linspace(0, a.shape[1] - 1.01, w); yi, xi = y.astype(int), x.astype(int); fy, fx = (y - yi)[:, None], (x - xi)[None]; fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    return (a[yi][:, xi] * (1 - fx) + a[yi][:, xi + 1] * fx) * (1 - fy) + (a[yi + 1][:, xi] * (1 - fx) + a[yi + 1][:, xi + 1] * fx) * fy
class Cloth:  # a patch of the sheet, w by h metres
    def __init__(s, w, h, color, weave=.00012, px=None, wear=.05):
        px = px or PX; s.w, s.h, s.px = w, h, px; W_, H_ = max(6, int(w * px)), max(6, int(h * px))
        if shelf[0] + W_ + 5 > SIZE: shelf[0] = 4; shelf[1] += shelf[2] + 5; shelf[2] = 0
        assert shelf[1] + H_ < SIZE, f'sheet full: {shelf} {W_}x{H_}'
        s.x, s.y = shelf[0], shelf[1]; shelf[0] += W_ + 5; shelf[2] = max(shelf[2], H_); s.sl = np.s_[s.y:s.y + H_, s.x:s.x + W_]; s.c, s.t = np.zeros((H_, W_, 3)) + rgb(color), np.zeros((H_, W_)); s.X, s.Y = np.meshgrid((np.arange(W_) + .5) / px, (np.arange(H_) + .5) / px)
        g = noise(H_, W_, 60) * wear + noise(H_, W_, 14) * wear * .5; k = ((np.arange(W_)[None] + np.arange(H_)[:, None]) % 3 - 1); s.c *= (1 + g + k * .035 + rnd.standard_normal((H_, W_)) * .03)[..., None]; s.t += k * weave + noise(H_, W_, 34) * .0004
    def band(s, x0, y0, x1, y1, color=None, raise_=.0014, stitch=True, soft=.0012):  # sewn-on webbing
        d = np.minimum(np.minimum(s.X - x0, x1 - s.X), np.minimum(s.Y - y0, y1 - s.Y)); m = np.clip(d / soft + .5, 0, 1)
        if color is not None: s.c = s.c * (1 - m[..., None]) + rgb(color) * (1 + ((s.Y * s.px).astype(int) % 2 - .5) * .1)[..., None] * m[..., None]
        s.t += m * raise_; s.c *= (1 - .35 * np.exp(-(d / .002) ** 2) * (d < 0))[..., None]
        if stitch: e = np.exp(-((d - .003) / .0007) ** 2); s.c *= (1 + .22 * e * (((s.X + s.Y) / .003).astype(int) % 2))[..., None]; s.t -= e * .0004
    def hem(s, w=.012, color=None):
        d = np.minimum(np.minimum(s.X, s.w - s.X), np.minimum(s.Y, s.h - s.Y)); m = np.clip((w - d) / .0015, 0, 1); s.t += m * .0012; e = np.exp(-((d - w - .001) / .0008) ** 2); s.c *= (1 - .2 * e)[..., None]; s.t -= .0006 * e
        if color is not None: s.c = s.c * (1 - m[..., None]) + rgb(color) * (1 + noise(*m.shape, 5) * .04)[..., None] * m[..., None]
        s.c *= (1 + .16 * np.exp(-(d / .003) ** 2))[..., None]
    def folds(s, amount, across=.012, along=.09, lean=0):  # creases in loose cloth
        n = noise(int(s.h / across) * 6 + 8, int(s.w / along) * 6 + 8, 6); y = np.clip(((s.Y + s.X * lean) / s.h) % 1.0 * (n.shape[0] - 1), 0, n.shape[0] - 1).astype(int); x = (s.X / s.w * (n.shape[1] - 1)).astype(int); q = n[y, x]; f = lambda v: np.convolve(v, np.ones(7) / 7, 'same'); q = np.apply_along_axis(f, 0, np.apply_along_axis(f, 1, q)); s.t += q * amount; s.c *= (1 + np.clip(q, -1.5, 1.5) * .07)[..., None]
    def done(s): col[s.sl] = np.clip(s.c, 0, 1); hgt[s.sl] = s.t; used[s.sl] = True; return s
    def uv(s, u, v): return ((s.x + np.clip(u, .004, .996) * s.c.shape[1]) / SIZE, 1 - (s.y + np.clip(v, .004, .996) * s.c.shape[0]) / SIZE)  # v runs down

# ---------- shapes
V, UV, F, WT = [], [], [], []
def grid(p, uv, w, flip=False):  # p[row][col]
    n, m, b = len(p), len(p[0]), len(V)
    for i in range(n):
        for j in range(m): V.append(np.array(p[i][j], float)); UV.append(uv[i][j]); WT.append(w(V[-1]) if callable(w) else w)
    for i in range(n - 1):
        for j in range(m - 1):
            q = [b + i * m + j, b + i * m + j + 1, b + (i + 1) * m + j + 1, b + (i + 1) * m + j]; q = q[::-1] if flip else q
            for t in ((q[0], q[1], q[2]), (q[0], q[2], q[3])):
                if len({tuple(np.round(V[k], 5)) for k in t}) == 3: F.append(t)
EDGE = np.array([0, .0, .035, .14, .38, .62, .86, .965, 1, 1]); LIFT = np.array([0, .62, .93, 1, 1, 1, 1, .93, .62, 0])
def pillow(place, w, h, d, cloth, weight, corner=.0, puff=.12, edge=EDGE, lift=LIFT):
    """A sewn box: place(x, y, out) puts a point on the wearer, x and y in metres from its middle, y up."""
    n = len(edge); X = (edge - .5) * w; Y = (.5 - edge) * h; g = lambda t: 1 - puff * (2 * t - 1) ** 2; p, uv = [], []
    lx = np.concatenate([[0], np.cumsum(np.hypot(np.diff(X), np.diff(lift) * d))]); ly = np.concatenate([[0], np.cumsum(np.hypot(np.diff(Y), np.diff(lift) * d))])
    for i in range(n):
        p.append([]); uv.append([])
        for j in range(n): k = min(lift[i], lift[j]); a, b = 2 * edge[j] - 1, 2 * edge[i] - 1; p[-1].append(place(X[j] * (1 - corner * (1 - math.sqrt(1 - b ** 4 / 2))), Y[i] * (1 - corner * (1 - math.sqrt(1 - a ** 4 / 2))), k * d * g(edge[i]) * g(edge[j]))); uv[-1].append(cloth.uv(lx[j] / lx[-1], ly[i] / ly[-1]))
    grid(p, uv, weight, flip=True)
def ribbon(path, normals, w, t, cloth, weight, round_=False):  # a strap along a path, lying on the body
    path, normals = np.array(path), np.array(normals); n = len(path); tan = np.gradient(path, axis=0); tan /= np.linalg.norm(tan, axis=1)[:, None]; side = np.cross(tan, normals); side /= np.linalg.norm(side, axis=1)[:, None]; l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]); l /= l[-1]
    prof = [(-.5, -.004), (-.5, t * .75), (-.42, t), (0, t * (1.25 if round_ else 1)), (.42, t), (.5, t * .75), (.5, -.004)]; us = [0, .06, .14, .5, .86, .94, 1]; p, uv = [], []
    for i in range(n): p.append([path[i] + side[i] * w * a + normals[i] * b for a, b in prof]); uv.append([cloth.uv(u, l[i]) for u in us])
    grid(p, uv, weight)
def spline(pts_, n):
    p = np.array(pts_, float); l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); q = np.array([np.interp(np.linspace(0, l[-1], n * 6), l, p[:, k]) for k in range(3)]).T
    for k in range(3): v = blur(None, n * .28, False)(q[:, k]); e = np.minimum(np.linspace(0, 1, len(v)) * 9, 1) * np.minimum(np.linspace(1, 0, len(v)) * 9, 1); q[:, k] = q[:, k] * (1 - e) + v * e
    return q[np.linspace(0, len(q) - 1, n).round().astype(int)]

# ---------- which bones a point follows
SPINE = ['Pelvis', 'Spine', 'Spine1', 'Spine2']; core = [i for i in range(len(P)) if main[i] in SPINE and TM and not is_arm[i]]
levels = np.linspace(zwaist - .15, zneck, 24); table = []
for z in levels:
    q = {};
    for i in core:
        k = math.exp(-((P[i, 2] - z) / .035) ** 2)
        if k > .01:
            for b in SPINE: q[b] = q.get(b, 0) + weights[i].get(b, 0) * k
    s_ = sum(q.values()) or 1; table.append([q.get(b, 0) / s_ for b in SPINE])
table = np.array(table)
def trunk(p): w = [float(np.interp(p[2], levels, table[:, k])) for k in range(4)]; return {b: x for b, x in zip(SPINE, w) if x > .01}  # by height only, so stiff gear does not shear
stiff = lambda p0: (lambda w: (lambda p: w))(trunk(p0))
from mathutils.kdtree import KDTree
kd = KDTree(len(P)); [kd.insert(Vector(p), i) for i, p in enumerate(P)]; kd.balance()
def near(p, n=10, no=ARM):  # like the clothes underneath
    q = {}
    for co, i, d in kd.find_n(Vector(p), n):
        for b, w in weights[i].items():
            if any(a in b for a in no): b = ('L_' if b.startswith('L') else 'R_') + 'Clavicle'
            q[b] = q.get(b, 0) + w / (d + .01)
    top = sorted(q.items(), key=lambda k: -k[1])[:4]; s_ = sum(w for _, w in top); return {b: w / s_ for b, w in top}

ring = Wrap(torso, lambda z: (0, 0), zwaist - .1, zneck + .01)
def over(x, n=26, off=.006):  # from the back, over the shoulder, to the front, at a distance x from the middle
    p, nn = [], []; o = Vector((x, .0, zpit + .02)); hits = []
    for f in np.linspace(math.radians(6), math.radians(174), 60): d = Vector((0, math.cos(f), math.sin(f))); h = clothed.ray_cast(o + d * .8, -d, .8); hits.append(((h[0] - o).length if h[0] is not None else np.nan))
    r = np.array(hits); ok = ~np.isnan(r); r = np.interp(np.arange(60), np.where(ok)[0], r[ok]); r = np.maximum(r, blur(None, 3, False)(r)); r = blur(None, 2, False)(r)
    for f, k in zip(np.linspace(math.radians(6), math.radians(174), n), np.interp(np.linspace(0, 59, n), np.arange(60), r)): d = np.array([0, math.cos(f), math.sin(f)]); p.append(np.array(o) + d * (k + off)); nn.append(d)
    return np.array(p), np.array(nn)

# ---------- things to wear
def vest(cloth, web, load):
    dark = int(web * 1); buckle = 0x18191a; zb, zt = zwaist + .035, min(zneck - .055, ring.z[-1]); H = zt - zb; wide = ring.L[ring.row((zb + zt) / 2)[0]][2]
    for behind in (False, True):
        w = min(.31, wide * .30); c = Cloth(w + .05, H + .05, cloth); n = 6
        for k in range(n): y = .07 + (H - .12) * k / (n - 1) + .02; c.band(.03, y - .0125, c.w - .03, y + .0125, web)
        for x in np.arange(.045, c.w - .03, .038): c.t -= .0011 * np.exp(-((c.X - x) / .0012) ** 2) * (c.Y > .07); c.c *= (1 - .18 * np.exp(-((c.X - x) / .0012) ** 2) * (c.Y > .07))[..., None]
        c.hem(.014, web); c.done(); shape = lambda y: 1 - .34 * max(0, (y / H - .62) / .38) ** 1.4 - .05 * max(0, .15 - y / H) / .15; cols = np.array([-1, -1, -.97, -.86, -.55, -.2, .2, .55, .86, .97, 1, 1]); outw = np.array([-.012, .012, .021, .024, .025, .025, .025, .025, .024, .021, .012, -.012]); rows = np.array([0, 0, .02, .09, .25, .42, .6, .75, .88, .97, 1, 1]); ro = np.array([-.012, .012, .02, .024, .025, .025, .025, .025, .024, .02, .012, -.012])
        p = [[ring.spot(x * w / 2 * shape(y * H), zb + y * H, min(a, b), behind) for x, a in zip(cols, outw)] for y, b in zip(rows, ro)]; uv = [[c.uv(.5 + x * .5 * shape(y * H) if 0 < i < 11 else (.5 + x * .5 * shape(y * H)), 1 - y) for i, x in enumerate(cols)] for y in rows]; grid(p, uv, trunk, flip=behind)
    # sides and shoulder straps
    c = Cloth(.13, .17, web); c.band(.0, .02, .13, .05, dark); c.band(0, .07, .13, .10, dark); c.band(0, .12, .13, .15, dark); c.hem(.008); c.done()
    for s in (-1, 1):
        z = np.linspace(zb + .015, zb + .165, 5); half = [wide * .135, wide / 2 - wide * .135]; ds = np.linspace(half[0], half[1], 9); p = [[ring.spot(s * d, q, .013 if 0 < i < 4 else .004) for d in ds] for i, q in enumerate(z)]; grid(p, [[c.uv(j / 8, 1 - i / 4) for j in range(9)] for i in range(5)], trunk, flip=s < 0)
    c = Cloth(.055, .34, cloth); c.band(.012, 0, .043, .34, web); c.hem(.005, web); c.done(); bx = Cloth(.05, .035, buckle, weave=0); bx.band(.008, .006, .042, .029, 0x262829, .002, False); bx.done()
    for s in (-1, 1):
        q, nn = over(s * .088); keep = q[:, 2] > zt - .06; q, nn = q[keep], nn[keep]; ribbon(q, nn, .055, .012, c, lambda p: near(p, 14)); m = len(q) - 3; t = np.array([1., 0, 0]); f = np.cross(nn[m], t); pillow(lambda x, y, o, a=q[m] + nn[m] * .012, n_=nn[m], f=f: a + t * x + f * y * (-1 if f[2] < 0 else 1) + n_ * o, .046, .032, .009, bx, stiff(q[m]))
    # pouches
    def pouch(d, z, w, h, dep, color, behind=False, flap=.5, clip=True):
        o = ring.spot(d, z, .024, behind); a = ring.angle(d, z, behind); n_ = ring.normal(a, z); n_ = np.array([n_[0], n_[1], n_[2] * .3]); n_ /= np.linalg.norm(n_); t = np.cross([0, 0, 1.], n_); u = np.cross(n_, t); pl = lambda e, dy: (lambda x, y, k: o + t * x + u * (y + dy) + n_ * (k + e)); wt = stiff(o)
        c = Cloth(w + 1.4 * dep, h + 1.4 * dep, color, px=760); c.hem(.006); c.t += .0012 * np.exp(-((c.Y - c.h * .8) / .0015) ** 2); c.done(); pillow(pl(-.004, 0), w, h, dep, c, wt, .3)
        if flap: fh = h * flap; c = Cloth(w + .02, fh + .012, color, px=760); c.c *= .94; c.band(c.w / 2 - .011, 0, c.w / 2 + .011, c.h, web); c.hem(.006, web); c.done(); pillow(pl(dep * .80, h / 2 - fh / 2 + .004), w + .006, fh, dep * .26 + .004, c, wt, .25, .05)
        if clip: pillow(pl(dep * 1.02, h / 2 - h * flap - .001), .026, .022, .008, bx, wt, .15)
    y0 = zb + .085; lite = int(cloth)
    if load == 'full':
        for d in (-.092, 0, .092): pouch(d, y0, .078, .135, .036, lite)
        pouch(-.05, zt - .115, .10, .075, .022, lite, flap=.55, clip=False); pouch(.075, zt - .12, .052, .115, .03, web, flap=.3); pouch(0, zb + .14, .20, .17, .05, lite, True, .38); pouch(.165, y0 - .005, .075, .115, .04, web); pouch(-.168, y0 - .005, .08, .12, .042, lite)
        k = ring.spot(.082, zt - .07, .040); c = Cloth(.02, .11, 0x101112, weave=0); c.done(); q = np.array([k + np.array([.0, .0, 1]) * z for z in np.linspace(0, .11, 6)]); ribbon(q, np.array([[0, -1., 0]] * 6), .0045, .0045, c, stiff(k), True)
    else:
        pouch(-.075, y0 + .01, .105, .13, .034, lite); pouch(.075, y0 + .01, .105, .13, .034, lite); pouch(.07, zt - .115, .085, .09, .018, lite, flap=.4, clip=False); pouch(0, zb + .13, .19, .15, .035, lite, True, .35)

def pack(cloth, trim):
    zt = zneck - .02; h = .43; zc = zt - h / 2 - .02; yb = max(ring.at(math.pi + a, z)[1] for a in (-.25, 0, .25) for z in np.linspace(zc - h * .3, zc + h * .45, 9)) - .012; lean = lambda z: .0
    place = lambda ox, oz, e: (lambda x, y, k: np.array([ox + x, yb + e + k, zc + oz + y])); wt = stiff([0, 0, zc + .05]); c = Cloth(.36, .55, cloth, px=700); c.folds(.0011, .03, .12); m = c.w / 2
    for x in (-.075, .075): c.band(m + x - .0125, .02, m + x + .0125, c.h, trim)
    z_ = np.exp(-((c.Y - .13) / .0028) ** 2); c.c *= (1 - .75 * z_)[..., None]; c.t += z_ * .0016; c.hem(.006, trim); c.done()
    e = np.array([0, .0, .05, .16, .36, .64, .84, .95, 1, 1]); l = np.array([0, .45, .84, .97, 1, 1, .97, .84, .45, 0]); deep = l.copy(); deep[[0, -1]] = -.42; mk = lambda f: (lambda x, y, k: f(-x, y, k)); pillow(mk(place(0, 0, 0)), .30, h, .15, c, wt, .5, .12, e, deep)
    c = Cloth(.28, .25, cloth, px=700); c.folds(.0008, .03, .1); z_ = np.exp(-((c.Y - .04) / .0026) ** 2); c.c *= (1 - .75 * z_)[..., None]; c.t += z_ * .0016; c.band(.115, .07, .165, .10, trim); c.hem(.006, trim); c.done(); pillow(mk(place(0, -.085, .135)), .235, .20, .055, c, wt, .5, .12, e, l)
    c = Cloth(.12, .20, trim, px=600); c.folds(.001, .03, .06); c.hem(.008); c.done()
    for s in (-1, 1): pillow(lambda x, y, k, s=s: np.array([s * (.138 + k), yb + .075 - s * x, zc - .10 + y]), .10, .18, .032, c, wt, .5, .15, e, l)
    c = Cloth(.05, .09, trim, px=700); c.done(); q = np.array([[x, yb + .05, zc + h / 2 - .008 + z] for x, z in zip(np.linspace(-.04, .04, 7), .03 * np.sin(np.linspace(0, math.pi, 7)))]); ribbon(q, np.array([[0, 0, 1.]] * 7), .022, .006, c, wt)
    c = Cloth(.065, .62, cloth, px=700); c.band(.02, 0, .045, .62, trim); c.hem(.006, trim); c.done(); bx = Cloth(.04, .03, 0x18191a, weave=0); bx.band(.006, .005, .034, .025, 0x2a2c2d, .002, False); bx.done()
    for s in (-1, 1):
        q, nn = over(s * .098); keep = (q[:, 2] > zpit + .10) | (nn[:, 1] < -.2); keep &= ~((nn[:, 1] > .3) & (q[:, 2] < zc + h / 2 - .05)); q = q[keep]; low = zc - h / 2 + .08; a0 = ring.angle(s * .10, zpit + .02); sweep = []
        q = q[~((q[:, 1] < 0) & (q[:, 2] < zpit + .06))]
        for k in np.linspace(0, 1, 12): e_ = k * k * (3 - 2 * k); z = (zpit + .03) * (1 - k) + low * k; sweep.append(ring.at(a0 * (1 - e_) + s * math.pi * .80 * e_, z, .008))
        path = spline(np.concatenate([q, sweep]), 44); ax = np.array([[0, 0, min(p[2], zpit + .02)] for p in path]); nn = path - ax; nn[:, 0] *= np.clip((zpit + .12 - path[:, 2]) / .1, .12, 1); nn /= np.linalg.norm(nn, axis=1)[:, None]; ribbon(path, nn, .058, .013, c, lambda p: near(p, 14) if p[2] > zpit - .03 else trunk(p))
        m = int(np.argmin(np.abs(path[:, 2] - (zpit + .07)) + (path[:, 1] > 0) * 9)); f = path[m + 1] - path[m - 1]; f /= np.linalg.norm(f); t = np.cross(nn[m], f); pillow(lambda x, y, o, a=path[m] + nn[m] * .013, n_=nn[m], f=f, t=t: a - t * x + f * y + n_ * o, .036, .028, .008, bx, stiff(path[m]))

gone = []  # parts of the person that are covered and left out
def scarf(cloth, up):
    skull = [p for p in P[[i for i in range(len(P)) if main[i] == 'Head']]]; hc = np.mean(skull, axis=0); nk = np.mean(bone['Neck'], axis=0); face = [skin.ray_cast(Vector((0, -1, z)), Vector((0, 1, 0)), 2)[0] for z in np.linspace(zneck, ztop - .06, 90)]; fz = [(h.z, h.y) for h in face if h is not None]; nose = min(((z, y) for z, y in fz if z < ztop - .08), key=lambda k: k[1]); chin = nose[0] - .075
    ax = lambda z: (0, float(np.interp(z, [zneck, chin, nose[0]], [nk[1], (nk[1] + hc[1]) / 2, hc[1]]))); z0, z1 = zneck - .045, (nose[0] + .012 if up else chin - .012); w = Wrap(skin, ax, zneck - .005, nose[0] + .03, 40, 120, 2, 1.2, 2); base = Wrap(shirt, ax, z0, chin + .02, 18, 120, 3, 1, 2)
    for k in (w, base): k.R = smooth(np.maximum(k.R, np.max([np.roll(np.roll(np.pad(k.raw, ((1, 1), (0, 0)), 'edge'), i, 0)[1:-1], j, 1) for i in (-1, 0, 1) for j in (-1, 0, 1)], axis=0) + .001), .5, .4)  # lips, nose and collars stay inside
    for i in {int(k) for t, m_ in zip(T, TM) if m_ == 'body' for k in t}:
        z = P[i, 2]; q = P[i] - [0, ax(z)[1], 0]; d = math.hypot(q[0], q[1])
        if base.z[0] < z < base.z[-1] and d < .13: k = int(round((z - base.z[0]) / (base.z[-1] - base.z[0]) * (len(base.z) - 1))); j = int(round(math.atan2(q[0], -q[1]) / (2 * math.pi) * base.m)); rows = slice(max(0, k - 1), k + 2); cols = np.arange(j - 4, j + 5) % base.m; base.R[rows, cols] = np.maximum(base.R[rows, cols], d + .002)
    print('##', WHO, 'nose %.3f chin %.3f neck %.3f' % (nose[0], chin, zneck)); n, m = 26, 49; c = Cloth(.50, .24, cloth, px=760, weave=.0002); c.folds(.0016, .02, .11, .12); c.hem(.007); c.done(); p, uv = [], []; ph = rnd.uniform(0, 6, 8); zz = np.linspace(z1, z0, n)
    for i, z in enumerate(zz):
        k = i / (n - 1); row = []
        for j in range(m):
            a = 2 * math.pi * j / (m - 1) + math.pi; front = max(0, math.cos(a)); q = w.at(a, max(z, w.z[0])); r = math.hypot(q[0], q[1] - ax(z)[1])
            if z < chin + .02: r = max(r, np.interp(z, [zneck - .02, chin + .02], [.088, math.hypot(*(lambda t: (t[0], t[1] - ax(chin + .02)[1]))(w.at(a, chin + .02))) - .004]) * (.93 + .07 * front) if up else 0)
            if z < chin + .015: b = base.at(a, max(z, base.z[0])); r = max(r, min(math.hypot(b[0], b[1] - ax(z)[1]) + .010, .14) * np.clip((chin + .015 - z) / .02, 0, 1))
            soft = np.clip((chin + .03 - z) / .05, 0, 1) if up else 1; amp = (.0045 if up else .009) * soft; f = sum(math.sin(a * f_ + ph[g] + z * s_) * h_ for g, (f_, s_, h_) in enumerate([(1, 95, 1), (2, -140, .7), (3, 210, .5), (1, 260, .45)])); bulk = 0 if up else .012 * math.sin(math.pi * k) ** .6
            dip = (1 - front) * (.0 if up else .0) - (abs(math.sin(a)) * .012 if up and k < .3 else 0) * (1 - k / .3); edge = -.006 if i in (0, n - 1) else 0; r += .0055 + amp * max(0, f * .5 + .5) + bulk + edge; row.append(np.array([ax(z)[0] + r * math.sin(a), ax(z)[1] - r * math.cos(a), z + dip]))
        p.append(row); uv.append([c.uv(j / (m - 1), k) for j in range(m)])
    grid(p, uv, lambda q: near(q, 12), flip=True)
    if up: gone.extend(t for t, m_ in zip(T, TM) if m_ == 'body' and P[t][:, 2].min() > chin - .035)  # the shirt collar inside it

def cap(cloth):
    hv = hd; cx = np.array([0, (hv[:, 1].min() + hv[:, 1].max()) / 2 + .004]); brow = ztop - .088; n, m = 12, 41; c = Cloth(.60, .15, cloth, px=640); s6 = c.w / 6
    for k in range(7): d = np.abs(c.X - k * s6); c.t -= .0011 * np.exp(-(d / .0012) ** 2); c.c *= (1 - .16 * np.exp(-(d / .0012) ** 2) + .1 * np.exp(-((d - .005) / .0006) ** 2))[..., None]
    c.band(0, c.h - .022, c.w, c.h, None, .0008); c.done(); top = Vector((cx[0], cx[1], brow + .012)); R = np.zeros((n, m)); el = np.linspace(math.pi / 2, 0, n)
    for i, e in enumerate(el):
        for j in range(m): a = 2 * math.pi * j / (m - 1); d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))); h = skin.ray_cast(top + d * .5, -d, .5); R[i, j] = (h[0] - top).length if h[0] is not None else .09
    R[:, -1] = R[:, 0]; R = np.minimum(R, np.median(R) * 1.5); S = smooth(R[:, :-1], 3, 1.5); S = smooth(np.maximum(S, R[:, :-1]), 1, .6); S = np.concatenate([S, S[:, :1]], 1) + .009; S[0] = S[0].mean(); p, uv = [], []
    for i, e in enumerate(el): p.append([np.array(top) + S[i, j] * np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e) * 1.03]) for j, a in enumerate(np.linspace(0, 2 * math.pi, m))]); uv.append([c.uv(j / (m - 1), (i + .3) / n) for j in range(m)])
    p.append([q + np.array([0, 0, -.014]) for q in p[-1]]); uv.append([c.uv(j / (m - 1), 1) for j in range(m)]); p.append([(q - np.array([cx[0], cx[1], q[2]])) * np.array([.90, .90, 1]) + np.array([cx[0], cx[1], q[2] + .004]) for q in p[-1]]); uv.append(uv[-1]); H = {'Head': 1.0}; grid(p, uv, H, flip=True); rim = p[-2]
    c = Cloth(.20, .10, cloth, px=700)
    for d in (.008, .016, .024, .032): r = np.abs(np.minimum(np.minimum(c.X, c.w - c.X), c.h - c.Y) - d); c.t -= .0006 * np.exp(-(r / .0008) ** 2); c.c *= (1 - .12 * np.exp(-(r / .0009) ** 2))[..., None]
    c.done(); jj = np.linspace(-.86, .86, 15); base_ = [np.array([np.interp(a, np.linspace(-math.pi, math.pi, 2 * m - 1), np.concatenate([[q[k] for q in rim[(m - 1) // 2:-1]], [q[k] for q in rim[:(m - 1) // 2 + 1]]]) if False else [rim[int(round((t % (2 * math.pi)) / (2 * math.pi) * (m - 1))) % (m - 1)][k] for t in np.linspace(-math.pi, math.pi, 2 * m - 1)]) for k in range(3)]) for a in jj]
    for side in (1, -1):
        p, uv = [], []
        for i, k in enumerate(np.linspace(0, 1, 6)):
            row = []
            for a, b in zip(jj, base_): t = a / .86; reach = .070 * math.sqrt(max(0, 1 - abs(t) ** 3)) * k; k_ = k * math.sqrt(max(0, 1 - t ** 6)); row.append(b + np.array([b[0] * .06 * k_, -reach, .004 - .005 * k_ - .012 * t * t * k_ - .010 * k_ * k + (.0025 if side > 0 else -.0005) * (1 - k ** 6)]))
            p.append(row); uv.append([c.uv((t_ / .86 + 1) / 2, k) for t_ in jj])
        grid(p, uv, H, flip=side < 0)
    # hair that would stick out through the cap
    for t, mt in zip(T, TM):
        q = P[t].mean(axis=0)
        if mt == 'opacity' and q[2] > brow - .005 and not (q[1] < hv[:, 1].min() + .05 and q[2] < brow + .01): gone.append(t)

def glasses(cloth):
    eyes = [np.mean(bone[n], axis=0) for n in bone if 'Eye' in n and 'Brow' not in n and 'lid' not in n.lower()]; e = [q for q in eyes if abs(q[0]) > .015 and q[1] < 0]; print('##', WHO, 'eye bones', [n for n in bone if 'Eye' in n], np.round(e, 3)); z = np.mean([q[2] for q in e]) if e else ztop - .115
    f = lambda x, z_: (lambda h: h[0].y if h[0] is not None else 0)(skin.ray_cast(Vector((x, -1, z_)), Vector((0, 1, 0)), 2)); nose = f(0, z + .003); H = {'Head': 1.0}; lens = Cloth(.07, .05, cloth, weave=0, wear=.0); lens.c = np.zeros_like(lens.c) + rgb(cloth) * (1 + .9 * (1 - lens.Y / lens.h))[..., None]; lens.t[:] = 0; lens.done(); fr = Cloth(.02, .16, 0x1b1b1d, weave=0, wear=0); fr.done()
    ear = max(abs(q[0]) for q in hd if abs(q[2] - z) < .015); wrap_ = lambda x: nose - .003 + 5.2 * x * x
    for s in (-1, 1):
        pl = lambda x, y, k, s=s: np.array([s * .033 + x, wrap_(s * .033 + x) - k, z - .004 + y]); pillow(pl, .050, .036, .0025, lens, H, .8, .0)
        q = np.array([[s * float(np.interp(k, [0, .12, 1], [.056, ear * .93, ear + .001])), float(np.interp(k, [0, .12, 1], [wrap_(.056), wrap_(.056) + .016, wrap_(.056) + .09])), z + .006 - max(0, k - .8) * .05] for k in np.linspace(0, 1, 9)]); nn = np.array([[s, 0, 0.]] * 9); nn[0] = [s * .4, -.9, 0]; ribbon(q, nn, .007, .003, fr, H)
    q = np.array([[x, wrap_(0) - .002, z + .004 + .002 * math.cos(x * 200)] for x in np.linspace(-.009, .009, 5)]); ribbon(q, np.array([[0, -1., 0]] * 5), .006, .003, fr, H)

for name, o in OUTFIT.items(): globals()[name](**o)
V = np.array(V); print('##', WHO, 'gear', len(V), 'points', len(F), 'triangles, sheet used to row', shelf[1] + shelf[2])

# ---------- shading: a normal map from the painted heights, and soft shadow where things meet, measured by Cycles
gy, gx = np.gradient(hgt * PX); nrm = np.stack([-gx, gy, np.ones_like(gx)], -1); nrm /= np.linalg.norm(nrm, axis=-1)[..., None]
def image(name, a, data=False):
    im = bpy.data.images.new(name, SIZE, SIZE, float_buffer=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; px = np.ones((SIZE, SIZE, 4), np.float32); px[..., :3] = a[::-1]; im.pixels.foreach_set(px.ravel()); im.update(); return im
def mesh(name, v, f, uv=None):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(p) for p in v], [], [tuple(int(i) for i in t) for t in f]); m.polygons.foreach_set('use_smooth', [True] * len(f))
    if uv is not None: l = m.uv_layers.new(name='uv'); l.data.foreach_set('uv', np.array([uv[k.vertex_index] for k in m.loops], np.float32).ravel())
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return o
gear = mesh('gear', V, F, UV); body.hide_render = arm.hide_render = True; dead = {tuple(t) for t in gone}; live = [t for t in T if tuple(t) not in dead]; stand = mesh('stand', P, live); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 96; sc.world = bpy.data.worlds.new('w'); sc.world.light_settings.distance = .22
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in pr.devices]; sc.cycles.device = 'GPU'
except Exception as e: print('## no GPU:', e)
mt = bpy.data.materials.new('gear'); mt.use_nodes = True; N = mt.node_tree.nodes; ao = bpy.data.images.new('ao', SIZE, SIZE); ao.colorspace_settings.name = 'Non-Color'; tx = N.new('ShaderNodeTexImage'); tx.image = ao; N.active = tx; gear.data.materials.append(mt)
bpy.ops.object.select_all(action='DESELECT'); gear.select_set(True); bpy.context.view_layer.objects.active = gear; bpy.ops.object.bake(type='AO', margin=6)
a = np.empty(SIZE * SIZE * 4, np.float32); ao.pixels.foreach_get(a); a = a.reshape(SIZE, SIZE, 4)[::-1, :, 0]; a = np.where(used, a, 1); shade = .34 + .66 * np.clip(a, 0, 1) ** .8; col = np.clip(col * shade[..., None], 0, 1)
os.makedirs(f'{ROOT}/gear', exist_ok=True); ic, inn = image('c', col), image('n', nrm * .5 + .5, True)
for im, k in ((ic, 'color'), (inn, 'normal')): im.filepath_raw = f'{ROOT}/gear/{WHO}_{k}.png'; im.file_format = 'PNG'; im.save()

# ---------- write it down in the person's own space, as glTF has it (y up)
norm = np.empty(len(gear.data.vertices) * 3, np.float32); gear.data.vertices.foreach_get('normal', norm); norm = norm.reshape(-1, 3); inv = np.linalg.inv(W); loc = ((V + shift) @ C) @ inv[:3, :3].T + inv[:3, 3]; ln = (norm @ C) @ inv[:3, :3].T; g = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], -1); names = sorted({b for w in WT for b in w}); J, WW = [], []
for w in WT: q = sorted(w.items(), key=lambda k: -k[1])[:4]; s_ = sum(x for _, x in q); q += [(names[0], 0)] * (4 - len(q)); J += [names.index(b) for b, _ in q]; WW += [round(x / s_, 4) for _, x in q]
json.dump(dict(bones=names, position=np.round(g(loc), 5).ravel().tolist(), normal=np.round(g(ln), 4).ravel().tolist(), uv=[round(float(x), 5) for u in UV for x in (u[0], 1 - u[1])], index=[int(i) for t in F for i in t], joints=J, weights=WW, check=np.round(g(raw[:50]), 5).ravel().tolist(), hide=np.round(g(raw[np.array(gone).astype(int).ravel()]) if gone else np.zeros((0, 3)), 5).ravel().tolist()), open(f'{ROOT}/gear/{WHO}.json', 'w'))

if RENDER:
    B = lambda m: m.node_tree.nodes['Principled BSDF']
    def pic(m, color, normal, alpha=False):
        b = B(m); n = m.node_tree.nodes; l = m.node_tree.links; t = n.new('ShaderNodeTexImage'); t.image = color; l.new(t.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .8
        if alpha: l.new(t.outputs['Alpha'], b.inputs['Alpha'])
        if normal: q = n.new('ShaderNodeTexImage'); q.image = normal; k = n.new('ShaderNodeNormalMap'); l.new(q.outputs['Color'], k.inputs['Color']); l.new(k.outputs['Normal'], b.inputs['Normal'])
    pic(mt, ic, inn); uvb = me.uv_layers[0].data; sm = stand.data; lay = sm.uv_layers.new(name='uv'); src = {tuple(t.vertices): t for t in me.loop_triangles}
    for name in mats: m = bpy.data.materials.new(name); m.use_nodes = True; sm.materials.append(m); f = f'{ROOT}/skin/{WHO}_{name}'; os.path.exists(f + '_color.png') and pic(m, bpy.data.images.load(f + '_color.png'), None, name == 'opacity')
    for poly, t in zip(sm.polygons, live):
        s_ = src[tuple(int(i) for i in t)]; poly.material_index = s_.material_index; poly.use_smooth = True
        for li, sl in zip(poly.loop_indices, s_.loops): lay.data[li].uv = uvb[sl].uv
    sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.62, .7, .8, 1); sc.world.node_tree.nodes['Background'].inputs[1].default_value = .7; sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); sun.data.energy = 3; sun.rotation_euler = (.8, .2, -.6); bpy.context.collection.objects.link(sun); cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; sc.cycles.samples = 48; sc.render.resolution_x, sc.render.resolution_y = 520, 560; sc.view_settings.view_transform = 'Standard'
    for i, a in enumerate((-25, 155, 80)): cam.data.ortho_scale = .95; q = math.radians(a); cam.location = (3 * math.sin(q), -3 * math.cos(q), zneck + .15); cam.rotation_euler = (math.radians(88), 0, q); cam.location.z -= .12; sc.render.filepath = f'{ROOT}/gear/{WHO}_view{i}.png'; bpy.ops.render.render(write_still=True)
