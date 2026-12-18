import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCarModel, CAR_PAINTS, type BuiltCar } from './carModel';

export interface PaintPreviewController {
  setPaint(idx: number): void;
  dispose(): void;
}

/**
 * A tiny WebGL turntable for the home-page paint shop. Renders the same hero hatchback
 * used in-game so selecting a paint colour feels like walking around a real car.
 */
export function createPaintPreview(canvas: HTMLCanvasElement): PaintPreviewController | null {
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
    scene.environmentIntensity = 0.55;
    envScene.dispose?.();
    pmrem.dispose();
  } catch {
    /* reflections are optional */
  }

  const car: BuiltCar = buildCarModel(0, { plateText: 'WD 3D' });
  car.headMat.emissiveIntensity = 0.35;
  car.tailMat.emissiveIntensity = 0.9;
  scene.add(car.root);

  let paintIdx = 0;
  const applyPaint = (idx: number) => {
    paintIdx = ((idx % CAR_PAINTS.length) + CAR_PAINTS.length) % CAR_PAINTS.length;
    const p = CAR_PAINTS[paintIdx];
    car.bodyMat.color.set(p.main);
    car.roofMat.color.set(p.roof);
    car.stripeMat.color.set(p.stripe);
    car.stripeMat.opacity = p.stripeAlpha;
    car.stripeMat.transparent = p.stripeAlpha < 1;
    car.stripeMat.needsUpdate = true;
  };
  applyPaint(0);

  let raf = 0;
  let disposed = false;
  const start = performance.now();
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
      camera.updateProjectionMatrix();
    }

    const t = (now - start) / 1000;
    // Slow showroom turntable that lingers on the front three-quarter view.
    car.root.rotation.y = 0.1 + Math.sin(t * 0.42) * 0.72;
    car.root.position.y = 0.03 + Math.sin(t * 1.4) * 0.018;
    car.chassis.rotation.z = Math.sin(t * 0.8) * 0.006;
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(tick);

  return {
    setPaint(idx: number) {
      if (idx !== paintIdx) applyPaint(idx);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) mat.dispose();
      });
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}
