import React from 'react';
import { MATERIAL_MAP } from '../../data/materials';
import {
  AxonDisplayMode,
  CustomDimension,
  DrawingConfig,
  DrawingDimension,
  DrawingDimPoint,
  DrawingDocType,
  DrawingLineSettings,
  RoomConfig,
  RoomFeature,
  RoomPoint,
  SceneModule,
  SectionConfig,
  SheetNodeState,
} from '../../types/furniture';
import { ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import { WallSegment } from '../../utils/roomGeometry';
import {
  clipPolygonByHalfSpace,
  computeBoxPlaneIntersection,
  getEffectiveSectionPlane,
  getModuleStructuralBoxes,
  isBoxClippedByPlane,
  isBoxIntersectingLocalCut,
  isPointInsideLocalCut,
  StructuralBox,
  Vec3Mm,
} from '../../utils/sectionMath';
import { getModuleBounds } from '../../utils/snapEngine';
import {
  GostCalloutSvg,
  GostLinearDimSvg,
  GostUserDimensionSvg,
} from '../GostSvgPrimitives';
import { PartHitBox } from './AssemblySheetContent';
import {
  DimSlideDragState,
  DraggingInsetState,
  DraggingViewState,
  DrawingToolMode,
  DrawingViewKey,
  RoomBoundsMm,
  VIEW_LABELS,
} from './drawingSheetTypes';

export interface AgreementViewProjector {
  box: { x: number; y: number; w: number; h: number };
  project: (p: { x: number; y: number; z: number }) => { sx: number; sy: number };
  viewScale: number;
}

interface AgreementViewRendererProps {
  view: DrawingViewKey;
  proj: AgreementViewProjector;
  bounds: RoomBoundsMm;
  poly: RoomPoint[];
  walls: WallSegment[];
  room: RoomConfig;
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
  config: DrawingConfig;
  lineSettings: DrawingLineSettings;
  scaleFactor: number;
  thinMm: number;
  mainMm: number;
  axonMode: AxonDisplayMode;
  docType: DrawingDocType;
  selectedModId: string | null;
  selectedDimId: string | null;
  activeTool: DrawingToolMode;
  spacePressed: boolean;
  resolvedSection: SectionConfig | null;
  activeNodeState: SheetNodeState;
  moduleSpecs: ModuleAssemblySpec[];
  partHitBoxesRef: React.MutableRefObject<PartHitBox[]>;
  getDimSlideNormal: (dim: DrawingDimension) => { ux: number; uy: number };
  clientToPaperCoords: (clientX: number, clientY: number) => { sx: number; sy: number } | null;
  onSelectModId: (id: string | null) => void;
  onSetDraggingView: (state: DraggingViewState) => void;
  onSetDraggingInset: (state: DraggingInsetState) => void;
  onSetSelectedDimId: (id: string | null) => void;
  onSetDimSlideDrag: (state: DimSlideDragState) => void;
  onDeleteCustomDimension: (id: string) => void;
}

export const AgreementViewRenderer: React.FC<AgreementViewRendererProps> = ({
  view,
  proj,
  bounds,
  poly,
  walls,
  room,
  modules,
  roomFeatures,
  customDimensions,
  config,
  lineSettings,
  scaleFactor,
  thinMm,
  mainMm,
  axonMode,
  docType,
  selectedModId,
  selectedDimId,
  activeTool,
  spacePressed,
  resolvedSection,
  activeNodeState,
  moduleSpecs,
  partHitBoxesRef,
  getDimSlideNormal,
  clientToPaperCoords,
  onSelectModId,
  onSetDraggingView,
  onSetDraggingInset,
  onSetSelectedDimId,
  onSetDimSlideDrag,
  onDeleteCustomDimension,
}) => {
  const { box, project } = proj;

  const showLocalDetailInset =
    activeNodeState.enabled && resolvedSection?.enabled && resolvedSection.mode === 'local';

  const isoTextured = axonMode === 'textured-lines' || axonMode === 'textured-translucent';
  const isoTranslucent = axonMode === 'textured-translucent';
  const isoHiddenThin = axonMode === 'hidden-thin' || axonMode === 'textured-translucent';

  return (
    <g>
      {/* Draggable entire view background */}
      <rect
        x={box.x + 1.5}
        y={box.y + 1.5}
        width={Math.max(10, box.w - 3)}
        height={Math.max(10, box.h - 3)}
        fill={config.showGrid ? '#fdfcfb' : '#ffffff'}
        stroke="#cbd5e1"
        strokeWidth={thinMm * 1.2}
        strokeDasharray="1.5 1.5"
        className={activeTool === 'select' ? 'cursor-move' : undefined}
        onPointerDown={(e) => {
          if (activeTool !== 'select' || e.button !== 0 || e.altKey || e.shiftKey || spacePressed) return;
          e.stopPropagation();
          const off = config.viewOffsets[view] ?? { dx: 0, dy: 0 };
          onSetDraggingView({
            view,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origDx: off.dx,
            origDy: off.dy,
          });
        }}
      />

      {/* Draggable View Title */}
      <g
        className={activeTool === 'select' ? 'cursor-move' : undefined}
        onPointerDown={(e) => {
          if (activeTool !== 'select' || e.button !== 0 || e.altKey || e.shiftKey || spacePressed) return;
          e.stopPropagation();
          const off = config.viewOffsets[view] ?? { dx: 0, dy: 0 };
          onSetDraggingView({
            view,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origDx: off.dx,
            origDy: off.dy,
          });
        }}
      >
        {(() => {
          const badgeW = Math.min(44, Math.max(20, box.w - 5));
          return (
            <>
              <rect
                x={box.x + 2.5}
                y={box.y + 2.5}
                width={badgeW}
                height={5}
                rx={0.7}
                fill="#f1f5f9"
                stroke="#cbd5e1"
                strokeWidth={thinMm}
              />
              <text x={box.x + 4.2} y={box.y + 5.8} fill="#0f172a" fontSize={badgeW < 34 ? 2.15 : 2.6} fontWeight={700}>
                {VIEW_LABELS[view]}
              </text>
            </>
          );
        })()}
      </g>

      {/* Room Geometry */}
      {view === 'top' && (
        <g className="pointer-events-none">
          <polygon
            points={poly
              .map((p) => {
                const pt = project({ x: p.x, y: 0, z: p.z });
                return `${pt.sx},${pt.sy}`;
              })
              .join(' ')}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={mainMm * 1.4}
            strokeLinejoin="round"
          />
          {!config.hideAllDims &&
            config.showOverallDims &&
            walls.map((w) => {
              const a = project({ x: w.x1, y: 0, z: w.z1 });
              const b = project({ x: w.x2, y: 0, z: w.z2 });
              return (
                <GostLinearDimSvg
                  key={`wall-dim-${w.index}`}
                  x1={a.sx}
                  y1={a.sy}
                  x2={b.sx}
                  y2={b.sy}
                  text={`${w.lengthMm}`}
                  offsetMm={-6}
                  color={lineSettings.dimColor}
                  thinStrokeMm={thinMm}
                  fontSizeMm={lineSettings.textFontSizeMm}
                  fontItalic={lineSettings.textItalic}
                  arrowLenMm={lineSettings.arrowLenMm}
                />
              );
            })}
        </g>
      )}

      {(view === 'front' || view === 'right') &&
        (() => {
          const p0 =
            view === 'front'
              ? project({ x: bounds.minX, y: 0, z: bounds.minZ })
              : project({ x: bounds.maxX, y: 0, z: bounds.maxZ });
          const p1 =
            view === 'front'
              ? project({ x: bounds.maxX, y: room.height, z: bounds.minZ })
              : project({ x: bounds.maxX, y: room.height, z: bounds.minZ });
          const rx = Math.min(p0.sx, p1.sx);
          const ry = Math.min(p0.sy, p1.sy);
          const rw = Math.abs(p1.sx - p0.sx);
          const rh = Math.abs(p1.sy - p0.sy);
          return (
            <g className="pointer-events-none">
              <rect
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                fill="#ffffff"
                stroke="#334155"
                strokeWidth={mainMm}
              />
              {!config.hideAllDims && config.showOverallDims && (
                <>
                  <GostLinearDimSvg
                    x1={rx}
                    y1={ry + rh}
                    x2={rx + rw}
                    y2={ry + rh}
                    text={`${view === 'front' ? bounds.width : bounds.depth}`}
                    offsetMm={6.5}
                    color={lineSettings.dimColor}
                    thinStrokeMm={thinMm}
                    fontSizeMm={lineSettings.textFontSizeMm}
                    fontItalic={lineSettings.textItalic}
                    arrowLenMm={lineSettings.arrowLenMm}
                  />
                  <GostLinearDimSvg
                    x1={rx}
                    y1={ry + rh}
                    x2={rx}
                    y2={ry}
                    text={`${room.height}`}
                    offsetMm={-7.5}
                    color={lineSettings.dimColor}
                    thinStrokeMm={thinMm}
                    fontSizeMm={lineSettings.textFontSizeMm}
                    fontItalic={lineSettings.textItalic}
                    arrowLenMm={lineSettings.arrowLenMm}
                  />
                </>
              )}
            </g>
          );
        })()}

      {view === 'iso' && (
        <g className="pointer-events-none">
          <polygon
            points={poly
              .map((p) => {
                const pt = project({ x: p.x, y: 0, z: p.z });
                return `${pt.sx},${pt.sy}`;
              })
              .join(' ')}
            fill="#f8fafc"
            stroke="#64748b"
            strokeWidth={thinMm * 1.4}
          />
          {walls.map((w) => {
            const b1 = project({ x: w.x1, y: 0, z: w.z1 });
            const b2 = project({ x: w.x2, y: 0, z: w.z2 });
            const t1 = project({ x: w.x1, y: room.height, z: w.z1 });
            const t2 = project({ x: w.x2, y: room.height, z: w.z2 });
            return (
              <g key={`iso-wall-${w.index}`} opacity={0.45}>
                <line x1={b1.sx} y1={b1.sy} x2={t1.sx} y2={t1.sy} stroke="#94a3b8" strokeWidth={thinMm} />
                <line x1={t1.sx} y1={t1.sy} x2={t2.sx} y2={t2.sy} stroke="#94a3b8" strokeWidth={thinMm} />
                <line x1={b1.sx} y1={b1.sy} x2={b2.sx} y2={b2.sy} stroke="#64748b" strokeWidth={thinMm * 1.2} />
              </g>
            );
          })}
        </g>
      )}

      {/* Room Features */}
      {roomFeatures
        .filter((f) => f.visible)
        .map((f) => {
          const c = project({ x: f.x, y: f.y + f.h * 0.5, z: f.z });
          if (view === 'top') {
            const wP = f.w * scaleFactor;
            const dP = Math.max(1.5, f.d * scaleFactor);
            return (
              <g key={`rf-${f.id}`} transform={`translate(${c.sx}, ${c.sy}) rotate(${-f.rotationY})`}>
                <rect
                  x={-wP / 2}
                  y={-dP / 2}
                  width={wP}
                  height={dP}
                  fill={f.kind === 'window' ? '#bae6fd' : f.kind === 'door' ? '#fef3c7' : '#d1fae5'}
                  stroke="#047857"
                  strokeWidth={thinMm * 1.3}
                />
              </g>
            );
          }
          if (view === 'front' || view === 'right') {
            const span = view === 'front' ? f.w : f.d;
            const wP = Math.max(1.4, span * scaleFactor);
            const hP = Math.max(1.4, f.h * scaleFactor);
            return (
              <rect
                key={`rf-${f.id}`}
                x={c.sx - wP / 2}
                y={c.sy - hP / 2}
                width={wP}
                height={hP}
                fill={f.kind === 'window' ? '#e0f2fe' : '#ecfdf5'}
                fillOpacity={0.7}
                stroke="#059669"
                strokeWidth={thinMm * 1.2}
                strokeDasharray="1 0.8"
              />
            );
          }
          return null;
        })}

      {/* Furniture Modules (sorted back-to-front in isometric) */}
      {(view === 'iso'
        ? [...modules.filter((m) => m.visible)].sort(
            (a, b) => a.x + a.y + a.z - (b.x + b.y + b.z),
          )
        : modules.filter((m) => m.visible)
      ).map((m, mIdx) => {
        const isSel = m.id === selectedModId;
        const strokeColor = isSel ? '#2563eb' : '#0f172a';
        const fillColor = isSel ? '#dbeafe' : '#ffffff';
        const specMatch = moduleSpecs.find((s) => s.module.id === m.id);
        const firstMatName =
          specMatch?.facadeRows[0]?.materialName ||
          specMatch?.carcassRows[0]?.materialName ||
          MATERIAL_MAP[m.frontMaterialId]?.name ||
          'ЛДСП 16 мм';
        const bodyCol = MATERIAL_MAP[m.bodyMaterialId]?.color ?? '#f1e5d1';
        const frontCol = MATERIAL_MAP[m.frontMaterialId]?.color ?? '#e8edf2';
        const topCol = MATERIAL_MAP[m.topMaterialId]?.color ?? '#e2e8f0';

        const renderStructuralBox = (
          sb: StructuralBox,
          bIdx: number,
          dashedContour: boolean,
          hatchPoly: Array<{ x: number; y: number; z: number }> | null,
        ) => {
          const boxStroke = dashedContour ? '#475569' : strokeColor;
          const boxFill = dashedContour ? 'none' : fillColor;
          const dash = dashedContour ? '1.0 0.9' : undefined;
          const op = dashedContour ? 0.55 : 0.92;
          const hatchEl =
            hatchPoly && hatchPoly.length >= 3 ? (
              <polygon
                key={`hatch-${m.id}-${bIdx}`}
                points={hatchPoly
                  .map((hp) => {
                    const pt = project(hp);
                    return `${pt.sx},${pt.sy}`;
                  })
                  .join(' ')}
                fill="url(#gost-hatch)"
                stroke="#0f172a"
                strokeWidth={mainMm}
              />
            ) : null;

          if (view === 'top') {
            const c = project({ x: sb.cx, y: 0, z: sb.cz });
            const wP = Math.max(0.5, sb.w * scaleFactor);
            const dP = Math.max(0.5, sb.d * scaleFactor);
            return (
              <g key={`sb-top-${m.id}-${bIdx}`}>
                <g transform={`translate(${c.sx}, ${c.sy}) rotate(${-sb.rotY})`}>
                  <rect
                    x={-wP / 2}
                    y={-dP / 2}
                    width={wP}
                    height={dP}
                    fill={boxFill}
                    fillOpacity={op}
                    stroke={boxStroke}
                    strokeWidth={thinMm * 1.2}
                    strokeDasharray={dash}
                  />
                </g>
                {hatchEl}
              </g>
            );
          }
          if (view === 'front' || view === 'right') {
            const rad = (sb.rotY * Math.PI) / 180;
            const spanW =
              view === 'front'
                ? sb.w * Math.abs(Math.cos(rad)) + sb.d * Math.abs(Math.sin(rad))
                : sb.d * Math.abs(Math.cos(rad)) + sb.w * Math.abs(Math.sin(rad));
            const c = project({ x: sb.cx, y: sb.cy, z: sb.cz });
            const rw = Math.max(0.6, spanW * scaleFactor);
            const rh = Math.max(0.6, sb.h * scaleFactor);
            return (
              <g key={`sb-elev-${m.id}-${bIdx}`}>
                <rect
                  x={c.sx - rw / 2}
                  y={c.sy - rh / 2}
                  width={rw}
                  height={rh}
                  fill={boxFill}
                  fillOpacity={op}
                  stroke={boxStroke}
                  strokeWidth={thinMm * 1.15}
                  strokeDasharray={dash}
                />
                {hatchEl}
              </g>
            );
          }

          const rad = (sb.rotY * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const hx = sb.w * 0.5;
          const hy = sb.h * 0.5;
          const hz = sb.d * 0.5;
          const ptLocal = (lx: number, ly: number, lz: number) =>
            project({
              x: sb.cx + lx * cos + lz * sin,
              y: sb.cy + ly,
              z: sb.cz - lx * sin + lz * cos,
            });
          const c0 = ptLocal(-hx, -hy, -hz);
          const c1 = ptLocal(hx, -hy, -hz);
          const c2 = ptLocal(hx, -hy, hz);
          const c3 = ptLocal(-hx, -hy, hz);
          const c4 = ptLocal(-hx, hy, -hz);
          const c5 = ptLocal(hx, hy, -hz);
          const c6 = ptLocal(hx, hy, hz);
          const c7 = ptLocal(-hx, hy, hz);
          const isoOp = dashedContour ? 0.35 : isoTranslucent ? 0.42 : 0.98;
          return (
            <g key={`sb-iso-${m.id}-${bIdx}`}>
              {isoTranslucent && isoHiddenThin && !dashedContour && (
                <g opacity={0.55}>
                  <line x1={c0.sx} y1={c0.sy} x2={c1.sx} y2={c1.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                  <line x1={c0.sx} y1={c0.sy} x2={c3.sx} y2={c3.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                  <line x1={c0.sx} y1={c0.sy} x2={c4.sx} y2={c4.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                </g>
              )}
              <polygon
                points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                fill={dashedContour ? 'none' : isSel ? '#dbeafe' : isoTextured ? topCol : '#f8fafc'}
                fillOpacity={isoOp}
                stroke={boxStroke}
                strokeWidth={thinMm * 1.1}
                strokeDasharray={dash}
              />
              <polygon
                points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                fill={dashedContour ? 'none' : isSel ? '#eff6ff' : isoTextured ? frontCol : '#ffffff'}
                fillOpacity={isoOp}
                stroke={boxStroke}
                strokeWidth={thinMm * 1.1}
                strokeDasharray={dash}
              />
              <polygon
                points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
                fill={dashedContour ? 'none' : isSel ? '#bfdbfe' : isoTextured ? bodyCol : '#e2e8f0'}
                fillOpacity={isoOp}
                stroke={boxStroke}
                strokeWidth={thinMm * 1.1}
                strokeDasharray={dash}
              />
              {!isoTranslucent && isoHiddenThin && !dashedContour && (
                <g opacity={0.34} className="pointer-events-none">
                  <line x1={c0.sx} y1={c0.sy} x2={c1.sx} y2={c1.sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                  <line x1={c0.sx} y1={c0.sy} x2={c3.sx} y2={c3.sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                  <line x1={c0.sx} y1={c0.sy} x2={c4.sx} y2={c4.sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                </g>
              )}
              {hatchEl}
            </g>
          );
        };

        const mb = getModuleBounds(m);
        const mbPts = [
          project({ x: mb.minX, y: mb.minY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.minY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.minY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.minY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.maxY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.maxY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.maxY, z: mb.maxZ }),
        ];
        const hbMinX = Math.min(...mbPts.map((pt) => pt.sx));
        const hbMaxX = Math.max(...mbPts.map((pt) => pt.sx));
        const hbMinY = Math.min(...mbPts.map((pt) => pt.sy));
        const hbMaxY = Math.max(...mbPts.map((pt) => pt.sy));
        partHitBoxesRef.current.push({
          id: `agr-${view}-${m.id}`,
          sx: hbMinX,
          sy: hbMinY,
          sw: Math.max(2, hbMaxX - hbMinX),
          sh: Math.max(2, hbMaxY - hbMinY),
          view,
          partPosition: `${mIdx + 1}`,
          partName: m.name,
          materialName: firstMatName,
          planeAxes:
            view === 'iso'
              ? { ux: 0.8660254, uy: 0.5, vx: 0, vy: -1 }
              : { ux: 1, uy: 0, vx: 0, vy: 1 },
          isOccluded: false,
        });

        if (resolvedSection?.enabled) {
          const rawBoxes = getModuleStructuralBoxes(m);
          const sBoxes =
            view === 'iso'
              ? [...rawBoxes].sort((a, b) => a.cx + a.cy + a.cz - (b.cx + b.cy + b.cz))
              : rawBoxes;
          const plane =
            resolvedSection.mode === 'plane' ? getEffectiveSectionPlane(resolvedSection) : null;
          const centerM = project({ x: m.x, y: m.y + m.h * 0.5, z: m.z });

          return (
            <g
              key={`mod-sec-${view}-${m.id}`}
              className={activeTool === 'select' ? 'cursor-pointer' : undefined}
              onPointerDown={(e) => {
                if (activeTool === 'select' && !e.altKey && !e.shiftKey && !spacePressed) e.stopPropagation();
              }}
              onClick={(e) => {
                if (activeTool !== 'select' || e.altKey || e.shiftKey || spacePressed) return;
                e.stopPropagation();
                onSelectModId(m.id);
              }}
            >
              {sBoxes.map((sb, bIdx) => {
                if (plane) {
                  const status = isBoxClippedByPlane(sb, plane);
                  if (status === 'clipped') return null;
                  const hatchPoly =
                    status === 'cut' ? computeBoxPlaneIntersection(sb, plane) : null;
                  return renderStructuralBox(sb, bIdx, false, hatchPoly);
                }
                const inside = isPointInsideLocalCut(
                  { x: sb.cx, y: sb.cy, z: sb.cz },
                  resolvedSection,
                );
                const touchesCut = isBoxIntersectingLocalCut(sb, resolvedSection);
                let localHatchPoly: Vec3Mm[] | null = null;
                if (touchesCut) {
                  const lc = resolvedSection.localCenter;
                  const cutPlane =
                    view === 'top'
                      ? { nx: 0, ny: 1, nz: 0, px: lc.x, py: lc.y, pz: lc.z }
                      : view === 'right'
                        ? { nx: 1, ny: 0, nz: 0, px: lc.x, py: lc.y, pz: lc.z }
                        : { nx: 0, ny: 0, nz: 1, px: lc.x, py: lc.y, pz: lc.z };
                  let clippedPoly = computeBoxPlaneIntersection(sb, cutPlane);
                  if (clippedPoly.length >= 3) {
                    const r = resolvedSection.localDiameterMm * 0.5;
                    const planes: Array<[Vec3Mm, Vec3Mm]> = [
                      [{ x: lc.x - r, y: lc.y, z: lc.z }, { x: 1, y: 0, z: 0 }],
                      [{ x: lc.x + r, y: lc.y, z: lc.z }, { x: -1, y: 0, z: 0 }],
                      [{ x: lc.x, y: lc.y - r, z: lc.z }, { x: 0, y: 1, z: 0 }],
                      [{ x: lc.x, y: lc.y + r, z: lc.z }, { x: 0, y: -1, z: 0 }],
                      [{ x: lc.x, y: lc.y, z: lc.z - r }, { x: 0, y: 0, z: 1 }],
                      [{ x: lc.x, y: lc.y, z: lc.z + r }, { x: 0, y: 0, z: -1 }],
                    ];
                    for (const [pt, norm] of planes) {
                      clippedPoly = clipPolygonByHalfSpace(clippedPoly, pt, norm);
                      if (clippedPoly.length < 3) break;
                    }
                    if (clippedPoly.length >= 3) localHatchPoly = clippedPoly;
                  }
                }
                if (inside && !resolvedSection.showContours && !localHatchPoly) return null;
                return renderStructuralBox(sb, bIdx, inside, localHatchPoly);
              })}
              {config.showPositionNumbers && (
                <text
                  x={centerM.sx}
                  y={centerM.sy + 0.8}
                  textAnchor="middle"
                  fill={strokeColor}
                  fontSize={2.3}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {mIdx + 1}
                </text>
              )}
            </g>
          );
        }

        if (view === 'top') {
          const center = project({ x: m.x, y: 0, z: m.z });
          const wP = m.w * scaleFactor;
          const dP = m.d * scaleFactor;
          return (
            <g
              key={`mod-top-${m.id}`}
              className={activeTool === 'select' ? 'cursor-pointer' : undefined}
              onPointerDown={(e) => {
                if (activeTool === 'select' && !e.altKey && !e.shiftKey && !spacePressed) e.stopPropagation();
              }}
              onClick={(e) => {
                if (activeTool !== 'select' || e.altKey || e.shiftKey || spacePressed) return;
                e.stopPropagation();
                onSelectModId(m.id);
              }}
            >
              <g transform={`translate(${center.sx}, ${center.sy}) rotate(${-m.rotationY})`}>
                <rect
                  x={-wP / 2}
                  y={-dP / 2}
                  width={wP}
                  height={dP}
                  fill={fillColor}
                  fillOpacity={0.92}
                  stroke={strokeColor}
                  strokeWidth={isSel ? mainMm * 1.4 : mainMm * 0.9}
                />
                {config.showPositionNumbers && (
                  <text
                    x={0}
                    y={0.9}
                    textAnchor="middle"
                    fill={strokeColor}
                    fontSize={2.5}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {mIdx + 1}
                  </text>
                )}
              </g>
              {!config.hideAllDims && config.showModuleDims && (
                <GostLinearDimSvg
                  x1={center.sx - wP / 2}
                  y1={center.sy + dP / 2}
                  x2={center.sx + wP / 2}
                  y2={center.sy + dP / 2}
                  text={`${m.w}`}
                  offsetMm={3.4}
                  color={lineSettings.dimColor}
                  thinStrokeMm={thinMm}
                  fontSizeMm={lineSettings.textFontSizeMm}
                  fontItalic={lineSettings.textItalic}
                  arrowLenMm={lineSettings.arrowLenMm}
                />
              )}
            </g>
          );
        }

        if (view === 'front' || view === 'right') {
          const minPt = project({ x: mb.minX, y: mb.minY, z: mb.minZ });
          const maxPt = project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ });
          const rx = Math.min(minPt.sx, maxPt.sx);
          const ry = Math.min(minPt.sy, maxPt.sy);
          const rw = Math.max(1.2, Math.abs(maxPt.sx - minPt.sx));
          const rh = Math.max(1.2, Math.abs(maxPt.sy - minPt.sy));

          return (
            <g
              key={`mod-elev-${view}-${m.id}`}
              className={activeTool === 'select' ? 'cursor-pointer' : undefined}
              onPointerDown={(e) => {
                if (activeTool === 'select' && !e.altKey && !e.shiftKey && !spacePressed) e.stopPropagation();
              }}
              onClick={(e) => {
                if (activeTool !== 'select' || e.altKey || e.shiftKey || spacePressed) return;
                e.stopPropagation();
                onSelectModId(m.id);
              }}
            >
              <rect
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                fill={fillColor}
                fillOpacity={0.9}
                stroke={strokeColor}
                strokeWidth={isSel ? mainMm * 1.4 : mainMm * 0.9}
              />
              {view === 'front' && m.doorCount === 2 && (
                <line
                  x1={rx + rw / 2}
                  y1={ry}
                  x2={rx + rw / 2}
                  y2={ry + rh}
                  stroke={strokeColor}
                  strokeWidth={thinMm}
                />
              )}
              {view === 'front' &&
                m.drawerCount > 0 &&
                Array.from({ length: m.drawerCount - 1 }).map((_, idx) => {
                  const dy = ry + ((idx + 1) * rh) / m.drawerCount;
                  return (
                    <line
                      key={idx}
                      x1={rx}
                      y1={dy}
                      x2={rx + rw}
                      y2={dy}
                      stroke={strokeColor}
                      strokeWidth={thinMm}
                    />
                  );
                })}
              {config.showPositionNumbers && (
                <text
                  x={rx + rw / 2}
                  y={ry + rh / 2 + 1}
                  textAnchor="middle"
                  fill={strokeColor}
                  fontSize={2.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {mIdx + 1}
                </text>
              )}
              {!config.hideAllDims && config.showModuleDims && view === 'front' && (
                <GostLinearDimSvg
                  x1={rx}
                  y1={ry}
                  x2={rx + rw}
                  y2={ry}
                  text={`${m.w}`}
                  offsetMm={-3.2}
                  color={lineSettings.dimColor}
                  thinStrokeMm={thinMm}
                  fontSizeMm={lineSettings.textFontSizeMm}
                  fontItalic={lineSettings.textItalic}
                  arrowLenMm={lineSettings.arrowLenMm}
                />
              )}
            </g>
          );
        }

        // Iso View respecting AxonDisplayMode
        const corners = [
          project({ x: mb.minX, y: mb.minY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.minY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.minY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.minY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.maxY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.maxY, z: mb.minZ }),
          project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ }),
          project({ x: mb.minX, y: mb.maxY, z: mb.maxZ }),
        ];
        const centerIso = project({ x: m.x, y: m.y + m.h * 0.5, z: m.z });
        const isoFaceOp = isoTranslucent ? 0.44 : 0.98;

        return (
          <g
            key={`mod-iso-${m.id}`}
            className={activeTool === 'select' ? 'cursor-pointer' : undefined}
            onPointerDown={(e) => {
              if (activeTool === 'select' && !e.altKey && !e.shiftKey && !spacePressed) e.stopPropagation();
            }}
            onClick={(e) => {
              if (activeTool !== 'select' || e.altKey || e.shiftKey || spacePressed) return;
              e.stopPropagation();
              onSelectModId(m.id);
            }}
          >
            {isoTranslucent && isoHiddenThin && (
              <g opacity={0.55}>
                <line x1={corners[0].sx} y1={corners[0].sy} x2={corners[1].sx} y2={corners[1].sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                <line x1={corners[0].sx} y1={corners[0].sy} x2={corners[3].sx} y2={corners[3].sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                <line x1={corners[0].sx} y1={corners[0].sy} x2={corners[4].sx} y2={corners[4].sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
              </g>
            )}
            <polygon
              points={`${corners[4].sx},${corners[4].sy} ${corners[5].sx},${corners[5].sy} ${corners[6].sx},${corners[6].sy} ${corners[7].sx},${corners[7].sy}`}
              fill={isSel ? '#dbeafe' : isoTextured ? topCol : '#f8fafc'}
              fillOpacity={isoFaceOp}
              stroke={strokeColor}
              strokeWidth={isSel ? mainMm * 1.4 : mainMm * 0.85}
            />
            <polygon
              points={`${corners[3].sx},${corners[3].sy} ${corners[2].sx},${corners[2].sy} ${corners[6].sx},${corners[6].sy} ${corners[7].sx},${corners[7].sy}`}
              fill={isSel ? '#eff6ff' : isoTextured ? frontCol : '#ffffff'}
              fillOpacity={isoFaceOp}
              stroke={strokeColor}
              strokeWidth={isSel ? mainMm * 1.4 : mainMm * 0.85}
            />
            <polygon
              points={`${corners[2].sx},${corners[2].sy} ${corners[1].sx},${corners[1].sy} ${corners[5].sx},${corners[5].sy} ${corners[6].sx},${corners[6].sy}`}
              fill={isSel ? '#bfdbfe' : isoTextured ? bodyCol : '#e2e8f0'}
              fillOpacity={isoFaceOp}
              stroke={strokeColor}
              strokeWidth={isSel ? mainMm * 1.4 : mainMm * 0.85}
            />
            {!isoTranslucent && isoHiddenThin && (
              <g opacity={0.34} className="pointer-events-none">
                <line x1={corners[0].sx} y1={corners[0].sy} x2={corners[1].sx} y2={corners[1].sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                <line x1={corners[0].sx} y1={corners[0].sy} x2={corners[3].sx} y2={corners[3].sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
                <line x1={corners[0].sx} y1={corners[0].sy} x2={corners[4].sx} y2={corners[4].sy} stroke="#64748b" strokeWidth={thinMm * 0.72} strokeDasharray="1.1 0.8" />
              </g>
            )}
            {config.showPositionNumbers && (
              <text
                x={centerIso.sx}
                y={centerIso.sy + 0.8}
                textAnchor="middle"
                fill={strokeColor}
                fontSize={2.4}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
              >
                {mIdx + 1}
              </text>
            )}
          </g>
        );
      })}

      {/* Local Cutaway Contour Indicator */}
      {resolvedSection?.enabled &&
        resolvedSection.mode === 'local' &&
        (() => {
          const c = project(resolvedSection.localCenter);
          const rP = Math.max(3, resolvedSection.localDiameterMm * 0.5 * proj.viewScale);
          return (
            <g className="pointer-events-none">
              {resolvedSection.localShape === 'box' ? (
                <rect
                  x={c.sx - rP}
                  y={c.sy - rP}
                  width={rP * 2}
                  height={rP * 2}
                  fill="rgba(14, 165, 233, 0.06)"
                  stroke="#0284c7"
                  strokeWidth={thinMm * 1.3}
                  strokeDasharray="1.5 1.0"
                />
              ) : (
                <circle
                  cx={c.sx}
                  cy={c.sy}
                  r={rP}
                  fill="rgba(14, 165, 233, 0.06)"
                  stroke="#0284c7"
                  strokeWidth={thinMm * 1.3}
                  strokeDasharray="1.5 1.0"
                />
              )}
            </g>
          );
        })()}

      {/* Plane Section Trace А—А */}
      {resolvedSection?.enabled &&
        resolvedSection.mode === 'plane' &&
        (() => {
          const pl = getEffectiveSectionPlane(resolvedSection);
          if (view === 'top' && Math.abs(pl.ny) < 0.35) {
            const pA = project({ x: pl.px - pl.nz * 1800, y: 0, z: pl.pz + pl.nx * 1800 });
            const pB = project({ x: pl.px + pl.nz * 1800, y: 0, z: pl.pz - pl.nx * 1800 });
            return (
              <g className="pointer-events-none">
                <line
                  x1={pA.sx}
                  y1={pA.sy}
                  x2={pB.sx}
                  y2={pB.sy}
                  stroke="#0284c7"
                  strokeWidth={mainMm * 1.4}
                  strokeDasharray="3.2 1.2 0.8 1.2"
                />
                <text x={pA.sx + 1} y={pA.sy - 1} fontSize={2.6} fontWeight={700} fill="#0284c7">А</text>
                <text x={pB.sx + 1} y={pB.sy - 1} fontSize={2.6} fontWeight={700} fill="#0284c7">А</text>
              </g>
            );
          }
          return null;
        })()}

      {/* Optional Draggable Local Cutaway Inset on Agreement (projected identically to active view) */}
      {showLocalDetailInset &&
        resolvedSection &&
        view ===
          (config.enabledViews.includes('front')
            ? 'front'
            : config.enabledViews.includes('iso')
              ? 'iso'
              : config.enabledViews[0]) &&
        (() => {
          const c = project(resolvedSection.localCenter);
          const diaMm = activeNodeState.diameterMm || resolvedSection.localDiameterMm * 0.45;
          const rP = Math.max(3.5, diaMm * 0.5 * proj.viewScale);
          const insetR = 16;
          const insetCx = activeNodeState.insetPos?.x ?? box.x + box.w - insetR - 5;
          const insetCy = activeNodeState.insetPos?.y ?? box.y + insetR + 7;
          const dScale = (insetR * 1.65) / Math.max(80, diaMm);
          const clipId = `agr-det-${view}`;

          const projectInset = (p: Vec3Mm): { sx: number; sy: number } => {
            const dx = p.x - resolvedSection.localCenter.x;
            const dy = p.y - resolvedSection.localCenter.y;
            const dz = p.z - resolvedSection.localCenter.z;
            if (view === 'top') return { sx: insetCx + dx * dScale, sy: insetCy + dz * dScale };
            if (view === 'right') return { sx: insetCx - dz * dScale, sy: insetCy - dy * dScale };
            if (view === 'iso') {
              return {
                sx: insetCx + (dx - dz) * 0.8660254 * dScale,
                sy: insetCy + (dx + dz) * 0.5 * dScale - dy * dScale,
              };
            }
            return { sx: insetCx + dx * dScale, sy: insetCy - dy * dScale };
          };

          return (
            <g>
              <defs>
                <clipPath id={clipId}>
                  <circle cx={insetCx} cy={insetCy} r={insetR} />
                </clipPath>
              </defs>
              <circle
                cx={c.sx}
                cy={c.sy}
                r={rP}
                fill="none"
                stroke="#0284c7"
                strokeWidth={thinMm * 1.5}
                strokeDasharray="1.5 1.0"
              />
              <line
                x1={c.sx + rP}
                y1={c.sy}
                x2={insetCx - insetR}
                y2={insetCy}
                stroke="#0f172a"
                strokeWidth={thinMm * 1.2}
              />
              <g
                className={activeTool === 'select' ? 'cursor-move' : undefined}
                onPointerDown={(e) => {
                  if (activeTool !== 'select' || e.button !== 0 || e.altKey || e.shiftKey || spacePressed) return;
                  e.stopPropagation();
                  const pt = clientToPaperCoords(e.clientX, e.clientY);
                  if (pt) {
                    onSetDraggingInset({
                      startPaperX: pt.sx,
                      startPaperY: pt.sy,
                      origCenterX: insetCx,
                      origCenterY: insetCy,
                    });
                  }
                }}
              >
                <circle
                  cx={insetCx}
                  cy={insetCy}
                  r={insetR}
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth={mainMm}
                />
                <g clipPath={`url(#${clipId})`} className="pointer-events-none">
                  {modules
                    .filter((m) => m.visible)
                    .flatMap((m) => {
                      const raw = getModuleStructuralBoxes(m);
                      const sorted =
                        view === 'iso'
                          ? [...raw].sort((a, b) => a.cx + a.cy + a.cz - (b.cx + b.cy + b.cz))
                          : raw;
                      return sorted.map((sb, idx) => {
                        if (view === 'iso') {
                          const rad = (sb.rotY * Math.PI) / 180;
                          const cos = Math.cos(rad);
                          const sin = Math.sin(rad);
                          const hx = sb.w * 0.5;
                          const hy = sb.h * 0.5;
                          const hz = sb.d * 0.5;
                          const ptL = (lx: number, ly: number, lz: number) =>
                            projectInset({
                              x: sb.cx + lx * cos + lz * sin,
                              y: sb.cy + ly,
                              z: sb.cz - lx * sin + lz * cos,
                            });
                          const c1 = ptL(hx, -hy, -hz);
                          const c2 = ptL(hx, -hy, hz);
                          const c3 = ptL(-hx, -hy, hz);
                          const c4 = ptL(-hx, hy, -hz);
                          const c5 = ptL(hx, hy, -hz);
                          const c6 = ptL(hx, hy, hz);
                          const c7 = ptL(-hx, hy, hz);
                          return (
                            <g key={`agr-det-${m.id}-${idx}`}>
                              <polygon
                                points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                                fill="url(#gost-hatch)"
                                stroke="#0f172a"
                                strokeWidth={mainMm * 0.85}
                              />
                              <polygon
                                points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                                fill="url(#gost-hatch)"
                                stroke="#0f172a"
                                strokeWidth={mainMm * 0.85}
                              />
                              <polygon
                                points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
                                fill="url(#gost-hatch)"
                                stroke="#0f172a"
                                strokeWidth={mainMm * 0.85}
                              />
                            </g>
                          );
                        }
                        const pc = projectInset({ x: sb.cx, y: sb.cy, z: sb.cz });
                        const rad = (sb.rotY * Math.PI) / 180;
                        const spanX =
                          view === 'top'
                            ? sb.w * Math.abs(Math.cos(rad)) + sb.d * Math.abs(Math.sin(rad))
                            : view === 'right'
                              ? sb.d * Math.abs(Math.cos(rad)) + sb.w * Math.abs(Math.sin(rad))
                              : sb.w * Math.abs(Math.cos(rad)) + sb.d * Math.abs(Math.sin(rad));
                        const spanY =
                          view === 'top'
                            ? sb.d * Math.abs(Math.cos(rad)) + sb.w * Math.abs(Math.sin(rad))
                            : sb.h;
                        const rw = Math.max(1, spanX * dScale);
                        const rh = Math.max(1, spanY * dScale);
                        return (
                          <rect
                            key={`agr-det-${m.id}-${idx}`}
                            x={pc.sx - rw * 0.5}
                            y={pc.sy - rh * 0.5}
                            width={rw}
                            height={rh}
                            fill="url(#gost-hatch)"
                            stroke="#0f172a"
                            strokeWidth={mainMm * 0.85}
                          />
                        );
                      });
                    })}
                </g>
                <text
                  x={insetCx}
                  y={insetCy - insetR - 1.2}
                  textAnchor="middle"
                  fontSize={2.3}
                  fontWeight={700}
                  fill="#0f172a"
                >
                  А (Ø{Math.round(diaMm)})
                </text>
              </g>
            </g>
          );
        })()}

      {/* 3D Scene Custom Dimensions (full GOST parity) */}
      {!config.hideAllDims &&
        config.showCustomDims &&
        customDimensions.map((d) => {
          if (d.isInterior && d.moduleId) {
            const showInternals2D =
              config.axonDisplayMode === 'textured-translucent' ||
              config.axonDisplayMode === 'hidden-thin' ||
              Boolean(resolvedSection?.enabled);
            if (!showInternals2D) {
              const hostMod = modules.find((m) => m.id === d.moduleId);
              if (hostMod && (hostMod.doorCount > 0 || hostMod.drawerCount > 0)) {
                return null;
              }
            }
          }
          const effScale = view === 'iso' ? scaleFactor * 0.78 : scaleFactor;
          if (d.kind === 'callout') {
            const anchor = project(d.p1);
            const elbow3 =
              d.offsetVec && d.offsetMm
                ? {
                    x: d.p1.x + d.offsetVec.x * d.offsetMm,
                    y: d.p1.y + d.offsetVec.y * d.offsetMm,
                    z: d.p1.z + d.offsetVec.z * d.offsetMm,
                  }
                : d.p2;
            const shelf = project(elbow3);
            const shelfDir: 'left' | 'right' = shelf.sx >= anchor.sx ? 'right' : 'left';
            return (
              <GostCalloutSvg
                key={`cdim-call-${view}-${d.id}`}
                callout={{
                  id: d.id,
                  docType,
                  anchorX: anchor.sx,
                  anchorY: anchor.sy,
                  shelfX: shelf.sx + (shelfDir === 'right' ? 1.5 : -1.5),
                  shelfY: shelf.sy,
                  shelfDir,
                  text: d.customText || (d.label ? d.label.replace(/\s*мм$/i, '') : ''),
                  sourceKind: 'custom',
                }}
                color={lineSettings.dimColor}
                thinStrokeMm={thinMm}
                fontSizeMm={lineSettings.textFontSizeMm}
              />
            );
          }

          const rawPts = d.points && d.points.length >= 2 ? d.points : [d.p1, d.p2];
          const projectedPts: DrawingDimPoint[] = rawPts.map((pt3) => ({
            ...project(pt3),
            p3: pt3,
          }));

          let extDir: { ux: number; uy: number } | undefined;
          let paperOffsetMm = 0;
          if (d.offsetVec && d.offsetMm) {
            const ref3 = rawPts[0];
            const oBase = project(ref3);
            const oTip = project({
              x: ref3.x + d.offsetVec.x * 100,
              y: ref3.y + d.offsetVec.y * 100,
              z: ref3.z + d.offsetVec.z * 100,
            });
            const odx = oTip.sx - oBase.sx;
            const ody = oTip.sy - oBase.sy;
            const oLen = Math.hypot(odx, ody);
            if (oLen > 0.15) {
              extDir = { ux: odx / oLen, uy: ody / oLen };
              paperOffsetMm = d.offsetMm * (oLen / 100);
            }
          }

          const cleanCustomText =
            d.customText || (d.label ? d.label.replace(/\s*мм$/i, '') : undefined);
          const syntheticDim: DrawingDimension = {
            id: `cdim-${view}-${d.id}`,
            docType,
            kind: d.kind ?? 'linear',
            view,
            points: projectedPts,
            offsetMm: Number(paperOffsetMm.toFixed(2)),
            extDir,
            axisLock: 'auto',
            paperPerRealMm: effScale,
            customText: cleanCustomText,
          };

          return (
            <GostUserDimensionSvg
              key={`cdim-${view}-${d.id}`}
              dim={syntheticDim}
              paperPerRealMm={effScale}
              lineSettings={lineSettings}
              selected={selectedDimId === d.id}
              onSelectAndStartDrag={(e) => {
                onSetSelectedDimId(d.id);
                const pt = clientToPaperCoords(e.clientX, e.clientY);
                if (!pt) return;
                const norm = getDimSlideNormal(syntheticDim);
                onSetDimSlideDrag({
                  id: d.id,
                  isCustom3d: true,
                  startPaperX: pt.sx,
                  startPaperY: pt.sy,
                  origOffsetMm: Number(paperOffsetMm.toFixed(2)),
                  paperPerRealMm: effScale,
                  ux: norm.ux,
                  uy: norm.uy,
                });
              }}
              onDelete={() => {
                onDeleteCustomDimension(d.id);
                if (selectedDimId === d.id) onSetSelectedDimId(null);
              }}
              color={lineSettings.dimColor}
            />
          );
        })}
    </g>
  );
};
