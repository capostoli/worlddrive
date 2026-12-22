"""Author the tileable ground materials used by WorldDrive.  python tools/assets/surfaces.py
Everything is synthesised (no scans or third-party images): periodic Voronoi aggregate, spectral noise and
height-derived normals / cavity shading. Output: public/assets/<name>_{c,n,r}.webp"""
import numpy as np
from pathlib import Path
from PIL import Image
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter

N = 1024
OUT = Path(__file__).resolve().parents[2] / 'public/assets'
OUT.mkdir(parents=True, exist_ok=True)
Y, X = np.mgrid[0:N, 0:N] / N
GRID = np.stack([X.ravel(), Y.ravel()], 1)


def spectral(rng, beta, lo=1, hi=N):
    """Periodic 1/f^beta noise, zero mean, unit deviation."""
    fy = np.fft.fftfreq(N)[:, None] * N
    fx = np.fft.fftfreq(N)[None] * N
    f = np.hypot(fx, fy)
    amp = np.where((f >= lo) & (f <= hi), np.maximum(f, 1) ** (-beta), 0)
    n = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * amp).real
    return (n - n.mean()) / n.std()


def voronoi(rng, cells, jitter=.9):
    g = (np.stack(np.meshgrid(np.arange(cells), np.arange(cells)), -1).reshape(-1, 2) + .5 + (rng.random((cells * cells, 2)) - .5) * jitter) / cells
    d, i = cKDTree(g % 1, boxsize=1).query(GRID % 1, k=2, workers=-1)
    return (d * cells).reshape(N, N, 2), i[:, 0].reshape(N, N)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, s):
    return gaussian_filter(a, s, mode='wrap')


def save(name, col, h, rough, strength):
    """h is in pixels of relief; col is linear-ish 0..1 sRGB values."""
    cav = np.clip((h - blur(h, 6)) * .10, -.35, .12) + np.clip((h - blur(h, 1.6)) * .16, -.3, .12)
    col = np.clip(col * (1 + cav)[..., None], 0, 1)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5 * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5 * strength
    n = np.stack([-gx, gy, np.ones_like(h)], -1)  # image rows run downwards, texture +V runs up
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    im = lambda a: Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + .5))
    im(col).save(OUT / f'{name}_c.webp', quality=84, method=6)
    im(n * .5 + .5).save(OUT / f'{name}_n.webp', quality=86, method=6)
    im(np.repeat(rough[..., None], 3, 2)).resize((512, 512), Image.BOX).save(OUT / f'{name}_r.webp', quality=80, method=6)
    print(name, col.mean((0, 1)).round(3), [round((OUT / f'{name}_{k}.webp').stat().st_size / 1024) for k in 'cnr'], 'KB')


def asphalt():
    rng = np.random.default_rng(4)
    h = np.zeros((N, N)); tone = np.zeros((N, N, 3)); cover = np.zeros((N, N))
    # Two aggregate gradations sunk to different depths in the binder (tile = 2.4 m, 2.3 mm per pixel).
    for cells, lift, keep in ((250, 1.0, .72), (150, 1.7, .5)):
        d, i = voronoi(rng, cells)
        r = rng.random(cells * cells)
        dome = np.clip(1 - (d[..., 0] / (.40 + .22 * r[i])) ** 2, 0, 1) ** .55
        dome *= smooth(0, .22, d[..., 1] - d[..., 0])
        dome *= (rng.random(cells * cells) < keep)[i]
        lum = np.exp(rng.normal(0, .17, cells * cells))[i]
        warm = rng.normal(0, .035, cells * cells)[i]
        c = np.stack([lum * (1 + warm), lum, lum * (1 - warm)], -1)
        m = smooth(.15, .6, dome)[..., None]
        tone = tone * (1 - m) + c * m
        cover = np.maximum(cover, m[..., 0])
        h = np.maximum(h, dome * lift * (.75 + .5 * r[i]))
    worn = smooth(-1.2, 1.4, spectral(rng, 1.3, 2, 60))
    binder = .53 + .035 * spectral(rng, .4, 60)
    stone = .66 * tone
    mix = (cover * (.35 + .4 * worn))[..., None]
    col = binder[..., None] * np.array([.985, 1, 1.025]) * (1 - mix) + stone * mix
    col *= (1 + .035 * spectral(rng, 1.2, 2, 40))[..., None]
    h += .5 * spectral(rng, 1.4, 8, 120) * .6
    save('asphalt', col * 1.2, h, np.clip(.93 - .14 * cover * worn + .03 * spectral(rng, .5, 30), .6, 1), .62)


