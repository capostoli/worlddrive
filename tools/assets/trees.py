"""Pack the Blender foliage renders and grow the street-tree meshes.   python tools/assets/trees.py <tmp-dir>
Broadleaf skeletons come from space colonisation (branches grow toward free crown volume), radii from the pipe model.
Output: foliage_{c,n}.webp, tuft_c.webp, grass_{c,n,r}.webp, bark_{c,n}.webp and trees.bin / trees.json"""
import json, sys
import numpy as np
from pathlib import Path
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree
import surfaces as S

TMP = Path(sys.argv[1]); OUT = S.OUT


def bleed(rgba):
    """Extend edge colours under the transparent area so mip levels never pull in black."""
    a = rgba[..., 3]
    i = distance_transform_edt(a < 200, return_distances=False, return_indices=True)
    out = rgba.copy(); out[..., :3] = rgba[..., :3][i[0], i[1]]
    return out


def srgb2lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def lin2srgb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)


def pack():
    C = 512
    at = np.zeros((C * 2, C * 2, 4), np.uint8); an = np.zeros((C * 2, C * 2, 3), np.uint8)
    for k, n in enumerate(('linden', 'plane', 'small', 'frond')):
        c = np.array(Image.open(TMP / f'{n}_c.png').convert('RGBA').resize((C, C), Image.LANCZOS))
        m = np.array(Image.open(TMP / f'{n}_n.png').convert('RGBA').resize((C, C), Image.LANCZOS))
        m[..., 3] = c[..., 3]
        c = bleed(c); m = bleed(m)
        c[:3] = c[-1:, :] * np.array([1, 1, 1, 0]); c[:, :2, 3] = 0; c[:, -2:, 3] = 0
        y, x = (k // 2) * C, (k % 2) * C
        at[y:y + C, x:x + C] = c; an[y:y + C, x:x + C] = m[..., :3]
    Image.fromarray(at).save(OUT / 'foliage_c.webp', quality=88, alpha_quality=95, method=6, exact=True)
    Image.fromarray(an).save(OUT / 'foliage_n.webp', quality=82, method=6)
    t = np.array(Image.open(TMP / 'tuft_c.png').convert('RGBA').resize((256, 256), Image.LANCZOS))
    Image.fromarray(bleed(t)).save(OUT / 'tuft_c.webp', quality=88, method=6, exact=True)
    # Turf: normalise to a bright neutral-green detail map; the land-use colour supplies the final hue.
    g = srgb2lin(np.array(Image.open(TMP / 'turf_c.png').convert('RGB')) / 255.)
    lum = g @ [.2126, .7152, .0722]
    g = g / lum.mean() * .56
    g = lin2srgb(np.clip(g * .6 + (lum / lum.mean() * .56)[..., None] * .4, 0, 1))
    Image.fromarray(np.uint8(g * 255)).save(OUT / 'grass_c.webp', quality=80, method=6)
    n = np.array(Image.open(TMP / 'turf_n.png').convert('RGB')) / 255. * 2 - 1
    n[..., :2] *= .7; n /= np.linalg.norm(n, axis=-1, keepdims=True)
    Image.fromarray(np.uint8((n * .5 + .5) * 255)).save(OUT / 'grass_n.webp', quality=76, method=6)
    Image.fromarray(np.full((8, 8, 3), 235, np.uint8)).save(OUT / 'grass_r.webp')


def bark():
    rng = np.random.default_rng(8); N = S.N
    # Vertical plates: Voronoi cells stretched 5:1 along the trunk, split by deep fissures.
    warp = .02 * S.spectral(rng, 2, 1, 10)
    pts = rng.random((420, 2))
    a = np.stack([np.tile(pts[:, 0] + i, 1) for i in (-1, 0, 1)], 1).ravel(); b = np.repeat(pts[:, 1], 3)
    P = np.concatenate([np.stack([a * 3.6, b + j], 1) for j in (-1, 0, 1)])
    d, i = cKDTree(P).query(np.stack([((S.X + warp) * 3.6).ravel(), S.Y.ravel()], 1), k=2, workers=-1)
    e = (d[:, 1] - d[:, 0]).reshape(N, N)
    plate = S.smooth(.005, .06, e)
    f = S.spectral(rng, .9, 12, 300); h = plate * (7 + 1.2 * f) + .8 * f
    tone = rng.normal(0, .10, 420)[(i[:, 0].reshape(N, N) // 3) % 420]
    c = (np.array([.40, .36, .31]) * (1 + tone + .10 * f)[..., None]) * (.42 + .58 * plate)[..., None]
    lichen = S.smooth(1.0, 2.2, S.spectral(rng, 1.2, 3, 80))[..., None] * plate[..., None]
    c = c * (1 - .35 * lichen) + np.array([.47, .50, .40]) * .35 * lichen
    S.save('bark', c, h, np.full((N, N), .93), .45)
    (OUT / 'bark_r.webp').unlink()
    for k in 'cn': Image.open(OUT / f'bark_{k}.webp').resize((512, 512), Image.LANCZOS).save(OUT / f'bark_{k}.webp', quality=82, method=6)


class Buf:
    def __init__(s): s.p, s.n, s.t, s.i = [], [], [], []
    def add(s, p, n, t, idx):
        o = len(s.p); s.p += p; s.n += n; s.t += t; s.i += [o + k for k in idx]


def unit(v): return v / (np.linalg.norm(v) + 1e-9)


def tube(buf, path, rad, sides, v0=0.):
    path = np.asarray(path); up = np.array([.31, 0, .95]); v = v0
    rings = []
    for k in range(len(path)):
        d = unit(path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)])
        s = unit(np.cross(d, up)); u = np.cross(s, d); up = u if k else up
        s = unit(np.cross(d, unit(np.cross(s, d)))); u = np.cross(s, d)
        if k: v += np.linalg.norm(path[k] - path[k - 1])
        rings.append((path[k], s, u, rad[k], v))
    p, n, t, idx = [], [], [], []
    wraps = max(1, round(rad[0] * 6.28 / .9))
    for c, s, u, r, vv in rings:
        for j in range(sides + 1):
            a = j / sides * 2 * np.pi; o = s * np.cos(a) + u * np.sin(a)
            p.append(c + o * r); n.append([*o, 1.]); t.append((j / sides * wraps, vv / 1.4))
    w = sides + 1
    for k in range(len(rings) - 1):
        for j in range(sides):
            a = k * w + j; idx += [a, a + 1, a + w, a + 1, a + w + 1, a + w]
    buf.add(p, n, t, idx)


def cell_uv(cell, u, v):
    """Atlas cell -> uv (image row 0 is the top; textures are flipped on upload)."""
    return ((cell % 2 + .004 + u * .992) / 2, 1 - (cell // 2 + 1 - (.004 + v * .992)) / 2)


def grow(seed, bole, height, radius, shape):
    rng = np.random.default_rng(seed)
    cy = (bole + height) / 2; ry = (height - bole) / 2
    q = rng.normal(size=(5200, 3)); q /= np.linalg.norm(q, axis=1, keepdims=True); q *= rng.random((5200, 1)) ** (1 / 2.3)
    y = q[:, 1]
    w = {'round': 1, 'oval': .94, 'vase': 1.0 + .22 * y, 'cone': .98 - .32 * y}[shape]
    lump = 1 + .16 * np.sin(q[:, 0] * 5 + seed) * np.cos(q[:, 2] * 4.4 + seed * 2)
    pts = np.stack([q[:, 0] * radius * w * lump, cy + y * ry, q[:, 2] * radius * w * lump], 1)[:1300]
    step = .30
    nodes = [np.array([0., 0, 0])]; par = [-1]
    lean = rng.normal(0, .035, 2)
    while nodes[-1][1] < bole + .15:
        k = nodes[-1]; nodes.append(k + np.array([lean[0], 1, lean[1]]) * step + np.array([*rng.normal(0, .012, 1), 0, *rng.normal(0, .012, 1)])); par.append(len(nodes) - 2)
    alive = pts
    for it in range(60):
        A = np.array(nodes); d, i = cKDTree(A).query(alive)
        m = d < 2.4
        if not m.any(): break
        grew = False
        for k in np.unique(i[m]):
            s = (alive[m & (i == k)] - A[k]); v = unit((s / np.linalg.norm(s, axis=1, keepdims=True)).sum(0))
            prev = unit(A[k] - A[par[k]]) if par[k] >= 0 else np.array([0, 1, 0])
            v = unit(v + .45 * prev + np.array([0, .10, 0]) + rng.normal(0, .10, 3))
            nw = A[k] + v * step
            if cKDTree(np.array(nodes)).query(nw)[0] < step * .55: continue
            nodes.append(nw); par.append(int(k)); grew = True
        d, _ = cKDTree(np.array(nodes)).query(alive); alive = alive[d > .52]
        if not grew or len(alive) < 6: break
    A = np.array(nodes); par = np.array(par); kids = [[] for _ in A]
    for k in range(1, len(A)): kids[par[k]].append(k)
    r = np.zeros(len(A)); size = np.zeros(len(A))
    for k in range(len(A) - 1, -1, -1):
        if not kids[k]: r[k] = .011; size[k] = 1
        else: r[k] = sum(r[c] ** 2.35 for c in kids[k]) ** (1 / 2.35); size[k] = 1 + sum(size[c] for c in kids[k])
    r *= (.145 * (height / 8.5)) / r[0]; r = np.maximum(r, .008)
    r[0] *= 1.45; r[1] *= 1.1
    return A, par, kids, r, rng, cy, ry


def broadleaf(seed, bole, height, radius, shape, cell):
    A, par, kids, r, rng, cy, ry = grow(seed, bole, height, radius, shape)
    bark, leaf, barkL, leafL = Buf(), Buf(), Buf(), Buf()
    stack = [(0, None)]
    while stack:
        k, base = stack.pop(); path = [] if base is None else [base]; path.append(k)
        while kids[path[-1]]:
            ch = sorted(kids[path[-1]], key=lambda c: -r[c])
            for c in ch[1:]: stack.append((c, path[-1]))
            path.append(ch[0])
        R = [r[p] for p in path]
        if base is not None: R[0] = min(R[0], R[1] * 1.15)
        if len(path) >= 2 and R[min(1, len(R) - 1)] > .011:
            P = A[path]
            if len(P) > 8 and base is not None: P, R = P[::2], R[::2]
            tube(bark, P, R, 9 if R[0] > .07 else 5 if R[0] > .03 else 3)
            if R[0] > .045: tube(barkL, P[::3] if len(P) > 5 else P, R[::3] if len(P) > 5 else R, 5 if R[0] > .09 else 3)
    c0 = np.array([0, cy, 0])

    def spray(buf, base, d, size, bend):
        rad = (base - c0) / [radius, ry, radius]
        side = unit(np.cross(d, unit(rng.normal(size=3) + np.array([0, .9, 0])))); nrm = np.cross(side, d)
        p, n, t = [], [], []
        for j, u in enumerate((0, .55, 1.0)):
            c = base + d * u * size - np.array([0, 1, 0]) * bend * size * u * u
            for q in (-1, 1):
                x = c + side * q * .5 * size
                # Crown-shaped shading normal, broken up by the spray's own plane.
                o = (x - c0) / [radius, ry, radius]; depth = min(1, np.linalg.norm(o))
                m = unit(unit(o * [1, 1, 1] + np.array([0, .25, 0])) + .38 * nrm * np.sign(np.dot(nrm, o) + 1e-6))
                ao = .30 + .70 * depth ** 1.7; ao *= .80 + .20 * min(1, max(0, o[1] * .5 + .6))
                p.append(x); n.append([*m, ao]); t.append(cell_uv(cell, q * .5 + .5, u))
        buf.add(p, n, t, [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4])
    tips = [k for k in range(1, len(A)) if A[k][1] > bole * .92 and (not kids[k] or r[k] < .020)]
    rng.shuffle(tips)
    for k in tips:
        for _ in range(max(1, round(270 / len(tips) + (.5 if not kids[k] else -.3)))):
            out = unit(A[k] - A[par[k]]); o = unit(A[k] - c0)
            d = unit(out * .7 + o * .55 + rng.normal(0, .5, 3))
            spray(leaf, A[k] - d * .22, d, rng.uniform(.78, 1.12), rng.uniform(.05, .30))
    for k in [tips[i % len(tips)] for i in range(80)]:
        o = unit(A[k] - c0); d = unit(o + rng.normal(0, .5, 3))
        spray(leafL, A[k] - d * .75, d, rng.uniform(1.6, 2.0), .12)
    print('broadleaf', seed, 'nodes', len(A), 'sprays', len(tips), 'tris', len(bark.i) // 3, len(leaf.i) // 3, '| far', len(barkL.i) // 3, len(leafL.i) // 3)
    return bark, leaf, barkL, leafL


def palm(seed, height, curve, fronds):
    rng = np.random.default_rng(seed)
    bark, leaf, barkL, leafL = Buf(), Buf(), Buf(), Buf()
    ks = np.linspace(0, 1, 23); path = np.stack([curve * ks ** 2, ks * height, .3 * curve * np.sin(ks * 2.2)], 1)
    rad = .125 + .10 * np.exp(-ks * 9) + .012 * (np.arange(23) % 2) - .02 * ks
    tube(bark, path, rad, 9); tube(barkL, path[::7], rad[::7], 5)
    # Green crown-shaft under the fronds.
    top = path[-1]
    for i in range(fronds):
        t = i / fronds; a = i * 2.39996 + rng.normal(0, .12)
        el = 1.25 - 1.75 * t ** .9 + rng.normal(0, .07); L = rng.uniform(2.7, 3.3) * (.86 + .14 * np.sin(t * 3.1)); W = 1.02
        h = np.array([np.cos(a), 0, np.sin(a)]); sd = np.array([-np.sin(a), 0, np.cos(a)])
        for buf, seg in ((leaf, 7), (leafL, 3)):
            c = top + np.array([0, .06, 0]); ang = el; p, n, tt = [], [], []
            for j in range(seg + 1):
                u = j / seg
                d = h * np.cos(ang) + np.array([0, np.sin(ang), 0]); nn = -h * np.sin(ang) + np.array([0, np.cos(ang), 0])
                hw = W * .5 * L / 3
                sag = .30 + .35 * u  # leaflets hang in a shallow inverted V
                for q in (-1, 0, 1):
                    x = c + sd * q * hw - nn * abs(q) * hw * sag
                    m = unit(nn * .8 + sd * q * .45 + np.array([0, .35, 0]))
                    p.append(x); n.append([*m, (.45 + .55 * u) * (1 - .35 * t)]); tt.append(cell_uv(3, q * .5 + .5, u))
                c = c + d * L / seg; ang -= (1.45 + .5 * t) / seg * (.4 + 1.2 * u)
            idx = []
            for j in range(seg):
                for q in range(2):
                    b = j * 3 + q; idx += [b, b + 1, b + 3, b + 1, b + 4, b + 3]
            buf.add(p, n, tt, idx)
    print('palm', seed, 'tris', len(bark.i) // 3, len(leaf.i) // 3, '| far', len(barkL.i) // 3, len(leafL.i) // 3)
    return bark, leaf, barkL, leafL


def export(trees):
    blob = b''; meta = {}
    for name, parts in trees.items():
        meta[name] = {}
        for part, b in zip(('bark', 'leaf', 'barkFar', 'leafFar'), parts):
            pos = np.array(b.p, np.float32); n = np.array(b.n); uv = np.array(b.t, np.float32)
            q = np.int8(np.clip(np.round(n * 127), -127, 127))
            idx = np.array(b.i, np.uint16); assert len(pos) < 65536
            o = {'verts': len(pos), 'count': len(idx)}
            for key, arr in (('pos', pos), ('nrm', q), ('uv', uv), ('idx', idx)):
                blob += b'\0' * (-len(blob) % 4); o[key] = len(blob); blob += arr.tobytes()
            meta[name][part] = o
    (OUT / 'trees.bin').write_bytes(blob); (OUT / 'trees.json').write_text(json.dumps(meta, separators=(',', ':')))
    print('trees.bin', len(blob) // 1024, 'KB')


if __name__ == '__main__':
    pack(); bark()
    export({
        'linden': broadleaf(3, 2.5, 8.6, 2.55, 'oval', 0),
        'plane': broadleaf(7, 2.9, 9.4, 2.9, 'round', 1),
        'locust': broadleaf(12, 2.7, 8.3, 2.75, 'vase', 2),
        'birch': broadleaf(21, 1.9, 7.2, 1.9, 'cone', 2),
        'palmA': palm(5, 8.2, .55, 30),
        'palmB': palm(6, 9.6, -.8, 26),
    })
