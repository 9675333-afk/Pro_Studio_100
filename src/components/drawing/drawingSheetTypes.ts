import {
  AxonDisplayMode,
  BOMResult,
  CustomDimension,
  DimToolMode,
  DrawingCallout,
  DrawingConfig,
  DrawingConfigsByDoc,
  DrawingDimension,
  DrawingDocType,
  DrawingLineSettings,
  PriceConfig,
  RoomConfig,
  RoomFeature,
  SavedSection,
  SceneModule,
  SectionConfig,
  SheetNodeState,
} from '../../types/furniture';
import { getUnifiedRadialCommands } from '../../utils/dimTools';
import { NeighborInteriorModulePlan, Vec3Mm } from '../../utils/sectionMath';

export interface DrawingSheetModalProps {
  open: boolean;
  projectName: string;
  orderName: string;
  room: RoomConfig;
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
  bom: BOMResult;
  priceConfig: PriceConfig;
  docType: DrawingDocType;
  onChangeDocType: (docType: DrawingDocType) => void;
  configsByDoc: DrawingConfigsByDoc;
  onChangeConfig: (docType: DrawingDocType, next: DrawingConfig) => void;
  lineSettings: DrawingLineSettings;
  onChangeLineSettings: (next: DrawingLineSettings) => void;
  drawingDimensions: DrawingDimension[];
  onAddDrawingDimension: (dim: DrawingDimension) => void;
  onAddDrawingDimensionsBatch?: (dims: DrawingDimension[]) => void;
  onUpdateDrawingDimension?: (id: string, patch: Partial<DrawingDimension>) => void;
  onDeleteDrawingDimension: (id: string) => void;
  drawingCallouts: DrawingCallout[];
  onAddDrawingCallout: (callout: DrawingCallout) => void;
  onUpdateDrawingCallout?: (id: string, patch: Partial<DrawingCallout>) => void;
  onDeleteDrawingCallout: (id: string) => void;
  activeSection: SectionConfig;
  savedSections: SavedSection[];
  selectedSectionId: string | null;
  onSelectSectionId: (id: string | null) => void;
  onDeleteSavedSection: (id: string) => void;
  sheetNodeStates: Record<string, SheetNodeState>;
  onUpdateSheetNodeState: (sheetKey: string, next: SheetNodeState) => void;
  deletedSheetKeys: string[];
  onToggleDeleteSheet: (sheetKey: string) => void;
  onRestoreDeletedSheets: () => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onDuplicateModule?: (id: string) => void;
  onDeleteModule?: (id: string) => void;
  moduleInteraction?: boolean;
  onToggleModuleInteraction?: () => void;
  selectedModuleId?: string | null;
  onSelectModule?: (id: string | null) => void;
  dimToolMode?: DimToolMode;
  onChangeDimToolMode?: (mode: DimToolMode) => void;
  dimensionToolActive?: boolean;
  onToggleDimensionTool?: (active?: boolean) => void;
  showDimensions?: boolean;
  onToggleShowDimensions?: () => void;
  onAddCustomDimension: (
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
    extra?: Partial<Omit<CustomDimension, 'id' | 'p1' | 'p2'>>,
  ) => void;
  onAddCustomDimensionsBatch?: (dims: Array<Omit<CustomDimension, 'id'>>) => string[] | void;
  onUpdateCustomDimension?: (id: string, patch: Partial<CustomDimension>) => void;
  onDeleteCustomDimension: (id: string) => void;
  onClose: () => void;
}

export type DrawingViewKey = 'top' | 'front' | 'right' | 'iso';

export type DrawingToolMode = 'select' | 'pan' | DimToolMode | 'callout';

export const VIEW_LABELS: Record<DrawingViewKey, string> = {
  top: 'План (Вид сверху)',
  front: 'Фронт (Вид спереди)',
  right: 'Профиль (Вид справа)',
  iso: '3D Аксонометрия',
};

