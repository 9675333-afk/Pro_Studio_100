import * as THREE from 'three';
import { RenderMode, RoomFeature, SceneModule } from '../types/furniture';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { getEffectivePhotoSheetMeta } from '../utils/photoSheetStore';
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

const wireframeVisibleEdgeMat = patchMaterialForSection(
  new THREE.LineBasicMaterial({
    color: 0x0f172a,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
  }),
);

const wireframeHiddenEdgeMat = patchMaterialForSection(
  new THREE.LineBasicMaterial({
    color: 0x475569,
    transparent: true,
    opacity: 0.2,
    depthTest: true,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
  }),
);

const hiddenLineWhiteMat = patchMaterialForSection(
  new THREE.MeshStandardMaterial({
    color: 0xeef0f3,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  }),
);

const wireframeDepthMat = patchMaterialForSection(
  new THREE.MeshBasicMaterial({
    color: 0xeef1f6,
    colorWrite: false,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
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

const TEXTURE_TILE_MM = 800;

export interface SheetCutConfig {
  seed: number;
  sheetWidthMm: number;
  sheetLengthMm: number;
}

function hashCutString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hashFloat01(seed: number): number {
  let x = (seed ^ 0x6d2b79f5) >>> 0;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

function makePartSheetCut(
  parent: THREE.Group,
  role: PartRole,
  matKey: string,
): SheetCutConfig | undefined {
  if (role === 'hardware' || !parent.userData?.moduleId) return undefined;
  const seq = ((parent.userData.__cutSeq as number | undefined) ?? 0) + 1;
  parent.userData.__cutSeq = seq;
  const meta = getEffectivePhotoSheetMeta(matKey);
  return {
    seed: hashCutString(`${parent.userData.moduleId}:${seq}:${role}:${matKey}`),
    sheetWidthMm: meta?.sheetWidthMm ?? 2070,
    sheetLengthMm: meta?.sheetLengthMm ?? 2800,
  };
}

export function applyLongestEdgeBoxUV(
  geo: THREE.BoxGeometry,
  wMm: number,
  hMm: number,
  dMm: number,
  cut?: SheetCutConfig,
): THREE.BoxGeometry {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return geo;

  const w = Math.max(2, wMm);
  const h = Math.max(2, hMm);
  const d = Math.max(2, dMm);
  const invTile = 1 / TEXTURE_TILE_MM;

  const sheetW = cut?.sheetWidthMm ?? 2070;
  const sheetL = cut?.sheetLengthMm ?? 2800;
  const uRand = cut ? hashFloat01(cut.seed) : 0;
  const vRand = cut ? hashFloat01(cut.seed ^ 0x9e3779b9) : 0;

  const xCross = d > h ? h : d;
  const xAlong = d > h ? d : h;
  const yCross = w >= d ? d : w;
  const yAlong = w >= d ? w : d;
  const zCross = w > h ? h : w;
  const zAlong = w > h ? w : h;

  const oxX = cut && xCross < sheetW ? uRand * (sheetW - xCross) : 0;
  const oyX = cut && xAlong < sheetL ? vRand * (sheetL - xAlong) : 0;
  const oxY = cut && yCross < sheetW ? uRand * (sheetW - yCross) : 0;
  const oyY = cut && yAlong < sheetL ? vRand * (sheetL - yAlong) : 0;
  const oxZ = cut && zCross < sheetW ? uRand * (sheetW - zCross) : 0;
  const oyZ = cut && zAlong < sheetL ? vRand * (sheetL - zAlong) : 0;

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) * 1000;
    const py = pos.getY(i) * 1000;
    const pz = pos.getZ(i) * 1000;
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));

    let u = 0;
    let v = 0;

    if (nx > 0.5) {
      const az = pz + d * 0.5;
      const ay = py + h * 0.5;
      if (d > h) {
        u = (ay + oxX) * invTile;
        v = (az + oyX) * invTile;
      } else {
        u = (az + oxX) * invTile;
        v = (ay + oyX) * invTile;
      }
    } else if (ny > 0.5) {
      const ax = px + w * 0.5;
      const az = pz + d * 0.5;
      if (w >= d) {
        u = (az + oxY) * invTile;
        v = (ax + oyY) * invTile;
      } else {
        u = (ax + oxY) * invTile;
        v = (az + oyY) * invTile;
      }
    } else {
      const ax = px + w * 0.5;
      const ay = py + h * 0.5;
      if (w > h) {
        u = (ay + oxZ) * invTile;
        v = (ax + oyZ) * invTile;
      } else {
        u = (ax + oxZ) * invTile;
        v = (ay + oyZ) * invTile;
      }
    }

    uv.setXY(i, u, v);
  }

  uv.needsUpdate = true;
  if (geo.index) {
    geo.computeTangents();
  }
  return geo;
}

export interface PanelEdgeBevelsMm {
  posX?: number;
  negX?: number;
  posY?: number;
  negY?: number;
  posZ?: number;
  negZ?: number;
}

const BEVEL_SEGMENTS = 3;
const BEVEL_CORNER_SEGMENTS = 2;

