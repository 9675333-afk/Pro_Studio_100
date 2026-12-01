import { FACADE_PROFILE_MAP, ProfileRing } from '../data/facadeProfiles';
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
  role: 'body' | 'front' | 'top' | 'hardware';
  isExteriorFacade?: boolean;
  isGlass?: boolean;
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
    role: StructuralBox['role'],
    opts?: {
      isExteriorFacade?: boolean;
      isGlass?: boolean;
      frontProfileId?: string;
      localRotY?: number;
    },
  ) => {
    boxes.push({
      cx: mod.x + lx * cos + lz * sin,
      cy: mod.y + ly,
      cz: mod.z - lx * sin + lz * cos,
      w,
      h,
      d,
      rotY: mod.rotationY + (opts?.localRotY ?? 0),
      role,
      isExteriorFacade: opts?.isExteriorFacade,
      isGlass: opts?.isGlass,
      frontProfileId: opts?.frontProfileId,
    });
  };

  const W = mod.w;
  const H = mod.h;
  const D = mod.d;
  const t = mod.thickness || 16;
  const isMilled = (mod.frontStyle ?? 'profile-classic') === 'profile-classic';
  const profId = mod.frontProfileId ?? 'fiesta-classic';
  const prof = FACADE_PROFILE_MAP[profId] ?? FACADE_PROFILE_MAP['fiesta-classic'];

  if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
    pushLocal(0, H / 2, 0, W, H, D, mod.kind === 'countertop-board' ? 'top' : 'body');
    return boxes;
  }

  // Writing Desk (matches furnitureBuilder.ts 1:1)
  if (mod.kind === 'desk') {
    const topThick = Math.max(22, t);
    const legH = H - topThick;
    pushLocal(0, H - topThick / 2, 0, W, topThick, D, 'body');
    pushLocal(-W / 2 + t / 2 + 10, legH / 2, -10, t, legH, D - 40, 'body');
    if (mod.drawerCount > 0) {
      const pedW = Math.min(400, W * 0.35);
      const pedX = W / 2 - pedW / 2 - 10;
      pushLocal(pedX - pedW / 2 + t / 2, legH / 2, -10, t, legH, D - 40, 'body');
      pushLocal(pedX + pedW / 2 - t / 2, legH / 2, -10, t, legH, D - 40, 'body');
      pushLocal(pedX, t / 2 + 40, -10, pedW - t * 2, t, D - 40, 'body');
      const stackH = Math.min(legH - 50, mod.drawerCount * 165);
      const eachH = stackH / mod.drawerCount;
      const frontThick = isMilled ? prof.thicknessMm : 18;
      for (let i = 0; i < mod.drawerCount; i++) {
        const dy = legH - eachH / 2 - i * eachH - 4;
        pushLocal(
          pedX,
          dy,
          isMilled ? D / 2 - 20 : D / 2 - 22,
          pedW - 6,
          eachH - 4,
          frontThick,
          'front',
          {
            isExteriorFacade: true,
            frontProfileId: isMilled ? prof.id : undefined,
          },
        );
      }
    } else {
      pushLocal(W / 2 - t / 2 - 10, legH / 2, -10, t, legH, D - 40, 'body');
    }
    pushLocal(0, H - topThick - 170, -D / 2 + 40, W - 40, Math.min(340, legH * 0.5), t, 'body');
    return boxes;
  }

  // L-Shaped Corner Base Cabinet (matches furnitureBuilder.ts 1:1)
  if (mod.kind === 'corner-cabinet') {
    const plinthH = mod.hasPlinth ? 100 : 0;
    const topThick = mod.hasCountertop ? 38 : 0;
    const carcassH = Math.max(120, H - plinthH - topThick);
    const wingD = Math.min(580, Math.round(D * 0.64));
    const wingW = Math.min(580, Math.round(W * 0.64));
    const baseY = plinthH;

    if (mod.hasPlinth) {
      pushLocal(0, plinthH / 2, -D / 2 + (wingD - 45) / 2, W - 4, plinthH, wingD - 45, 'body');
      pushLocal(
        -W / 2 + (wingW - 45) / 2,
        plinthH / 2,
        D / 2 - (D - wingD + 45) / 2,
        wingW - 45,
        plinthH,
        D - wingD + 45,
        'body',
      );
    }

    pushLocal(W / 2 - t / 2, baseY + carcassH / 2, -D / 2 + wingD / 2, t, carcassH, wingD, 'body');
    pushLocal(-W / 2 + t / 2, baseY + carcassH / 2, 0, t, carcassH, D, 'body');
    pushLocal(0, baseY + t / 2, -D / 2 + wingD / 2, W - t * 2, t, wingD, 'body');
    pushLocal(
      -W / 2 + (wingW + t) / 2,
      baseY + t / 2,
      D / 2 - (D - wingD) / 2,
      wingW - t,
      t,
      D - wingD,
      'body',
    );
    pushLocal(
      -W / 2 + (wingW + t) / 2,
      baseY + carcassH / 2,
      D / 2 - t / 2,
      wingW - t,
      carcassH,
      t,
      'body',
    );
    pushLocal(0, baseY + carcassH / 2, -D / 2 + 2, W - 8, carcassH - 8, 4, 'body');
    pushLocal(-W / 2 + 2, baseY + carcassH / 2, 0, 4, carcassH - 8, D - 8, 'body');

    if (mod.shelfCount > 0) {
      pushLocal(0, baseY + carcassH * 0.5, -D / 2 + wingD / 2, W - t * 2, t, wingD - 24, 'body');
    }

    const frontThick = isMilled ? prof.thicknessMm : 18;
    const doorW1 = Math.max(140, W - wingW - 6);
    const doorZ1 = -D / 2 + wingD + 9;
    pushLocal(
      W / 2 - doorW1 / 2 - 2,
      baseY + carcassH / 2,
      isMilled ? doorZ1 + 2 : doorZ1,
      doorW1,
      carcassH - 4,
      frontThick,
      'front',
      {
        isExteriorFacade: true,
        frontProfileId: isMilled ? prof.id : undefined,
      },
    );

    const doorW2 = Math.max(140, D - wingD - 6);
    const doorX2 = -W / 2 + wingW + 9;
    pushLocal(
      isMilled ? doorX2 + 2 : doorX2,
      baseY + carcassH / 2,
      D / 2 - doorW2 / 2 - 2,
      doorW2,
      carcassH - 4,
      frontThick,
      'front',
      {
        isExteriorFacade: true,
        frontProfileId: isMilled ? prof.id : undefined,
        localRotY: -90,
      },
    );

    if (mod.hasCountertop) {
      const topY = H - topThick / 2;
      const topWing = Math.min(600, Math.round(D * 0.66));
      pushLocal(0, topY, -D / 2 + topWing / 2, W, topThick, topWing, 'top');
      pushLocal(
        -W / 2 + topWing / 2,
        topY,
        D / 2 - (D - topWing) / 2,
        topWing,
        topThick,
        D - topWing,
        'top',
      );
    }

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

  // Plinth
  if (mod.hasPlinth) {
    pushLocal(0, plinthH / 2, carcassCenterZ - 20, W - 4, plinthH, Math.max(120, carcassD - 55), 'body');
  }

  // Left & Right sides
  pushLocal(-W / 2 + t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, t, carcassH, carcassD, 'body');
  pushLocal(W / 2 - t / 2, carcassBaseY + carcassH / 2, carcassCenterZ, t, carcassH, carcassD, 'body');

  // Bottom & Top / Top stretchers
  const innerW = Math.max(80, W - t * 2);
  pushLocal(0, carcassBaseY + t / 2, carcassCenterZ, innerW, t, carcassD, 'body');
  if (mod.hasCountertop) {
    pushLocal(0, carcassBaseY + carcassH - t / 2, carcassCenterZ + carcassD / 2 - 45, innerW, t, 90, 'body');
    pushLocal(0, carcassBaseY + carcassH - t / 2, carcassCenterZ - carcassD / 2 + 45, innerW, t, 90, 'body');
  } else {
    pushLocal(0, carcassBaseY + carcassH - t / 2, carcassCenterZ, innerW, t, carcassD, 'body');
  }

  // HDF Back panel
  pushLocal(
    0,
    carcassBaseY + carcassH / 2,
    carcassCenterZ - carcassD / 2 + 2,
    Math.max(80, W - 8),
    Math.max(80, carcassH - 8),
    4,
    'body',
  );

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

  // Hanging rod
  if (mod.hasRod) {
    const rodW = hasDivider ? innerW / 2 - t : innerW - 12;
    const rodX = hasDivider ? innerW / 4 + t / 4 : 0;
    const rodY = carcassBaseY + carcassH - 180;
    pushLocal(rodX, rodY, carcassCenterZ, rodW, 24, 24, 'hardware');
  }

  // Countertop + backsplash
  if (mod.hasCountertop) {
    pushLocal(0, H - topThick / 2, 0, W, topThick, D, 'top');
    pushLocal(0, H + 16, -D / 2 + 8, W, 32, 16, 'top');
  }

  // Doors or Drawers
  const frontZ = carcassCenterZ + carcassD / 2 + 10;
  const isSliding = mod.kind === 'wardrobe-sliding';
  const isGlass = mod.kind === 'wall-glass';
  const frontThick = isMilled && !isSliding && !isGlass ? prof.thicknessMm : 18;
  const appliedProfileId = isMilled && !isSliding && !isGlass ? prof.id : undefined;

  if (mod.hasOven) {
    const ovenH = Math.min(595, carcassH - 150);
    const ovenY = carcassBaseY + carcassH - ovenH / 2 - 4;
    pushLocal(0, ovenY, frontZ, W - 8, ovenH - 8, 22, 'hardware');
  }

  if (mod.drawerCount > 0) {
    const drawerAreaH = mod.hasOven ? carcassH - 600 : carcassH;
    const gap = 3;
    const eachH = (drawerAreaH - gap * (mod.drawerCount + 1)) / mod.drawerCount;
    const drW = isSliding ? Math.max(80, innerW / 2 - 12) : W - 4;
    const drX = isSliding ? -innerW / 4 : 0;
    const drZ = isSliding
      ? carcassCenterZ + carcassD / 2 - 55
      : appliedProfileId
        ? frontZ + 2
        : frontZ;
    for (let i = 0; i < mod.drawerCount; i++) {
      const cy = carcassBaseY + gap + eachH / 2 + i * (eachH + gap);
      // Sliding wardrobe drawers are INSIDE the carcass behind sliding doors (visible only when facades are hidden)
      if (isSliding) {
        pushLocal(drX, cy, drZ, drW, eachH, 18, 'body', { isExteriorFacade: false });
      } else {
        pushLocal(drX, cy, drZ, drW, eachH, frontThick, 'front', {
          isExteriorFacade: true,
          frontProfileId: appliedProfileId,
        });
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
      const dz = isSliding
        ? frontZ + (i % 2 === 0 ? 0 : 18)
        : appliedProfileId
          ? frontZ + 2
          : frontZ;
      if (isGlass) {
        const frame = Math.min(54, doorW * 0.28, doorH * 0.25);
        pushLocal(dx - doorW / 2 + frame / 2, doorY, dz, frame, doorH, 18, 'front', { isExteriorFacade: true });
        pushLocal(dx + doorW / 2 - frame / 2, doorY, dz, frame, doorH, 18, 'front', { isExteriorFacade: true });
        pushLocal(dx, doorY + doorH / 2 - frame / 2, dz, Math.max(10, doorW - frame * 2), frame, 18, 'front', { isExteriorFacade: true });
        pushLocal(dx, doorY - doorH / 2 + frame / 2, dz, Math.max(10, doorW - frame * 2), frame, 18, 'front', { isExteriorFacade: true });
        pushLocal(dx, doorY, dz, Math.max(10, doorW - frame * 2), Math.max(10, doorH - frame * 2), 4, 'front', {
          isExteriorFacade: true,
          isGlass: true,
        });
      } else {
        pushLocal(dx, doorY, dz, doorW, doorH, frontThick, 'front', {
          isExteriorFacade: true,
          frontProfileId: appliedProfileId,
        });
      }
      if (isSliding) {
        pushLocal(dx - doorW / 2 + 11, doorY, dz + 1, 22, doorH, 22, 'hardware', { isExteriorFacade: true });
        pushLocal(dx + doorW / 2 - 11, doorY, dz + 1, 22, doorH, 22, 'hardware', { isExteriorFacade: true });
      }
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

export interface InteriorFillSegment {
  p1: Vec3Mm;
  p2: Vec3Mm;
  lengthMm: number;
}

export interface InteriorFillResult {
  segments: InteriorFillSegment[];
  liveTail: InteriorFillSegment | null;
  fullSegments: InteriorFillSegment[];
  crossedElements: InteriorCrossedElement[];
  fullCrossedElements: InteriorCrossedElement[];
  firstSizeAppeared: boolean;
  axis: 'x' | 'y' | 'z';
  sign: 1 | -1;
  bayIndex: number;
  startFrac: number;
  snappedStartWorld: Vec3Mm;
  snappedEndWorld: Vec3Mm;
  dirWorld: Vec3Mm;
  offsetVec: Vec3Mm;
  oppositeDirWorld: Vec3Mm;
}

function getCarcassZGeometry(mod: SceneModule) {
  const carcassD = mod.hasCountertop
    ? Math.max(200, mod.d - 35)
    : mod.d - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
  const carcassCenterZ = mod.hasCountertop ? -12 : -9;
  // Strictly inside carcass behind closed facades (doors/drawers sit at carcassCenterZ + carcassD/2 + 10)
  const interiorLineZ = Math.round(
    Math.max(carcassCenterZ - carcassD * 0.2, Math.min(carcassCenterZ + carcassD * 0.5 - 48, carcassCenterZ + carcassD * 0.28)),
  );
  const interiorProbeZ = Math.round(carcassCenterZ - 16);
  return { carcassD, carcassCenterZ, interiorLineZ, interiorProbeZ };
}

function getLocalBodyBoxes(mod: SceneModule) {
  return getModuleStructuralBoxes(mod)
    .filter((b) => b.role === 'body' || b.role === 'top')
    .map((b) => {
      const c = worldToModLocal(mod, { x: b.cx, y: b.cy, z: b.cz });
      return { cx: c.x, cy: c.y, cz: c.z, w: b.w, h: b.h, d: b.d };
    });
}

function resolveHorizontalBaysAndOneThirdX(
  mod: SceneModule,
  bodyBoxes: Array<{ cx: number; cy: number; cz: number; w: number; h: number; d: number }>,
  targetX: number,
  explicitBayIndex?: number,
): { bayIndex: number; xAtOneThird: number } {
  const t = mod.thickness || 16;
  const plinthH = mod.hasPlinth ? 100 : 0;
  const topThick = mod.hasCountertop ? 38 : 0;
  const carcassH = Math.max(120, mod.h - plinthH - topThick);

  const verticalPanels = bodyBoxes
    .filter((b) => b.w <= 85 && b.h >= Math.max(80, carcassH * 0.42))
    .sort((a, b) => a.cx - b.cx);

  const bays: Array<[number, number]> = [];
  for (let i = 0; i < verticalPanels.length - 1; i++) {
    const leftEdge = verticalPanels[i].cx + verticalPanels[i].w * 0.5;
    const rightEdge = verticalPanels[i + 1].cx - verticalPanels[i + 1].w * 0.5;
    if (rightEdge - leftEdge >= 32) {
      bays.push([leftEdge, rightEdge]);
    }
  }
  if (bays.length === 0) {
    bays.push([-mod.w * 0.5 + t, mod.w * 0.5 - t]);
  }

  let bayIndex = 0;
  if (explicitBayIndex !== undefined) {
    bayIndex = Math.max(0, Math.min(bays.length - 1, explicitBayIndex));
  } else {
    let bestDist = Infinity;
    bays.forEach(([l, r], idx) => {
      if (targetX >= l - 2 && targetX <= r + 2) {
        bayIndex = idx;
        bestDist = -1;
      } else if (bestDist >= 0) {
        const mid = (l + r) * 0.5;
        const d = Math.abs(targetX - mid);
        if (d < bestDist) {
          bestDist = d;
          bayIndex = idx;
        }
      }
    });
  }

  const [bayLeft, bayRight] = bays[bayIndex];
  const openingW = Math.max(32, bayRight - bayLeft);
  // Always ~1/3 of the opening width from the left side panel in front view
  const xAtOneThird = Math.round(bayLeft + openingW / 3);
  return { bayIndex, xAtOneThird };
}

function buildInteriorAxisSolve(
  mod: SceneModule,
  axis: 'x' | 'y' | 'z',
  sign: 1 | -1,
  sLoc: Vec3Mm,
  rayLen: number,
  options?: {
    bayIndex?: number;
    startFrac?: number;
    startFromBeginning?: boolean;
  },
): InteriorFillResult {
  const { interiorLineZ, interiorProbeZ } = getCarcassZGeometry(mod);
  const bodyBoxes = getLocalBodyBoxes(mod);
  const t = mod.thickness || 16;

  let dirLoc: Vec3Mm;
  let offLoc: Vec3Mm;
  let oppLoc: Vec3Mm;
  let lineAnchorLoc: Vec3Mm;
  let rayOrigLoc: Vec3Mm;
  let outerMinAlongAxis = 0;
  let outerMaxAlongAxis = 0;
  let resolvedBayIndex = options?.bayIndex ?? 0;

  if (axis === 'x') {
    dirLoc = { x: sign, y: 0, z: 0 };
    offLoc = { x: 0, y: 0, z: 1 };
    oppLoc = { x: 0, y: -1, z: 0 };
    const clampedY = Math.max(t + 20, Math.min(mod.h - t - 20, sLoc.y));
    lineAnchorLoc = { x: sLoc.x, y: clampedY, z: interiorLineZ };
    rayOrigLoc = { x: sLoc.x, y: clampedY, z: interiorProbeZ };
    outerMinAlongAxis = -mod.w * 0.5;
    outerMaxAlongAxis = mod.w * 0.5;
  } else if (axis === 'y') {
    dirLoc = { x: 0, y: sign, z: 0 };
    offLoc = { x: 0, y: 0, z: 1 };
    oppLoc = { x: 1, y: 0, z: 0 };
    const bayInfo = resolveHorizontalBaysAndOneThirdX(
      mod,
      bodyBoxes,
      sLoc.x,
      options?.bayIndex,
    );
    resolvedBayIndex = bayInfo.bayIndex;
    lineAnchorLoc = { x: bayInfo.xAtOneThird, y: sLoc.y, z: interiorLineZ };
    rayOrigLoc = { x: bayInfo.xAtOneThird, y: sLoc.y, z: interiorProbeZ };
    outerMinAlongAxis = 0;
    outerMaxAlongAxis = mod.h;
  } else {
    dirLoc = { x: 0, y: 0, z: sign };
    offLoc = { x: 0, y: 1, z: 0 };
    oppLoc = { x: 0, y: -1, z: 0 };
    const bayInfo = resolveHorizontalBaysAndOneThirdX(
      mod,
      bodyBoxes,
      sLoc.x,
      options?.bayIndex,
    );
    resolvedBayIndex = bayInfo.bayIndex;
    const clampedY = Math.max(t + 20, Math.min(mod.h - t - 20, sLoc.y));
    lineAnchorLoc = { x: bayInfo.xAtOneThird, y: clampedY, z: sLoc.z };
    rayOrigLoc = { x: bayInfo.xAtOneThird, y: clampedY, z: sLoc.z };
    outerMinAlongAxis = -mod.d * 0.5;
    outerMaxAlongAxis = mod.d * 0.5;
  }

  // Intersect full-span line P(t) = rayOrigLoc + dirLoc * t against every structural body box
  const solidIntervals: Array<{ t0: number; t1: number }> = [];
  for (const box of bodyBoxes) {
    const mins = [box.cx - box.w * 0.5, box.cy - box.h * 0.5, box.cz - box.d * 0.5];
    const maxs = [box.cx + box.w * 0.5, box.cy + box.h * 0.5, box.cz + box.d * 0.5];
    const orig = [rayOrigLoc.x, rayOrigLoc.y, rayOrigLoc.z];
    const dArr = [dirLoc.x, dirLoc.y, dirLoc.z];

    let tMin = -4000;
    let tMax = 4000;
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
    if (hit && tMax > tMin + 0.5) {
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

  const ptAt = (tv: number): Vec3Mm => ({
    x: lineAnchorLoc.x + dirLoc.x * tv,
    y: lineAnchorLoc.y + dirLoc.y * tv,
    z: lineAnchorLoc.z + dirLoc.z * tv,
  });

  const axisCoordAt = (tv: number): number => {
    const p = ptAt(tv);
    if (Math.abs(dirLoc.x) > 0.5) return p.x;
    if (Math.abs(dirLoc.y) > 0.5) return p.y;
    return p.z;
  };

  // Collect all interior clear-gap intervals along the full carcass span
  interface GapSpan {
    t0: number;
    t1: number;
    leftSolidIdx: number;
    rightSolidIdx: number;
  }
  const allGaps: GapSpan[] = [];
  for (let i = 0; i < merged.length - 1; i++) {
    const gapStart = merged[i].t1;
    const gapEnd = merged[i + 1].t0;
    if (gapEnd - gapStart >= 8) {
      allGaps.push({
        t0: gapStart,
        t1: gapEnd,
        leftSolidIdx: i,
        rightSolidIdx: i + 1,
      });
    }
  }

  const oppositeDirWorld = modDirLocalToWorld(mod, oppLoc);
  const dirWorld = modDirLocalToWorld(mod, dirLoc);
  const offsetVec = modDirLocalToWorld(mod, offLoc);

  if (allGaps.length === 0) {
    return {
      segments: [],
      liveTail: null,
      fullSegments: [],
      crossedElements: [],
      fullCrossedElements: [],
      firstSizeAppeared: false,
      axis,
      sign,
      bayIndex: resolvedBayIndex,
      startFrac: 0,
      snappedStartWorld: modLocalToWorld(mod, ptAt(0)),
      snappedEndWorld: modLocalToWorld(mod, ptAt(rayLen)),
      dirWorld,
      offsetVec,
      oppositeDirWorld,
    };
  }

  const minInnerT = allGaps[0].t0;
  const maxInnerT = allGaps[allGaps.length - 1].t1;
  const totalInnerSpan = Math.max(1, maxInnerT - minInnerT);

  // Determine starting bay along the drag direction
  let startGapIdx = 0;
  if (options?.startFromBeginning) {
    startGapIdx = 0;
  } else if (options?.startFrac !== undefined) {
    if (options.startFrac <= 0.04) {
      startGapIdx = 0;
    } else {
      const targetT = minInnerT + options.startFrac * totalInnerSpan;
      let bestIdx = 0;
      let bestD = Infinity;
      allGaps.forEach((g, idx) => {
        if (targetT >= g.t0 - 8 && targetT <= g.t1 + 8) {
          bestIdx = idx;
          bestD = -1;
        } else if (bestD >= 0) {
          const d = Math.abs(targetT - (g.t0 + g.t1) * 0.5);
          if (d < bestD) {
            bestD = d;
            bestIdx = idx;
          }
        }
      });
      startGapIdx = bestIdx;
    }
  } else {
    // Interactive drag starting near t = 0: pick enclosing bay (or next bay forward if started inside divider)
    let matchedIdx = -1;
    for (let i = 0; i < allGaps.length; i++) {
      const g = allGaps[i];
      if (0 >= g.t0 - 4 && 0 <= g.t1 + 4) {
        matchedIdx = i;
        break;
      }
      if (0 < g.t0) {
        matchedIdx = i;
        break;
      }
    }
    startGapIdx = matchedIdx >= 0 ? matchedIdx : allGaps.length - 1;
  }

  const selectedFullGaps = allGaps.slice(startGapIdx);
  const fullSegments: InteriorFillSegment[] = selectedFullGaps.map((g) => ({
    p1: modLocalToWorld(mod, ptAt(g.t0)),
    p2: modLocalToWorld(mod, ptAt(g.t1)),
    lengthMm: Math.round(g.t1 - g.t0),
  }));

  const fullCrossedElements: InteriorCrossedElement[] = [];
  for (let i = 0; i < selectedFullGaps.length - 1; i++) {
    const solid = merged[selectedFullGaps[i].rightSolidIdx];
    const c0 = axisCoordAt(solid.t0);
    const c1 = axisCoordAt(solid.t1);
    const midC = (c0 + c1) * 0.5;
    const isInteriorPanel =
      midC > outerMinAlongAxis + 22 && midC < outerMaxAlongAxis - 22;
    const thick = Math.round(solid.t1 - solid.t0);
    if (isInteriorPanel && thick >= 4 && thick <= 80) {
      fullCrossedElements.push({
        p1: modLocalToWorld(mod, ptAt(solid.t0)),
        p2: modLocalToWorld(mod, ptAt(solid.t1)),
        mid: modLocalToWorld(mod, ptAt((solid.t0 + solid.t1) * 0.5)),
        thicknessMm: thick,
        oppositeDirWorld,
      });
    }
  }

  const startFrac =
    startGapIdx === 0
      ? 0
      : Number(
          Math.max(0, Math.min(0.98, (selectedFullGaps[0].t0 - minInnerT) / totalInnerSpan)).toFixed(4),
        );

  // Live preview up to rayLen: once user pulls >= 22mm, first interval immediately appears!
  const firstSizeAppeared = rayLen >= 22 && fullSegments.length > 0;
  const segments: InteriorFillSegment[] = [];
  const crossedElements: InteriorCrossedElement[] = [];
  let liveTail: InteriorFillSegment | null = null;

  if (firstSizeAppeared) {
    segments.push(fullSegments[0]);
    for (let i = 1; i < selectedFullGaps.length; i++) {
      const g = selectedFullGaps[i];
      if (rayLen >= g.t1 - 10) {
        segments.push(fullSegments[i]);
        if (i - 1 < fullCrossedElements.length) {
          crossedElements.push(fullCrossedElements[i - 1]);
        }
      } else if (rayLen > g.t0 + 10) {
        if (i - 1 < fullCrossedElements.length) {
          crossedElements.push(fullCrossedElements[i - 1]);
        }
        liveTail = {
          p1: modLocalToWorld(mod, ptAt(g.t0)),
          p2: modLocalToWorld(mod, ptAt(rayLen)),
          lengthMm: Math.round(rayLen - g.t0),
        };
        break;
      } else {
        break;
      }
    }
  }

  return {
    segments,
    liveTail,
    fullSegments,
    crossedElements,
    fullCrossedElements,
    firstSizeAppeared,
    axis,
    sign,
    bayIndex: resolvedBayIndex,
    startFrac,
    snappedStartWorld: modLocalToWorld(mod, ptAt(selectedFullGaps[0].t0)),
    snappedEndWorld: modLocalToWorld(
      mod,
      ptAt(
        firstSizeAppeared
          ? selectedFullGaps[selectedFullGaps.length - 1].t1
          : Math.max(selectedFullGaps[0].t0, rayLen),
      ),
    ),
    dirWorld,
    offsetVec,
    oppositeDirWorld,
  };
}

/**
 * Rapid Interior Fill Dimensioning:
 * Casts an interior probe segment strictly inside the carcass behind facades
 * (with vertical dims offset ~1/3 of the opening width from the left side panel).
 * Once the first interval appears (drag >= 22mm), `fullSegments` holds the complete
 * auto-completed chain up to the far inner wall along the dragged direction.
 */
export function computeInteriorFillChain(
  mod: SceneModule,
  startWorld: Vec3Mm,
  endWorld: Vec3Mm,
  options?: { bayIndex?: number; startFrac?: number; startFromBeginning?: boolean },
): InteriorFillResult {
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
      fullSegments: [],
      crossedElements: [],
      fullCrossedElements: [],
      firstSizeAppeared: false,
      axis: 'y',
      sign: 1,
      bayIndex: 0,
      startFrac: 0,
      snappedStartWorld: startWorld,
      snappedEndWorld: endWorld,
      dirWorld: modDirLocalToWorld(mod, { x: 0, y: 1, z: 0 }),
      offsetVec: modDirLocalToWorld(mod, { x: 0, y: 0, z: 1 }),
      oppositeDirWorld: defaultOpp,
    };
  }

  const ax = Math.abs(rawDx);
  const ay = Math.abs(rawDy);
  const az = Math.abs(rawDz);

  let axis: 'x' | 'y' | 'z' = 'y';
  let sign: 1 | -1 = 1;
  let projLen = rawLen;

  if (ax >= ay && ax >= az) {
    axis = 'x';
    sign = rawDx >= 0 ? 1 : -1;
    projLen = ax;
  } else if (ay >= az) {
    axis = 'y';
    sign = rawDy >= 0 ? 1 : -1;
    projLen = ay;
  } else {
    axis = 'z';
    sign = rawDz >= 0 ? 1 : -1;
    projLen = az;
  }

  return buildInteriorAxisSolve(mod, axis, sign, sLoc, projLen, options);
}

/**
 * Computes full-span interior dimensions for a specific module along a fixed local axis & direction.
 * Used both for neighboring modules and dynamic rebuilding when shelves/elements change.
 */
export function computeInteriorFillForAxis(
  mod: SceneModule,
  axis: 'x' | 'y' | 'z',
  sign: 1 | -1,
  bayIndex = 0,
  startFrac = 0,
): InteriorFillResult {
  const { interiorLineZ } = getCarcassZGeometry(mod);
  const sLoc: Vec3Mm = {
    x: 0,
    y: mod.h * 0.5,
    z: interiorLineZ,
  };
  return buildInteriorAxisSolve(mod, axis, sign, sLoc, 4000, {
    bayIndex,
    startFrac,
    startFromBeginning: startFrac <= 0.04,
  });
}

export interface NeighborInteriorDimBatch {
  moduleId: string;
  sortDist: number;
  result: InteriorFillResult;
}

/**
 * Finds sibling/neighboring modules aligned in the same row/tier as `anchorMod`
 * and computes full interior dimensions inside each neighbor's carcass along the same direction.
 */
export function computeNeighborInteriorDims(
  anchorMod: SceneModule,
  modules: SceneModule[],
  axis: 'x' | 'y' | 'z',
  sign: 1 | -1,
  bayIndex = 0,
): NeighborInteriorDimBatch[] {
  const results: NeighborInteriorDimBatch[] = [];

  for (const m of modules) {
    if (!m.visible || m.id === anchorMod.id) continue;
    if (m.kind === 'panel' || m.kind === 'shelf-board' || m.kind === 'countertop-board') continue;

    const rotDiff = Math.abs((((m.rotationY - anchorMod.rotationY) % 360) + 540) % 360 - 180);
    if (rotDiff > 8) continue;

    const dLoc = worldToModLocal(anchorMod, { x: m.x, y: m.y, z: m.z });
    const sameTier =
      Math.abs(m.y - anchorMod.y) <= 240 ||
      Math.abs(m.y + m.h - (anchorMod.y + anchorMod.h)) <= 240;
    const alignedPerpZ = Math.abs(dLoc.z) <= Math.max(420, (anchorMod.d + m.d) * 0.5);
    if (!sameTier || !alignedPerpZ) continue;

    const solved = computeInteriorFillForAxis(m, axis, sign, bayIndex, 0);
    if (solved.fullSegments.length === 0) continue;

    results.push({
      moduleId: m.id,
      sortDist: Math.abs(dLoc.x) + Math.abs(dLoc.z) * 0.2,
      result: solved,
    });
  }

  results.sort((a, b) => a.sortDist - b.sortDist);
  return results;
}

/**
 * Rebuilds all dynamic interior dimensions (`interiorMeta`) belonging to `mod`
 * whenever its shelfCount, drawerCount, doorCount, dimensions, or position/rotation change.
 */
export function rebuildModuleInteriorDimensions(
  mod: SceneModule,
  existingDims: import('../types/furniture').CustomDimension[],
): import('../types/furniture').CustomDimension[] {
  type CustomDim = import('../types/furniture').CustomDimension;
  const hasAnyForMod = existingDims.some((d) => d.moduleId === mod.id && d.interiorMeta);
  if (!hasAnyForMod) return existingDims;

  const groupMeta = new Map<
    string,
    {
      axis: 'x' | 'y' | 'z';
      sign: 1 | -1;
      bayIndex: number;
      startFrac: number;
      includeCallouts: boolean;
      gapIds: string[];
      calloutIds: string[];
    }
  >();

  for (const d of existingDims) {
    if (d.moduleId !== mod.id || !d.interiorMeta) continue;
    const gId = d.interiorMeta.groupId;
    let entry = groupMeta.get(gId);
    if (!entry) {
      entry = {
        axis: d.interiorMeta.axis,
        sign: d.interiorMeta.sign,
        bayIndex: d.interiorMeta.bayIndex ?? 0,
        startFrac: d.interiorMeta.startFrac ?? 0,
        includeCallouts: false,
        gapIds: [],
        calloutIds: [],
      };
      groupMeta.set(gId, entry);
    }
    if (d.interiorMeta.role === 'callout' || d.interiorMeta.role === 'thickness') {
      entry.includeCallouts = true;
      entry.calloutIds.push(d.id);
    } else {
      entry.gapIds.push(d.id);
    }
  }

  const rebuiltByGroup = new Map<string, CustomDim[]>();
  for (const [gId, meta] of groupMeta.entries()) {
    const solved = computeInteriorFillForAxis(
      mod,
      meta.axis,
      meta.sign,
      meta.bayIndex,
      meta.startFrac,
    );
    const items: CustomDim[] = solved.fullSegments.map((seg, idx) => ({
      id: meta.gapIds[idx] ?? `${gId}_g_${idx}_${Date.now().toString(36)}`,
      p1: seg.p1,
      p2: seg.p2,
      kind: 'linear',
      offsetVec: solved.offsetVec,
      offsetMm: 0,
      moduleId: mod.id,
      customText: `${seg.lengthMm}`,
      interiorMeta: {
        groupId: gId,
        axis: meta.axis,
        sign: meta.sign,
        bayIndex: solved.bayIndex,
        startFrac: meta.startFrac,
        role: 'gap',
      },
    }));

    if (meta.includeCallouts && solved.fullCrossedElements.length > 0) {
      solved.fullCrossedElements.forEach((el, idx) => {
        items.push({
          id: meta.calloutIds[idx] ?? `${gId}_t_${idx}_${Date.now().toString(36)}`,
          p1: el.p1,
          p2: el.p2,
          kind: 'linear',
          offsetVec: solved.offsetVec,
          offsetMm: 0,
          textFlip: true,
          customText: `${el.thicknessMm}`,
          moduleId: mod.id,
          interiorMeta: {
            groupId: gId,
            axis: meta.axis,
            sign: meta.sign,
            bayIndex: solved.bayIndex,
            startFrac: meta.startFrac,
            role: 'thickness',
            calloutIndex: idx,
          },
        });
      });
    }

    rebuiltByGroup.set(gId, items);
  }

  const emittedGroups = new Set<string>();
  const nextDims: CustomDim[] = [];
  for (const d of existingDims) {
    if (d.moduleId === mod.id && d.interiorMeta) {
      const gId = d.interiorMeta.groupId;
      if (!emittedGroups.has(gId)) {
        emittedGroups.add(gId);
        const replacement = rebuiltByGroup.get(gId);
        if (replacement) nextDims.push(...replacement);
      }
      continue;
    }
    nextDims.push(d);
  }
  return nextDims;
}

/**
 * Computes scaled profile rings matching furnitureBuilder.ts createMilledFrontBufferGeometry 1:1.
 */
export function getScaledProfileRings(
  wMm: number,
  hMm: number,
  dMm = 22,
  profileId = 'fiesta-classic',
): ProfileRing[] {
  const minDim = Math.min(wMm, hMm);
  const defProfile = FACADE_PROFILE_MAP[profileId] ?? FACADE_PROFILE_MAP['fiesta-classic'];
  const baseRings = defProfile.rings;
  const frameW = defProfile.frameWidthMm;
  const scale =
    minDim < frameW * 2 + 20 ? Math.max(0.25, (minDim - 20) / (frameW * 2 + 20)) : 1.0;

  return baseRings.map((r, idx) => {
    const isInnerOrOuter = idx === 0 || r.d === 0 || r.d >= frameW;
    const dVal = isInnerOrOuter
      ? r.d >= frameW
        ? Math.min(Math.max(4, minDim / 2 - 10), r.d * scale)
        : r.d
      : r.d * scale;
    const clampedH = Math.min(dMm, Math.max(1, r.h));
    return { d: dVal, h: clampedH };
  });
}

/**
 * Evaluates profile thickness (distance from back face, 0..dMm) at a given distance from the outer edge.
 */
export function evalProfileHeightMm(rings: ProfileRing[], distFromEdgeMm: number): number {
  if (rings.length === 0) return 18;
  if (distFromEdgeMm <= rings[0].d) return rings[0].h;
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i];
    const b = rings[i + 1];
    if (distFromEdgeMm <= b.d + 1e-4) {
      const span = b.d - a.d;
      if (span <= 1e-4) {
        // Vertical step: once past the step threshold, drop/rise to b.h
        return distFromEdgeMm >= b.d ? b.h : a.h;
      }
      const t = Math.max(0, Math.min(1, (distFromEdgeMm - a.d) / span));
      return a.h + (b.h - a.h) * t;
    }
  }
  return rings[rings.length - 1].h;
}

function boxLocalToWorld(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'rotY'>,
  lx: number,
  ly: number,
  lz: number,
): Vec3Mm {
  const rad = (box.rotY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: box.cx + lx * cos + lz * sin,
    y: box.cy + ly,
    z: box.cz - lx * sin + lz * cos,
  };
}

/**
 * Clips a 3D line segment [a, b] against half-space (P - planePt) . normal >= 0.
 */
export function clipSegmentByHalfSpace(
  a: Vec3Mm,
  b: Vec3Mm,
  planePt: Vec3Mm,
  normal: Vec3Mm,
): [Vec3Mm, Vec3Mm] | null {
  const da =
    (a.x - planePt.x) * normal.x +
    (a.y - planePt.y) * normal.y +
    (a.z - planePt.z) * normal.z;
  const db =
    (b.x - planePt.x) * normal.x +
    (b.y - planePt.y) * normal.y +
    (b.z - planePt.z) * normal.z;
  const ina = da >= -1e-4;
  const inb = db >= -1e-4;
  if (!ina && !inb) return null;
  if (ina && inb) return [a, b];
  const t = da / (da - db);
  const hit: Vec3Mm = {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    z: a.z + t * (b.z - a.z),
  };
  return ina ? [a, hit] : [hit, b];
}

/**
 * Topologically sorts boxes back-to-front for isometric view (+X,+Y,+Z camera),
 * respecting box Y rotation via rotated world-AABB extents.
 */
export function sortBoxesBackToFront<
  T extends { cx: number; cy: number; cz: number; w: number; h: number; d: number; rotY?: number },
>(boxes: T[]): T[] {
  const n = boxes.length;
  if (n <= 1) return boxes;
  const eps = 0.6;
  const bounds = boxes.map((b) => {
    const rad = ((b.rotY ?? 0) * Math.PI) / 180;
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    const hx = (b.w * c + b.d * s) * 0.5;
    const hy = b.h * 0.5;
    const hz = (b.w * s + b.d * c) * 0.5;
    return {
      minX: b.cx - hx,
      maxX: b.cx + hx,
      minY: b.cy - hy,
      maxY: b.cy + hy,
      minZ: b.cz - hz,
      maxZ: b.cz + hz,
    };
  });

  const behind = (ia: number, ib: number) => {
    const a = bounds[ia];
    const b = bounds[ib];
    const aBehindB = a.maxX <= b.minX + eps || a.maxY <= b.minY + eps || a.maxZ <= b.minZ + eps;
    const bBehindA = b.maxX <= a.minX + eps || b.maxY <= a.minY + eps || b.maxZ <= a.minZ + eps;
    return aBehindB && !bBehindA;
  };

  const adj: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j && behind(i, j)) {
        adj[i].push(j);
        indeg[j]++;
      }
    }
  }

  const depthScore = (b: T) => b.cx + b.cy + b.cz;
  const ready: number[] = [];
  for (let i = 0; i < n; i++) {
    if (indeg[i] === 0) ready.push(i);
  }
  const result: T[] = [];
  const used = new Array<boolean>(n).fill(false);

  while (ready.length > 0) {
    ready.sort((ia, ib) => depthScore(boxes[ia]) - depthScore(boxes[ib]));
    const cur = ready.shift()!;
    used[cur] = true;
    result.push(boxes[cur]);
    for (const nxt of adj[cur]) {
      indeg[nxt]--;
      if (indeg[nxt] === 0) ready.push(nxt);
    }
  }

  if (result.length < n) {
    const rest = boxes
      .map((b, i) => ({ b, i }))
      .filter((x) => !used[x.i])
      .sort((a, b) => depthScore(a.b) - depthScore(b.b))
      .map((x) => x.b);
    result.push(...rest);
  }
  return result;
}

