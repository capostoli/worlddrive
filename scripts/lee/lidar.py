"""Real building heights, roof shapes, roof colours and individual trees for the Lee County places.

Input: USGS 3DEP lidar tiles (public domain, 2018; the fastest copy is Planetary Computer's "3dep-lidar-copc") in a folder, plus the photographs saved by aerial.py.
Patches public/data/cities/<id>.json in place. Run after scripts/fetch-cities.mjs.

Usage: python scripts/lee/lidar.py <tile folder> [id ...]     needs numpy, scipy, opencv-python, laspy[lazrs], pyproj
"""
import glob, json, math, os, sys
import cv2
import laspy
import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as ndi

from medians import medians

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WORK = os.path.join(ROOT, 'scripts', 'out', 'lee')
RES = 0.5
MAX_TREES = 15000
MAX_HEDGES = 9000
MAX_SCRUB = 11000
TILE = 1024


def rasters(city, folder):
    """Height above ground and share of multiple returns on a 50 cm grid (x east, y south, origin at the city centre)."""
    half = city['radius'] + 230
    n = int(2 * half / RES)
    lat0, lon0 = city['lat'], city['lon']
    kx, ky = 111320 * math.cos(math.radians(lat0)), 110540
    # Copies of the survey come in Albers (USGS) and UTM (Planetary Computer): ask each file.
    known = {}
    top, low = np.full(n * n, -99, np.float32), np.full(n * n, 999, np.float32)
    first, multi = np.zeros(n * n, np.uint16), np.zeros(n * n, np.uint16)
    used = 0
    for f in sorted(glob.glob(os.path.join(folder, '*.laz'))):
        with laspy.open(f) as r:
            h = r.header
            crs = h.parse_crs()
            crs = crs.sub_crs_list[0] if crs.sub_crs_list else crs
            if crs.name not in known:
                known[crs.name] = Transformer.from_crs(crs, 4326, always_xy=True), Transformer.from_crs(4326, crs, always_xy=True).transform(lon0, lat0)
            to_ll, (cx, cy) = known[crs.name]
            if h.mins[0] > cx + half * 1.1 or h.maxs[0] < cx - half * 1.1 or h.mins[1] > cy + half * 1.1 or h.maxs[1] < cy - half * 1.1:
                continue
            # The projection is so smooth over one kilometre that a quadratic fit is exact to a millimetre.
            gx, gy = [v.ravel() for v in np.meshgrid(np.linspace(h.mins[0], h.maxs[0], 6), np.linspace(h.mins[1], h.maxs[1], 6))]
            lon, lat = to_ll.transform(gx, gy)
            ox, oy = h.mins[0], h.mins[1]
            basis = lambda x, y: np.stack([np.ones_like(x), x, y, x * y, x * x, y * y], -1)
            A = basis((gx - ox) / 1000, (gy - oy) / 1000)
            fx, fy = np.linalg.lstsq(A, (lon - lon0) * kx, rcond=None)[0], np.linalg.lstsq(A, (lat0 - lat) * ky, rcond=None)[0]
            for p in r.chunk_iterator(4_000_000):
                x, y, z = (np.asarray(p.x) - ox) / 1000, (np.asarray(p.y) - oy) / 1000, np.asarray(p.z).astype(np.float32)
                B = basis(x, y)
                ix, iy = ((B @ fx + half) / RES).astype(np.int32), ((B @ fy + half) / RES).astype(np.int32)
                cls = np.asarray(p.classification)
                ok = (ix >= 0) & (iy >= 0) & (ix < n) & (iy < n) & (cls != 7) & (cls != 18) & (z > -5) & (z < 160)
                k, z, cls = (iy[ok].astype(np.int64) * n + ix[ok]), z[ok], cls[ok]
                one, many = np.asarray(p.return_number)[ok] == 1, np.asarray(p.number_of_returns)[ok] > 1
                np.maximum.at(top, k[one], z[one])
                g = cls == 2
                np.minimum.at(low, k[g], z[g])
                np.add.at(first, k[one], 1)
                np.add.at(multi, k[one & many], 1)
            used += 1
    top, low, first, multi = (a.reshape(n, n) for a in (top, low, first, multi))
    # Ground: lowest returns on a 4 m grid, gaps filled from the nearest known cell.
    m = n // 8
    g = low[:m * 8, :m * 8].reshape(m, 8, m, 8).min((1, 3))
    idx = ndi.distance_transform_edt(g > 900, return_distances=False, return_indices=True)
    g = ndi.median_filter(g[tuple(idx)], 7)
    ground = cv2.resize(g, (n, n), interpolation=cv2.INTER_LINEAR)
    seen = top > -90
    idx = ndi.distance_transform_edt(~seen, return_distances=False, return_indices=True)
    height = np.where(ndi.binary_dilation(seen, iterations=2), top[tuple(idx)], ground) - ground
    print(f"  {used} tiles, {seen.mean():.0%} of cells hit", flush=True)
    return half, np.clip(height, 0, 120), multi / np.maximum(first, 1), seen, g


def photo(city, half, n):
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    a, h = z['rgbn'], float(z['half'])
    c = a.shape[0] / 2
    r = int(round(half / h * c))
    s = int(c - r)
    return cv2.resize(a[s:s + 2 * r, s:s + 2 * r], (n, n), interpolation=cv2.INTER_AREA)


def ring_px(p, half):
    return np.round((np.array(p, np.float32).reshape(-1, 2) + half) / RES * 8).astype(np.int32)


def surface_hex(rgb):
    """Sunlit photograph -> surface colour, on the same scale as the ground shader."""
    v = (np.asarray(rgb, np.float64) / 255) ** 2.2
    lum = v @ [0.2126, 0.7152, 0.0722]
    v = np.clip(lum + (v - lum) * 1.25, 0.004, 1) * 0.72
    return ''.join(f'{int(round(255 * c ** (1 / 2.2))):02x}' for c in v)


def largest_rect(m):
    """Largest all-true rectangle of a mask: (area, top, left, bottom, right), ends exclusive."""
    best, h = (0, 0, 0, 0, 0), np.zeros(m.shape[1] + 1, int)
    for y, row in enumerate(m):
        h[:-1] = np.where(row, h[:-1] + 1, 0)
        stack = []
        for x, v in enumerate(h.tolist()):
            start = x
            while stack and stack[-1][1] >= v:
                start, t = stack.pop()
                if t * (x - start) > best[0]: best = (t * (x - start), y + 1 - t, start, y + 1, x)
            stack.append((start, v))
    return best


def wings(p, height, eave):
    """Cover a footprint with overlapping rectangles, one per roof wing, and measure each wing's ridge.

    Drawn as separate hipped or gabled roofs they intersect into the ridges and valleys of the real house.
    Returns [angle, cx, cy, length, width, rise, ...] in metres, or None when rectangles do not fit the outline.
    """
    xy = np.array(p).reshape(-1, 2)
    e = np.roll(xy, -1, 0) - xy
    L = np.hypot(*e.T)
    a4 = np.angle((L * np.exp(4j * np.arctan2(e[:, 1], e[:, 0]))).sum()) / 4
    R = np.array([[math.cos(a4), math.sin(a4)], [-math.sin(a4), math.cos(a4)]])
    q = xy @ R.T
    lo, res = q.min(0), 0.5
    w, h = np.ceil((q.max(0) - lo) / res).astype(int) + 1
    if w * h > 40000: return None
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [np.round((q - lo) / res * 8 - 4).astype(np.int32)], 1, shift=3)
    m = m.astype(bool); left = m.copy(); out = []
    for _ in range(7):
        area, y0, x0, y1, x1 = largest_rect(left)
        if area * res * res < 5 or min(y1 - y0, x1 - x0) * res < 1.9: break
        # Run the wing on under the neighbouring roof as far as the house itself goes.
        while y0 > 0 and m[y0 - 1, x0:x1].all(): y0 -= 1
        while y1 < h and m[y1, x0:x1].all(): y1 += 1
        while x0 > 0 and m[y0:y1, x0 - 1].all(): x0 -= 1
        while x1 < w and m[y0:y1, x1].all(): x1 += 1
        left[y0:y1, x0:x1] = False
        out.append([(x0 + x1) / 2 * res, (y0 + y1) / 2 * res, (x1 - x0) * res, (y1 - y0) * res])
    if not out or left.sum() > 0.2 * m.sum(): return None
    flat = [round(float(a4), 3)]
    for cx, cy, lx, ly in out:
        turn = ly > lx
        along, across = (ly, lx) if turn else (lx, ly)
        # Ridge height along the middle of the wing, clear of the hips.
        s = np.linspace(-0.5, 0.5, 9) * max(0.0, along - across)
        u = np.stack([np.zeros(9), s], 1) if turn else np.stack([s, np.zeros(9)], 1)
        z = height((np.array([cx, cy]) + lo + u) @ R)
        rise = float(np.median(z)) - eave
        rise = min(max(rise, across * 0.09), across * 0.42)
        c = (np.array([cx, cy]) + lo) @ R
        flat += [round(float(c[0]), 1), round(float(c[1]), 1), round(lx, 1), round(ly, 1), round(rise, 1)]
    return flat