function createBeveledBoxGeometry(
  wM: number,
  hM: number,
  dM: number,
  bevelsMm: PanelEdgeBevelsMm,
  cut?: SheetCutConfig,
): THREE.BufferGeometry {
  const wMm = Math.max(2, wM * 1000);
  const hMm = Math.max(2, hM * 1000);
  const dMm = Math.max(2, dM * 1000);

  // Orient plate so thickness is always along canonical T (smallest dimension)
  type ThickAxis = 'x' | 'y' | 'z';
  let thickAxis: ThickAxis = 'z';
  if (wM <= dM && wM <= hM) thickAxis = 'x';
  else if (hM < wM && hM < dM) thickAxis = 'y';

  const uHalf = thickAxis === 'x' ? dM * 0.5 : wM * 0.5;
  const vHalf = thickAxis === 'y' ? dM * 0.5 : hM * 0.5;
  const tHalf = (thickAxis === 'x' ? wM : thickAxis === 'y' ? hM : dM) * 0.5;

  const rawR_L = thickAxis === 'x' ? bevelsMm.posZ : bevelsMm.negX;
  const rawR_R = thickAxis === 'x' ? bevelsMm.negZ : bevelsMm.posX;
  const rawR_B = thickAxis === 'y' ? bevelsMm.posZ : bevelsMm.negY;
  const rawR_T = thickAxis === 'y' ? bevelsMm.negZ : bevelsMm.posY;

  const maxR = Math.max(0, Math.min(tHalf * 0.45, uHalf * 0.35, vHalf * 0.35));
  const normR = (mm?: number): number => {
    const m = (mm ?? 0) * MM_TO_M;
    return m >= 0.0001 ? Math.min(m, maxR) : 0;
  };

  const rL = normR(rawR_L);
  const rR = normR(rawR_R);
  const rB = normR(rawR_B);
  const rT = normR(rawR_T);

  if (rL === 0 && rR === 0 && rB === 0 && rT === 0) {
    return applyLongestEdgeBoxUV(new THREE.BoxGeometry(wM, hM, dM), wMm, hMm, dMm, cut);
  }

  const uMin = -uHalf + rL;
  const uMax = uHalf - rR;
  const vMin = -vHalf + rB;
  const vMax = vHalf - rT;

  const invTile = 1 / TEXTURE_TILE_MM;
  const sheetW = cut?.sheetWidthMm ?? 2070;
  const sheetL = cut?.sheetLengthMm ?? 2800;
  const uRand = cut ? hashFloat01(cut.seed) : 0;
  const vRand = cut ? hashFloat01(cut.seed ^ 0x9e3779b9) : 0;

  const xCross = dMm > hMm ? hMm : dMm;
  const xAlong = dMm > hMm ? dMm : hMm;
  const yCross = wMm >= dMm ? dMm : wMm;
  const yAlong = wMm >= dMm ? wMm : dMm;
  const zCross = wMm > hMm ? hMm : wMm;
  const zAlong = wMm > hMm ? wMm : hMm;

  const oxX = cut && xCross < sheetW ? uRand * (sheetW - xCross) : 0;
  const oyX = cut && xAlong < sheetL ? vRand * (sheetL - xAlong) : 0;
  const oxY = cut && yCross < sheetW ? uRand * (sheetW - yCross) : 0;
  const oyY = cut && yAlong < sheetL ? vRand * (sheetL - yAlong) : 0;
  const oxZ = cut && zCross < sheetW ? uRand * (sheetW - zCross) : 0;
  const oyZ = cut && zAlong < sheetL ? vRand * (sheetL - zAlong) : 0;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  type UvPlane = 'broad' | 'edgeX' | 'edgeY' | 'edgeZ';

  const toWorldVec = (u: number, v: number, t: number): [number, number, number] => {
    if (thickAxis === 'x') return [t, v, -u];
    if (thickAxis === 'y') return [u, t, -v];
    return [u, v, t];
  };

  const addVertex = (
    u: number,
    v: number,
    t: number,
    nu: number,
    nv: number,
    nt: number,
    uvPlane: UvPlane,
    arcDuM = 0,
    arcDvM = 0,
  ): number => {
    const [px, py, pz] = toWorldVec(u, v, t);
    const [nx, ny, nz] = toWorldVec(nu, nv, nt);
    const lenN = Math.hypot(nx, ny, nz) || 1;
    positions.push(px, py, pz);
    normals.push(nx / lenN, ny / lenN, nz / lenN);

    const [axArc, ayArc, azArc] = toWorldVec(arcDuM, arcDvM, 0);
    const pxMm = (px + axArc) * 1000;
    const pyMm = (py + ayArc) * 1000;
    const pzMm = (pz + azArc) * 1000;

    let uvProj: 'x' | 'y' | 'z' = thickAxis;
    if (uvPlane === 'edgeX') uvProj = 'x';
    else if (uvPlane === 'edgeY') uvProj = 'y';
    else if (uvPlane === 'edgeZ') uvProj = 'z';

    let uvU = 0;
    let uvV = 0;
    if (uvProj === 'x') {
      const az = pzMm + dMm * 0.5;
      const ay = pyMm + hMm * 0.5;
      if (dMm > hMm) {
        uvU = (ay + oxX) * invTile;
        uvV = (az + oyX) * invTile;
      } else {
        uvU = (az + oxX) * invTile;
        uvV = (ay + oyX) * invTile;
      }
    } else if (uvProj === 'y') {
      const ax = pxMm + wMm * 0.5;
      const az = pzMm + dMm * 0.5;
      if (wMm >= dMm) {
        uvU = (az + oxY) * invTile;
        uvV = (ax + oyY) * invTile;
      } else {
        uvU = (ax + oxY) * invTile;
        uvV = (az + oyY) * invTile;
      }
    } else {
      const ax = pxMm + wMm * 0.5;
      const ay = pyMm + hMm * 0.5;
      if (wMm > hMm) {
        uvU = (ay + oxZ) * invTile;
        uvV = (ax + oyZ) * invTile;
      } else {
        uvU = (ax + oxZ) * invTile;
        uvV = (ay + oyZ) * invTile;
      }
    }
    uvs.push(uvU, uvV);
    return positions.length / 3 - 1;
  };

  const addTri = (a: number, b: number, c: number) => {
    indices.push(a, b, c);
  };

  const addQuad = (a: number, b: number, c: number, d: number) => {
    indices.push(a, b, c, a, c, d);
  };

  const edgePlaneForDir = (eU: number, eV: number): UvPlane => {
    const [wx, wy] = toWorldVec(eU, eV, 0);
    if (Math.abs(wx) > 0.5) return 'edgeX';
    if (Math.abs(wy) > 0.5) return 'edgeY';
    return 'edgeZ';
  };

  // 1. Broad flat faces (+T and -T)
  const ft0 = addVertex(uMin, vMin, tHalf, 0, 0, 1, 'broad');
  const ft1 = addVertex(uMax, vMin, tHalf, 0, 0, 1, 'broad');
  const ft2 = addVertex(uMax, vMax, tHalf, 0, 0, 1, 'broad');
  const ft3 = addVertex(uMin, vMax, tHalf, 0, 0, 1, 'broad');
  addQuad(ft0, ft1, ft2, ft3);

  const fb0 = addVertex(uMin, vMax, -tHalf, 0, 0, -1, 'broad');
  const fb1 = addVertex(uMax, vMax, -tHalf, 0, 0, -1, 'broad');
  const fb2 = addVertex(uMax, vMin, -tHalf, 0, 0, -1, 'broad');
  const fb3 = addVertex(uMin, vMin, -tHalf, 0, 0, -1, 'broad');
  addQuad(fb0, fb1, fb2, fb3);

  // 2. Straight edge strips along Top, Right, Bottom, Left
  interface EdgeSpec {
    eU: number;
    eV: number;
    tU: number; // along-edge tangent (tVec = (+eV, -eU))
    tV: number;
    baseU: number;
    baseV: number;
    s0: number;
    s1: number;
    r: number;
    uvEdge: UvPlane;
  }

  const edges: EdgeSpec[] = [
    {
      eU: 0,
      eV: 1,
      tU: 1,
      tV: 0,
      baseU: 0,
      baseV: vMax,
      s0: uMin,
      s1: uMax,
      r: rT,
      uvEdge: edgePlaneForDir(0, 1),
    },
    {
      eU: 1,
      eV: 0,
      tU: 0,
      tV: -1,
      baseU: uMax,
      baseV: 0,
      s0: -vMax,
      s1: -vMin,
      r: rR,
      uvEdge: edgePlaneForDir(1, 0),
    },
    {
      eU: 0,
      eV: -1,
      tU: -1,
      tV: 0,
      baseU: 0,
      baseV: vMin,
      s0: -uMax,
      s1: -uMin,
      r: rB,
      uvEdge: edgePlaneForDir(0, -1),
    },
    {
      eU: -1,
      eV: 0,
      tU: 0,
      tV: 1,
      baseU: uMin,
      baseV: 0,
      s0: vMin,
      s1: vMax,
      r: rL,
      uvEdge: edgePlaneForDir(-1, 0),
    },
  ];

  const S = BEVEL_SEGMENTS;
  const K = BEVEL_CORNER_SEGMENTS;

  for (const edge of edges) {
    if (edge.s1 - edge.s0 <= 1e-6) continue;
    const p0u = edge.baseU + edge.tU * edge.s0;
    const p0v = edge.baseV + edge.tV * edge.s0;
    const p1u = edge.baseU + edge.tU * edge.s1;
    const p1v = edge.baseV + edge.tV * edge.s1;

    if (edge.r > 0) {
      // +T bevel strip (i = 0..S)
      let prev0 = -1;
      let prev1 = -1;
      for (let i = 0; i <= S; i++) {
        const theta = (i / S) * (Math.PI * 0.5);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const dE = edge.r * sinT;
        const tVal = tHalf - edge.r * (1 - cosT);
        const arc = edge.r * (theta - sinT);
        const v0 = addVertex(
          p0u + edge.eU * dE,
          p0v + edge.eV * dE,
          tVal,
          edge.eU * sinT,
          edge.eV * sinT,
          cosT,
          'broad',
          edge.eU * arc,
          edge.eV * arc,
        );
        const v1 = addVertex(
          p1u + edge.eU * dE,
          p1v + edge.eV * dE,
          tVal,
          edge.eU * sinT,
          edge.eV * sinT,
          cosT,
          'broad',
          edge.eU * arc,
          edge.eV * arc,
        );
        if (i > 0) addQuad(prev0, prev1, v1, v0);
        prev0 = v0;
        prev1 = v1;
      }

      // Narrow flat edge wall (+T rim down to -T rim)
      const w0 = addVertex(
        p0u + edge.eU * edge.r,
        p0v + edge.eV * edge.r,
        tHalf - edge.r,
        edge.eU,
        edge.eV,
        0,
        edge.uvEdge,
      );
      const w1 = addVertex(
        p1u + edge.eU * edge.r,
        p1v + edge.eV * edge.r,
        tHalf - edge.r,
        edge.eU,
        edge.eV,
        0,
        edge.uvEdge,
      );
      const w2 = addVertex(
        p1u + edge.eU * edge.r,
        p1v + edge.eV * edge.r,
        -tHalf + edge.r,
        edge.eU,
        edge.eV,
        0,
        edge.uvEdge,
      );
      const w3 = addVertex(
        p0u + edge.eU * edge.r,
        p0v + edge.eV * edge.r,
        -tHalf + edge.r,
        edge.eU,
        edge.eV,
        0,
        edge.uvEdge,
      );
      addQuad(w0, w1, w2, w3);

      // -T bevel strip (i = S down to 0)
      let prevB0 = -1;
      let prevB1 = -1;
      for (let i = S; i >= 0; i--) {
        const theta = (i / S) * (Math.PI * 0.5);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const dE = edge.r * sinT;
        const tVal = -tHalf + edge.r * (1 - cosT);
        const arc = edge.r * (theta - sinT);
        const v0 = addVertex(
          p0u + edge.eU * dE,
          p0v + edge.eV * dE,
          tVal,
          edge.eU * sinT,
          edge.eV * sinT,
          -cosT,
          'broad',
          edge.eU * arc,
          edge.eV * arc,
        );
        const v1 = addVertex(
          p1u + edge.eU * dE,
          p1v + edge.eV * dE,
          tVal,
          edge.eU * sinT,
          edge.eV * sinT,
          -cosT,
          'broad',
          edge.eU * arc,
          edge.eV * arc,
        );
        if (i < S) addQuad(prevB0, prevB1, v1, v0);
        prevB0 = v0;
        prevB1 = v1;
      }
    } else {
      // Sharp outer wall (0 mm)
      const w0 = addVertex(p0u, p0v, tHalf, edge.eU, edge.eV, 0, edge.uvEdge);
      const w1 = addVertex(p1u, p1v, tHalf, edge.eU, edge.eV, 0, edge.uvEdge);
      const w2 = addVertex(p1u, p1v, -tHalf, edge.eU, edge.eV, 0, edge.uvEdge);
      const w3 = addVertex(p0u, p0v, -tHalf, edge.eU, edge.eV, 0, edge.uvEdge);
      addQuad(w0, w1, w2, w3);
    }
  }

  // 3. 4 corners: Top->Right, Right->Bottom, Bottom->Left, Left->Top (e1 x e2 = -T)
  interface CornerSpec {
    cU: number;
    cV: number;
    e1U: number;
    e1V: number;
    r1: number;
    e2U: number;
    e2V: number;
    r2: number;
  }

  const corners: CornerSpec[] = [
    { cU: uMax, cV: vMax, e1U: 0, e1V: 1, r1: rT, e2U: 1, e2V: 0, r2: rR },
    { cU: uMax, cV: vMin, e1U: 1, e1V: 0, r1: rR, e2U: 0, e2V: -1, r2: rB },
    { cU: uMin, cV: vMin, e1U: 0, e1V: -1, r1: rB, e2U: -1, e2V: 0, r2: rL },
    { cU: uMin, cV: vMax, e1U: -1, e1V: 0, r1: rL, e2U: 0, e2V: 1, r2: rT },
  ];

  for (const c of corners) {
    if (c.r1 === 0 && c.r2 === 0) continue;

    if (c.r1 > 0 && c.r2 === 0) {
      // Flat cap on E2 outer plane closing E1 bevel profile
      const uvE2 = edgePlaneForDir(c.e2U, c.e2V);
      const anchor = addVertex(c.cU, c.cV, 0, c.e2U, c.e2V, 0, uvE2);
      const ringPts: number[] = [];
      for (let i = 0; i <= S; i++) {
        const theta = (i / S) * (Math.PI * 0.5);
        const d1 = c.r1 * Math.sin(theta);
        const tVal = tHalf - c.r1 * (1 - Math.cos(theta));
        ringPts.push(
          addVertex(c.cU + c.e1U * d1, c.cV + c.e1V * d1, tVal, c.e2U, c.e2V, 0, uvE2),
        );
      }
      for (let i = S; i >= 0; i--) {
        const theta = (i / S) * (Math.PI * 0.5);
        const d1 = c.r1 * Math.sin(theta);
        const tVal = -tHalf + c.r1 * (1 - Math.cos(theta));
        ringPts.push(
          addVertex(c.cU + c.e1U * d1, c.cV + c.e1V * d1, tVal, c.e2U, c.e2V, 0, uvE2),
        );
      }
      for (let idx = 0; idx < ringPts.length - 1; idx++) {
        addTri(anchor, ringPts[idx + 1], ringPts[idx]);
      }
      continue;
    }

    if (c.r1 === 0 && c.r2 > 0) {
      // Flat cap on E1 outer plane closing E2 bevel profile
      const uvE1 = edgePlaneForDir(c.e1U, c.e1V);
      const anchor = addVertex(c.cU, c.cV, 0, c.e1U, c.e1V, 0, uvE1);
      const ringPts: number[] = [];
      for (let i = 0; i <= S; i++) {
        const theta = (i / S) * (Math.PI * 0.5);
        const d2 = c.r2 * Math.sin(theta);
        const tVal = tHalf - c.r2 * (1 - Math.cos(theta));
        ringPts.push(
          addVertex(c.cU + c.e2U * d2, c.cV + c.e2V * d2, tVal, c.e1U, c.e1V, 0, uvE1),
        );
      }
      for (let i = S; i >= 0; i--) {
        const theta = (i / S) * (Math.PI * 0.5);
        const d2 = c.r2 * Math.sin(theta);
        const tVal = -tHalf + c.r2 * (1 - Math.cos(theta));
        ringPts.push(
          addVertex(c.cU + c.e2U * d2, c.cV + c.e2V * d2, tVal, c.e1U, c.e1V, 0, uvE1),
        );
      }
      for (let idx = 0; idx < ringPts.length - 1; idx++) {
        addTri(anchor, ringPts[idx], ringPts[idx + 1]);
      }
      continue;
    }

    // Both r1 > 0 and r2 > 0: smooth ellipsoid bevel corner (+T, outer corner wall, -T)
    const topGrid: number[][] = [];
    const botGrid: number[][] = [];
    for (let i = 1; i <= S; i++) {
      const theta = (i / S) * (Math.PI * 0.5);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const topRow: number[] = [];
      const botRow: number[] = [];
      for (let j = 0; j <= K; j++) {
        const phi = (j / K) * (Math.PI * 0.5);
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        const d1 = c.r1 * sinT * cosP;
        const d2 = c.r2 * sinT * sinP;
        const rMix = c.r1 * cosP * cosP + c.r2 * sinP * sinP;
        const tVal = tHalf - rMix * (1 - cosT);
        const dirU = c.e1U * cosP + c.e2U * sinP;
        const dirV = c.e1V * cosP + c.e2V * sinP;
        const arc = rMix * (theta - sinT);

        topRow.push(
          addVertex(
            c.cU + c.e1U * d1 + c.e2U * d2,
            c.cV + c.e1V * d1 + c.e2V * d2,
            tVal,
            dirU * sinT,
            dirV * sinT,
            cosT,
            'broad',
            dirU * arc,
            dirV * arc,
          ),
        );
        botRow.push(
          addVertex(
            c.cU + c.e1U * d1 + c.e2U * d2,
            c.cV + c.e1V * d1 + c.e2V * d2,
            -tVal,
            dirU * sinT,
            dirV * sinT,
            -cosT,
            'broad',
            dirU * arc,
            dirV * arc,
          ),
        );
      }
      topGrid.push(topRow);
      botGrid.push(botRow);
    }

    const apexTop = addVertex(c.cU, c.cV, tHalf, 0, 0, 1, 'broad');
    const apexBot = addVertex(c.cU, c.cV, -tHalf, 0, 0, -1, 'broad');
    for (let j = 0; j < K; j++) {
      addTri(apexTop, topGrid[0][j + 1], topGrid[0][j]);
      addTri(apexBot, botGrid[0][j], botGrid[0][j + 1]);
    }
    for (let rIdx = 0; rIdx < S - 1; rIdx++) {
      for (let j = 0; j < K; j++) {
        addQuad(
          topGrid[rIdx][j],
          topGrid[rIdx][j + 1],
          topGrid[rIdx + 1][j + 1],
          topGrid[rIdx + 1][j],
        );
        addQuad(
          botGrid[rIdx][j],
          botGrid[rIdx + 1][j],
          botGrid[rIdx + 1][j + 1],
          botGrid[rIdx][j + 1],
        );
      }
    }

    // Narrow outer corner band bridging +T rim to -T rim
    const uvCorner = edgePlaneForDir(c.e1U + c.e2U, c.e1V + c.e2V);
    const rimTopVerts: number[] = [];
    const rimBotVerts: number[] = [];
    for (let j = 0; j <= K; j++) {
      const phi = (j / K) * (Math.PI * 0.5);
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const d1 = c.r1 * cosP;
      const d2 = c.r2 * sinP;
      const rMix = c.r1 * cosP * cosP + c.r2 * sinP * sinP;
      const dirU = c.e1U * cosP + c.e2U * sinP;
      const dirV = c.e1V * cosP + c.e2V * sinP;
      rimTopVerts.push(
        addVertex(
          c.cU + c.e1U * d1 + c.e2U * d2,
          c.cV + c.e1V * d1 + c.e2V * d2,
          tHalf - rMix,
          dirU,
          dirV,
          0,
          uvCorner,
        ),
      );
      rimBotVerts.push(
        addVertex(
          c.cU + c.e1U * d1 + c.e2U * d2,
          c.cV + c.e1V * d1 + c.e2V * d2,
          -tHalf + rMix,
          dirU,
          dirV,
          0,
          uvCorner,
        ),
      );
    }
    for (let j = 0; j < K; j++) {
      addQuad(rimTopVerts[j], rimTopVerts[j + 1], rimBotVerts[j + 1], rimBotVerts[j]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeTangents();
  geo.userData.hasEdgeBevels = true;
  return geo;
}

function getBoxGeo(
  w: number,
  h: number,
  d: number,
  cut?: SheetCutConfig,
  edgeBevels?: PanelEdgeBevelsMm,
): THREE.BufferGeometry {
  const safeW = Math.max(0.002, w);
  const safeH = Math.max(0.002, h);
  const safeD = Math.max(0.002, d);
  if (edgeBevels) {
    const anyR =
      (edgeBevels.posX ?? 0) +
      (edgeBevels.negX ?? 0) +
      (edgeBevels.posY ?? 0) +
      (edgeBevels.negY ?? 0) +
      (edgeBevels.posZ ?? 0) +
      (edgeBevels.negZ ?? 0);
    if (anyR > 0.05) {
      return createBeveledBoxGeometry(safeW, safeH, safeD, edgeBevels, cut);
    }
  }
  const geo = new THREE.BoxGeometry(safeW, safeH, safeD);
  return applyLongestEdgeBoxUV(geo, safeW * 1000, safeH * 1000, safeD * 1000, cut);
}

function noopRaycast() {
  // Edge lines must never intercept pointer clicks or drag-drop raycasts
}

function resolveMaterialForMode(
  baseMat: THREE.Material,
  renderMode: RenderMode,
  roleKey: string,
): THREE.Material {
  if (renderMode === 'wireframe') return wireframeDepthMat;
  if (renderMode === 'sketch' || renderMode === 'hidden-line') return hiddenLineWhiteMat;
  if (renderMode === 'color' || renderMode === 'color-contours') {
    return getColorVariant(baseMat, roleKey);
  }
  if (renderMode === 'translucent') return getTranslucentVariant(baseMat, roleKey);
  return baseMat;
}

function attachModeEdges(
  mesh: THREE.Mesh,
  geo: THREE.BufferGeometry,
  thresholdDeg: number,
  renderMode: RenderMode,
  withEdges: boolean,
): void {
  if (renderMode === 'wireframe') {
    mesh.renderOrder = 0;
    const edges = new THREE.EdgesGeometry(geo, thresholdDeg);
    const hiddenLine = new THREE.LineSegments(edges, wireframeHiddenEdgeMat);
    hiddenLine.raycast = noopRaycast;
    hiddenLine.renderOrder = 1;
    hiddenLine.userData.isEdgeLine = true;
    hiddenLine.userData.isSharedGeo = true;

    const visibleLine = new THREE.LineSegments(edges, wireframeVisibleEdgeMat);
    visibleLine.raycast = noopRaycast;
    visibleLine.renderOrder = 2;
    visibleLine.userData.isEdgeLine = true;

    mesh.add(hiddenLine, visibleLine);
    return;
  }

  const showEdges =
    renderMode === 'color-contours' ||
    renderMode === 'translucent' ||
    ((renderMode === 'sketch' || renderMode === 'hidden-line' || renderMode === 'textured') &&
      withEdges);

  if (!showEdges) return;

  const effThreshold = geo.userData?.hasEdgeBevels ? Math.max(thresholdDeg, 35) : thresholdDeg;
  const edges = new THREE.EdgesGeometry(geo, effThreshold);
  const edgeMat =
    renderMode === 'color-contours' ||
    renderMode === 'translucent' ||
    renderMode === 'textured' ||
    renderMode === 'sketch' ||
    renderMode === 'hidden-line'
      ? strongEdgeLineMat
      : sharedEdgeLineMat;
  const line = new THREE.LineSegments(edges, edgeMat);
  line.raycast = noopRaycast;
  line.userData.isEdgeLine = true;
  mesh.add(line);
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
  edgeBevels?: PanelEdgeBevelsMm,
): THREE.Mesh {
  const cut = makePartSheetCut(parent, role, matKey);
  const useBevelGeo =
    Boolean(edgeBevels) &&
    role !== 'hardware' &&
    (renderMode === 'realistic' ||
      renderMode === 'textured' ||
      renderMode === 'color' ||
      renderMode === 'color-contours');
  const geo = getBoxGeo(
    wMm * MM_TO_M,
    hMm * MM_TO_M,
    dMm * MM_TO_M,
    cut,
    useBevelGeo ? edgeBevels : undefined,
  );
  const resolvedMat = resolveMaterialForMode(material, renderMode, `${matKey}_${role}`);
  const mesh = new THREE.Mesh(geo, resolvedMat);
  mesh.position.set(xMm * MM_TO_M, yMm * MM_TO_M, zMm * MM_TO_M);
  mesh.userData.partRole = role;
  mesh.userData.boxDimsMm = { w: wMm, h: hMm, d: dMm };
  mesh.castShadow = renderMode !== 'wireframe' && renderMode !== 'translucent';
  mesh.receiveShadow = renderMode !== 'wireframe';

  attachModeEdges(mesh, geo, 22, renderMode, withEdges);

  parent.add(mesh);
  return mesh;
}

const milledGeoCache = new Map<string, THREE.BufferGeometry>();

/**
 * Creates custom procedural 3D geometry for classic milled facade with 45° corner miters.
 * Profile matches the user technical cross-section diagram (image_ce124e36.png):
 * - Overall facade thickness: 22 mm
 * - Outer chamfer: 14 mm wide (slopes from 19 mm thickness up to 22 mm)
 * - V-groove 1: at 14 mm from outer edge (width ~2 mm, depth 1.5 mm down to 20.5 mm)
 * - Flat plateau: 39 mm wide at full 22 mm thickness (from 14 mm to 53 mm)
 * - V-groove 2: at 53 mm from outer edge (width ~2 mm, depth 1.5 mm down to 20.5 mm)
 * - Inner bevel: 23 mm wide (slopes from 22 mm down to 14 mm at 76 mm)
 * - Step drop: 90° vertical step at 76 mm frame width (drops 14 mm down to 9 mm)
 * - Recessed flat center panel (филёнка): flat panel at 9 mm thickness (13 mm recessed from front)
 * - Corners connect on 45° diagonal miters ("запил 45°" as in image_bbac2db5.png and image_f244ac1d.png)
 */
function createMilledFrontBufferGeometry(wMm: number, hMm: number, dMm = 22, profileId = 'fiesta-classic'): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const halfW = (wMm * MM_TO_M) / 2;
  const halfH = (hMm * MM_TO_M) / 2;
  const totalThick = dMm * MM_TO_M;
  const zBack = -totalThick / 2;

  // Scale frame if door/drawer is smaller than standard dimensions
  const minDim = Math.min(wMm, hMm);
  const defProfile = FACADE_PROFILE_MAP[profileId] ?? FACADE_PROFILE_MAP['fiesta-classic'];
  const baseRings = defProfile.rings;
  const frameW = defProfile.frameWidthMm;
  const scale = minDim < frameW * 2 + 20 ? Math.max(0.25, (minDim - 20) / (frameW * 2 + 20)) : 1.0;

  const profileRings = baseRings.map((r, idx) => {
    // Scale inward rings proportionally
    const isInnerOrOuter = idx === 0 || r.d === 0 || r.d >= frameW;
    const dVal = isInnerOrOuter ? (r.d >= frameW ? Math.min(wMm / 2 - 10, r.d * scale) : r.d) : r.d * scale;
    return { d: dVal, h: r.h };
  });

  function getRingCorners(dMmVal: number, hMmVal: number) {
    const dM = dMmVal * MM_TO_M;
    const x0 = -halfW + dM;
    const x1 = halfW - dM;
    const y0 = -halfH + dM;
    const y1 = halfH - dM;
    const z = zBack + hMmVal * MM_TO_M;
    return [
      [x0, y0, z], // 0: bottom-left
      [x1, y0, z], // 1: bottom-right
      [x1, y1, z], // 2: top-right
      [x0, y1, z], // 3: top-left
    ];
  }

  const rings = profileRings.map((r) => getRingCorners(r.d, r.h));

  const positions: number[] = [];
  const uvs: number[] = [];
  const invTile = 1 / TEXTURE_TILE_MM;
  const horizontalGrain = wMm > hMm;

  function addQuad(
    p0: number[],
    p1: number[],
    p2: number[],
    p3: number[],
    edgePlane: 'face' | 'tb' | 'lr' = 'face',
  ) {
    const triVerts = [p0, p1, p2, p0, p2, p3];
    for (const v of triVerts) {
      positions.push(v[0], v[1], v[2]);
      const xMm = (v[0] + halfW) * 1000;
      const yMm = (v[1] + halfH) * 1000;
      const zMm = (v[2] - zBack) * 1000;

      if (edgePlane === 'tb') {
        if (wMm >= dMm) {
          uvs.push(zMm * invTile, xMm * invTile);
        } else {
          uvs.push(xMm * invTile, zMm * invTile);
        }
      } else if (edgePlane === 'lr') {
        if (dMm > hMm) {
          uvs.push(yMm * invTile, zMm * invTile);
        } else {
          uvs.push(zMm * invTile, yMm * invTile);
        }
      } else if (horizontalGrain) {
        uvs.push(yMm * invTile, xMm * invTile);
      } else {
        uvs.push(xMm * invTile, yMm * invTile);
      }
    }
  }

  // 1. Connect consecutive concentric rings (creates 45° miters automatically at corners)
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r];
    const B = rings[r + 1];
    addQuad(A[0], A[1], B[1], B[0], 'face');
    addQuad(A[1], A[2], B[2], B[1], 'face');
    addQuad(A[2], A[3], B[3], B[2], 'face');
    addQuad(A[3], A[0], B[0], B[3], 'face');
  }

  // 2. Central recessed flat panel
  const P = rings[rings.length - 1];
  addQuad(P[0], P[1], P[2], P[3], 'face');

  // 3. Back face (flat at zBack)
  const B0 = [-halfW, -halfH, zBack];
  const B1 = [halfW, -halfH, zBack];
  const B2 = [halfW, halfH, zBack];
  const B3 = [-halfW, halfH, zBack];
  addQuad(B0, B3, B2, B1, 'face');

  // 4. Outer perimeter sides
  const R0 = rings[0];
  addQuad(B0, B1, R0[1], R0[0], 'tb');
  addQuad(B1, B2, R0[2], R0[1], 'lr');
  addQuad(B2, B3, R0[3], R0[2], 'tb');
  addQuad(B3, B0, R0[0], R0[3], 'lr');

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();

  return geo;
}

