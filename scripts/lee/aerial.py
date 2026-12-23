"""Aerial ground for the Lee County places, from USDA NAIP photographs (public domain).

Reads the newest 30 cm, four-band imagery through Microsoft's Planetary Computer catalogue and writes, per place,
  public/data/ground/<id>-near.webp   the drivable area
  public/data/ground/<id>-far.webp    everything out to the horizon
  scripts/out/lee/<id>.npz            full-resolution colour + infrared, used by lidar.py

Usage: python scripts/lee/aerial.py [id ...] [--far]     needs numpy, pillow, opencv-python, rasterio
"""
import json, math, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np
import rasterio
from affine import Affine
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT, WORK = os.path.join(ROOT, 'public', 'data', 'ground'), os.path.join(ROOT, 'scripts', 'out', 'lee')
API = 'https://planetarycomputer.microsoft.com/api/'
FAR, NEAR_PAD = 7400, 330
os.environ.update(GDAL_HTTP_MAX_RETRY='5', GDAL_HTTP_RETRY_DELAY='2', GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', VSI_CACHE='TRUE')


def call(path, body=None):
    for k in range(5):
        try:
            req = urllib.request.Request(API + path, json.dumps(body).encode() if body else None, {'Content-Type': 'application/json'})
            return json.load(urllib.request.urlopen(req, timeout=60))
        except Exception as e:
            err = e
            time.sleep(2 * k + 1)
    raise err


def bounds(city, half):
    dx, dy = half / (111320 * math.cos(math.radians(city['lat']))), half / 110540
    return city['lon'] - dx, city['lat'] - dy, city['lon'] + dx, city['lat'] + dy


def mosaic(city, half, px):
    """Colour + infrared on the game's own grid: x runs with longitude, y with latitude."""
    b = bounds(city, half)
    items = call('stac/v1/search', {'collections': ['naip'], 'bbox': b, 'limit': 250, 'datetime': '2022-11-01/2027-01-01'})['features']
    items.sort(key=lambda f: f['properties']['datetime'], reverse=True)
    token = call('sas/v1/token/naip')['token']
    grid = from_bounds(*b, px, px)

    def read(f):
        fb = f['bbox']
        # Only the window this photograph covers.
        x0, x1 = (np.clip((np.array([fb[0], fb[2]]) - b[0]) / (b[2] - b[0]), 0, 1) * px).astype(int)
        y0, y1 = (np.clip((b[3] - np.array([fb[3], fb[1]])) / (b[3] - b[1]), 0, 1) * px).astype(int)
        w, h = x1 - x0, y1 - y0
        if w < 2 or h < 2:
            return None
        with rasterio.open('/vsicurl/' + f['assets']['image']['href'] + '?' + token) as src:
            part = grid * Affine.translation(x0, y0)
            if half < 3000:
                with WarpedVRT(src, crs='EPSG:4326', transform=grid, width=px, height=px, resampling=Resampling.cubic, add_alpha=True) as v:
                    return x0, y0, v.read(window=((y0, y1), (x0, x1)))
            # Far away one pixel covers metres: read the file's own reduced copy instead of the full photograph.
            k = max(1, 2 * half / px / src.res[0] / 1.5)
            small = src.read(out_shape=(4, round(src.height / k), round(src.width / k)), resampling=Resampling.average)
            small = np.concatenate([small, np.full((1,) + small.shape[1:], 255, np.uint8)])
            to = np.zeros((5, h, w), np.uint8)
            reproject(small, to, src_transform=src.transform * Affine.scale(src.width / small.shape[2], src.height / small.shape[1]),
                      src_crs=src.crs, dst_transform=part, dst_crs='EPSG:4326', resampling=Resampling.bilinear)
            return x0, y0, to

    out, have = np.zeros((4, px, px), np.uint8), np.zeros((px, px), bool)
    years = sorted({f['properties']['datetime'][:4] for f in items}, reverse=True)
    for year in years:
        if have.mean() > 0.9995:
            break
        with ThreadPoolExecutor(8) as ex:
            for r in ex.map(read, [f for f in items if f['properties']['datetime'][:4] == year]):
                if r is None:
                    continue
                x0, y0, a = r
                h, w = a.shape[1:]
                new = (a[4] > 250) & ~have[y0:y0 + h, x0:x0 + w]
                for c in range(4):
                    out[c, y0:y0 + h, x0:x0 + w][new] = a[c][new]
                have[y0:y0 + h, x0:x0 + w] |= new
    print(f"  {city['id']} +-{half} m: {len(items)} photographs {years}, cover {have.mean():.4f}", flush=True)
    return np.moveaxis(out, 0, -1)


def save(rgb, name, size, q):
    im = Image.fromarray(rgb)
    if im.width != size:
        im = im.resize((size, size), Image.LANCZOS)
    path = os.path.join(OUT, name)
    im.save(path, 'WEBP', quality=q, method=6)
    print('  ', name, os.path.getsize(path) // 1024, 'KB', flush=True)


def build(city):
    near = city['radius'] + NEAR_PAD
    print(city['id'], flush=True)
    px = round(2 * near / 0.35 / 64) * 64
    if '--far' not in sys.argv:
        a = mosaic(city, near, px)
        np.savez(os.path.join(WORK, city['id'] + '.npz'), rgbn=a, half=near)
        save(a[..., :3], city['id'] + '-near.webp', 4096, 62)
    f = mosaic(city, FAR, 2048)
    save(f[..., :3], city['id'] + '-far.webp', 2048, 68)
    np.savez_compressed(os.path.join(WORK, city['id'] + '-far.npz'), rgbn=f, half=FAR)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); os.makedirs(WORK, exist_ok=True)
    cities = [c for c in json.load(open(os.path.join(ROOT, 'src', 'data', 'cities.json'), encoding='utf8')) if c.get('ground')]
    for c in cities:
        only = [a for a in sys.argv[1:] if not a.startswith('--')]
        if not only or c['id'] in only:
            build(c)