def buildings(raw, half, H, soft, seen, img, ndvi):
    n = H.shape[0]
    shaped = gone = pitched = 0
    taken = np.zeros((n, n), np.uint8)
    keep, remap = [], {}
    for bi, b in enumerate(raw['buildings']):
        q = ring_px(b['p'], half)
        x0, y0 = np.maximum(q.min(0) // 8 - 3, 0)
        x1, y1 = np.minimum(q.max(0) // 8 + 4, n)
        if x1 - x0 < 5 or y1 - y0 < 5:
            remap[bi] = len(keep); keep.append(b); continue
        m = np.zeros((y1 - y0, x1 - x0), np.uint8)
        cv2.fillPoly(m, [q - [x0 * 8, y0 * 8]], 1, shift=3)
        win = np.s_[y0:y1, x0:x1]
        dist = cv2.distanceTransform(m, cv2.DIST_L2, 3) * RES
        core = dist > min(0.9, dist.max() * 0.5)
        h, s, veg = H[win][core], soft[win][core], ndvi[win][core]
        ok = seen[win][core]
        # An empty lot today: grass where the footprint is. Hurricane Ian took many buildings the map still shows.
        if not b.get('k') and len(veg) > 40 and np.median(veg) > 0.16 and (veg > 0.1).mean() > 0.75 and not b.get('o'):
            gone += 1
            continue
        remap[bi] = len(keep); keep.append(b)
        cv2.fillPoly(taken, [q], 1, shift=3)
        roof = img[win][core][:, :3]
        lit = roof[roof.sum(1) >= np.percentile(roof.sum(1), 45)]
        b['rc'] = surface_hex(np.median(lit, 0))
        solid = ok & (s < 0.55)
        if solid.sum() < 24 or (h[solid] > 2.1).mean() < 0.6:
            # Built since the survey (or not covered): a plain low building, unless the map gives real storeys.
            if not b.get('lv') and not b.get('k'):
                b['h'] = min(b.get('h', 5), 5.2 if len(veg) * RES * RES < 700 else 7.5)
            continue
        r = h[solid & (h > 2.1)]
        ridge, body = np.percentile(r, 94), np.percentile(r, 50)
        d = dist[core][solid & (h > 2.1)]
        edge = r[d < 2.0]
        eave = np.percentile(edge, 35) if len(edge) > 8 else np.percentile(r, 12)
        area = m.sum() * RES * RES
        wide = dist.max() * 2
        rise = ridge - eave
        if b.get('r') is None:
            slope = rise / max(1.0, dist.max())
            if 0.9 < rise < 9 and slope > 0.13 and area < 2600 and wide < 34 and (r > eave + rise * 0.3).mean() > 0.4:
                # Hipped or gabled: does the ridge run on to the end walls?
                pts = b['p']; xy = np.array(pts).reshape(-1, 2)
                e = np.roll(xy, -1, 0) - xy; L = np.hypot(*e.T); u = e[L.argmax()] / max(L.max(), 1e-6)
                yy, xx = np.nonzero(core); P = np.stack([(xx + x0) * RES - half, (yy + y0) * RES - half], 1)[solid & (h > 2.1)]
                a = P @ u; w = P @ [-u[1], u[0]]
                la, lw = np.ptp(a), np.ptp(w)
                if la < lw: a, w, la, lw = w, a, lw, la
                mid = np.abs(w - np.median(w)) < max(0.8, lw * 0.12)
                end = mid & (np.minimum(a - a.min(), a.max() - a) < max(1.4, la * 0.1))
                hip = end.sum() < 4 or np.median(r[end]) < eave + rise * 0.62
                b['r'] = 2 if hip else 1
                b['rh'] = round(float(rise), 1)
                b['h'] = round(float(ridge), 1)
                at = lambda q: ndi.map_coordinates(H, [(q[:, 1] + half) / RES - 0.5, (q[:, 0] + half) / RES - 0.5], order=1, mode='nearest')
                w5 = wings(b['p'], at, float(eave))
                if w5: b['w'] = w5
                pitched += 1
            else:
                b['r'] = 0
                b['h'] = round(float(body if ridge - body < 2.5 else np.percentile(r, 70)), 1)
        else:
            b['h'] = round(float(ridge), 1)
        shaped += 1
    raw['buildings'] = keep
    for p in raw.get('parts', []):
        if 'b' in p:
            if p['b'] in remap: p['b'] = remap[p['b']]
            else: p.pop('b')
    print(f"  {len(keep)} buildings: {shaped} measured ({pitched} pitched), {gone} vacant lots removed", flush=True)
    return taken


def clear_lanes(raw):
    """Footprints mapped a metre or three into the street would wall off a lane: set small houses back, trim big ones."""
    segs = []
    for r in raw['roads']:
        if r.get('br') or r['c'] == 7: continue
        p = np.array(r['p'], float).reshape(-1, 2)
        for a, b in zip(p[:-1], p[1:]): segs.append((*a, *b, r['w'] / 2 + 0.5))
    segs = np.array(segs); d = segs[:, 2:4] - segs[:, :2]; dd = np.maximum((d ** 2).sum(1), 1e-6)

    def intrusion(q):
        """How far each point must move, and which way, to stand clear of the nearest road."""
        t = np.clip(((q[:, None] - segs[None, :, :2]) * d).sum(-1) / dd, 0, 1)
        v = q[:, None] - (segs[None, :, :2] + t[..., None] * d); l = np.hypot(v[..., 0], v[..., 1])
        need = segs[None, :, 4] - l; k = need.argmax(1); i = np.arange(len(q))
        return need[i, k], v[i, k] / np.maximum(l[i, k], 1e-6)[:, None]
    moved = trimmed = 0
    for b in raw['buildings']:
        if b.get('k') or b.get('o') or b.get('i'): continue
        p = np.array(b['p'], float).reshape(-1, 2); q = np.roll(p, -1, 0)
        start, small = p.copy(), abs(np.sum(p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1])) / 2 < 620
        near = (np.abs(segs[:, :2] + d / 2 - p.mean(0)).max(1) - np.abs(d).max(1) / 2 < np.ptp(p, axis=0).max() + 9)
        if not near.any(): continue
        for _ in range(4):
            e = np.roll(p, -1, 0) - p
            edge = np.concatenate([p + e * f for f in (0, 0.25, 0.5, 0.75)])
            need, way = intrusion(edge)
            if need.max() < 0.12: break
            if small: p = p + way[need.argmax()] * (need.max() + 0.02)
            else:
                n = len(p); push = np.maximum(need, 0)
                for i in range(n):
                    # A wall that crosses the lane moves by its two ends.
                    c = [i] + [i + n * f for f in (1, 2, 3)] + [(i - 1) % n + n * f for f in (1, 2, 3)]
                    j = max(c, key=lambda x: push[x])
                    if push[j] > 0.05: p[i] = p[i] + way[j] * (push[j] + 0.02)
        far = np.hypot(*(p - start).T).max()
        if far < 0.1 or far > 4: continue
        if small:
            s = p[0] - start[0]; w = b.get('w')
            if w:
                for i in range(1, len(w), 5): w[i] = round(float(w[i] + s[0]), 1); w[i + 1] = round(float(w[i + 1] + s[1]), 1)
            moved += 1
        else: trimmed += 1
        b['p'] = [round(float(v), 1) for v in p.ravel()]
    print(f"  {moved} houses set back from the lane, {trimmed} larger footprints trimmed", flush=True)


def brick_streets(city, raw):
    """Mark streets the photographs show to be laid in red brick; few of them are tagged in the map."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    im, half = z['rgbn'], float(z['half'])
    n, found = im.shape[0], []
    for r in raw['roads']:
        if r.get('br') or r.get('s') is not None: continue
        p, at = np.array(r['p'], float).reshape(-1, 2), []
        for a, b in zip(p[:-1], p[1:]):
            l = np.hypot(*(b - a))
            if l < 0.1: continue
            c = a + (b - a) * (np.arange(0, l, 2)[:, None] / l)
            for o in (-1.5, 0, 1.5): at.append(c + np.array([a[1] - b[1], b[0] - a[0]]) / l * o)
        if not at: continue
        q = ((np.concatenate(at) + half) * n / (2 * half)).astype(int)
        q = q[((q >= 0) & (q < n)).all(1)]
        c = im[q[:, 1], q[:, 0]].astype(float); m = c[:, :3].mean(1)
        c = c[(m > 60) & (c[:, 3] < c[:, 0] * 1.5)]  # neither shade nor leaves
        if len(c) < 50: continue
        red, green, blue = np.median(c[:, :3], 0)
        # Beige concrete is as warm as brick, but brick is redder than it is yellow.
        if red - green > 0.09 * green and red - blue > 0.12 * green:
            r['s'] = 1; found.append(raw['roadNames'][r['n']] if r['n'] >= 0 else 'unnamed')
    print(f"  {len(found)} brick streets: {', '.join(sorted(set(found)))}", flush=True)


def unpaint_brick(city, raw):
    """Nobody paints bays on a brick promenade that crosses a car park."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    im, half = z['rgbn'], float(z['half'])
    k = im.shape[0] / (2 * half)
    old = np.array(raw.get('bays', []), float).reshape(-1, 3)
    brick = np.zeros(len(old), bool)
    for i, b in enumerate(old):
        x, y = ((b[:2] + half) * k).astype(int); r = int(1.4 * k)
        c = np.median(im[max(0, y - r):y + r, max(0, x - r):x + r, :3].reshape(-1, 3), 0)
        brick[i] = c[0] - c[1] > 0.09 * c[1] and c[0] - c[2] > 0.12 * c[1] and c.mean() > 90
    # A lone red bay is a red car.
    at = old[brick, :2]
    for i in np.flatnonzero(brick): brick[i] = (np.hypot(*(at - old[i, :2]).T) < 9).sum() >= 5
    keep = old[~brick]
    raw['bays'] = [int(v) if float(v).is_integer() else float(v) for b in keep for v in b]
    print(f"  {len(old) - len(keep)} of {len(old)} bays dropped from brick paving", flush=True)


def low_roofs(raw, half, H):
    """Block houses and manufactured homes carry roofs too shallow for the pitch test; nobody here builds parapets on a house."""
    done = 0
    for b in raw['buildings']:
        if b.get('w') or b.get('k') or b.get('i') or b.get('r') not in (0, None) or b.get('use') not in (None, 'home') or b['h'] > 7: continue
        p = np.array(b['p'], float).reshape(-1, 2); q = np.roll(p, -1, 0)
        if not 18 < abs(np.sum(p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1])) / 2 < 620: continue
        k = ring_px(b['p'], half); x0, y0 = k.min(0) // 8 - 1; x1, y1 = k.max(0) // 8 + 2
        if x0 < 0 or y0 < 0 or x1 > H.shape[1] or y1 > H.shape[0]: continue
        m = np.zeros((y1 - y0, x1 - x0), np.uint8); cv2.fillPoly(m, [k - [x0 * 8, y0 * 8]], 1, shift=3)
        d = cv2.distanceTransform(m, cv2.DIST_L2, 3) * RES; h = H[y0:y1, x0:x1]
        roof = (d > 0.8) & (h > 2.1) & (h < 8)
        if b.get('r') is None or roof.sum() < 20: eave, at = 3.0, lambda q: np.full(len(q), 4.9)
        else:
            rim = h[roof & (d < 2.2)]
            eave = float(np.clip(np.percentile(rim if len(rim) > 8 else h[roof], 35), 2.3, 6))
            at = lambda q: ndi.map_coordinates(H, [(q[:, 1] + half) / RES - 0.5, (q[:, 0] + half) / RES - 0.5], order=1, mode='nearest')
        w = wings(b['p'], at, eave)
        if not w: continue
        b['w'], b['r'], b['rh'] = w, 1 if len(b['p']) <= 8 else 2, round(max(w[5::5]), 1)
        b['h'] = round(eave + b['rh'], 1); done += 1
    print(f"  {done} shallow house roofs", flush=True)