export const AXON_MODES: Array<{ id: AxonDisplayMode; label: string }> = [
  { id: 'hidden-removed', label: 'Без невидимых линий' },
  { id: 'hidden-thin', label: 'Невидимые тонкие' },
  { id: 'textured-lines', label: 'Текстуры с линиями' },
  { id: 'textured-translucent', label: 'Текстуры с линиями (полупрозрачный)' },
];

export const DOC_TABS: Array<{ id: DrawingDocType; label: string }> = [
  { id: 'agreement', label: 'Согласование' },
  { id: 'assembly', label: 'Сборочные (помодульно)' },
  { id: 'specification', label: 'Спецификация материалов' },
];

export const UNIFIED_RADIAL_2D = getUnifiedRadialCommands('2d');

export interface SnapCandidate {
  sx: number;
  sy: number;
  kind?: 'corner' | 'mid' | 'center';
  label?: string;
  p3?: { x: number; y: number; z: number };
  paperPerRealMm?: number;
  view: DrawingViewKey | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
}

export interface RoomBoundsMm {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
}

export interface DimSlideDragState {
  id: string;
  isCustom3d?: boolean;
  startPaperX: number;
  startPaperY: number;
  origOffsetMm: number;
  paperPerRealMm: number;
  ux: number;
  uy: number;
}

export interface DraggingInsetState {
  startPaperX: number;
  startPaperY: number;
  origCenterX: number;
  origCenterY: number;
}

export interface DraggingViewState {
  view: DrawingViewKey;
  startClientX: number;
  startClientY: number;
  origDx: number;
  origDy: number;
}

export interface CalloutDragDraftState {
  anchorX: number;
  anchorY: number;
  shelfX: number;
  shelfY: number;
  view?: DrawingViewKey | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
  anchorOffsetDx?: number;
  anchorOffsetDy?: number;
  partPosition?: string;
  partName?: string;
  materialName?: string;
  planeAxes?: { ux: number; uy: number; vx: number; vy: number };
  isOccluded?: boolean;
  hitFound: boolean;
}

export interface PendingCalloutState {
  anchorX: number;
  anchorY: number;
  shelfX: number;
  shelfY: number;
  clientX: number;
  clientY: number;
  view?: DrawingViewKey | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
  anchorOffsetDx?: number;
  anchorOffsetDy?: number;
  partPosition?: string;
  partName?: string;
  materialName?: string;
  planeAxes?: { ux: number; uy: number; vx: number; vy: number };
  isOccluded?: boolean;
}

export interface CalloutEditDragState {
  id: string;
  target: 'shelf' | 'anchor';
  startPaperX: number;
  startPaperY: number;
  origX: number;
  origY: number;
  moved: boolean;
}

export interface EditingCalloutState {
  id: string;
  clientX: number;
  clientY: number;
}

export interface PendingInteriorPromptState {
  clientX: number;
  clientY: number;
  docType: DrawingDocType;
  moduleId?: string;
  viewPart?: 'carcass' | 'facades' | 'overview';
  anchorOffsetDx?: number;
  anchorOffsetDy?: number;
  crossedElements: Array<{
    anchorX: number;
    anchorY: number;
    shelfX: number;
    shelfY: number;
    shelfDir: 'left' | 'right';
    text: string;
    partName?: string;
  }>;
  neighbors: NeighborInteriorModulePlan[];
  projectFn?: (p: Vec3Mm) => { sx: number; sy: number };
  scale?: number;
  view?: DrawingViewKey | 'sheet';
}

export interface PendingRowLevelPromptState {
  clientX: number;
  clientY: number;
  dims: DrawingDimension[];
  customDims?: Array<Omit<CustomDimension, 'id'>>;
}

export interface LoupeTargetState {
  sx: number;
  sy: number;
  label: string;
  snapped: boolean;
}

export function getSheetKey(docType: DrawingDocType, assemblyModuleId: string): string {
  if (docType === 'agreement') return 'agreement:main';
  if (docType === 'specification') return 'specification:main';
  return `assembly:${assemblyModuleId}`;
}

/**
 * Computes clean extension line direction and offset distance from cursor position.
 * On isometric views, snaps extension lines neatly to orthogonal isometric face directions.
 */
