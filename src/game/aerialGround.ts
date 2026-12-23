import * as THREE from 'three';
import { getSurface } from './surfaceAssets';
import { LAMP_FRAG_PARS, lampLightChunk } from './facadeShader';

/**
 * Photographic ground for places with aerial coverage (USDA NAIP, public domain; built by scripts/lee/aerial.py).
 * Two square photographs share one plane: a sharp one over the drivable area and a coarse one to the horizon.
 * Up close a 40 cm pixel is a blur, so lawns, sand and paving get their own fine texture keyed to the photo's colour.
 */
export interface AerialGround { near: THREE.Texture; far: THREE.Texture; /** Living vegetation read from the infrared band, 0..1. */ veg: THREE.Texture; nearHalf: number; farHalf: number; tint?: number[] }

const FAR_HALF = 7400, NEAR_PAD = 330;
let loaded: { id: string; ground: AerialGround } | null = null;

/** Fetch and keep the photographs of one place; the previous place's are released. */
export async function loadAerialGround(id: string, radius: number): Promise<void> {
  if (loaded?.id === id) return;
  const get = async (which: string) => {
    const t = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}data/ground/${id}-${which}.webp`);
    if (which !== 'veg') { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; }
    return t;
  };
  const [near, far, veg] = await Promise.all([get('near'), get('far'), get('veg')]);
  releaseAerialGround();
  loaded = { id, ground: { near, far, veg, nearHalf: radius + NEAR_PAD, farHalf: FAR_HALF } };
}

export function releaseAerialGround(): void {
  loaded?.ground.near.dispose();
  loaded?.ground.far.dispose();
  loaded?.ground.veg.dispose();
  loaded = null;
}

export const getAerialGround = (id: string): AerialGround | null => (loaded?.id === id ? loaded.ground : null);

const PX = 1024, SPAN = 3, STRIPS = 4;

/**
 * Full-resolution ground around the car: a 3 x 3 window of tiles in one wrapping texture. Tile (i, j) always lives in
 * slot (i mod 3, j mod 3), so moving on replaces only the row that fell behind.
 */
export class GroundStream {
  readonly uniforms: { uSharp: { value: THREE.DataTexture }; uSharpAt: { value: THREE.Vector4 }; uSharpOn: { value: number[] } };
  private readonly slots: { key: string; ready: boolean }[] = Array.from({ length: SPAN * SPAN }, () => ({ key: '', ready: false }));
  private readonly have: Set<string>;
  private readonly queue: { slot: number; key: string; image: ImageBitmap; strip: number }[] = [];
  private disposed = false;

  constructor(private readonly id: string, private readonly half: number, private readonly tile: { size: number; have: string[] }) {
    this.have = new Set(tile.have);
    const n = PX * SPAN;
    const tex = new THREE.DataTexture(new Uint8Array(n * n * 4), n, n, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    // The blank pixels are only needed for the first upload.
    tex.onUpdate = () => { tex.onUpdate = null; (tex.image as { data: Uint8Array | null }).data = null; };
    this.uniforms = { uSharp: { value: tex }, uSharpAt: { value: new THREE.Vector4(-half, tile.size, -99, -99) }, uSharpOn: { value: new Array(SPAN * SPAN).fill(0) } };
  }

  update(renderer: THREE.WebGLRenderer, x: number, z: number): void {
    const ci = Math.floor((x + this.half) / this.tile.size), cj = Math.floor((z + this.half) / this.tile.size);
    this.uniforms.uSharpAt.value.set(-this.half, this.tile.size, ci, cj);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const s = (((j % SPAN) + SPAN) % SPAN) * SPAN + (((i % SPAN) + SPAN) % SPAN), key = `${i}_${j}`, slot = this.slots[s];
      if (slot.key === key) {
        if (slot.ready) this.uniforms.uSharpOn.value[s] = Math.min(1, this.uniforms.uSharpOn.value[s] + 0.05);
        continue;
      }
      slot.key = key; slot.ready = false;
      this.uniforms.uSharpOn.value[s] = 0;
      if (this.have.has(key)) void this.fetchTile(s, key);
    }
    // One strip per frame keeps the frame time flat; the tile stays hidden until its last strip is in.
    const next = this.queue.shift();
    if (!next) return;
    if (this.slots[next.slot].key === next.key) {
      const src = new THREE.Texture(next.image);
      src.flipY = false; src.colorSpace = THREE.SRGBColorSpace; src.generateMipmaps = false; src.minFilter = THREE.LinearFilter;
      src.needsUpdate = true;
      const last = next.strip === STRIPS - 1, sharp = this.uniforms.uSharp.value;
      sharp.generateMipmaps = last;
      renderer.copyTextureToTexture(src, sharp, null, new THREE.Vector2((next.slot % SPAN) * PX, Math.floor(next.slot / SPAN) * PX + next.strip * PX / STRIPS));
      sharp.generateMipmaps = true;
      src.dispose();
      if (last) this.slots[next.slot].ready = true;
    }
    next.image.close();
  }

  private async fetchTile(slot: number, key: string): Promise<void> {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}data/ground/${this.id}/${key}.webp`);
      if (!r.ok) return;
      const blob = await r.blob(), h = PX / STRIPS;
      const strips = await Promise.all(Array.from({ length: STRIPS }, (_, k) =>
        createImageBitmap(blob, 0, k * h, PX, h, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
      if (this.disposed) strips.forEach((s) => s.close()); else strips.forEach((image, strip) => this.queue.push({ slot, key, image, strip }));
    } catch { /* the overview photograph stays in place */ }
  }

  dispose(): void {
    this.disposed = true;
    this.queue.forEach((q) => q.image.close());
    this.uniforms.uSharp.value.dispose();
  }
}