export function getMilledFrontGeometry(wMm: number, hMm: number, dMm = 22, profileId = 'fiesta-classic'): THREE.BufferGeometry {
  const key = `${profileId}_${Math.round(wMm)}_${Math.round(hMm)}_${Math.round(dMm)}`;
  const cached = milledGeoCache.get(key);
  if (cached) return cached;

  const geo = createMilledFrontBufferGeometry(wMm, hMm, dMm, profileId);
  milledGeoCache.set(key, geo);
  return geo;
}

function addMilledFrontPart(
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
  profileId = 'fiesta-classic',
): THREE.Mesh {
  const baseGeo = getMilledFrontGeometry(wMm, hMm, dMm, profileId);
  const cut = makePartSheetCut(parent, role, matKey);
  let geo = baseGeo;
  let isSharedGeo = true;
  if (cut) {
    const faceCross = Math.min(wMm, hMm);
    const faceAlong = Math.max(wMm, hMm);
    const ox =
      faceCross < cut.sheetWidthMm
        ? hashFloat01(cut.seed) * (cut.sheetWidthMm - faceCross)
        : 0;
    const oy =
      faceAlong < cut.sheetLengthMm
        ? hashFloat01(cut.seed ^ 0x9e3779b9) * (cut.sheetLengthMm - faceAlong)
        : 0;
    if (ox > 0.5 || oy > 0.5) {
      geo = baseGeo.clone();
      isSharedGeo = false;
      const uvAttr = geo.attributes.uv;
      const du = ox / TEXTURE_TILE_MM;
      const dv = oy / TEXTURE_TILE_MM;
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) + du, uvAttr.getY(i) + dv);
      }
      uvAttr.needsUpdate = true;
    }
  }
  const resolvedMat = resolveMaterialForMode(material, renderMode, `${matKey}_${role}`);
  const mesh = new THREE.Mesh(geo, resolvedMat);
  mesh.position.set(xMm * MM_TO_M, yMm * MM_TO_M, zMm * MM_TO_M);
  mesh.userData.partRole = role;
  mesh.userData.isSharedGeo = isSharedGeo;
  mesh.userData.frontProfileId = profileId;
  mesh.userData.boxDimsMm = { w: wMm, h: hMm, d: dMm };
  mesh.castShadow = renderMode !== 'wireframe' && renderMode !== 'translucent';
  mesh.receiveShadow = renderMode !== 'wireframe';

  attachModeEdges(mesh, geo, 12, renderMode, withEdges);

  parent.add(mesh);
  return mesh;
}

