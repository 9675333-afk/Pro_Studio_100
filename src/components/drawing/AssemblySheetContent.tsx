import React from 'react';
import { MATERIAL_MAP } from '../../data/materials';
import {
  AxonDisplayMode,
  DrawingConfig,
  DrawingLineSettings,
  DrawingViewType,
  RoomConfig,
  SceneModule,
  SectionConfig,
  SheetNodeState,
} from '../../types/furniture';
import { DEFAULT_DRAWING_LINE_SETTINGS, pxToPaperMm } from '../../utils/drawingDefaults';
import { getRoomBounds, getRoomPolygon } from '../../utils/roomGeometry';
import { AssemblyPartSpecRow, ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import {
  clipPolygonByHalfSpace,
  clipSegmentByHalfSpace,
  computeMilledBoxPlaneIntersection,
  getBoxVisibleFaces,
  getEffectiveSectionPlane,
  getMilledFacadeFeatureLines,
  getModuleStructuralBoxes,
  isBoxClippedByPlane,
  PlaneMm,
  sortBoxesBackToFront,
  StructuralBox,
  Vec3Mm,
} from '../../utils/sectionMath';
import {
  GostAssemblyStampSvg,
  GostLinearDimSvg,
  PlanarTargetSquareSvg,
} from '../GostSvgPrimitives';

export interface PartHitBox {
  id: string;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  view?: DrawingViewType | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
  partPosition: string;
  partName: string;
  materialName: string;
  planeAxes?: { ux: number; uy: number; vx: number; vy: number };
  isOccluded?: boolean;
}

export interface AssemblySnapPoint {
  sx: number;
  sy: number;
  kind: 'corner' | 'mid' | 'center';
  label: string;
  p3?: { x: number; y: number; z: number };
  paperPerRealMm?: number;
  viewPart?: 'carcass' | 'facades' | 'overview';
}

export interface ModuleFocusSnapPoint {
  sx: number;
  sy: number;
  local: { x: number; y: number; z: number };
  kind: 'corner' | 'mid' | 'center';
  label: string;
}

interface AssemblySheetContentProps {
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  room: RoomConfig;
  modules: SceneModule[];
  moduleSpecs: ModuleAssemblySpec[];
  selectedModuleId: string; // '__overview__' or module.id
  config: DrawingConfig;
  lineSettings?: DrawingLineSettings;
  resolvedSection: SectionConfig | null;
  nodeState: SheetNodeState;
  hitBoxesRef: React.MutableRefObject<PartHitBox[]>;
  snapPointsRef?: React.MutableRefObject<AssemblySnapPoint[]>;
  focusSnapPointsRef?: React.MutableRefObject<ModuleFocusSnapPoint[]>;
  isPickingNodeFocus?: boolean;
  hoverFocusSnap?: ModuleFocusSnapPoint | null;
  onStartDragInset?: (e: React.PointerEvent, currentCenter: { x: number; y: number }) => void;
  onStartDragFocus?: (e: React.PointerEvent) => void;
  onStartDragViewPart?: (
    part: 'carcass' | 'facades' | 'overview',
    e: React.PointerEvent,
  ) => void;
  viewZoom?: number;
  activeContourDragKey?: string | null;
  onStartDragContourCallout?: (
    contourKey: string,
    rect: { x: number; y: number; w: number; h: number },
    e: React.PointerEvent,
  ) => void;
  clipIdSuffix?: string;
}

export interface ContourRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function pointOnRectPerimeter(
  rect: ContourRect,
  s: number,
): { sx: number; sy: number; s: number; shelfDir: 1 | -1 } {
  const normS = ((s % 1) + 1) % 1;
  const w = Math.max(1, rect.w);
  const h = Math.max(1, rect.h);
  const perim = 2 * (w + h);
  const d = normS * perim;
  const midX = rect.x + w * 0.5;
  if (d < w) {
    const sx = rect.x + d;
    return { sx, sy: rect.y, s: normS, shelfDir: sx >= midX ? 1 : -1 };
  }
  if (d < w + h) {
    return { sx: rect.x + w, sy: rect.y + (d - w), s: normS, shelfDir: 1 };
  }
  if (d < 2 * w + h) {
    const sx = rect.x + w - (d - w - h);
    return { sx, sy: rect.y + h, s: normS, shelfDir: sx >= midX ? 1 : -1 };
  }
  return { sx: rect.x, sy: rect.y + h - (d - 2 * w - h), s: normS, shelfDir: -1 };
}

export function projectPointOntoRectPerimeter(
  rect: ContourRect,
  px: number,
  py: number,
): { sx: number; sy: number; s: number; shelfDir: 1 | -1 } {
  const w = Math.max(1, rect.w);
  const h = Math.max(1, rect.h);
  const perim = 2 * (w + h);
  const clampedX = Math.max(rect.x, Math.min(rect.x + w, px));
  const clampedY = Math.max(rect.y, Math.min(rect.y + h, py));
  const candidates = [
    { sx: clampedX, sy: rect.y, dist: clampedX - rect.x, d2: Math.hypot(px - clampedX, py - rect.y) },
    { sx: rect.x + w, sy: clampedY, dist: w + (clampedY - rect.y), d2: Math.hypot(px - (rect.x + w), py - clampedY) },
    { sx: clampedX, sy: rect.y + h, dist: w + h + (rect.x + w - clampedX), d2: Math.hypot(px - clampedX, py - (rect.y + h)) },
    { sx: rect.x, sy: clampedY, dist: 2 * w + h + (rect.y + h - clampedY), d2: Math.hypot(px - rect.x, py - clampedY) },
  ];
  candidates.sort((a, b) => a.d2 - b.d2);
  const best = candidates[0];
  const normS = ((best.dist / perim) % 1 + 1) % 1;
  const shelfDir: 1 | -1 =
    best.sx <= rect.x + 0.01
      ? -1
      : best.sx >= rect.x + w - 0.01
        ? 1
        : best.sx >= rect.x + w * 0.5
          ? 1
          : -1;
  return { sx: best.sx, sy: best.sy, s: normS, shelfDir };
}

export function isoProj(
  p: { x: number; y: number; z: number },
  cx: number,
  cy: number,
  s: number,
) {
  const cos30 = 0.8660254;
  const sin30 = 0.5;
  return {
    sx: cx + (p.x - p.z) * cos30 * s,
    sy: cy + (p.x + p.z) * sin30 * s - p.y * s,
  };
}

/**
 * Checks if a 3D local point is occluded from isometric camera (+X,+Y,+Z) by another box.
 */
function isPointOccludedByOtherBoxes(
  pt: { x: number; y: number; z: number },
  ownerIdx: number,
  allBoxes: Array<{ cx: number; cy: number; cz: number; w: number; h: number; d: number }>,
): boolean {
  // Ray along (1, 1, 1) from pt toward camera
  for (let i = 0; i < allBoxes.length; i++) {
    if (i === ownerIdx) continue;
    const b = allBoxes[i];
    const minX = b.cx - b.w * 0.5;
    const maxX = b.cx + b.w * 0.5;
    const minY = b.cy - b.h * 0.5;
    const maxY = b.cy + b.h * 0.5;
    const minZ = b.cz - b.d * 0.5;
    const maxZ = b.cz + b.d * 0.5;
    const t0 = Math.max(minX - pt.x, minY - pt.y, minZ - pt.z, 6);
    const t1 = Math.min(maxX - pt.x, maxY - pt.y, maxZ - pt.z);
    if (t1 > t0 + 1.5) return true;
  }
  return false;
}

function renderWireframeBoxSvg(
  key: string,
  box: {
    cx: number;
    cy: number;
    cz: number;
    w: number;
    h: number;
    d: number;
    rotY?: number;
    frontProfileId?: string;
  },
  cx: number,
  cy: number,
  s: number,
  axonMode: AxonDisplayMode,
  mainStrokeMm: number,
  thinStrokeMm: number,
  baseColor = '#ffffff',
  strokeColor = '#0f172a',
  includeHiddenOverlay = true,
) {
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;
  const rotRad = ((box.rotY ?? 0) * Math.PI) / 180;
  const rotCos = Math.cos(rotRad);
  const rotSin = Math.sin(rotRad);
  const pt = (lx: number, ly: number, lz: number) =>
    isoProj(
      {
        x: box.cx + lx * rotCos + lz * rotSin,
        y: box.cy + ly,
        z: box.cz - lx * rotSin + lz * rotCos,
      },
      cx,
      cy,
      s,
    );
  const c0 = pt(-hx, -hy, -hz);
  const c1 = pt(hx, -hy, -hz);
  const c2 = pt(hx, -hy, hz);
  const c3 = pt(-hx, -hy, hz);
  const c4 = pt(-hx, hy, -hz);
  const c5 = pt(hx, hy, -hz);
  const c6 = pt(hx, hy, hz);
  const c7 = pt(-hx, hy, hz);

  const isTextured = axonMode === 'textured-lines' || axonMode === 'textured-translucent';
  const isTranslucent = axonMode === 'textured-translucent';
  const showHiddenThin =
    includeHiddenOverlay && (axonMode === 'hidden-thin' || axonMode === 'textured-translucent');
  const faceFillTop = isTextured ? baseColor : '#ffffff';
  const faceFillFront = isTextured ? baseColor : '#ffffff';
  const faceFillRight = isTextured ? baseColor : '#f1f5f9';
  const faceOp = isTranslucent ? 0.42 : 0.98;

  const milledOverlay = box.frontProfileId
    ? (() => {
        const feats = getMilledFacadeFeatureLines({
          cx: box.cx,
          cy: box.cy,
          cz: box.cz,
          w: box.w,
          h: box.h,
          d: box.d,
          rotY: box.rotY ?? 0,
          role: 'front',
          frontProfileId: box.frontProfileId,
        });
        const lineOp = isTranslucent ? 0.6 : 0.88;
        return (
          <g className="pointer-events-none" opacity={lineOp}>
            {feats.ringLoops.map((loop, li) => (
              <polygon
                key={`${key}-ring-${li}`}
                points={loop
                  .map((p) => {
                    const sp = isoProj(p, cx, cy, s);
                    return `${sp.sx},${sp.sy}`;
                  })
                  .join(' ')}
                fill="none"
                stroke={strokeColor}
                strokeWidth={thinStrokeMm * 1.1}
                strokeLinejoin="round"
              />
            ))}
            {feats.miterSegments.map(([a, b], mi) => {
              const pa = isoProj(a, cx, cy, s);
              const pb = isoProj(b, cx, cy, s);
              return (
                <line
                  key={`${key}-mit-${mi}`}
                  x1={pa.sx}
                  y1={pa.sy}
                  x2={pb.sx}
                  y2={pb.sy}
                  stroke={strokeColor}
                  strokeWidth={thinStrokeMm * 0.95}
                />
              );
            })}
          </g>
        );
      })()
    : null;

  const hiddenEl = showHiddenThin ? (
    <g key={`${key}-hid`} opacity={isTranslucent ? 0.5 : 0.36} className="pointer-events-none">
      <line
        x1={c0.sx}
        y1={c0.sy}
        x2={c1.sx}
        y2={c1.sy}
        stroke="#64748b"
        strokeWidth={thinStrokeMm * 0.72}
        strokeDasharray="1.1 0.8"
      />
      <line
        x1={c0.sx}
        y1={c0.sy}
        x2={c3.sx}
        y2={c3.sy}
        stroke="#64748b"
        strokeWidth={thinStrokeMm * 0.72}
        strokeDasharray="1.1 0.8"
      />
      <line
        x1={c0.sx}
        y1={c0.sy}
        x2={c4.sx}
        y2={c4.sy}
        stroke="#64748b"
        strokeWidth={thinStrokeMm * 0.72}
        strokeDasharray="1.1 0.8"
      />
    </g>
  ) : null;

  const visibleFaces =
    (box.rotY ?? 0) !== 0
      ? getBoxVisibleFaces({
          cx: box.cx,
          cy: box.cy,
          cz: box.cz,
          w: box.w,
          h: box.h,
          d: box.d,
          rotY: box.rotY ?? 0,
        })
      : null;

  return {
    hiddenEl,
    el: (
      <g key={key}>
        {/* Translucent mode shows rear lines behind faces; opaque hidden-thin draws them in a subtle post-pass */}
        {isTranslucent && hiddenEl}
        {visibleFaces ? (
          visibleFaces.map((fc) => (
            <polygon
              key={`${key}-${fc.key}`}
              points={fc.pts
                .map((p) => {
                  const sp = isoProj(p, cx, cy, s);
                  return `${sp.sx},${sp.sy}`;
                })
                .join(' ')}
              fill={fc.key === 'right' || fc.key === 'back' ? faceFillRight : faceFillFront}
              fillOpacity={fc.key === 'front' && isTranslucent ? 0.36 : faceOp}
              stroke={strokeColor}
              strokeWidth={mainStrokeMm * (fc.key === 'front' ? 0.92 : 0.85)}
              strokeLinejoin="round"
            />
          ))
        ) : (
          <>
            {/* Visible Top, Front, Right faces */}
            <polygon
              points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
              fill={faceFillTop}
              fillOpacity={faceOp}
              stroke={strokeColor}
              strokeWidth={mainStrokeMm * 0.85}
              strokeLinejoin="round"
            />
            <polygon
              points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
              fill={faceFillFront}
              fillOpacity={isTranslucent ? 0.36 : faceOp}
              stroke={strokeColor}
              strokeWidth={mainStrokeMm * 0.92}
              strokeLinejoin="round"
            />
            <polygon
              points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
              fill={faceFillRight}
              fillOpacity={isTranslucent ? 0.45 : faceOp}
              stroke={strokeColor}
              strokeWidth={mainStrokeMm * 0.85}
              strokeLinejoin="round"
            />
          </>
        )}
        {milledOverlay}
      </g>
    ),
    center: isoProj({ x: box.cx, y: box.cy, z: box.cz }, cx, cy, s),
    bounds: {
      minX: Math.min(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx),
      maxX: Math.max(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx),
      minY: Math.min(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy),
      maxY: Math.max(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy),
    },
  };
}

export function computeAssemblyOverviewTransform(
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  room: RoomConfig,
  modules: SceneModule[],
  nodeState: SheetNodeState,
) {
  const bounds = getRoomBounds(room);
  const poly = getRoomPolygon(room);
  const midX = (bounds.minX + bounds.maxX) * 0.5;
  const midY = room.height * 0.45;
  const midZ = (bounds.minZ + bounds.maxZ) * 0.5;

  const rawPts: Array<{ x: number; y: number; z: number }> = [];
  poly.forEach((p) => {
    rawPts.push({ x: p.x, y: 0, z: p.z });
    rawPts.push({ x: p.x, y: room.height * 0.3, z: p.z });
  });
  modules.forEach((m) => {
    if (!m.visible) return;
    const rad = (m.rotationY * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    for (const lx of [-m.w * 0.5, m.w * 0.5]) {
      for (const ly of [0, m.h]) {
        for (const lz of [-m.d * 0.5, m.d * 0.5]) {
          rawPts.push({
            x: m.x + lx * cos + lz * sin,
            y: m.y + ly,
            z: m.z - lx * sin + lz * cos,
          });
        }
      }
    }
  });

  let uMinX = Infinity;
  let uMaxX = -Infinity;
  let uMinY = Infinity;
  let uMaxY = -Infinity;
  rawPts.forEach((p) => {
    const u = isoProj({ x: p.x - midX, y: p.y - midY, z: p.z - midZ }, 0, 0, 1);
    uMinX = Math.min(uMinX, u.sx);
    uMaxX = Math.max(uMaxX, u.sx);
    uMinY = Math.min(uMinY, u.sy);
    uMaxY = Math.max(uMaxY, u.sy);
  });
  if (!Number.isFinite(uMinX)) {
    uMinX = -1000;
    uMaxX = 1000;
    uMinY = -800;
    uMaxY = 800;
  }

  const padX = frameW < 220 ? 16 : 24;
  const padTop = 20;
  const padBot = 24;
  const availW = Math.max(40, frameW - padX * 2);
  const availH = Math.max(40, frameH - padTop - padBot);
  const spanX = Math.max(100, uMaxX - uMinX);
  const spanY = Math.max(100, uMaxY - uMinY);
  const s = Math.min(availW / spanX, availH / spanY);
  const cx =
    frameX +
    frameW * 0.5 -
    (uMinX + uMaxX) * 0.5 * s +
    (nodeState.overviewOffset?.dx ?? 0);
  const cy =
    frameY +
    padTop +
    availH * 0.52 -
    (uMinY + uMaxY) * 0.5 * s +
    (nodeState.overviewOffset?.dy ?? 0);

  return { midX, midY, midZ, s, cx, cy, poly };
}

export function computeAssemblyModuleTransform(
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  spec: ModuleAssemblySpec,
  config: DrawingConfig,
  nodeState: SheetNodeState,
) {
  const mod = spec.module;
  const localMidY = mod.h * 0.5;
  const hasFacades = spec.facadeRows.length > 0 && config.enabledViews.includes('front');
  const showCarcass = config.enabledViews.includes('iso') || !hasFacades;
  const showDetail = nodeState.enabled;
  const isPortrait = frameH > frameW;

  const stampW = 48;
  const stampH = 26;
  const stampX = frameX + frameW - stampW - 4;
  const stampY = frameY + 4;

  const totalRowsCount =
    spec.carcassRows.length +
    spec.facadeRows.length +
    spec.countertopRows.length +
    spec.hardwareRows.length;
  const estTablesH = Math.min(
    frameH * (isPortrait ? 0.52 : 0.55),
    Math.max(48, totalRowsCount * 5.6 + 26),
  );
  const topZoneH = isPortrait
    ? Math.max(82, Math.min(128, frameH - estTablesH - 8))
    : Math.max(68, Math.min(98, frameH - estTablesH - 8));

  const unitSpan = (() => {
    const hx = mod.w * 0.5;
    const hy = mod.h * 0.5;
    const hz = mod.d * 0.5;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const lx of [-hx, hx]) {
      for (const ly of [-hy, hy]) {
        for (const lz of [-hz, hz]) {
          const u = isoProj({ x: lx, y: ly, z: lz }, 0, 0, 1);
          minX = Math.min(minX, u.sx);
          maxX = Math.max(maxX, u.sx);
          minY = Math.min(minY, u.sy);
          maxY = Math.max(maxY, u.sy);
        }
      }
    }
    return { w: Math.max(100, maxX - minX), h: Math.max(100, maxY - minY) };
  })();

  const viewsTopY = isPortrait ? frameY + 31 : frameY + 10;
  const viewsAvailH = Math.max(36, topZoneH - (viewsTopY - frameY) - 4);
  const detailBudgetW = showDetail ? (isPortrait ? 44 : 62) : isPortrait ? 6 : 18;
  const leftAreaW = isPortrait
    ? Math.max(60, frameW - 10 - detailBudgetW)
    : Math.max(60, frameW - stampW - detailBudgetW);
  const perViewBudgetW = hasFacades ? leftAreaW * 0.44 : leftAreaW * 0.78;
  const modScale = Math.min(
    Math.max(20, perViewBudgetW) / unitSpan.w,
    Math.max(28, viewsAvailH) / unitSpan.h,
  );

  const baseFacadeCx = frameX + Math.max(28, leftAreaW * 0.26);
  const baseFacadeCy = viewsTopY + viewsAvailH * 0.52;
  const facadeCx = baseFacadeCx + (nodeState.facadesOffset?.dx ?? 0);
  const facadeCy = baseFacadeCy + (nodeState.facadesOffset?.dy ?? 0);

  const baseCarcassCx = hasFacades
    ? frameX + Math.max(baseFacadeCx - frameX + Math.min(44, leftAreaW * 0.38), leftAreaW * 0.7)
    : frameX + Math.max(34, leftAreaW * 0.48);
  const baseCarcassCy = baseFacadeCy;
  const carcassCx = baseCarcassCx + (nodeState.carcassOffset?.dx ?? 0);
  const carcassCy = baseCarcassCy + (nodeState.carcassOffset?.dy ?? 0);

  const detailPaperR = Math.min(isPortrait ? 17 : 22, viewsAvailH * 0.4);
  const defaultDetailX = isPortrait
    ? frameX + frameW - detailPaperR - 6
    : Math.max(frameX + detailPaperR + 8, stampX - detailPaperR - 10);
  const defaultDetailY = isPortrait
    ? viewsTopY + viewsAvailH * 0.5
    : frameY + topZoneH * 0.5;

  return {
    localMidY,
    hasFacades,
    showCarcass,
    showDetail,
    isPortrait,
    stampW,
    stampH,
    stampX,
    stampY,
    topZoneH,
    modScale,
    facadeCx,
    facadeCy,
    carcassCx,
    carcassCy,
    detailPaperR,
    defaultDetailX,
    defaultDetailY,
  };
}

export const AssemblySheetContent: React.FC<AssemblySheetContentProps> = ({
  frameX,
  frameY,
  frameW,
  frameH,
  room,
  modules,
  moduleSpecs,
  selectedModuleId,
  config,
  lineSettings = DEFAULT_DRAWING_LINE_SETTINGS,
  resolvedSection,
  nodeState,
  hitBoxesRef,
  snapPointsRef,
  focusSnapPointsRef,
  isPickingNodeFocus = false,
  hoverFocusSnap = null,
  onStartDragInset,
  onStartDragFocus,
  onStartDragViewPart,
  viewZoom = 1,
  activeContourDragKey = null,
  onStartDragContourCallout,
  clipIdSuffix = 'main',
}) => {
  const roomCode = `${(room.name || 'Кухня').trim()}.000СБ`;
  const axonMode: AxonDisplayMode = config.axonDisplayMode ?? 'hidden-thin';
  const thinMm = pxToPaperMm(lineSettings.thinLinePx);
  const mainMm = pxToPaperMm(lineSettings.mainLinePx);
  const specFontMm = Math.max(2.0, Math.min(5.5, lineSettings.specFontSizeMm ?? 3.0));

  if (snapPointsRef) snapPointsRef.current = [];
  if (focusSnapPointsRef) focusSnapPointsRef.current = [];

  // Overview Sheet: All modules in isometric with numbered circle callouts
  if (selectedModuleId === '__overview__' || moduleSpecs.length === 0) {
    const { midX, midY, midZ, s, cx, cy, poly } = computeAssemblyOverviewTransform(
      frameX,
      frameY,
      frameW,
      frameH,
      room,
      modules,
      nodeState,
    );

    const proj = (p: { x: number; y: number; z: number }) =>
      isoProj({ x: p.x - midX, y: p.y - midY, z: p.z - midZ }, cx, cy, s);

    return (
      <g>
        <g
          className={onStartDragViewPart ? 'cursor-move' : undefined}
          onPointerDown={(e) => {
            if (!onStartDragViewPart || e.button !== 0 || e.altKey || e.shiftKey) return;
            e.stopPropagation();
            onStartDragViewPart('overview', e);
          }}
        >
          <polygon
            points={poly
              .map((p) => {
                const pt = proj({ x: p.x, y: 0, z: p.z });
                if (snapPointsRef) {
                  snapPointsRef.current.push({
                    sx: pt.sx,
                    sy: pt.sy,
                    kind: 'corner',
                    label: 'Угол стены',
                    p3: { x: p.x, y: 0, z: p.z },
                    paperPerRealMm: s,
                    viewPart: 'overview',
                  });
                }
                return `${pt.sx},${pt.sy}`;
              })
              .join(' ')}
            fill="#f8fafc"
            stroke="#cbd5e1"
            strokeWidth={thinMm}
            strokeDasharray="1.8 1.2"
          />

          {[...moduleSpecs]
            .sort(
              (a, b) =>
                a.module.x + a.module.y + a.module.z - (b.module.x + b.module.y + b.module.z),
            )
            .map((spec) => {
            const m = spec.module;
            if (!m.visible) return null;
            const rad = (m.rotationY * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            const hx = m.w * 0.5;
            const hz = m.d * 0.5;
            const toWorld = (lx: number, ly: number, lz: number) => ({
              x: m.x + lx * cos + lz * sin,
              y: m.y + ly,
              z: m.z - lx * sin + lz * cos,
            });
            const corner = (lx: number, ly: number, lz: number) => {
              const p3 = toWorld(lx, ly, lz);
              const sp = proj(p3);
              if (snapPointsRef) {
                snapPointsRef.current.push({
                  sx: sp.sx,
                  sy: sp.sy,
                  kind: 'corner',
                  label: 'Угол модуля',
                  p3,
                  paperPerRealMm: s,
                  viewPart: 'overview',
                });
              }
              return sp;
            };
            const c0 = corner(-hx, 0, -hz);
            const c1 = corner(hx, 0, -hz);
            const c2 = corner(hx, 0, hz);
            const c3 = corner(-hx, 0, hz);
            const c4 = corner(-hx, m.h, -hz);
            const c5 = corner(hx, m.h, -hz);
            const c6 = corner(hx, m.h, hz);
            const c7 = corner(-hx, m.h, hz);

            if (snapPointsRef) {
              const midPairs: Array<[number, number, number]> = [
                [0, 0, hz],
                [0, m.h, hz],
                [-hx, m.h * 0.5, hz],
                [hx, m.h * 0.5, hz],
              ];
              midPairs.forEach(([lx, ly, lz]) => {
                const p3 = toWorld(lx, ly, lz);
                const sp = proj(p3);
                snapPointsRef.current?.push({
                  sx: sp.sx,
                  sy: sp.sy,
                  kind: 'mid',
                  label: 'Середина',
                  p3,
                  paperPerRealMm: s,
                  viewPart: 'overview',
                });
              });
            }

            const minSx = Math.min(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx);
            const maxSx = Math.max(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx);
            const minSy = Math.min(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy);
            const maxSy = Math.max(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy);

            const bodyCol = MATERIAL_MAP[m.bodyMaterialId]?.color ?? '#ffffff';
            const frontCol = MATERIAL_MAP[m.frontMaterialId]?.color ?? '#ffffff';
            const isTextured =
              axonMode === 'textured-lines' || axonMode === 'textured-translucent';
            const fillOp = axonMode === 'textured-translucent' ? 0.44 : 0.98;

            hitBoxesRef.current.push({
              id: `ov-${m.id}`,
              sx: minSx,
              sy: minSy,
              sw: Math.max(2, maxSx - minSx),
              sh: Math.max(2, maxSy - minSy),
              view: 'iso',
              viewPart: 'overview',
              partPosition: `${spec.moduleIndex}`,
              partName: m.name,
              materialName:
                spec.facadeRows[0]?.materialName ||
                spec.carcassRows[0]?.materialName ||
                'ЛДСП 16 мм',
            });

            const anchor = proj({ x: m.x, y: m.y + m.h * 0.52, z: m.z });
            const isUpper = m.y > 900;
            const balloonY = isUpper
              ? Math.max(frameY + 8, minSy - 9 - (spec.moduleIndex % 2) * 4)
              : Math.min(frameY + frameH - 8, maxSy + 9 + (spec.moduleIndex % 2) * 4);
            const balloonX = anchor.sx + (isUpper ? -2 : 2);
            const dx = anchor.sx - balloonX;
            const dy = anchor.sy - balloonY;
            const dl = Math.hypot(dx, dy) || 1;
            const ux = dx / dl;
            const uy = dy / dl;

            return (
              <g key={`ov-mod-${m.id}`}>
                {axonMode === 'textured-translucent' && (
                  <g opacity={0.55}>
                    <line x1={c0.sx} y1={c0.sy} x2={c1.sx} y2={c1.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                    <line x1={c0.sx} y1={c0.sy} x2={c3.sx} y2={c3.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                    <line x1={c0.sx} y1={c0.sy} x2={c4.sx} y2={c4.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                  </g>
                )}
                <polygon
                  points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                  fill={isTextured ? bodyCol : '#ffffff'}
                  fillOpacity={fillOp}
                  stroke="#0f172a"
                  strokeWidth={mainMm * 0.85}
                />
                <polygon
                  points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                  fill={isTextured ? frontCol : '#ffffff'}
                  fillOpacity={fillOp}
                  stroke="#0f172a"
                  strokeWidth={mainMm * 0.92}
                />
                <polygon
                  points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
                  fill={isTextured ? bodyCol : '#f1f5f9'}
                  fillOpacity={fillOp}
                  stroke="#0f172a"
                  strokeWidth={mainMm * 0.85}
                />
                {/* Doors / Drawers & Milled Facade Relief on Overview */}
                {getModuleStructuralBoxes(m)
                  .filter((fb) => fb.role === 'front')
                  .map((fb, fi) => {
                    const fFaces = getBoxVisibleFaces(fb);
                    const feats = fb.frontProfileId
                      ? getMilledFacadeFeatureLines(fb)
                      : { ringLoops: [], miterSegments: [] };
                    return (
                      <g key={`ov-fac-${m.id}-${fi}`} className="pointer-events-none">
                        {fFaces.map((fc) => (
                          <polygon
                            key={`ov-ff-${fi}-${fc.key}`}
                            points={fc.pts
                              .map((p) => {
                                const sp = proj(p);
                                return `${sp.sx},${sp.sy}`;
                              })
                              .join(' ')}
                            fill={isTextured ? frontCol : fc.key === 'right' ? '#f1f5f9' : '#ffffff'}
                            fillOpacity={fillOp}
                            stroke="#0f172a"
                            strokeWidth={thinMm * 1.15}
                            strokeLinejoin="round"
                          />
                        ))}
                        {feats.ringLoops.map((loop, li) => (
                          <polygon
                            key={`ov-fr-${fi}-${li}`}
                            points={loop
                              .map((p) => {
                                const sp = proj(p);
                                return `${sp.sx},${sp.sy}`;
                              })
                              .join(' ')}
                            fill="none"
                            stroke="#0f172a"
                            strokeWidth={thinMm * 0.9}
                          />
                        ))}
                        {feats.miterSegments.map(([a, b], mi) => {
                          const pa = proj(a);
                          const pb = proj(b);
                          return (
                            <line
                              key={`ov-fm-${fi}-${mi}`}
                              x1={pa.sx}
                              y1={pa.sy}
                              x2={pb.sx}
                              y2={pb.sy}
                              stroke="#0f172a"
                              strokeWidth={thinMm * 0.78}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                {axonMode === 'hidden-thin' && (
                  <g opacity={0.34} className="pointer-events-none">
                    <line x1={c0.sx} y1={c0.sy} x2={c1.sx} y2={c1.sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                    <line x1={c0.sx} y1={c0.sy} x2={c3.sx} y2={c3.sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                    <line x1={c0.sx} y1={c0.sy} x2={c4.sx} y2={c4.sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                  </g>
                )}
                {config.showPositionNumbers && (
                  <g>
                    <line
                      x1={balloonX + ux * 3.0}
                      y1={balloonY + uy * 3.0}
                      x2={anchor.sx}
                      y2={anchor.sy}
                      stroke="#1d4ed8"
                      strokeWidth={thinMm * 1.15}
                    />
                    <PlanarTargetSquareSvg cx={anchor.sx} cy={anchor.sy} halfSize={0.95} color="#1d4ed8" />
                    <circle
                      cx={balloonX}
                      cy={balloonY}
                      r={3.0}
                      fill="#ffffff"
                      stroke="#0f172a"
                      strokeWidth={thinMm * 1.25}
                    />
                    <text
                      x={balloonX}
                      y={balloonY + 0.95}
                      textAnchor="middle"
                      fontSize={2.5}
                      fontFamily="serif"
                      fontStyle="italic"
                      fontWeight={700}
                      fill="#1e3a8a"
                    >
                      {spec.moduleIndex}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          {resolvedSection?.enabled &&
            resolvedSection.mode === 'local' &&
            (() => {
              const lc = proj(resolvedSection.localCenter);
              const lr = Math.max(3, resolvedSection.localDiameterMm * 0.5 * s);
              return (
                <g className="pointer-events-none">
                  <circle
                    cx={lc.sx}
                    cy={lc.sy}
                    r={lr}
                    fill="rgba(14, 165, 233, 0.08)"
                    stroke="#0284c7"
                    strokeWidth={thinMm * 1.4}
                    strokeDasharray="1.4 0.9"
                  />
                  <text x={lc.sx + lr + 1} y={lc.sy - lr * 0.4} fontSize={2.4} fontWeight={700} fill="#0284c7">
                    А
                  </text>
                </g>
              );
            })()}
        </g>

        <GostAssemblyStampSvg
          x={frameX + frameW - 54}
          y={frameY + 4}
          w={50}
          h={26}
          code={roomCode}
          corpusLabel="Общая схема"
          moduleName={`Всего модулей: ${modules.length}`}
          author={config.stamp.author}
        />
      </g>
    );
  }

  // Per-Module Assembly Sheet
  const spec = moduleSpecs.find((s) => s.module.id === selectedModuleId) ?? moduleSpecs[0];
  const mod = spec.module;
  const {
    localMidY,
    hasFacades,
    showCarcass,
    showDetail,
    stampW,
    stampH,
    stampX,
    stampY,
    topZoneH,
    modScale,
    facadeCx,
    facadeCy,
    carcassCx,
    carcassCy,
    detailPaperR,
    defaultDetailX,
    defaultDetailY,
  } = computeAssemblyModuleTransform(frameX, frameY, frameW, frameH, spec, config, nodeState);

  const bodyMatColor = MATERIAL_MAP[mod.bodyMaterialId]?.color ?? '#f1e5d1';
  const frontMatColor = MATERIAL_MAP[mod.frontMaterialId]?.color ?? '#e8edf2';
  const topMatColor = MATERIAL_MAP[mod.topMaterialId]?.color ?? '#e5e7eb';

  // Planar axes in isometric projection for target squares
  const isoXVec = {
    ux: 0.8660254,
    uy: 0.5,
  };
  const isoZVec = {
    ux: -0.8660254,
    uy: 0.5,
  };
  const isoYVec = { ux: 0, uy: -1 };

  const registerBoxSnaps = (
    box: { cx: number; cy: number; cz: number; w: number; h: number; d: number },
    cx: number,
    cy: number,
    s: number,
    includeFocusSnaps: boolean,
    viewPart: 'carcass' | 'facades',
  ) => {
    const hx = box.w * 0.5;
    const hy = box.h * 0.5;
    const hz = box.d * 0.5;
    for (const lx of [-hx, hx]) {
      for (const ly of [-hy, hy]) {
        for (const lz of [-hz, hz]) {
          const localPt = { x: box.cx + lx, y: box.cy + ly, z: box.cz + lz };
          const sp = isoProj({ x: localPt.x, y: localPt.y - localMidY, z: localPt.z }, cx, cy, s);
          snapPointsRef?.current.push({
            sx: sp.sx,
            sy: sp.sy,
            kind: 'corner',
            label: 'Угол детали',
            p3: localPt,
            paperPerRealMm: s,
            viewPart,
          });
          if (includeFocusSnaps) {
            focusSnapPointsRef?.current.push({
              sx: sp.sx,
              sy: sp.sy,
              local: localPt,
              kind: 'corner',
              label: 'Угол панели',
            });
          }
        }
      }
    }
    const mids: Array<{ dx: number; dy: number; dz: number; kind: 'mid' | 'center'; label: string }> = [
      { dx: 0, dy: 0, dz: 0, kind: 'center', label: 'Центр детали' },
      { dx: 0, dy: hy, dz: hz, kind: 'mid', label: 'Середина кромки' },
      { dx: 0, dy: -hy, dz: hz, kind: 'mid', label: 'Середина кромки' },
      { dx: -hx, dy: 0, dz: hz, kind: 'mid', label: 'Середина кромки' },
      { dx: hx, dy: 0, dz: hz, kind: 'mid', label: 'Середина кромки' },
      { dx: 0, dy: 0, dz: hz, kind: 'mid', label: 'Передняя грань' },
    ];
    mids.forEach((mp) => {
      const localPt = { x: box.cx + mp.dx, y: box.cy + mp.dy, z: box.cz + mp.dz };
      const sp = isoProj({ x: localPt.x, y: localPt.y - localMidY, z: localPt.z }, cx, cy, s);
      snapPointsRef?.current.push({
        sx: sp.sx,
        sy: sp.sy,
        kind: mp.kind,
        label: mp.label,
        p3: localPt,
        paperPerRealMm: s,
        viewPart,
      });
      if (includeFocusSnaps) {
        focusSnapPointsRef?.current.push({
          sx: sp.sx,
          sy: sp.sy,
          local: localPt,
          kind: mp.kind,
          label: mp.label,
        });
      }
    });
  };

  // Uniform Perimeter Callout Layout inside Adjustable Bounding Rectangle
  const calloutPadMm = Math.max(4, Math.min(40, config.calloutBoxPadMm ?? 11));
  const baseCalloutFontMm = lineSettings.calloutFontSizeMm ?? 4.3;
  const zoomOutCoeff = lineSettings.calloutZoomCoeff ?? 0.35;
  const zoomOutFactor = viewZoom < 1 ? 1 / Math.max(0.35, viewZoom) - 1 : 0;
  const distScaleFactor = Math.max(0, 0.11 - modScale) * 5.5;
  const calloutFontMm = Math.min(
    9.5,
    baseCalloutFontMm * (1 + (zoomOutFactor + distScaleFactor) * zoomOutCoeff),
  );

  const buildUniformPerimeterCallouts = (
    rows: AssemblyPartSpecRow[],
    cx: number,
    cy: number,
    s: number,
    hitPrefix: string,
    includeFocusSnaps: boolean,
    viewPart: 'carcass' | 'facades',
  ) => {
    const allGroupBoxes = rows.flatMap((r) => r.localBoxes);
    let viewMinX = Infinity;
    let viewMaxX = -Infinity;
    let viewMinY = Infinity;
    let viewMaxY = -Infinity;

    const anchors = rows.map((r) => {
      const firstBox = r.localBoxes[0];
      // Pick visible face center away from middle shelf intersection seam
      const anchor3 = firstBox
        ? firstBox.w <= firstBox.d && firstBox.w <= firstBox.h
          ? {
              x: firstBox.cx + firstBox.w * 0.5,
              y: firstBox.cy + (firstBox.h > 200 ? firstBox.h * 0.14 : 0),
              z: firstBox.cz,
            }
          : firstBox.h <= firstBox.w && firstBox.h <= firstBox.d
            ? { x: firstBox.cx, y: firstBox.cy + firstBox.h * 0.5, z: firstBox.cz }
            : {
                x: firstBox.cx,
                y: firstBox.cy + (firstBox.h > 200 ? firstBox.h * 0.16 : 0),
                z: firstBox.cz + firstBox.d * 0.5,
              }
        : { x: 0, y: localMidY, z: 0 };

      const planeAxes = firstBox
        ? firstBox.w <= firstBox.d && firstBox.w <= firstBox.h
          ? { ux: isoZVec.ux, uy: isoZVec.uy, vx: isoYVec.ux, vy: isoYVec.uy }
          : firstBox.h <= firstBox.w && firstBox.h <= firstBox.d
            ? { ux: isoXVec.ux, uy: isoXVec.uy, vx: isoZVec.ux, vy: isoZVec.uy }
            : { ux: isoXVec.ux, uy: isoXVec.uy, vx: isoYVec.ux, vy: isoYVec.uy }
        : { ux: isoXVec.ux, uy: isoXVec.uy, vx: isoYVec.ux, vy: isoYVec.uy };

      const boxIdx = firstBox ? allGroupBoxes.indexOf(firstBox) : -1;
      const isOccluded = firstBox
        ? isPointOccludedByOtherBoxes(anchor3, boxIdx, allGroupBoxes)
        : false;

      const anchor = isoProj(
        { x: anchor3.x, y: anchor3.y - localMidY, z: anchor3.z },
        cx,
        cy,
        s,
      );

      r.localBoxes.forEach((b, bi) => {
        const res = renderWireframeBoxSvg(
          'tmp',
          { ...b, cy: b.cy - localMidY },
          cx,
          cy,
          s,
          axonMode,
          mainMm,
          thinMm,
        );
        viewMinX = Math.min(viewMinX, res.bounds.minX);
        viewMaxX = Math.max(viewMaxX, res.bounds.maxX);
        viewMinY = Math.min(viewMinY, res.bounds.minY);
        viewMaxY = Math.max(viewMaxY, res.bounds.maxY);
        registerBoxSnaps(b, cx, cy, s, includeFocusSnaps, viewPart);
        hitBoxesRef.current.push({
          id: `${hitPrefix}-${r.position}-${bi}`,
          sx: res.bounds.minX,
          sy: res.bounds.minY,
          sw: Math.max(2.5, res.bounds.maxX - res.bounds.minX),
          sh: Math.max(2.5, res.bounds.maxY - res.bounds.minY),
          view: 'iso',
          viewPart,
          partPosition: `${r.position}`,
          partName: r.partName,
          materialName: r.materialName,
          planeAxes,
          isOccluded,
        });
      });

      return { row: r, anchor, planeAxes, isOccluded };
    });

    if (!Number.isFinite(viewMinX)) {
      viewMinX = cx - 16;
      viewMaxX = cx + 16;
      viewMinY = cy - 16;
      viewMaxY = cy + 16;
    }

    const rect = {
      x: viewMinX - calloutPadMm,
      y: viewMinY - calloutPadMm * 0.72,
      w: viewMaxX - viewMinX + calloutPadMm * 2,
      h: viewMaxY - viewMinY + calloutPadMm * 1.44,
    };

    const leftGroup = anchors
      .filter((a) => a.anchor.sx < cx)
      .sort((a, b) => a.anchor.sy - b.anchor.sy);
    const rightGroup = anchors
      .filter((a) => a.anchor.sx >= cx)
      .sort((a, b) => a.anchor.sy - b.anchor.sy);

    const perim = 2 * (rect.w + rect.h);
    const shelfLen = Math.max(7.2, calloutFontMm * 1.85 + 2.4);

    const placeOnEdge = (
      group: typeof anchors,
      edgeX: number,
      shelfDir: 1 | -1,
    ) => {
      const n = group.length;
      return group.map((item, i) => {
        const t = n === 1 ? 0.5 : (i + 0.5) / n;
        const defaultY = rect.y + 3 + t * Math.max(6, rect.h - 6);
        const contourKey = `${viewPart}_${item.row.position}`;
        const savedS = nodeState.calloutContourPos?.[contourKey];
        if (typeof savedS === 'number') {
          const onPerim = pointOnRectPerimeter(rect, savedS);
          return {
            ...item,
            contourKey,
            elbowX: onPerim.sx,
            elbowY: onPerim.sy,
            shelfEndX: onPerim.sx + onPerim.shelfDir * shelfLen,
            shelfDir: onPerim.shelfDir,
          };
        }
        const defaultDist =
          shelfDir === 1 ? rect.w + (defaultY - rect.y) : 2 * rect.w + rect.h + (rect.y + rect.h - defaultY);
        void defaultDist;
        void perim;
        return {
          ...item,
          contourKey,
          elbowX: edgeX,
          elbowY: defaultY,
          shelfEndX: edgeX + shelfDir * shelfLen,
          shelfDir,
        };
      });
    };

    return {
      rect,
      callouts: [
        ...placeOnEdge(leftGroup, rect.x, -1),
        ...placeOnEdge(rightGroup, rect.x + rect.w, 1),
      ],
    };
  };

  const carcassBuilt = showCarcass
    ? buildUniformPerimeterCallouts(
        spec.carcassRows,
        carcassCx,
        carcassCy,
        modScale,
        'carc',
        true,
        'carcass',
      )
    : { rect: null, callouts: [] };
  const facadeBuilt = hasFacades
    ? buildUniformPerimeterCallouts(
        spec.facadeRows,
        facadeCx,
        facadeCy,
        modScale,
        'fac',
        false,
        'facades',
      )
    : { rect: null, callouts: [] };

  if (focusSnapPointsRef) {
    for (const lx of [-mod.w * 0.5, 0, mod.w * 0.5]) {
      for (const ly of [0, mod.h * 0.5, mod.h]) {
        for (const lz of [-mod.d * 0.5, 0, mod.d * 0.5]) {
          const sp = isoProj({ x: lx, y: ly - localMidY, z: lz }, carcassCx, carcassCy, modScale);
          focusSnapPointsRef.current.push({
            sx: sp.sx,
            sy: sp.sy,
            local: { x: lx, y: ly, z: lz },
            kind: lx === 0 || ly === mod.h * 0.5 || lz === 0 ? 'mid' : 'corner',
            label: 'Габарит модуля',
          });
        }
      }
    }
  }

  // Local Cutaway Focus
  const focusLocal = (() => {
    if (nodeState.focusLocal) return nodeState.focusLocal;
    if (resolvedSection?.enabled && resolvedSection.mode === 'local') {
      const dx = resolvedSection.localCenter.x - mod.x;
      const dy = resolvedSection.localCenter.y - mod.y;
      const dz = resolvedSection.localCenter.z - mod.z;
      const rad = (-mod.rotationY * Math.PI) / 180;
      const lx = dx * Math.cos(rad) + dz * Math.sin(rad);
      const lz = -dx * Math.sin(rad) + dz * Math.cos(rad);
      const rCut = resolvedSection.localDiameterMm * 0.5;
      if (
        Math.abs(lx) <= mod.w * 0.5 + rCut &&
        dy >= -rCut &&
        dy <= mod.h + rCut &&
        Math.abs(lz) <= mod.d * 0.5 + rCut
      ) {
        return {
          x: Math.max(-mod.w * 0.5, Math.min(mod.w * 0.5, lx)),
          y: Math.max(0, Math.min(mod.h, dy)),
          z: Math.max(-mod.d * 0.5, Math.min(mod.d * 0.5, lz)),
        };
      }
    }
    return {
      x: -mod.w * 0.5 + 16,
      y: mod.hasPlinth ? 116 : 24,
      z: mod.d * 0.15,
    };
  })();

  const detailDiameterMm = Math.max(60, Math.min(800, nodeState.diameterMm || 220));
  const detailCenterX = nodeState.insetPos
    ? Math.max(frameX + detailPaperR + 2, Math.min(frameX + frameW - detailPaperR - 2, nodeState.insetPos.x))
    : defaultDetailX;
  const detailCenterY = nodeState.insetPos
    ? Math.max(frameY + detailPaperR + 5, Math.min(frameY + frameH - detailPaperR - 2, nodeState.insetPos.y))
    : defaultDetailY;

  const detailScale = (() => {
    if (config.detailScaleMode === '2:1') return 0.35;
    if (config.detailScaleMode === '5:1') return 0.55;
    if (config.detailScaleMode === '10:1') return 0.85;
    return (detailPaperR * 1.72) / Math.max(60, detailDiameterMm);
  })();
  const detailScaleLabel =
    config.detailScaleMode !== 'auto'
      ? `М ${config.detailScaleMode}`
      : detailScale >= 0.45
        ? 'М 5:1'
        : 'М 2:1';

  const focusOnCarcass = isoProj(
    { x: focusLocal.x, y: focusLocal.y - localMidY, z: focusLocal.z },
    carcassCx,
    carcassCy,
    modScale,
  );
  const focusCircleR = Math.max(3.2, Math.min(14, detailDiameterMm * 0.5 * modScale));
  const detailClipId = `detail-clip-${mod.id}-${clipIdSuffix}`;

  const leaderVecX = detailCenterX - focusOnCarcass.sx;
  const leaderVecY = detailCenterY - focusOnCarcass.sy;
  const leaderLen = Math.hypot(leaderVecX, leaderVecY) || 1;
  const leaderUx = leaderVecX / leaderLen;
  const leaderUy = leaderVecY / leaderLen;
  const leaderStartX = focusOnCarcass.sx + leaderUx * focusCircleR;
  const leaderStartY = focusOnCarcass.sy + leaderUy * focusCircleR;
  const leaderEndX = detailCenterX - leaderUx * detailPaperR;
  const leaderEndY = detailCenterY - leaderUy * detailPaperR;

  const allLocalBoxes = [
    ...spec.carcassRows.flatMap((r) =>
      r.localBoxes.map((b) => ({ ...b, partName: r.partName, fill: bodyMatColor })),
    ),
    ...spec.facadeRows.flatMap((r) =>
      r.localBoxes.map((b) => ({ ...b, partName: r.partName, fill: frontMatColor })),
    ),
    ...spec.countertopRows.flatMap((r) =>
      r.localBoxes.map((b) => ({ ...b, partName: r.partName, fill: topMatColor })),
    ),
  ];

  // Register scale-accurate isometric snap points INSIDE the magnified detail circle (same projection as module!)
  if (showDetail && snapPointsRef) {
    allLocalBoxes.forEach((b) => {
      const rel = {
        cx: b.cx - focusLocal.x,
        cy: b.cy - focusLocal.y,
        cz: b.cz - focusLocal.z,
      };
      const hx = b.w * 0.5;
      const hy = b.h * 0.5;
      const hz = b.d * 0.5;
      const pts: Array<{
        lx: number;
        ly: number;
        lz: number;
        kind: 'corner' | 'mid';
        label: string;
      }> = [
        { lx: -hx, ly: -hy, lz: hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: hx, ly: -hy, lz: hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: -hx, ly: hy, lz: hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: hx, ly: hy, lz: hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: hx, ly: hy, lz: -hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: hx, ly: -hy, lz: -hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: -hx, ly: hy, lz: -hz, kind: 'corner', label: 'Угол в узле А' },
        { lx: 0, ly: hy, lz: hz, kind: 'mid', label: 'Кромка в узле А' },
        { lx: 0, ly: -hy, lz: hz, kind: 'mid', label: 'Кромка в узле А' },
        { lx: -hx, ly: 0, lz: hz, kind: 'mid', label: 'Торец в узле А' },
        { lx: hx, ly: 0, lz: hz, kind: 'mid', label: 'Торец в узле А' },
      ];
      pts.forEach((pt) => {
        const sp = isoProj(
          { x: rel.cx + pt.lx, y: rel.cy + pt.ly, z: rel.cz + pt.lz },
          detailCenterX,
          detailCenterY,
          detailScale,
        );
        if (Math.hypot(sp.sx - detailCenterX, sp.sy - detailCenterY) <= detailPaperR + 1) {
          snapPointsRef.current.push({
            sx: sp.sx,
            sy: sp.sy,
            kind: pt.kind,
            label: pt.label,
            p3: { x: b.cx + pt.lx, y: b.cy + pt.ly, z: b.cz + pt.lz },
            paperPerRealMm: detailScale,
          });
        }
      });
    });
  }

  // Tables Layout with automatic font/row-height fitting to sheet
  const tableStartY = frameY + topZoneH + 3;
  const tableW = frameW - 8;
  const tableX = frameX + 4;
  const frontAndTopRows = [...spec.facadeRows, ...spec.countertopRows];
  const hwRows = spec.hardwareRows;

  const availTableH = Math.max(24, frameY + frameH - 3 - tableStartY);
  const nonEmptyTblCount =
    (spec.carcassRows.length > 0 ? 1 : 0) +
    (frontAndTopRows.length > 0 ? 1 : 0) +
    (hwRows.length > 0 ? 1 : 0);
  const totalTblRows = spec.carcassRows.length + frontAndTopRows.length + hwRows.length;

  const fittedSpecFontMm = (() => {
    let f = specFontMm;
    while (f > 1.55) {
      const tH = Math.max(3.6, f * 1.55);
      const hH = Math.max(4.0, f * 1.75);
      const rH = Math.max(3.1, f * 1.6);
      const needed =
        nonEmptyTblCount * (tH + hH + 3.0) + totalTblRows * rH;
      if (needed <= availTableH) break;
      f = Number((f - 0.08).toFixed(2));
    }
    return Math.max(1.55, f);
  })();

  const renderPartSpecTable = (
    title: string,
    rows: AssemblyPartSpecRow[],
    startY: number,
  ): { el: React.ReactNode; endY: number } => {
    if (rows.length === 0 || startY + 10 > frameY + frameH) return { el: null, endY: startY };
    const rawCols = [
      { label: 'Поз.', w: 11, align: 'center' as const },
      { label: 'Наименование детали', w: 42, align: 'left' as const },
      { label: 'Кол-во', w: 12, align: 'center' as const },
      { label: 'Длина', w: 15, align: 'center' as const },
      { label: 'Ширина', w: 15, align: 'center' as const },
      { label: '[L1]', w: 11, align: 'center' as const },
      { label: '[L2]', w: 11, align: 'center' as const },
      { label: '[W1]', w: 11, align: 'center' as const },
      { label: '[W2]', w: 11, align: 'center' as const },
      { label: 'Материал', w: Math.max(24, tableW - 165), align: 'left' as const },
      { label: 'Примеч.', w: 26, align: 'left' as const },
    ];
    const rawSum = rawCols.reduce((acc, c) => acc + c.w, 0);
    const colScale = rawSum > tableW ? tableW / rawSum : 1;
    const cols = rawCols.map((c) => ({ ...c, w: c.w * colScale }));

    const colOffsets: number[] = [];
    let accX = tableX;
    cols.forEach((c) => {
      colOffsets.push(accX);
      accX += c.w;
    });

    const titleH = Math.max(3.6, fittedSpecFontMm * 1.55);
    const headH = Math.max(4.0, fittedSpecFontMm * 1.75);
    const rowH = Math.max(3.1, fittedSpecFontMm * 1.6);
    const maxAvailRows = Math.max(1, Math.floor((frameY + frameH - 3 - startY - titleH - headH) / rowH));
    const visibleRows = rows.slice(0, maxAvailRows);
    const totalH = headH + visibleRows.length * rowH;

    return {
      endY: startY + titleH + totalH + 2.8,
      el: (
        <g key={`tbl-${title}-${startY}`}>
          <text
            x={tableX + tableW * 0.5}
            y={startY + titleH * 0.74}
            textAnchor="middle"
            fontSize={Math.max(2.1, fittedSpecFontMm * 1.08)}
            fontFamily="serif"
            fontStyle="italic"
            fontWeight={600}
            fill="#1e3a8a"
          >
            {title}
          </text>
          <rect
            x={tableX}
            y={startY + titleH}
            width={tableW}
            height={totalH}
            fill="#ffffff"
            stroke="#1e3a8a"
            strokeWidth={mainMm * 0.9}
          />
          <line
            x1={tableX}
            y1={startY + titleH + headH}
            x2={tableX + tableW}
            y2={startY + titleH + headH}
            stroke="#1e3a8a"
            strokeWidth={thinMm * 1.25}
          />
          {cols.map((c, ci) => (
            <g key={`col-${ci}`}>
              {ci > 0 && (
                <line
                  x1={colOffsets[ci]}
                  y1={startY + titleH}
                  x2={colOffsets[ci]}
                  y2={startY + titleH + totalH}
                  stroke="#1e3a8a"
                  strokeWidth={thinMm}
                />
              )}
              <text
                x={colOffsets[ci] + c.w * 0.5}
                y={startY + titleH + headH * 0.7}
                textAnchor="middle"
                fontSize={Math.max(1.6, fittedSpecFontMm * 0.88)}
                fontFamily="serif"
                fontStyle="italic"
                fill="#1e3a8a"
              >
                {c.label}
              </text>
            </g>
          ))}

          {visibleRows.map((r, ri) => {
            const ry = startY + titleH + headH + ri * rowH;
            const cells = [
              `${r.position}`,
              r.partName,
              `${r.quantity}`,
              `${r.lengthMm}`,
              `${r.widthMm}`,
              r.edgeL1,
              r.edgeL2,
              r.edgeW1,
              r.edgeW2,
              r.materialName,
              r.grooveOrNote,
            ];
            return (
              <g key={`r-${r.position}-${ri}`}>
                {ri > 0 && (
                  <line
                    x1={tableX}
                    y1={ry}
                    x2={tableX + tableW}
                    y2={ry}
                    stroke="#1e3a8a"
                    strokeWidth={thinMm * 0.85}
                    opacity={0.7}
                  />
                )}
                {cells.map((val, ci) => {
                  const col = cols[ci];
                  const tx =
                    col.align === 'center'
                      ? colOffsets[ci] + col.w * 0.5
                      : colOffsets[ci] + 1.4;
                  const maxChars = Math.max(4, Math.floor((col.w - 1.4) / (fittedSpecFontMm * 0.54)));
                  const clipped = val.length > maxChars ? `${val.slice(0, maxChars - 1)}…` : val;
                  return (
                    <text
                      key={`c-${ci}`}
                      x={tx}
                      y={ry + rowH * 0.72}
                      textAnchor={col.align === 'center' ? 'middle' : 'start'}
                      fontSize={fittedSpecFontMm}
                      fontFamily={ci >= 2 && ci <= 4 ? 'JetBrains Mono, monospace' : 'serif'}
                      fontStyle={ci >= 2 && ci <= 4 ? 'normal' : 'italic'}
                      fill="#1e3a8a"
                    >
                      {clipped}
                    </text>
                  );
                })}
              </g>
            );
          })}
        </g>
      ),
    };
  };

  let curTableY = tableStartY;
  const carcassTable = renderPartSpecTable(
    'Спецификация на панели (Корпус)',
    spec.carcassRows,
    curTableY,
  );
  curTableY = carcassTable.endY;

  const facadeTable = renderPartSpecTable(
    'Спецификация на панели (Фасады / Столешница)',
    frontAndTopRows,
    curTableY,
  );
  curTableY = facadeTable.endY;

  const hwTable = (() => {
    if (hwRows.length === 0 || curTableY + 10 > frameY + frameH) return null;
    const hwW = Math.min(tableW, 190);
    const colPos = 12;
    const colCode = 20;
    const colQty = 15;
    const colNote = 42;
    const colName = hwW - colPos - colCode - colQty - colNote;
    const titleH = Math.max(3.6, fittedSpecFontMm * 1.55);
    const rowH = Math.max(3.1, fittedSpecFontMm * 1.58);
    const headH = Math.max(3.9, fittedSpecFontMm * 1.72);
    const maxHw = Math.max(1, Math.floor((frameY + frameH - 3 - curTableY - titleH - headH) / rowH));
    const visHw = hwRows.slice(0, maxHw);
    const totalH = headH + visHw.length * rowH;

    return (
      <g>
        <text
          x={tableX + hwW * 0.5}
          y={curTableY + titleH * 0.74}
          textAnchor="middle"
          fontSize={Math.max(2.05, fittedSpecFontMm * 1.05)}
          fontFamily="serif"
          fontStyle="italic"
          fontWeight={600}
          fill="#1e3a8a"
        >
          Спецификация на фурнитуру и покупные изделия
        </text>
        <rect
          x={tableX}
          y={curTableY + titleH}
          width={hwW}
          height={totalH}
          fill="#ffffff"
          stroke="#1e3a8a"
          strokeWidth={mainMm * 0.9}
        />
        <line
          x1={tableX}
          y1={curTableY + titleH + headH}
          x2={tableX + hwW}
          y2={curTableY + titleH + headH}
          stroke="#1e3a8a"
          strokeWidth={thinMm * 1.25}
        />
        {[colPos, colPos + colCode, colPos + colCode + colName, colPos + colCode + colName + colQty].map((dx, vi) => (
          <line
            key={`hw-v-${vi}`}
            x1={tableX + dx}
            y1={curTableY + titleH}
            x2={tableX + dx}
            y2={curTableY + titleH + totalH}
            stroke="#1e3a8a"
            strokeWidth={thinMm}
          />
        ))}
        <text x={tableX + colPos * 0.5} y={curTableY + titleH + headH * 0.7} textAnchor="middle" fontSize={Math.max(1.6, fittedSpecFontMm * 0.86)} fontStyle="italic" fill="#1e3a8a">Поз.</text>
        <text x={tableX + colPos + colCode * 0.5} y={curTableY + titleH + headH * 0.7} textAnchor="middle" fontSize={Math.max(1.6, fittedSpecFontMm * 0.86)} fontStyle="italic" fill="#1e3a8a">Обозн.</text>
        <text x={tableX + colPos + colCode + 1.5} y={curTableY + titleH + headH * 0.7} fontSize={Math.max(1.6, fittedSpecFontMm * 0.86)} fontStyle="italic" fill="#1e3a8a">Наименование</text>
        <text x={tableX + colPos + colCode + colName + colQty * 0.5} y={curTableY + titleH + headH * 0.7} textAnchor="middle" fontSize={Math.max(1.6, fittedSpecFontMm * 0.86)} fontStyle="italic" fill="#1e3a8a">Кол-во</text>
        <text x={tableX + colPos + colCode + colName + colQty + 1.5} y={curTableY + titleH + headH * 0.7} fontSize={Math.max(1.6, fittedSpecFontMm * 0.86)} fontStyle="italic" fill="#1e3a8a">Примечание</text>
        {visHw.map((hw, hi) => {
          const ry = curTableY + titleH + headH + hi * rowH;
          return (
            <g key={`hw-${hi}`}>
              {hi > 0 && (
                <line x1={tableX} y1={ry} x2={tableX + hwW} y2={ry} stroke="#1e3a8a" strokeWidth={thinMm * 0.85} opacity={0.6} />
              )}
              <text x={tableX + colPos * 0.5} y={ry + rowH * 0.72} textAnchor="middle" fontSize={fittedSpecFontMm} fontFamily="JetBrains Mono, monospace" fill="#1e3a8a">
                {hi + 1}
              </text>
              <text x={tableX + colPos + colCode * 0.5} y={ry + rowH * 0.72} textAnchor="middle" fontSize={fittedSpecFontMm} fontStyle="italic" fill="#475569">
                {hw.code || '—'}
              </text>
              <text x={tableX + colPos + colCode + 1.5} y={ry + rowH * 0.72} fontSize={fittedSpecFontMm} fontStyle="italic" fill="#1e3a8a">
                {hw.name.slice(0, Math.max(16, Math.floor((colName - 2) / (fittedSpecFontMm * 0.52))))}
              </text>
              <text
                x={tableX + colPos + colCode + colName + colQty * 0.5}
                y={ry + rowH * 0.72}
                textAnchor="middle"
                fontSize={fittedSpecFontMm}
                fontFamily="JetBrains Mono, monospace"
                fill="#1e3a8a"
              >
                {hw.quantity}
              </text>
              <text x={tableX + colPos + colCode + colName + colQty + 1.5} y={ry + rowH * 0.72} fontSize={Math.max(1.5, fittedSpecFontMm * 0.92)} fontStyle="italic" fill="#475569">
                {hw.note.slice(0, Math.max(8, Math.floor((colNote - 2) / (fittedSpecFontMm * 0.52))))}
              </text>
            </g>
          );
        })}
      </g>
    );
  })();

  return (
    <g>
      <defs>
        <clipPath id={detailClipId}>
          <circle cx={detailCenterX} cy={detailCenterY} r={detailPaperR} />
        </clipPath>
      </defs>

      {/* Module Header Caption & Module Notes */}
      <text x={frameX + 5} y={frameY + 5.8} fontSize={2.75} fontWeight={700} fill="#0f172a">
        Корпус {spec.moduleIndex}: {mod.name} ({mod.w}×{mod.h}×{mod.d} мм)
      </text>
      {mod.notes?.trim() &&
        (() => {
          const cleanNote = `Примечание: ${mod.notes.trim().replace(/\s+/g, ' ')}`;
          const maxCharsPerLine = Math.max(40, Math.floor((stampX - frameX - 12) / 1.15));
          const words = cleanNote.split(' ');
          const lines: string[] = [];
          let cur = '';
          for (const w of words) {
            const cand = cur ? `${cur} ${w}` : w;
            if (cand.length > maxCharsPerLine && cur) {
              lines.push(cur);
              cur = w;
            } else {
              cur = cand;
            }
          }
          if (cur) lines.push(cur);
          const visibleLines = lines.slice(0, 2);
          if (lines.length > 2) {
            visibleLines[1] = `${visibleLines[1].slice(0, Math.max(8, maxCharsPerLine - 3))}...`;
          }
          return (
            <g>
              {visibleLines.map((ln, idx) => (
                <text
                  key={`mod-note-${idx}`}
                  x={frameX + 5}
                  y={frameY + 9.4 + idx * 3.1}
                  fontSize={2.15}
                  fontStyle="italic"
                  fill="#1e3a8a"
                >
                  {ln}
                </text>
              ))}
            </g>
          );
        })()}

      {/* Separated Facades / Drawers Isometric (Left by default, independently draggable!) */}
      {hasFacades && (
        <g
          className={onStartDragViewPart ? 'cursor-move' : undefined}
          onPointerDown={(e) => {
            if (!onStartDragViewPart || e.button !== 0 || e.altKey || e.shiftKey) return;
            e.stopPropagation();
            onStartDragViewPart('facades', e);
          }}
        >
          {(config.showCalloutBounds || activeContourDragKey?.startsWith('facades_')) &&
            facadeBuilt.rect && (
              <rect
                x={facadeBuilt.rect.x}
                y={facadeBuilt.rect.y}
                width={facadeBuilt.rect.w}
                height={facadeBuilt.rect.h}
                fill="none"
                stroke="#16a34a"
                strokeWidth={thinMm}
                strokeDasharray="1.8 1.2"
                opacity={0.75}
              />
            )}
          {(() => {
            const facBoxes = sortBoxesBackToFront(
              spec.facadeRows.flatMap((row) =>
                row.localBoxes.map((box, bi) => ({
                  ...box,
                  key: `fac-box-${row.position}-${bi}`,
                })),
              ),
            );
            const rendered = facBoxes.map((b) =>
              renderWireframeBoxSvg(
                b.key,
                { ...b, cy: b.cy - localMidY },
                facadeCx,
                facadeCy,
                modScale,
                axonMode,
                mainMm,
                thinMm,
                frontMatColor,
                '#0f172a',
              ),
            );
            return (
              <>
                {rendered.map((r) => r.el)}
                {axonMode === 'hidden-thin' && rendered.map((r) => r.hiddenEl)}
              </>
            );
          })()}
          {config.showPositionNumbers &&
            facadeBuilt.callouts.map((c) => {
              const shelfW = Math.abs(c.shelfEndX - c.elbowX);
              const hitX = Math.min(c.elbowX, c.shelfEndX) - 1;
              return (
                <g
                  key={`f-call-${c.row.position}`}
                  className={onStartDragContourCallout ? 'cursor-grab active:cursor-grabbing' : undefined}
                  onPointerDown={(e) => {
                    if (!onStartDragContourCallout || e.button !== 0 || e.altKey || e.shiftKey || !facadeBuilt.rect) return;
                    e.stopPropagation();
                    onStartDragContourCallout(c.contourKey, facadeBuilt.rect, e);
                  }}
                >
                  <PlanarTargetSquareSvg
                    cx={c.anchor.sx}
                    cy={c.anchor.sy}
                    axes={c.planeAxes}
                    color="#1d4ed8"
                    isOccluded={c.isOccluded}
                  />
                  <line
                    x1={c.anchor.sx}
                    y1={c.anchor.sy}
                    x2={c.elbowX}
                    y2={c.elbowY}
                    stroke="#1d4ed8"
                    strokeWidth={thinMm * 1.1}
                  />
                  <line
                    x1={c.elbowX}
                    y1={c.elbowY}
                    x2={c.shelfEndX}
                    y2={c.elbowY}
                    stroke="#1d4ed8"
                    strokeWidth={thinMm * 1.1}
                  />
                  <rect
                    x={hitX}
                    y={c.elbowY - calloutFontMm - 1.5}
                    width={shelfW + 2}
                    height={calloutFontMm + 3}
                    fill="transparent"
                  />
                  <text
                    x={(c.elbowX + c.shelfEndX) * 0.5}
                    y={c.elbowY - 0.8}
                    textAnchor="middle"
                    fontSize={calloutFontMm}
                    fontFamily="serif"
                    fontStyle="italic"
                    fontWeight={700}
                    fill="#1d4ed8"
                  >
                    {c.row.position}
                  </text>
                </g>
              );
            })}
        </g>
      )}

      {/* Carcass Isometric Wireframe (Right by default, back-to-front sorted, independently draggable!) */}
      {showCarcass && (
        <g
          className={onStartDragViewPart ? 'cursor-move' : undefined}
          onPointerDown={(e) => {
            if (!onStartDragViewPart || e.button !== 0 || e.altKey || e.shiftKey) return;
            e.stopPropagation();
            onStartDragViewPart('carcass', e);
          }}
        >
          {(config.showCalloutBounds || activeContourDragKey?.startsWith('carcass_')) &&
            carcassBuilt.rect && (
              <rect
                x={carcassBuilt.rect.x}
                y={carcassBuilt.rect.y}
                width={carcassBuilt.rect.w}
                height={carcassBuilt.rect.h}
                fill="none"
                stroke="#16a34a"
                strokeWidth={thinMm}
                strokeDasharray="1.8 1.2"
                opacity={0.75}
              />
            )}
          {(() => {
            const carcBoxes = sortBoxesBackToFront(
              spec.carcassRows.flatMap((row) =>
                row.localBoxes.map((box, bi) => ({
                  ...box,
                  key: `carc-box-${row.position}-${bi}`,
                })),
              ),
            );
            const rendered = carcBoxes.map((box) =>
              renderWireframeBoxSvg(
                box.key,
                { ...box, cy: box.cy - localMidY },
                carcassCx,
                carcassCy,
                modScale,
                axonMode,
                mainMm,
                thinMm,
                bodyMatColor,
                '#0f172a',
              ),
            );
            return (
              <>
                {rendered.map((r) => r.el)}
                {axonMode === 'hidden-thin' && rendered.map((r) => r.hiddenEl)}
              </>
            );
          })()}
          {config.showPositionNumbers &&
            carcassBuilt.callouts.map((c) => {
              const shelfW = Math.abs(c.shelfEndX - c.elbowX);
              const hitX = Math.min(c.elbowX, c.shelfEndX) - 1;
              return (
                <g
                  key={`c-call-${c.row.position}`}
                  className={onStartDragContourCallout ? 'cursor-grab active:cursor-grabbing' : undefined}
                  onPointerDown={(e) => {
                    if (!onStartDragContourCallout || e.button !== 0 || e.altKey || e.shiftKey || !carcassBuilt.rect) return;
                    e.stopPropagation();
                    onStartDragContourCallout(c.contourKey, carcassBuilt.rect, e);
                  }}
                >
                  <PlanarTargetSquareSvg
                    cx={c.anchor.sx}
                    cy={c.anchor.sy}
                    axes={c.planeAxes}
                    color="#1d4ed8"
                    isOccluded={c.isOccluded}
                  />
                  <line
                    x1={c.anchor.sx}
                    y1={c.anchor.sy}
                    x2={c.elbowX}
                    y2={c.elbowY}
                    stroke="#1d4ed8"
                    strokeWidth={thinMm * 1.1}
                  />
                  <line
                    x1={c.elbowX}
                    y1={c.elbowY}
                    x2={c.shelfEndX}
                    y2={c.elbowY}
                    stroke="#1d4ed8"
                    strokeWidth={thinMm * 1.1}
                  />
                  <rect
                    x={hitX}
                    y={c.elbowY - calloutFontMm - 1.5}
                    width={shelfW + 2}
                    height={calloutFontMm + 3}
                    fill="transparent"
                  />
                  <text
                    x={(c.elbowX + c.shelfEndX) * 0.5}
                    y={c.elbowY - 0.8}
                    textAnchor="middle"
                    fontSize={calloutFontMm}
                    fontFamily="serif"
                    fontStyle="italic"
                    fontWeight={700}
                    fill="#1d4ed8"
                  >
                    {c.row.position}
                  </text>
                </g>
              );
            })}
        </g>
      )}

      {/* Focus Snap Indicators while picking node focus on Carcass */}
      {isPickingNodeFocus && focusSnapPointsRef && (
        <g>
          {focusSnapPointsRef.current.slice(0, 80).map((sp, i) => (
            <circle
              key={`fsp-${i}`}
              cx={sp.sx}
              cy={sp.sy}
              r={0.6}
              fill={sp.kind === 'corner' ? '#0284c7' : '#10b981'}
              fillOpacity={0.5}
            />
          ))}
          {hoverFocusSnap && (
            <g>
              <circle
                cx={hoverFocusSnap.sx}
                cy={hoverFocusSnap.sy}
                r={2.1}
                fill="none"
                stroke="#ea580c"
                strokeWidth={thinMm * 2}
              />
              <circle cx={hoverFocusSnap.sx} cy={hoverFocusSnap.sy} r={0.65} fill="#ea580c" />
            </g>
          )}
        </g>
      )}

      {/* Magnified Local Cutaway Detail View ("Выносной элемент А") */}
      {showDetail && (
        <g>
          <g
            className={onStartDragFocus ? 'cursor-move' : undefined}
            onPointerDown={(e) => {
              if (!onStartDragFocus || e.button !== 0 || e.altKey || e.shiftKey) return;
              e.stopPropagation();
              onStartDragFocus(e);
            }}
          >
            <circle
              cx={focusOnCarcass.sx}
              cy={focusOnCarcass.sy}
              r={focusCircleR}
              fill="rgba(2, 132, 199, 0.08)"
              stroke="#0284c7"
              strokeWidth={thinMm * 1.8}
              strokeDasharray="1.4 0.9"
            />
            <circle cx={focusOnCarcass.sx} cy={focusOnCarcass.sy} r={0.65} fill="#0284c7" />
            <text
              x={focusOnCarcass.sx + focusCircleR + 1}
              y={focusOnCarcass.sy - focusCircleR * 0.5}
              fontSize={2.6}
              fontWeight={700}
              fill="#0284c7"
            >
              А
            </text>
          </g>

          {leaderLen > focusCircleR + detailPaperR && (
            <line
              x1={leaderStartX}
              y1={leaderStartY}
              x2={leaderEndX}
              y2={leaderEndY}
              stroke="#0f172a"
              strokeWidth={thinMm * 1.4}
            />
          )}

          <g
            className={onStartDragInset ? 'cursor-move' : undefined}
            onPointerDown={(e) => {
              if (!onStartDragInset || e.button !== 0 || e.altKey || e.shiftKey) return;
              e.stopPropagation();
              onStartDragInset(e, { x: detailCenterX, y: detailCenterY });
            }}
          >
            <circle
              cx={detailCenterX}
              cy={detailCenterY}
              r={detailPaperR}
              fill="#ffffff"
              stroke="#0f172a"
              strokeWidth={mainMm * 1.1}
            />
            <g clipPath={`url(#${detailClipId})`} className="pointer-events-none">
              {(() => {
                const detBoxes = sortBoxesBackToFront(allLocalBoxes);
                const detRadius = detailDiameterMm * 0.5;
                // Choose a camera-facing section plane passing through focusLocal that slices real parts
                const cutPlaneLocal: PlaneMm = (() => {
                  if (resolvedSection?.enabled && resolvedSection.mode === 'plane') {
                    const pl = getEffectiveSectionPlane(resolvedSection);
                    const rad = (-mod.rotationY * Math.PI) / 180;
                    const cos = Math.cos(rad);
                    const sin = Math.sin(rad);
                    const dx = pl.px - mod.x;
                    const dy = pl.py - mod.y;
                    const dz = pl.pz - mod.z;
                    return {
                      nx: pl.nx * cos + pl.nz * sin,
                      ny: pl.ny,
                      nz: -pl.nx * sin + pl.nz * cos,
                      px: dx * cos + dz * sin,
                      py: dy,
                      pz: -dx * sin + dz * cos,
                    };
                  }
                  const candidates: PlaneMm[] = [
                    { nx: 0, ny: -1, nz: 0, px: focusLocal.x, py: focusLocal.y, pz: focusLocal.z },
                    { nx: 0, ny: 0, nz: -1, px: focusLocal.x, py: focusLocal.y, pz: focusLocal.z },
                    { nx: -1, ny: 0, nz: 0, px: focusLocal.x, py: focusLocal.y, pz: focusLocal.z },
                  ];
                  let best = candidates[0];
                  let bestScore = -1;
                  for (const cand of candidates) {
                    let score = 0;
                    for (const b of detBoxes) {
                      const near =
                        Math.abs(b.cx - focusLocal.x) <= b.w * 0.5 + detRadius &&
                        Math.abs(b.cy - focusLocal.y) <= b.h * 0.5 + detRadius &&
                        Math.abs(b.cz - focusLocal.z) <= b.d * 0.5 + detRadius;
                      if (near && isBoxClippedByPlane(b, cand) === 'cut') {
                        score += b.frontProfileId ? 2 : 1;
                      }
                    }
                    if (score > bestScore) {
                      bestScore = score;
                      best = cand;
                    }
                  }
                  return best;
                })();

                const cutPlanePt: Vec3Mm = {
                  x: cutPlaneLocal.px - focusLocal.x,
                  y: cutPlaneLocal.py - focusLocal.y,
                  z: cutPlaneLocal.pz - focusLocal.z,
                };
                const cutPlaneNorm: Vec3Mm = {
                  x: cutPlaneLocal.nx,
                  y: cutPlaneLocal.ny,
                  z: cutPlaneLocal.nz,
                };

                return detBoxes.map((b, bi) => {
                  const relBox: StructuralBox = {
                    cx: b.cx - focusLocal.x,
                    cy: b.cy - focusLocal.y,
                    cz: b.cz - focusLocal.z,
                    w: b.w,
                    h: b.h,
                    d: b.d,
                    rotY: b.rotY ?? 0,
                    role: b.role,
                    frontProfileId: b.frontProfileId,
                  };
                  const relPlane: PlaneMm = {
                    ...cutPlaneLocal,
                    px: cutPlanePt.x,
                    py: cutPlanePt.y,
                    pz: cutPlanePt.z,
                  };
                  const clipStatus = isBoxClippedByPlane(relBox, relPlane);
                  if (clipStatus === 'clipped') return null;

                  if (clipStatus === 'kept') {
                    const wire = renderWireframeBoxSvg(
                      `det-iso-${bi}`,
                      relBox,
                      detailCenterX,
                      detailCenterY,
                      detailScale,
                      axonMode,
                      mainMm,
                      thinMm,
                      b.fill,
                      '#0f172a',
                    );
                    return (
                      <React.Fragment key={`det-kept-${bi}`}>
                        {wire.el}
                        {axonMode === 'hidden-thin' && wire.hiddenEl}
                      </React.Fragment>
                    );
                  }

                  // Box is cut by section plane: render clipped visible faces in material fill + ONLY cut cap in GOST hatch!
                  const visFaces = getBoxVisibleFaces(relBox);
                  const capPoly = computeMilledBoxPlaneIntersection(relBox, relPlane);
                  const feats = relBox.frontProfileId
                    ? getMilledFacadeFeatureLines(relBox)
                    : { ringLoops: [], miterSegments: [] };

                  return (
                    <g key={`det-cut-${bi}`}>
                      {visFaces.map((fc) => {
                        const clippedPts = clipPolygonByHalfSpace(fc.pts, cutPlanePt, cutPlaneNorm);
                        if (clippedPts.length < 3) return null;
                        const fillCol =
                          axonMode === 'textured-lines' || axonMode === 'textured-translucent'
                            ? b.fill
                            : fc.key === 'right'
                              ? '#f1f5f9'
                              : '#ffffff';
                        return (
                          <polygon
                            key={`det-fc-${bi}-${fc.key}`}
                            points={clippedPts
                              .map((p) => {
                                const sp = isoProj(p, detailCenterX, detailCenterY, detailScale);
                                return `${sp.sx},${sp.sy}`;
                              })
                              .join(' ')}
                            fill={fillCol}
                            fillOpacity={axonMode === 'textured-translucent' ? 0.44 : 0.98}
                            stroke="#0f172a"
                            strokeWidth={mainMm * 0.85}
                            strokeLinejoin="round"
                          />
                        );
                      })}
                      {feats.ringLoops.map((loop, li) =>
                        loop.map((ptA, pi) => {
                          const ptB = loop[(pi + 1) % loop.length];
                          const seg = clipSegmentByHalfSpace(ptA, ptB, cutPlanePt, cutPlaneNorm);
                          if (!seg) return null;
                          const s0 = isoProj(seg[0], detailCenterX, detailCenterY, detailScale);
                          const s1 = isoProj(seg[1], detailCenterX, detailCenterY, detailScale);
                          return (
                            <line
                              key={`det-fr-${bi}-${li}-${pi}`}
                              x1={s0.sx}
                              y1={s0.sy}
                              x2={s1.sx}
                              y2={s1.sy}
                              stroke="#0f172a"
                              strokeWidth={thinMm * 1.1}
                            />
                          );
                        }),
                      )}
                      {feats.miterSegments.map(([ptA, ptB], mi) => {
                        const seg = clipSegmentByHalfSpace(ptA, ptB, cutPlanePt, cutPlaneNorm);
                        if (!seg) return null;
                        const s0 = isoProj(seg[0], detailCenterX, detailCenterY, detailScale);
                        const s1 = isoProj(seg[1], detailCenterX, detailCenterY, detailScale);
                        return (
                          <line
                            key={`det-fm-${bi}-${mi}`}
                            x1={s0.sx}
                            y1={s0.sy}
                            x2={s1.sx}
                            y2={s1.sy}
                            stroke="#0f172a"
                            strokeWidth={thinMm * 0.95}
                          />
                        );
                      })}
                      {capPoly.length >= 3 && (
                        <polygon
                          points={capPoly
                            .map((p) => {
                              const sp = isoProj(p, detailCenterX, detailCenterY, detailScale);
                              return `${sp.sx},${sp.sy}`;
                            })
                            .join(' ')}
                          fill="url(#gost-hatch)"
                          stroke="#0f172a"
                          strokeWidth={mainMm * 0.98}
                          strokeLinejoin="round"
                        />
                      )}
                    </g>
                  );
                });
              })()}
              <line
                x1={detailCenterX - detailPaperR}
                y1={detailCenterY}
                x2={detailCenterX + detailPaperR}
                y2={detailCenterY}
                stroke="#64748b"
                strokeWidth={thinMm}
                strokeDasharray="2 1 0.5 1"
                opacity={0.45}
              />
              {!config.hideAllDims &&
                spec.carcassRows[0] &&
                (() => {
                  const b = spec.carcassRows[0].localBoxes[0];
                  if (!b) return null;
                  const p1 = isoProj(
                    { x: b.cx - focusLocal.x - b.w * 0.5, y: b.cy - focusLocal.y - b.h * 0.5, z: b.cz - focusLocal.z + b.d * 0.5 },
                    detailCenterX,
                    detailCenterY,
                    detailScale,
                  );
                  const p2 = isoProj(
                    { x: b.cx - focusLocal.x + b.w * 0.5, y: b.cy - focusLocal.y - b.h * 0.5, z: b.cz - focusLocal.z + b.d * 0.5 },
                    detailCenterX,
                    detailCenterY,
                    detailScale,
                  );
                  return (
                    <GostLinearDimSvg
                      x1={p1.sx}
                      y1={p1.sy}
                      x2={p2.sx}
                      y2={p2.sy}
                      text={`${mod.thickness || 16}`}
                      offsetMm={3.2}
                      color={lineSettings.dimColor}
                      thinStrokeMm={thinMm}
                      fontSizeMm={lineSettings.textFontSizeMm}
                      fontItalic={lineSettings.textItalic}
                      arrowLenMm={lineSettings.arrowLenMm}
                      endStyle={lineSettings.dimEndStyle}
                    />
                  );
                })()}
            </g>
            <text
              x={detailCenterX}
              y={detailCenterY - detailPaperR - 1.6}
              textAnchor="middle"
              fontSize={2.5}
              fontFamily="serif"
              fontStyle="italic"
              fontWeight={700}
              fill="#0f172a"
            >
              А ({detailScaleLabel} · Ø{Math.round(detailDiameterMm)})
            </text>
          </g>
        </g>
      )}

      {/* Compact Assembly Stamp Top-Right */}
      <GostAssemblyStampSvg
        x={stampX}
        y={stampY}
        w={stampW}
        h={stampH}
        code={roomCode}
        corpusLabel={`Корпус ${spec.moduleIndex}`}
        moduleName={mod.name}
        author={config.stamp.author}
      />

      {carcassTable.el}
      {facadeTable.el}
      {hwTable}
    </g>
  );
};
