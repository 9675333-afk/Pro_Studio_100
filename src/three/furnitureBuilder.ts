import * as THREE from 'three';
import { RenderMode, RoomFeature, SceneModule } from '../types/furniture';
import {
  getFurnitureMaterial,
  getSharedAccentMaterial,
  patchMaterialForSection,
} from './proceduralTextures';

const MM_TO_M = 0.001;

const sharedEdgeLineMat = patchMaterialForSection(
  new THREE.LineBasicMaterial({
    color: 0x334155,
    transparent: true,
    opacity: 0.45,
  }),
);

const strongEdgeLineMat = patchMaterialForSection(
  new THREE.LineBasicMaterial({
    color: 0x1e293b,
    transparent: true,
    opacity: 0.84,
  }),
);

const wireframeEdgeMat = patchMaterialForSection(
  new THREE.LineBasicMaterial({
    color: 0x1e293b,
    transparent: true,
    opacity: 0.88,
  }),
);

const hiddenLineWhiteMat = patchMaterialForSection(
  new THREE.MeshStandardMaterial({
    color: 0xeef0f3,
    roughness: 0.88,
    metalness: 0.02,
  }),
);

const wireframeHitMat = patchMaterialForSection(
  new THREE.MeshBasicMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0.03,
    depthWrite: false,
  }),
);

const translucentCache = new Map<string, THREE.MeshStandardMaterial>();
const flatColorCache = new Map<string, THREE.MeshStandardMaterial>();

