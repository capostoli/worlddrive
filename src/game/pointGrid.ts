/** Local searches in metre coordinates. Flat buckets keep dense surveys inexpensive. */
export class PointGrid {
  private cells = new Map<string, number[]>();

  constructor(private size: number, points: number[] = [], stride = 2) {
    for (let i = 0; i + 1 < points.length; i += stride) this.add(points[i], points[i + 1]);
  }

  add(x: number, z: number): void {
    const key = Math.floor(x / this.size) + ',' + Math.floor(z / this.size);
    let bucket = this.cells.get(key);
    if (!bucket) this.cells.set(key, bucket = []);
    bucket.push(x, z);
  }

  some(x: number, z: number, radius: number, test?: (px: number, pz: number) => boolean): boolean {
    const right = Math.floor((x + radius) / this.size), bottom = Math.floor((z + radius) / this.size);
    for (let a = Math.floor((x - radius) / this.size); a <= right; a++) {
      for (let b = Math.floor((z - radius) / this.size); b <= bottom; b++) {
        const bucket = this.cells.get(a + ',' + b);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 2) {
          const px = bucket[i], pz = bucket[i + 1];
          if ((px - x) ** 2 + (pz - z) ** 2 < radius ** 2 && (!test || test(px, pz))) return true;
        }
      }
    }
    return false;
  }
}
