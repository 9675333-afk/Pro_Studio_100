import React from 'react';
import {
  DrawingDimension,
  DrawingDimensionKind,
  DrawingDocType,
  DrawingLineSettings,
  SceneModule,
} from '../../types/furniture';
import {
  computeInteriorFillChain,
  computeRapidModuleOverallDim,
  Vec3Mm,
} from '../../utils/sectionMath';
import { GostUserDimensionSvg } from '../GostSvgPrimitives';
import {
  CalloutDragDraftState,
  DrawingViewKey,
  SnapCandidate,
} from './drawingSheetTypes';

export interface RapidDragState {
  mode: 'rapid-overall' | 'rapid-interior';
  mod: SceneModule;
  view: DrawingViewKey | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
  startWorld: Vec3Mm;
  hitNormalWorld: Vec3Mm;
  curWorld: Vec3Mm;
  scale: number;
  projectFn: (p: Vec3Mm) => { sx: number; sy: number };
  unprojectFn: (sx: number, sy: number) => Vec3Mm;
}

interface DrawingRubberBandLayerProps {
  docType: DrawingDocType;
  scaleFactor: number;
  lineSettings: DrawingLineSettings;
  viewZoom: number;
  nearbySnapDots: SnapCandidate[];
  dimHover: SnapCandidate | null;
  dimOffsetDrag: {
    p1: SnapCandidate;
    p2: SnapCandidate;
    extDir: { ux: number; uy: number };
    offsetMm: number;
  } | null;
  dimAxisLock: 'auto' | 'h' | 'v';
  dimOffsetMm: number;
  activeDimKind: DrawingDimensionKind;
  dimPoints: SnapCandidate[];
  reverseRefLine: {
    extDir: { ux: number; uy: number };
    offsetMm: number;
    locked: boolean;
  } | null;
  isDimTool: boolean;
  rapidDrag: RapidDragState | null;
  rapidCascadeDims: DrawingDimension[];
  calloutDrag: CalloutDragDraftState | null;
}

