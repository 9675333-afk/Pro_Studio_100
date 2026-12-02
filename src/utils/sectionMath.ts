import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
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
  frontProfileId?: string;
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
    frontProfileId?: string,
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
      ...(frontProfileId ? { frontProfileId } : {}),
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
  const isMilled =
    (mod.frontStyle ?? 'profile-classic') === 'profile-classic' &&
    mod.kind !== 'wardrobe-sliding' &&
    mod.kind !== 'wall-glass';
  const activeProfId = isMilled ? (mod.frontProfileId ?? 'fiesta-classic') : undefined;
  const activeProf = activeProfId
    ? (FACADE_PROFILE_MAP[activeProfId] ?? FACADE_PROFILE_MAP['fiesta-classic'])
    : null;
  const frontThick = activeProf ? activeProf.thicknessMm : 18;
  const frontZ = carcassCenterZ + carcassD / 2 + 10;
  if (mod.doorCount > 0 && !mod.hasOven) {
    const gap = 3;
    const doorW = (W - gap * (mod.doorCount + 1)) / mod.doorCount;
    for (let i = 0; i < mod.doorCount; i++) {
      const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
      pushLocal(
        dx,
        carcassBaseY + carcassH / 2,
        isMilled ? frontZ + 2 : frontZ,
        doorW,
        carcassH - 4,
        frontThick,
        'front',
        activeProfId,
      );
    }
  } else if (mod.drawerCount > 0) {
    const gap = 3;
    const eachH = (carcassH - gap * (mod.drawerCount + 1)) / mod.drawerCount;
    for (let i = 0; i < mod.drawerCount; i++) {
      const cy = carcassBaseY + gap + eachH / 2 + i * (eachH + gap);
      pushLocal(
        0,
        cy,
        isMilled ? frontZ + 2 : frontZ,
        W - 4,
        eachH,
        frontThick,
        'front',
        activeProfId,
      );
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

/**
 * Clips a 3D line segment [a, b] against the half-space (P - planePt) . normal >= 0.
 */
export function clipSegmentByHalfSpace(
  a: Vec3Mm,
  b: Vec3Mm,
  planePt: Vec3Mm,
  normal: Vec3Mm,
): [Vec3Mm, Vec3Mm] | null {
  const da =
    (a.x - planePt.x) * normal.x + (a.y - planePt.y) * normal.y + (a.z - planePt.z) * normal.z;
  const db =
    (b.x - planePt.x) * normal.x + (b.y - planePt.y) * normal.y + (b.z - planePt.z) * normal.z;
  const eps = -1e-4;
  if (da < eps && db < eps) return null;
  if (da >= eps && db >= eps) return [a, b];
  const t = da / (da - db);
  const inter: Vec3Mm = {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    z: a.z + t * (b.z - a.z),
  };
  return da >= eps ? [a, inter] : [inter, b];
}

function boxLocalToWorld(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'rotY'>,
  lx: number,
  ly: number,
  lz: number,
): Vec3Mm {
  const rad = ((box.rotY ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: box.cx + lx * cos + lz * sin,
    y: box.cy + ly,
    z: box.cz - lx * sin + lz * cos,
  };
}

/**
 * Returns the faces of an oriented 3D box visible to an isometric camera from (+X, +Y, +Z).
 */
export function getBoxVisibleFaces(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'w' | 'h' | 'd' | 'rotY'>,
): Array<{ key: 'top' | 'front' | 'right' | 'bottom' | 'back' | 'left'; pts: Vec3Mm[] }> {
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;
  const rad = ((box.rotY ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const defs: Array<{
    key: 'top' | 'front' | 'right' | 'bottom' | 'back' | 'left';
    n: Vec3Mm;
    corners: Array<[number, number, number]>;
  }> = [
    {
      key: 'top',
      n: { x: 0, y: 1, z: 0 },
      corners: [
        [-hx, hy, -hz],
        [hx, hy, -hz],
        [hx, hy, hz],
        [-hx, hy, hz],
      ],
    },
    {
      key: 'bottom',
      n: { x: 0, y: -1, z: 0 },
      corners: [
        [-hx, -hy, hz],
        [hx, -hy, hz],
        [hx, -hy, -hz],
        [-hx, -hy, -hz],
      ],
    },
    {
      key: 'front',
      n: { x: 0, y: 0, z: 1 },
      corners: [
        [-hx, -hy, hz],
        [hx, -hy, hz],
        [hx, hy, hz],
        [-hx, hy, hz],
      ],
    },
    {
      key: 'back',
      n: { x: 0, y: 0, z: -1 },
      corners: [
        [hx, -hy, -hz],
        [-hx, -hy, -hz],
        [-hx, hy, -hz],
        [hx, hy, -hz],
      ],
    },
    {
      key: 'right',
      n: { x: 1, y: 0, z: 0 },
      corners: [
        [hx, -hy, hz],
        [hx, -hy, -hz],
        [hx, hy, -hz],
        [hx, hy, hz],
      ],
    },
    {
      key: 'left',
      n: { x: -1, y: 0, z: 0 },
      corners: [
        [-hx, -hy, -hz],
        [-hx, -hy, hz],
        [-hx, hy, hz],
        [-hx, hy, -hz],
      ],
    },
  ];

  const out: Array<{ key: 'top' | 'front' | 'right' | 'bottom' | 'back' | 'left'; pts: Vec3Mm[] }> =
    [];
  for (const f of defs) {
    const wnx = f.n.x * cos + f.n.z * sin;
    const wny = f.n.y;
    const wnz = -f.n.x * sin + f.n.z * cos;
    if (wnx + wny + wnz > 1e-4) {
      out.push({
        key: f.key,
        pts: f.corners.map(([lx, ly, lz]) => boxLocalToWorld(box, lx, ly, lz)),
      });
    }
  }
  return out;
}

function getScaledMilledProfileRings(wMm: number, hMm: number, dMm: number, profileId: string) {
  const defProfile = FACADE_PROFILE_MAP[profileId] ?? FACADE_PROFILE_MAP['fiesta-classic'];
  const frameW = defProfile.frameWidthMm;
  const minDim = Math.min(wMm, hMm);
  const scale =
    minDim < frameW * 2 + 20 ? Math.max(0.25, (minDim - 20) / (frameW * 2 + 20)) : 1.0;
  const zScale = dMm / Math.max(1, defProfile.thicknessMm);
  return defProfile.rings.map((r, idx) => {
    const isInnerOrOuter = idx === 0 || r.d === 0 || r.d >= frameW;
    const dVal = isInnerOrOuter
      ? r.d >= frameW
        ? Math.min(wMm / 2 - 10, r.d * scale)
        : r.d
      : r.d * scale;
    return {
      d: dVal,
      h: r.h * zScale,
    };
  });
}

/**
 * Generates 3D concentric milling loops and 45-degree corner miter segments
 * on the front relief of a milled facade box.
 */
export function getMilledFacadeFeatureLines(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'w' | 'h' | 'd' | 'rotY' | 'frontProfileId'> & {
    role?: StructuralBox['role'];
  },
): { ringLoops: Vec3Mm[][]; miterSegments: Array<[Vec3Mm, Vec3Mm]> } {
  if (!box.frontProfileId) {
    return { ringLoops: [], miterSegments: [] };
  }
  const scaledRings = getScaledMilledProfileRings(box.w, box.h, box.d, box.frontProfileId);
  const halfW = box.w * 0.5;
  const halfH = box.h * 0.5;
  const zBack = -box.d * 0.5;

  const worldRings: Vec3Mm[][] = scaledRings.map((r) => {
    const x0 = -halfW + r.d;
    const x1 = halfW - r.d;
    const y0 = -halfH + r.d;
    const y1 = halfH - r.d;
    const z = zBack + r.h;
    return [
      boxLocalToWorld(box, x0, y0, z),
      boxLocalToWorld(box, x1, y0, z),
      boxLocalToWorld(box, x1, y1, z),
      boxLocalToWorld(box, x0, y1, z),
    ];
  });

  // Skip the outer perimeter ring at d===0 (drawn as box front border)
  const ringLoops = worldRings.filter((_, idx) => scaledRings[idx].d > 0.25);

  // Corner 45-degree miter segments stepping along consecutive rings
  const miterSegments: Array<[Vec3Mm, Vec3Mm]> = [];
  for (let r = 0; r < worldRings.length - 1; r++) {
    const aRing = worldRings[r];
    const bRing = worldRings[r + 1];
    for (let c = 0; c < 4; c++) {
      const a = aRing[c];
      const b = bRing[c];
      if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 0.4) {
        miterSegments.push([a, b]);
      }
    }
  }

  return { ringLoops, miterSegments };
}

/**
 * Computes the exact cross-section polygon between a box (including milled facade recess/grooves
 * when `frontProfileId` is defined) and an arbitrary 3D section plane.
 */
export function computeMilledBoxPlaneIntersection(box: StructuralBox, plane: PlaneMm): Vec3Mm[] {
  if (!box.frontProfileId) {
    return computeBoxPlaneIntersection(box, plane);
  }

  const scaledRings = getScaledMilledProfileRings(box.w, box.h, box.d, box.frontProfileId);
  const halfW = box.w * 0.5;
  const halfH = box.h * 0.5;
  const zBack = -box.d * 0.5;

  const rings: Vec3Mm[][] = scaledRings.map((r) => {
    const x0 = -halfW + r.d;
    const x1 = halfW - r.d;
    const y0 = -halfH + r.d;
    const y1 = halfH - r.d;
    const z = zBack + r.h;
    return [
      boxLocalToWorld(box, x0, y0, z),
      boxLocalToWorld(box, x1, y0, z),
      boxLocalToWorld(box, x1, y1, z),
      boxLocalToWorld(box, x0, y1, z),
    ];
  });

  const b0 = boxLocalToWorld(box, -halfW, -halfH, zBack);
  const b1 = boxLocalToWorld(box, halfW, -halfH, zBack);
  const b2 = boxLocalToWorld(box, halfW, halfH, zBack);
  const b3 = boxLocalToWorld(box, -halfW, halfH, zBack);

  const tris: Array<[Vec3Mm, Vec3Mm, Vec3Mm]> = [];
  const pushQuad = (p0: Vec3Mm, p1: Vec3Mm, p2: Vec3Mm, p3: Vec3Mm) => {
    tris.push([p0, p1, p2], [p0, p2, p3]);
  };

  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r];
    const B = rings[r + 1];
    pushQuad(A[0], A[1], B[1], B[0]);
    pushQuad(A[1], A[2], B[2], B[1]);
    pushQuad(A[2], A[3], B[3], B[2]);
    pushQuad(A[3], A[0], B[0], B[3]);
  }
  const P = rings[rings.length - 1];
  pushQuad(P[0], P[1], P[2], P[3]);
  pushQuad(b0, b3, b2, b1);

  const R0 = rings[0];
  pushQuad(b0, b1, R0[1], R0[0]);
  pushQuad(b1, b2, R0[2], R0[1]);
  pushQuad(b2, b3, R0[3], R0[2]);
  pushQuad(b3, b0, R0[0], R0[3]);

  const rawDist = (p: Vec3Mm) => {
    const d = (p.x - plane.px) * plane.nx + (p.y - plane.py) * plane.ny + (p.z - plane.pz) * plane.nz;
    return Math.abs(d) < 1e-3 ? 1e-3 : d;
  };

  const segments: Array<[Vec3Mm, Vec3Mm]> = [];
  for (const [v0, v1, v2] of tris) {
    const d0 = rawDist(v0);
    const d1 = rawDist(v1);
    const d2 = rawDist(v2);
    const edges: Array<[Vec3Mm, number, Vec3Mm, number]> = [
      [v0, d0, v1, d1],
      [v1, d1, v2, d2],
      [v2, d2, v0, d0],
    ];
    const pts: Vec3Mm[] = [];
    for (const [a, da, b, db] of edges) {
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        const t = da / (da - db);
        pts.push({
          x: a.x + t * (b.x - a.x),
          y: a.y + t * (b.y - a.y),
          z: a.z + t * (b.z - a.z),
        });
      }
    }
    if (pts.length === 2 && Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y, pts[1].z - pts[0].z) > 0.05) {
      segments.push([pts[0], pts[1]]);
    }
  }

  if (segments.length < 3) {
    return computeBoxPlaneIntersection(box, plane);
  }

  // Chain segments into closed loops
  const used = new Array<boolean>(segments.length).fill(false);
  const loops: Vec3Mm[][] = [];
  const ptEq = (a: Vec3Mm, b: Vec3Mm) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.25;

  for (let startIdx = 0; startIdx < segments.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = true;
    const loop: Vec3Mm[] = [segments[startIdx][0], segments[startIdx][1]];

    let extended = true;
    while (extended) {
      extended = false;
      const tail = loop[loop.length - 1];
      let bestIdx = -1;
      let bestFlip = false;
      let bestDist = 0.25;
      for (let i = 0; i < segments.length; i++) {
        if (used[i]) continue;
        const [s0, s1] = segments[i];
        const d0 = Math.hypot(s0.x - tail.x, s0.y - tail.y, s0.z - tail.z);
        const d1 = Math.hypot(s1.x - tail.x, s1.y - tail.y, s1.z - tail.z);
        if (d0 < bestDist) {
          bestDist = d0;
          bestIdx = i;
          bestFlip = false;
        }
        if (d1 < bestDist) {
          bestDist = d1;
          bestIdx = i;
          bestFlip = true;
        }
      }
      if (bestIdx !== -1) {
        used[bestIdx] = true;
        const nextPt = bestFlip ? segments[bestIdx][0] : segments[bestIdx][1];
        if (!ptEq(nextPt, loop[0])) {
          loop.push(nextPt);
        }
        extended = true;
      }
    }

    if (loop.length >= 3) {
      loops.push(loop);
    }
  }

  if (loops.length === 0) {
    return computeBoxPlaneIntersection(box, plane);
  }
  loops.sort((a, b) => b.length - a.length);
  return loops[0];
}

