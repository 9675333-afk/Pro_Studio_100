import * as THREE from 'three';
import { MATERIAL_MAP } from '../data/materials';
import { MaterialDef } from '../types/furniture';

const textureCache = new Map<string, THREE.CanvasTexture>();
const materialCache = new Map<string, THREE.Material>();

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function createMaterialCanvasTexture(def: MaterialDef, maxAnisotropy: number): THREE.CanvasTexture {
  const cached = textureCache.get(def.id);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(hashString(def.id));

  ctx.fillStyle = def.color;
  ctx.fillRect(0, 0, size, size);

  if (def.pattern === 'wood') {
    // Rich longitudinal wood grain fibers
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 240; i++) {
      const x = rand() * size;
      const alpha = 0.05 + rand() * 0.14;
      ctx.strokeStyle = def.secondaryColor;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      const drift = (rand() - 0.5) * 18;
      ctx.bezierCurveTo(
        x + drift,
        size * 0.33,
        x - drift,
        size * 0.66,
        x + (rand() - 0.5) * 8,
        size,
      );
      ctx.stroke();
    }
    // Subtle pores
    ctx.globalAlpha = 0.08;
    for (let i = 0; i < 420; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const len = 8 + rand() * 26;
      ctx.fillStyle = def.secondaryColor;
      ctx.fillRect(px, py, 1, len);
    }
    ctx.globalAlpha = 1;
  } else if (def.pattern === 'stone') {
    // Organic marble veining
    for (let v = 0; v < 18; v++) {
      let cx = rand() * size;
      let cy = rand() * size;
      ctx.strokeStyle = def.secondaryColor;
      ctx.globalAlpha = 0.12 + rand() * 0.18;
      ctx.lineWidth = 0.8 + rand() * 2.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 14; s++) {
        cx += (rand() - 0.35) * 58;
        cy += (rand() - 0.35) * 58;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (def.pattern === 'concrete') {
    for (let i = 0; i < 3200; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const r = 0.6 + rand() * 2.2;
      ctx.fillStyle = rand() > 0.5 ? def.secondaryColor : '#ffffff';
      ctx.globalAlpha = 0.05 + rand() * 0.09;
      ctx.fillRect(px, py, r, r);
    }
    ctx.globalAlpha = 1;
  } else if (def.pattern === 'solid') {
    // Subtle micro-matte variation so planes don't look plastic
    for (let i = 0; i < 900; i++) {
      const px = rand() * size;
      const py = rand() * size;
      ctx.fillStyle = def.secondaryColor;
      ctx.globalAlpha = 0.03;
      ctx.fillRect(px, py, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;

  textureCache.set(def.id, tex);
  return tex;
}

export const sharedSectionClipPlanes: THREE.Plane[] = [
  new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6),
];

export const sectionShaderUniforms = {
  uSectionAnyEnabled: { value: 0 },
  uLocalCutEnabled: { value: 0 },
  uLocalCutShape: { value: 0 }, // 0: sphere, 1: box, 2: cylinder
  uLocalCutCenter: { value: new THREE.Vector3(0, 0, 0) },
  uLocalCutRadius: { value: 0.45 },
};

export function patchMaterialForSection<T extends THREE.Material>(mat: T): T {
  mat.clippingPlanes = sharedSectionClipPlanes;
  mat.clipShadows = true;
  if (!mat.transparent && !(mat instanceof THREE.LineBasicMaterial)) {
    mat.side = THREE.DoubleSide;
  }
  mat.customProgramCacheKey = () => 'pro100_section_v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSectionAnyEnabled = sectionShaderUniforms.uSectionAnyEnabled;
    shader.uniforms.uLocalCutEnabled = sectionShaderUniforms.uLocalCutEnabled;
    shader.uniforms.uLocalCutShape = sectionShaderUniforms.uLocalCutShape;
    shader.uniforms.uLocalCutCenter = sectionShaderUniforms.uLocalCutCenter;
    shader.uniforms.uLocalCutRadius = sectionShaderUniforms.uLocalCutRadius;

    shader.vertexShader =
      'varying vec3 vProWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvProWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );

    shader.fragmentShader =
      'uniform float uSectionAnyEnabled;\n' +
      'uniform float uLocalCutEnabled;\n' +
      'uniform float uLocalCutShape;\n' +
      'uniform vec3 uLocalCutCenter;\n' +
      'uniform float uLocalCutRadius;\n' +
      'varying vec3 vProWorldPos;\n' +
      shader.fragmentShader
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
        if (uLocalCutEnabled > 0.5) {
          vec3 dCut = vProWorldPos - uLocalCutCenter;
          bool insideCut = false;
          if (uLocalCutShape < 0.5) {
            insideCut = length(dCut) < uLocalCutRadius;
          } else if (uLocalCutShape < 1.5) {
            insideCut = max(max(abs(dCut.x), abs(dCut.y)), abs(dCut.z)) < uLocalCutRadius;
          } else {
            insideCut = (length(dCut.xz) < uLocalCutRadius) && (abs(dCut.y) < uLocalCutRadius);
          }
          if (insideCut) discard;
        }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        if (uSectionAnyEnabled > 0.5 && !gl_FrontFacing) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.78, 0.72), 0.36);
        }`,
        );
  };
  return mat;
}

export function createSectionHatchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const key = '__pro100_section_hatch_45';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.2;
  const step = 16;
  for (let offset = -size; offset < size * 2; offset += step) {
    ctx.beginPath();
    ctx.moveTo(offset, size);
    ctx.lineTo(offset + size, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}

export function getFurnitureMaterial(materialId: string, maxAnisotropy: number): THREE.Material {
  const cached = materialCache.get(materialId);
  if (cached) return cached;

  const def = MATERIAL_MAP[materialId] ?? MATERIAL_MAP['ldsp-white'];

  if (def.category === 'glass') {
    const mat = patchMaterialForSection(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(def.color),
        roughness: 0.1,
        metalness: 0.08,
        transparent: true,
        opacity: 0.42,
        clearcoat: 0.85,
        depthWrite: false,
      }),
    );
    mat.userData.baseColorHex = def.color;
    materialCache.set(materialId, mat);
    return mat;
  }

  const tex = createMaterialCanvasTexture(def, maxAnisotropy);
  const mat = patchMaterialForSection(
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: def.roughness,
      metalness: def.metalness,
    }),
  );
  mat.userData.baseColorHex = def.color;
  materialCache.set(materialId, mat);
  return mat;
}

export function getSharedAccentMaterial(
  key: 'chrome' | 'dark-steel' | 'oven-glass' | 'hdf' | 'aluminum' | 'sink-steel',
): THREE.Material {
  const cacheKey = `__shared_${key}`;
  const existing = materialCache.get(cacheKey);
  if (existing) return existing;

  let mat: THREE.Material;
  switch (key) {
    case 'chrome':
      mat = new THREE.MeshStandardMaterial({
        color: '#D8DDE2',
        metalness: 0.92,
        roughness: 0.18,
      });
      break;
    case 'sink-steel':
      mat = new THREE.MeshStandardMaterial({
        color: '#B8BFC6',
        metalness: 0.85,
        roughness: 0.28,
      });
      break;
    case 'aluminum':
      mat = new THREE.MeshStandardMaterial({
        color: '#C2C7CC',
        metalness: 0.78,
        roughness: 0.34,
      });
      break;
    case 'dark-steel':
      mat = new THREE.MeshStandardMaterial({
        color: '#25282E',
        metalness: 0.6,
        roughness: 0.42,
      });
      break;
    case 'oven-glass':
      mat = new THREE.MeshPhysicalMaterial({
        color: '#111418',
        metalness: 0.15,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      break;
    case 'hdf':
    default:
      mat = new THREE.MeshStandardMaterial({
        color: '#F3F2EE',
        metalness: 0.0,
        roughness: 0.85,
      });
      break;
  }

  patchMaterialForSection(mat);
  materialCache.set(cacheKey, mat);
  return mat;
}

/**
 * Generates a tileable 500mm x 500mm PRO100-style architectural grid texture
 * with 5 subdivisions (100mm minor lines + 500mm major lines).
 */
export function createPro100GridTexture(
  bgColor: string,
  minorLineColor: string,
  majorLineColor: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const key = `grid_${bgColor}_${minorLineColor}_${majorLineColor}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, size, size);

  const step = size / 5; // 5 x 100mm = 500mm per tile
  ctx.strokeStyle = minorLineColor;
  ctx.lineWidth = 1.25;
  for (let i = 1; i < 5; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major 500mm border
  ctx.strokeStyle = majorLineColor;
  ctx.lineWidth = 2.2;
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}

export function disposeCachedTexturesAndMaterials(): void {
  textureCache.forEach((t) => t.dispose());
  textureCache.clear();
  materialCache.forEach((m) => m.dispose());
  materialCache.clear();
}
