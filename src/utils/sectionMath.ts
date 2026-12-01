import { RoomConfig, SceneModule, SectionConfig } from '../types/furniture';
import { getRoomBounds } from './roomGeometry';

export interface Vec3Mm {
  x: number;
  y: number;
  z: number;
}

export interface PlaneMm {
  nx: number;
  ny: number;
  nz: number;
  px: number;
  py: number;
  pz: number;
}

export interface StructuralBox {
  cx: number;
  cy: number;
  cz: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  role: 'body' | 'front' | 'top';
}

export function createDefaultSectionConfig(room: RoomConfig): SectionConfig {
  const b = getRoomBounds(room);
  return {
    enabled: false,
    mode: 'plane',
    planeNormal: { x: 0, y: 0, z: -1 },
    planePoint: {
      x: Math.round((b.minX + b.maxX) * 0.5),
      y: Math.round(room.height * 0.5),
      z: Math.round((b.minZ + b.maxZ) * 0.5),
    },
    planeOffsetMm: 0,
    pickPlaneActive: false,
    localShape: 'sphere',
    localCenter: {
      x: Math.round((b.minX + b.maxX) * 0.5),
      y: Math.round(room.height * 0.35),
      z: Math.round(b.minZ + 350),
    },
    localDiameterMm: 900,
    pickCenterActive: false,
    showContours: true,
  };
}

export function getEffectiveSectionPlane(section: SectionConfig): PlaneMm {
  const len = Math.hypot(section.planeNormal.x, section.planeNormal.y, section.planeNormal.z) || 1;
  const nx = section.planeNormal.x / len;
  const ny = section.planeNormal.y / len;
  const nz = section.planeNormal.z / len;
  return {
    nx,
    ny,
    nz,
    px: section.planePoint.x + nx * section.planeOffsetMm,
    py: section.planePoint.y + ny * section.planeOffsetMm,
    pz: section.planePoint.z + nz * section.planeOffsetMm,
  };
}

const BOX_CORNERS = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
] as const;

const BOX_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

/**
 * Computes exact convex 3D polygon intersection between an oriented 3D box (centered at cx,cy,cz, rotated around Y)
 * and an arbitrary 3D plane. Returns ordered vertices in mm, or [] if not intersected.
 */
export function computeBoxPlaneIntersection(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'w' | 'h' | 'd' | 'rotY'>,
  plane: PlaneMm,
): Vec3Mm[] {
  const rad = (box.rotY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;

  // Local axes in world space (Three.js Y-up rotationY)
  const ux = { x: cos, y: 0, z: -sin };
  const uy = { x: 0, y: 1, z: 0 };
  const uz = { x: sin, y: 0, z: cos };

  const worldCorners: Vec3Mm[] = [];
  const signedDists: number[] = [];

  for (const [sx, sy, sz] of BOX_CORNERS) {
    const vx = box.cx + sx * hx * ux.x + sy * hy * uy.x + sz * hz * uz.x;
    const vy = box.cy + sx * hx * ux.y + sy * hy * uy.y + sz * hz * uz.y;
    const vz = box.cz + sx * hx * ux.z + sy * hy * uy.z + sz * hz * uz.z;
    worldCorners.push({ x: vx, y: vy, z: vz });
    signedDists.push(
      (vx - plane.px) * plane.nx + (vy - plane.py) * plane.ny + (vz - plane.pz) * plane.nz,
    );
  }

  const hits: Vec3Mm[] = [];
  const pushUnique = (pt: Vec3Mm) => {
    for (const e of hits) {
      if (Math.hypot(e.x - pt.x, e.y - pt.y, e.z - pt.z) < 0.8) return;
    }
    hits.push(pt);
  };

  for (const [ia, ib] of BOX_EDGES) {
    const da = signedDists[ia];
    const db = signedDists[ib];
    const ca = worldCorners[ia];
    const cb = worldCorners[ib];

    if (Math.abs(da) < 0.05) {
      pushUnique(ca);
    }
    if (Math.abs(db) < 0.05) {
      pushUnique(cb);
    }
    if ((da > 0.05 && db < -0.05) || (da < -0.05 && db > 0.05)) {
      const t = da / (da - db);
      pushUnique({
        x: ca.x + t * (cb.x - ca.x),
        y: ca.y + t * (cb.y - ca.y),
        z: ca.z + t * (cb.z - ca.z),
      });
    }
  }

  if (hits.length < 3) return [];

  // Centroid & orthonormal tangent basis on plane
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const h of hits) {
    mx += h.x;
    my += h.y;
    mz += h.z;
  }
  mx /= hits.length;
  my /= hits.length;
  mz /= hits.length;

  const ref = Math.abs(plane.ny) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  // T = normalize(cross(N, ref))
  let tx = plane.ny * ref.z - plane.nz * ref.y;
  let ty = plane.nz * ref.x - plane.nx * ref.z;
  let tz = plane.nx * ref.y - plane.ny * ref.x;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;

  // B = cross(N, T)
  const bx = plane.ny * tz - plane.nz * ty;
  const by = plane.nz * tx - plane.nx * tz;
  const bz = plane.nx * ty - plane.ny * tx;

  return hits
    .map((h) => {
      const dx = h.x - mx;
      const dy = h.y - my;
      const dz = h.z - mz;
      const u = dx * tx + dy * ty + dz * tz;
      const v = dx * bx + dy * by + dz * bz;
      return { h, angle: Math.atan2(v, u) };
    })
    .sort((a, b) => a.angle - b.angle)
    .map((item) => item.h);
}