function getTranslucentVariant(baseMat: THREE.Material, roleKey: string): THREE.Material {
  const existing = translucentCache.get(roleKey);
  if (existing) return existing;

  const std = baseMat as THREE.MeshStandardMaterial;
  const baseColor = std.color?.clone() ?? new THREE.Color('#cbd5e1');
  const mat = patchMaterialForSection(
    new THREE.MeshStandardMaterial({
      color: baseColor,
      map: std.map ?? null,
      roughness: 0.6,
      metalness: 0.04,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
  );
  translucentCache.set(roleKey, mat);
  return mat;
}

function getColorVariant(baseMat: THREE.Material, roleKey: string): THREE.Material {
  const existing = flatColorCache.get(roleKey);
  if (existing) return existing;

  const std = baseMat as THREE.MeshStandardMaterial;
  const hex = (baseMat.userData?.baseColorHex as string | undefined) ?? null;
  const color = hex ? new THREE.Color(hex) : std.color?.clone() ?? new THREE.Color('#cbd5e1');
  const mat = patchMaterialForSection(
    new THREE.MeshStandardMaterial({
      color,
      roughness: std.roughness ?? 0.72,
      metalness: std.metalness ?? 0.05,
    }),
  );
  flatColorCache.set(roleKey, mat);
  return mat;
}

const handleGeoCache = new Map<string, THREE.BufferGeometry>();

type PartRole = 'body' | 'front' | 'top' | 'hardware';

function getBoxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(Math.max(0.002, w), Math.max(0.002, h), Math.max(0.002, d));
}

function noopRaycast() {
  // Edge lines must never intercept pointer clicks or drag-drop raycasts
}

function resolveMaterialForMode(
  baseMat: THREE.Material,
  renderMode: RenderMode,
  roleKey: string,
): THREE.Material {
  if (renderMode === 'wireframe') return wireframeHitMat;
  if (renderMode === 'sketch' || renderMode === 'hidden-line') return hiddenLineWhiteMat;
  if (renderMode === 'color' || renderMode === 'color-contours') {
    return getColorVariant(baseMat, roleKey);
  }
  if (renderMode === 'translucent') return getTranslucentVariant(baseMat, roleKey);
  return baseMat;
}

function addPartBox(
  parent: THREE.Group,
  wMm: number,
  hMm: number,
  dMm: number,
  xMm: number,
  yMm: number,
  zMm: number,
  material: THREE.Material,
  role: PartRole,
  renderMode: RenderMode,
  matKey: string,
  withEdges = true,
): THREE.Mesh {
  const geo = getBoxGeo(wMm * MM_TO_M, hMm * MM_TO_M, dMm * MM_TO_M);
  const resolvedMat = resolveMaterialForMode(material, renderMode, `${matKey}_${role}`);
  const mesh = new THREE.Mesh(geo, resolvedMat);
  mesh.position.set(xMm * MM_TO_M, yMm * MM_TO_M, zMm * MM_TO_M);
  mesh.userData.partRole = role;
  mesh.userData.boxDimsMm = { w: wMm, h: hMm, d: dMm };
  mesh.castShadow = renderMode !== 'wireframe' && renderMode !== 'translucent';
  mesh.receiveShadow = renderMode !== 'wireframe';

  const showEdges =
    renderMode === 'wireframe' ||
    renderMode === 'color-contours' ||
    renderMode === 'translucent' ||
    (renderMode === 'textured' && withEdges);

  if (showEdges) {
    const edges = new THREE.EdgesGeometry(geo, 22);
    const edgeMat =
      renderMode === 'wireframe'
        ? wireframeEdgeMat
        : renderMode === 'color-contours' || renderMode === 'translucent' || renderMode === 'textured'
          ? strongEdgeLineMat
          : sharedEdgeLineMat;
    const line = new THREE.LineSegments(edges, edgeMat);
    line.raycast = noopRaycast;
    line.userData.isEdgeLine = true;
    mesh.add(line);
  }

  parent.add(mesh);
  return mesh;
}

function addBarHandle(
  parent: THREE.Group,
  xMm: number,
  yMm: number,
  zMm: number,
  lengthMm: number,
  vertical: boolean,
  mat: THREE.Material,
  renderMode: RenderMode,
): void {
  if (renderMode === 'wireframe') return;
  const resolved = resolveMaterialForMode(mat, renderMode, 'chrome_handle');
  const len = Math.max(0.08, lengthMm * MM_TO_M);
  const barKey = `bar_${vertical ? 'v' : 'h'}_${Math.round(lengthMm)}`;
  let barGeo = handleGeoCache.get(barKey);
  if (!barGeo) {
    barGeo = vertical
      ? new THREE.BoxGeometry(0.01, len, 0.012)
      : new THREE.BoxGeometry(len, 0.01, 0.012);
    handleGeoCache.set(barKey, barGeo);
  }
  const bar = new THREE.Mesh(barGeo, resolved);
  bar.position.set(xMm * MM_TO_M, yMm * MM_TO_M, (zMm + 16) * MM_TO_M);
  bar.userData.partRole = 'hardware';
  bar.castShadow = true;
  parent.add(bar);

  const standKey = 'standoff';
  let standGeo = handleGeoCache.get(standKey);
  if (!standGeo) {
    standGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.014, 10);
    standGeo.rotateX(Math.PI / 2);
    handleGeoCache.set(standKey, standGeo);
  }

  const offset = len * 0.36;
  const s1 = new THREE.Mesh(standGeo, resolved);
  const s2 = new THREE.Mesh(standGeo, resolved);
  s1.userData.partRole = 'hardware';
  s2.userData.partRole = 'hardware';
  if (vertical) {
    s1.position.set(xMm * MM_TO_M, yMm * MM_TO_M + offset, (zMm + 7) * MM_TO_M);
    s2.position.set(xMm * MM_TO_M, yMm * MM_TO_M - offset, (zMm + 7) * MM_TO_M);
  } else {
    s1.position.set(xMm * MM_TO_M - offset, yMm * MM_TO_M, (zMm + 7) * MM_TO_M);
    s2.position.set(xMm * MM_TO_M + offset, yMm * MM_TO_M, (zMm + 7) * MM_TO_M);
  }
  parent.add(s1, s2);
}

/**
 * Builds a complete multi-part procedural 3D furniture assembly pivoted at bottom-center (0, 0, 0).
 */