export type AssemblyPartStage =
  | 'plinth'
  | 'bottom'
  | 'side-left'
  | 'side-right'
  | 'roof'
  | 'back'
  | 'interior'
  | 'facade'
  | 'countertop';

function tagPart<T extends THREE.Object3D>(obj: T, stage: AssemblyPartStage, subIdx = 0): T {
  obj.userData.assemblyStage = stage;
  obj.userData.assemblySubIndex = subIdx;
  return obj;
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
  stage: AssemblyPartStage = 'facade',
  subIdx = 0,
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
  bar.userData.isSharedGeo = true;
  bar.userData.isHandle = true;
  bar.castShadow = true;
  tagPart(bar, stage, subIdx);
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
  s1.userData.isSharedGeo = true;
  s2.userData.isSharedGeo = true;
  s1.userData.isHandle = true;
  s2.userData.isHandle = true;
  tagPart(s1, stage, subIdx);
  tagPart(s2, stage, subIdx);
  if (vertical) {
    s1.position.set(xMm * MM_TO_M, yMm * MM_TO_M + offset, (zMm + 7) * MM_TO_M);
    s2.position.set(xMm * MM_TO_M, yMm * MM_TO_M - offset, (zMm + 7) * MM_TO_M);
  } else {
    s1.position.set(xMm * MM_TO_M - offset, yMm * MM_TO_M, (zMm + 7) * MM_TO_M);
    s2.position.set(xMm * MM_TO_M + offset, yMm * MM_TO_M, (zMm + 7) * MM_TO_M);
  }
  parent.add(s1, s2);
}

