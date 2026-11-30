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

  // Shelves
  if (mod.shelfCount > 0) {
    const usableH = carcassH - t * 2;
    const shelfD = Math.max(100, carcassD - 36);
    for (let s = 1; s <= mod.shelfCount; s++) {
      const sy = carcassBaseY + t + (usableH / (mod.shelfCount + 1)) * s;
      pushLocal(0, sy, carcassCenterZ - 8, innerW, t, shelfD, 'body');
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