export function buildFurnitureGroup(
  mod: SceneModule,
  maxAnisotropy: number,
  renderMode: RenderMode = 'textured',
): THREE.Group {
  const group = new THREE.Group();
  group.name = `module_${mod.id}`;
  group.userData.moduleId = mod.id;
  group.userData.entityType = 'module';

  const bodyMat = getFurnitureMaterial(mod.bodyMaterialId, maxAnisotropy);
  const frontMat = getFurnitureMaterial(mod.frontMaterialId, maxAnisotropy);
  const topMat = getFurnitureMaterial(mod.topMaterialId, maxAnisotropy);
  const hdfMat = getSharedAccentMaterial('hdf');
  const chromeMat = getSharedAccentMaterial('chrome');
  const aluMat = getSharedAccentMaterial('aluminum');
  const darkSteelMat = getSharedAccentMaterial('dark-steel');
  const ovenGlassMat = getSharedAccentMaterial('oven-glass');
  const sinkSteelMat = getSharedAccentMaterial('sink-steel');
  const glassMat = getFurnitureMaterial('glass-tinted', maxAnisotropy);

  const W = mod.w;
  const H = mod.h;
  const D = mod.d;
  const t = mod.thickness || 16;

  // 1. Standalone panels / shelves / countertops
  if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
    const role: PartRole = mod.kind === 'countertop-board' ? 'top' : 'body';
    addPartBox(group, W, H, D, 0, H / 2, 0, bodyMat, role, renderMode, mod.bodyMaterialId, true);
    if (mod.kind === 'shelf-board') {
      addPartBox(group, 24, 18, 18, -W * 0.35, H / 2, -D / 2 + 10, aluMat, 'hardware', renderMode, 'alu', false);
      addPartBox(group, 24, 18, 18, W * 0.35, H / 2, -D / 2 + 10, aluMat, 'hardware', renderMode, 'alu', false);
    }
    return group;
  }

  // 2. Writing Desk
  if (mod.kind === 'desk') {
    const topThick = Math.max(22, t);
    const legH = H - topThick;
    addPartBox(group, W, topThick, D, 0, H - topThick / 2, 0, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, t, legH, D - 40, -W / 2 + t / 2 + 10, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    if (mod.drawerCount > 0) {
      const pedW = Math.min(400, W * 0.35);
      const pedX = W / 2 - pedW / 2 - 10;
      addPartBox(group, t, legH, D - 40, pedX - pedW / 2 + t / 2, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId);
      addPartBox(group, t, legH, D - 40, pedX + pedW / 2 - t / 2, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId);
      addPartBox(group, pedW - t * 2, t, D - 40, pedX, t / 2 + 40, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId);
      const stackH = Math.min(legH - 50, mod.drawerCount * 165);
      const eachH = stackH / mod.drawerCount;
      for (let i = 0; i < mod.drawerCount; i++) {
        const dy = legH - eachH / 2 - i * eachH - 4;
        addPartBox(group, pedW - 6, eachH - 4, 18, pedX, dy, D / 2 - 22, frontMat, 'front', renderMode, mod.frontMaterialId);
        addBarHandle(group, pedX, dy, D / 2 - 13, 120, false, chromeMat, renderMode);
      }
    } else {
      addPartBox(group, t, legH, D - 40, W / 2 - t / 2 - 10, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    }
    addPartBox(group, W - 40, Math.min(340, legH * 0.5), t, 0, H - topThick - 170, -D / 2 + 40, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    return group;
  }

  // 2b. L-Shaped Corner Base Cabinet
  if (mod.kind === 'corner-cabinet') {
    const plinthH = mod.hasPlinth ? 100 : 0;
    const topThick = mod.hasCountertop ? 38 : 0;
    const carcassH = Math.max(120, H - plinthH - topThick);
    const wingD = Math.min(580, Math.round(D * 0.64));
    const wingW = Math.min(580, Math.round(W * 0.64));
    const baseY = plinthH;

    if (mod.hasPlinth) {
      addPartBox(group, W - 4, plinthH, wingD - 45, 0, plinthH / 2, -D / 2 + (wingD - 45) / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId);
      addPartBox(
        group,
        wingW - 45,
        plinthH,
        D - wingD + 45,
        -W / 2 + (wingW - 45) / 2,
        plinthH / 2,
        D / 2 - (D - wingD + 45) / 2,
        bodyMat,
        'body',
        renderMode,
        mod.bodyMaterialId,
      );
    }

    addPartBox(group, t, carcassH, wingD, W / 2 - t / 2, baseY + carcassH / 2, -D / 2 + wingD / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, t, carcassH, D, -W / 2 + t / 2, baseY + carcassH / 2, 0, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, W - t * 2, t, wingD, 0, baseY + t / 2, -D / 2 + wingD / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, wingW - t, t, D - wingD, -W / 2 + (wingW + t) / 2, baseY + t / 2, D / 2 - (D - wingD) / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, wingW - t, carcassH, t, -W / 2 + (wingW + t) / 2, baseY + carcassH / 2, D / 2 - t / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, W - 8, carcassH - 8, 4, 0, baseY + carcassH / 2, -D / 2 + 2, hdfMat, 'body', renderMode, 'hdf', false);
    addPartBox(group, 4, carcassH - 8, D - 8, -W / 2 + 2, baseY + carcassH / 2, 0, hdfMat, 'body', renderMode, 'hdf', false);

    if (mod.shelfCount > 0) {
      addPartBox(group, W - t * 2, t, wingD - 24, 0, baseY + carcassH * 0.5, -D / 2 + wingD / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    }

    const doorW1 = Math.max(140, W - wingW - 6);
    const doorZ1 = -D / 2 + wingD + 9;
    addPartBox(group, doorW1, carcassH - 4, 18, W / 2 - doorW1 / 2 - 2, baseY + carcassH / 2, doorZ1, frontMat, 'front', renderMode, mod.frontMaterialId);
    addBarHandle(group, W / 2 - doorW1 + 32, baseY + carcassH - 95, doorZ1 + 9, 140, true, chromeMat, renderMode);

    const doorW2 = Math.max(140, D - wingD - 6);
    const doorX2 = -W / 2 + wingW + 9;
    addPartBox(group, 18, carcassH - 4, doorW2, doorX2, baseY + carcassH / 2, D / 2 - doorW2 / 2 - 2, frontMat, 'front', renderMode, mod.frontMaterialId);

    if (mod.hasCountertop) {
      const topY = H - topThick / 2;
      const topWing = Math.min(600, Math.round(D * 0.66));
      addPartBox(group, W, topThick, topWing, 0, topY, -D / 2 + topWing / 2, topMat, 'top', renderMode, mod.topMaterialId);
      addPartBox(
        group,
        topWing,
        topThick,
        D - topWing,
        -W / 2 + topWing / 2,
        topY,
        D / 2 - (D - topWing) / 2,
        topMat,
        'top',
        renderMode,
        mod.topMaterialId,
      );
    }

    return group;
  }

  // 3. Standard Cabinet / Wardrobe / Kitchen
  const plinthH = mod.hasPlinth ? 100 : 0;
  const topThick = mod.hasCountertop ? 38 : 0;
  const carcassH = Math.max(120, H - plinthH - topThick);
  const carcassD = mod.hasCountertop
    ? Math.max(200, D - 35)
    : D - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
  const carcassCenterZ = mod.hasCountertop ? -12 : -9;
  const carcassBaseY = plinthH;

  if (mod.hasPlinth) {
    const plinthD = Math.max(120, carcassD - 55);
    addPartBox(group, W - 4, plinthH, plinthD, 0, plinthH / 2, carcassCenterZ - 20, bodyMat, 'body', renderMode, mod.bodyMaterialId, true);
    if (renderMode !== 'wireframe') {
      const legGeo = new THREE.CylinderGeometry(0.02, 0.02, plinthH * MM_TO_M, 12);
      const lx = (W / 2 - 45) * MM_TO_M;
      const lzFront = (carcassCenterZ + carcassD / 2 - 45) * MM_TO_M;
      const lzBack = (carcassCenterZ - carcassD / 2 + 45) * MM_TO_M;
      for (const [fx, fz] of [
        [-lx, lzFront],
        [lx, lzFront],
        [-lx, lzBack],
        [lx, lzBack],
      ]) {
        const leg = new THREE.Mesh(legGeo, resolveMaterialForMode(darkSteelMat, renderMode, 'darksteel'));
        leg.position.set(fx, (plinthH / 2) * MM_TO_M, fz);
        leg.userData.partRole = 'hardware';
        group.add(leg);
      }
    }
  }

  addPartBox(group, t, carcassH, carcassD, -W / 2 + t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId);
  addPartBox(group, t, carcassH, carcassD, W / 2 - t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId);

  const innerW = Math.max(80, W - t * 2);
  addPartBox(group, innerW, t, carcassD, 0, carcassBaseY + t / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId);

  if (mod.hasCountertop) {
    addPartBox(group, innerW, t, 90, 0, carcassBaseY + carcassH - t / 2, carcassCenterZ + carcassD / 2 - 45, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    addPartBox(group, innerW, t, 90, 0, carcassBaseY + carcassH - t / 2, carcassCenterZ - carcassD / 2 + 45, bodyMat, 'body', renderMode, mod.bodyMaterialId);
  } else {
    addPartBox(group, innerW, t, carcassD, 0, carcassBaseY + carcassH - t / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId);
  }

  addPartBox(
    group,
    Math.max(80, W - 8),
    Math.max(80, carcassH - 8),
    4,
    0,
    carcassBaseY + carcassH / 2,
    carcassCenterZ - carcassD / 2 + 2,
    hdfMat,
    'body',
    renderMode,
    'hdf',
    false,
  );

  const hasDivider = mod.kind === 'wardrobe-sliding' || W >= 1200;
  if (hasDivider) {
    addPartBox(
      group,
      t,
      carcassH - t * 2,
      carcassD - 60,
      0,
      carcassBaseY + carcassH / 2,
      carcassCenterZ - 15,
      bodyMat,
      'body',
      renderMode,
      mod.bodyMaterialId,
    );
  }

  if (mod.shelfCount > 0) {
    const shelfW = hasDivider ? innerW / 2 - t / 2 : innerW;
    const shelfX = hasDivider ? -innerW / 4 - t / 4 : 0;
    const shelfD = Math.max(100, carcassD - 36);
    const usableH = carcassH - t * 2;
    for (let s = 1; s <= mod.shelfCount; s++) {
      const sy = carcassBaseY + t + (usableH / (mod.shelfCount + 1)) * s;
      addPartBox(group, shelfW, t, shelfD, shelfX, sy, carcassCenterZ - 8, bodyMat, 'body', renderMode, mod.bodyMaterialId);
    }
  }

  if (mod.hasRod && renderMode !== 'wireframe') {
    const rodW = hasDivider ? innerW / 2 - t : innerW - 12;
    const rodX = hasDivider ? innerW / 4 + t / 4 : 0;
    const rodY = carcassBaseY + carcassH - 180;
    const rodGeo = new THREE.CylinderGeometry(0.013, 0.013, rodW * MM_TO_M, 14);
    rodGeo.rotateZ(Math.PI / 2);
    const rodMesh = new THREE.Mesh(
      rodGeo,
      resolveMaterialForMode(chromeMat, renderMode, 'chrome_hw'),
    );
    rodMesh.position.set(rodX * MM_TO_M, rodY * MM_TO_M, carcassCenterZ * MM_TO_M);
    rodMesh.userData.partRole = 'hardware';
    rodMesh.castShadow = true;
    group.add(rodMesh);
  }

  const frontZ = carcassCenterZ + carcassD / 2 + 10;

  if (mod.hasOven) {
    const ovenH = Math.min(595, carcassH - 150);
    const ovenY = carcassBaseY + carcassH - ovenH / 2 - 4;
    addPartBox(group, W - 8, ovenH - 8, 22, 0, ovenY, frontZ, ovenGlassMat, 'hardware', renderMode, 'ovenglass', true);
    addPartBox(group, W - 12, 92, 24, 0, ovenY + ovenH / 2 - 52, frontZ + 2, aluMat, 'hardware', renderMode, 'alu', false);
    if (renderMode !== 'wireframe') {
      const knobGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.016, 14);
      knobGeo.rotateX(Math.PI / 2);
      for (const kx of [-W * 0.28, W * 0.28]) {
        const knob = new THREE.Mesh(
          knobGeo,
          resolveMaterialForMode(chromeMat, renderMode, 'chrome_hw'),
        );
        knob.position.set(kx * MM_TO_M, (ovenY + ovenH / 2 - 52) * MM_TO_M, (frontZ + 16) * MM_TO_M);
        knob.userData.partRole = 'hardware';
        group.add(knob);
      }
    }
    addBarHandle(group, 0, ovenY + ovenH / 2 - 126, frontZ + 2, W - 90, false, chromeMat, renderMode);
  }

  if (mod.drawerCount > 0) {
    const drawerAreaH = mod.hasOven ? carcassH - 600 : carcassH;
    const gap = 3;
    const eachH = (drawerAreaH - gap * (mod.drawerCount + 1)) / mod.drawerCount;
    const drW = mod.kind === 'wardrobe-sliding' ? innerW / 2 - 12 : W - 4;
    const drX = mod.kind === 'wardrobe-sliding' ? -innerW / 4 : 0;
    const drZ = mod.kind === 'wardrobe-sliding' ? carcassCenterZ + carcassD / 2 - 55 : frontZ;
    for (let i = 0; i < mod.drawerCount; i++) {
      const cy = carcassBaseY + gap + eachH / 2 + i * (eachH + gap);
      addPartBox(group, drW, eachH, 18, drX, cy, drZ, frontMat, 'front', renderMode, mod.frontMaterialId, true);
      if (mod.kind !== 'wardrobe-sliding') {
        addBarHandle(group, drX, cy, drZ + 9, Math.min(180, drW * 0.35), false, chromeMat, renderMode);
      }
    }
  }

  if (mod.doorCount > 0 && !mod.hasOven) {
    const gap = 3;
    const doorW = (W - gap * (mod.doorCount + 1)) / mod.doorCount;
    const doorH = carcassH - 4;
    const doorY = carcassBaseY + carcassH / 2;

    for (let i = 0; i < mod.doorCount; i++) {
      const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
      const isSliding = mod.kind === 'wardrobe-sliding';
      const dz = isSliding ? frontZ + (i % 2 === 0 ? 0 : 18) : frontZ;

      if (mod.kind === 'wall-glass') {
        const frame = 54;
        addPartBox(group, frame, doorH, 18, dx - doorW / 2 + frame / 2, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId);
        addPartBox(group, frame, doorH, 18, dx + doorW / 2 - frame / 2, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId);
        addPartBox(group, doorW - frame * 2, frame, 18, dx, doorY + doorH / 2 - frame / 2, dz, frontMat, 'front', renderMode, mod.frontMaterialId);
        addPartBox(group, doorW - frame * 2, frame, 18, dx, doorY - doorH / 2 + frame / 2, dz, frontMat, 'front', renderMode, mod.frontMaterialId);
        addPartBox(group, doorW - frame * 2, doorH - frame * 2, 4, dx, doorY, dz, glassMat, 'front', renderMode, 'glass', false);
      } else {
        addPartBox(group, doorW, doorH, 18, dx, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true);
      }

      if (isSliding) {
        addPartBox(group, 22, doorH, 22, dx - doorW / 2 + 11, doorY, dz + 1, aluMat, 'hardware', renderMode, 'alu', false);
        addPartBox(group, 22, doorH, 22, dx + doorW / 2 - 11, doorY, dz + 1, aluMat, 'hardware', renderMode, 'alu', false);
      } else {
        const handleAtBottom = mod.y > 900;
        const handleY = handleAtBottom
          ? carcassBaseY + 95
          : doorH > 1200
            ? doorY
            : carcassBaseY + doorH - 95;
        const handleX =
          mod.doorCount === 1
            ? dx + doorW / 2 - 36
            : i % 2 === 0
              ? dx + doorW / 2 - 32
              : dx - doorW / 2 + 32;
        addBarHandle(group, handleX, handleY, dz + 9, Math.min(160, doorH * 0.25), true, chromeMat, renderMode);
      }
    }
  }

  if (mod.hasCountertop) {
    const topY = H - topThick / 2;
    addPartBox(group, W, topThick, D, 0, topY, 0, topMat, 'top', renderMode, mod.topMaterialId, true);
    addPartBox(group, W, 32, 16, 0, H + 16, -D / 2 + 8, topMat, 'top', renderMode, mod.topMaterialId, true);
  }

  if (mod.hasSink) {
    const sinkW = Math.min(540, W * 0.68);
    const sinkD = Math.min(440, D * 0.72);
    addPartBox(group, sinkW, 6, sinkD, 0, H + 3, 20, sinkSteelMat, 'hardware', renderMode, 'sink', true);
    addPartBox(group, sinkW - 44, 8, sinkD - 52, 0, H + 4, 24, darkSteelMat, 'hardware', renderMode, 'darksteel', false);
    if (renderMode !== 'wireframe') {
      const tapBaseGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.04, 14);
      const tapBase = new THREE.Mesh(
        tapBaseGeo,
        resolveMaterialForMode(chromeMat, renderMode, 'chrome_hw'),
      );
      tapBase.position.set(0, (H + 22) * MM_TO_M, (-sinkD / 2 + 35) * MM_TO_M);
      tapBase.userData.partRole = 'hardware';
      group.add(tapBase);

      const spoutCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, (H + 35) * MM_TO_M, (-sinkD / 2 + 35) * MM_TO_M),
        new THREE.Vector3(0, (H + 220) * MM_TO_M, (-sinkD / 2 + 35) * MM_TO_M),
        new THREE.Vector3(0, (H + 270) * MM_TO_M, (-sinkD / 2 + 100) * MM_TO_M),
        new THREE.Vector3(0, (H + 195) * MM_TO_M, (-sinkD / 2 + 145) * MM_TO_M),
      ]);
      const spoutGeo = new THREE.TubeGeometry(spoutCurve, 18, 0.009, 10, false);
      const spout = new THREE.Mesh(
        spoutGeo,
        resolveMaterialForMode(chromeMat, renderMode, 'chrome_hw'),
      );
      spout.userData.partRole = 'hardware';
      spout.castShadow = true;
      group.add(spout);
    }
  }

  return group;
}