/**
 * Decomposes a SceneModule into its structural panel boxes in world space (mm)
 * so 2D/3D drawing sections can hatch individual walls, shelves, tops, and fronts!
 */
export function getModuleStructuralBoxes(mod: SceneModule): StructuralBox[] {
  const boxes: StructuralBox[] = [];
  const rad = (mod.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const pushLocal = (
    lx: number,
    ly: number,
    lz: number,
    w: number,
    h: number,
    d: number,
    role: 'body' | 'front' | 'top',
  ) => {
    boxes.push({
      cx: mod.x + lx * cos + lz * sin,
      cy: mod.y + ly,
      cz: mod.z - lx * sin + lz * cos,
      w,
      h,
      d,
      rotY: mod.rotationY,
      role,
    });
  };

  const W = mod.w;
  const H = mod.h;
  const D = mod.d;
  const t = mod.thickness || 16;

  if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
    pushLocal(0, H / 2, 0, W, H, D, mod.kind === 'countertop-board' ? 'top' : 'body');
    return boxes;
  }

  const plinthH = mod.hasPlinth ? 100 : 0;
  const topThick = mod.hasCountertop ? 38 : 0;
  const carcassH = Math.max(120, H - plinthH - topThick);
  const carcassD = mod.hasCountertop
    ? Math.max(200, D - 35)
    : D - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
  const carcassCenterZ = mod.hasCountertop ? -12 : -9;
  const carcassBaseY = plinthH;

  // Left & Right sides
  pushLocal(-W / 2 + t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, t, carcassH, carcassD, 'body');
  pushLocal(W / 2 - t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, t, carcassH, carcassD, 'body');

  // Bottom & Top
  const innerW = Math.max(80, W - t * 2);
  pushLocal(0, carcassBaseY + t / 2, carcassCenterZ, innerW, t, carcassD, 'body');
  if (!mod.hasCountertop) {
    pushLocal(0, carcassBaseY + carcassH - t / 2, carcassCenterZ, innerW, t, carcassD, 'body');
  }

  // Divider for wide wardrobes / cabinets
  const hasDivider = mod.kind === 'wardrobe-sliding' || W >= 1200;
  if (hasDivider) {
    pushLocal(0, carcassBaseY + carcassH / 2, carcassCenterZ - 15, t, carcassH - t * 2, Math.max(80, carcassD - 60), 'body');
  }

  // Shelves
  if (mod.shelfCount > 0) {
    const usableH = carcassH - t * 2;
    const shelfD = Math.max(100, carcassD - 36);
    const shelfW = hasDivider ? innerW / 2 - t / 2 : innerW;
    const shelfX = hasDivider ? -innerW / 4 - t / 4 : 0;
    for (let s = 1; s <= mod.shelfCount; s++) {
      const sy = carcassBaseY + t + (usableH / (mod.shelfCount + 1)) * s;
      pushLocal(shelfX, sy, carcassCenterZ - 8, shelfW, t, shelfD, 'body');
    }
  }

  // Plinth
  if (mod.hasPlinth) {
    pushLocal(0, plinthH / 2, carcassCenterZ - 20, W - 4, plinthH, Math.max(120, carcassD - 55), 'body');
  }

  // Countertop
  if (mod.hasCountertop) {
    pushLocal(0, H - topThick / 2, 0, W, topThick, D, 'top');
  }

  // Doors or Drawers
  const frontZ = carcassCenterZ + carcassD / 2 + 10;
  if (mod.doorCount > 0 && !mod.hasOven) {
    const gap = 3;
    const doorW = (W - gap * (mod.doorCount + 1)) / mod.doorCount;
    for (let i = 0; i < mod.doorCount; i++) {
      const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
      pushLocal(dx, carcassBaseY + carcassH / 2, frontZ, doorW, carcassH - 4, 18, 'front');
    }
  } else if (mod.drawerCount > 0) {
    const gap = 3;
    const eachH = (carcassH - gap * (mod.drawerCount + 1)) / mod.drawerCount;
    for (let i = 0; i < mod.drawerCount; i++) {
      const cy = carcassBaseY + gap + eachH / 2 + i * (eachH + gap);
      pushLocal(0, cy, frontZ, W - 4, eachH, 18, 'front');
    }
  }

  return boxes;
}

