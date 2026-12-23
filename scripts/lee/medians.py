"""What fills the medians of divided roads: concrete, mulch, planted beds or grass, read from the photograph and the lidar.

Runs at the end of lidar.py; on its own for one or more places: python scripts/lee/medians.py cape-coral ...
Writes road.md, one letter for every 8 m of a one-way road with a median on its left, and adds the shrubs to hedges.
"""
import json, os, sys
import cv2
import numpy as np
from scipy import ndimage as ndi

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
WORK = os.path.join(ROOT, 'scripts', 'out', 'lee')
RES, STEP = 0.35, 8.0


def samples(r, step):
    """Points along a road with their unit directions and distance from its start."""
    p = np.array(r['p'], float).reshape(-1, 2)
    d = np.diff(p, axis=0); l = np.hypot(*d.T); s0 = np.concatenate([[0], np.cumsum(l)])
    s = np.arange(step / 2, max(s0[-1], step / 2 + 0.01), step)
    i = np.clip(np.searchsorted(s0, s, 'right') - 1, 0, len(l) - 1)
    u = d[i] / np.maximum(l[i], 1e-6)[:, None]
    return p[i] + u * (s - s0[i])[:, None], u, s


def side_pave(r, side, s):
    pv = (r.get('pv') or ['', ''])[side]
    if not pv: return np.zeros(len(s))
    v = np.array([int(c, 36) / 2 for c in pv])
    return v[np.clip((s / STEP).astype(int), 0, len(v) - 1)]


def medians(city, raw):
    z = np.load(os.path.join(WORK, city['id'] + '.npz')); a, half = z['rgbn'], float(z['half'])
    q = np.load(os.path.join(WORK, city['id'] + '-lidar.npz')); H, lh = np.nan_to_num(q['H'].astype(np.float32)), float(q['half'])
    n = a.shape[0]; k = n / (2 * half)
    road = np.zeros((n, n), np.uint8)
    for r in raw['roads']:
        c, u, s = samples(r, 4.0)
        nr = np.stack([-u[:, 1], u[:, 0]], 1)
        L, R = r['w'] / 2 + side_pave(r, 0, s), r['w'] / 2 + side_pave(r, 1, s)
        quad = np.stack([c - u * 2.2 - nr * L[:, None], c + u * 2.2 - nr * L[:, None], c + u * 2.2 + nr * R[:, None], c - u * 2.2 + nr * R[:, None]], 1)
        for f in quad: cv2.fillConvexPoly(road, np.round((f + half) * k * 8).astype(np.int32), 1, shift=3)
    old = np.array(raw.get('hedges') or [], float).reshape(-1, 3)
    bushes, tally = [], {}
    rng = np.random.default_rng(5)
    for r in raw['roads']:
        r.pop('md', None)
        if not r['o'] or r.get('br') or not 1 <= r['c'] <= 4: continue
        c, u, s = samples(r, 2.0)
        left = np.stack([u[:, 1], -u[:, 0]], 1)
        edge = r['w'] / 2 + side_pave(r, 0, s)
        off = np.arange(0.7, 17, RES)
        at = c[:, None] + left[:, None] * (edge[:, None] + off[None])[..., None]
        px = np.clip(((at + half) * k).astype(int), 0, n - 1)
        hit = road[px[..., 1], px[..., 0]] > 0
        end = np.where(hit.any(1), hit.argmax(1), 0)
        mid = np.clip(((c + half) * k).astype(int), 0, n - 1)
        base = np.median(a[mid[:, 1], mid[:, 0], :3].mean(1)) if len(mid) else 150
        letters = []
        for j in range(int(np.ceil(max(s[-1], 1) / STEP))):
            rows = np.flatnonzero(np.abs(s - (j + 0.5) * STEP) < 6)
            pts = [px[i, 1:max(2, end[i] - 1)] for i in rows if end[i] >= 2]
            if len(pts) < 2: letters.append('-'); continue
            pts = np.concatenate(pts); v = a[pts[:, 1], pts[:, 0]].astype(float)
            w = (pts + 0.5) / k - half
            h = ndi.map_coordinates(H, [(w[:, 1] + lh) / 0.5 - 0.5, (w[:, 0] + lh) / 0.5 - 0.5], order=1)
            nd = (v[:, 3] - v[:, 0]) / (v[:, 3] + v[:, 0] + 1); lum = v[:, :3].mean(1)
            plant = (h > 0.3) & (h < 2.4) & (nd > -0.05)
            grey = np.median(lum)
            if grey > base * 0.93 and np.median(nd) < 0.06: t = 'c'
            elif np.median(nd) > 0.1 and plant.mean() < 0.15 and grey > base * 0.42: t = 'g'
            elif plant.mean() > 0.15: t = 'p'
            else: t = 'm'
            letters.append(t); tally[t] = tally.get(t, 0) + 1
        if set(letters) - {'-'}: r['md'] = ''.join(letters)
        # One shrub roughly every metre and a bit wherever the laser met something between ankle and head height.
        for i in range(len(s)):
            for o in np.arange(1, end[i] - 1, 3):
                x, y = at[i, int(o)] + rng.uniform(-0.35, 0.35, 2)
                b = H[int(np.clip((y + lh) / 0.5, 0, H.shape[0] - 1)), int(np.clip((x + lh) / 0.5, 0, H.shape[1] - 1))]
                p = a[px[i, int(o), 1], px[i, int(o), 0]].astype(float)
                if 0.3 < b < 2.4 and (p[3] - p[0]) / (p[3] + p[0] + 1) > -0.05: bushes.append((x, y, float(np.clip(b, 0.45, 1.6))))
    new = np.array(bushes, float).reshape(-1, 3)
    if len(new) and len(old):
        from scipy.spatial import cKDTree
        new = new[cKDTree(old[:, :2]).query(new[:, :2])[0] > 1.0]
    if len(new):
        keep = np.ones(len(new), bool)  # the opposite carriageway found the same shrubs
        from scipy.spatial import cKDTree
        t = cKDTree(new[:, :2])
        for i, j in sorted(t.query_pairs(0.8)):
            if keep[i]: keep[j] = False
        new = new[keep]
    raw['hedges'] = [round(float(v), 1) for b in np.concatenate([old, new]) for v in b]
    print(f"  medians {tally}, {len(new)} shrubs", flush=True)


if __name__ == '__main__':
    for city in json.load(open(os.path.join(ROOT, 'src', 'data', 'cities.json'), encoding='utf8')):
        if city['id'] not in sys.argv[1:]: continue
        path = os.path.join(ROOT, 'public', 'data', 'cities', city['id'] + '.json')
        raw = json.load(open(path, encoding='utf8'))
        print(city['id'], flush=True)
        medians(city, raw)
        json.dump(raw, open(path, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