/**
 * Builds procedural 3D architectural elements (doors, windows, radiators, pipes, vents, outlets, columns).
 */
export function buildRoomFeatureGroup(
  feat: RoomFeature,
  renderMode: RenderMode = 'textured',
): THREE.Group {
  const group = new THREE.Group();
  group.name = `feature_${feat.id}`;
  group.userData.featureId = feat.id;
  group.userData.entityType = 'feature';

  const whiteMat = getSharedAccentMaterial('hdf');
  const chromeMat = getSharedAccentMaterial('chrome');
  const aluMat = getSharedAccentMaterial('aluminum');
  const darkMat = getSharedAccentMaterial('dark-steel');
  const glassMat = getFurnitureMaterial('glass-tinted', 1);

  const W = feat.w;
  const H = feat.h;
  const D = feat.d;

  if (feat.kind === 'window') {
    const frame = 64;
    // Outer window frame
    addPartBox(group, frame, H, D * 0.7, -W / 2 + frame / 2, H / 2, 0, whiteMat, 'body', renderMode, 'wframe');
    addPartBox(group, frame, H, D * 0.7, W / 2 - frame / 2, H / 2, 0, whiteMat, 'body', renderMode, 'wframe');
    addPartBox(group, W - frame * 2, frame, D * 0.7, 0, H - frame / 2, 0, whiteMat, 'body', renderMode, 'wframe');
    addPartBox(group, W - frame * 2, frame, D * 0.7, 0, frame / 2, 0, whiteMat, 'body', renderMode, 'wframe');
    if (W >= 1000) {
      addPartBox(group, 52, H - frame * 2, D * 0.65, 0, H / 2, 0, whiteMat, 'body', renderMode, 'wframe');
    }
    // Glass pane
    addPartBox(group, W - frame * 2, H - frame * 2, 12, 0, H / 2, 0, glassMat, 'front', renderMode, 'wglass', false);
    // Window sill projecting forward
    addPartBox(group, W + 80, 34, D + 90, 0, 17, 35, whiteMat, 'top', renderMode, 'wsill');
    return group;
  }

  if (feat.kind === 'door') {
    const casing = 75;
    // Left, right, top door casing
    addPartBox(group, casing, H, D, -W / 2 + casing / 2, H / 2, 0, whiteMat, 'body', renderMode, 'dcasing');
    addPartBox(group, casing, H, D, W / 2 - casing / 2, H / 2, 0, whiteMat, 'body', renderMode, 'dcasing');
    addPartBox(group, W, casing, D, 0, H - casing / 2, 0, whiteMat, 'body', renderMode, 'dcasing');
    // Door leaf
    addPartBox(group, W - casing * 1.4, H - casing, 42, 0, (H - casing) / 2, 0, whiteMat, 'front', renderMode, 'dleaf');
    // Lever handle
    addPartBox(group, 125, 22, 54, W / 2 - casing - 85, 980, D / 2 - 5, chromeMat, 'hardware', renderMode, 'chrome', false);
    return group;
  }

  if (feat.kind === 'radiator') {
    const count = Math.max(4, Math.min(14, Math.round(W / 75)));
    const secW = (W - 40) / count;
    for (let i = 0; i < count; i++) {
      const rx = -W / 2 + 20 + secW / 2 + i * secW;
      addPartBox(group, secW * 0.72, H, D * 0.85, rx, H / 2, 5, whiteMat, 'body', renderMode, 'rad');
    }
    // Horizontal collector pipes & valve
    addPartBox(group, W, 32, 32, 0, H - 35, 5, aluMat, 'hardware', renderMode, 'alu', false);
    addPartBox(group, W, 32, 32, 0, 35, 5, aluMat, 'hardware', renderMode, 'alu', false);
    addPartBox(group, 36, 36, 40, W / 2 - 10, H - 35, 10, chromeMat, 'hardware', renderMode, 'chrome', false);
    return group;
  }

  if (feat.kind === 'pipe') {
    const p1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, H * MM_TO_M, 14),
      resolveMaterialForMode(aluMat, renderMode, 'pipe1'),
    );
    p1.position.set(-0.032, (H / 2) * MM_TO_M, 0);
    p1.userData.partRole = 'body';
    const p2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, H * MM_TO_M, 14),
      resolveMaterialForMode(whiteMat, renderMode, 'pipe2'),
    );
    p2.position.set(0.028, (H / 2) * MM_TO_M, 0);
    p2.userData.partRole = 'body';
    group.add(p1, p2);
    // Wall clamp brackets
    addPartBox(group, W, 24, D * 0.8, 0, H * 0.25, -10, darkMat, 'hardware', renderMode, 'dark', false);
    addPartBox(group, W, 24, D * 0.8, 0, H * 0.75, -10, darkMat, 'hardware', renderMode, 'dark', false);
    return group;
  }

  if (feat.kind === 'vent') {
    addPartBox(group, W, H, D, 0, H / 2, 0, whiteMat, 'body', renderMode, 'vent');
    // Ventilation grille near top
    addPartBox(group, Math.min(260, W * 0.6), 160, 12, 0, H - 320, D / 2 + 4, aluMat, 'front', renderMode, 'alu', true);
    return group;
  }

  if (feat.kind === 'outlet') {
    addPartBox(group, W, H, D, 0, H / 2, 0, whiteMat, 'body', renderMode, 'outlet');
    const sockets = Math.max(1, Math.min(4, Math.round(W / 72)));
    for (let i = 0; i < sockets; i++) {
      const sx = -((sockets - 1) * 65) / 2 + i * 65;
      addPartBox(group, 46, 46, 8, sx, H / 2, D / 2 + 2, darkMat, 'front', renderMode, 'dark', false);
    }
    return group;
  }

  // Column / architectural protrusion
  addPartBox(group, W, H, D, 0, H / 2, 0, whiteMat, 'body', renderMode, 'col');
  return group;
}