export function isPointInsideLocalCut(p: Vec3Mm, section: SectionConfig): boolean {
  if (!section.enabled || section.mode !== 'local') return false;
  const r = section.localDiameterMm * 0.5;
  const dx = p.x - section.localCenter.x;
  const dy = p.y - section.localCenter.y;
  const dz = p.z - section.localCenter.z;
  if (section.localShape === 'sphere') {
    return Math.hypot(dx, dy, dz) <= r;
  }
  if (section.localShape === 'box') {
    return Math.abs(dx) <= r && Math.abs(dy) <= r && Math.abs(dz) <= r;
  }
  return Math.hypot(dx, dz) <= r && Math.abs(dy) <= r;
}

export function isBoxClippedByPlane(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'w' | 'h' | 'd' | 'rotY'>,
  plane: PlaneMm,
): 'kept' | 'clipped' | 'cut' {
  const rad = (box.rotY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;

  let pos = 0;
  let neg = 0;
  for (const [sx, sy, sz] of BOX_CORNERS) {
    const vx = box.cx + sx * hx * cos + sz * hz * sin;
    const vy = box.cy + sy * hy;
    const vz = box.cz - sx * hx * sin + sz * hz * cos;
    const sd = (vx - plane.px) * plane.nx + (vy - plane.py) * plane.ny + (vz - plane.pz) * plane.nz;
    if (sd >= 0) pos++;
    else neg++;
  }
  if (neg === 0) return 'kept';
  if (pos === 0) return 'clipped';
  return 'cut';
}

/**
 * Clips a 3D convex polygon against the half-space (P - planePt) . normal >= 0.
 */
export function clipPolygonByHalfSpace(
  poly: Vec3Mm[],
  planePt: Vec3Mm,
  normal: Vec3Mm,
): Vec3Mm[] {
  if (poly.length < 3) return [];
  const out: Vec3Mm[] = [];
  const dist = (p: Vec3Mm) =>
    (p.x - planePt.x) * normal.x +
    (p.y - planePt.y) * normal.y +
    (p.z - planePt.z) * normal.z;

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = dist(a);
    const db = dist(b);
    const ina = da >= -1e-4;
    const inb = db >= -1e-4;
    if (ina && inb) {
      out.push(b);
    } else if (ina && !inb) {
      const t = da / (da - db);
      out.push({
        x: a.x + t * (b.x - a.x),
        y: a.y + t * (b.y - a.y),
        z: a.z + t * (b.z - a.z),
      });
    } else if (!ina && inb) {
      const t = da / (da - db);
      out.push({
        x: a.x + t * (b.x - a.x),
        y: a.y + t * (b.y - a.y),
        z: a.z + t * (b.z - a.z),
      });
      out.push(b);
    }
  }
  return out;
}