function addBacklightStrip(
  parent: THREE.Group,
  widthMm: number,
  xMm: number,
  yMm: number,
  zMm: number,
  anchorLocalMm: { x: number; y: number; z: number },
  aluMat: THREE.Material,
  renderMode: RenderMode,
): void {
  parent.userData.backlightAnchorLocal = {
    x: anchorLocalMm.x * MM_TO_M,
    y: anchorLocalMm.y * MM_TO_M,
    z: anchorLocalMm.z * MM_TO_M,
  };
  if (renderMode === 'wireframe') return;

  const stripW = Math.max(80, widthMm - 48);
  const channel = tagPart(
    addPartBox(
      parent,
      stripW,
      7,
      12,
      xMm,
      yMm,
      zMm,
      aluMat,
      'hardware',
      renderMode,
      'alu_led',
      false,
    ),
    'interior',
    90,
  );
  channel.castShadow = false;
  channel.receiveShadow = false;
  channel.raycast = noopRaycast;

  if (renderMode === 'textured' || renderMode === 'realistic') {
    const diffuserGeo = getBoxGeo((stripW - 8) * MM_TO_M, 0.004, 0.0085);
    const diffuserMat = patchMaterialForSection(
      new THREE.MeshStandardMaterial({
        color: 0xfff8eb,
        emissive: 0xffe4b5,
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.05,
      }),
    );
    const diffuser = new THREE.Mesh(diffuserGeo, diffuserMat);
    diffuser.position.set(xMm * MM_TO_M, (yMm - 2.5) * MM_TO_M, zMm * MM_TO_M);
    diffuser.userData.partRole = 'hardware';
    diffuser.userData.isBacklightStrip = true;
    diffuser.userData.disposeMaterial = true;
    diffuser.castShadow = false;
    diffuser.receiveShadow = false;
    diffuser.raycast = noopRaycast;
    tagPart(diffuser, 'interior', 91);
    parent.add(diffuser);
  }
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
  const isMilled = (mod.frontStyle ?? 'profile-classic') === 'profile-classic';

  const rFront = mod.edgeConfig?.frontEdgeMm ?? 2;
  const rBodyVis = mod.edgeConfig?.bodyVisibleEdgeMm ?? 1;
  const rBodyHid = mod.edgeConfig?.bodyHiddenEdgeMm ?? 0.5;
  const rTop = mod.edgeConfig?.topEdgeMm ?? 2;

  const frontPerimeterBevels: PanelEdgeBevelsMm = {
    posX: rFront,
    negX: rFront,
    posY: rFront,
    negY: rFront,
  };
  const bodySideBevels: PanelEdgeBevelsMm = {
    posZ: rBodyVis,
    negZ: rBodyHid,
    posY: rBodyHid,
    negY: rBodyHid,
  };
  const bodyHorizontalFrontBevels: PanelEdgeBevelsMm = {
    posZ: rBodyVis,
    negZ: rBodyHid,
  };
  const bodyStretcherBevels: PanelEdgeBevelsMm = {
    posZ: rBodyHid,
    negZ: rBodyHid,
  };
  const bodyPlinthBevels: PanelEdgeBevelsMm = {
    posY: rBodyHid,
    negY: rBodyHid,
  };
  const topBevels: PanelEdgeBevelsMm = {
    posZ: rTop,
    posX: rTop,
    negX: rTop,
  };

  // 1. Standalone panels / shelves / countertops
  if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
    const role: PartRole = mod.kind === 'countertop-board' ? 'top' : 'body';
    const rSingle = mod.kind === 'countertop-board' ? rTop : rFront;
    const singleBevels: PanelEdgeBevelsMm = {
      posX: rSingle,
      negX: rSingle,
      posY: rSingle,
      negY: rSingle,
      posZ: rSingle,
      negZ: rSingle,
    };
    tagPart(
      addPartBox(group, W, H, D, 0, H / 2, 0, bodyMat, role, renderMode, mod.bodyMaterialId, true, singleBevels),
      mod.kind === 'countertop-board' ? 'countertop' : 'bottom',
      0,
    );
    if (mod.kind === 'shelf-board') {
      tagPart(addPartBox(group, 24, 18, 18, -W * 0.35, H / 2, -D / 2 + 10, aluMat, 'hardware', renderMode, 'alu', false), 'interior', 0);
      tagPart(addPartBox(group, 24, 18, 18, W * 0.35, H / 2, -D / 2 + 10, aluMat, 'hardware', renderMode, 'alu', false), 'interior', 1);
      if (mod.hasBacklight) {
        addBacklightStrip(
          group,
          W,
          0,
          -3.5,
          -D / 2 + 28,
          { x: 0, y: -32, z: Math.min(40, D * 0.15) },
          aluMat,
          renderMode,
        );
      }
    }
    return group;
  }

  // 2. Writing Desk
  if (mod.kind === 'desk') {
    const topThick = Math.max(22, t);
    const legH = H - topThick;
    tagPart(
      addPartBox(group, W, topThick, D, 0, H - topThick / 2, 0, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, {
        posZ: rTop,
        negZ: rBodyHid,
        posX: rTop,
        negX: rTop,
      }),
      'roof',
      0,
    );
    tagPart(
      addPartBox(group, t, legH, D - 40, -W / 2 + t / 2 + 10, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels),
      'side-left',
      0,
    );
    if (mod.drawerCount > 0) {
      const pedW = Math.min(400, W * 0.35);
      const pedX = W / 2 - pedW / 2 - 10;
      tagPart(
        addPartBox(group, t, legH, D - 40, pedX - pedW / 2 + t / 2, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels),
        'interior',
        0,
      );
      tagPart(
        addPartBox(group, t, legH, D - 40, pedX + pedW / 2 - t / 2, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels),
        'side-right',
        0,
      );
      tagPart(
        addPartBox(group, pedW - t * 2, t, D - 40, pedX, t / 2 + 40, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels),
        'bottom',
        0,
      );
      const stackH = Math.min(legH - 50, mod.drawerCount * 165);
      const eachH = stackH / mod.drawerCount;
      for (let i = 0; i < mod.drawerCount; i++) {
        const dy = legH - eachH / 2 - i * eachH - 4;
        if (isMilled) {
          tagPart(
            addMilledFrontPart(group, pedW - 6, eachH - 4, 22, pedX, dy, D / 2 - 20, frontMat, 'front', renderMode, mod.frontMaterialId, true, mod.frontProfileId ?? 'fiesta-classic'),
            'facade',
            i,
          );
          addBarHandle(group, pedX, dy, D / 2 - 9, 120, false, chromeMat, renderMode, 'facade', i);
        } else {
          tagPart(
            addPartBox(group, pedW - 6, eachH - 4, 18, pedX, dy, D / 2 - 22, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels),
            'facade',
            i,
          );
          addBarHandle(group, pedX, dy, D / 2 - 13, 120, false, chromeMat, renderMode, 'facade', i);
        }
      }
    } else {
      tagPart(
        addPartBox(group, t, legH, D - 40, W / 2 - t / 2 - 10, legH / 2, -10, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels),
        'side-right',
        0,
      );
    }
    tagPart(
      addPartBox(group, W - 40, Math.min(340, legH * 0.5), t, 0, H - topThick - 170, -D / 2 + 40, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyPlinthBevels),
      'back',
      0,
    );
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
      tagPart(
        addPartBox(group, W - 4, plinthH, wingD - 45, 0, plinthH / 2, -D / 2 + (wingD - 45) / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyPlinthBevels),
        'plinth',
        0,
      );
      tagPart(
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
          true,
          bodyPlinthBevels,
        ),
        'plinth',
        1,
      );
    }

    tagPart(addPartBox(group, t, carcassH, wingD, W / 2 - t / 2, baseY + carcassH / 2, -D / 2 + wingD / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels), 'side-right', 0);
    tagPart(addPartBox(group, t, carcassH, D, -W / 2 + t / 2, baseY + carcassH / 2, 0, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels), 'side-left', 0);
    tagPart(addPartBox(group, W - t * 2, t, wingD, 0, baseY + t / 2, -D / 2 + wingD / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels), 'bottom', 0);
    tagPart(addPartBox(group, wingW - t, t, D - wingD, -W / 2 + (wingW + t) / 2, baseY + t / 2, D / 2 - (D - wingD) / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels), 'bottom', 1);
    tagPart(addPartBox(group, wingW - t, Math.max(40, carcassH - t), t, -W / 2 + (wingW + t) / 2, baseY + t + Math.max(40, carcassH - t) / 2, D / 2 - t / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyStretcherBevels), 'roof', 0);
    tagPart(addPartBox(group, Math.max(60, W - t * 2), Math.max(60, carcassH - t - 1), 4, 0, baseY + t + Math.max(60, carcassH - t - 1) / 2, -D / 2 + 2.6, hdfMat, 'body', renderMode, 'hdf', false), 'back', 0);

    if (mod.shelfCount > 0) {
      tagPart(addPartBox(group, W - t * 2, t, wingD - 24, 0, baseY + carcassH * 0.5, -D / 2 + wingD / 2, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels), 'interior', 0);
    }

    const doorW1 = Math.max(140, W - wingW - 6);
    const doorZ1 = -D / 2 + wingD + 9;
    if (isMilled) {
      tagPart(addMilledFrontPart(group, doorW1, carcassH - 4, 22, W / 2 - doorW1 / 2 - 2, baseY + carcassH / 2, doorZ1 + 2, frontMat, 'front', renderMode, mod.frontMaterialId, true, mod.frontProfileId ?? 'fiesta-classic'), 'facade', 0);
      addBarHandle(group, W / 2 - doorW1 + 32, baseY + carcassH - 95, doorZ1 + 13, 140, true, chromeMat, renderMode, 'facade', 0);
    } else {
      tagPart(addPartBox(group, doorW1, carcassH - 4, 18, W / 2 - doorW1 / 2 - 2, baseY + carcassH / 2, doorZ1, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels), 'facade', 0);
      addBarHandle(group, W / 2 - doorW1 + 32, baseY + carcassH - 95, doorZ1 + 9, 140, true, chromeMat, renderMode, 'facade', 0);
    }

    const doorW2 = Math.max(140, D - wingD - 6);
    const doorX2 = -W / 2 + wingW + 9;
    if (isMilled) {
      const d2Group = new THREE.Group();
      d2Group.userData.moduleId = `${mod.id}_d2`;
      d2Group.position.set((doorX2 + 2) * MM_TO_M, (baseY + carcassH / 2) * MM_TO_M, (D / 2 - doorW2 / 2 - 2) * MM_TO_M);
      d2Group.rotation.y = -Math.PI / 2;
      addMilledFrontPart(d2Group, doorW2, carcassH - 4, 22, 0, 0, 0, frontMat, 'front', renderMode, mod.frontMaterialId, true, mod.frontProfileId ?? 'fiesta-classic');
      tagPart(d2Group, 'facade', 1);
      group.add(d2Group);
    } else {
      tagPart(
        addPartBox(group, 18, carcassH - 4, doorW2, doorX2, baseY + carcassH / 2, D / 2 - doorW2 / 2 - 2, frontMat, 'front', renderMode, mod.frontMaterialId, true, {
          posZ: rFront,
          negZ: rFront,
          posY: rFront,
          negY: rFront,
        }),
        'facade',
        1,
      );
    }

    if (mod.hasCountertop) {
      const topY = H - topThick / 2;
      const topWing = Math.min(600, Math.round(D * 0.66));
      tagPart(addPartBox(group, W, topThick, topWing, 0, topY, -D / 2 + topWing / 2, topMat, 'top', renderMode, mod.topMaterialId, true, topBevels), 'countertop', 0);
      tagPart(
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
          true,
          topBevels,
        ),
        'countertop',
        1,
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
    const pBoard = tagPart(
      addPartBox(group, W - 4, plinthH, plinthD, 0, plinthH / 2, carcassCenterZ - 20, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyPlinthBevels),
      'plinth',
      0,
    );
    pBoard.userData.isPlinthBoard = true;
    if (renderMode !== 'wireframe') {
      const legGeo = new THREE.CylinderGeometry(0.02, 0.02, plinthH * MM_TO_M, 12);
      const lx = (W / 2 - 45) * MM_TO_M;
      const lzFront = (carcassCenterZ + carcassD / 2 - 80) * MM_TO_M;
      const lzBack = (carcassCenterZ - carcassD / 2 + 45) * MM_TO_M;
      let legIdx = 1;
      for (const [fx, fz] of [
        [-lx, lzFront],
        [lx, lzFront],
        [-lx, lzBack],
        [lx, lzBack],
      ]) {
        const leg = new THREE.Mesh(legGeo, resolveMaterialForMode(darkSteelMat, renderMode, 'darksteel'));
        leg.position.set(fx, (plinthH / 2) * MM_TO_M, fz);
        leg.userData.partRole = 'hardware';
        leg.userData.isLeg = true;
        tagPart(leg, 'plinth', legIdx++);
        group.add(leg);
      }
    }
  }

  tagPart(addPartBox(group, t, carcassH, carcassD, -W / 2 + t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels), 'side-left', 0);
  tagPart(addPartBox(group, t, carcassH, carcassD, W / 2 - t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodySideBevels), 'side-right', 0);

  const innerW = Math.max(80, W - t * 2);
  tagPart(addPartBox(group, innerW, t, carcassD, 0, carcassBaseY + t / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels), 'bottom', 0);

  if (mod.hasCountertop) {
    tagPart(addPartBox(group, innerW, t, 90, 0, carcassBaseY + carcassH - t / 2, carcassCenterZ + carcassD / 2 - 45, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyStretcherBevels), 'roof', 0);
    tagPart(addPartBox(group, innerW, t, 90, 0, carcassBaseY + carcassH - t / 2, carcassCenterZ - carcassD / 2 + 45, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyStretcherBevels), 'roof', 1);
  } else {
    tagPart(addPartBox(group, innerW, t, carcassD, 0, carcassBaseY + carcassH - t / 2, carcassCenterZ, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels), 'roof', 0);
  }

  tagPart(
    addPartBox(
      group,
      Math.max(60, innerW),
      Math.max(60, carcassH - t * 2),
      4,
      0,
      carcassBaseY + carcassH / 2,
      carcassCenterZ - carcassD / 2 + 2.6,
      hdfMat,
      'body',
      renderMode,
      'hdf',
      false,
    ),
    'back',
    0,
  );

  let interiorSeq = 0;
  const hasDivider = mod.kind === 'wardrobe-sliding' || W >= 1200;
  if (hasDivider) {
    tagPart(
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
        true,
        { posZ: rBodyVis, negZ: rBodyHid },
      ),
      'interior',
      interiorSeq++,
    );
  }

  if (mod.shelfCount > 0) {
    const shelfW = hasDivider ? innerW / 2 - t / 2 : innerW;
    const shelfX = hasDivider ? -innerW / 4 - t / 4 : 0;
    const shelfD = Math.max(100, carcassD - 36);
    const usableH = carcassH - t * 2;
    for (let s = 1; s <= mod.shelfCount; s++) {
      const sy = carcassBaseY + t + (usableH / (mod.shelfCount + 1)) * s;
      tagPart(
        addPartBox(group, shelfW, t, shelfD, shelfX, sy, carcassCenterZ - 8, bodyMat, 'body', renderMode, mod.bodyMaterialId, true, bodyHorizontalFrontBevels),
        'interior',
        interiorSeq++,
      );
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
    tagPart(rodMesh, 'interior', interiorSeq++);
    group.add(rodMesh);
  }

  const frontZ = carcassCenterZ + carcassD / 2 + 10;

  if (mod.hasOven) {
    const ovenH = Math.min(595, carcassH - 150);
    const ovenY = carcassBaseY + carcassH - ovenH / 2 - 4;
    const ctrlH = 92;
    const glassH = Math.max(200, ovenH - ctrlH - 10);
    const ovenIdx = interiorSeq++;
    tagPart(addPartBox(group, W - 8, glassH, 22, 0, ovenY - (ctrlH + 2) / 2, frontZ, ovenGlassMat, 'hardware', renderMode, 'ovenglass', true), 'interior', ovenIdx);
    tagPart(addPartBox(group, W - 8, ctrlH, 22, 0, ovenY + ovenH / 2 - ctrlH / 2 - 4, frontZ, aluMat, 'hardware', renderMode, 'alu', false), 'interior', ovenIdx);
    if (renderMode !== 'wireframe') {
      const knobGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.016, 14);
      knobGeo.rotateX(Math.PI / 2);
      for (const kx of [-W * 0.28, W * 0.28]) {
        const knob = new THREE.Mesh(
          knobGeo,
          resolveMaterialForMode(chromeMat, renderMode, 'chrome_hw'),
        );
        knob.position.set(kx * MM_TO_M, (ovenY + ovenH / 2 - 50) * MM_TO_M, (frontZ + 16) * MM_TO_M);
        knob.userData.partRole = 'hardware';
        tagPart(knob, 'interior', ovenIdx);
        group.add(knob);
      }
    }
    addBarHandle(group, 0, ovenY + ovenH / 2 - 126, frontZ + 2, W - 90, false, chromeMat, renderMode, 'interior', ovenIdx);
  }

  let facadeSeq = 0;
  if (mod.drawerCount > 0) {
    const drawerAreaH = mod.hasOven ? carcassH - 600 : carcassH;
    const gap = 3;
    const eachH = (drawerAreaH - gap * (mod.drawerCount + 1)) / mod.drawerCount;
    const drW = mod.kind === 'wardrobe-sliding' ? innerW / 2 - 20 : W - 4;
    const drX = mod.kind === 'wardrobe-sliding' ? -innerW / 4 - 4 : 0;
    const drZ = mod.kind === 'wardrobe-sliding' ? carcassCenterZ + carcassD / 2 - 55 : frontZ;
    for (let i = 0; i < mod.drawerCount; i++) {
      const fIdx = facadeSeq++;
      const cy = carcassBaseY + gap + eachH / 2 + i * (eachH + gap);
      let dMesh: THREE.Mesh;
      if (isMilled && mod.kind !== 'wardrobe-sliding') {
        dMesh = tagPart(addMilledFrontPart(group, drW, eachH, 22, drX, cy, drZ + 2, frontMat, 'front', renderMode, mod.frontMaterialId, true, mod.frontProfileId ?? 'fiesta-classic'), 'facade', fIdx);
        addBarHandle(group, drX, cy, drZ + 13, Math.min(180, drW * 0.35), false, chromeMat, renderMode, 'facade', fIdx);
      } else {
        dMesh = tagPart(addPartBox(group, drW, eachH, 18, drX, cy, drZ, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels), 'facade', fIdx);
        if (mod.kind !== 'wardrobe-sliding') {
          addBarHandle(group, drX, cy, drZ + 9, Math.min(180, drW * 0.35), false, chromeMat, renderMode, 'facade', fIdx);
        }
      }
      dMesh.userData.facadeMeta = {
        kind: 'drawer',
        wMm: drW,
        hMm: eachH,
        cxMm: drX,
        cyMm: cy,
        czMm: drZ,
      };
    }
  }

  if (mod.doorCount > 0 && !mod.hasOven) {
    const gap = 3;
    const doorW = (W - gap * (mod.doorCount + 1)) / mod.doorCount;
    const doorH = carcassH - 4;
    const doorY = carcassBaseY + carcassH / 2;

    for (let i = 0; i < mod.doorCount; i++) {
      const fIdx = facadeSeq++;
      const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
      const isSliding = mod.kind === 'wardrobe-sliding';
      const dz = isSliding ? frontZ + (i % 2 === 0 ? 0 : 24) : frontZ;
      const hingeSide: 'left' | 'right' =
        mod.doorCount === 1 ? 'left' : i % 2 === 0 ? 'left' : 'right';
      const hingeXMm = hingeSide === 'left' ? dx - doorW / 2 + 2 : dx + doorW / 2 - 2;
      const hingeZMm = dz - 8;

      const markDoorMeta = (obj: THREE.Object3D) => {
        obj.userData.facadeMeta = {
          kind: isSliding ? 'sliding' : 'door',
          hingeSide,
          hingeXMm,
          hingeZMm,
          doorW,
          doorH,
          cyMm: doorY,
        };
      };

      if (mod.kind === 'wall-glass') {
        const frame = 54;
        markDoorMeta(tagPart(addPartBox(group, frame, doorH, 18, dx - doorW / 2 + frame / 2, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, frame, doorH, 18, dx + doorW / 2 - frame / 2, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, doorW - frame * 2, frame, 18, dx, doorY + doorH / 2 - frame / 2, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true, { posY: rFront, negY: rFront }), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, doorW - frame * 2, frame, 18, dx, doorY - doorH / 2 + frame / 2, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true, { posY: rFront, negY: rFront }), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, doorW - frame * 2, doorH - frame * 2, 4, dx, doorY, dz, glassMat, 'front', renderMode, 'glass', false), 'facade', fIdx));
      } else if (isSliding) {
        const railW = Math.max(40, doorW - 44);
        const railH = 14;
        const fillH = Math.max(40, doorH - railH * 2);
        markDoorMeta(tagPart(addPartBox(group, 22, doorH, 22, dx - doorW / 2 + 11, doorY, dz, aluMat, 'hardware', renderMode, 'alu', false), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, 22, doorH, 22, dx + doorW / 2 - 11, doorY, dz, aluMat, 'hardware', renderMode, 'alu', false), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, railW, railH, 20, dx, doorY + doorH / 2 - railH / 2, dz, aluMat, 'hardware', renderMode, 'alu', false), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, railW, railH, 20, dx, doorY - doorH / 2 + railH / 2, dz, aluMat, 'hardware', renderMode, 'alu', false), 'facade', fIdx));
        markDoorMeta(tagPart(addPartBox(group, railW, fillH, 12, dx, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels), 'facade', fIdx));
      } else if (isMilled) {
        markDoorMeta(tagPart(addMilledFrontPart(group, doorW, doorH, 22, dx, doorY, dz + 2, frontMat, 'front', renderMode, mod.frontMaterialId, true, mod.frontProfileId ?? 'fiesta-classic'), 'facade', fIdx));
      } else {
        markDoorMeta(tagPart(addPartBox(group, doorW, doorH, 18, dx, doorY, dz, frontMat, 'front', renderMode, mod.frontMaterialId, true, frontPerimeterBevels), 'facade', fIdx));
      }

      if (!isSliding) {
        const handleAtBottom = mod.y > 900;
        const handleY = handleAtBottom
          ? carcassBaseY + 95
          : doorH > 1200
            ? doorY
            : carcassBaseY + doorH - 95;
        const handleX =
          mod.doorCount === 1
            ? dx + doorW / 2 - 32
            : i % 2 === 0
              ? dx + doorW / 2 - 32
              : dx - doorW / 2 + 32;
        const handleZ = isMilled ? dz + 13 : dz + 9;
        addBarHandle(group, handleX, handleY, handleZ, Math.min(160, doorH * 0.25), true, chromeMat, renderMode, 'facade', fIdx);
      }
    }
  }

  if (mod.hasCountertop) {
    const topY = H - topThick / 2;
    tagPart(addPartBox(group, W, topThick, D, 0, topY, 0, topMat, 'top', renderMode, mod.topMaterialId, true, topBevels), 'countertop', 0);
    const rSplash = Math.min(1, rTop);
    tagPart(
      addPartBox(group, W, 32, 16, 0, H + 16, -D / 2 + 8, topMat, 'top', renderMode, mod.topMaterialId, true, {
        posZ: rSplash,
        posY: rSplash,
        posX: rSplash,
        negX: rSplash,
      }),
      'countertop',
      1,
    );
  }

  if (mod.hasSink) {
    const sinkW = Math.min(540, W * 0.68);
    const sinkD = Math.min(440, D * 0.72);
    tagPart(addPartBox(group, sinkW, 6, sinkD, 0, H + 3.5, 20, sinkSteelMat, 'hardware', renderMode, 'sink', true), 'countertop', 2);
    tagPart(addPartBox(group, sinkW - 44, 4, sinkD - 52, 0, H + 5.5, 24, darkSteelMat, 'hardware', renderMode, 'darksteel', false), 'countertop', 2);
    if (renderMode !== 'wireframe') {
      const tapBaseGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.04, 14);
      const tapBase = new THREE.Mesh(
        tapBaseGeo,
        resolveMaterialForMode(chromeMat, renderMode, 'chrome_hw'),
      );
      tapBase.position.set(0, (H + 22) * MM_TO_M, (-sinkD / 2 + 35) * MM_TO_M);
      tapBase.userData.partRole = 'hardware';
      tagPart(tapBase, 'countertop', 3);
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
      tagPart(spout, 'countertop', 3);
      group.add(spout);
    }
  }

  if (mod.hasBacklight) {
    const isWallUpper =
      mod.kind === 'wall-cabinet' ||
      mod.kind === 'wall-glass' ||
      mod.kind === 'hood-cabinet' ||
      (mod.y >= 900 && !mod.hasPlinth);

    if (isWallUpper) {
      addBacklightStrip(
        group,
        W,
        0,
        carcassBaseY - 3.5,
        carcassCenterZ - carcassD / 2 + 65,
        { x: 0, y: Math.max(-180, -mod.y * 0.15 - 35), z: carcassCenterZ + 35 },
        aluMat,
        renderMode,
      );
    } else if (mod.kind === 'open-shelf') {
      const stripY = carcassBaseY + carcassH - t - 4;
      const stripZ = carcassCenterZ + carcassD / 2 - 28;
      addBacklightStrip(
        group,
        W - t * 2,
        0,
        stripY,
        stripZ,
        { x: 0, y: stripY - 65, z: carcassCenterZ + 45 },
        aluMat,
        renderMode,
      );
    } else if (H > 1100) {
      const stripY = carcassBaseY + carcassH - t - 4;
      const stripZ = carcassCenterZ + carcassD / 2 - 36;
      addBacklightStrip(
        group,
        W - t * 2,
        0,
        stripY,
        stripZ,
        { x: 0, y: stripY - 90, z: carcassCenterZ + 65 },
        aluMat,
        renderMode,
      );
    } else {
      const stripY = mod.hasPlinth ? plinthH - 3.5 : H - topThick - 4;
      const stripZ = D / 2 - 28;
      addBacklightStrip(
        group,
        W - 24,
        0,
        stripY,
        stripZ,
        { x: 0, y: Math.max(25, stripY - 12), z: stripZ + 48 },
        aluMat,
        renderMode,
      );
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
    // Glass pane (isolated material in textured/realistic modes for dynamic daylight tint)
    const isShadedWindow = renderMode === 'textured' || renderMode === 'realistic';
    const paneMat = isShadedWindow
      ? patchMaterialForSection(
          new THREE.MeshPhysicalMaterial({
            color: 0xdbeafe,
            roughness: 0.08,
            metalness: 0.04,
            transparent: true,
            opacity: 0.48,
            depthWrite: false,
            emissive: 0xe0f2fe,
            emissiveIntensity: 0.35,
          }),
        )
      : glassMat;
    const pane = addPartBox(group, W - frame * 2, H - frame * 2, 12, 0, H / 2, 0, paneMat, 'front', renderMode, 'wglass', false);
    if (isShadedWindow) {
      pane.userData.isWindowGlass = true;
      pane.userData.disposeMaterial = true;
    }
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