def shoreline(city, raw, taken, half, G, seen):
    """Water as it lies today, read from the infrared photograph; the map only fills in what covers it.

    Water is dark in the infrared. Bridges, docks, boats and overhanging trees are not, so gaps the map calls water are
    filled when they are thin or small, while a wide dry gap is new land (the beaches were rebuilt after 2022).
    Dark tarmac looks the same, but it lies above the canal beside it and sends the laser back, which water mostly swallows.
    """
    out = []
    for name, res in (('', 1.0), ('-far', 7.4)):
        z = np.load(os.path.join(WORK, city['id'] + name + '.npz'))
        a, h = z['rgbn'], float(z['half'])
        n = int(round(2 * h / res))
        a = cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA).astype(np.float32)
        nir, green = a[..., 3], a[..., 1]
        blue = cv2.blur((green - nir) / (green + nir + 1), (5, 5))
        wet = cv2.medianBlur((((green - nir) / (green + nir + 1) > 0.12) | (nir < 40)).astype(np.uint8), 5)
        px = lambda p: np.round((np.array(p, np.float32).reshape(-1, 2) + h) / res * 8).astype(np.int32)
        told = np.zeros((n, n), np.uint8)
        for k in raw['areas']:
            if k['k'] != 8: continue
            t = np.zeros_like(told)
            cv2.fillPoly(t, [px(k['p'])], 1, shift=3)
            for i in k.get('i', []): cv2.fillPoly(t, [px(i)], 0, shift=3)
            told |= t
        if not name:
            built = np.zeros((n, n), np.uint8)
            for b in raw['buildings']: cv2.fillPoly(built, [px(b['p'])], 1, shift=3)
            road = np.zeros((n, n), np.uint8)
            # Only a bridge has water under it: an ordinary street in 'water' means the map is wrong there.
            for r in raw['roads']:
                if r.get('br'): cv2.polylines(road, [px(r['p'])], False, 1, max(1, int(round((r['w'] + 18) / res))), shift=3)
            for w in raw.get('walks', []): cv2.polylines(road, [px(w['p'])], False, 1, 4, shift=3)
            wet[built > 0] = 0
        k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5) if not name else (3, 3))
        dry = ((told > 0) & (wet == 0)).astype(np.uint8)
        if not name: dry[road > 0] = 0
        dry = cv2.morphologyEx(dry, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9) if not name else (3, 3)))
        c, lab, stat, _ = cv2.connectedComponentsWithStats(dry, connectivity=8)
        deep = ndi.maximum(cv2.distanceTransform(dry, cv2.DIST_L2, 3) * res, lab, np.arange(c))
        # A long thin dry strip in open water is a bridge the street data missed, not land.
        land = np.isin(lab, [i for i in range(1, c) if stat[i, 4] * res * res > 420 and (deep[i] > 12 or stat[i, 4] * res * res < 2500)])
        sure = ((told > 0) & ~land).astype(np.uint8)
        # Extra water must be sizeable and touch water the map knows; dark roofs and shade do neither.
        more = ((wet > 0) & (told == 0)).astype(np.uint8)
        if not name:
            at = (np.arange(n) + 0.5) * res - h
            i = np.clip(((at + half) / (2 * half) * G.shape[0]).astype(int), 0, G.shape[0] - 1)
            ground = G[np.ix_(i, i)].astype(np.float32)
            # The photograph reaches further than the laser survey: beyond it nothing is known about height.
            inside = np.abs(at) < half - 4
            inside = inside[:, None] & inside[None, :]
            # Level of the known water around every spot, averaged over a couple of hundred metres.
            box = lambda m: cv2.blur(m.astype(np.float32), (201, 201))
            known = (sure > 0) & np.isfinite(ground) & inside
            floor = float(np.median(ground[known])) if known.any() else 0.0
            level = np.where(box(known) > 0.002, box(np.where(known, ground, 0)) / np.maximum(box(known), 1e-6), floor)
            usual = float(np.percentile(ground[known], 75)) if known.any() else 0.0
            j = np.clip(((at + half) / (2 * half) * seen.shape[0]).astype(int), 0, seen.shape[0] - 1)
            solid_share = cv2.blur(seen[np.ix_(j, j)].astype(np.float32), (11, 11))
            high = (ground > np.maximum(level, usual) + 0.35) & (solid_share > 0.65) & (blue < 0.35) & inside
            print(f"  {int((more[high] > 0).sum())} m2 of dark tarmac and shade above the water left dry", flush=True)
            more[high] = 0
        more = cv2.morphologyEx(more, cv2.MORPH_OPEN, k3)
        if not name:
            for r in raw['roads']: cv2.polylines(more, [px(r['p'])], False, 0, max(1, int(round((r['w'] + 5) / res))), shift=3)
        c, lab, stat, _ = cv2.connectedComponentsWithStats(more, connectivity=8)
        rim = np.unique(lab[(cv2.dilate(sure, np.ones((5, 5), np.uint8)) > 0) & (more > 0)])
        keep = [i for i in rim if i and stat[i, 4] * res * res > 120]
        if not name:
            # Canals and lakes the map has missed altogether: large, and blue or low with few laser returns.
            count = 0
            big = [i for i in range(1, c) if stat[i, 4] * res * res > 1500 and i not in set(keep)]
            for i, lie, back_ in zip(big, ndi.median(ground, lab, big) if big else [], ndi.mean(solid_share, lab, big) if big else []):
                x0, y0, w0, h0 = stat[i, :4]
                box_ = np.s_[max(0, y0 - 16):y0 + h0 + 16, max(0, x0 - 16):x0 + w0 + 16]
                me = (lab[box_] == i).astype(np.uint8)
                rim_ = (cv2.dilate(me, np.ones((25, 25), np.uint8)) > 0) & (cv2.dilate(me, np.ones((7, 7), np.uint8)) == 0) & (solid_share[box_] > 0.5)
                bank = float(np.median(ground[box_][rim_])) if rim_.sum() > 40 else -99
                # Lakes are far bluer than tarmac in the infrared (0.4 and up against 0.2), wherever the laser went.
                lake = float(np.median(blue[box_][me > 0])) > 0.35 and (back_ < 0.75 or inside[box_][me > 0].mean() < 0.5)
                if lake or back_ < 0.5 and inside[box_][me > 0].mean() > 0.8 and (lie < usual + 0.2 or lie < bank - 0.35):
                    keep.append(i); count += 1
            print(f"  {count} lakes and canals added that the map lacks", flush=True)
        extra = np.isin(lab, keep)
        water = cv2.morphologyEx((sure.astype(bool) | extra).astype(np.uint8), cv2.MORPH_CLOSE, k3)
        water = cv2.morphologyEx(water, cv2.MORPH_OPEN, k3)
        if name:
            # The sharp photograph already covers the middle.
            m = city['radius'] + 330; i0, i1 = int((h - m) / res) + 1, int((h + m) / res)
            water[i0:i1, i0:i1] = 0
        else: share = water.mean()
        edges, tree = cv2.findContours(water, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        back = lambda e: [round(float(v), 1) for v in ((cv2.approxPolyDP(e, 0.75, True).reshape(-1, 2) + 0.5) * res - h).ravel()]
        for i, e in enumerate(edges):
            if tree[0][i][3] >= 0 or cv2.contourArea(e) * res * res < (60 if not name else 4000): continue
            item = {'p': back(e), 'k': 8}
            holes, j = [], tree[0][i][2]
            while j >= 0:
                if cv2.contourArea(edges[j]) * res * res > (40 if not name else 3000) and len(edges[j]) > 4: holes.append(back(edges[j]))
                j = tree[0][j][0]
            if holes: item['i'] = holes
            if len(item['p']) >= 8: out.append(item)
    raw['areas'] = [k for k in raw['areas'] if k['k'] != 8] + out
    raw['waterways'] = []
    print(f"  shoreline: {len(out)} waters, {share:.1%} of the near ground, {sum(len(o['p']) for o in out) // 2} points", flush=True)


def decks(raw, half, H, G):
    """Height of every bridge and embankment road above the land around it, in decimetres per point (road.z)."""
    base = cv2.blur(cv2.erode(G.astype(np.float32), np.ones((75, 75), np.uint8)), (41, 41))
    grid = lambda m, q, step: ndi.map_coordinates(m, [(q[:, 1] + half) / step - 0.5, (q[:, 0] + half) / step - 0.5], order=1, mode='nearest')
    top = ndi.median_filter(H, 5)
    prof, node, reach = [], {}, {}
    key = lambda p: (round(p[0] * 10), round(p[1] * 10))
    for r in raw['roads']:
        p = np.array(r['p']).reshape(-1, 2)
        q, own = [p[0]], [True]
        for a, b in zip(p[:-1], p[1:]):
            k = max(1, math.ceil(np.hypot(*(b - a)) / 9))
            q += [a + (b - a) * t for t in np.linspace(0, 1, k + 1)[1:]]; own += [False] * (k - 1) + [True]
        q = np.array(q)
        z = grid(G, q, 4) - grid(base, q, 4)
        if not r.get('br'):
            for i in np.nonzero(own)[0]: reach[key(q[i])] = min(reach.get(key(q[i]), 99), max(float(z[i]) - 1.9, 0))
        if r.get('br'): z = z + np.maximum(grid(top, q, RES), 0)
        z = np.clip(z - 1.9, 0, 40)
        if len(z) > 4: z = np.convolve(np.pad(z, 2, 'edge'), [0.1, 0.2, 0.4, 0.2, 0.1], 'valid')
        prof.append((q, z, own))
        for i in np.nonzero(own)[0]: node.setdefault(key(q[i]), []).append((len(prof) - 1, i))
    # Trees over a creek read like a high deck: no bridge climbs from its banks faster than 9 %.
    spans = [(prof[i][0], prof[i][2]) for i, r in enumerate(raw['roads']) if r.get('br')]
    limits = [np.full(len(q), 99.0) for q, _ in spans]
    for _ in range(12):
        for (q, own), lim in zip(spans, limits):
            step = np.hypot(*np.diff(q, axis=0).T) * 0.09
            for i in np.nonzero(own)[0]: lim[i] = min(lim[i], reach.get(key(q[i]), 99))
            for i in range(1, len(q)): lim[i] = min(lim[i], lim[i - 1] + step[i - 1])
            for i in range(len(q) - 2, -1, -1): lim[i] = min(lim[i], lim[i + 1] + step[i])
            for i in np.nonzero(own)[0]: reach[key(q[i])] = min(reach.get(key(q[i]), 99), lim[i])
    for i, lim in zip([i for i, r in enumerate(raw['roads']) if r.get('br')], limits): np.minimum(prof[i][1], lim, out=prof[i][1])
    for uses in node.values():
        # Streets that meet share one height; a bridge meeting its approach takes the higher reading.
        m = max(prof[a][1][i] for a, i in uses)
        for a, i in uses: prof[a][1][i] = m
    # Gentle natural rises and low creek crossings stay flat: only real bridges, and the approaches that climb to them, are lifted.
    todo = [i for i, r in enumerate(raw['roads']) if r.get('br') and prof[i][1].max() >= 2.2]
    part = set(todo)
    while todo:
        q, z, own = prof[todo.pop()]
        for i in np.nonzero(own)[0]:
            if z[i] < 0.12: continue
            for a, _ in node[key(q[i])]:
                if a not in part: part.add(a); todo.append(a)
    # Low rolling ground beside an interchange is not an embankment: such streets only keep the end they share with a ramp.
    low = {i for i in part if not raw['roads'][i].get('br') and prof[i][1].max() < 2.2}
    for i in low:
        q, z, own = prof[i]
        for k in range(len(z)):
            if not (own[k] and any(a in part and a not in low for a, _ in node[key(q[k])])): z[k] = 0
    raised = 0
    for n, (r, (q, z, own)) in enumerate(zip(raw['roads'], prof)):
        if n not in part: continue
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))])
        for _ in range(6):
            # No grade steeper than 7 %, except what the two fixed ends force.
            for i in range(1, len(z) - 1): z[i] = max(z[i], z[i - 1] - 0.07 * (s[i] - s[i - 1]))
            for i in range(len(z) - 2, 0, -1): z[i] = max(z[i], z[i + 1] - 0.07 * (s[i + 1] - s[i]))
        r['p'] = [round(float(v), 1) for v in q.ravel()]
        r['z'] = [int(round(v * 10)) for v in z]
        raised += 1
    print(f"  {raised} raised road pieces, highest {max(max(r.get('z', [0])) for r in raw['roads']) / 10} m", flush=True)