/**
 * Returns the 3 camera-visible face quads of a box in isometric (+X,+Y,+Z) view
 * in world coordinates (mm), accounting for arbitrary rotY.
 */
export function getBoxVisibleFaces(
  box: Pick<StructuralBox, 'cx' | 'cy' | 'cz' | 'w' | 'h' | 'd' | 'rotY'>,
): Array<{ key: 'top' | 'front' | 'right'; pts: Vec3Mm[] }> {
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;
  const rad = (box.rotY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Camera direction is (+1, +1, +1). Local X axis world normal is (cos, 0, -sin);
  // local Z axis world normal is (sin, 0, cos).
  const dotX = cos - sin;
  const dotZ = sin + cos;
  const sx = dotX >= 0 ? hx : -hx;
  const sz = dotZ >= 0 ? hz : -hz;

  const pt = (lx: number, ly: number, lz: number) => boxLocalToWorld(box, lx, ly, lz);

  const topPts = [
    pt(-hx, hy, -hz),
    pt(hx, hy, -hz),
    pt(hx, hy, hz),
    pt(-hx, hy, hz),
  ];
  const xFacePts = [
    pt(sx, -hy, -hz),
    pt(sx, -hy, hz),
    pt(sx, hy, hz),
    pt(sx, hy, -hz),
  ];
  const zFacePts = [
    pt(-hx, -hy, sz),
    pt(hx, -hy, sz),
    pt(hx, hy, sz),
    pt(-hx, hy, sz),
  ];

  // Assign 'front' vs 'right' lighting keys according to which rotated normal faces world +Z more closely
  const xNormalZ = Math.abs(dotX >= 0 ? -sin : sin);
  const zNormalZ = Math.abs(dotZ >= 0 ? cos : -cos);

  if (zNormalZ >= xNormalZ) {
    return [
      { key: 'top', pts: topPts },
      { key: 'front', pts: zFacePts },
      { key: 'right', pts: xFacePts },
    ];
  }
  return [
    { key: 'top', pts: topPts },
    { key: 'front', pts: xFacePts },
    { key: 'right', pts: zFacePts },
  ];
}

/**
 * Generates concentric profile ring segments and 45-deg corner miter lines in world space (mm)
 * for a milled facade StructuralBox. Matches furnitureBuilder.ts 3D geometry.
 */
export function getMilledFacadeFeatureLines(
  box: StructuralBox,
): { ringLoops: Vec3Mm[][]; miterSegments: Array<[Vec3Mm, Vec3Mm]> } {
  const profileId = box.frontProfileId;
  if (!profileId) return { ringLoops: [], miterSegments: [] };

  const rings = getScaledProfileRings(box.w, box.h, box.d, profileId);
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const zBack = -box.d * 0.5;

  // Deduplicate rings with almost identical d (except keep inner step edge once)
  const filteredRings: ProfileRing[] = [];
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    if (r.d >= hx - 1 || r.d >= hy - 1) continue;
    const prev = filteredRings[filteredRings.length - 1];
    if (prev && Math.abs(prev.d - r.d) < 0.4) {
      // Keep the deeper/step ring position at the same d
      continue;
    }
    filteredRings.push(r);
  }

  const ringLoops: Vec3Mm[][] = [];
  const cornerPtsByRing: Vec3Mm[][] = [];

  for (const r of filteredRings) {
    const x0 = -hx + r.d;
    const x1 = hx - r.d;
    const y0 = -hy + r.d;
    const y1 = hy - r.d;
    const lz = zBack + r.h;
    const corners = [
      boxLocalToWorld(box, x0, y0, lz),
      boxLocalToWorld(box, x1, y0, lz),
      boxLocalToWorld(box, x1, y1, lz),
      boxLocalToWorld(box, x0, y1, lz),
    ];
    cornerPtsByRing.push(corners);
    // Skip outer border d=0 in ringLoops since box perimeter already draws outer border
    if (r.d > 0.5) {
      ringLoops.push(corners);
    }
  }

  // 45° corner miter lines connecting outer ring to innermost frame ring
  const miterSegments: Array<[Vec3Mm, Vec3Mm]> = [];
  if (cornerPtsByRing.length >= 2) {
    const first = cornerPtsByRing[0];
    const last = cornerPtsByRing[cornerPtsByRing.length - 1];
    for (let c = 0; c < 4; c++) {
      miterSegments.push([first[c], last[c]]);
    }
  }

  return { ringLoops, miterSegments };
}