/**
 * Topological back-to-front painter sort for axis-aligned structural boxes
 * viewed from isometric camera (+X, +Y, +Z).
 */
export function sortBoxesBackToFront<
  T extends { cx: number; cy: number; cz: number; w: number; h: number; d: number },
>(boxes: T[]): T[] {
  const n = boxes.length;
  if (n <= 1) return [...boxes];

  const bounds = boxes.map((b) => ({
    minX: b.cx - b.w * 0.5,
    maxX: b.cx + b.w * 0.5,
    minY: b.cy - b.h * 0.5,
    maxY: b.cy + b.h * 0.5,
    minZ: b.cz - b.d * 0.5,
    maxZ: b.cz + b.d * 0.5,
    depth: b.cx + b.cy + b.cz,
  }));

  const eps = 1.5;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i++) {
    const a = bounds[i];
    for (let j = i + 1; j < n; j++) {
      const b = bounds[j];
      const aBehindB =
        a.maxX <= b.minX + eps || a.maxY <= b.minY + eps || a.maxZ <= b.minZ + eps;
      const bBehindA =
        b.maxX <= a.minX + eps || b.maxY <= a.minY + eps || b.maxZ <= a.minZ + eps;

      if (aBehindB && !bBehindA) {
        adj[i].push(j);
        indeg[j]++;
      } else if (bBehindA && !aBehindB) {
        adj[j].push(i);
        indeg[i]++;
      }
    }
  }

  const ready: number[] = [];
  for (let i = 0; i < n; i++) {
    if (indeg[i] === 0) ready.push(i);
  }

  const ordered: T[] = [];
  const visited = new Array<boolean>(n).fill(false);

  while (ready.length > 0) {
    ready.sort((ia, ib) => bounds[ia].depth - bounds[ib].depth);
    const cur = ready.shift()!;
    visited[cur] = true;
    ordered.push(boxes[cur]);
    for (const nxt of adj[cur]) {
      indeg[nxt]--;
      if (indeg[nxt] === 0) ready.push(nxt);
    }
  }

  if (ordered.length < n) {
    const remaining: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!visited[i]) remaining.push(i);
    }
    remaining.sort((ia, ib) => bounds[ia].depth - bounds[ib].depth);
    for (const idx of remaining) ordered.push(boxes[idx]);
  }

  return ordered;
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
  axisDirKey: string;
} {
  const sLoc = worldToModLocal(mod, startWorld);
  const eLoc = worldToModLocal(mod, endWorld);

  const rawDx = eLoc.x - sLoc.x;
  const rawDy = eLoc.y - sLoc.y;
  const rawDz = eLoc.z - sLoc.z;
  const rawLen = Math.hypot(rawDx, rawDy, rawDz);
  const defaultOpp = modDirLocalToWorld(mod, { x: 1, y: 0, z: 0 });
  if (rawLen < 14) {
    return {
      segments: [],
      liveTail: null,
      crossedElements: [],
      snappedStartWorld: startWorld,
      snappedEndWorld: endWorld,
      dirWorld: modDirLocalToWorld(mod, { x: 0, y: 1, z: 0 }),
      offsetVec: modDirLocalToWorld(mod, { x: 0, y: 0, z: 1 }),
      oppositeDirWorld: defaultOpp,
      axisDirKey: '',
    };
  }

  const carcassD = mod.hasCountertop
    ? Math.max(200, mod.d - 35)
    : mod.d - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
  const carcassCenterZ = mod.hasCountertop ? -12 : -9;
  const carcassFrontZ = carcassCenterZ + carcassD * 0.5;
  // Strictly at the front boundary of shelves/carcass behind any closed facade
  const frontVisibleZ = Math.round(carcassFrontZ - 6);
  const interiorProbeZ = carcassCenterZ - 16;

  const ax = Math.abs(rawDx);
  const ay = Math.abs(rawDy);
  const az = Math.abs(rawDz);

  let dirLoc: Vec3Mm;
  let offLoc: Vec3Mm;
  let oppLoc: Vec3Mm;
  let lineAnchorLoc: Vec3Mm;
  let rayOrigLoc: Vec3Mm;
  let outerMinAlongAxis = 0;
  let outerMaxAlongAxis = 0;
  let axisDirKey = '';

  if (ax >= ay && ax >= az) {
    // Horizontal across width (crosses vertical dividers & side walls)
    const sign = rawDx >= 0 ? 1 : -1;
    axisDirKey = sign > 0 ? 'x+' : 'x-';
    dirLoc = { x: sign, y: 0, z: 0 };
    offLoc = { x: 0, y: 0, z: 1 };
    oppLoc = { x: 0, y: -1, z: 0 };
    const clampedY = Math.max(24, Math.min(mod.h - 24, sLoc.y));
    lineAnchorLoc = { x: sLoc.x, y: clampedY, z: frontVisibleZ };
    rayOrigLoc = { x: sLoc.x, y: clampedY, z: interiorProbeZ };
    outerMinAlongAxis = -mod.w * 0.5;
    outerMaxAlongAxis = mod.w * 0.5;
  } else if (ay >= az) {
    // Vertical across height (crosses shelves, drawers, bottom/top)
    const sign = rawDy >= 0 ? 1 : -1;
    axisDirKey = sign > 0 ? 'y+' : 'y-';
    dirLoc = { x: 0, y: sign, z: 0 };
    offLoc = { x: 0, y: 0, z: 1 };
    oppLoc = { x: 1, y: 0, z: 0 };
    const tWall = Math.max(16, mod.thickness || 16);
    const clampedX = Math.max(-mod.w * 0.5 + tWall + 6, Math.min(mod.w * 0.5 - tWall - 6, sLoc.x));
    lineAnchorLoc = { x: clampedX, y: sLoc.y, z: frontVisibleZ };
    rayOrigLoc = { x: clampedX, y: sLoc.y, z: interiorProbeZ };
    outerMinAlongAxis = 0;
    outerMaxAlongAxis = mod.h;
  } else {
    // Depth across Z
    const sign = rawDz >= 0 ? 1 : -1;
    axisDirKey = sign > 0 ? 'z+' : 'z-';
    dirLoc = { x: 0, y: 0, z: sign };
    offLoc = { x: 0, y: 1, z: 0 };
    oppLoc = { x: 0, y: -1, z: 0 };
    const tWall = Math.max(16, mod.thickness || 16);
    const clampedX = Math.max(-mod.w * 0.5 + tWall + 6, Math.min(mod.w * 0.5 - tWall - 6, sLoc.x));
    const clampedY = Math.max(24, Math.min(mod.h - 24, sLoc.y));
    lineAnchorLoc = { x: clampedX, y: clampedY, z: sLoc.z };
    rayOrigLoc = { x: clampedX, y: clampedY, z: sLoc.z };
    outerMinAlongAxis = -mod.d * 0.5;
    outerMaxAlongAxis = carcassFrontZ;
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

  // Module outer bounds in signed ray parameter t
  const origAlongAxis = axisCoordAt(0);
  const dirSign = dirLoc.x + dirLoc.y + dirLoc.z; // +1 or -1
  const tBoundA = (outerMinAlongAxis - origAlongAxis) * dirSign;
  const tBoundB = (outerMaxAlongAxis - origAlongAxis) * dirSign;
  const tMinBound = Math.min(tBoundA, tBoundB);
  const tMaxBound = Math.max(tBoundA, tBoundB);

  // Convert structural boxes back into mod-local coordinates
  const bodyBoxes = getModuleStructuralBoxes(mod)
    .filter((b) => b.role === 'body' || b.role === 'top')
    .map((b) => {
      const c = worldToModLocal(mod, { x: b.cx, y: b.cy, z: b.cz });
      return { cx: c.x, cy: c.y, cz: c.z, w: b.w, h: b.h, d: b.d };
    });

  // Intersect full axis line P(t) = rayOrigLoc + dirLoc * t against every body box slab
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
    if (hit && tMax >= tMinBound - 12 && tMin <= tMaxBound + 12) {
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

  // Find inner boundary of the compartment where drag started (directly behind or under cursor)
  let startT = tMinBound;
  const insideIv = merged.find((iv) => iv.t0 <= 2 && iv.t1 >= -2);
  if (insideIv) {
    startT = insideIv.t1;
  } else {
    let bestBack = -Infinity;
    for (const iv of merged) {
      if (iv.t1 <= 4 && iv.t1 > bestBack) {
        bestBack = iv.t1;
      }
    }
    if (bestBack > -Infinity) {
      startT = bestBack;
    }
  }
  startT = Math.max(tMinBound, Math.min(tMaxBound, startT));

  const endLimitT = tMaxBound;
  const oppositeDirWorld = modDirLocalToWorld(mod, oppLoc);
  const segments: Array<{ p1: Vec3Mm; p2: Vec3Mm; lengthMm: number }> = [];
  const crossedElements: InteriorCrossedElement[] = [];

  let cursorT = startT;
  let lastEndT = startT;

  for (const iv of merged) {
    if (iv.t1 <= cursorT + 1) continue;
    if (iv.t0 >= endLimitT - 1) break;

    const segEnd = Math.min(iv.t0, endLimitT);
    if (segEnd > cursorT + 6) {
      segments.push({
        p1: modLocalToWorld(mod, ptAt(cursorT)),
        p2: modLocalToWorld(mod, ptAt(segEnd)),
        lengthMm: Math.round(segEnd - cursorT),
      });
      lastEndT = segEnd;
    }

    // If this solid element ends strictly inside the module before the far boundary, cross it with a clean break!
    if (iv.t1 < endLimitT - 4) {
      const c0 = axisCoordAt(iv.t0);
      const c1 = axisCoordAt(iv.t1);
      const midC = (c0 + c1) * 0.5;
      const isInteriorPanel =
        midC > outerMinAlongAxis + 14 && midC < outerMaxAlongAxis - 14;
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
      lastEndT = iv.t1;
    } else {
      // Reached outer boundary wall/panel -> stop cleanly at its inner face
      cursorT = endLimitT;
      break;
    }
  }

  // Open boundary at the far end (e.g. open shelf without top panel)
  if (endLimitT - cursorT >= 10) {
    segments.push({
      p1: modLocalToWorld(mod, ptAt(cursorT)),
      p2: modLocalToWorld(mod, ptAt(endLimitT)),
      lengthMm: Math.round(endLimitT - cursorT),
    });
    lastEndT = endLimitT;
  }

  return {
    segments,
    liveTail: null,
    crossedElements,
    snappedStartWorld: modLocalToWorld(mod, ptAt(startT)),
    snappedEndWorld: modLocalToWorld(mod, ptAt(lastEndT > startT ? lastEndT : endLimitT)),
    dirWorld: modDirLocalToWorld(mod, dirLoc),
    offsetVec: modDirLocalToWorld(mod, offLoc),
    oppositeDirWorld,
    axisDirKey,
  };
}

export interface NeighborInteriorModulePlan {
  moduleId: string;
  moduleName: string;
  segments: Array<{ p1: Vec3Mm; p2: Vec3Mm; lengthMm: number }>;
  crossedElements: InteriorCrossedElement[];
  offsetVec: Vec3Mm;
  oppositeDirWorld: Vec3Mm;
  probeStart: Vec3Mm;
  probeEnd: Vec3Mm;
  sortDist: number;
}

/**
 * Finds visible sibling modules aligned with `anchorMod` (same row/tier or vertical stack)
 * and projects the interior fill probe into each sibling so interior compartment dimensions
 * can be cascaded automatically across neighboring cabinets.
 */
export function computeNeighborInteriorFillDims(
  anchorMod: SceneModule,
  modules: SceneModule[],
  startWorld: Vec3Mm,
  endWorld: Vec3Mm,
): NeighborInteriorModulePlan[] {
  const sLoc = worldToModLocal(anchorMod, startWorld);
  const eLoc = worldToModLocal(anchorMod, endWorld);
  const dx = eLoc.x - sLoc.x;
  const dy = eLoc.y - sLoc.y;
  const dz = eLoc.z - sLoc.z;
  const rawLen = Math.hypot(dx, dy, dz);
  if (rawLen < 12) return [];

  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  const axis: 'x' | 'y' | 'z' = ax >= ay && ax >= az ? 'x' : ay >= az ? 'y' : 'z';

  const plans: NeighborInteriorModulePlan[] = [];

  for (const m of modules) {
    if (!m.visible || m.id === anchorMod.id) continue;
    const rotDiff = Math.abs((((m.rotationY - anchorMod.rotationY) % 360) + 540) % 360 - 180);
    if (rotDiff > 8) continue;

    const dLoc = worldToModLocal(anchorMod, { x: m.x, y: m.y, z: m.z });
    const sameTier =
      Math.abs(m.y - anchorMod.y) <= 240 ||
      Math.abs(m.y + m.h - (anchorMod.y + anchorMod.h)) <= 240;
    const alignedPerpZ = Math.abs(dLoc.z) <= Math.max(380, (anchorMod.d + m.d) * 0.45);
    const alignedPerpX = Math.abs(dLoc.x) <= Math.max(380, (anchorMod.w + m.w) * 0.45);
    const sameCol =
      Math.abs(dLoc.x) <= Math.max(220, Math.abs(anchorMod.w - m.w) * 0.6 + 60) &&
      alignedPerpZ;

    if (axis === 'z') {
      if (!sameTier || !alignedPerpX) continue;
    } else {
      const isRowNeighbor = sameTier && alignedPerpZ;
      const isVerticalNeighbor = axis === 'y' && sameCol && Math.abs(m.y - anchorMod.y) >= 40;
      if (!isRowNeighbor && !isVerticalNeighbor) continue;
    }

    let sibStartLoc: Vec3Mm;
    let sibEndLoc: Vec3Mm;

    if (axis === 'x') {
      const sign = dx >= 0 ? 1 : -1;
      const spanRatio = ax / Math.max(1, anchorMod.w);
      const uY = Math.max(0.08, Math.min(0.92, sLoc.y / Math.max(1, anchorMod.h)));
      const sibY = Math.max(24, Math.min(m.h - 24, uY * m.h));
      const u0 =
        spanRatio >= 0.62
          ? 0.04
          : Math.max(0.04, Math.min(0.92, (sLoc.x + anchorMod.w * 0.5) / Math.max(1, anchorMod.w)));
      const startX = sign > 0 ? u0 * m.w - m.w * 0.5 : (1 - u0) * m.w - m.w * 0.5;
      sibStartLoc = { x: startX, y: sibY, z: sLoc.z };
      sibEndLoc = { x: startX + sign * 40, y: sibY, z: sLoc.z };
    } else if (axis === 'y') {
      const sign = dy >= 0 ? 1 : -1;
      const spanRatio = ay / Math.max(1, anchorMod.h);
      const uX = Math.max(-0.44, Math.min(0.44, sLoc.x / Math.max(1, anchorMod.w)));
      const sibX = Math.max(-m.w * 0.5 + 22, Math.min(m.w * 0.5 - 22, uX * m.w));
      const startFrac =
        spanRatio >= 0.62
          ? sign > 0
            ? 0.04
            : 0.96
          : Math.max(0.04, Math.min(0.96, sLoc.y / Math.max(1, anchorMod.h)));
      const startY = startFrac * m.h;
      sibStartLoc = { x: sibX, y: startY, z: sLoc.z };
      sibEndLoc = { x: sibX, y: startY + sign * 40, z: sLoc.z };
    } else {
      const sign = dz >= 0 ? 1 : -1;
      const spanRatio = az / Math.max(1, anchorMod.d);
      const uX = Math.max(-0.44, Math.min(0.44, sLoc.x / Math.max(1, anchorMod.w)));
      const uY = Math.max(0.08, Math.min(0.92, sLoc.y / Math.max(1, anchorMod.h)));
      const sibX = Math.max(-m.w * 0.5 + 22, Math.min(m.w * 0.5 - 22, uX * m.w));
      const sibY = Math.max(24, Math.min(m.h - 24, uY * m.h));
      const u0 =
        spanRatio >= 0.62
          ? sign > 0
            ? 0.04
            : 0.96
          : Math.max(0.04, Math.min(0.96, (sLoc.z + anchorMod.d * 0.5) / Math.max(1, anchorMod.d)));
      const startZ = u0 * m.d - m.d * 0.5;
      sibStartLoc = { x: sibX, y: sibY, z: startZ };
      sibEndLoc = { x: sibX, y: sibY, z: startZ + sign * 40 };
    }

    const sibStartWorld = modLocalToWorld(m, sibStartLoc);
    const sibEndWorld = modLocalToWorld(m, sibEndLoc);
    const chain = computeInteriorFillChain(m, sibStartWorld, sibEndWorld);
    const allSegs = [...chain.segments];
    if (chain.liveTail && chain.liveTail.lengthMm >= 10) {
      allSegs.push(chain.liveTail);
    }
    if (allSegs.length === 0) continue;

    const sortDist = Math.hypot(m.x - anchorMod.x, m.y - anchorMod.y, m.z - anchorMod.z);
    plans.push({
      moduleId: m.id,
      moduleName: m.name,
      segments: allSegs,
      crossedElements: chain.crossedElements,
      offsetVec: chain.offsetVec,
      oppositeDirWorld: chain.oppositeDirWorld,
      probeStart: chain.snappedStartWorld,
      probeEnd: chain.snappedEndWorld,
      sortDist,
    });
  }

  plans.sort((a, b) => a.sortDist - b.sortDist);
  return plans;
}