/** GLSL: colour of the photograph at a world position. */
const PHOTO = /* glsl */`
uniform sampler2D uPhotoNear;
uniform sampler2D uPhotoFar;
uniform vec2 uPhotoHalf;
uniform vec3 uPhotoTint;
vec3 aerialPhoto( vec2 p ) {
  vec2 a = p / ( 2.0 * uPhotoHalf.x ), b = p / ( 2.0 * uPhotoHalf.y );
  vec3 near = texture2D( uPhotoNear, vec2( a.x + 0.5, 0.5 - a.y ) ).rgb;
  vec3 far = texture2D( uPhotoFar, vec2( b.x + 0.5, 0.5 - b.y ) ).rgb;
  return uPhotoTint * mix( near, far, smoothstep( 0.47, 0.497, max( abs( a.x ), abs( a.y ) ) ) );
}`;

const SHARP = /* glsl */`
uniform sampler2D uSharp;
uniform vec4 uSharpAt;
uniform float uSharpOn[ 9 ];
vec3 aerialSharp( vec2 p, vec3 base ) {
  vec2 t = ( p - uSharpAt.x ) / uSharpAt.y;
  vec3 c = uPhotoTint * texture2D( uSharp, t / 3.0 ).rgb;
  vec2 cell = floor( t ), off = abs( cell - uSharpAt.zw );
  if ( max( off.x, off.y ) > 1.5 ) return base;
  vec2 s = mod( cell, 3.0 );
  return mix( base, c, uSharpOn[ int( s.y * 3.0 + s.x + 0.5 ) ] );
}`;

export function photoUniforms(g: AerialGround) {
  return { uPhotoNear: { value: g.near }, uPhotoFar: { value: g.far }, uPhotoHalf: { value: new THREE.Vector2(g.nearHalf, g.farHalf) }, uPhotoTint: { value: new THREE.Vector3(...(g.tint ?? [1, 1, 1])) } };
}

