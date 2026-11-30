import { GridStepMm, RoomConfig, SceneModule, SnapGuide } from '../types/furniture';
import { getRoomBounds, getRoomWalls } from './roomGeometry';

export interface ModuleBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  effW: number;
  effD: number;
  cx: number;
  cz: number;
}

export function getEffectiveFootprint(w: number, d: number, rotationYDeg: number): { effW: number; effD: number } {
  const rad = (rotationYDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return {
    effW: w * cos + d * sin,
    effD: w * sin + d * cos,
  };
}

export function getModuleBounds(m: Pick<SceneModule, 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'rotationY'>): ModuleBounds {
  const { effW, effD } = getEffectiveFootprint(m.w, m.d, m.rotationY);
  return {
    minX: m.x - effW / 2,
    maxX: m.x + effW / 2,
    minY: m.y,
    maxY: m.y + m.h,
    minZ: m.z - effD / 2,
    maxZ: m.z + effD / 2,
    effW,
    effD,
    cx: m.x,
    cz: m.z,
  };
}

export interface SnapOptions {
  gridStepMm: GridStepMm;
  magneticSnap: boolean;
  clampToRoom: boolean;
  snapVertical?: boolean;
  thresholdMm?: number;
}

export interface SnapResult {
  x: number;
  y: number;
  z: number;
  guides: SnapGuide[];
}

export function snapPosition(
  candidate: Pick<SceneModule, 'id' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'rotationY'>,
  others: SceneModule[],
  room: RoomConfig,
  options: SnapOptions,
): SnapResult {
  const threshold = options.thresholdMm ?? 38;
  const { effW, effD } = getEffectiveFootprint(candidate.w, candidate.d, candidate.rotationY);
  const bounds = getRoomBounds(room);
  const walls = getRoomWalls(room);

  let x = candidate.x;
  let y = candidate.y;
  let z = candidate.z;

  const guides: SnapGuide[] = [];
  let snappedX = false;
  let snappedZ = false;
  let snappedY = false;

  if (options.magneticSnap) {
    let bestDx = threshold + 1;
    let bestGuideX: SnapGuide | null = null;

    let bestDz = threshold + 1;
    let bestGuideZ: SnapGuide | null = null;

    let bestDy = threshold + 1;
    let bestGuideY: SnapGuide | null = null;

    const minX = x - effW / 2;
    const maxX = x + effW / 2;
    const minZ = z - effD / 2;
    const maxZ = z + effD / 2;
    const minY = y;
    const maxY = y + candidate.h;

    // Orthogonal walls & angled wall corner snapping
    for (const w of walls) {
      if (Math.abs(w.x1 - w.x2) < 5) {
        // Vertical wall along Z at X = w.x1
        const wallX = w.x1;
        const zOverlap = maxZ >= Math.min(w.z1, w.z2) - 100 && minZ <= Math.max(w.z1, w.z2) + 100;
        if (zOverlap) {
          if (Math.abs(minX - wallX) < bestDx) {
            bestDx = Math.abs(minX - wallX);
            x = wallX + effW / 2;
            snappedX = true;
            bestGuideX = {
              axis: 'x',
              valueMm: wallX,
              minA: Math.max(bounds.minZ, minZ - 150),
              maxA: Math.min(bounds.maxZ, maxZ + 150),
              constB: y + 5,
            };
          }
          if (Math.abs(maxX - wallX) < bestDx) {
            bestDx = Math.abs(maxX - wallX);
            x = wallX - effW / 2;
            snappedX = true;
            bestGuideX = {
              axis: 'x',
              valueMm: wallX,
              minA: Math.max(bounds.minZ, minZ - 150),
              maxA: Math.min(bounds.maxZ, maxZ + 150),
              constB: y + 5,
            };
          }
        }
      } else if (Math.abs(w.z1 - w.z2) < 5) {
        // Horizontal wall along X at Z = w.z1
        const wallZ = w.z1;
        const xOverlap = maxX >= Math.min(w.x1, w.x2) - 100 && minX <= Math.max(w.x1, w.x2) + 100;
        if (xOverlap) {
          if (Math.abs(minZ - wallZ) < bestDz) {
            bestDz = Math.abs(minZ - wallZ);
            z = wallZ + effD / 2;
            snappedZ = true;
            bestGuideZ = {
              axis: 'z',
              valueMm: wallZ,
              minA: Math.max(bounds.minX, minX - 150),
              maxA: Math.min(bounds.maxX, maxX + 150),
              constB: y + 5,
            };
          }
          if (Math.abs(maxZ - wallZ) < bestDz) {
            bestDz = Math.abs(maxZ - wallZ);
            z = wallZ - effD / 2;
            snappedZ = true;
            bestGuideZ = {
              axis: 'z',
              valueMm: wallZ,
              minA: Math.max(bounds.minX, minX - 150),
              maxA: Math.min(bounds.maxX, maxX + 150),
              constB: y + 5,
            };
          }
        }
      }
    }

    // Floor & ceiling Y snap
    if (options.snapVertical) {
      if (Math.abs(minY - 0) < bestDy) {
        bestDy = Math.abs(minY - 0);
        y = 0;
        snappedY = true;
      }
      if (Math.abs(maxY - room.height) < bestDy) {
        bestDy = Math.abs(maxY - room.height);
        y = room.height - candidate.h;
        snappedY = true;
      }
    }

    // Neighbor module snaps
    for (const other of others) {
      if (other.id === candidate.id || !other.visible) continue;
      const ob = getModuleBounds(other);

      const zClose = maxZ >= ob.minZ - 600 && minZ <= ob.maxZ + 600;
      if (zClose) {
        const xPairs: Array<{ curr: number; target: number; newX: number }> = [
          { curr: minX, target: ob.maxX, newX: ob.maxX + effW / 2 },
          { curr: maxX, target: ob.minX, newX: ob.minX - effW / 2 },
          { curr: minX, target: ob.minX, newX: ob.minX + effW / 2 },
          { curr: maxX, target: ob.maxX, newX: ob.maxX - effW / 2 },
          { curr: x, target: ob.cx, newX: ob.cx },
        ];
        for (const p of xPairs) {
          const dist = Math.abs(p.curr - p.target);
          if (dist < bestDx) {
            bestDx = dist;
            x = p.newX;
            snappedX = true;
            bestGuideX = {
              axis: 'x',
              valueMm: p.target,
              minA: Math.min(minZ, ob.minZ) - 120,
              maxA: Math.max(maxZ, ob.maxZ) + 120,
              constB: Math.max(y, ob.minY) + 10,
            };
          }
        }
      }

      const xClose = maxX >= ob.minX - 600 && minX <= ob.maxX + 600;
      if (xClose) {
        const zPairs: Array<{ curr: number; target: number; newZ: number }> = [
          { curr: minZ, target: ob.maxZ, newZ: ob.maxZ + effD / 2 },
          { curr: maxZ, target: ob.minZ, newZ: ob.minZ - effD / 2 },
          { curr: minZ, target: ob.minZ, newZ: ob.minZ + effD / 2 },
          { curr: maxZ, target: ob.maxZ, newZ: ob.maxZ - effD / 2 },
          { curr: z, target: ob.cz, newZ: ob.cz },
        ];
        for (const p of zPairs) {
          const dist = Math.abs(p.curr - p.target);
          if (dist < bestDz) {
            bestDz = dist;
            z = p.newZ;
            snappedZ = true;
            bestGuideZ = {
              axis: 'z',
              valueMm: p.target,
              minA: Math.min(minX, ob.minX) - 120,
              maxA: Math.max(maxX, ob.maxX) + 120,
              constB: Math.max(y, ob.minY) + 10,
            };
          }
        }
      }

      if (options.snapVertical) {
        const yPairs: Array<{ curr: number; target: number; newY: number }> = [
          { curr: minY, target: ob.maxY, newY: ob.maxY },
          { curr: maxY, target: ob.minY, newY: ob.minY - candidate.h },
          { curr: minY, target: ob.minY, newY: ob.minY },
          { curr: maxY, target: ob.maxY, newY: ob.maxY - candidate.h },
        ];
        for (const p of yPairs) {
          const dist = Math.abs(p.curr - p.target);
          if (dist < bestDy) {
            bestDy = dist;
            y = p.newY;
            snappedY = true;
            bestGuideY = {
              axis: 'y',
              valueMm: p.target,
              minA: Math.min(minX, ob.minX) - 120,
              maxA: Math.max(maxX, ob.maxX) + 120,
              constB: Math.max(minZ, ob.minZ) + 10,
            };
          }
        }
      }
    }

    if (bestGuideX) guides.push(bestGuideX);
    if (bestGuideZ) guides.push(bestGuideZ);
    if (bestGuideY) guides.push(bestGuideY);
  }

  // Grid snapping fallback
  if (options.gridStepMm > 0) {
    const step = options.gridStepMm;
    if (!snappedX) {
      const snappedMinX = Math.round((x - effW / 2) / step) * step;
      x = snappedMinX + effW / 2;
    }
    if (!snappedZ) {
      const snappedMinZ = Math.round((z - effD / 2) / step) * step;
      z = snappedMinZ + effD / 2;
    }
    if (options.snapVertical && !snappedY) {
      y = Math.round(y / step) * step;
    }
  }

  // Clamp inside room bounding box
  if (options.clampToRoom) {
    x = Math.max(bounds.minX + effW / 2, Math.min(bounds.maxX - effW / 2, x));
    z = Math.max(bounds.minZ + effD / 2, Math.min(bounds.maxZ - effD / 2, z));
    y = Math.max(0, Math.min(Math.max(0, room.height - candidate.h), y));
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    z: Math.round(z),
    guides,
  };
}

export function findCollisions(
  target: Pick<SceneModule, 'id' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'rotationY'>,
  others: SceneModule[],
): string[] {
  const a = getModuleBounds(target);
  const eps = 2;
  const colliding: string[] = [];

  for (const other of others) {
    if (other.id === target.id || !other.visible) continue;
    const b = getModuleBounds(other);
    const overlapX = a.minX + eps < b.maxX && a.maxX - eps > b.minX;
    const overlapY = a.minY + eps < b.maxY && a.maxY - eps > b.minY;
    const overlapZ = a.minZ + eps < b.maxZ && a.maxZ - eps > b.minZ;
    if (overlapX && overlapY && overlapZ) {
      colliding.push(other.id);
    }
  }

  return colliding;
}

export function findAllCollidingIds(modules: SceneModule[]): Set<string> {
  const result = new Set<string>();
  for (let i = 0; i < modules.length; i++) {
    const aMod = modules[i];
    if (!aMod.visible) continue;
    const a = getModuleBounds(aMod);
    for (let j = i + 1; j < modules.length; j++) {
      const bMod = modules[j];
      if (!bMod.visible) continue;
      const b = getModuleBounds(bMod);
      const eps = 2;
      if (
        a.minX + eps < b.maxX &&
        a.maxX - eps > b.minX &&
        a.minY + eps < b.maxY &&
        a.maxY - eps > b.minY &&
        a.minZ + eps < b.maxZ &&
        a.maxZ - eps > b.minZ
      ) {
        result.add(aMod.id);
        result.add(bMod.id);
      }
    }
  }
  return result;
}