def streets(city, raw, half, taken):
    """Pavements where buildings front straight onto the street."""
    # Streets with a paver turn lane down the middle: name, latitude, longitude, reach, full width. Cut where the lane ends.
    for name, lat, lon, reach, width in city.get('centre', []):
        c = np.array([(lon - city['lon']) * 111320 * math.cos(math.radians(city['lat'])), (city['lat'] - lat) * 110540])
        for r in list(raw['roads']):
            if r['n'] < 0 or raw['roadNames'][r['n']] != name or r['o'] or r.get('z'): continue
            q = np.array(r['p']).reshape(-1, 2)
            near_ = np.hypot(*(q - c).T) < reach
            if near_.sum() < 2: continue
            i, j = np.flatnonzero(near_)[[0, -1]]
            for part in (r['p'][:2 * i + 2], r['p'][2 * j:]):
                if len(part) >= 4: raw['roads'].append({**r, 'p': part})
            r['p'] = r['p'][2 * i:2 * j + 2]
            r.update(w=width, l=3, k=3, ct=1)
    n = taken.shape[0]
    near = cv2.distanceTransform(1 - taken, cv2.DIST_L2, 3) * RES
    fronted = 0
    for r in raw['roads']:
        p = np.array(r['p']).reshape(-1, 2)
        S, D = [], []
        for a, b in zip(p[:-1], p[1:]):
            l = np.hypot(*(b - a)); k = max(1, int(l / 3)); t = (np.arange(k) + 0.5) / k
            S.append(a + (b - a) * t[:, None]); D.append(np.repeat([(b - a) / max(l, 1e-6)], k, 0))
        S, D = np.concatenate(S), np.concatenate(D)
        def at(m, q):
            i = np.clip(((q + half) / RES).astype(int), 0, n - 1)
            return m[i[:, 1], i[:, 0]]
        if r['c'] == 7 or r['c'] < 2: continue
        # Every small street of the old grid has a pavement on both sides, mapped or not.
        if city.get('downtown') and r['c'] == 8: r['k'] = 3
        for bit, side in ((1, -1), (2, 1)):
            q = S + np.stack([-D[:, 1], D[:, 0]], 1) * side * (r['w'] / 2 + 3)
            if city.get('downtown') and not r.get('k', 0) & bit and (at(near, q) < 4.5).mean() > 0.35:
                r['k'] = r.get('k', 0) | bit; fronted += 1
    # Paving checked by eye on Street View, where the map does not mention it.
    for name, lat, lon, reach in city.get('brick', []):
        c = np.array([(lon - city['lon']) * 111320 * math.cos(math.radians(city['lat'])), (city['lat'] - lat) * 110540])
        for r in raw['roads']:
            if r['n'] < 0 or raw['roadNames'][r['n']] != name: continue
            away = np.hypot(*(np.array(r['p']).reshape(-1, 2) - c).T)
            # A short reach means a roundabout or crossing: only what lies wholly inside it.
            if (away.max() if reach < 40 else away.min()) < reach: r['s'] = 1
    # Divided streets the map gives too many lanes: name, latitude, longitude, reach, width of the one real lane.
    for name, lat, lon, reach, width in city.get('narrow', []):
        c = np.array([(lon - city['lon']) * 111320 * math.cos(math.radians(city['lat'])), (city['lat'] - lat) * 110540])
        for r in raw['roads']:
            if r['n'] < 0 or raw['roadNames'][r['n']] != name or not r['o'] or np.hypot(*(np.array(r['p']).reshape(-1, 2) - c).T).max() > reach: continue
            r['w'], r['l'] = width, 1
            r.pop('pv', None)
    print(f"  {fronted} street sides fronted, {sum(r.get('s') == 1 for r in raw['roads'])} brick roads", flush=True)