/**
 * Creates a PRO100-style blue bounding box wireframe with 8 corner handles
 * (or red warning frame when colliding).
 */
export function buildSelectionGizmo(
  wMm: number,
  hMm: number,
  dMm: number,
  isColliding: boolean,
  accentHex?: number,
): THREE.Group {
  const gizmo = new THREE.Group();
  const w = wMm * MM_TO_M;
  const h = hMm * MM_TO_M;
  const d = dMm * MM_TO_M;

  const color = isColliding ? 0xdc2626 : (accentHex ?? 0x2563eb);
  const boxGeo = new THREE.BoxGeometry(w + 0.012, h + 0.012, d + 0.012);
  const edges = new THREE.EdgesGeometry(boxGeo);
  const lineMat = new THREE.LineBasicMaterial({
    color,
    depthTest: true,
  });
  const wire = new THREE.LineSegments(edges, lineMat);
  wire.raycast = noopRaycast;
  wire.position.set(0, h / 2, 0);
  gizmo.add(wire);

  const handleGeo = new THREE.BoxGeometry(0.026, 0.026, 0.026);
  const handleMat = new THREE.MeshBasicMaterial({ color });
  const hx = w / 2 + 0.006;
  const hz = d / 2 + 0.006;
  const hyVals = [0.004, h + 0.004];

  for (const sy of hyVals) {
    for (const sx of [-hx, hx]) {
      for (const sz of [-hz, hz]) {
        const handle = new THREE.Mesh(handleGeo, handleMat);
        handle.raycast = noopRaycast;
        handle.position.set(sx, sy, sz);
        gizmo.add(handle);
      }
    }
  }

  return gizmo;
}
