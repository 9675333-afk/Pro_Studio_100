import {
  DrawingConfig,
  DrawingDocType,
  RoomConfig,
  RoomPoint,
  SceneModule,
  SheetNodeState,
} from '../../types/furniture';
import { ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import { WallSegment } from '../../utils/roomGeometry';
import { Vec3Mm } from '../../utils/sectionMath';
import { getModuleBounds } from '../../utils/snapEngine';
import {
  computeAssemblyModuleTransform,
  computeAssemblyOverviewTransform,
  isoProj,
} from './AssemblySheetContent';
import {
  DrawingViewKey,
  RoomBoundsMm,
  SnapCandidate,
} from './drawingSheetTypes';

export interface DrawingSheetLayout {
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  stampRect: { x: number; y: number; w: number; h: number };
  specRect: { x: number; y: number; w: number; h: number };
  drawArea: { x: number; y: number; w: number; h: number };
  cols: number;
  rows: number;
  baseViewBoxes: Partial<Record<DrawingViewKey, { x: number; y: number; w: number; h: number }>>;
  viewBoxes: Partial<Record<DrawingViewKey, { x: number; y: number; w: number; h: number }>>;
}

export interface RapidHitResult {
  mod: SceneModule;
  view: DrawingViewKey | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
  startWorld: Vec3Mm;
  hitNormalWorld: Vec3Mm;
  scale: number;
  projectFn: (p: Vec3Mm) => { sx: number; sy: number };
  unprojectFn: (sx: number, sy: number) => Vec3Mm;
}

export function computeSheetSize(config: DrawingConfig): { w: number; h: number } {
  const base =
    config.paperFormat === 'A3' ? { long: 420, short: 297 } : { long: 297, short: 210 };
  return config.orientation === 'landscape'
    ? { w: base.long, h: base.short }
    : { w: base.short, h: base.long };
}

export function computeDrawingLayout(
  sheetSize: { w: number; h: number },
  config: DrawingConfig,
  docType: DrawingDocType,
  moduleCount: number,
  bounds: RoomBoundsMm,
  roomHeight: number,
): DrawingSheetLayout {
  const frameX = 10;
  const frameY = 6;
  const frameW = sheetSize.w - 16;
  const frameH = sheetSize.h - 12;
  const isPortrait = frameH > frameW;

  const isForm1 = docType !== 'assembly';
  const stampH = !isForm1 || config.stampPosition === 'hidden' ? 0 : 18;
  const stampW =
    config.stampPosition === 'bottom-full' ? frameW : Math.min(148, frameW * 0.56);
  const stampX = config.stampPosition === 'bottom-full' ? frameX : frameX + frameW - stampW;
  const stampY = frameY + frameH - stampH;

  let specRect = { x: 0, y: 0, w: 0, h: 0 };
  let drawW = frameW;
  let drawH = frameH;

  if (docType === 'agreement') {
    if (config.specPosition === 'right') {
      const sw = isPortrait
        ? Math.min(config.paperFormat === 'A3' ? 84 : 60, frameW * 0.34)
        : config.paperFormat === 'A3'
          ? 105
          : 80;
      const sh =
        config.stampPosition === 'bottom-full' || config.stampPosition === 'bottom-right'
          ? frameH - stampH
          : frameH;
      specRect = { x: frameX + frameW - sw, y: frameY, w: sw, h: sh };
      drawW = frameW - sw;
      if (config.stampPosition === 'bottom-full') drawH = frameH - stampH;
    } else if (config.specPosition === 'bottom') {
      const sh = isPortrait
        ? Math.min(frameH * 0.24, 14 + Math.min(moduleCount, 6) * 4.8)
        : Math.min(52, 16 + moduleCount * 5.6);
      specRect = {
        x: frameX,
        y: frameY + frameH - stampH - sh,
        w: frameW,
        h: sh,
      };
      drawH = frameH - stampH - sh;
    } else if (config.stampPosition === 'bottom-full') {
      drawH = frameH - stampH;
    } else if (config.stampPosition === 'bottom-right') {
      drawH = frameH - Math.max(0, stampH - 2);
    }
  }

  const drawArea = { x: frameX, y: frameY, w: drawW, h: drawH };

  const views =
    config.enabledViews.length > 0 ? config.enabledViews : (['top'] as DrawingViewKey[]);
  const maxSpanX = Math.max(bounds.width, bounds.depth, 1000);
  const maxSpanY = Math.max(bounds.depth, roomHeight, 1000);
  const cellPad = config.paperFormat === 'A4' ? 14 : 22;
  const candidateCols = views.length <= 1 ? [1] : [1, 2];
  let cols = views.length === 1 ? 1 : 2;
  let bestGridScale = -1;
  for (const cCand of candidateCols) {
    const rCand = Math.ceil(views.length / cCand);
    const cw = Math.max(20, drawArea.w / cCand - cellPad);
    const ch = Math.max(20, drawArea.h / rCand - cellPad);
    const candScale = Math.min(cw / maxSpanX, ch / maxSpanY);
    if (candScale > bestGridScale + 1e-6) {
      bestGridScale = candScale;
      cols = cCand;
    }
  }
  const rows = Math.ceil(views.length / cols);
  const cellW = drawArea.w / cols;
  const cellH = drawArea.h / rows;

  const baseViewBoxes: Partial<Record<DrawingViewKey, { x: number; y: number; w: number; h: number }>> =
    {};
  const viewBoxes: Partial<Record<DrawingViewKey, { x: number; y: number; w: number; h: number }>> =
    {};
  views.forEach((v, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const base = {
      x: drawArea.x + c * cellW,
      y: drawArea.y + r * cellH,
      w: cellW,
      h: cellH,
    };
    baseViewBoxes[v] = base;
    const off = config.viewOffsets[v] ?? { dx: 0, dy: 0 };
    viewBoxes[v] = {
      x: base.x + off.dx,
      y: base.y + off.dy,
      w: cellW,
      h: cellH,
    };
  });

  return {
    frameX,
    frameY,
    frameW,
    frameH,
    stampRect: { x: stampX, y: stampY, w: stampW, h: stampH },
    specRect,
    drawArea,
    cols,
    rows,
    baseViewBoxes,
    viewBoxes,
  };
}

export function computeDrawingScale(
  config: DrawingConfig,
  layout: DrawingSheetLayout,
  bounds: RoomBoundsMm,
  roomHeight: number,
): { scaleFactor: number; scaleLabel: string } {
  if (config.scaleMode !== 'auto') {
    const denom = Number(config.scaleMode.split(':')[1]) || 25;
    return { scaleFactor: 1 / denom, scaleLabel: config.scaleMode };
  }
  const cellPad = config.paperFormat === 'A4' ? 14 : 22;
  const cellW = Math.max(20, layout.drawArea.w / layout.cols - cellPad);
  const cellH = Math.max(20, layout.drawArea.h / layout.rows - cellPad);
  const maxSpanX = Math.max(bounds.width, bounds.depth, 1000);
  const maxSpanY = Math.max(bounds.depth, roomHeight, 1000);
  const s = Math.min(cellW / maxSpanX, cellH / maxSpanY);
  const niceDenom = Math.max(10, Math.round(1 / s / 5) * 5);
  return { scaleFactor: s, scaleLabel: `1:${niceDenom}` };
}

export function createAgreementViewProjector(
  view: DrawingViewKey,
  layout: DrawingSheetLayout,
  bounds: RoomBoundsMm,
  roomHeight: number,
  scaleFactor: number,
) {
  const box = layout.viewBoxes[view];
  if (!box) return null;
  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.54;
  const midX = (bounds.minX + bounds.maxX) * 0.5;
  const midY = roomHeight * 0.5;
  const midZ = (bounds.minZ + bounds.maxZ) * 0.5;
  const s = scaleFactor;

  const project = (p: { x: number; y: number; z: number }): { sx: number; sy: number } => {
    if (view === 'top') return { sx: cx + (p.x - midX) * s, sy: cy + (p.z - midZ) * s };
    if (view === 'front') return { sx: cx + (p.x - midX) * s, sy: cy - (p.y - midY) * s };
    if (view === 'right') return { sx: cx + (midZ - p.z) * s, sy: cy - (p.y - midY) * s };
    const rx = p.x - midX;
    const ry = p.y - midY;
    const rz = p.z - midZ;
    const isoS = s * 0.78;
    return {
      sx: cx + (rx - rz) * 0.8660254 * isoS,
      sy: cy + (rx + rz) * 0.5 * isoS - ry * isoS,
    };
  };

  const unproject = (sx: number, sy: number): { x: number; y: number; z: number } => {
    if (view === 'top') {
      return { x: Math.round(midX + (sx - cx) / s), y: 0, z: Math.round(midZ + (sy - cy) / s) };
    }
    if (view === 'front') {
      return {
        x: Math.round(midX + (sx - cx) / s),
        y: Math.round(Math.max(0, midY - (sy - cy) / s)),
        z: bounds.minZ,
      };
    }
    if (view === 'right') {
      return {
        x: bounds.maxX,
        y: Math.round(Math.max(0, midY - (sy - cy) / s)),
        z: Math.round(midZ - (sx - cx) / s),
      };
    }
    return { x: Math.round(midX), y: 0, z: Math.round(midZ) };
  };

  return { box, project, unproject, viewScale: view === 'iso' ? s * 0.78 : s };
}

export function buildAgreementSnapCandidates(
  poly: RoomPoint[],
  walls: WallSegment[],
  roomHeight: number,
  modules: SceneModule[],
  enabledViews: DrawingViewKey[],
  layout: DrawingSheetLayout,
  bounds: RoomBoundsMm,
  scaleFactor: number,
): SnapCandidate[] {
  const pts3D: Array<{
    x: number;
    y: number;
    z: number;
    kind: 'corner' | 'mid' | 'center';
    label: string;
  }> = [];
  for (const p of poly) {
    pts3D.push({ x: p.x, y: 0, z: p.z, kind: 'corner', label: 'Угол стены' });
    pts3D.push({ x: p.x, y: roomHeight, z: p.z, kind: 'corner', label: 'Верх угла' });
  }
  for (const w of walls) {
    pts3D.push({
      x: (w.x1 + w.x2) * 0.5,
      y: 0,
      z: (w.z1 + w.z2) * 0.5,
      kind: 'mid',
      label: 'Середина стены',
    });
  }
  for (const m of modules) {
    if (!m.visible) continue;
    const b = getModuleBounds(m);
    for (const bx of [b.minX, b.maxX]) {
      for (const by of [b.minY, b.maxY]) {
        for (const bz of [b.minZ, b.maxZ]) {
          pts3D.push({ x: bx, y: by, z: bz, kind: 'corner', label: 'Угол модуля' });
        }
      }
    }
    pts3D.push({
      x: m.x,
      y: m.y + m.h * 0.5,
      z: m.z,
      kind: 'center',
      label: 'Центр модуля',
    });
    pts3D.push({ x: m.x, y: b.minY, z: b.maxZ, kind: 'mid', label: 'Середина низа' });
    pts3D.push({ x: m.x, y: b.maxY, z: b.maxZ, kind: 'mid', label: 'Середина верха' });
  }

  const res: SnapCandidate[] = [];
  for (const view of enabledViews) {
    const proj = createAgreementViewProjector(view, layout, bounds, roomHeight, scaleFactor);
    if (!proj) continue;
    for (const p3 of pts3D) {
      const { sx, sy } = proj.project(p3);
      res.push({
        sx,
        sy,
        kind: p3.kind,
        label: p3.label,
        p3: { x: p3.x, y: p3.y, z: p3.z },
        paperPerRealMm: proj.viewScale,
        view,
      });
    }
  }
  return res;
}

export function hitTestIsoModule(
  m: SceneModule,
  sx: number,
  sy: number,
  cx: number,
  cy: number,
  isoS: number,
  mid: { x: number; y: number; z: number },
  view: DrawingViewKey | 'sheet',
  viewPart?: 'carcass' | 'facades' | 'overview',
): RapidHitResult | null {
  const rad = (m.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hx = m.w * 0.5;
  const hz = m.d * 0.5;
  const toWorld = (lx: number, ly: number, lz: number): Vec3Mm => ({
    x: m.x + lx * cos + lz * sin,
    y: m.y + ly,
    z: m.z - lx * sin + lz * cos,
  });
  const proj = (p: Vec3Mm) =>
    isoProj({ x: p.x - mid.x, y: p.y - mid.y, z: p.z - mid.z }, cx, cy, isoS);

  let minSx = Infinity;
  let maxSx = -Infinity;
  let minSy = Infinity;
  let maxSy = -Infinity;
  for (const lx of [-hx, hx]) {
    for (const ly of [0, m.h]) {
      for (const lz of [-hz, hz]) {
        const sp = proj(toWorld(lx, ly, lz));
        minSx = Math.min(minSx, sp.sx);
        maxSx = Math.max(maxSx, sp.sx);
        minSy = Math.min(minSy, sp.sy);
        maxSy = Math.max(maxSy, sp.sy);
      }
    }
  }
  if (sx < minSx - 2 || sx > maxSx + 2 || sy < minSy - 2 || sy > maxSy + 2) return null;

  const rayBase = (psx: number, psy: number): Vec3Mm => {
    const u = (psx - cx) / (0.8660254 * isoS);
    const v = (psy - cy) / isoS;
    return { x: mid.x + u, y: mid.y + 0.5 * u - v, z: mid.z };
  };

  const facesLocal: Array<{ pt: Vec3Mm; norm: Vec3Mm }> = [
    { pt: { x: 0, y: m.h, z: 0 }, norm: { x: 0, y: 1, z: 0 } },
    { pt: { x: 0, y: m.h * 0.5, z: hz }, norm: { x: 0, y: 0, z: 1 } },
    { pt: { x: 0, y: m.h * 0.5, z: -hz }, norm: { x: 0, y: 0, z: -1 } },
    { pt: { x: hx, y: m.h * 0.5, z: 0 }, norm: { x: 1, y: 0, z: 0 } },
    { pt: { x: -hx, y: m.h * 0.5, z: 0 }, norm: { x: -1, y: 0, z: 0 } },
  ];

  const p0 = rayBase(sx, sy);
  let bestT = -Infinity;
  let bestHit: Vec3Mm | null = null;
  let bestNorm: Vec3Mm | null = null;
  let bestPlanePt: Vec3Mm | null = null;

  for (const f of facesLocal) {
    const nW: Vec3Mm = {
      x: f.norm.x * cos + f.norm.z * sin,
      y: f.norm.y,
      z: -f.norm.x * sin + f.norm.z * cos,
    };
    const denom = nW.x + nW.y + nW.z;
    if (denom <= 0.05) continue;
    const fW = toWorld(f.pt.x, f.pt.y, f.pt.z);
    const t =
      ((fW.x - p0.x) * nW.x + (fW.y - p0.y) * nW.y + (fW.z - p0.z) * nW.z) / denom;
    const cand: Vec3Mm = { x: p0.x + t, y: p0.y + t, z: p0.z + t };
    const dx = cand.x - m.x;
    const dy = cand.y - m.y;
    const dz = cand.z - m.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (
      lx >= -hx - 8 &&
      lx <= hx + 8 &&
      dy >= -8 &&
      dy <= m.h + 8 &&
      lz >= -hz - 8 &&
      lz <= hz + 8 &&
      t > bestT
    ) {
      bestT = t;
      bestHit = cand;
      bestNorm = nW;
      bestPlanePt = fW;
    }
  }

  if (!bestHit || !bestNorm || !bestPlanePt) {
    const fallbackFace = facesLocal[1];
    const nW: Vec3Mm = {
      x: fallbackFace.norm.x * cos + fallbackFace.norm.z * sin,
      y: 0,
      z: -fallbackFace.norm.x * sin + fallbackFace.norm.z * cos,
    };
    const fW = toWorld(0, m.h * 0.5, hz);
    const denom = nW.x + nW.z;
    bestNorm = denom > 0.05 ? nW : { x: 0, y: 1, z: 0 };
    bestPlanePt = denom > 0.05 ? fW : toWorld(0, m.h, 0);
    const d = bestNorm.x + bestNorm.y + bestNorm.z || 1;
    const t =
      ((bestPlanePt.x - p0.x) * bestNorm.x +
        (bestPlanePt.y - p0.y) * bestNorm.y +
        (bestPlanePt.z - p0.z) * bestNorm.z) /
      d;
    bestHit = { x: p0.x + t, y: p0.y + t, z: p0.z + t };
  }

  const planePt = bestPlanePt;
  const hitNormalWorld = bestNorm;
  const denom = hitNormalWorld.x + hitNormalWorld.y + hitNormalWorld.z || 1;

  const planeUnproject = (psx: number, psy: number): Vec3Mm => {
    const pb = rayBase(psx, psy);
    const t =
      ((planePt.x - pb.x) * hitNormalWorld.x +
        (planePt.y - pb.y) * hitNormalWorld.y +
        (planePt.z - pb.z) * hitNormalWorld.z) /
      denom;
    return { x: pb.x + t, y: pb.y + t, z: pb.z + t };
  };

  return {
    mod: m,
    view,
    viewPart,
    startWorld: bestHit,
    hitNormalWorld,
    scale: isoS,
    projectFn: proj,
    unprojectFn: planeUnproject,
  };
}

export function findRapidHitAtPaper(params: {
  sx: number;
  sy: number;
  docType: DrawingDocType;
  assemblyModuleId: string;
  config: DrawingConfig;
  layout: DrawingSheetLayout;
  bounds: RoomBoundsMm;
  room: RoomConfig;
  modules: SceneModule[];
  moduleSpecs: ModuleAssemblySpec[];
  activeNodeState: SheetNodeState;
  scaleFactor: number;
}): RapidHitResult | null {
  const {
    sx,
    sy,
    docType,
    assemblyModuleId,
    config,
    layout,
    bounds,
    room,
    modules,
    moduleSpecs,
    activeNodeState,
    scaleFactor,
  } = params;

  if (docType === 'agreement') {
    const midX = (bounds.minX + bounds.maxX) * 0.5;
    const midY = room.height * 0.5;
    const midZ = (bounds.minZ + bounds.maxZ) * 0.5;
    for (const view of config.enabledViews) {
      const proj = createAgreementViewProjector(
        view,
        layout,
        bounds,
        room.height,
        scaleFactor,
      );
      if (!proj) continue;
      const { box, project, unproject, viewScale } = proj;
      if (sx < box.x || sx > box.x + box.w || sy < box.y || sy > box.y + box.h) continue;

      if (view === 'iso') {
        const ordered = [...modules]
          .filter((m) => m.visible)
          .sort((a, b) => b.x + b.y + b.z - (a.x + a.y + a.z));
        for (const m of ordered) {
          const isoHit = hitTestIsoModule(
            m,
            sx,
            sy,
            box.x + box.w * 0.5,
            box.y + box.h * 0.54,
            viewScale,
            { x: midX, y: midY, z: midZ },
            'iso',
          );
          if (isoHit) return isoHit;
        }
        continue;
      }

      for (const m of modules) {
        if (!m.visible) continue;
        const mb = getModuleBounds(m);
        const pts = [
          project({ x: mb.minX, y: mb.minY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.minY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.minY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.minY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.maxY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.maxY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.maxY, z: mb.maxZ }),
        ];
        const rx = Math.min(...pts.map((p) => p.sx)) - 2;
        const ry = Math.min(...pts.map((p) => p.sy)) - 2;
        const rx2 = Math.max(...pts.map((p) => p.sx)) + 2;
        const ry2 = Math.max(...pts.map((p) => p.sy)) + 2;
        if (sx >= rx && sx <= rx2 && sy >= ry && sy <= ry2) {
          const rawWorld = unproject(sx, sy);
          const startWorld: Vec3Mm = {
            x: Math.max(mb.minX, Math.min(mb.maxX, rawWorld.x)),
            y:
              view === 'top'
                ? m.y + m.h * 0.5
                : Math.max(mb.minY, Math.min(mb.maxY, rawWorld.y)),
            z:
              view === 'front'
                ? m.z
                : Math.max(mb.minZ, Math.min(mb.maxZ, rawWorld.z)),
          };
          const hitNormalWorld: Vec3Mm =
            view === 'top'
              ? { x: 0, y: 1, z: 0 }
              : view === 'front'
                ? { x: 0, y: 0, z: 1 }
                : { x: 1, y: 0, z: 0 };
          const planeUnproject = (psx: number, psy: number): Vec3Mm => {
            const u = unproject(psx, psy);
            if (view === 'top') return { x: u.x, y: startWorld.y, z: u.z };
            if (view === 'front') return { x: u.x, y: u.y, z: startWorld.z };
            return { x: startWorld.x, y: u.y, z: u.z };
          };
          return {
            mod: m,
            view,
            viewPart: undefined,
            startWorld,
            hitNormalWorld,
            scale: viewScale,
            projectFn: project,
            unprojectFn: planeUnproject,
          };
        }
      }
    }
    return null;
  }

  if (docType === 'assembly') {
    if (assemblyModuleId === '__overview__' || moduleSpecs.length === 0) {
      const { midX, midY, midZ, s, cx, cy } = computeAssemblyOverviewTransform(
        layout.frameX,
        layout.frameY,
        layout.frameW,
        layout.frameH,
        room,
        modules,
        activeNodeState,
      );
      const ordered = [...modules]
        .filter((m) => m.visible)
        .sort((a, b) => b.x + b.y + b.z - (a.x + a.y + a.z));
      for (const m of ordered) {
        const hit = hitTestIsoModule(
          m,
          sx,
          sy,
          cx,
          cy,
          s,
          { x: midX, y: midY, z: midZ },
          'iso',
          'overview',
        );
        if (hit) return hit;
      }
      return null;
    }

    const spec =
      moduleSpecs.find((sp) => sp.module.id === assemblyModuleId) ?? moduleSpecs[0];
    if (!spec) return null;
    const tr = computeAssemblyModuleTransform(
      layout.frameX,
      layout.frameY,
      layout.frameW,
      layout.frameH,
      spec,
      config,
      activeNodeState,
    );
    const localMod: SceneModule = {
      ...spec.module,
      x: 0,
      y: 0,
      z: 0,
      rotationY: 0,
    };
    if (tr.showCarcass) {
      const cHit = hitTestIsoModule(
        localMod,
        sx,
        sy,
        tr.carcassCx,
        tr.carcassCy,
        tr.modScale,
        { x: 0, y: tr.localMidY, z: 0 },
        'iso',
        'carcass',
      );
      if (cHit) return cHit;
    }
    if (tr.hasFacades) {
      const fHit = hitTestIsoModule(
        localMod,
        sx,
        sy,
        tr.facadeCx,
        tr.facadeCy,
        tr.modScale,
        { x: 0, y: tr.localMidY, z: 0 },
        'iso',
        'facades',
      );
      if (fHit) return fHit;
    }
  }
  return null;
}