PAVE_STEP, PAVE_MAX = 8.0, 9.5


def pavement(city, raw):
    """How far the tarmac really runs past the mapped carriageway: paved shoulders and turn lanes, read across every road."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    a, half = z['rgbn'], float(z['half'])
    n = a.shape[0]
    res = 2 * half / n
    # Which road covers a pixel, and which way it runs, so one street does not claim another's tarmac.
    m = int(2 * half)
    owner, angle = np.full((m, m), -1, np.int32), np.zeros((m, m), np.float32)
    for i, r in enumerate(raw['roads']):
        if r['c'] == 7: continue
        p = np.array(r['p'], float).reshape(-1, 2) + half
        for s, e in zip(p[:-1], p[1:]):
            cv2.line(owner, tuple(int(v) for v in s), tuple(int(v) for v in e), i, max(1, round(r['w'])))
            cv2.line(angle, tuple(int(v) for v in s), tuple(int(v) for v in e), math.atan2(e[1] - s[1], e[0] - s[0]), max(1, round(r['w'])))

    def at(img, q, scale):
        k = np.clip(((q + half) * scale).astype(int), 0, img.shape[0] - 1)
        return img[k[..., 1], k[..., 0]]

    def ndvi(f): return (f[..., 3] - f[..., 0]) / (f[..., 3] + f[..., 0] + 1)
    sides = turn = 0
    for i, r in enumerate(raw['roads']):
        r.pop('pv', None)
        if r['c'] > 5 or r.get('br') == 1: continue
        p = np.array(r['p'], float).reshape(-1, 2)
        seg = np.diff(p, axis=0); l = np.maximum(np.hypot(seg[:, 0], seg[:, 1]), 1e-6); cum = np.r_[0, np.cumsum(l)]
        if cum[-1] < 40: continue
        s = np.arange(0, cum[-1] + PAVE_STEP / 4, PAVE_STEP / 2)
        k = np.clip(np.searchsorted(cum, s, side='right') - 1, 0, len(l) - 1)
        u = seg[k] / l[k][:, None]; c = p[k] + u * (s - cum[k])[:, None]
        side_of = np.stack([-u[:, 1], u[:, 0]], 1); hw = r['w'] / 2
        def across(o): return c[:, None] + side_of[:, None] * o[None, :, None]
        lane = at(a, across(np.arange(-hw + 0.6, hw - 0.5, 0.5)), 1 / res).astype(np.float32)
        base, bare = np.median(lane[..., :3].mean(-1)), np.median(ndvi(lane))
        out = []
        for bit, sg in ((1, -1), (2, 1)):
            if r.get('k', 0) & bit: out.append(''); continue
            q = across(sg * np.arange(hw + 0.25, hw + 14, 0.5))
            f = at(a, q, 1 / res).astype(np.float32); lum = f[..., :3].mean(-1)
            ok = (ndvi(f) < bare + 0.07) & (lum > base - 55) & (lum < base + 60)
            who = at(owner, q, 1.0); other = (who >= 0) & (who != i)
            along = np.abs(np.cos(at(angle, q, 1.0) - np.arctan2(u[:, 1], u[:, 0])[:, None])) > 0.7
            ok &= ~(other & along)
            ok = cv2.medianBlur(ok.astype(np.uint8), 5) > 0
            w = np.where(ok.all(1), 14.0, np.argmax(~ok, axis=1) * 0.5)
            # Side streets, driveways and forecourts open the edge right up: bridge those from either side.
            gap = (w > PAVE_MAX) | (other & ~along)[:, :8].any(1)
            if gap.mean() > 0.6: out.append(''); continue
            w = np.interp(s, s[~gap], w[~gap])
            pad = np.pad(w, 3, mode='edge')
            w = np.median(np.lib.stride_tricks.sliding_window_view(pad, 7), axis=1)[::2]
            w[w < 0.8] = 0
            out.append(''.join(np.base_repr(int(round(v * 2)), 36).lower() for v in w) if (w > 0).mean() > 0.1 else '')
            sides += out[-1] != ''; turn += int((w >= 2.7).sum() * PAVE_STEP)
        if any(out): r['pv'] = out
    print(f"  {sides} road sides with extra tarmac, {turn / 1000:.1f} km wide enough for a lane", flush=True)


def parking(raw, half, taken, ndvi):
    """Bays along every parking aisle, kept only where the photograph shows pavement: x, y, heading in degrees."""
    n = taken.shape[0]
    lots, road = np.zeros((n, n), np.uint8), np.zeros((n, n), np.uint8)
    for a in raw['areas']:
        if a['k'] == 9: cv2.fillPoly(lots, [ring_px(a['p'], half)], 1, shift=3)
    lines = [np.array(p).reshape(-1, 2) for p in raw.pop('aisles', [])]
    lanes = [(p, False) for p in lines] + [(np.array(r['p']).reshape(-1, 2), True) for r in raw['roads'] if r['c'] == 7]
    for r in raw['roads']: cv2.polylines(road, [ring_px(r['p'], half)], False, 1, max(1, int(round((r['w'] + 0.8) / RES))), shift=3)
    for p in lines: cv2.polylines(road, [ring_px(p.ravel(), half)], False, 1, int(6 / RES), shift=3)
    wall = cv2.dilate(taken, np.ones((3, 3), np.uint8))
    green = cv2.blur((ndvi > 0.06).astype(np.float32), (7, 7))
    out, cells = [], set()
    at = lambda m, q: m[min(n - 1, max(0, int((q[1] + half) / RES))), min(n - 1, max(0, int((q[0] + half) / RES)))]
    for p, in_lot in lanes:
        for a, b in zip(p[:-1], p[1:]):
            l = np.hypot(*(b - a))
            if l < 8: continue
            u = (b - a) / l; v = np.array([-u[1], u[0]])
            for side in (1, -1):
                for t in np.arange(3.5, l - 3.4, 2.75):
                    c = a + u * t + v * side * 6.1
                    if in_lot and not at(lots, c): continue
                    probe = [c + u * i + v * j for i in (-1, 1) for j in (-2.3, 0, 2.3)]
                    if any(at(wall, q) or at(road, q) for q in probe) or max(at(green, q) for q in probe) > 0.45: continue
                    k = (round(c[0] / 2.7), round(c[1] / 2.7))
                    if k in cells: continue
                    cells.add(k)
                    h = math.degrees(math.atan2(v[1] * side, v[0] * side))
                    out.append((round(float(c[0]), 1), round(float(c[1]), 1), round(h)))
    # Neighbouring aisles share a double row: drop the bays that would overlap.
    keep, grid = [], {}
    for o in out:
        g = (int(o[0] // 6), int(o[1] // 6))
        if any(np.hypot(o[0] - q[0], o[1] - q[1]) < 2.55 for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((g[0] + i, g[1] + j), [])): continue
        grid.setdefault(g, []).append(o); keep.append(o)
    raw['bays'] = [v for o in keep for v in o]
    print(f"  {len(keep)} parking bays", flush=True)


def declutter(a, where):
    """Take parked and moving cars out of the photograph; the game puts its own there.

    Only where vehicles stand or drive, and only small things unlike the pavement around them. Plants are left alone.
    """
    rgb, nir, red = a[..., :3], a[..., 3].astype(np.float32), a[..., 0].astype(np.float32)
    plant = cv2.dilate((((nir - red) / (nir + red + 1)) > 0.045).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    out = rgb
    for size in (17, 23):
        small = cv2.resize(out, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
        calm = cv2.resize(cv2.medianBlur(small, size), (rgb.shape[1], rgb.shape[0]), interpolation=cv2.INTER_LINEAR)
        odd = (np.abs(out.astype(np.int16) - calm).max(-1) > 30) & where & ~plant
        odd = cv2.morphologyEx(odd.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        odd = cv2.GaussianBlur(cv2.dilate(odd, np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), 1.0)[..., None]
        out = np.clip(out * (1 - odd) + calm * odd, 0, 255).astype(np.uint8)
    return out


def vehicle_space(raw, n, half):
    """Streets, parking lots and the strip beside every bay, on the photograph's own grid."""
    res = 2 * half / n
    m = np.zeros((n, n), np.uint8)
    px = lambda p: np.round((np.array(p, np.float32).reshape(-1, 2) + half) / res * 8).astype(np.int32)
    for r in raw['roads']: cv2.polylines(m, [px(r['p'])], False, 1, int((r['w'] + 9) / res), shift=3)
    for k in raw['areas']:
        if k['k'] == 9: cv2.fillPoly(m, [px(k['p'])], 1, shift=3)
    b = raw.get('bays', [])
    for i in range(0, len(b), 3): cv2.circle(m, tuple(int(v) for v in ((np.array(b[i:i + 2]) + half) / res)), int(5 / res), 1, -1)
    return m > 0


