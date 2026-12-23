"""Download the 2018 lidar tiles a place needs from Planetary Computer (3dep-lidar-copc, public domain).

Usage: python scripts/lee/fetch_lidar.py <folder> <id>     then: python scripts/lee/lidar.py <folder> <id>
"""
import json, os, shutil, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from aerial import ROOT, bounds, call

if __name__ == '__main__':
    folder, pid = sys.argv[1:3]
    city = next(c for c in json.load(open(os.path.join(ROOT, 'src', 'data', 'cities.json'), encoding='utf8')) if c['id'] == pid)
    os.makedirs(folder, exist_ok=True)
    items = call('stac/v1/search', {'collections': ['3dep-lidar-copc'], 'bbox': bounds(city, city['radius'] + 230), 'limit': 200})['features']
    items = [f for f in items if 'FL_Southwest' in f['id'] or '2018' in (f['properties'].get('start_datetime') or f['properties'].get('datetime') or '') + f['id']] or items
    token = call('sas/v1/token/3dep-lidar-copc')['token']

    def get(f):
        path = os.path.join(folder, f['id'] + '.laz')
        if os.path.exists(path): return 0
        with urllib.request.urlopen(f['assets']['data']['href'] + '?' + token, timeout=300) as r, open(path + '.part', 'wb') as o: shutil.copyfileobj(r, o)
        os.replace(path + '.part', path)
        return os.path.getsize(path)
    with ThreadPoolExecutor(6) as p: n = list(p.map(get, items))
    print(f'{pid}: {len(items)} tiles, {sum(n) >> 20} MB', flush=True)
    if not items: sys.exit('No lidar here')