export function makeAerialMaterial(g: AerialGround, detail: THREE.Texture, lamps: Record<string, { value: unknown }>, wet: { value: number }, stream: GroundStream | null): THREE.MeshStandardMaterial {
  const grass = getSurface('grass'), paving = getSurface('concrete');
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.96, metalness: 0, envMapIntensity: 0.3,
    // Seen from the air, water and roads lie a hair above this plane: always let them win the depth test.
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 80,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, photoUniforms(g), lamps, stream?.uniforms, {
      uDetail: { value: detail }, uBlade: { value: grass?.map ?? detail }, uBladeN: { value: grass?.normalMap ?? detail },
      uSlab: { value: paving?.map ?? detail }, uWet: wet, uVeg: { value: g.veg },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPos;
uniform sampler2D uDetail; uniform sampler2D uBlade; uniform sampler2D uBladeN; uniform sampler2D uSlab; uniform sampler2D uVeg;
uniform float uWet;
${PHOTO}
${stream ? SHARP : ''}
${LAMP_FRAG_PARS}`)
      .replace('#include <map_fragment>', /* glsl */`
  vec2 aP = vPos.xz;
  float aDist = distance( cameraPosition, vPos );
  vec3 aCol = aerialPhoto( aP );
  ${stream ? 'aCol = aerialSharp( aP, aCol );' : ''}
  float aSum = aCol.r + aCol.g + aCol.b + 1e-4;
  // Excess green separates lawns and hedges from sand, shell and concrete.
  float aGreen = smoothstep( 0.024, 0.085, ( 2.0 * aCol.g - aCol.r - aCol.b ) / aSum );
  // Dormant grass is as brown as bare soil to the eye, but not in the infrared.
  vec2 aV = aP / ( 2.0 * uPhotoHalf.x );
  if ( max( abs( aV.x ), abs( aV.y ) ) < 0.495 ) {
    float aVeg = texture2D( uVeg, vec2( aV.x + 0.5, 0.5 - aV.y ) ).r;
    aGreen = min( max( aGreen, 0.9 * aVeg ), smoothstep( 0.02, 0.25, aVeg ) );
  }
  float aNear = 1.0 - smoothstep( 25.0, 130.0, aDist );
  vec4 aD1 = texture2D( uDetail, aP / 13.0 ), aD2 = texture2D( uDetail, aP.yx / 2.9 + 0.31 );
  // Fine texture is applied as a ratio to its own average, so the photograph keeps its colour.
  vec3 aBladeT = mix( texture2D( uBlade, aP / 1.5 ).rgb, texture2D( uBlade, aP.yx / 2.3 + 0.4 ).rgb, 0.45 );
  vec3 aBladeAvg = textureLod( uBlade, vec2( 0.5 ), 9.0 ).rgb + 1e-3;
  vec3 aSlabT = texture2D( uSlab, aP / 3.4 ).rgb, aSlabAvg = textureLod( uSlab, vec2( 0.5 ), 9.0 ).rgb + 1e-3;
  float aGrain = ( 0.80 + 0.40 * aD1.r ) * ( 0.84 + 0.32 * aD2.r );
  vec3 aLawn = clamp( aBladeT / aBladeAvg, 0.25, 2.4 );
  vec3 aHard = mix( vec3( 1.0 ), clamp( aSlabT / aSlabAvg, 0.5, 1.6 ), 0.7 );
  aCol *= mix( vec3( 1.0 ), mix( aHard, aLawn, aGreen ) * aGrain, aNear * 0.92 );
  // The photograph is a sunlit scene, not a surface colour: take the sun back out and undo the haze.
  float aLum = dot( aCol, vec3( 0.2126, 0.7152, 0.0722 ) );
  aCol = max( vec3( 0.0 ), mix( vec3( aLum ), aCol, 1.0 + 0.22 * ( 1.0 - 0.4 * aGreen ) ) );
  // The survey flew in the April dry season; bring the grass back to its summer green.
  aCol = mix( aCol, vec3( min( aCol.r, aCol.g * 0.93 ) * 0.90, aCol.g * 1.16 + 0.012, min( aCol.b, aCol.g * 0.72 ) * 0.86 ), aGreen * 0.85 );
  // Haze turns dark pavement blue from the air.
  aCol = mix( aCol, dot( aCol, vec3( 0.2126, 0.7152, 0.0722 ) ) * vec3( 1.07, 1.0, 0.92 ), 0.8 * ( 1.0 - aGreen ) * ( 1.0 - smoothstep( 0.05, 0.28, aLum ) ) );
  // Same scale as the roof colours in scripts/lee/lidar.py.
  diffuseColor.rgb *= pow( aCol, vec3( 1.3 ) ) * 0.54 * ( 1.0 - 0.32 * uWet );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix( roughnessFactor, 0.42, uWet * ( 1.0 - aGreen ) * smoothstep( 0.35, 0.62, aD1.r ) );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 aN = texture2D( uBladeN, aP / 1.5 ).xyz * 2.0 - 1.0;
    vec2 aS = aN.xy * 0.75 * aNear * aGreen;
    normal = normalize( normal + ( viewMatrix * vec4( aS.x, 0.0, -aS.y, 0.0 ) ).xyz );
  }`)
      .replace('#include <lights_fragment_end>', lampLightChunk('vPos'));
  };
  mat.customProgramCacheKey = () => `worlddrive-aerial-v2-${stream ? 1 : 0}`;
  return mat;
}

/** Tint a water material with the photograph, so sandbars, seagrass and murky canals show through. */
export function tintWater(mat: THREE.Material, g: AerialGround): void {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    Object.assign(shader.uniforms, photoUniforms(g));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PHOTO}`)
      .replace('float wShoreD = 64.0;', `{
  vec3 wPhoto = aerialPhoto( vWaterWorld.xz );
  // Boats, wakes and glints are not the colour of the water.
  float wBright = smoothstep( 0.16, 0.34, dot( wPhoto, vec3( 0.333 ) ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, mix( wPhoto * vec3( 0.80, 1.02, 1.06 ), vec3( 0.040, 0.078, 0.086 ), wBright ), 0.86 );
}
float wShoreD = 64.0;`);
  };
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => `${key}-photo`;
}
