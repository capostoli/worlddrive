"""Add Florida's own trees to the packed vegetation: cabbage (sabal) palm and slash pine.   python tools/assets/florida_trees.py
Run after trees.py. Paints a fan leaf and a needle tuft into a third atlas column and appends both meshes to trees.bin."""
import json, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
sys.argv = [sys.argv[0], '.']
import trees as T

C, SS = 512, 4
OUT = T.OUT


def blade(d, a, b, w, col):
    """A leaf segment: narrow at the base, widest a third of the way out, ending in a point."""
    a, b = np.array(a, float), np.array(b, float); v = b - a; n = np.array([-v[1], v[0]]) / (np.hypot(*v) + 1e-9)
    ks = (0, .12, .35, .65, 1); ws = (.35, .75, 1, .7, .04)
    pts = [a + v * k + n * w * q for k, q in zip(ks, ws)] + [a + v * k - n * w * q for k, q in zip(ks[::-1], ws[::-1])]
    d.polygon([tuple(p) for p in pts], fill=tuple(int(c) for c in col) + (255,))
    d.line([tuple(a), tuple(a + v * .9)], fill=tuple(int(c * 1.22) for c in col) + (255,), width=3)


def fan():
    """Costapalmate leaf seen flat: a stalk running into a fan of folded segments whose tips split."""
    rng = np.random.default_rng(4); N = C * SS
    im = Image.new('RGBA', (N, N), (70, 88, 46, 0)); d = ImageDraw.Draw(im)
    hub = np.array([.5, .56]) * N
    d.line([(N * .5, N), tuple(hub)], fill=(112, 122, 66, 255), width=int(N * .017))
    for i in rng.permutation(58):
        t = i / 57 * 2 - 1; a = t * 2.42; L = (.50 - .10 * abs(t) ** 2) * rng.uniform(.93, 1.03)
        start = hub - np.array([0, N * .10 * (1 - abs(t))])
        tip = start + np.array([np.sin(a), -np.cos(a)]) * L * N * (.88 if abs(t) < .2 else 1)
        col = np.array([74, 98, 50]) * rng.uniform(.78, 1.16) + (np.array([34, 14, -8]) if rng.random() < .09 else 0)
        for s in (-1, 1): blade(d, start, tip + np.array([np.cos(a), np.sin(a)]) * s * N * .007, N * .0145, col * (1 + .05 * s))
    return im.resize((C, C), Image.LANCZOS)


def tuft():
    """A shoot of slash pine: long needles bristling from the last hand's breadth of each twig."""
    rng = np.random.default_rng(9); N = C * SS
    im = Image.new('RGBA', (N, N), (58, 74, 38, 0)); d = ImageDraw.Draw(im)
    tips = [((.5, 1.0), (.5, .42), 0), ((.5, .82), (.24, .52), -.7), ((.5, .78), (.77, .50), .7), ((.5, .64), (.33, .27), -.4), ((.5, .62), (.68, .25), .4)]
    for a, b, _ in tips: d.line([(a[0] * N, a[1] * N), (b[0] * N, b[1] * N)], fill=(92, 72, 52, 255), width=int(N * .012))
    for a, b, lean in tips:
        a, b = np.array(a) * N, np.array(b) * N
        for _ in range(230):
            k = rng.uniform(.52, 1); p = a + (b - a) * k; ang = lean + rng.normal(0, .78); L = N * rng.uniform(.15, .235)
            q = p + np.array([np.sin(ang), -np.cos(ang)]) * L; mid = (p + q) / 2 + rng.normal(0, N * .006, 2)
            col = np.array([72, 96, 46]) * rng.uniform(.62, 1.25)
            d.line([tuple(p), tuple(mid), tuple(q)], fill=tuple(int(c) for c in col) + (255,), width=int(N * .0042), joint='curve')
    return im.resize((C, C), Image.LANCZOS)


def relief(im, k):
    a = np.array(im).astype(float); h = gaussian_filter(a[..., :3].mean(-1) * (a[..., 3] > 90), 1.0) / 255 * k
    n = np.dstack([-np.gradient(h, axis=1), np.gradient(h, axis=0), np.full(h.shape, .5)]); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.uint8((n * .5 + .5) * 255)