export const DrawingRubberBandLayer: React.FC<DrawingRubberBandLayerProps> = ({
  docType,
  scaleFactor,
  lineSettings,
  viewZoom,
  nearbySnapDots,
  dimHover,
  dimOffsetDrag,
  dimAxisLock,
  dimOffsetMm,
  activeDimKind,
  dimPoints,
  reverseRefLine,
  isDimTool,
  rapidDrag,
  rapidCascadeDims,
  calloutDrag,
}) => {
  return (
    <>
      {nearbySnapDots.slice(0, 60).map((sd, i) => (
        <circle
          key={`snap-dot-${i}`}
          cx={sd.sx}
          cy={sd.sy}
          r={0.5 / Math.max(0.8, viewZoom * 0.6)}
          fill={sd.kind === 'corner' ? '#0284c7' : sd.kind === 'mid' ? '#10b981' : '#8b5cf6'}
          fillOpacity={0.55}
          className="pointer-events-none"
        />
      ))}

      {dimHover && (
        <g className="pointer-events-none">
          <circle
            cx={dimHover.sx}
            cy={dimHover.sy}
            r={1.8 / Math.max(0.8, viewZoom * 0.65)}
            fill="none"
            stroke="#ea580c"
            strokeWidth={0.35}
          />
          <circle cx={dimHover.sx} cy={dimHover.sy} r={0.55} fill="#ea580c" />
        </g>
      )}

      {dimOffsetDrag && (
        <g className="pointer-events-none">
          <GostUserDimensionSvg
            dim={{
              id: '__draft_offset__',
              docType,
              kind: 'linear',
              view: dimOffsetDrag.p1.view,
              points: [dimOffsetDrag.p1, dimOffsetDrag.p2],
              offsetMm: dimOffsetDrag.offsetMm,
              extDir: dimOffsetDrag.extDir,
              axisLock: dimAxisLock,
              paperPerRealMm:
                dimOffsetDrag.p1.paperPerRealMm ?? dimOffsetDrag.p2.paperPerRealMm,
            }}
            paperPerRealMm={scaleFactor}
            lineSettings={lineSettings}
            color="#ea580c"
          />
        </g>
      )}

      {activeDimKind === 'reverse' && dimPoints.length >= 1 && reverseRefLine && (
        <g className="pointer-events-none">
          {(() => {
            const p0 = dimPoints[0];
            const rx = p0.sx + reverseRefLine.extDir.ux * reverseRefLine.offsetMm;
            const ry = p0.sy + reverseRefLine.extDir.uy * reverseRefLine.offsetMm;
            const tx = -reverseRefLine.extDir.uy;
            const ty = reverseRefLine.extDir.ux;
            return (
              <>
                <line
                  x1={p0.sx}
                  y1={p0.sy}
                  x2={rx}
                  y2={ry}
                  stroke="#ea580c"
                  strokeWidth={0.22}
                  strokeDasharray="1.2 0.8"
                />
                <line
                  x1={rx - tx * 40}
                  y1={ry - ty * 40}
                  x2={rx + tx * 40}
                  y2={ry + ty * 40}
                  stroke="#ea580c"
                  strokeWidth={0.24}
                  strokeDasharray="2.0 1.2"
                />
              </>
            );
          })()}
        </g>
      )}

      {isDimTool && !dimOffsetDrag && dimPoints.length > 0 && (
        <g className="pointer-events-none">
          {dimPoints.map((pt, i) => (
            <circle key={i} cx={pt.sx} cy={pt.sy} r={0.85} fill="#2563eb" />
          ))}
          {dimHover && (
            <GostUserDimensionSvg
              dim={{
                id: '__draft__',
                docType,
                kind: activeDimKind,
                view: dimPoints[0].view,
                points: [...dimPoints, dimHover],
                offsetMm:
                  activeDimKind === 'reverse' && reverseRefLine
                    ? reverseRefLine.offsetMm
                    : activeDimKind === 'linear' ||
                        activeDimKind === 'chain' ||
                        activeDimKind === 'baseline'
                      ? dimOffsetMm
                      : 0,
                extDir: activeDimKind === 'reverse' ? reverseRefLine?.extDir : undefined,
                axisLock: dimAxisLock,
                paperPerRealMm:
                  dimPoints[0].paperPerRealMm ?? dimHover.paperPerRealMm,
              }}
              paperPerRealMm={scaleFactor}
              lineSettings={lineSettings}
              color="#ea580c"
            />
          )}
        </g>
      )}

      {rapidDrag &&
        (() => {
          if (rapidDrag.mode === 'rapid-overall') {
            const res = computeRapidModuleOverallDim(
              rapidDrag.mod,
              rapidDrag.startWorld,
              rapidDrag.hitNormalWorld,
              rapidDrag.curWorld,
            );
            const s1 = rapidDrag.projectFn(res.p1);
            const s2 = rapidDrag.projectFn(res.p2);
            const sOff = rapidDrag.projectFn({
              x: (res.p1.x + res.p2.x) * 0.5 + res.offsetVec.x * 100,
              y: (res.p1.y + res.p2.y) * 0.5 + res.offsetVec.y * 100,
              z: (res.p1.z + res.p2.z) * 0.5 + res.offsetVec.z * 100,
            });
            const midPaper = { sx: (s1.sx + s2.sx) * 0.5, sy: (s1.sy + s2.sy) * 0.5 };
            const extDx = sOff.sx - midPaper.sx;
            const extDy = sOff.sy - midPaper.sy;
            const extLen = Math.hypot(extDx, extDy) || 1;
            const extDir = { ux: extDx / extLen, uy: extDy / extLen };
            const offPaperMm = Number(Math.max(4, res.offsetMm * rapidDrag.scale).toFixed(1));
            return (
              <g className="pointer-events-none">
                <GostUserDimensionSvg
                  dim={{
                    id: '__rapid_ov__',
                    docType,
                    kind: 'linear',
                    view: rapidDrag.view,
                    points: [
                      { sx: s1.sx, sy: s1.sy, p3: res.p1 },
                      { sx: s2.sx, sy: s2.sy, p3: res.p2 },
                    ],
                    offsetMm: offPaperMm,
                    extDir,
                    axisLock: dimAxisLock,
                    paperPerRealMm: rapidDrag.scale,
                  }}
                  paperPerRealMm={scaleFactor}
                  lineSettings={lineSettings}
                  color="#ea580c"
                />
              </g>
            );
          }

          const chain = computeInteriorFillChain(
            rapidDrag.mod,
            rapidDrag.startWorld,
            rapidDrag.curWorld,
          );
          const pStart = rapidDrag.projectFn(chain.snappedStartWorld);
          const pEnd = rapidDrag.projectFn(chain.snappedEndWorld);
          const allSegs = [...chain.segments];
          if (chain.liveTail && chain.liveTail.lengthMm >= 12) allSegs.push(chain.liveTail);
          return (
            <g className="pointer-events-none">
              <line
                x1={pStart.sx}
                y1={pStart.sy}
                x2={pEnd.sx}
                y2={pEnd.sy}
                stroke="#ea580c"
                strokeWidth={0.22}
                strokeDasharray="1.2 0.8"
                opacity={0.75}
              />
              {allSegs.map((seg, idx) => {
                const s1 = rapidDrag.projectFn(seg.p1);
                const s2 = rapidDrag.projectFn(seg.p2);
                const segLenReal = Math.round(
                  Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y, seg.p2.z - seg.p1.z),
                );
                if (segLenReal < 6) return null;
                return (
                  <GostUserDimensionSvg
                    key={`rapid-int-seg-${idx}`}
                    dim={{
                      id: `__rapid_int_${idx}__`,
                      docType,
                      kind: 'linear',
                      view: rapidDrag.view,
                      points: [
                        { sx: s1.sx, sy: s1.sy, p3: seg.p1 },
                        { sx: s2.sx, sy: s2.sy, p3: seg.p2 },
                      ],
                      offsetMm: 0,
                      axisLock: 'auto',
                      paperPerRealMm: rapidDrag.scale,
                      customText: `${segLenReal}`,
                    }}
                    paperPerRealMm={scaleFactor}
                    lineSettings={lineSettings}
                    color="#ea580c"
                  />
                );
              })}
              {chain.crossedElements.map((el, idx) => {
                const c1 = rapidDrag.projectFn(el.p1);
                const c2 = rapidDrag.projectFn(el.p2);
                return (
                  <line
                    key={`rapid-cross-${idx}`}
                    x1={c1.sx}
                    y1={c1.sy}
                    x2={c2.sx}
                    y2={c2.sy}
                    stroke="#f97316"
                    strokeWidth={0.65}
                    opacity={0.65}
                  />
                );
              })}
            </g>
          );
        })()}

      {rapidCascadeDims.length > 0 && (
        <g className="pointer-events-none">
          {rapidCascadeDims.map((cd) => (
            <GostUserDimensionSvg
              key={cd.id}
              dim={cd}
              paperPerRealMm={scaleFactor}
              lineSettings={lineSettings}
              color="#2563eb"
            />
          ))}
        </g>
      )}

      {calloutDrag && (
        <g className="pointer-events-none">
          <line
            x1={calloutDrag.anchorX}
            y1={calloutDrag.anchorY}
            x2={calloutDrag.shelfX}
            y2={calloutDrag.shelfY}
            stroke="#059669"
            strokeWidth={0.3}
          />
          <line
            x1={calloutDrag.shelfX}
            y1={calloutDrag.shelfY}
            x2={
              calloutDrag.shelfX +
              (calloutDrag.shelfX >= calloutDrag.anchorX ? 18 : -18)
            }
            y2={calloutDrag.shelfY}
            stroke="#059669"
            strokeWidth={0.3}
          />
          <circle cx={calloutDrag.anchorX} cy={calloutDrag.anchorY} r={0.65} fill="#059669" />
        </g>
      )}
    </>
  );
};
