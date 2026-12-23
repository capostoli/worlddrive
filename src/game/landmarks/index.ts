import * as THREE from 'three';
import type { CityWorld } from '../world';
import { LandmarkBatch, type LandmarkCtx } from './kit';
import { LANDMARKS, projectLocal, type LandmarkDef } from './registry';
import { MODELS_A } from './models_a';
import { MODELS_B } from './models_b';
import { MODELS_C } from './models_c';

export { LANDMARKS, LANDMARKS_BY_CITY, projectLocal, unprojectLocal } from './registry';
export { LandmarkBatch } from './kit';
export type { LandmarkDef } from './registry';

export interface LandmarkModel {
  build: (b: LandmarkBatch, ctx: LandmarkCtx) => void;
  /** Optional per-landmark orientation in radians (0 => local +Z faces south). */
  yaw?: number;
}

export type LandmarkModelMap = Record<string, LandmarkModel>;

export interface ResolvedLandmark {
  def: LandmarkDef;
  x: number;
  y: number;
  yaw: number;
}

export const ALL_MODELS: LandmarkModelMap = { ...MODELS_A, ...MODELS_B, ...MODELS_C };

/** Resolve the local metre coordinates of every curated landmark in a city. */
export function resolveCityLandmarks(world: CityWorld): ResolvedLandmark[] {
  const raw = world.raw;
  const center = raw.center as [number, number];
  const out: ResolvedLandmark[] = [];
  for (const def of LANDMARKS) {
    if (def.city !== raw.id) continue;
    let x: number | undefined, y: number | undefined;
    if (def.snapshotId) {
      const lm = raw.landmarks.find((l) => l.id === def.snapshotId);
      if (lm) { x = lm.x; y = lm.y; }
    } else if (typeof def.lat === 'number' && typeof def.lon === 'number') {
      [x, y] = projectLocal(def.lat, def.lon, center);
    }
    if (x === undefined || y === undefined) continue;
    x += def.dx ?? 0; y += def.dy ?? 0;
    const model = ALL_MODELS[def.id];
    out.push({ def, x, y, yaw: model?.yaw ?? def.yaw ?? 0 });
  }
  return out;
}

/**
 * Build all hand-modelled landmarks for a city into one merged, low-draw-call batch.
 * Returns null when a live-fetched city has no curated landmarks.
 */
export function buildCityLandmarks(world: CityWorld): { batch: LandmarkBatch; resolved: ResolvedLandmark[]; meshes: THREE.Object3D[] } | null {
  const resolved = resolveCityLandmarks(world);
  if (!resolved.length) return null;
  const batch = new LandmarkBatch(world.raw.id);
  for (const r of resolved) {
    const model = ALL_MODELS[r.def.id];
    if (!model) continue;
    const ctx = batch.begin(r.x, r.y, r.yaw);
    ctx.id = r.def.id; ctx.name = r.def.name;
    try {
      model.build(batch, ctx);
    } catch (err) {
      console.warn(`[WorldDrive] landmark "${r.def.id}" failed to build`, err);
    }
    const c = r.def.clear;
    if (typeof c === 'number' && c > 0) batch.clear(r.x, r.y, c, c);
    else if (Array.isArray(c) && c[0] > 0 && c[1] > 0) batch.clear(r.x, r.y, c[0], c[1]);
  }
  return { batch, resolved, meshes: [] };
}