/**
 * Exact cross-section polygon for a StructuralBox cut by a plane.
 * When `box.frontProfileId` is present, evaluates the true stepped/chamfered/V-grooved
 * profile thickness along the cut line instead of returning a flat rectangular bounding box!
 */
export function computeMilledBoxPlaneIntersection(
  box: StructuralBox,
  plane: PlaneMm,
): Vec3Mm[] {
  const flatPoly = computeBoxPlaneIntersection(box, plane);
  if (!box.frontProfileId || flatPoly.length < 3) return flatPoly;

  // Transform plane normal and point into box-local space
  const rad = (box.rotY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const worldToLocal = (p: Vec3Mm): Vec3Mm => {
    const dx = p.x - box.cx;
    const dy = p.y - box.cy;
    const dz = p.z - box.cz;
    return {
      x: dx * cos - dz * sin,
      y: dy,
      z: dx * sin + dz * cos,
    };
  };

  const nLoc: Vec3Mm = {
    x: plane.nx * cos - plane.nz * sin,
    y: plane.ny,
    z: plane.nx * sin + plane.nz * cos,
  };
  const pLoc = worldToLocal({ x: plane.px, y: plane.py, z: plane.pz });

  // If the plane is parallel to the facade front face (|nLoc.z| > 0.96), fallback to flatPoly
  if (Math.abs(nLoc.z) > 0.96) return flatPoly;

  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const zBack = -box.d * 0.5;

  // Compute the 2D cut line in (lx, ly) inside [-hx, hx] x [-hy, hy] at z = 0:
  // nLoc.x * lx + nLoc.y * ly = nLoc.x * pLoc.x + nLoc.y * pLoc.y - nLoc.z * (0 - pLoc.z)
  const rhs = nLoc.x * pLoc.x + nLoc.y * pLoc.y + nLoc.z * pLoc.z;
  const lenXY = Math.hypot(nLoc.x, nLoc.y);
  if (lenXY < 1e-4) return flatPoly;

  // Line: (nLoc.x) * x + (nLoc.y) * y = rhs (ignoring slight z tilt when projecting onto XY footprint,
  // or better: take min/max of flatPoly in local XY for exact endpoints!).
  const localPoly = flatPoly.map(worldToLocal);
  let pStart = localPoly[0];
  let pEnd = localPoly[0];
  const tx = -nLoc.y / lenXY;
  const ty = nLoc.x / lenXY;
  let minT = Infinity;
  let maxT = -Infinity;
  for (const v of localPoly) {
    const projT = v.x * tx + v.y * ty;
    if (projT < minT) {
      minT = projT;
      pStart = v;
    }
    if (projT > maxT) {
      maxT = projT;
      pEnd = v;
    }
  }
  void rhs;

  const spanLen = Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y);
  if (spanLen < 1) return flatPoly;

  const rings = getScaledProfileRings(box.w, box.h, box.d, box.frontProfileId);

  // Collect parameter t in [0, 1] at every profile transition + uniform samples
  const ts = new Set<number>([0, 1]);
  const addBreakIfInRange = (val: number, v0: number, v1: number) => {
    const dv = v1 - v0;
    if (Math.abs(dv) < 1e-5) return;
    const t = (val - v0) / dv;
    if (t > 0.001 && t < 0.999) {
      ts.add(Number(t.toFixed(5)));
    }
  };

  for (const r of rings) {
    addBreakIfInRange(-hx + r.d, pStart.x, pEnd.x);
    addBreakIfInRange(hx - r.d, pStart.x, pEnd.x);
    addBreakIfInRange(-hy + r.d, pStart.y, pEnd.y);
    addBreakIfInRange(hy - r.d, pStart.y, pEnd.y);
    // Vertical step discontinuity: sample just before and just after
    for (const edgeVal of [-hx + r.d, hx - r.d]) {
      const dv = pEnd.x - pStart.x;
      if (Math.abs(dv) > 1e-5) {
        const t = (edgeVal - pStart.x) / dv;
        if (t > 0.002 && t < 0.998) {
          ts.add(Number(Math.max(0, t - 0.0004).toFixed(5)));
          ts.add(Number(Math.min(1, t + 0.0004).toFixed(5)));
        }
      }
    }
    for (const edgeVal of [-hy + r.d, hy - r.d]) {
      const dv = pEnd.y - pStart.y;
      if (Math.abs(dv) > 1e-5) {
        const t = (edgeVal - pStart.y) / dv;
        if (t > 0.002 && t < 0.998) {
          ts.add(Number(Math.max(0, t - 0.0004).toFixed(5)));
          ts.add(Number(Math.min(1, t + 0.0004).toFixed(5)));
        }
      }
    }
  }

  // Also add diagonal corners where |x| = hx - d meets |y| = hy - d
  addBreakIfInRange(0, pStart.x, pEnd.x);
  addBreakIfInRange(0, pStart.y, pEnd.y);

  const sortedTs = Array.from(ts).sort((a, b) => a - b);

  // Build closed loop: back edge from t=0..1, then front profiled edge from t=1..0
  const resultLocal: Vec3Mm[] = [];
  for (const t of sortedTs) {
    const lx = pStart.x + (pEnd.x - pStart.x) * t;
    const ly = pStart.y + (pEnd.y - pStart.y) * t;
    resultLocal.push({ x: lx, y: ly, z: zBack });
  }
  for (let i = sortedTs.length - 1; i >= 0; i--) {
    const t = sortedTs[i];
    const lx = pStart.x + (pEnd.x - pStart.x) * t;
    const ly = pStart.y + (pEnd.y - pStart.y) * t;
    const distFromEdge = Math.max(
      0,
      Math.min(hx - Math.abs(lx), hy - Math.abs(ly)),
    );
    const profH = evalProfileHeightMm(rings, distFromEdge);
    resultLocal.push({ x: lx, y: ly, z: zBack + profH });
  }

  return resultLocal.map((lp) => boxLocalToWorld(box, lp.x, lp.y, lp.z));
}