def cell_uv(row, u, v): return ((2 + .004 + u * .992) / 3, 1 - (row + 1 - (.004 + v * .992)) / 2)


def card(buf, base, d, side, L, W, seg, droop, fold, row, ao):
    """A leaf card that starts at `base`, heads along `d` and bends down by `droop` radians over its length."""
    h = np.array([d[0], 0, d[2]]); h = T.unit(h) if np.hypot(*h[[0, 2]]) > 1e-3 else np.array([1., 0, 0]); ang = np.arcsin(np.clip(d[1], -1, 1))
    c = np.array(base, float); p, n, t = [], [], []
    for j in range(seg + 1):
        u = j / seg; dd = h * np.cos(ang) + np.array([0, np.sin(ang), 0]); nn = -h * np.sin(ang) + np.array([0, np.cos(ang), 0])
        for q in (-1, 0, 1):
            p.append(c + side * q * W / 2 - nn * abs(q) * W / 2 * fold); n.append([*T.unit(nn * .55 + dd * .55 + side * q * .35 + np.array([0, .25, 0])), ao * (.5 + .5 * u)]); t.append(cell_uv(row, q * .5 + .5, u))
        c = c + dd * L / seg; ang -= droop / seg * (.5 + u)
    idx = []
    for j in range(seg):
        for q in range(2): b = j * 3 + q; idx += [b, b + 1, b + 3, b + 1, b + 4, b + 3]
    buf.add(p, n, t, idx)


