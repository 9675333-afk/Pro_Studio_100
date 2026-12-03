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

/**
 * Swept axis-separated collision blocking (X -> Z -> Y).
 * Prevents fast-drag tunneling through neighbors and slides smoothly flush along faces.
 */
export function resolveBlockedDragPosition(
  candidate: Pick<SceneModule, 'id' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'rotationY'>,
  prevValid: { x: number; y: number; z: number },
  others: SceneModule[],
): { x: number; y: number; z: number; blocked: boolean } {
  const { effW, effD } = getEffectiveFootprint(candidate.w, candidate.d, candidate.rotationY);
  const h = candidate.h;
  const eps = 1.5;

  const obstacles = others
    .filter((o) => o.id !== candidate.id && o.visible)
    .map((o) => getModuleBounds(o));

  let resX = candidate.x;
  let resY = candidate.y;
  let resZ = candidate.z;
  let blocked = false;

  const overlaps2D = (aMin: number, aMax: number, bMin: number, bMax: number) =>
    aMin + eps < bMax && aMax - eps > bMin;

  // 1. Resolve X from prevValid.x -> resX while at (prevValid.y, prevValid.z)
  const pMinY = prevValid.y;
  const pMaxY = prevValid.y + h;
  const pMinZ = prevValid.z - effD / 2;
  const pMaxZ = prevValid.z + effD / 2;
  const prevMinX = prevValid.x - effW / 2;
  const prevMaxX = prevValid.x + effW / 2;

  for (const ob of obstacles) {
    if (!overlaps2D(pMinY, pMaxY, ob.minY, ob.maxY) || !overlaps2D(pMinZ, pMaxZ, ob.minZ, ob.maxZ)) {
      continue;
    }
    // Skip blocking if prevValid was already overlapping on X (allow user to move out)
    const wasOverlappingX = overlaps2D(prevMinX, prevMaxX, ob.minX, ob.maxX);
    if (wasOverlappingX) continue;

    const candMinX = resX - effW / 2;
    const candMaxX = resX + effW / 2;
    const sweepMinX = Math.min(prevMinX, candMinX);
    const sweepMaxX = Math.max(prevMaxX, candMaxX);

    if (overlaps2D(sweepMinX, sweepMaxX, ob.minX, ob.maxX)) {
      if (prevValid.x <= ob.cx) {
        const clampedX = Math.round(ob.minX - effW / 2);
        if (resX > clampedX) {
          resX = clampedX;
          blocked = true;
        }
      } else {
        const clampedX = Math.round(ob.maxX + effW / 2);
        if (resX < clampedX) {
          resX = clampedX;
          blocked = true;
        }
      }
    }
  }

  // 2. Resolve Z from prevValid.z -> resZ while at (resX, prevValid.y)
  const rMinX = resX - effW / 2;
  const rMaxX = resX + effW / 2;
  const prevMinZ = prevValid.z - effD / 2;
  const prevMaxZ = prevValid.z + effD / 2;

  for (const ob of obstacles) {
    if (!overlaps2D(pMinY, pMaxY, ob.minY, ob.maxY) || !overlaps2D(rMinX, rMaxX, ob.minX, ob.maxX)) {
      continue;
    }
    const wasOverlappingZ = overlaps2D(prevMinZ, prevMaxZ, ob.minZ, ob.maxZ);
    if (wasOverlappingZ) continue;

    const candMinZ = resZ - effD / 2;
    const candMaxZ = resZ + effD / 2;
    const sweepMinZ = Math.min(prevMinZ, candMinZ);
    const sweepMaxZ = Math.max(prevMaxZ, candMaxZ);

    if (overlaps2D(sweepMinZ, sweepMaxZ, ob.minZ, ob.maxZ)) {
      if (prevValid.z <= ob.cz) {
        const clampedZ = Math.round(ob.minZ - effD / 2);
        if (resZ > clampedZ) {
          resZ = clampedZ;
          blocked = true;
        }
      } else {
        const clampedZ = Math.round(ob.maxZ + effD / 2);
        if (resZ < clampedZ) {
          resZ = clampedZ;
          blocked = true;
        }
      }
    }
  }

  // 3. Resolve Y from prevValid.y -> resY while at (resX, resZ)
  const rMinZ = resZ - effD / 2;
  const rMaxZ = resZ + effD / 2;

  for (const ob of obstacles) {
    if (!overlaps2D(rMinX, rMaxX, ob.minX, ob.maxX) || !overlaps2D(rMinZ, rMaxZ, ob.minZ, ob.maxZ)) {
      continue;
    }
    const wasOverlappingY = overlaps2D(pMinY, pMaxY, ob.minY, ob.maxY);
    if (wasOverlappingY) continue;

    const candMinY = resY;
    const candMaxY = resY + h;
    const sweepMinY = Math.min(pMinY, candMinY);
    const sweepMaxY = Math.max(pMaxY, candMaxY);

    if (overlaps2D(sweepMinY, sweepMaxY, ob.minY, ob.maxY)) {
      const obCy = (ob.minY + ob.maxY) / 2;
      if (prevValid.y + h / 2 <= obCy) {
        const clampedY = Math.round(ob.minY - h);
        if (resY > clampedY) {
          resY = Math.max(0, clampedY);
          blocked = true;
        }
      } else {
        const clampedY = Math.round(ob.maxY);
        if (resY < clampedY) {
          resY = clampedY;
          blocked = true;
        }
      }
    }
  }

  return {
    x: Math.round(resX),
    y: Math.round(resY),
    z: Math.round(resZ),
    blocked,
  };
}

