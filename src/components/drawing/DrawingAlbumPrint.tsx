import React from 'react';
import {
  DrawingCallout,
  DrawingConfig,
  DrawingDimension,
  DrawingLineSettings,
  RoomConfig,
  SceneModule,
  SectionConfig,
  SheetNodeState,
} from '../../types/furniture';
import { ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import {
  GostBorderAndRotatedHeader,
  GostCalloutSvg,
  GostUserDimensionSvg,
} from '../GostSvgPrimitives';
import { AssemblySheetContent } from './AssemblySheetContent';

interface DrawingAlbumPrintProps {
  albumContainerRef: React.RefObject<HTMLDivElement | null>;
  activeAssemblyOrder: string[];
  sheetSize: { w: number; h: number };
  layout: { frameX: number; frameY: number; frameW: number; frameH: number };
  mainMm: number;
  thinMm: number;
  room: RoomConfig;
  modules: SceneModule[];
  moduleSpecs: ModuleAssemblySpec[];
  config: DrawingConfig;
  lineSettings: DrawingLineSettings;
  resolvedSection: SectionConfig | null;
  getNodeStateForSheet: (sheetKey: string) => SheetNodeState;
  drawingDimensions: DrawingDimension[];
  drawingCallouts: DrawingCallout[];
  showDimensions?: boolean;
  scaleFactor: number;
  getDimRenderShiftForNode: (
    dim: DrawingDimension,
    nodeState: SheetNodeState,
  ) => { dx: number; dy: number };
  getCalloutRenderShiftForNode: (
    c: DrawingCallout,
    nodeState: SheetNodeState,
  ) => { dx: number; dy: number };
}

export const DrawingAlbumPrint: React.FC<DrawingAlbumPrintProps> = ({
  albumContainerRef,
  activeAssemblyOrder,
  sheetSize,
  layout,
  mainMm,
  thinMm,
  room,
  modules,
  moduleSpecs,
  config,
  lineSettings,
  resolvedSection,
  getNodeStateForSheet,
  drawingDimensions,
  drawingCallouts,
  showDimensions,
  scaleFactor,
  getDimRenderShiftForNode,
  getCalloutRenderShiftForNode,
}) => {
  return (
    <div
      ref={albumContainerRef}
      className="drawing-print-album fixed -left-[99999px] top-0 pointer-events-none opacity-0 print:static print:block print:opacity-100"
    >
      {activeAssemblyOrder.map((sheetModId, idx) => {
        const sheetNodeState = getNodeStateForSheet(`assembly:${sheetModId}`);
        const sheetCallouts = drawingCallouts.filter(
          (c) =>
            c.docType === 'assembly' && (!c.moduleId || c.moduleId === sheetModId),
        );
        const sheetDims = drawingDimensions.filter(
          (d) =>
            d.docType === 'assembly' && (!d.moduleId || d.moduleId === sheetModId),
        );
        return (
          <div key={sheetModId} className="drawing-album-page">
            <svg viewBox={`0 0 ${sheetSize.w} ${sheetSize.h}`} className="h-full w-full">
              <defs>
                <pattern
                  id="gost-hatch"
                  width="2.1"
                  height="2.1"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="2.1" height="2.1" fill="#ffffff" />
                  <line x1="0" y1="0" x2="0" y2="2.1" stroke="#0f172a" strokeWidth="0.32" />
                </pattern>
              </defs>
              <rect x={0} y={0} width={sheetSize.w} height={sheetSize.h} fill="#ffffff" />
              <GostBorderAndRotatedHeader
                frameX={layout.frameX}
                frameY={layout.frameY}
                frameW={layout.frameW}
                frameH={layout.frameH}
                mainStrokeMm={mainMm}
              />
              <AssemblySheetContent
                frameX={layout.frameX}
                frameY={layout.frameY}
                frameW={layout.frameW}
                frameH={layout.frameH}
                room={room}
                modules={modules}
                moduleSpecs={moduleSpecs}
                selectedModuleId={sheetModId}
                config={config}
                lineSettings={lineSettings}
                resolvedSection={resolvedSection}
                nodeState={sheetNodeState}
                hitBoxesRef={{ current: [] }}
                clipIdSuffix={`alb-${idx}`}
              />
              {!config.hideAllDims &&
                showDimensions !== false &&
                sheetDims.map((dim) => {
                  const shift = getDimRenderShiftForNode(dim, sheetNodeState);
                  const shiftedDim =
                    shift.dx === 0 && shift.dy === 0
                      ? dim
                      : {
                          ...dim,
                          points: dim.points.map((p) => ({
                            ...p,
                            sx: p.sx + shift.dx,
                            sy: p.sy + shift.dy,
                          })),
                        };
                  return (
                    <GostUserDimensionSvg
                      key={`alb-dim-${idx}-${dim.id}`}
                      dim={shiftedDim}
                      paperPerRealMm={scaleFactor}
                      lineSettings={lineSettings}
                    />
                  );
                })}
              {sheetCallouts.map((c) => {
                const shift = getCalloutRenderShiftForNode(c, sheetNodeState);
                const shiftedCallout =
                  shift.dx === 0 && shift.dy === 0
                    ? c
                    : {
                        ...c,
                        anchorX: c.anchorX + shift.dx,
                        anchorY: c.anchorY + shift.dy,
                        shelfX: c.shelfX + shift.dx,
                        shelfY: c.shelfY + shift.dy,
                      };
                return (
                  <GostCalloutSvg
                    key={`alb-call-${idx}-${c.id}`}
                    callout={shiftedCallout}
                    color={lineSettings.dimColor}
                    thinStrokeMm={thinMm}
                    fontSizeMm={lineSettings.textFontSizeMm}
                  />
                );
              })}
            </svg>
          </div>
        );
      })}
    </div>
  );
};