def white_balance(city, raw):
    """Linear RGB gains that make the photographed parking bays (or streets, where there are few) a neutral grey."""
    half = city['radius'] + 330
    im = np.asarray(Image.open(os.path.join(ROOT, 'public', 'data', 'ground', city['id'] + '-near.webp')).convert('RGB'))
    bays = np.array(raw.get('bays') or []).reshape(-1, 3)[:, :2]
    p = [bays] if len(bays) > 150 else [np.array(r['p']).reshape(-1, 2) for r in raw['roads'] if r['c'] < 9]
    i = ((np.concatenate(p) + half) / (2 * half) * im.shape[0]).astype(int)
    i = i[(i > 0).all(1) & (i < im.shape[0]).all(1)]
    r, g, b = (np.median(im[i[:, 1], i[:, 0]], 0) / 255) ** 2.2
    k = np.array([1, r / g, np.clip(b, 0.86 * r, r) / b])
    k *= np.dot([r, g, b], [0.2126, 0.7152, 0.0722]) / np.dot(k * [r, g, b], [0.2126, 0.7152, 0.0722])
    return [round(float(v), 3) for v in np.clip(k, 0.75, 1.3)]


def vegetation(city, raw):
    """Small mask of living plants from the infrared band, so the game can tell dormant grass from soil and paving."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    f = cv2.resize(z['rgbn'], (2048, 2048), interpolation=cv2.INTER_AREA).astype(np.float32)
    ndvi = (f[..., 3] - f[..., 0]) / (f[..., 3] + f[..., 0] + 1)
    # Haze and shade move the scale from flight to flight: parking bays show where bare asphalt ends.
    half = float(z['half']); bays = np.array(raw.get('bays') or []).reshape(-1, 3)[:, :2]
    i = ((bays + half) / (2 * half) * 2048).astype(int); i = i[(i > 0).all(1) & (i < 2048).all(1)]
    base = max(-0.015, float(np.percentile(ndvi[i[:, 1], i[:, 0]], 85)) if len(i) > 100 else 0)
    base = min(base, 0.06)
    out = (np.clip((ndvi - base) / 0.08, 0, 1) * 255).astype(np.uint8)
    path = os.path.join(ROOT, 'public', 'data', 'ground', city['id'] + '-veg.webp')
    Image.fromarray(out).save(path, 'WEBP', quality=55, method=6)
    print(f"  vegetation mask from {base:.3f}, {os.path.getsize(path) // 1024} KB", flush=True)


def tiles(city, raw):
    """Full-resolution ground around the streets, cut into squares the game loads as the car moves."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    half = float(z['half'])
    a = declutter(z['rgbn'], vehicle_space(raw, z['rgbn'].shape[0], half))
    Image.fromarray(a).resize((4096, 4096), Image.LANCZOS).save(os.path.join(ROOT, 'public', 'data', 'ground', city['id'] + '-near.webp'), 'WEBP', quality=62, method=5)
    res = 2 * half / a.shape[0]
    size = TILE * res
    m = a.shape[0] // TILE + 1
    want = set()
    for r in raw['roads']:
        p = np.array(r['p']).reshape(-1, 2)
        for s, e in zip(p[:-1], p[1:]):
            for t in np.linspace(0, 1, max(2, int(np.hypot(*(e - s)) / 60) + 1)):
                c = (s + (e - s) * t + half) / size
                for dx in (-0.25, 0.25):
                    for dy in (-0.25, 0.25): want.add((int(c[0] + dx), int(c[1] + dy)))
    out = os.path.join(ROOT, 'public', 'data', 'ground', city['id'])
    os.makedirs(out, exist_ok=True)
    total, names = 0, []
    for i, j in sorted(want):
        if not (0 <= i < m and 0 <= j < m): continue
        part = a[j * TILE:(j + 1) * TILE, i * TILE:(i + 1) * TILE]
        if min(part.shape[:2]) < TILE: part = cv2.copyMakeBorder(part, 0, TILE - part.shape[0], 0, TILE - part.shape[1], cv2.BORDER_REPLICATE)
        f = os.path.join(out, f'{i}_{j}.webp')
        Image.fromarray(part).save(f, 'WEBP', quality=46, method=5)
        total += os.path.getsize(f); names.append(f'{i}_{j}')
    print(f"  {len(names)} ground tiles of {size:.0f} m, {total / 1e6:.1f} MB", flush=True)
    return {'size': round(size, 4), 'have': names}


def trees(raw, half, H, soft, img, ndvi, taken):
    n = H.shape[0]
    clear = cv2.dilate(taken, np.ones((3, 3), np.uint8)) == 0
    canopy = np.where(clear & (H > 2.2) & (H < 32), H, 0).astype(np.float32)
    # Wires, signs and lamp posts are tall but not leafy; the photograph must also still show green there.
    leafy = cv2.blur((soft > 0.25).astype(np.float32), (5, 5)) > 0.22
    green = cv2.blur(ndvi.astype(np.float32), (5, 5)) > 0.035
    canopy *= leafy & green
    smooth = cv2.GaussianBlur(canopy, (0, 0), 1.6)
    out = []
    for lo, hi, w in ((2.2, 6, 7), (6, 11, 11), (11, 40, 17)):
        peak = (smooth == cv2.dilate(smooth, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (w, w)))) & (canopy >= lo) & (canopy < hi)
        yy, xx = np.nonzero(peak)
        out.append(np.stack([xx, yy], 1))
    P = np.concatenate(out)
    top = cv2.dilate(canopy, np.ones((5, 5), np.uint8))[P[:, 1], P[:, 0]]
    # A palm is a small head on a bare stem: the canopy falls to nothing 3 m from the top.
    yy, xx = np.mgrid[-9:10, -9:10] * RES; d = np.hypot(xx, yy)
    k = ((d > 2.8) & (d < 4.2)).astype(np.float32)
    around = cv2.filter2D(canopy, -1, k / k.sum())[P[:, 1], P[:, 0]]
    palm = (top > 3.2) & (around < top * 0.24)
    XY = P * RES - half + RES / 2
    # Off the carriageway, and streets first when there are too many.
    road = np.zeros((n, n), np.uint8)
    for r in raw['roads']:
        cv2.polylines(road, [ring_px(r['p'], half)], False, 1, max(1, int(round((r['w'] - 0.6) / RES))), shift=3)
    away = cv2.distanceTransform(1 - road, cv2.DIST_L2, 3)[P[:, 1], P[:, 0]] * RES
    ok = (away > 0.4) & (np.hypot(*XY.T) < half - 8)
    XY, top, palm, away = XY[ok], top[ok], palm[ok], away[ok]
    if len(XY) > MAX_TREES:
        rng = np.random.default_rng(5)
        rank = np.argsort(np.where(away < 45, away * 0.01, 1 + rng.random(len(away))))[:MAX_TREES]
        XY, top, palm = XY[rank], top[rank], palm[rank]
    print(f"  {len(XY)} trees of {ok.sum()}, {palm.mean():.0%} palms, median height {np.median(top):.1f} m", flush=True)
    raw['trees'] = [round(float(v), 1) for v in XY.ravel()]
    raw['treeH'] = [int(-round(h * 10) if p else round(h * 10)) for h, p in zip(top, palm)]
    raw['stats']['trees'] = len(XY)