export interface SnapSwapCandidate {
  draggedId: string;
  draggedName: string;
  neighborId: string;
  neighborName: string;
  matchedAxis: 'x' | 'z';
  targetDragged: { x: number; y: number; z: number; rotationY: number };
  targetNeighbor: { x: number; y: number; z: number; rotationY: number };
}

/**
 * Detects when a dragged module passed onto/over a neighbor (via Shift+LMB or unblocked drag)
 * AND at least one side/center snapped flush with that neighbor.
 * Computes clean anchor-preserving swap positions even when module widths differ.
 */
export function findSnapSwapCandidate(
  draggedMod: SceneModule,
  dragStart: { x: number; y: number; z: number; rotationY: number },
  others: SceneModule[],
  room: RoomConfig,
): SnapSwapCandidate | null {
  const a = getModuleBounds(draggedMod);
  const sideTol = 18;
  const roomBounds = getRoomBounds(room);

  let best: { cand: SnapSwapCandidate; score: number } | null = null;

  for (const other of others) {
    if (other.id === draggedMod.id || !other.visible || other.locked) continue;
    const b = getModuleBounds(other);

    // Must have started noticeably away from target neighbor
    const distFromStart = Math.hypot(dragStart.x - b.cx, dragStart.z - b.cz);
    if (distFromStart < 60) continue;

    // Must overlap noticeably in XZ and share vertical tier
    const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
    const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    if (overlapX < 35 || overlapZ < 35 || overlapY < 40) continue;

    // Side coincidence check
    const matchMinX = Math.abs(a.minX - b.minX) <= sideTol;
    const matchMaxX = Math.abs(a.maxX - b.maxX) <= sideTol;
    const matchCx = Math.abs(a.cx - b.cx) <= sideTol;
    const matchMinZ = Math.abs(a.minZ - b.minZ) <= sideTol;
    const matchMaxZ = Math.abs(a.maxZ - b.maxZ) <= sideTol;
    const matchCz = Math.abs(a.cz - b.cz) <= sideTol;

    if (!matchMinX && !matchMaxX && !matchCx && !matchMinZ && !matchMaxZ && !matchCz) {
      continue;
    }

    const startFoot = getEffectiveFootprint(draggedMod.w, draggedMod.d, dragStart.rotationY);
    const startB = {
      minX: dragStart.x - startFoot.effW / 2,
      maxX: dragStart.x + startFoot.effW / 2,
      minZ: dragStart.z - startFoot.effD / 2,
      maxZ: dragStart.z + startFoot.effD / 2,
      effW: startFoot.effW,
      effD: startFoot.effD,
      cx: dragStart.x,
      cz: dragStart.z,
    };

    const swappedRotA = other.rotationY;
    const swappedRotB = dragStart.rotationY;
    const newFootA = getEffectiveFootprint(draggedMod.w, draggedMod.d, swappedRotA);
    const newFootB = getEffectiveFootprint(other.w, other.d, swappedRotB);

    const dx = b.cx - startB.cx;
    const dz = b.cz - startB.cz;

    let ax = b.cx;
    let az = b.cz;
    let bx = startB.cx;
    let bz = startB.cz;

    const rowOverlapZ = Math.min(startB.maxZ, b.maxZ) - Math.max(startB.minZ, b.minZ);
    const colOverlapX = Math.min(startB.maxX, b.maxX) - Math.max(startB.minX, b.minX);
    const matchedAxis: 'x' | 'z' = Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z';

    if (matchedAxis === 'x') {
      const touchingHoriz =
        rowOverlapZ > 50 &&
        (dx >= 0
          ? Math.abs(b.minX - startB.maxX) <= 24
          : Math.abs(startB.minX - b.maxX) <= 24);

      if (touchingHoriz && swappedRotA === swappedRotB) {
        // Adjacent modules in a row: preserve outer span and close seam cleanly
        if (dx >= 0) {
          bx = startB.minX + newFootB.effW / 2;
          ax = b.maxX - newFootA.effW / 2;
        } else {
          bx = startB.maxX - newFootB.effW / 2;
          ax = b.minX + newFootA.effW / 2;
        }
      } else {
        if (matchMinX) ax = b.minX + newFootA.effW / 2;
        else if (matchMaxX) ax = b.maxX - newFootA.effW / 2;
        else ax = b.cx;
        bx = startB.cx;
      }

      // Align Z cleanly to matching wall/back line
      if (Math.abs(startB.minZ - b.minZ) <= 25) {
        az = b.minZ + newFootA.effD / 2;
        bz = startB.minZ + newFootB.effD / 2;
      } else if (Math.abs(startB.maxZ - b.maxZ) <= 25) {
        az = b.maxZ - newFootA.effD / 2;
        bz = startB.maxZ - newFootB.effD / 2;
      } else if (matchMinZ) {
        az = b.minZ + newFootA.effD / 2;
      } else if (matchMaxZ) {
        az = b.maxZ - newFootA.effD / 2;
      }
    } else {
      const touchingVert =
        colOverlapX > 50 &&
        (dz >= 0
          ? Math.abs(b.minZ - startB.maxZ) <= 24
          : Math.abs(startB.minZ - b.maxZ) <= 24);

      if (touchingVert && swappedRotA === swappedRotB) {
        if (dz >= 0) {
          bz = startB.minZ + newFootB.effD / 2;
          az = b.maxZ - newFootA.effD / 2;
        } else {
          bz = startB.maxZ - newFootB.effD / 2;
          az = b.minZ + newFootA.effD / 2;
        }
      } else {
        if (matchMinZ) az = b.minZ + newFootA.effD / 2;
        else if (matchMaxZ) az = b.maxZ - newFootA.effD / 2;
        else az = b.cz;
        bz = startB.cz;
      }

      if (Math.abs(startB.minX - b.minX) <= 25) {
        ax = b.minX + newFootA.effW / 2;
        bx = startB.minX + newFootB.effW / 2;
      } else if (Math.abs(startB.maxX - b.maxX) <= 25) {
        ax = b.maxX - newFootA.effW / 2;
        bx = startB.maxX - newFootB.effW / 2;
      } else if (matchMinX) {
        ax = b.minX + newFootA.effW / 2;
      } else if (matchMaxX) {
        ax = b.maxX - newFootA.effW / 2;
      }
    }

    // Clamp both inside room bounds
    ax = Math.round(
      Math.max(roomBounds.minX + newFootA.effW / 2, Math.min(roomBounds.maxX - newFootA.effW / 2, ax)),
    );
    az = Math.round(
      Math.max(roomBounds.minZ + newFootA.effD / 2, Math.min(roomBounds.maxZ - newFootA.effD / 2, az)),
    );
    bx = Math.round(
      Math.max(roomBounds.minX + newFootB.effW / 2, Math.min(roomBounds.maxX - newFootB.effW / 2, bx)),
    );
    bz = Math.round(
      Math.max(roomBounds.minZ + newFootB.effD / 2, Math.min(roomBounds.maxZ - newFootB.effD / 2, bz)),
    );

    const ay = Math.round(Math.max(0, Math.min(room.height - draggedMod.h, other.y)));
    const by = Math.round(Math.max(0, Math.min(room.height - other.h, dragStart.y)));

    const areaScore = overlapX * overlapZ;
    if (!best || areaScore > best.score) {
      best = {
        score: areaScore,
        cand: {
          draggedId: draggedMod.id,
          draggedName: draggedMod.name,
          neighborId: other.id,
          neighborName: other.name,
          matchedAxis,
          targetDragged: { x: ax, y: ay, z: az, rotationY: swappedRotA },
          targetNeighbor: { x: bx, y: by, z: bz, rotationY: swappedRotB },
        },
      };
    }
  }

  return best?.cand ?? null;
}

