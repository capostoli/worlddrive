import * as THREE from 'three';
import type { FoliageAssets } from './surfaceAssets';

/** Uniforms shared by every plant so wind and snow stay in step. */
export interface PlantUniforms { uTreeSnow: { value: number }; uWindTime: { value: number }; uHero: { value: THREE.Vector3 } }

/** Leaves between the lens and the car thin out, so a low branch never hides it. `uHero` is the car in view space, z = distance (0 = off). */
const SEE_THROUGH = /* glsl */`
if (uHero.z > 0.0 && vViewPosition.z < uHero.z * 0.93) {
  float wdS = vViewPosition.z / uHero.z;
  float wdGap = length(-vViewPosition.xy - uHero.xy * wdS) - (0.7 + 2.1 * wdS);
  float wdDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (wdDither > smoothstep(0.0, 1.1, wdGap) + 0.1) discard;
}`;

const SNOW = /* glsl */`
if (uTreeSnow > 0.001) {
  float wdLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(wdLum * 0.9 + 0.38, wdLum * 0.95 + 0.4, wdLum + 0.44), uTreeSnow * 0.8);
}`;

/** Keep alpha-tested coverage constant as mip levels average the cut-out away, so distant crowns do not thin out. */
const COVERAGE = /* glsl */`
{
  vec2 wdT = vMapUv * vec2(textureSize(map, 0));
  float wdLod = max(0.0, 0.5 * log2(max(dot(dFdx(wdT), dFdx(wdT)), dot(dFdy(wdT), dFdy(wdT)))));
  diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + wdLod * 0.28));
}`;

/** Sunlight leaking through thin leaves: strongest when looking toward the sun, gated by the real shadow map. */
const TRANSLUCENCY = /* glsl */`
#if NUM_DIR_LIGHTS > 0
{
  vec3 wdL = directionalLights[0].direction;
  float wdBack = saturate(dot(-normal, wdL)) * 0.42 + pow(saturate(dot(normalize(vViewPosition), -wdL)), 4.0) * 0.75;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow wdS = directionalLightShadows[0];
    wdBack *= getShadow(directionalShadowMap[0], wdS.shadowMapSize, wdS.shadowIntensity, wdS.shadowBias, wdS.shadowRadius, vDirectionalShadowCoord[0]);
  #endif
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.2, 0.35) * wdBack * (0.3 + 0.7 * vAo) * RECIPROCAL_PI;
}
#endif`;

/** Centre and squared radius of the detailed trees: distant copies collapse to a point inside it, so the two never overlap. */
export interface TreeLod { uLod: { value: THREE.Vector3 } }
const LOD_HIDE = `
#ifdef USE_INSTANCING
{ vec2 wdLodD = instanceMatrix[3].xz - uLod.xy; if ( dot( wdLodD, wdLodD ) < uLod.z ) transformed = vec3( 0.0 ); }
#endif`;

export function makeLeafMaterial(assets: FoliageAssets, u: PlantUniforms, gain: number, lod?: TreeLod): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: assets.map, normalMap: assets.normalMap, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide,
    roughness: 0.78, metalness: 0, envMapIntensity: 0.4,
  });
  mat.normalScale.set(0.55, 0.55);
  mat.color.setScalar(gain);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, lod);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAo;\nvarying float vAo;\nuniform float uWindTime;\nuniform vec3 uLod;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vAo = aAo;
#ifdef USE_INSTANCING
{
  float wdPh = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
  float wdH = position.y * 0.012;
  transformed.x += (sin(uWindTime * 1.1 + wdPh) + 0.4 * sin(uWindTime * 2.7 + wdPh * 1.7)) * wdH * 0.5;
  transformed.z += cos(uWindTime * 0.9 + wdPh * 1.3) * wdH * 0.4;
  transformed += vec3(sin(uWindTime * 4.1 + position.z * 3.0 + wdPh), cos(uWindTime * 3.3 + position.x * 3.0), sin(uWindTime * 3.7 + position.y * 3.0)) * 0.012;
}
#endif${lod ? LOD_HIDE : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAo;\nuniform float uTreeSnow;\nuniform vec3 uHero;')
      .replace('#include <map_fragment>', `#include <map_fragment>\n${SEE_THROUGH}\n${COVERAGE}\ndiffuseColor.rgb *= mix(0.42, 1.0, vAo);${SNOW}`)
      // Shading normals describe the crown, not the card, so back faces must not be flipped.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${TRANSLUCENCY}\nreflectedLight.indirectDiffuse *= mix(0.45, 1.0, vAo);\nreflectedLight.indirectSpecular *= vAo * vAo;`);
  };
  mat.customProgramCacheKey = () => `worlddrive-leaf-v4-${lod ? 1 : 0}`;
  return mat;
}

export function makeBarkMaterial(assets: FoliageAssets, color: string, lod?: TreeLod): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map: assets.bark, normalMap: assets.barkNormal, roughness: 0.95, metalness: 0, color, envMapIntensity: 0.4 });
  mat.normalScale.set(1.2, 1.2);
  if (lod) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, lod);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uLod;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>${LOD_HIDE}`);
    };
    mat.customProgramCacheKey = () => 'worlddrive-bark-far';
  }
  return mat;
}