def hedges(raw, half, H, ndvi):
    """Clipped hedges and shrub beds along the streets: green growth between knee and head height, one point per bush."""
    n = H.shape[0]
    no = np.zeros((n, n), np.uint8)
    for b in raw['buildings']: cv2.fillPoly(no, [ring_px(b['p'], half)], 1, shift=3)
    no = cv2.dilate(no, np.ones((3, 3), np.uint8))
    road = np.zeros((n, n), np.uint8)
    for r in raw['roads']: cv2.polylines(road, [ring_px(r['p'], half)], False, 1, max(1, int(round((r['w'] + 0.8) / RES))), shift=3)
    away = cv2.distanceTransform(1 - road, cv2.DIST_L2, 3) * RES
    tall = cv2.dilate((H > 2.6).astype(np.uint8), np.ones((3, 3), np.uint8))
    m = ((H > 0.45) & (H < 2.2) & (cv2.blur(ndvi.astype(np.float32), (3, 3)) > 0.05) & (no == 0) & (road == 0) & (tall == 0) & (away < 38)).astype(np.uint8)
    # Wild scrub spreads wide; beds and hedges are narrow however long they run.
    k, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    area = st[:, cv2.CC_STAT_AREA] * RES * RES
    wide = np.zeros(k); np.maximum.at(wide, lab.ravel(), cv2.distanceTransform(m, cv2.DIST_L2, 3).ravel() * RES)
    m = m & ((area > 2.5) & (wide < 3.2))[lab]
    c = n // 3
    cell = m[:c * 3, :c * 3].reshape(c, 3, c, 3).sum((1, 3)); top = np.where(m, H, 0)[:c * 3, :c * 3].reshape(c, 3, c, 3).max((1, 3))
    yy, xx = np.nonzero(cell >= 4)
    d = away[yy * 3 + 1, xx * 3 + 1]
    pick = np.argsort(d)[:MAX_HEDGES]
    yy, xx = yy[pick], xx[pick]
    rng = np.random.default_rng(3)
    X = (xx * 3 + 1.5) * RES - half + rng.uniform(-0.2, 0.2, len(xx)); Y = (yy * 3 + 1.5) * RES - half + rng.uniform(-0.2, 0.2, len(xx))
    raw['hedges'] = [round(float(v), 1) for q in zip(X, Y, np.clip(top[yy, xx], 0.5, 2)) for v in q]
    print(f"  {len(xx)} hedge bushes of {len(d)}", flush=True)