def sabal(seed, height, leaves):
    rng = np.random.default_rng(seed); bark, leaf, barkL, leafL = T.Buf(), T.Buf(), T.Buf(), T.Buf()
    ks = np.linspace(0, 1, 17); path = np.stack([.18 * ks ** 2, ks * (height + .2) - .2, .1 * np.sin(ks * 2)], 1)
    rad = .185 + .05 * np.exp(-ks * 14) + .012 * (np.arange(17) % 2) + .05 * np.clip(ks - .86, 0, 1) / .14
    T.tube(bark, path, rad, 9); T.tube(barkL, path[::4], rad[::4], 5)
    top = path[-1]
    for i in range(leaves):
        t = i / leaves; a = i * 2.39996 + rng.normal(0, .15); el = 1.35 - 2.25 * t ** .85 + rng.normal(0, .1)
        d = np.array([np.cos(a) * np.cos(el), np.sin(el), np.sin(a) * np.cos(el)]); side = np.array([-np.sin(a), 0, np.cos(a)])
        L = rng.uniform(1.95, 2.35); ao = .95 - .4 * t
        card(leaf, top, d, side, L, 1.75, 4, .75 + .35 * t, .32, 0, ao)
        card(leafL, top, d, side, L, 1.75, 2, .75 + .35 * t, .32, 0, ao)
    print('sabal tris', len(bark.i) // 3, len(leaf.i) // 3, '| far', len(barkL.i) // 3, len(leafL.i) // 3)
    return bark, leaf, barkL, leafL


def pine(seed, height):
    rng = np.random.default_rng(seed); bark, leaf, barkL, leafL = T.Buf(), T.Buf(), T.Buf(), T.Buf()
    ks = np.linspace(0, 1, 12); path = np.stack([.35 * np.sin(ks * 2.6), ks * (height + .2) - .2, .25 * np.sin(ks * 3.4 + 1) - .21], 1)
    rad = .19 * (1 - .82 * ks) + .05 * np.exp(-ks * 16)
    T.tube(bark, path, rad, 8); T.tube(barkL, path[[0, 4, 8, 11]], rad[[0, 4, 8, 11]], 5)
    n = 21
    for i in range(n):
        t = i / (n - 1); y = height * (.60 + .39 * t) + rng.normal(0, .12); a = i * 2.39996 + rng.normal(0, .3)
        root = np.array([np.interp(y / height, ks, path[:, 0]), y, np.interp(y / height, ks, path[:, 2])])
        L = (2.5 * (1 - t) ** .6 + .55) * rng.uniform(.65, 1.12) * (1 if t > .12 else .75); h = np.array([np.cos(a), 0, np.sin(a)])
        rise = .12 + .75 * t
        bp = np.stack([root + h * L * k + np.array([0, L * (rise * k + .28 * k * k), 0]) for k in (0, .4, .75, 1)])
        br = np.array([.055, .042, .028, .014]) * (.7 + .5 * (1 - t)); T.tube(bark, bp, br, 5); T.tube(barkL, bp[[0, 3]], br[[0, 2]], 3)
        spots = [(1., 0), (.78, 1), (.78, -1), (.52, 1)] if L > 1.1 else [(1., 0), (.6, 1)]
        for k, off in spots:
            at = root + h * L * k * .9 + np.array([0, L * (rise * k + .28 * k * k), 0]); b = a + off * 1.0 + rng.normal(0, .2); el = .55 + .35 * t + rng.normal(0, .15)
            d = np.array([np.cos(b) * np.cos(el), np.sin(el), np.sin(b) * np.cos(el)]); s = np.array([-np.sin(b), 0, np.cos(b)]); u = np.cross(s, d)
            size = rng.uniform(1.15, 1.5); ao = .62 + .38 * t
            for sd in (s, u): card(leaf, at - d * .25, d, sd, size, size, 1, .1, .0, 1, ao)
            if off != -1: card(leafL, at - d * .25, d, s if i % 2 else u, size * 1.2, size * 1.35, 1, .1, .0, 1, ao)
    print('pine tris', len(bark.i) // 3, len(leaf.i) // 3, '| far', len(barkL.i) // 3, len(leafL.i) // 3)
    return bark, leaf, barkL, leafL


if __name__ == '__main__':
    meta = json.loads((OUT / 'trees.json').read_text()); blob = (OUT / 'trees.bin').read_bytes()
    colour = np.array(Image.open(OUT / 'foliage_c.webp').convert('RGBA')); normal = np.array(Image.open(OUT / 'foliage_n.webp').convert('RGB'))
    if 'sabal' in meta:
        # Running again: drop the earlier additions first.
        blob = blob[:min(p[k] for p in meta['sabal'].values() for k in ('pos', 'nrm', 'uv', 'idx'))]; meta.pop('sabal'); meta.pop('pine')
        colour, normal = colour[:, :C * 2], normal[:, :C * 2]
    else:
        # The old cells now fill two thirds of the atlas.
        raw = bytearray(blob)
        for parts in meta.values():
            for part in ('leaf', 'leafFar'):
                o = parts[part]; uv = np.frombuffer(raw, np.float32, o['verts'] * 2, o['uv']).copy(); uv[::2] *= 2 / 3; raw[o['uv']:o['uv'] + uv.nbytes] = uv.tobytes()
        blob = bytes(raw)
    cells, bumps = [], []
    for im, k in ((fan(), 2.2), (tuft(), 1.6)):
        a = T.bleed(np.array(im)); a[:, :2, 3] = 0; a[:, -2:, 3] = 0; a[:2, :, 3] = 0
        cells.append(a); bumps.append(relief(im, k))
    Image.fromarray(np.hstack([colour, np.vstack(cells)])).save(OUT / 'foliage_c.webp', quality=88, alpha_quality=95, method=6, exact=True)
    Image.fromarray(np.hstack([normal, np.vstack(bumps)])).save(OUT / 'foliage_n.webp', quality=82, method=6)
    for name, parts in (('sabal', sabal(8, 6.4, 38)), ('pine', pine(11, 14.0))):
        meta[name] = {}
        for part, b in zip(('bark', 'leaf', 'barkFar', 'leafFar'), parts):
            o = {'verts': len(b.p), 'count': len(b.i)}
            for key, arr in (('pos', np.array(b.p, np.float32)), ('nrm', np.int8(np.clip(np.round(np.array(b.n) * 127), -127, 127))), ('uv', np.array(b.t, np.float32)), ('idx', np.array(b.i, np.uint16))):
                blob += b'\0' * (-len(blob) % 4); o[key] = len(blob); blob += arr.tobytes()
            meta[name][part] = o
    (OUT / 'trees.bin').write_bytes(blob); (OUT / 'trees.json').write_text(json.dumps(meta, separators=(',', ':')))
    print('trees.bin', len(blob) // 1024, 'KB')
