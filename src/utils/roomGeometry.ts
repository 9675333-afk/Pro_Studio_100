import { RoomConfig, RoomPoint } from '../types/furniture';

export interface WallSegment {
  index: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  lengthMm: number;
  angleDeg: number; // wall tangent angle in XZ
  nx: number; // inward unit normal X
  nz: number; // inward unit normal Z
  rotationYDeg: number; // module rotationY when placed flush against this wall facing inward
}

export function getDefaultRectPolygon(width: number, depth: number): RoomPoint[] {
  return [
    { x: 0, z: 0 },
    { x: width, z: 0 },
    { x: width, z: depth },
    { x: 0, z: depth },
  ];
}

export function getRoomPolygon(room: RoomConfig): RoomPoint[] {
  if (room.polygon && room.polygon.length >= 3) {
    return room.polygon;
  }
  return getDefaultRectPolygon(room.width, room.depth);
}

/**
 * Signed area in XZ plane: positive if clockwise in screen/top-down X-right, Z-down coords
 */
export function getPolygonSignedArea(poly: RoomPoint[]): number {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % poly.length];
    area += p1.x * p2.z - p2.x * p1.z;
  }
  return area * 0.5;
}

export function getRoomBounds(room: RoomConfig): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
} {
  const poly = getRoomPolygon(room);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: Math.max(500, maxX - minX),
    depth: Math.max(500, maxZ - minZ),
  };
}

/**
 * Computes all room wall segments with guaranteed inward normals.
 */
export function getRoomWalls(room: RoomConfig): WallSegment[] {
  const poly = getRoomPolygon(room);
  const signedArea = getPolygonSignedArea(poly);
  // In X-right, Z-down: clockwise (signedArea > 0) means inward normal of (dx, dz) is (-dz, dx).
  const sign = signedArea >= 0 ? 1 : -1;

  const walls: WallSegment[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % poly.length];
    const dx = p2.x - p1.x;
    const dz = p2.z - p1.z;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;

    const nx = (-dz / len) * sign;
    const nz = (dx / len) * sign;

    // Three.js rotationY = 0 faces +Z. Rotating +Z by theta around Y gives (sin(theta), cos(theta)).
    // Wait: in Three.js, rotating vector (0, 0, 1) around Y by theta gives (sin(theta), 0, cos(theta)).
    const rotRad = Math.atan2(nx, nz);
    const rotationYDeg = Math.round(((rotRad * 180) / Math.PI) * 10) / 10;
    const angleDeg = Math.round(((Math.atan2(dz, dx) * 180) / Math.PI) * 10) / 10;

    walls.push({
      index: i,
      x1: p1.x,
      z1: p1.z,
      x2: p2.x,
      z2: p2.z,
      lengthMm: Math.round(len),
      angleDeg,
      nx,
      nz,
      rotationYDeg,
    });
  }
  return walls;
}

export function isPointInPolygon(x: number, z: number, poly: RoomPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Snaps an object of depth `objD` to the closest room wall segment (including angled walls),
 * orienting it flush against that wall facing inward.
 */
export function snapToNearestWall(
  x: number,
  z: number,
  objD: number,
  room: RoomConfig,
  thresholdMm = 350,
): { x: number; z: number; rotationY: number; wallIndex: number } | null {
  const walls = getRoomWalls(room);
  let bestDist = thresholdMm;
  let best: { x: number; z: number; rotationY: number; wallIndex: number } | null = null;

  for (const w of walls) {
    const vx = w.x2 - w.x1;
    const vz = w.z2 - w.z1;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1) continue;
    let t = ((x - w.x1) * vx + (z - w.z1) * vz) / lenSq;
    t = Math.max(0.05, Math.min(0.95, t));
    const px = w.x1 + t * vx;
    const pz = w.z1 + t * vz;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < bestDist) {
      bestDist = dist;
      best = {
        x: Math.round(px + w.nx * (objD / 2)),
        z: Math.round(pz + w.nz * (objD / 2)),
        rotationY: w.rotationYDeg,
        wallIndex: w.index,
      };
    }
  }
  return best;
}

export const ROOM_SHAPE_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  build: (w: number, d: number) => RoomPoint[];
}> = [
  {
    id: 'rect',
    name: 'Прямоугольная',
    description: 'Классическая комната 90°',
    build: (w, d) => getDefaultRectPolygon(w, d),
  },
  {
    id: 'l-shape',
    name: 'Г-образная ниша',
    description: 'Выступ в правом дальнем углу',
    build: (w, d) => [
      { x: 0, z: 0 },
      { x: Math.round(w * 0.65), z: 0 },
      { x: Math.round(w * 0.65), z: Math.round(d * 0.35) },
      { x: w, z: Math.round(d * 0.35) },
      { x: w, z: d },
      { x: 0, z: d },
    ],
  },
  {
    id: 'angled-corner',
    name: 'Скошенный угол (45°)',
    description: 'Комната с непрямым углом',
    build: (w, d) => [
      { x: 0, z: 0 },
      { x: Math.round(w * 0.68), z: 0 },
      { x: w, z: Math.round(d * 0.36) },
      { x: w, z: d },
      { x: 0, z: d },
    ],
  },
  {
    id: 'bay-window',
    name: 'Эркер / Трапеция',
    description: 'Трапециевидная стена с непрямыми углами',
    build: (w, d) => [
      { x: Math.round(w * 0.14), z: 0 },
      { x: Math.round(w * 0.86), z: 0 },
      { x: w, z: Math.round(d * 0.35) },
      { x: w, z: d },
      { x: 0, z: d },
      { x: 0, z: Math.round(d * 0.35) },
    ],
  },
];