def pool_cages(city, raw, half, H):
    """Screened pool enclosures: a bright blue pool behind a house whose frame the lidar saw overhead."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    a, ph = z['rgbn'], float(z['half'])
    N = a.shape[0]; res = 2 * ph / N
    r, g, b, ir = (a[..., i].astype(np.int16) for i in range(4))
    m = ((b - r > 30) & (g - r > 22) & (ir < r + 12) & (g > 105)).astype(np.uint8)
    house = np.zeros((N, N), np.uint8); wet = np.zeros((N, N), np.uint8); owner = np.zeros(H.shape, np.int32)
    for q in raw['areas']:
        if q['k'] == 8: cv2.fillPoly(wet, [((np.array(q['p'], float).reshape(-1, 2) + ph) / res).astype(np.int32)], 1)
    for i, q in enumerate(raw['buildings']):
        pts = np.array(q['p'], float).reshape(-1, 2)
        cv2.fillPoly(house, [((pts + ph) / res).astype(np.int32)], 1); cv2.fillPoly(owner, [((pts + half) / RES).astype(np.int32)], i + 1)
    m[(cv2.dilate(wet, np.ones((9, 9))) > 0) | (house > 0)] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((3, 3)))
    k, _, st, ce = cv2.connectedComponentsWithStats(m)
    out, pools = [], 0
    for i in range(1, k):
        area = st[i, 4] * res * res
        if not 9 < area < 120 or st[i, 4] < 0.42 * st[i, 2] * st[i, 3]: continue
        c = ce[i] * res - ph
        u = ((c + half) / RES).astype(int); R = int(11 / RES)
        if (u < R).any() or (u >= H.shape[0] - R).any(): continue
        near = owner[u[1] - R:u[1] + R + 1, u[0] - R:u[0] + R + 1]; h = H[u[1] - R:u[1] + R + 1, u[0] - R:u[0] + R + 1]
        gy, gx = np.mgrid[-R:R + 1, -R:R + 1] * RES
        ids = near[(near > 0)]
        if not len(ids): continue
        pools += 1
        b0 = raw['buildings'][np.bincount(ids).argmax() - 1]
        pts = np.array(b0['p'], float).reshape(-1, 2); e = np.roll(pts, -1, 0) - pts; e = e[np.argmax(np.hypot(e[:, 0], e[:, 1]))]
        t = math.atan2(e[1], e[0]); ca, sa = math.cos(t), math.sin(t)
        frame = ((h > 2.1) & (h < 6.5) & (near == 0) & (np.hypot(gx, gy) < 10)).astype(np.uint8)
        frame = cv2.morphologyEx(frame, cv2.MORPH_CLOSE, np.ones((5, 5)))
        kk, lab = cv2.connectedComponents(frame)
        core = lab[np.hypot(gx, gy) < 2.2]; core = core[core > 0]
        if len(core) < 0.35 * (np.hypot(gx, gy) < 2.2).sum(): continue
        sel = lab == np.bincount(core).argmax()
        x, y = gx[sel], gy[sel]; p, q = x * ca + y * sa, -x * sa + y * ca
        p0, p1 = np.percentile(p, [4, 96]); q0, q1 = np.percentile(q, [4, 96])
        w, d = p1 - p0 + 0.4, q1 - q0 + 0.4
        # Trees over a pool make ragged shapes; a cage fills its rectangle.
        if not (4 < w < 19 and 4 < d < 19) or sel.sum() * RES * RES < 0.62 * w * d: continue
        mp, mq = (p0 + p1) / 2, (q0 + q1) / 2
        out += [round(float(c[0] + mp * ca - mq * sa), 1), round(float(c[1] + mp * sa + mq * ca), 1), round(math.degrees(t) % 180), round(float(w), 1), round(float(d), 1), round(float(np.clip(np.percentile(h[sel], 75), 2.5, 5.2)), 1)]
    raw['cages'] = out
    # Returns off the frame had been taken for tree crowns and hedges.
    lost = 0
    for name, step in (('trees', 2), ('hedges', 3), ('scrub', 3)):
        t = np.array(raw.get(name) or [], float).reshape(-1, step)
        if not len(t) or not out: continue
        inside = np.zeros(len(t), bool)
        for x, y, deg, w, d, _ in np.array(out).reshape(-1, 6):
            c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg)); dx, dy = t[:, 0] - x, t[:, 1] - y
            inside |= (np.abs(dx * c + dy * s) < w / 2 + 0.3) & (np.abs(-dx * s + dy * c) < d / 2 + 0.3)
        raw[name] = [round(float(v), 1) for v in t[~inside].ravel()]
        if name == 'trees': raw['treeH'] = [h for h, i in zip(raw['treeH'], inside) if not i]
        lost += int(inside.sum())
    print(f"  {lost} plants inside them dropped", flush=True)
    print(f"  {pools} pools behind houses, {len(out) // 6} with a screen cage", flush=True)


def driveways(city, raw):
    """Driveways as photographed: the run of paving that reaches from a house wall to the street, so garages go where they really are."""
    z = np.load(os.path.join(WORK, city['id'] + '.npz'))
    a, half = z['rgbn'], float(z['half'])
    N = a.shape[0]; res = 2 * half / N; m = int(4 * half)
    px = lambda p: ((np.array(p, float).reshape(-1, 2) + half) * 2).astype(np.int32)
    road, owner = np.zeros((m, m), np.uint8), np.zeros((m, m), np.int32)
    for r in raw['roads']:
        if r['c'] <= 6 and not r.get('br'): cv2.polylines(road, [px(r['p'])], False, 1, max(1, round(r['w'] * 2)))
    for i, b in enumerate(raw['buildings']): cv2.fillPoly(owner, [px(b['p'])], i + 1)
    f = a.astype(np.float32); nd = (f[..., 3] - f[..., 0]) / (f[..., 3] + f[..., 0] + 1); lum = f[..., :3].mean(-1)
    on = cv2.resize(road, (N, N), interpolation=cv2.INTER_NEAREST) > 0
    bare = np.median(nd[on])
    ok = ((nd < bare + 0.07) & (lum > 95)).astype(np.uint8)

    def at(img, q, scale):
        k = np.clip(((q + half) * scale).astype(int), 0, img.shape[0] - 1)
        return img[k[..., 1], k[..., 0]]
    out, houses = [], 0
    d = np.arange(0.8, 34, 0.4)
    for i, b in enumerate(raw['buildings']):
        p = np.array(b['p'], float).reshape(-1, 2); q = np.roll(p, -1, 0)
        area = np.sum(p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]) / 2
        if not 85 < abs(area) < 620 or b['h'] > 10 or b.get('use') not in (None, 'home'): continue
        best = None; houses += 1
        for s, e in zip(p, q):
            t = e - s; l = np.hypot(*t)
            if l < 4: continue
            t = t / l; n = np.array([t[1], -t[0]]) * (1 if area > 0 else -1)
            u = np.arange(0.3, l - 0.2, 0.4)
            g = s + u[:, None, None] * t + d[None, :, None] * n
            hit = at(road, g, 2.0) > 0; wall = at(owner, g, 2.0) > 0
            reach = np.where(hit.any(1), hit.argmax(1), 999); block = np.where(wall.any(1), wall.argmax(1), 999)
            paved = at(ok, g, 1 / res); c = np.cumsum(paved, axis=1)
            good = (reach < block) & (reach >= 5)
            good &= c[np.arange(len(u)), np.minimum(reach, len(d) - 1)] > 0.86 * np.minimum(reach, len(d) - 1)
            good = cv2.morphologyEx(good.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 1), np.uint8)).ravel()
            edge = np.flatnonzero(np.diff(np.r_[0, good, 0]))
            for x0, x1 in zip(edge[::2], edge[1::2]):
                w = (x1 - x0) * 0.4
                if not 2.4 <= w <= 13: continue
                mid = u[x0] + w / 2 - 0.2; gap = float(d[int(np.median(reach[x0:x1]))])
                # The widest short run wins: a path to the door is narrower, a side yard longer.
                score = min(w, 7) - gap * 0.08
                if best is None or score > best[0]: best = (score, s + t * mid, math.degrees(math.atan2(n[1], n[0])) % 360, w, gap, (u[x0:x1], s, t, n))
        if best:
            u, s, t, n = best[5]
            g = s + u[:, None, None] * t + d[d < best[4]][None, :, None] * n
            best = (*best[:5], int(surface_hex(np.median(at(a, g, 1 / res)[at(ok, g, 1 / res) > 0][:, :3], 0)), 16))
            out += [round(float(best[1][0]), 1), round(float(best[1][1]), 1), round(best[2]), round(float(best[3]), 1), round(best[4], 1), best[5]]
    raw['drives'] = out
    print(f"  {len(out) // 6} driveways found for {houses} houses", flush=True)


def scrub(raw, half, H, ndvi):
    """Wild undergrowth beside the streets: palmetto and brush, both in the open and under the edge of the woods."""
    n = H.shape[0]
    no = np.zeros((n, n), np.uint8)
    for b in raw['buildings']: cv2.fillPoly(no, [ring_px(b['p'], half)], 1, shift=3)
    no = cv2.dilate(no, np.ones((9, 9), np.uint8))
    road = np.zeros((n, n), np.uint8)
    for r in raw['roads']: cv2.polylines(road, [ring_px(r['p'], half)], False, 1, max(1, int(round((r['w'] + 5) / RES))), shift=3)
    for w in raw.get('walks') or []: cv2.polylines(road, [ring_px(w['p'], half)], False, 1, max(1, int(round((w['w'] + 2.4) / RES))), shift=3)
    away = cv2.distanceTransform(1 - road, cv2.DIST_L2, 3) * RES
    leafy = (cv2.blur(ndvi.astype(np.float32), (5, 5)) > 0.08) & (no == 0) & (road == 0) & (away < 45)
    low = ((H > 0.5) & (H < 2.8) & leafy).astype(np.uint8)
    # A lone oak on a lawn is mown around; a stand of trees more than 7 m deep is not.
    wood = ((H > 3) & leafy).astype(np.uint8)
    low = low & (cv2.distanceTransform(low, cv2.DIST_L2, 3) * RES > 1.0)
    core = cv2.dilate((cv2.distanceTransform(cv2.morphologyEx(wood, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)), cv2.DIST_L2, 3) * RES > 3.6).astype(np.uint8), np.ones((7, 7), np.uint8))
    m = low | (wood & core)
    s = 6
    c = n // s
    share = m[:c * s, :c * s].reshape(c, s, c, s).mean((1, 3))
    rng = np.random.default_rng(9)
    yy, xx = np.nonzero(share > 0.6)
    d = away[yy * s + s // 2, xx * s + s // 2]
    pick = np.argsort(d + rng.uniform(0, 14, len(d)))[:MAX_SCRUB]
    yy, xx = yy[pick], xx[pick]
    k = len(xx)
    X = (xx * s + s / 2) * RES - half + rng.uniform(-1.1, 1.1, k); Y = (yy * s + s / 2) * RES - half + rng.uniform(-1.1, 1.1, k)
    h = np.where(H[yy * s + s // 2, xx * s + s // 2] < 2.8, np.clip(H[yy * s + s // 2, xx * s + s // 2], 0.8, 2.4), rng.uniform(0.9, 2.0, k))
    raw['scrub'] = [round(float(v), 1) for q in zip(X, Y, h) for v in q]
    print(f"  {k} clumps of undergrowth of {len(d)}", flush=True)


def build(city, folder):
    print(city['id'], flush=True)
    cache = os.path.join(WORK, city['id'] + '-lidar.npz')
    if os.path.exists(cache):
        z = np.load(cache); half, H, soft, seen = float(z['half']), z['H'].astype(np.float32), z['soft'].astype(np.float32), z['seen']; G = z['G']
    else:
        half, H, soft, seen, G = rasters(city, folder)
        np.savez_compressed(cache, half=half, H=H.astype(np.float16), soft=soft.astype(np.float16), seen=seen, G=G)
    img = photo(city, half, H.shape[0])
    f = img.astype(np.float32)
    ndvi = (f[..., 3] - f[..., 0]) / (f[..., 3] + f[..., 0] + 1)
    path = os.path.join(ROOT, 'public', 'data', 'cities', city['id'] + '.json')
    raw = json.load(open(path, encoding='utf8'))
    if raw.get('treeH'):
        sys.exit(f"{city['id']} is already patched: run fetch-cities.mjs --cached --only {city['id']} first")
    taken = buildings(raw, half, H, soft, seen, img, ndvi)
    clear_lanes(raw)
    brick_streets(city, raw)
    low_roofs(raw, half, H)
    shoreline(city, raw, taken, half, G, seen)
    decks(raw, half, H, G)
    streets(city, raw, half, taken)
    pavement(city, raw)
    parking(raw, half, taken, ndvi)
    unpaint_brick(city, raw)
    trees(raw, half, H, soft, img, ndvi, taken)
    hedges(raw, half, H, ndvi)
    pool_cages(city, raw, half, H)
    driveways(city, raw)
    scrub(raw, half, H, ndvi)
    medians(city, raw)
    raw['stats']['buildings'] = len(raw['buildings'])
    raw['ground'] = {'near': city['radius'] + 330, 'far': 7400, 'tiles': tiles(city, raw)}
    vegetation(city, raw)
    raw['ground']['tint'] = white_balance(city, raw)
    json.dump(raw, open(path, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    for c in json.load(open(os.path.join(ROOT, 'src', 'data', 'cities.json'), encoding='utf8')):
        if c.get('ground') and (len(sys.argv) < 3 or c['id'] in sys.argv[2:]):
            build(c, sys.argv[1])