def slabs(name, cols, rows, stagger, base, tv, joint_mm, tile_m, seed, bevel=2.2, tilt=.5, exposed=.25):
    rng = np.random.default_rng(seed)
    row = np.floor(Y * rows).astype(int)
    u = X * cols + (row % 2) * (.5 if stagger else 0)
    col = np.floor(u).astype(int)
    cid = (col % cols) + row * cols
    k = cols * rows
    px = N / tile_m / 1000  # pixels per millimetre
    wob = .5 * spectral(rng, 1.6, 4, 120)
    ex = np.minimum(u - col, 1 - (u - col)) * N / cols + wob
    fy = Y * rows - row
    ey = np.minimum(fy, 1 - fy) * N / rows + wob
    # Rounded arrises with an occasional chipped edge.
    chip = np.clip(spectral(rng, 1.1, 20, 200) - 1.7, 0, 2) * 2.2
    e = -np.logaddexp(-ex, -ey) - chip
    j = joint_mm * px / 2
    face = smooth(j, j + bevel, e)
    h = face * 3.2
    h += face * ((u - col - .5) * rng.normal(0, tilt, k)[cid] + (fy - .5) * rng.normal(0, tilt, k)[cid])
    grit = spectral(rng, .25, 90)
    h += face * (.22 * grit + .35 * spectral(rng, 1.3, 6, 200))
    d, i = voronoi(rng, 230)
    fleck = rng.normal(0, 1, 230 * 230)[i] * smooth(0, .3, d[..., 1] - d[..., 0])
    tone = 1 + rng.normal(0, tv, k)[cid] + .028 * fleck * (1 + exposed * 3) + .02 * grit
    stain = spectral(rng, 1.7, 1, 60)
    tone *= 1 - .055 * np.clip(stain, -1, 2.4)
    # Soot and foot traffic darken the edges next to a joint.
    tone *= 1 - .16 * np.exp(-np.clip(e - j, 0, None) / (14 * px + 3))
    c = np.array(base) * tone[..., None]
    c += (rng.normal(0, .012, k)[cid])[..., None] * np.array([1, .1, -1.1])
    # Old flattened gum: pale-edged grey discs, faint rather than polka dots.
    g = rng.random((int(16 * tile_m), 2)); dd, _ = cKDTree(g, boxsize=1).query(GRID % 1)
    c *= (1 - .2 * smooth(13 * px, 9 * px, dd.reshape(N, N)))[..., None]
    grout = np.array([.29, .275, .25]) * (1 + .12 * grit)[..., None]
    c = grout * (1 - face[..., None]) + c * face[..., None]
    save(name, c, h, np.clip(.86 + .05 * stain * .5 + .06 * (1 - face), .5, 1), .5)


def cobble():
    rng = np.random.default_rng(9)
    cols, rows = 22, 22
    row0 = Y * rows + .10 * spectral(rng, 2.2, 1, 6)
    row = np.floor(row0).astype(int)
    off = rng.random(rows)[row % rows]
    u = X * cols + (row % 2) * .5 + .2 * off + .06 * spectral(rng, 2, 2, 12)
    col = np.floor(u).astype(int)
    cid = (col % cols) + (row % rows) * cols
    k = cols * rows
    fx, fy = (u - col - .5) * 2, (row0 - row - .5) * 2
    sx = rng.uniform(.80, .95, k)[cid]; sy = rng.uniform(.80, .94, k)[cid]
    rr = (np.abs(fx / sx) ** 3.4 + np.abs(fy / sy) ** 3.4) ** (1 / 3.4) + .035 * spectral(rng, 1.2, 20, 140)
    dome = np.clip(1 - np.maximum(rr, 0) ** 3.2, 0, 1) ** .5
    grit = spectral(rng, .5, 60)
    h = dome * 9 * rng.uniform(.82, 1.1, k)[cid] + dome * (.5 * spectral(rng, 1.2, 18, 260) + .2 * grit)
    base = np.array([[.50, .485, .465], [.44, .44, .45], [.54, .505, .465], [.40, .395, .395]])[rng.integers(0, 4, k)][cid]
    c = base * (1 + rng.normal(0, .09, k)[cid] + .035 * grit + .05 * spectral(rng, 1.3, 10, 120))[..., None]
    m = smooth(.02, .30, dome)[..., None]
    sand = np.array([.27, .25, .215]) * (1 + .12 * grit)[..., None]
    save('cobble', c * m + sand * (1 - m), h, np.clip(.9 - .28 * dome ** 2 + .03 * grit, .4, 1), .55)


def masonry():
    """Neutral weathering map for walls and cast concrete. RGB = fine pitted grain, broad soot/damp, vertical run-off."""
    rng = np.random.default_rng(31)
    pit = np.clip(spectral(rng, .7, 50, 420) - 1.25, 0, 2)
    grain = .5 + .13 * spectral(rng, .35, 40) + .10 * spectral(rng, 1.1, 8, 200) - .20 * pit
    soot = .5 + .20 * spectral(rng, 1.7, 1, 90)
    fy = np.fft.fftfreq(N)[:, None] * N; fx = np.fft.fftfreq(N)[None] * N
    f = np.hypot(fx, fy * 9); amp = np.where(f > 2, np.maximum(f, 1) ** -1.05, 0) * (np.abs(fx) < 260)
    run = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * amp).real; run = .5 + .2 * run / run.std()
    im = np.stack([grain, soot, run], -1)
    Image.fromarray(np.uint8(np.clip(im, 0, 1) * 255)).save(OUT / 'masonry_m.webp', quality=88, method=6)
    print('masonry', (OUT / 'masonry_m.webp').stat().st_size // 1024, 'KB')


def concrete():
    rng = np.random.default_rng(37)
    g = spectral(rng, .3, 70); b = spectral(rng, 1.5, 2, 60); m = spectral(rng, 1.1, 10, 200)
    pit = np.clip(spectral(rng, .6, 60, 400) - 1.9, 0, 1.5)
    c = np.array([.63, .62, .595]) * (1 + .03 * g + .05 * m - .05 * b - .25 * pit)[..., None]
    save('concrete', c, .5 * g + .8 * m - 3 * pit, np.clip(.88 + .03 * b, .6, 1), .4)


if __name__ == '__main__':
    masonry()
    concrete()
    asphalt()
    slabs('walk_concrete', 3, 3, False, (.655, .645, .622), .022, 7, 4.2, 21, exposed=.5)
    slabs('walk_slabs', 4, 6, True, (.63, .615, .585), .05, 9, 4.2, 22, tilt=.9)
    slabs('walk_pavers', 21, 10, True, (.64, .62, .59), .075, 5, 4.2, 23, bevel=1.5, tilt=.5)
    cobble()