/**
 * Coupled neighbor resize when "Взаимодействие модулей" is ON.
 * Resizing one module automatically expands/shrinks touching adjacent modules so seams stay closed.
 */
export function computeCoupledNeighborResize(
  modules: SceneModule[],
  editedId: string,
  oldMod: SceneModule,
  mergedMod: SceneModule,
  room: RoomConfig,
): { modules: SceneModule[]; adjustedNeighbors: number } | null {
  const dimsChanged =
    Math.abs(mergedMod.w - oldMod.w) > 0.5 ||
    Math.abs(mergedMod.h - oldMod.h) > 0.5 ||
    Math.abs(mergedMod.d - oldMod.d) > 0.5;
  if (!dimsChanged) return null;

  const oldB = getModuleBounds(oldMod);
  let edited: SceneModule = { ...mergedMod };
  const updatedNeighbors = new Map<string, SceneModule>();
  const roomBounds = getRoomBounds(room);

  const edgeTol = 8;
  const minCrossOverlap = 40;

  const resolveLocalHorizAxis = (
    mod: SceneModule,
    worldAxis: 'x' | 'z',
  ): { field: 'w' | 'd'; minMm: number } | null => {
    const rad = (mod.rotationY * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    if (worldAxis === 'x') {
      if (cos >= 0.7) return { field: 'w', minMm: 100 };
      if (sin >= 0.7) return { field: 'd', minMm: 16 };
      return null;
    } else {
      if (cos >= 0.7) return { field: 'd', minMm: 16 };
      if (sin >= 0.7) return { field: 'w', minMm: 100 };
      return null;
    }
  };

  // Helper to apply horizontal edge delta on world axis X or Z
  const applyHorizEdge = (worldAxis: 'x' | 'z', edgeSide: 'min' | 'max') => {
    const edB = getModuleBounds(edited);
    const oldEdge =
      worldAxis === 'x'
        ? edgeSide === 'min'
          ? oldB.minX
          : oldB.maxX
        : edgeSide === 'min'
          ? oldB.minZ
          : oldB.maxZ;
    const newEdge =
      worldAxis === 'x'
        ? edgeSide === 'min'
          ? edB.minX
          : edB.maxX
        : edgeSide === 'min'
          ? edB.minZ
          : edB.maxZ;

    const delta = newEdge - oldEdge;
    if (Math.abs(delta) <= 0.5) return;

    // Positive shrinkSign means moving edge in +delta direction SHRINKS the neighbor
    // (when edited's max edge moves +delta, neighbor's min edge moves +delta -> neighbor shrinks by +delta;
    //  when edited's min edge moves +delta, neighbor's max edge moves +delta -> neighbor expands by +delta)
    const shrinkSign = edgeSide === 'max' ? 1 : -1;

    const candidates: Array<{ mod: SceneModule; bounds: ModuleBounds; field: 'w' | 'd'; minMm: number }> = [];
    for (const rawNb of modules) {
      if (rawNb.id === editedId || !rawNb.visible || rawNb.locked) continue;
      const nb = updatedNeighbors.get(rawNb.id) ?? rawNb;
      const nbB = getModuleBounds(nb);

      const overlapY = Math.min(oldB.maxY, nbB.maxY) - Math.max(oldB.minY, nbB.minY);
      if (overlapY < minCrossOverlap) continue;

      const otherOverlap =
        worldAxis === 'x'
          ? Math.min(oldB.maxZ, nbB.maxZ) - Math.max(oldB.minZ, nbB.minZ)
          : Math.min(oldB.maxX, nbB.maxX) - Math.max(oldB.minX, nbB.minX);
      if (otherOverlap < minCrossOverlap) continue;

      const nbTouchingEdge =
        worldAxis === 'x'
          ? edgeSide === 'max'
            ? nbB.minX
            : nbB.maxX
          : edgeSide === 'max'
            ? nbB.minZ
            : nbB.maxZ;

      if (Math.abs(nbTouchingEdge - oldEdge) > edgeTol) continue;
      const axisInfo = resolveLocalHorizAxis(nb, worldAxis);
      if (!axisInfo) continue;
      candidates.push({ mod: nb, bounds: nbB, ...axisInfo });
    }

    if (candidates.length === 0) return;

    // Respect minimum size on all touching neighbors
    let actualDelta = delta;
    for (const c of candidates) {
      const curSpan = c.mod[c.field];
      const maxShrink = Math.max(0, curSpan - c.minMm);
      if (delta * shrinkSign > maxShrink) {
        actualDelta = shrinkSign * maxShrink;
      }
    }

    // Also clamp edited module if neighbor hit minimum dimension
    const excess = delta - actualDelta;
    if (Math.abs(excess) > 0.5) {
      const edAxisInfo = resolveLocalHorizAxis(edited, worldAxis);
      if (edAxisInfo) {
        const curEdVal = edited[edAxisInfo.field];
        const nextEdVal = Math.max(edAxisInfo.minMm, Math.round(curEdVal - excess * shrinkSign));
        const appliedDiff = nextEdVal - curEdVal;
        edited[edAxisInfo.field] = nextEdVal;
        if (worldAxis === 'x') {
          edited.x = Math.round(edited.x + (appliedDiff * shrinkSign) / 2);
        } else {
          edited.z = Math.round(edited.z + (appliedDiff * shrinkSign) / 2);
        }
      }
    }

    const finalEdge = oldEdge + actualDelta;
    for (const c of candidates) {
      const nextNb = { ...c.mod };
      const curSpan = nextNb[c.field];
      const nextSpan = Math.max(c.minMm, Math.round(curSpan - actualDelta * shrinkSign));
      nextNb[c.field] = nextSpan;

      const anchoredFarEdge =
        worldAxis === 'x'
          ? edgeSide === 'max'
            ? c.bounds.maxX
            : c.bounds.minX
          : edgeSide === 'max'
            ? c.bounds.maxZ
            : c.bounds.minZ;

      const nextCenter =
        edgeSide === 'max'
          ? Math.round((finalEdge + anchoredFarEdge) / 2)
          : Math.round((anchoredFarEdge + finalEdge) / 2);

      if (worldAxis === 'x') nextNb.x = nextCenter;
      else nextNb.z = nextCenter;

      updatedNeighbors.set(nextNb.id, nextNb);
    }
  };

  // Vertical Y edge coupling (wall cabinets stacked on tall units or countertops)
  const applyVertEdge = (edgeSide: 'min' | 'max') => {
    const oldEdge = edgeSide === 'min' ? oldB.minY : oldB.maxY;
    const newEdge = edgeSide === 'min' ? edited.y : edited.y + edited.h;
    const delta = newEdge - oldEdge;
    if (Math.abs(delta) <= 0.5) return;

    const shrinkSign = edgeSide === 'max' ? 1 : -1;
    const edB = getModuleBounds(edited);
    const candidates: Array<{ mod: SceneModule; bounds: ModuleBounds }> = [];

    for (const rawNb of modules) {
      if (rawNb.id === editedId || !rawNb.visible || rawNb.locked) continue;
      const nb = updatedNeighbors.get(rawNb.id) ?? rawNb;
      const nbB = getModuleBounds(nb);

      const ox = Math.min(oldB.maxX, nbB.maxX) - Math.max(oldB.minX, nbB.minX);
      const oz = Math.min(oldB.maxZ, nbB.maxZ) - Math.max(oldB.minZ, nbB.minZ);
      if (ox < minCrossOverlap || oz < minCrossOverlap) continue;

      const nbTouchingY = edgeSide === 'max' ? nbB.minY : nbB.maxY;
      if (Math.abs(nbTouchingY - oldEdge) > edgeTol) continue;
      candidates.push({ mod: nb, bounds: nbB });
    }

    if (candidates.length === 0) return;

    let actualDelta = delta;
    for (const c of candidates) {
      const maxShrink = Math.max(0, c.mod.h - 16);
      if (delta * shrinkSign > maxShrink) {
        actualDelta = shrinkSign * maxShrink;
      }
    }

    const excess = delta - actualDelta;
    if (Math.abs(excess) > 0.5) {
      const nextH = Math.max(16, Math.round(edited.h - excess * shrinkSign));
      const appliedDiff = nextH - edited.h;
      edited.h = nextH;
      if (edgeSide === 'min') {
        edited.y = Math.round(edited.y - appliedDiff);
      }
      // keep edB consistent only locally
      void edB;
    }

    const finalEdge = oldEdge + actualDelta;
    for (const c of candidates) {
      const nextNb = { ...c.mod };
      const nextH = Math.max(16, Math.round(nextNb.h - actualDelta * shrinkSign));
      nextNb.h = nextH;
      if (edgeSide === 'max') {
        nextNb.y = Math.round(finalEdge);
      }
      updatedNeighbors.set(nextNb.id, nextNb);
    }
  };

  applyHorizEdge('x', 'max');
  applyHorizEdge('x', 'min');
  applyHorizEdge('z', 'max');
  applyHorizEdge('z', 'min');
  applyVertEdge('max');
  applyVertEdge('min');

  if (updatedNeighbors.size === 0) return null;

  const clampInsideRoom = (m: SceneModule): SceneModule => {
    const { effW, effD } = getEffectiveFootprint(m.w, m.d, m.rotationY);
    return {
      ...m,
      x: Math.round(Math.max(roomBounds.minX + effW / 2, Math.min(roomBounds.maxX - effW / 2, m.x))),
      z: Math.round(Math.max(roomBounds.minZ + effD / 2, Math.min(roomBounds.maxZ - effD / 2, m.z))),
      y: Math.round(Math.max(0, Math.min(Math.max(0, room.height - m.h), m.y))),
    };
  };

  const nextModules = modules.map((m) => {
    if (m.id === editedId) return clampInsideRoom(edited);
    const nb = updatedNeighbors.get(m.id);
    return nb ? clampInsideRoom(nb) : m;
  });

  return {
    modules: nextModules,
    adjustedNeighbors: updatedNeighbors.size,
  };
}