export function isBoxIntersectingLocalCut(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'w' | 'h' | 'd' | 'rotY'>,
  section: SectionConfig,
): boolean {
  if (!section.enabled || section.mode !== 'local') return false;
  const rad = (-box.rotY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = section.localCenter.x - box.cx;
  const dy = section.localCenter.y - box.cy;
  const dz = section.localCenter.z - box.cz;
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;
  const cx = Math.max(-hx, Math.min(hx, lx));
  const cy = Math.max(-hy, Math.min(hy, dy));
  const cz = Math.max(-hz, Math.min(hz, lz));
  const distSq = (lx - cx) * (lx - cx) + (dy - cy) * (dy - cy) + (lz - cz) * (lz - cz);
  const r = section.localDiameterMm * 0.5;
  return distSq <= r * r + 1;
}

function worldToModLocal(mod: SceneModule, p: Vec3Mm): Vec3Mm {
  const rad = (-mod.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - mod.x;
  const dy = p.y - mod.y;
  const dz = p.z - mod.z;
  return {
    x: dx * cos + dz * sin,
    y: dy,
    z: -dx * sin + dz * cos,
  };
}

function modLocalToWorld(mod: SceneModule, l: Vec3Mm): Vec3Mm {
  const rad = (mod.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: Math.round(mod.x + l.x * cos + l.z * sin),
    y: Math.round(mod.y + l.y),
    z: Math.round(mod.z - l.x * sin + l.z * cos),
  };
}

function modDirLocalToWorld(mod: SceneModule, d: Vec3Mm): Vec3Mm {
  const rad = (mod.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const wx = d.x * cos + d.z * sin;
  const wy = d.y;
  const wz = -d.x * sin + d.z * cos;
  const len = Math.hypot(wx, wy, wz) || 1;
  return { x: wx / len, y: wy / len, z: wz / len };
}

/**
 * Rapid Overall Module Dimension:
 * Given a clicked point + face normal on a module and current drag cursor point,
 * picks the full W/H/D module edge parallel to the clicked face and pushes the
 * dimension line strictly OUTWARD away from the module edge as the user drags.
 */
export function computeRapidModuleOverallDim(
  mod: SceneModule,
  hitWorld: Vec3Mm,
  hitNormalWorld: Vec3Mm,
  dragWorld: Vec3Mm,
): {
  p1: Vec3Mm;
  p2: Vec3Mm;
  offsetVec: Vec3Mm;
  offsetMm: number;
  axis: 'w' | 'h' | 'd';
} {
  const hl = worldToModLocal(mod, hitWorld);
  const dl = worldToModLocal(mod, dragWorld);
  const rad = (-mod.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const nl = {
    x: hitNormalWorld.x * cos + hitNormalWorld.z * sin,
    y: hitNormalWorld.y,
    z: -hitNormalWorld.x * sin + hitNormalWorld.z * cos,
  };

  const vx = dl.x - hl.x;
  const vy = dl.y - hl.y;
  const vz = dl.z - hl.z;

  const anx = Math.abs(nl.x);
  const any = Math.abs(nl.y);
  const anz = Math.abs(nl.z);

  const hx = mod.w * 0.5;
  const hz = mod.d * 0.5;

  let lp1: Vec3Mm;
  let lp2: Vec3Mm;
  let lOffDir: Vec3Mm;
  let offDist = 110;
  let axis: 'w' | 'h' | 'd' = 'w';

  if (anz >= anx && anz >= any) {
    // Front/back face: drag vertically -> W width dimension offset along Y; drag horizontally -> H height offset along X
    const faceZ = nl.z >= 0 ? hz : -hz;
    if (Math.abs(vy) >= Math.abs(vx)) {
      axis = 'w';
      const signY = vy >= 0 ? 1 : -1;
      const edgeY = signY >= 0 ? mod.h : 0;
      lp1 = { x: -hx, y: edgeY, z: faceZ };
      lp2 = { x: hx, y: edgeY, z: faceZ };
      lOffDir = { x: 0, y: signY, z: 0 };
      const dragOut = (dl.y - hl.y) * signY;
      const pastEdge = (dl.y - edgeY) * signY;
      offDist = Math.max(60, pastEdge, dragOut);
    } else {
      axis = 'h';
      const signX = vx >= 0 ? 1 : -1;
      const edgeX = signX >= 0 ? hx : -hx;
      lp1 = { x: edgeX, y: 0, z: faceZ };
      lp2 = { x: edgeX, y: mod.h, z: faceZ };
      lOffDir = { x: signX, y: 0, z: 0 };
      const dragOut = (dl.x - hl.x) * signX;
      const pastEdge = (dl.x - edgeX) * signX;
      offDist = Math.max(60, pastEdge, dragOut);
    }
  } else if (anx >= any) {
    // Left/right face: drag vertically -> D depth; drag along Z -> H height
    const faceX = nl.x >= 0 ? hx : -hx;
    if (Math.abs(vy) >= Math.abs(vz)) {
      axis = 'd';
      const signY = vy >= 0 ? 1 : -1;
      const edgeY = signY >= 0 ? mod.h : 0;
      lp1 = { x: faceX, y: edgeY, z: -hz };
      lp2 = { x: faceX, y: edgeY, z: hz };
      lOffDir = { x: 0, y: signY, z: 0 };
      const dragOut = (dl.y - hl.y) * signY;
      const pastEdge = (dl.y - edgeY) * signY;
      offDist = Math.max(60, pastEdge, dragOut);
    } else {
      axis = 'h';
      const signZ = vz >= 0 ? 1 : -1;
      const edgeZ = signZ >= 0 ? hz : -hz;
      lp1 = { x: faceX, y: 0, z: edgeZ };
      lp2 = { x: faceX, y: mod.h, z: edgeZ };
      lOffDir = { x: 0, y: 0, z: signZ };
      const dragOut = (dl.z - hl.z) * signZ;
      const pastEdge = (dl.z - edgeZ) * signZ;
      offDist = Math.max(60, pastEdge, dragOut);
    }
  } else {
    // Top/bottom face: drag along Z -> W width; drag along X -> D depth
    const faceY = nl.y >= 0 ? mod.h : 0;
    if (Math.abs(vz) >= Math.abs(vx)) {
      axis = 'w';
      const signZ = vz >= 0 ? 1 : -1;
      const edgeZ = signZ >= 0 ? hz : -hz;
      lp1 = { x: -hx, y: faceY, z: edgeZ };
      lp2 = { x: hx, y: faceY, z: edgeZ };
      lOffDir = { x: 0, y: 0, z: signZ };
      const dragOut = (dl.z - hl.z) * signZ;
      const pastEdge = (dl.z - edgeZ) * signZ;
      offDist = Math.max(60, pastEdge, dragOut);
    } else {
      axis = 'd';
      const signX = vx >= 0 ? 1 : -1;
      const edgeX = signX >= 0 ? hx : -hx;
      lp1 = { x: edgeX, y: faceY, z: -hz };
      lp2 = { x: edgeX, y: faceY, z: hz };
      lOffDir = { x: signX, y: 0, z: 0 };
      const dragOut = (dl.x - hl.x) * signX;
      const pastEdge = (dl.x - edgeX) * signX;
      offDist = Math.max(60, pastEdge, dragOut);
    }
  }

  return {
    p1: modLocalToWorld(mod, lp1),
    p2: modLocalToWorld(mod, lp2),
    offsetVec: modDirLocalToWorld(mod, lOffDir),
    offsetMm: Math.round(offDist),
    axis,
  };
}

export interface RowLevelOverallDimItem {
  moduleId: string;
  p1: Vec3Mm;
  p2: Vec3Mm;
  offsetVec: Vec3Mm;
  offsetMm: number;
  sortDist: number;
}

/**
 * Finds all visible sibling modules aligned on the same row/level as `anchorMod`,
 * ordered outward from `anchorMod`, with matching extension plane so the resulting
 * dimensions form a single aligned GOST chain dimension ("цепной размер").
 */
export function computeRowLevelOverallDims(
  anchorMod: SceneModule,
  modules: SceneModule[],
  anchorRes: {
    p1: Vec3Mm;
    p2: Vec3Mm;
    offsetVec: Vec3Mm;
    offsetMm: number;
    axis: 'w' | 'h' | 'd';
  },
): RowLevelOverallDimItem[] {
  const anchorDimPt: Vec3Mm = {
    x: anchorRes.p1.x + anchorRes.offsetVec.x * anchorRes.offsetMm,
    y: anchorRes.p1.y + anchorRes.offsetVec.y * anchorRes.offsetMm,
    z: anchorRes.p1.z + anchorRes.offsetVec.z * anchorRes.offsetMm,
  };
  const anchorP1Loc = worldToModLocal(anchorMod, anchorRes.p1);
  const radNeg = (-anchorMod.rotationY * Math.PI) / 180;
  const cN = Math.cos(radNeg);
  const sN = Math.sin(radNeg);
  const offLoc = {
    x: anchorRes.offsetVec.x * cN + anchorRes.offsetVec.z * sN,
    y: anchorRes.offsetVec.y,
    z: -anchorRes.offsetVec.x * sN + anchorRes.offsetVec.z * cN,
  };

  const results: RowLevelOverallDimItem[] = [];

  for (const m of modules) {
    if (!m.visible || m.id === anchorMod.id) continue;
    const rotDiff = Math.abs((((m.rotationY - anchorMod.rotationY) % 360) + 540) % 360 - 180);
    if (rotDiff > 8) continue;

    const dLoc = worldToModLocal(anchorMod, { x: m.x, y: m.y, z: m.z });
    const sameTier =
      Math.abs(m.y - anchorMod.y) <= 220 ||
      Math.abs(m.y + m.h - (anchorMod.y + anchorMod.h)) <= 220;

    let lp1: Vec3Mm | null = null;
    let lp2: Vec3Mm | null = null;
    let sortDist = 0;

    if (anchorRes.axis === 'w') {
      const alignedPerpZ = Math.abs(dLoc.z) <= Math.max(360, (anchorMod.d + m.d) * 0.45);
      if (!sameTier || !alignedPerpZ) continue;
      const edgeY = Math.abs(offLoc.y) > 0.5 ? (offLoc.y >= 0 ? m.h : 0) : Math.max(0, Math.min(m.h, anchorP1Loc.y));
      const edgeZ =
        Math.abs(offLoc.z) > 0.5
          ? offLoc.z >= 0
            ? m.d * 0.5
            : -m.d * 0.5
          : anchorP1Loc.z >= 0
            ? m.d * 0.5
            : -m.d * 0.5;
      lp1 = { x: -m.w * 0.5, y: edgeY, z: edgeZ };
      lp2 = { x: m.w * 0.5, y: edgeY, z: edgeZ };
      sortDist = Math.abs(dLoc.x);
    } else if (anchorRes.axis === 'd') {
      const alignedPerpX = Math.abs(dLoc.x) <= Math.max(360, (anchorMod.w + m.w) * 0.45);
      if (!sameTier || !alignedPerpX) continue;
      const edgeY = Math.abs(offLoc.y) > 0.5 ? (offLoc.y >= 0 ? m.h : 0) : Math.max(0, Math.min(m.h, anchorP1Loc.y));
      const edgeX =
        Math.abs(offLoc.x) > 0.5
          ? offLoc.x >= 0
            ? m.w * 0.5
            : -m.w * 0.5
          : anchorP1Loc.x >= 0
            ? m.w * 0.5
            : -m.w * 0.5;
      lp1 = { x: edgeX, y: edgeY, z: -m.d * 0.5 };
      lp2 = { x: edgeX, y: edgeY, z: m.d * 0.5 };
      sortDist = Math.abs(dLoc.z);
    } else {
      // 'h' vertical chain (modules stacked vertically in the same column)
      const sameCol =
        Math.abs(dLoc.x) <= Math.max(220, Math.abs(anchorMod.w - m.w) * 0.6 + 60) &&
        Math.abs(dLoc.z) <= Math.max(280, Math.abs(anchorMod.d - m.d) * 0.6 + 60);
      if (!sameCol || Math.abs(m.y - anchorMod.y) < 40) continue;
      const edgeX =
        Math.abs(offLoc.x) > 0.5
          ? offLoc.x >= 0
            ? m.w * 0.5
            : -m.w * 0.5
          : anchorP1Loc.x >= 0
            ? m.w * 0.5
            : -m.w * 0.5;
      const edgeZ =
        Math.abs(offLoc.z) > 0.5
          ? offLoc.z >= 0
            ? m.d * 0.5
            : -m.d * 0.5
          : anchorP1Loc.z >= 0
            ? m.d * 0.5
            : -m.d * 0.5;
      lp1 = { x: edgeX, y: 0, z: edgeZ };
      lp2 = { x: edgeX, y: m.h, z: edgeZ };
      sortDist = Math.abs(m.y - anchorMod.y);
    }

    const wp1 = modLocalToWorld(m, lp1);
    const wp2 = modLocalToWorld(m, lp2);
    const projectedOff =
      (anchorDimPt.x - wp1.x) * anchorRes.offsetVec.x +
      (anchorDimPt.y - wp1.y) * anchorRes.offsetVec.y +
      (anchorDimPt.z - wp1.z) * anchorRes.offsetVec.z;

    results.push({
      moduleId: m.id,
      p1: wp1,
      p2: wp2,
      offsetVec: anchorRes.offsetVec,
      offsetMm: Math.max(25, Math.round(projectedOff)),
      sortDist,
    });
  }

  results.sort((a, b) => a.sortDist - b.sortDist);
  return results;
}

export interface InteriorCrossedElement {
  p1: Vec3Mm;
  p2: Vec3Mm;
  mid: Vec3Mm;
  thicknessMm: number;
  oppositeDirWorld: Vec3Mm;
}

/**
 * Rapid Interior Fill Dimensioning:
 * Casts an interior probe segment across structural panels inside `mod`.
 * Emits sequential clear-gap intervals strictly between solid panel boundaries
 * along ONE aligned line with breaks across every encountered shelf/divider,
 * and collects crossed interior elements (shelves/dividers) for optional
 * opposite-side thickness callouts.
 */
export function computeInteriorFillChain(
  mod: SceneModule,
  startWorld: Vec3Mm,
  endWorld: Vec3Mm,
): {
  segments: Array<{ p1: Vec3Mm; p2: Vec3Mm; lengthMm: number }>;
  liveTail: { p1: Vec3Mm; p2: Vec3Mm; lengthMm: number } | null;
  crossedElements: InteriorCrossedElement[];
  snappedStartWorld: Vec3Mm;
  snappedEndWorld: Vec3Mm;
  dirWorld: Vec3Mm;
  offsetVec: Vec3Mm;
  oppositeDirWorld: Vec3Mm;
} {
  const sLoc = worldToModLocal(mod, startWorld);
  const eLoc = worldToModLocal(mod, endWorld);

  const rawDx = eLoc.x - sLoc.x;
  const rawDy = eLoc.y - sLoc.y;
  const rawDz = eLoc.z - sLoc.z;
  const rawLen = Math.hypot(rawDx, rawDy, rawDz);
  const defaultOpp = modDirLocalToWorld(mod, { x: 1, y: 0, z: 0 });
  if (rawLen < 8) {
    return {
      segments: [],
      liveTail: null,
      crossedElements: [],
      snappedStartWorld: startWorld,
      snappedEndWorld: endWorld,
      dirWorld: modDirLocalToWorld(mod, { x: 0, y: 1, z: 0 }),
      offsetVec: modDirLocalToWorld(mod, { x: 0, y: 0, z: 1 }),
      oppositeDirWorld: defaultOpp,
    };
  }

  const carcassD = mod.hasCountertop
    ? Math.max(200, mod.d - 35)
    : mod.d - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
  const carcassCenterZ = mod.hasCountertop ? -12 : -9;
  const frontVisibleZ = Math.round(
    Math.max(sLoc.z, Math.min(mod.d * 0.5 + 4, carcassCenterZ + carcassD * 0.5 + 4)),
  );
  const interiorProbeZ = carcassCenterZ - 15;

  const ax = Math.abs(rawDx);
  const ay = Math.abs(rawDy);
  const az = Math.abs(rawDz);

  let dirLoc: Vec3Mm;
  let offLoc: Vec3Mm;
  let oppLoc: Vec3Mm;
  let dx = 0;
  let dy = 0;
  let dz = 0;
  let lineAnchorLoc: Vec3Mm;
  let rayOrigLoc: Vec3Mm;
  let outerMinAlongAxis = 0;
  let outerMaxAlongAxis = 0;

  if (ax >= ay && ax >= az) {
    // Horizontal across width (crosses vertical dividers & side walls)
    const sign = rawDx >= 0 ? 1 : -1;
    dirLoc = { x: sign, y: 0, z: 0 };
    offLoc = { x: 0, y: 0, z: 1 };
    oppLoc = { x: 0, y: -1, z: 0 }; // gap labels sit above (+Y), so element callouts go below (-Y)
    dx = rawDx;
    const clampedY = Math.max(24, Math.min(mod.h - 24, sLoc.y));
    lineAnchorLoc = { x: sLoc.x, y: clampedY, z: frontVisibleZ };
    rayOrigLoc = { x: sLoc.x, y: clampedY, z: interiorProbeZ };
    outerMinAlongAxis = -mod.w * 0.5;
    outerMaxAlongAxis = mod.w * 0.5;
  } else if (ay >= az) {
    // Vertical across height (crosses shelves, drawers, bottom/top)
    const sign = rawDy >= 0 ? 1 : -1;
    dirLoc = { x: 0, y: sign, z: 0 };
    offLoc = { x: 0, y: 0, z: 1 };
    oppLoc = { x: 1, y: 0, z: 0 }; // gap labels sit left (-X), so element callouts go right (+X)
    dy = rawDy;
    const clampedX = Math.max(-mod.w * 0.5 + 22, Math.min(mod.w * 0.5 - 22, sLoc.x));
    lineAnchorLoc = { x: clampedX, y: sLoc.y, z: frontVisibleZ };
    rayOrigLoc = { x: clampedX, y: sLoc.y, z: interiorProbeZ };
    outerMinAlongAxis = 0;
    outerMaxAlongAxis = mod.h;
  } else {
    // Depth across Z
    const sign = rawDz >= 0 ? 1 : -1;
    dirLoc = { x: 0, y: 0, z: sign };
    offLoc = { x: 0, y: 1, z: 0 };
    oppLoc = { x: 0, y: -1, z: 0 };
    dz = rawDz;
    const clampedX = Math.max(-mod.w * 0.5 + 22, Math.min(mod.w * 0.5 - 22, sLoc.x));
    const clampedY = Math.max(24, Math.min(mod.h - 24, sLoc.y));
    lineAnchorLoc = { x: clampedX, y: clampedY, z: sLoc.z };
    rayOrigLoc = { x: clampedX, y: clampedY, z: sLoc.z };
    outerMinAlongAxis = -mod.d * 0.5;
    outerMaxAlongAxis = mod.d * 0.5;
  }

  const endAligned: Vec3Mm = {
    x: lineAnchorLoc.x + dx,
    y: lineAnchorLoc.y + dy,
    z: lineAnchorLoc.z + dz,
  };
  const rayLen = Math.hypot(dx, dy, dz);

  // Convert structural boxes back into mod-local coordinates
  const bodyBoxes = getModuleStructuralBoxes(mod)
    .filter((b) => b.role === 'body' || b.role === 'top')
    .map((b) => {
      const c = worldToModLocal(mod, { x: b.cx, y: b.cy, z: b.cz });
      return { cx: c.x, cy: c.y, cz: c.z, w: b.w, h: b.h, d: b.d };
    });

  // Intersect ray P(t) = rayOrigLoc + dirLoc * t against each body box slab
  const solidIntervals: Array<{ t0: number; t1: number }> = [];
  for (const box of bodyBoxes) {
    const mins = [box.cx - box.w * 0.5, box.cy - box.h * 0.5, box.cz - box.d * 0.5];
    const maxs = [box.cx + box.w * 0.5, box.cy + box.h * 0.5, box.cz + box.d * 0.5];
    const orig = [rayOrigLoc.x, rayOrigLoc.y, rayOrigLoc.z];
    const dArr = [dirLoc.x, dirLoc.y, dirLoc.z];

    let tMin = -1e6;
    let tMax = 1e6;
    let hit = true;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(dArr[k]) < 1e-6) {
        if (orig[k] < mins[k] - 1 || orig[k] > maxs[k] + 1) {
          hit = false;
          break;
        }
      } else {
        let a = (mins[k] - orig[k]) / dArr[k];
        let b = (maxs[k] - orig[k]) / dArr[k];
        if (a > b) {
          const tmp = a;
          a = b;
          b = tmp;
        }
        tMin = Math.max(tMin, a);
        tMax = Math.min(tMax, b);
        if (tMin > tMax) {
          hit = false;
          break;
        }
      }
    }
    if (hit && tMax > -60 && tMin < rayLen) {
      solidIntervals.push({ t0: tMin, t1: tMax });
    }
  }

  solidIntervals.sort((a, b) => a.t0 - b.t0);
  const merged: Array<{ t0: number; t1: number }> = [];
  for (const iv of solidIntervals) {
    const prev = merged[merged.length - 1];
    if (prev && iv.t0 <= prev.t1 + 1.5) {
      prev.t1 = Math.max(prev.t1, iv.t1);
    } else {
      merged.push({ ...iv });
    }
  }

  // Snap start cursor to the inner face of the starting boundary wall if started inside or right next to it
  let cursorT = 0;
  for (const iv of merged) {
    if (iv.t0 <= 22 && iv.t1 >= -36 && iv.t1 < rayLen) {
      if (iv.t1 >= -36 && iv.t1 <= 28) {
        cursorT = iv.t1;
      } else if (iv.t0 <= 0 && iv.t1 > 0) {
        cursorT = Math.max(cursorT, iv.t1);
      }
    }
  }

  const ptAt = (t: number): Vec3Mm => ({
    x: lineAnchorLoc.x + dirLoc.x * t,
    y: lineAnchorLoc.y + dirLoc.y * t,
    z: lineAnchorLoc.z + dirLoc.z * t,
  });

  const axisCoordAt = (t: number): number => {
    const p = ptAt(t);
    if (Math.abs(dirLoc.x) > 0.5) return p.x;
    if (Math.abs(dirLoc.y) > 0.5) return p.y;
    return p.z;
  };

  const oppositeDirWorld = modDirLocalToWorld(mod, oppLoc);
  const segments: Array<{ p1: Vec3Mm; p2: Vec3Mm; lengthMm: number }> = [];
  const crossedElements: InteriorCrossedElement[] = [];
  let liveTail: { p1: Vec3Mm; p2: Vec3Mm; lengthMm: number } | null = null;
  let endedInsidePanel = false;

  for (const iv of merged) {
    if (iv.t1 <= cursorT + 1) continue;
    if (iv.t0 >= rayLen) break;

    if (iv.t0 > cursorT + 6) {
      const len = Math.round(iv.t0 - cursorT);
      segments.push({
        p1: modLocalToWorld(mod, ptAt(cursorT)),
        p2: modLocalToWorld(mod, ptAt(iv.t0)),
        lengthMm: len,
      });
    }

    // If probe exits far side of this solid obstacle, jump cursor to exit face & record crossed interior element
    if (rayLen > iv.t1 + 1.5) {
      const c0 = axisCoordAt(iv.t0);
      const c1 = axisCoordAt(iv.t1);
      const midC = (c0 + c1) * 0.5;
      const isInteriorPanel =
        midC > outerMinAlongAxis + 22 && midC < outerMaxAlongAxis - 22;
      const thick = Math.round(iv.t1 - iv.t0);
      if (isInteriorPanel && thick >= 4 && thick <= 80) {
        crossedElements.push({
          p1: modLocalToWorld(mod, ptAt(iv.t0)),
          p2: modLocalToWorld(mod, ptAt(iv.t1)),
          mid: modLocalToWorld(mod, ptAt((iv.t0 + iv.t1) * 0.5)),
          thicknessMm: thick,
          oppositeDirWorld,
        });
      }
      cursorT = iv.t1;
    } else {
      // Probe ended inside this panel/wall -> stop cleanly at its inner edge; do NOT dimension inside thickness
      endedInsidePanel = true;
      cursorT = rayLen;
      break;
    }
  }

  if (!endedInsidePanel && rayLen - cursorT >= 10) {
    // Check if there's an enclosing inner wall face just ahead within 24mm to snap cleanly
    let snapEndT = rayLen;
    for (const iv of merged) {
      if (iv.t0 > cursorT + 8 && Math.abs(iv.t0 - rayLen) <= 22) {
        snapEndT = iv.t0;
        break;
      }
    }
    liveTail = {
      p1: modLocalToWorld(mod, ptAt(cursorT)),
      p2: modLocalToWorld(mod, ptAt(snapEndT)),
      lengthMm: Math.round(snapEndT - cursorT),
    };
  }

  return {
    segments,
    liveTail,
    crossedElements,
    snappedStartWorld: modLocalToWorld(mod, ptAt(0)),
    snappedEndWorld: modLocalToWorld(mod, endAligned),
    dirWorld: modDirLocalToWorld(mod, dirLoc),
    offsetVec: modDirLocalToWorld(mod, offLoc),
    oppositeDirWorld,
  };
}
