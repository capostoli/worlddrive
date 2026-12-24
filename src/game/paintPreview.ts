import { onCarReady } from './carGlb';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { applyCarLook, buildCarModel, carShapeKey, disposeCarModel, type BuiltCar } from './carModel';
import type { CarSettings } from '../settings';

export interface PaintPreviewController {
  /** Show this configuration; the model is only rebuilt when its shape changes. */
  update(s: CarSettings): void;
  view(angle: number): void;
  dispose(): void;
}

/**
 * A WebGL turntable showing the player's car exactly as it is built in the game: small on the atlas, large in the
 * garage, where `drag` lets the player turn it by hand.
 */
export function createPaintPreview(canvas: HTMLCanvasElement, initial: CarSettings, drag = false): PaintPreviewController | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(25, 128 / 66, 0.1, 80);
  camera.position.set(5.1, 2.05, 5.85);
  camera.lookAt(0.12, 0.8, 0);

  const hemi = new THREE.HemisphereLight(0xfff3e3, 0x1f2d2a, 1.75);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe4c8, 3.2);
  key.position.set(4.5, 6, 5.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ccfff, 1.8);
  rim.position.set(-5.5, 3.5, -4.5);
  scene.add(rim);
  const warm = new THREE.PointLight(0xff9d5c, 8, 18, 2);
  warm.position.set(-3, 1.4, 4);
  scene.add(warm);

  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    scene.environmentIntensity = 0.38;
    envScene.dispose?.();
    pmrem.dispose();
  } catch {
    /* reflections are optional */
  }

  let car: BuiltCar;
  let shape = '';
  /** Step back far enough for the whole car, whatever its length and the shape of the canvas. */
  const frame = () => {
    const k = Math.max(1, car.length / 4.5) * Math.max(1, 1.75 / camera.aspect);
    camera.position.set(5.1 * k, 2.05 * k, 5.85 * k);
    camera.lookAt(0, 0.68 + car.height * 0.06, 0);
  };
  let current = initial;
  const update = (s: CarSettings) => {
    current = s;
    const key = carShapeKey(s);
    if (key !== shape) {
      if (shape) disposeCarModel(car);
      shape = key;
      car = buildCarModel(s);
      car.glassMat.envMapIntensity = .54;
      car.glassMat.clearcoatRoughness = .12;
      car.headMat.emissiveIntensity = 0.35;
      car.tailMat.emissiveIntensity = 0.9;
      scene.add(car.root);
      frame();
    } else {
      applyCarLook(car, s);
    }
  };
  update(initial);
  const unsubscribe = onCarReady(id => { if (current.body === id) update(current); });

  let fixed = false;
  let spin = 0, spinV = 0, grabbed = false, lastX = 0, idle = 0;
  const down = (e: PointerEvent) => { fixed = false; grabbed = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => { if (grabbed) { spinV = (e.clientX - lastX) * 0.011; spin += spinV; lastX = e.clientX; idle = 0; } };
  const up = () => { grabbed = false; };
  if (drag) {
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  }

  let raf = 0;
  let disposed = false;
  const start = performance.now();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastResize = '';

  const tick = (now: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    // Skip entirely while the home screen is hidden (in-game) or the tab is backgrounded.
    if (document.hidden || canvas.offsetParent === null) return;

    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(80, Math.round(rect.width || 126));
    const ch = Math.max(44, Math.round(rect.height || 62));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const keyResize = `${cw}x${ch}@${dpr}`;
    if (keyResize !== lastResize) {
      lastResize = keyResize;
      renderer.setPixelRatio(dpr);
      renderer.setSize(cw, ch, false);
      camera.aspect = cw / ch;
      frame();
      camera.updateProjectionMatrix();
    }

    const t = (now - start) / 1000;
    // Slow showroom turntable that lingers on the front three-quarter view.
    if (!grabbed) { spin += spinV; spinV *= 0.94; idle += 1 / 60; }
    if (drag && !fixed && idle > 4 && !still) spin += 0.004;
    car.root.rotation.y = drag ? -0.12 + spin : still ? 0.35 : 0.1 + Math.sin(t * 0.42) * 0.72;
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(tick);

  return {
    update,
    view(angle) {
      fixed = true;
      spinV = 0;
      spin = angle * Math.PI / 180 - Math.atan2(5.85, 5.1) + .12;
    },
    dispose() {
      disposed = true;
      unsubscribe();
      cancelAnimationFrame(raf);
      disposeCarModel(car);
      scene.environment?.dispose();
      renderer.dispose();
      // Browsers cap live WebGL contexts, and the garage opens a fresh one each time.
      renderer.forceContextLoss();
    },
  };
}