export function computeSmartExtOffset(
  p1: { sx: number; sy: number },
  p2: { sx: number; sy: number },
  cursor: { sx: number; sy: number },
  isIsoView: boolean,
  axisLock: 'auto' | 'h' | 'v',
): { extDir: { ux: number; uy: number }; offsetMm: number } {
  const dx = p2.sx - p1.sx;
  const dy = p2.sy - p1.sy;
  const len = Math.hypot(dx, dy) || 1;
  const ex = dx / len;
  const ey = dy / len;
  const mx = (p1.sx + p2.sx) * 0.5;
  const my = (p1.sy + p2.sy) * 0.5;
  const vx = cursor.sx - mx;
  const vy = cursor.sy - my;

  if (axisLock === 'h') {
    return { extDir: { ux: 0, uy: 1 }, offsetMm: vy };
  }
  if (axisLock === 'v') {
    return { extDir: { ux: 1, uy: 0 }, offsetMm: vx };
  }

  const perp = { ux: -ey, uy: ex };

  if (isIsoView) {
    // Orthogonal isometric axes: vertical (0,-1), iso-X (0.866,0.5), iso-Z (-0.866,0.5)
    const isoAxes = [
      { ux: 0, uy: -1 },
      { ux: 0.8660254, uy: 0.5 },
      { ux: -0.8660254, uy: 0.5 },
    ];
    // Pick candidate axis least parallel to the measured edge and best aligned with cursor drag
    let bestDir = perp;
    let bestScore = -Infinity;
    for (const ax of isoAxes) {
      const parallelToEdge = Math.abs(ax.ux * ex + ax.uy * ey);
      if (parallelToEdge > 0.85) continue;
      const proj = vx * ax.ux + vy * ax.uy;
      const score = Math.abs(proj) * (1 - parallelToEdge * 0.35);
      if (score > bestScore) {
        bestScore = score;
        bestDir = proj >= 0 ? ax : { ux: -ax.ux, uy: -ax.uy };
      }
    }
    const offset = vx * bestDir.ux + vy * bestDir.uy;
    return { extDir: bestDir, offsetMm: offset };
  }

  const offset = vx * perp.ux + vy * perp.uy;
  return { extDir: perp, offsetMm: offset };
}

/**
 * Computes direction & distance from P0 to cursor for "Линейный наоборот" reference line placement.
 */
export function computeReverseRefLine(
  p0: { sx: number; sy: number },
  cursor: { sx: number; sy: number },
  isIsoView: boolean,
  axisLock: 'auto' | 'h' | 'v',
): { extDir: { ux: number; uy: number }; offsetMm: number } {
  const vx = cursor.sx - p0.sx;
  const vy = cursor.sy - p0.sy;
  const dist = Math.hypot(vx, vy);
  if (dist < 0.5) return { extDir: { ux: 0, uy: -1 }, offsetMm: 10 };

  if (axisLock === 'h') {
    return { extDir: { ux: 0, uy: vy >= 0 ? 1 : -1 }, offsetMm: Math.abs(vy) };
  }
  if (axisLock === 'v') {
    return { extDir: { ux: vx >= 0 ? 1 : -1, uy: 0 }, offsetMm: Math.abs(vx) };
  }

  const candidates = isIsoView
    ? [
        { ux: 0, uy: -1 },
        { ux: 0, uy: 1 },
        { ux: 0.8660254, uy: 0.5 },
        { ux: -0.8660254, uy: -0.5 },
        { ux: -0.8660254, uy: 0.5 },
        { ux: 0.8660254, uy: -0.5 },
      ]
    : [
        { ux: 0, uy: -1 },
        { ux: 0, uy: 1 },
        { ux: 1, uy: 0 },
        { ux: -1, uy: 0 },
      ];

  let best = candidates[0];
  let bestDot = -Infinity;
  for (const c of candidates) {
    const dot = (vx / dist) * c.ux + (vy / dist) * c.uy;
    if (dot > bestDot) {
      bestDot = dot;
      best = c;
    }
  }
  return { extDir: best, offsetMm: Math.max(2, vx * best.ux + vy * best.uy) };
}
