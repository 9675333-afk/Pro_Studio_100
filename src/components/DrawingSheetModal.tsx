import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileImage,
  FileSpreadsheet,
  Hand,
  Layers,
  Maximize2,
  MessageSquarePlus,
  MousePointer,
  Move,
  PanelRightClose,
  PanelRightOpen,
  PencilRuler,
  Printer,
  RotateCcw,
  Ruler,
  ScanLine,
  Sliders,
  Tag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MATERIAL_MAP } from '../data/materials';
import {
  AgreementSheetMode,
  AxonDisplayMode,
  BOMResult,
  CustomDimension,
  DrawingCallout,
  DrawingCalloutSource,
  DrawingConfig,
  DrawingConfigsByDoc,
  DrawingDimension,
  DrawingDimensionKind,
  DrawingDimPoint,
  DrawingDocType,
  DrawingLineSettings,
  PriceConfig,
  RoomConfig,
  RoomFeature,
  SavedSection,
  SceneModule,
  SectionConfig,
  SheetNodeState,
} from '../types/furniture';
import { formatCurrency } from '../utils/costCalculator';
import { pxToPaperMm } from '../utils/drawingDefaults';
import { buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { getRoomBounds, getRoomPolygon, getRoomWalls } from '../utils/roomGeometry';
import {
  clipPolygonByHalfSpace,
  clipSegmentByHalfSpace,
  computeBoxPlaneIntersection,
  computeInteriorFillChain,
  computeMilledBoxPlaneIntersection,
  computeNeighborInteriorDims,
  computeRapidModuleOverallDim,
  computeRowLevelOverallDims,
  getBoxVisibleFaces,
  getEffectiveSectionPlane,
  getMilledFacadeFeatureLines,
  getModuleStructuralBoxes,
  isBoxClippedByPlane,
  isBoxIntersectingLocalCut,
  isPointInsideLocalCut,
  InteriorCrossedElement,
  NeighborInteriorDimBatch,
  PlaneMm,
  sortBoxesBackToFront,
  StructuralBox,
  Vec3Mm,
} from '../utils/sectionMath';
import {
  playDimensionCascadeNote,
  playDimensionCompleteChime,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
} from '../utils/soundFx';
import { getModuleBounds } from '../utils/snapEngine';
import {
  AssemblySheetContent,
  AssemblySnapPoint,
  ContourRect,
  ModuleFocusSnapPoint,
  PartHitBox,
  projectPointOntoRectPerimeter,
} from './drawing/AssemblySheetContent';
import { RadialPieMenu, UNIFIED_RADIAL_COMMANDS } from './drawing/RadialPieMenu';
import { SpecificationSheetContent } from './drawing/SpecificationSheetContent';
import {
  GostBorderAndRotatedHeader,
  GostCalloutSvg,
  GostForm1StampSvg,
  GostLinearDimSvg,
  GostUserDimensionSvg,
} from './GostSvgPrimitives';
import {
  MillingCatalogItem,
  MILLING_CATALOG_ITEMS,
  MillingCrossSectionSvg,
  MillingPreviewModal,
  getMillingThumbnails,
} from './MillingPreviewModal';

interface DrawingSheetModalProps {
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
  onDeleteDrawingCallout: (id: string) => void;
  activeSection: SectionConfig;
  onUpdateSection?: (patch: Partial<SectionConfig>) => void;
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
  onAddCustomDimension: (
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
    extra?: Partial<Omit<CustomDimension, 'id' | 'p1' | 'p2'>>,
  ) => void;
  onAddCustomDimensionsBatch?: (dims: Array<Omit<CustomDimension, 'id'>>) => string[] | void;
  onDeleteCustomDimension: (id: string) => void;
  onOpenSettings?: (panel?: 'dims' | 'text') => void;
  onClose: () => void;
}

type DrawingViewKey = 'top' | 'front' | 'right' | 'iso';

type DrawingToolMode =
  | 'select'
  | 'pan'
  | 'dim-linear'
  | 'dim-reverse'
  | 'dim-chain'
  | 'dim-baseline'
  | 'dim-radial'
  | 'dim-diameter'
  | 'dim-rapid-overall'
  | 'dim-rapid-interior'
  | 'callout';

const VIEW_LABELS: Record<DrawingViewKey, string> = {
  top: 'План (Вид сверху)',
  front: 'Фронт (Вид спереди)',
  right: 'Профиль (Вид справа)',
  iso: '3D Аксонометрия',
};

const AXON_MODES: Array<{ id: AxonDisplayMode; label: string }> = [
  { id: 'hidden-removed', label: 'Без невидимых линий' },
  { id: 'hidden-thin', label: 'Невидимые тонкие' },
  { id: 'textured-lines', label: 'Текстуры с линиями' },
  { id: 'textured-translucent', label: 'Текстуры с линиями (полупрозрачный)' },
];

const DOC_TABS: Array<{ id: DrawingDocType; label: string }> = [
  { id: 'agreement', label: 'Согласование' },
  { id: 'assembly', label: 'Сборочные (помодульно)' },
  { id: 'specification', label: 'Спецификация материалов' },
];

const TOOL_BUTTONS: Array<{
  id: DrawingToolMode;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}> = [
  { id: 'select', label: 'Выбор и перемещение видов/размеров (Esc)', shortLabel: 'Выбор', icon: <MousePointer className="h-3.5 w-3.5" /> },
  { id: 'pan', label: 'Панорама листа (СКМ или Пробел+ЛКМ)', shortLabel: 'Рука', icon: <Hand className="h-3.5 w-3.5" /> },
  { id: 'dim-linear', label: 'Линейный размер: 2 точки + вынос линии (Shift+клик)', shortLabel: 'Линейный', icon: <Ruler className="h-3.5 w-3.5" /> },
  { id: 'dim-reverse', label: 'Линейный наоборот: точка -> вынос линии -> точки', shortLabel: 'Наоборот', icon: <Ruler className="h-3.5 w-3.5 rotate-90" /> },
  { id: 'dim-chain', label: 'Цепной линейный размер', shortLabel: 'Цепной', icon: <PencilRuler className="h-3.5 w-3.5" /> },
  { id: 'dim-baseline', label: 'Размер от общей базы (ГОСТ)', shortLabel: 'От базы', icon: <Layers className="h-3.5 w-3.5" /> },
  { id: 'dim-radial', label: 'Радиальный размер (R)', shortLabel: 'Радиус R', icon: <CircleDot className="h-3.5 w-3.5" /> },
  { id: 'dim-diameter', label: 'Диаметральный размер (Ø)', shortLabel: 'Диаметр Ø', icon: <CircleDot className="h-3.5 w-3.5" /> },
  { id: 'dim-rapid-overall', label: 'Быстрый габарит модуля (клик по модулю и протяжка)', shortLabel: 'Габарит', icon: <Maximize2 className="h-3.5 w-3.5" /> },
  { id: 'dim-rapid-interior', label: 'Быстрый размер наполнения (протяжка внутри модуля)', shortLabel: 'Наполнение', icon: <ScanLine className="h-3.5 w-3.5" /> },
  { id: 'callout', label: 'Выноска на полку (Alt+ЛКМ)', shortLabel: 'Выноска', icon: <Tag className="h-3.5 w-3.5" /> },
];



const AGREEMENT_SHEETS: Array<{
  id: AgreementSheetMode;
  shortLabel: string;
  label: string;
  stampSubtitle: string;
}> = [
  {
    id: 'with-facades',
    shortLabel: '1. С фасадами',
    label: 'Лист 1 · Вид с фасадами (габариты)',
    stampSubtitle: 'Эскиз на согласование · с фасадами',
  },
  {
    id: 'no-facades',
    shortLabel: '2. Без фасадов',
    label: 'Лист 2 · Вид без фасадов (внутренние)',
    stampSubtitle: 'Схема наполнения · без фасадов',
  },
  {
    id: 'facades-only',
    shortLabel: '3. Фасады',
    label: 'Лист 3 · Фасады (габариты фасадов)',
    stampSubtitle: 'Ведомость и габариты фасадов',
  },
];

interface SnapCandidate {
  sx: number;
  sy: number;
  kind?: 'corner' | 'mid' | 'center';
  label?: string;
  p3?: { x: number; y: number; z: number };
  paperPerRealMm?: number;
  view: DrawingViewKey | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
}

function getSheetKey(
  docType: DrawingDocType,
  assemblyModuleId: string,
  agreementSheet: AgreementSheetMode = 'with-facades',
): string {
  if (docType === 'agreement') return `agreement:${agreementSheet}`;
  if (docType === 'specification') return 'specification:main';
  return `assembly:${assemblyModuleId}`;
}

/**
 * Computes clean extension line direction and offset distance from cursor position.
 * On isometric views, snaps extension lines neatly to orthogonal isometric face directions.
 */
function computeSmartExtOffset(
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
      if (parallelToEdge > 0.85) continue; // skip axis parallel to measured edge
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
function computeReverseRefLine(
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

export const DrawingSheetModal: React.FC<DrawingSheetModalProps> = ({
  open,
  projectName,
  orderName,
  room,
  modules,
  roomFeatures,
  customDimensions,
  bom,
  priceConfig,
  docType,
  onChangeDocType,
  configsByDoc,
  onChangeConfig,
  lineSettings,
  onChangeLineSettings,
  drawingDimensions,
  onAddDrawingDimension,
  onAddDrawingDimensionsBatch,
  onUpdateDrawingDimension,
  onDeleteDrawingDimension,
  drawingCallouts,
  onAddDrawingCallout,
  onDeleteDrawingCallout,
  activeSection,
  onUpdateSection,
  savedSections,
  selectedSectionId,
  onSelectSectionId,
  onDeleteSavedSection,
  sheetNodeStates,
  onUpdateSheetNodeState,
  deletedSheetKeys,
  onToggleDeleteSheet,
  onRestoreDeletedSheets,
  onUpdateModule,
  onAddCustomDimension,
  onAddCustomDimensionsBatch,
  onDeleteCustomDimension,
  onOpenSettings,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const partHitBoxesRef = useRef<PartHitBox[]>([]);
  const assemblySnapPointsRef = useRef<AssemblySnapPoint[]>([]);
  const focusSnapPointsRef = useRef<ModuleFocusSnapPoint[]>([]);

  const config = configsByDoc[docType];
  const updateConfig = (next: DrawingConfig) => onChangeConfig(docType, next);

  const syncAxonDisplayMode = (mode: AxonDisplayMode) => {
    onChangeConfig('agreement', { ...configsByDoc.agreement, axonDisplayMode: mode });
    onChangeConfig('assembly', { ...configsByDoc.assembly, axonDisplayMode: mode });
  };

  const [agreementSheet, setAgreementSheet] = useState<AgreementSheetMode>('with-facades');
  const [activeTool, setActiveTool] = useState<DrawingToolMode>('select');
  const [dimAxisLock, setDimAxisLock] = useState<'auto' | 'h' | 'v'>('auto');
  const [dimOffsetMm, setDimOffsetMm] = useState<number>(6);
  const [dimPoints, setDimPoints] = useState<SnapCandidate[]>([]);
  const [dimHover, setDimHover] = useState<SnapCandidate | null>(null);

  // Step 3 of Linear Dimension: offset dragging after picking 2 points
  const [dimOffsetDrag, setDimOffsetDrag] = useState<{
    p1: SnapCandidate;
    p2: SnapCandidate;
    extDir: { ux: number; uy: number };
    offsetMm: number;
  } | null>(null);

  // Reverse Linear Dimension ("Линейный наоборот") reference line state
  const [reverseRefLine, setReverseRefLine] = useState<{
    extDir: { ux: number; uy: number };
    offsetMm: number;
    locked: boolean;
  } | null>(null);

  const [selectedModId, setSelectedModId] = useState<string | null>(null);
  const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
  const [dimSlideDrag, setDimSlideDrag] = useState<{
    id: string;
    startPaperX: number;
    startPaperY: number;
    origOffsetMm: number;
    ux: number;
    uy: number;
  } | null>(null);
  const [rapidDrag, setRapidDrag] = useState<{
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
  } | null>(null);
  const [pendingRowLevelPrompt, setPendingRowLevelPrompt] = useState<{
    clientX: number;
    clientY: number;
    dims: DrawingDimension[];
  } | null>(null);
  const [rapidCascadeDims, setRapidCascadeDims] = useState<DrawingDimension[]>([]);
  const cascadeRafRef = useRef<number>(0);
  const [assemblyModuleId, setAssemblyModuleId] = useState<string>('__overview__');

  // Collapsible Right Panel (properties + library), never printed
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<'properties' | 'library'>('properties');
  const [previewMillingItem, setPreviewMillingItem] = useState<MillingCatalogItem | null>(null);
  const millingThumbnails = useMemo(() => (open ? getMillingThumbnails() : {}), [open]);

  // Radial Pie Menu
  const [radialMenu, setRadialMenu] = useState<{ x: number; y: number } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  // Viewport Zoom & Pan (Wheel zoom toward cursor + Fit to Sheet)
  const [viewZoom, setViewZoom] = useState<number>(1);
  const [viewPan, setViewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panDrag, setPanDrag] = useState<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  // Live Pointer & Loupe Tracking
  const [pointerPaper, setPointerPaper] = useState<{ sx: number; sy: number } | null>(null);
  const [pointerRelWrap, setPointerRelWrap] = useState<{ x: number; y: number } | null>(null);
  const lastClientPosRef = useRef<{ x: number; y: number }>({ x: 520, y: 380 });

  // Node A Interactive Picking & Dragging
  const [isPickingNodeFocus, setIsPickingNodeFocus] = useState(false);
  const [hoverFocusSnap, setHoverFocusSnap] = useState<ModuleFocusSnapPoint | null>(null);
  const [draggingFocus, setDraggingFocus] = useState(false);
  const [draggingInset, setDraggingInset] = useState<{
    startPaperX: number;
    startPaperY: number;
    origCenterX: number;
    origCenterY: number;
  } | null>(null);

  // Independent dragging of Carcass / Facades / Overview on Assembly sheets
  const [draggingViewPart, setDraggingViewPart] = useState<{
    part: 'carcass' | 'facades' | 'overview';
    startPaperX: number;
    startPaperY: number;
    origDx: number;
    origDy: number;
  } | null>(null);

  // Contour-bound dragging of assembly shelf callouts along the bounding rectangle perimeter
  const [draggingContourCallout, setDraggingContourCallout] = useState<{
    key: string;
    rect: ContourRect;
  } | null>(null);

  // Interactive Callout Drag + Popover State
  const [calloutDrag, setCalloutDrag] = useState<{
    anchorX: number;
    anchorY: number;
    shelfX: number;
    shelfY: number;
    partPosition?: string;
    partName?: string;
    materialName?: string;
    planeAxes?: { ux: number; uy: number; vx: number; vy: number };
    isOccluded?: boolean;
    hitFound: boolean;
  } | null>(null);
  const [pendingCallout, setPendingCallout] = useState<{
    anchorX: number;
    anchorY: number;
    shelfX: number;
    shelfY: number;
    clientX: number;
    clientY: number;
    partPosition?: string;
    partName?: string;
    materialName?: string;
    planeAxes?: { ux: number; uy: number; vx: number; vy: number };
    isOccluded?: boolean;
  } | null>(null);
  const [calloutCustomText, setCalloutCustomText] = useState('');
  const [calloutCircleBadge, setCalloutCircleBadge] = useState(false);
  const [pendingInteriorPrompt, setPendingInteriorPrompt] = useState<{
    clientX: number;
    clientY: number;
    moduleId: string;
    groupId: string;
    axis: 'x' | 'y' | 'z';
    sign: 1 | -1;
    bayIndex: number;
    startFrac: number;
    offsetVec: Vec3Mm;
    crossedElements: InteriorCrossedElement[];
  } | null>(null);

  const [pendingNeighborInteriorPrompt, setPendingNeighborInteriorPrompt] = useState<{
    clientX: number;
    clientY: number;
    axis: 'x' | 'y' | 'z';
    sign: 1 | -1;
    neighbors: NeighborInteriorDimBatch[];
    projectFn: (p: Vec3Mm) => { sx: number; sy: number };
    scale: number;
    view: DrawingViewKey | 'sheet';
    viewPart?: 'carcass' | 'facades' | 'overview';
    queuedCrossedPrompt?: {
      clientX: number;
      clientY: number;
      moduleId: string;
      groupId: string;
      axis: 'x' | 'y' | 'z';
      sign: 1 | -1;
      bayIndex: number;
      startFrac: number;
      offsetVec: Vec3Mm;
      crossedElements: InteriorCrossedElement[];
    } | null;
  } | null>(null);

  const [draggingView, setDraggingView] = useState<{
    view: DrawingViewKey;
    startClientX: number;
    startClientY: number;
    origDx: number;
    origDy: number;
  } | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [printAlbumMode, setPrintAlbumMode] = useState(false);

  const fitToSheet = () => {
    setViewZoom(1);
    setViewPan({ x: 0, y: 0 });
  };

  const resetActiveToolState = () => {
    setDimPoints([]);
    setDimOffsetDrag(null);
    setReverseRefLine(null);
    setCalloutDrag(null);
    setPendingCallout(null);
    setPendingInteriorPrompt(null);
    setPendingRowLevelPrompt(null);
    setRapidDrag(null);
    setIsPickingNodeFocus(false);
  };

  useEffect(() => {
    if (!open && cascadeRafRef.current) {
      cancelAnimationFrame(cascadeRafRef.current);
      cascadeRafRef.current = 0;
      setRapidCascadeDims([]);
    }
    return () => {
      if (cascadeRafRef.current) {
        cancelAnimationFrame(cascadeRafRef.current);
        cascadeRafRef.current = 0;
      }
    };
  }, [open]);

  useEffect(() => {
    if (open) fitToSheet();
  }, [open, config.paperFormat, config.orientation, docType, assemblyModuleId, agreementSheet]);

  // Keyboard shortcuts inside Drawing Studio (Esc cancel, Del selected dim, Q radial menu, Space pan)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT'
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if (e.key === 'Escape') {
        setRadialMenu(null);
        setSelectedDimId(null);
        resetActiveToolState();
        setActiveTool('select');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDimId) {
        e.preventDefault();
        onDeleteDrawingDimension(selectedDimId);
        setSelectedDimId(null);
      } else if (
        (e.key.toLowerCase() === 'q' || e.key.toLowerCase() === 'й') &&
        lineSettings.useRadialMenu
      ) {
        e.preventDefault();
        setRadialMenu({ x: lastClientPosRef.current.x, y: lastClientPosRef.current.y });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [open, lineSettings.useRadialMenu, selectedDimId, onDeleteDrawingDimension]);

  const resolvedSection = useMemo<SectionConfig | null>(() => {
    if (selectedSectionId === '__active__') {
      if (activeSection.enabled) return { ...activeSection, enabled: true };
      const last = savedSections[savedSections.length - 1];
      return last ? { ...last.section, enabled: true } : null;
    }
    if (selectedSectionId) {
      const found = savedSections.find((s) => s.id === selectedSectionId);
      if (found) return { ...found.section, enabled: true };
    }
    return null;
  }, [selectedSectionId, activeSection, savedSections]);

  const assemblyData = useMemo(
    () => buildProjectAssemblySpecs(modules, priceConfig),
    [modules, priceConfig],
  );

  const bounds = useMemo(() => getRoomBounds(room), [room]);
  const poly = useMemo(() => getRoomPolygon(room), [room]);
  const walls = useMemo(() => getRoomWalls(room), [room]);

  const sheetSize = useMemo(() => {
    const base = config.paperFormat === 'A3' ? { long: 420, short: 297 } : { long: 297, short: 210 };
    return config.orientation === 'landscape'
      ? { w: base.long, h: base.short }
      : { w: base.short, h: base.long };
  }, [config.paperFormat, config.orientation]);

  const activeSheetKey = getSheetKey(docType, assemblyModuleId, agreementSheet);
  const isSheetDeleted = deletedSheetKeys.includes(activeSheetKey);

  const getNodeStateForSheet = (sheetKey: string): SheetNodeState => {
    const saved = sheetNodeStates[sheetKey];
    if (saved) return saved;
    const isPerModuleAssembly =
      sheetKey.startsWith('assembly:') && sheetKey !== 'assembly:__overview__';
    const defaultDia =
      resolvedSection?.enabled && resolvedSection.localDiameterMm
        ? Math.max(80, Math.min(500, Math.round(resolvedSection.localDiameterMm * 0.45)))
        : 220;
    const defaultEnabled = isPerModuleAssembly
      ? configsByDoc.assembly.showSectionDetail
      : Boolean(
          configsByDoc[docType].showSectionDetail &&
            resolvedSection?.enabled &&
            resolvedSection.mode === 'local',
        );
    return {
      enabled: defaultEnabled,
      diameterMm: defaultDia,
    };
  };

  const activeNodeState = getNodeStateForSheet(activeSheetKey);

  const thinMm = pxToPaperMm(lineSettings.thinLinePx);
  const mainMm = pxToPaperMm(lineSettings.mainLinePx);
  const axonMode: AxonDisplayMode = config.axonDisplayMode ?? 'hidden-thin';

  // Compact Paper Frame & Zones
  const layout = useMemo(() => {
    const frameX = 10;
    const frameY = 6;
    const frameW = sheetSize.w - 16;
    const frameH = sheetSize.h - 12;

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
        const sw = config.paperFormat === 'A3' ? 105 : 80;
        const sh =
          config.stampPosition === 'bottom-full' || config.stampPosition === 'bottom-right'
            ? frameH - stampH
            : frameH;
        specRect = { x: frameX + frameW - sw, y: frameY, w: sw, h: sh };
        drawW = frameW - sw;
        if (config.stampPosition === 'bottom-full') drawH = frameH - stampH;
      } else if (config.specPosition === 'bottom') {
        const sh = Math.min(52, 16 + modules.length * 5.6);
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
    const cols = views.length === 1 ? 1 : 2;
    const rows = Math.ceil(views.length / cols);
    const cellW = drawArea.w / cols;
    const cellH = drawArea.h / rows;

    const viewBoxes: Partial<Record<DrawingViewKey, { x: number; y: number; w: number; h: number }>> =
      {};
    views.forEach((v, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const off = config.viewOffsets[v] ?? { dx: 0, dy: 0 };
      viewBoxes[v] = {
        x: drawArea.x + c * cellW + off.dx,
        y: drawArea.y + r * cellH + off.dy,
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
      viewBoxes,
    };
  }, [sheetSize, config, docType, modules.length]);

  const { scaleFactor, scaleLabel } = useMemo(() => {
    if (config.scaleMode !== 'auto') {
      const denom = Number(config.scaleMode.split(':')[1]) || 25;
      return { scaleFactor: 1 / denom, scaleLabel: config.scaleMode };
    }
    const views =
      config.enabledViews.length > 0 ? config.enabledViews : (['top'] as DrawingViewKey[]);
    const cols = views.length === 1 ? 1 : 2;
    const rows = Math.ceil(views.length / cols);
    const cellW = layout.drawArea.w / cols - 26;
    const cellH = layout.drawArea.h / rows - 26;
    const maxSpanX = Math.max(bounds.width, bounds.depth, 1000);
    const maxSpanY = Math.max(bounds.depth, room.height, 1000);
    const s = Math.min(cellW / maxSpanX, cellH / maxSpanY);
    const niceDenom = Math.max(10, Math.round(1 / s / 5) * 5);
    return { scaleFactor: s, scaleLabel: `1:${niceDenom}` };
  }, [config.scaleMode, config.enabledViews, layout.drawArea, bounds, room.height]);

  const getViewProjector = (view: DrawingViewKey) => {
    const box = layout.viewBoxes[view];
    if (!box) return null;
    const cx = box.x + box.w * 0.5;
    const cy = box.y + box.h * 0.54;
    const midX = (bounds.minX + bounds.maxX) * 0.5;
    const midY = room.height * 0.5;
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
  };

  // Precompute snap candidates for Agreement views
  const agreementSnapCandidates = useMemo(() => {
    if (docType !== 'agreement') return [] as SnapCandidate[];
    const pts3D: Array<{
      x: number;
      y: number;
      z: number;
      kind: 'corner' | 'mid' | 'center';
      label: string;
    }> = [];
    for (const p of poly) {
      pts3D.push({ x: p.x, y: 0, z: p.z, kind: 'corner', label: 'Угол стены' });
      pts3D.push({ x: p.x, y: room.height, z: p.z, kind: 'corner', label: 'Верх угла' });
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
    for (const view of config.enabledViews) {
      const proj = getViewProjector(view);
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
  }, [docType, poly, walls, room.height, modules, config.enabledViews, layout, scaleFactor]);

  if (!open) return null;

  const isRapidDimTool =
    activeTool === 'dim-rapid-overall' || activeTool === 'dim-rapid-interior';
  const isDimTool = activeTool.startsWith('dim-') && !isRapidDimTool;
  const activeDimKind: DrawingDimensionKind =
    activeTool === 'dim-reverse'
      ? 'reverse'
      : activeTool === 'dim-chain'
        ? 'chain'
        : activeTool === 'dim-baseline'
          ? 'baseline'
          : activeTool === 'dim-radial'
            ? 'radial'
            : activeTool === 'dim-diameter'
              ? 'diameter'
              : 'linear';

  const currentDocDims = drawingDimensions.filter(
    (d) =>
      d.docType === docType &&
      (docType !== 'agreement' || (d.agreementSheet ?? 'with-facades') === agreementSheet) &&
      (docType !== 'assembly' || !d.moduleId || d.moduleId === assemblyModuleId),
  );

  const currentDocCallouts = drawingCallouts.filter(
    (c) =>
      c.docType === docType &&
      (docType !== 'agreement' || (c.agreementSheet ?? 'with-facades') === agreementSheet) &&
      (docType !== 'assembly' || !c.moduleId || c.moduleId === assemblyModuleId),
  );

  const clientToPaperCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    return {
      sx: ((clientX - rect.left) / rect.width) * sheetSize.w,
      sy: ((clientY - rect.top) / rect.height) * sheetSize.h,
    };
  };

  const getAllSnapCandidates = (): SnapCandidate[] => {
    if (docType === 'agreement') return agreementSnapCandidates;
    if (docType === 'assembly') {
      return assemblySnapPointsRef.current.map((sp) => ({
        sx: sp.sx,
        sy: sp.sy,
        kind: sp.kind,
        label: sp.label,
        p3: sp.p3,
        paperPerRealMm: sp.paperPerRealMm,
        view: 'iso' as const,
        viewPart: sp.viewPart,
      }));
    }
    return [];
  };

  const findNearestSnap = (sx: number, sy: number): SnapCandidate => {
    const candidates = getAllSnapCandidates();
    let best: SnapCandidate | null = null;
    let bestDist = Math.max(1.4, 4.8 / Math.max(0.6, viewZoom));
    for (const c of candidates) {
      const d = Math.hypot(c.sx - sx, c.sy - sy);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best) return best;

    if (docType === 'agreement') {
      for (const view of config.enabledViews) {
        const proj = getViewProjector(view);
        if (!proj) continue;
        const { box, unproject, viewScale } = proj;
        if (sx >= box.x && sx <= box.x + box.w && sy >= box.y && sy <= box.y + box.h) {
          return { sx, sy, p3: unproject(sx, sy), paperPerRealMm: viewScale, view };
        }
      }
    }
    return { sx, sy, view: 'sheet' };
  };

  const findNearestFocusSnap = (sx: number, sy: number): ModuleFocusSnapPoint | null => {
    let best: ModuleFocusSnapPoint | null = null;
    let bestDist = Math.max(2.0, 6.5 / Math.max(0.6, viewZoom));
    for (const sp of focusSnapPointsRef.current) {
      const d = Math.hypot(sp.sx - sx, sp.sy - sy);
      if (d < bestDist) {
        bestDist = d;
        best = sp;
      }
    }
    return best;
  };

  const hitTestPartBox = (sx: number, sy: number): PartHitBox | null => {
    let best: PartHitBox | null = null;
    let bestArea = Infinity;
    for (const hb of partHitBoxesRef.current) {
      if (
        sx >= hb.sx - 1.5 &&
        sx <= hb.sx + hb.sw + 1.5 &&
        sy >= hb.sy - 1.5 &&
        sy <= hb.sy + hb.sh + 1.5
      ) {
        const area = hb.sw * hb.sh;
        if (area < bestArea) {
          bestArea = area;
          best = hb;
        }
      }
    }
    return best;
  };

  const getViewOffsetSnapshot = (
    view: DrawingViewKey | 'sheet',
    viewPart?: 'carcass' | 'facades' | 'overview',
  ) => {
    if (docType === 'agreement' && view !== 'sheet') {
      const off = config.viewOffsets[view] ?? { dx: 0, dy: 0 };
      return { dx: off.dx, dy: off.dy };
    }
    if (docType === 'assembly' && viewPart) {
      const off =
        viewPart === 'carcass'
          ? activeNodeState.carcassOffset
          : viewPart === 'facades'
            ? activeNodeState.facadesOffset
            : activeNodeState.overviewOffset;
      return { dx: off?.dx ?? 0, dy: off?.dy ?? 0 };
    }
    return { dx: 0, dy: 0 };
  };

  const getDimRenderShift = (dim: DrawingDimension) => {
    if (docType === 'agreement' && dim.view !== 'sheet') {
      const cur = config.viewOffsets[dim.view] ?? { dx: 0, dy: 0 };
      return {
        dx: cur.dx - (dim.anchorOffsetDx ?? 0),
        dy: cur.dy - (dim.anchorOffsetDy ?? 0),
      };
    }
    if (docType === 'assembly' && dim.viewPart) {
      const cur =
        dim.viewPart === 'carcass'
          ? activeNodeState.carcassOffset
          : dim.viewPart === 'facades'
            ? activeNodeState.facadesOffset
            : activeNodeState.overviewOffset;
      return {
        dx: (cur?.dx ?? 0) - (dim.anchorOffsetDx ?? 0),
        dy: (cur?.dy ?? 0) - (dim.anchorOffsetDy ?? 0),
      };
    }
    return { dx: 0, dy: 0 };
  };

  const getDimSlideNormal = (dim: DrawingDimension): { ux: number; uy: number } => {
    const lock = dim.axisLock ?? 'auto';
    if (lock === 'h') return { ux: 0, uy: 1 };
    if (lock === 'v') return { ux: 1, uy: 0 };
    if (dim.extDir) return dim.extDir;
    const p0 = dim.points[0];
    const p1 = dim.points[dim.points.length - 1];
    if (!p0 || !p1) return { ux: 0, uy: 1 };
    const dx = p1.sx - p0.sx;
    const dy = p1.sy - p0.sy;
    const len = Math.hypot(dx, dy) || 1;
    return { ux: -dy / len, uy: dx / len };
  };

  const commitDimPoints = (
    pts: SnapCandidate[],
    overrideKind?: DrawingDimensionKind,
    overrideOffsetMm?: number,
    overrideExtDir?: { ux: number; uy: number },
    overrideCustomText?: string,
    overrideAxisLock?: 'auto' | 'h' | 'v',
  ) => {
    if (pts.length < 2) return;
    const kind = overrideKind ?? activeDimKind;
    const scaleOverride = pts[0].paperPerRealMm ?? pts[1].paperPerRealMm;
    const viewPart = pts[0].viewPart ?? pts[1].viewPart;
    const offSnap = getViewOffsetSnapshot(pts[0].view, viewPart);
    const id = `gdim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const dim: DrawingDimension = {
      id,
      docType,
      agreementSheet: docType === 'agreement' ? agreementSheet : undefined,
      moduleId: docType === 'assembly' ? assemblyModuleId : undefined,
      kind,
      view: pts[0].view,
      viewPart,
      anchorOffsetDx: offSnap.dx,
      anchorOffsetDy: offSnap.dy,
      points: pts.map((p): DrawingDimPoint => ({ sx: p.sx, sy: p.sy, p3: p.p3 })),
      offsetMm:
        overrideOffsetMm ??
        (kind === 'linear' || kind === 'chain' || kind === 'baseline' || kind === 'reverse'
          ? dimOffsetMm
          : 0),
      extDir: overrideExtDir,
      axisLock: overrideAxisLock ?? dimAxisLock,
      paperPerRealMm: scaleOverride,
      customText: overrideCustomText,
    };
    onAddDrawingDimension(dim);
    setSelectedDimId(id);
    setDimPoints([]);
    setDimOffsetDrag(null);
    setReverseRefLine(null);
  };

  const findRapidHitAtPaper = (sx: number, sy: number) => {
    if (docType !== 'agreement') return null;
    for (const view of config.enabledViews) {
      if (view === 'iso') continue;
      const proj = getViewProjector(view);
      if (!proj) continue;
      const { box, project, unproject, viewScale } = proj;
      if (sx < box.x || sx > box.x + box.w || sy < box.y || sy > box.y + box.h) continue;
      for (const m of modules) {
        if (!m.visible) continue;
        const mb = getModuleBounds(m);
        const a = project({ x: mb.minX, y: mb.minY, z: mb.minZ });
        const b = project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ });
        const rx = Math.min(a.sx, b.sx) - 1.5;
        const ry = Math.min(a.sy, b.sy) - 1.5;
        const rx2 = Math.max(a.sx, b.sx) + 1.5;
        const ry2 = Math.max(a.sy, b.sy) + 1.5;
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
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const mx = e.clientX - (rect.left + rect.width * 0.5);
    const my = e.clientY - (rect.top + rect.height * 0.5);
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    const nextZoom = Math.max(0.4, Math.min(6.0, Number((viewZoom * factor).toFixed(3))));
    const ratio = nextZoom / viewZoom;
    setViewPan({
      x: mx - (mx - viewPan.x) * ratio,
      y: my - (my - viewPan.y) * ratio,
    });
    setViewZoom(nextZoom);
  };

  const handleWrapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || (e.button === 0 && (activeTool === 'pan' || spacePressed))) {
      e.preventDefault();
      setPanDrag({
        startX: e.clientX,
        startY: e.clientY,
        origPanX: viewPan.x,
        origPanY: viewPan.y,
      });
    }
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || activeTool === 'pan' || spacePressed) return;
    if (e.button !== 0) return;

    const pt = clientToPaperCoords(e.clientX, e.clientY);

    if (isPickingNodeFocus && docType === 'assembly' && assemblyModuleId !== '__overview__') {
      e.stopPropagation();
      if (pt) {
        const snap = findNearestFocusSnap(pt.sx, pt.sy);
        if (snap) {
          onUpdateSheetNodeState(activeSheetKey, {
            ...activeNodeState,
            enabled: true,
            focusLocal: snap.local,
          });
          setIsPickingNodeFocus(false);
          setHoverFocusSnap(null);
        } else {
          setIsPickingNodeFocus(false);
          setHoverFocusSnap(null);
        }
      }
      return;
    }

    // Rapid Overall / Rapid Interior Dimension Drag
    if (isRapidDimTool && pt) {
      setPendingRowLevelPrompt(null);
      setPendingNeighborInteriorPrompt(null);
      setPendingInteriorPrompt(null);
      const hit = findRapidHitAtPaper(pt.sx, pt.sy);
      if (hit) {
        e.stopPropagation();
        setRapidDrag({
          mode: activeTool === 'dim-rapid-interior' ? 'rapid-interior' : 'rapid-overall',
          mod: hit.mod,
          view: hit.view,
          startWorld: hit.startWorld,
          hitNormalWorld: hit.hitNormalWorld,
          curWorld: hit.startWorld,
          scale: hit.scale,
          projectFn: hit.projectFn,
          unprojectFn: hit.unprojectFn,
        });
        return;
      }
      // Click empty sheet cancels back to select
      resetActiveToolState();
      setActiveTool('select');
      return;
    }

    // Quick Alt+LMB callout trigger even from select tool
    if (activeTool === 'callout' || (activeTool === 'select' && e.altKey)) {
      if (!pt) return;
      const hit = hitTestPartBox(pt.sx, pt.sy);
      if (activeTool === 'callout' && !hit) {
        resetActiveToolState();
        setActiveTool('select');
        return;
      }
      if (hit) {
        e.stopPropagation();
        setPendingCallout(null);
        setCalloutDrag({
          anchorX: pt.sx,
          anchorY: pt.sy,
          shelfX: pt.sx + 10,
          shelfY: pt.sy - 8,
          partPosition: hit.partPosition,
          partName: hit.partName,
          materialName: hit.materialName,
          planeAxes: hit.planeAxes,
          isOccluded: hit.isOccluded,
          hitFound: true,
        });
      }
      return;
    }

    if (activeTool === 'select') {
      setSelectedDimId(null);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    lastClientPosRef.current = { x: e.clientX, y: e.clientY };
    const pt = clientToPaperCoords(e.clientX, e.clientY);
    if (pt) setPointerPaper(pt);
    const wrap = canvasWrapRef.current;
    if (wrap) {
      const wr = wrap.getBoundingClientRect();
      setPointerRelWrap({ x: e.clientX - wr.left, y: e.clientY - wr.top });
    }

    if (panDrag) {
      setViewPan({
        x: panDrag.origPanX + (e.clientX - panDrag.startX),
        y: panDrag.origPanY + (e.clientY - panDrag.startY),
      });
      return;
    }

    if (dimSlideDrag && pt) {
      const delta =
        (pt.sx - dimSlideDrag.startPaperX) * dimSlideDrag.ux +
        (pt.sy - dimSlideDrag.startPaperY) * dimSlideDrag.uy;
      onUpdateDrawingDimension?.(dimSlideDrag.id, {
        offsetMm: Number((dimSlideDrag.origOffsetMm + delta).toFixed(1)),
      });
      return;
    }

    if (rapidDrag && pt) {
      setRapidDrag((prev) =>
        prev ? { ...prev, curWorld: prev.unprojectFn(pt.sx, pt.sy) } : null,
      );
      return;
    }

    if (draggingViewPart && pt) {
      const dx = Math.round((draggingViewPart.origDx + (pt.sx - draggingViewPart.startPaperX)) * 10) / 10;
      const dy = Math.round((draggingViewPart.origDy + (pt.sy - draggingViewPart.startPaperY)) * 10) / 10;
      const field =
        draggingViewPart.part === 'carcass'
          ? 'carcassOffset'
          : draggingViewPart.part === 'facades'
            ? 'facadesOffset'
            : 'overviewOffset';
      onUpdateSheetNodeState(activeSheetKey, {
        ...activeNodeState,
        [field]: { dx, dy },
      });
      return;
    }

    if (draggingContourCallout && pt) {
      const proj = projectPointOntoRectPerimeter(draggingContourCallout.rect, pt.sx, pt.sy);
      onUpdateSheetNodeState(activeSheetKey, {
        ...activeNodeState,
        calloutContourPos: {
          ...(activeNodeState.calloutContourPos ?? {}),
          [draggingContourCallout.key]: proj.s,
        },
      });
      return;
    }

    if (draggingInset && pt) {
      const nx = draggingInset.origCenterX + (pt.sx - draggingInset.startPaperX);
      const ny = draggingInset.origCenterY + (pt.sy - draggingInset.startPaperY);
      onUpdateSheetNodeState(activeSheetKey, {
        ...activeNodeState,
        insetPos: { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) },
      });
      return;
    }

    if ((draggingFocus || isPickingNodeFocus) && pt) {
      const snap = findNearestFocusSnap(pt.sx, pt.sy);
      setHoverFocusSnap(snap);
      if (draggingFocus && snap) {
        onUpdateSheetNodeState(activeSheetKey, {
          ...activeNodeState,
          focusLocal: snap.local,
        });
      }
      return;
    }

    if (calloutDrag && pt) {
      setCalloutDrag((prev) => (prev ? { ...prev, shelfX: pt.sx, shelfY: pt.sy } : null));
      return;
    }

    if (draggingView) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const scaleX = sheetSize.w / Math.max(1, rect.width);
      const scaleY = sheetSize.h / Math.max(1, rect.height);
      const dx = draggingView.origDx + (e.clientX - draggingView.startClientX) * scaleX;
      const dy = draggingView.origDy + (e.clientY - draggingView.startClientY) * scaleY;
      updateConfig({
        ...config,
        viewOffsets: {
          ...config.viewOffsets,
          [draggingView.view]: { dx: Math.round(dx), dy: Math.round(dy) },
        },
      });
      return;
    }

    if (draggingNoteId) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const xPct = Math.max(5, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(5, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
      updateConfig({
        ...config,
        annotations: config.annotations.map((n) =>
          n.id === draggingNoteId ? { ...n, xPct, yPct } : n,
        ),
      });
      return;
    }

    // Step 3 preview for Linear Dim: move cursor to place offset line neatly along iso/ortho face
    if (dimOffsetDrag && pt) {
      const isIso = docType === 'assembly' || dimOffsetDrag.p1.view === 'iso';
      const { extDir, offsetMm } = computeSmartExtOffset(
        dimOffsetDrag.p1,
        dimOffsetDrag.p2,
        pt,
        isIso,
        dimAxisLock,
      );
      setDimOffsetDrag((prev) => (prev ? { ...prev, extDir, offsetMm } : null));
      return;
    }

    // Reverse Linear Dim step 2: adjust reference line before locking
    if (
      activeTool === 'dim-reverse' &&
      dimPoints.length === 1 &&
      (!reverseRefLine || !reverseRefLine.locked) &&
      pt
    ) {
      const isIso = docType === 'assembly' || dimPoints[0].view === 'iso';
      const ref = computeReverseRefLine(dimPoints[0], pt, isIso, dimAxisLock);
      setReverseRefLine({ ...ref, locked: false });
      return;
    }

    if ((isDimTool || (activeTool === 'select' && e.shiftKey)) && pt) {
      setDimHover(findNearestSnap(pt.sx, pt.sy));
    } else if (dimHover) {
      setDimHover(null);
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    setPanDrag(null);
    setDimSlideDrag(null);
    setDraggingInset(null);
    setDraggingFocus(false);
    setDraggingView(null);
    setDraggingViewPart(null);
    setDraggingContourCallout(null);
    setDraggingNoteId(null);

    if (rapidDrag) {
      const dragDist = Math.hypot(
        rapidDrag.curWorld.x - rapidDrag.startWorld.x,
        rapidDrag.curWorld.y - rapidDrag.startWorld.y,
        rapidDrag.curWorld.z - rapidDrag.startWorld.z,
      );
      if (dragDist >= 15) {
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
          const midPaper = {
            sx: (s1.sx + s2.sx) * 0.5,
            sy: (s1.sy + s2.sy) * 0.5,
          };
          const extDx = sOff.sx - midPaper.sx;
          const extDy = sOff.sy - midPaper.sy;
          const extLen = Math.hypot(extDx, extDy) || 1;
          const extDir = { ux: extDx / extLen, uy: extDy / extLen };
          const offPaperMm = Number(Math.max(4, res.offsetMm * rapidDrag.scale).toFixed(1));
          commitDimPoints(
            [
              {
                sx: s1.sx,
                sy: s1.sy,
                p3: res.p1,
                paperPerRealMm: rapidDrag.scale,
                view: rapidDrag.view,
                viewPart: rapidDrag.viewPart,
              },
              {
                sx: s2.sx,
                sy: s2.sy,
                p3: res.p2,
                paperPerRealMm: rapidDrag.scale,
                view: rapidDrag.view,
                viewPart: rapidDrag.viewPart,
              },
            ],
            'linear',
            offPaperMm,
            extDir,
            undefined,
            'auto',
          );
          playDimensionCascadeNote(0, 1);

          const rowItems = computeRowLevelOverallDims(rapidDrag.mod, modules, res);
          if (rowItems.length > 0) {
            const offSnap = getViewOffsetSnapshot(rapidDrag.view, rapidDrag.viewPart);
            const anchorOffWorld = {
              x: res.p1.x + res.offsetVec.x * res.offsetMm,
              y: res.p1.y + res.offsetVec.y * res.offsetMm,
              z: res.p1.z + res.offsetVec.z * res.offsetMm,
            };
            const sAnchorOff = rapidDrag.projectFn(anchorOffWorld);
            const rowDims: DrawingDimension[] = rowItems
              .map((it, idx): DrawingDimension | null => {
                const ms1 = rapidDrag.projectFn(it.p1);
                const ms2 = rapidDrag.projectFn(it.p2);
                const spanPaper = Math.hypot(ms2.sx - ms1.sx, ms2.sy - ms1.sy);
                if (spanPaper < 1.2) return null;
                const mMid = { sx: (ms1.sx + ms2.sx) * 0.5, sy: (ms1.sy + ms2.sy) * 0.5 };
                const projectedPaperOff =
                  (sAnchorOff.sx - mMid.sx) * extDir.ux +
                  (sAnchorOff.sy - mMid.sy) * extDir.uy;
                const finalOffPaper = Number(
                  Math.max(3, Math.abs(projectedPaperOff) > 1 ? projectedPaperOff : it.offsetMm * rapidDrag.scale).toFixed(1),
                );
                return {
                  id: `gdim_row_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
                  docType,
                  moduleId: docType === 'assembly' ? assemblyModuleId : undefined,
                  kind: 'linear',
                  view: rapidDrag.view,
                  viewPart: rapidDrag.viewPart,
                  anchorOffsetDx: offSnap.dx,
                  anchorOffsetDy: offSnap.dy,
                  points: [
                    { sx: ms1.sx, sy: ms1.sy, p3: it.p1 },
                    { sx: ms2.sx, sy: ms2.sy, p3: it.p2 },
                  ],
                  offsetMm: finalOffPaper,
                  extDir,
                  axisLock: 'auto',
                  paperPerRealMm: rapidDrag.scale,
                };
              })
              .filter((d): d is DrawingDimension => d !== null);

            if (rowDims.length > 0) {
              setPendingRowLevelPrompt({
                clientX: e.clientX,
                clientY: e.clientY,
                dims: rowDims,
              });
            }
          }
        } else {
          const chain = computeInteriorFillChain(
            rapidDrag.mod,
            rapidDrag.startWorld,
            rapidDrag.curWorld,
          );
          if (chain.firstSizeAppeared && chain.fullSegments.length > 0) {
            const groupId = `int2d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const anchorCustomPayload: Array<Omit<CustomDimension, 'id'>> = chain.fullSegments.map(
              (seg) => ({
                p1: seg.p1,
                p2: seg.p2,
                kind: 'linear',
                offsetVec: chain.offsetVec,
                offsetMm: 0,
                moduleId: rapidDrag.mod.id,
                customText: `${seg.lengthMm}`,
                interiorMeta: {
                  groupId,
                  axis: chain.axis,
                  sign: chain.sign,
                  bayIndex: chain.bayIndex,
                  startFrac: chain.startFrac,
                  role: 'gap',
                },
              }),
            );

            let queuedCrossedPrompt: NonNullable<typeof pendingNeighborInteriorPrompt>['queuedCrossedPrompt'] = null;
            if (chain.fullCrossedElements.length > 0) {
              queuedCrossedPrompt = {
                clientX: e.clientX,
                clientY: e.clientY,
                moduleId: rapidDrag.mod.id,
                groupId,
                axis: chain.axis,
                sign: chain.sign,
                bayIndex: chain.bayIndex,
                startFrac: chain.startFrac,
                offsetVec: chain.offsetVec,
                crossedElements: chain.fullCrossedElements,
              };
            }

            const neighbors = computeNeighborInteriorDims(
              rapidDrag.mod,
              modules,
              chain.axis,
              chain.sign,
              chain.bayIndex,
            );
            const dragSnapshot = rapidDrag;

            const showPostCommitDialogs = () => {
              if (neighbors.length > 0) {
                setPendingNeighborInteriorPrompt({
                  clientX: e.clientX,
                  clientY: e.clientY,
                  axis: chain.axis,
                  sign: chain.sign,
                  neighbors,
                  projectFn: dragSnapshot.projectFn,
                  scale: dragSnapshot.scale,
                  view: dragSnapshot.view,
                  viewPart: dragSnapshot.viewPart,
                  queuedCrossedPrompt,
                });
              } else if (queuedCrossedPrompt) {
                setPendingInteriorPrompt(queuedCrossedPrompt);
              }
            };

            const commitAnchorTo3DAnd2D = () => {
              if (onAddCustomDimensionsBatch) {
                onAddCustomDimensionsBatch(anchorCustomPayload);
              } else {
                anchorCustomPayload.forEach((d) => onAddCustomDimension(d.p1, d.p2, d));
              }
            };

            if (anchorCustomPayload.length === 1) {
              playInteriorCascadeNote(0, 1);
              commitAnchorTo3DAnd2D();
              showPostCommitDialogs();
            } else {
              if (cascadeRafRef.current) cancelAnimationFrame(cascadeRafRef.current);
              const startBase = performance.now();
              const staggerMs = 95;
              const durationMs = 240;
              const played = new Array<boolean>(anchorCustomPayload.length).fill(false);

              const animPairs = chain.fullSegments.map((seg) => ({
                s1: dragSnapshot.projectFn(seg.p1),
                s2: dragSnapshot.projectFn(seg.p2),
                p1: seg.p1,
                p2: seg.p2,
                text: `${seg.lengthMm}`,
              }));

              const tickAnchor2D = () => {
                const now = performance.now();
                let allDone = true;
                const visible: DrawingDimension[] = [];

                animPairs.forEach((ap, idx) => {
                  const st = startBase + idx * staggerMs;
                  if (now >= st) {
                    if (!played[idx]) {
                      played[idx] = true;
                      playInteriorCascadeNote(idx, animPairs.length);
                    }
                    const t = Math.min(1, (now - st) / durationMs);
                    if (t < 1) allDone = false;
                    const eased = Math.max(0.08, 1 - Math.pow(1 - t, 3));
                    visible.push({
                      id: `__casc_int_${idx}__`,
                      docType,
                      kind: 'linear',
                      view: dragSnapshot.view,
                      viewPart: dragSnapshot.viewPart,
                      points: [
                        { sx: ap.s1.sx, sy: ap.s1.sy, p3: ap.p1 },
                        {
                          sx: ap.s1.sx + (ap.s2.sx - ap.s1.sx) * eased,
                          sy: ap.s1.sy + (ap.s2.sy - ap.s1.sy) * eased,
                          p3: ap.p2,
                        },
                      ],
                      offsetMm: 0,
                      axisLock: 'auto',
                      paperPerRealMm: dragSnapshot.scale,
                      customText: ap.text,
                    });
                  } else {
                    allDone = false;
                  }
                });

                setRapidCascadeDims(visible);

                if (!allDone) {
                  cascadeRafRef.current = requestAnimationFrame(tickAnchor2D);
                } else {
                  cascadeRafRef.current = 0;
                  setRapidCascadeDims([]);
                  playInteriorCompleteChime();
                  commitAnchorTo3DAnd2D();
                  showPostCommitDialogs();
                }
              };

              cascadeRafRef.current = requestAnimationFrame(tickAnchor2D);
            }
          }
        }
      }
      setRapidDrag(null);
    }

    if (calloutDrag) {
      const pt = clientToPaperCoords(e.clientX, e.clientY);
      const finalShelfX = pt?.sx ?? calloutDrag.shelfX;
      const finalShelfY = pt?.sy ?? calloutDrag.shelfY;
      const dist = Math.hypot(finalShelfX - calloutDrag.anchorX, finalShelfY - calloutDrag.anchorY);
      const sx = dist < 3 ? calloutDrag.anchorX + 12 : finalShelfX;
      const sy = dist < 3 ? calloutDrag.anchorY - 10 : finalShelfY;
      setPendingCallout({
        anchorX: calloutDrag.anchorX,
        anchorY: calloutDrag.anchorY,
        shelfX: sx,
        shelfY: sy,
        clientX: e.clientX,
        clientY: e.clientY,
        partPosition: calloutDrag.partPosition,
        partName: calloutDrag.partName,
        materialName: calloutDrag.materialName,
        planeAxes: calloutDrag.planeAxes,
        isOccluded: calloutDrag.isOccluded,
      });
      setCalloutCustomText(calloutDrag.partName || '');
      setCalloutDrag(null);
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (spacePressed || activeTool === 'pan' || isPickingNodeFocus || isRapidDimTool) return;
    const pt = clientToPaperCoords(e.clientX, e.clientY);
    if (!pt) return;

    // Quick Shift+Click starts Linear Dimension directly from Select mode
    if (activeTool === 'select' && e.shiftKey) {
      const snap = findNearestSnap(pt.sx, pt.sy);
      if (snap.kind || snap.view !== 'sheet') {
        setActiveTool('dim-linear');
        setDimPoints([snap]);
      }
      return;
    }

    if (!isDimTool) {
      if (activeTool === 'select') {
        setSelectedModId(null);
        setSelectedDimId(null);
      }
      return;
    }

    // Step 3 commit for Linear Dimension
    if (activeDimKind === 'linear' && dimOffsetDrag) {
      commitDimPoints(
        [dimOffsetDrag.p1, dimOffsetDrag.p2],
        'linear',
        Number(dimOffsetDrag.offsetMm.toFixed(1)),
        dimOffsetDrag.extDir,
      );
      return;
    }

    const snap = findNearestSnap(pt.sx, pt.sy);
    const hitRealGeometry = Boolean(snap.kind);

    // Click empty sheet background cancels idle command back to Select
    if (!hitRealGeometry && dimPoints.length === 0 && !dimOffsetDrag && !reverseRefLine) {
      resetActiveToolState();
      setActiveTool('select');
      return;
    }

    if (activeDimKind === 'linear') {
      if (dimPoints.length === 0) {
        setDimPoints([snap]);
      } else {
        const dist = Math.hypot(snap.sx - dimPoints[0].sx, snap.sy - dimPoints[0].sy);
        if (dist >= 1.2) {
          const isIso = docType === 'assembly' || dimPoints[0].view === 'iso';
          const initial = computeSmartExtOffset(dimPoints[0], snap, pt, isIso, dimAxisLock);
          setDimOffsetDrag({
            p1: dimPoints[0],
            p2: snap,
            extDir: initial.extDir,
            offsetMm: Math.abs(initial.offsetMm) < 2 ? 6 : initial.offsetMm,
          });
          setDimPoints([]);
        } else {
          setDimPoints([]);
        }
      }
      return;
    }

    if (activeDimKind === 'reverse') {
      if (dimPoints.length === 0) {
        setDimPoints([snap]);
        setReverseRefLine(null);
        return;
      }
      if (reverseRefLine && !reverseRefLine.locked) {
        // Click 2: lock reference line offset & direction
        setReverseRefLine({ ...reverseRefLine, locked: true });
        return;
      }
      if (!hitRealGeometry && dimPoints.length >= 2 && reverseRefLine) {
        // Click empty area finishes reverse chain!
        commitDimPoints(dimPoints, 'reverse', reverseRefLine.offsetMm, reverseRefLine.extDir);
        return;
      }
      if (!hitRealGeometry && dimPoints.length < 2) {
        resetActiveToolState();
        setActiveTool('select');
        return;
      }
      setDimPoints((prev) => [...prev, snap]);
      return;
    }

    if (activeDimKind === 'radial' || activeDimKind === 'diameter') {
      if (dimPoints.length === 0) {
        setDimPoints([snap]);
      } else {
        const dist = Math.hypot(snap.sx - dimPoints[0].sx, snap.sy - dimPoints[0].sy);
        if (dist >= 1.2) {
          commitDimPoints([dimPoints[0], snap]);
        } else {
          setDimPoints([]);
        }
      }
      return;
    }

    // chain or baseline
    if (!hitRealGeometry && dimPoints.length >= 2) {
      commitDimPoints(dimPoints);
      return;
    }
    setDimPoints((prev) => [...prev, snap]);
  };

  const handleSvgContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    if (
      (activeDimKind === 'chain' || activeDimKind === 'baseline' || activeDimKind === 'reverse') &&
      dimPoints.length >= 2
    ) {
      commitDimPoints(
        dimPoints,
        activeDimKind,
        activeDimKind === 'reverse' ? reverseRefLine?.offsetMm : undefined,
        activeDimKind === 'reverse' ? reverseRefLine?.extDir : undefined,
      );
      return;
    }
    if (lineSettings.useRadialMenu) {
      setRadialMenu({ x: e.clientX, y: e.clientY });
    }
  };

  const commitCalloutChoice = (source: DrawingCalloutSource, textValue: string) => {
    if (!pendingCallout) return;
    const trimmed = textValue.trim();
    if (!trimmed) return;
    const callout: DrawingCallout = {
      id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      docType,
      agreementSheet: docType === 'agreement' ? agreementSheet : undefined,
      moduleId: docType === 'assembly' ? assemblyModuleId : undefined,
      anchorX: pendingCallout.anchorX,
      anchorY: pendingCallout.anchorY,
      shelfX: pendingCallout.shelfX,
      shelfY: pendingCallout.shelfY,
      shelfDir: pendingCallout.shelfX >= pendingCallout.anchorX ? 'right' : 'left',
      text: trimmed,
      sourceKind: source,
      isCircleBadge: source === 'position' && calloutCircleBadge,
      partPosition: pendingCallout.partPosition,
      partName: pendingCallout.partName,
      materialName: pendingCallout.materialName,
      planeAxes: pendingCallout.planeAxes,
      isOccluded: pendingCallout.isOccluded,
    };
    onAddDrawingCallout(callout);
    setPendingCallout(null);
  };

  const toggleView = (view: DrawingViewKey) => {
    const exists = config.enabledViews.includes(view);
    if (exists && config.enabledViews.length === 1) return;
    const next = exists
      ? config.enabledViews.filter((v) => v !== view)
      : [...config.enabledViews, view];
    updateConfig({ ...config, enabledViews: next });
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const str = serializer.serializeToString(svgRef.current);
    const blob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName || 'чертеж'}_${docType}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const str = serializer.serializeToString(svgRef.current);
    const img = new Image();
    const blob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = sheetSize.w * 7;
      canvas.height = sheetSize.h * 7;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${projectName || 'чертеж'}_${docType}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const activeAgreementOrder = AGREEMENT_SHEETS.map((s) => s.id).filter(
    (id) => !deletedSheetKeys.includes(`agreement:${id}`),
  );

  const activeAssemblyOrder = [
    '__overview__',
    ...assemblyData.moduleSpecs.map((s) => s.module.id),
  ].filter((id) => !deletedSheetKeys.includes(`assembly:${id}`));

  const handlePrintAllAlbum = () => {
    setPrintAlbumMode(true);
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintAlbumMode(false), 600);
    }, 120);
  };

  const addNote = () => {
    const id = `note_${Date.now()}`;
    updateConfig({
      ...config,
      annotations: [
        ...config.annotations,
        { id, xPct: 30, yPct: 22, text: 'Примечание: кромка 2 мм по фасаду' },
      ],
    });
  };

  partHitBoxesRef.current = [];

  const renderAgreementView = (
    view: DrawingViewKey,
    activeAgreementSheet: AgreementSheetMode = agreementSheet,
    viewKeyPrefix = 'active',
  ) => {
    const proj = getViewProjector(view);
    if (!proj) return null;
    const { box, project } = proj;

    const showLocalDetailInset =
      activeNodeState.enabled && resolvedSection?.enabled && resolvedSection.mode === 'local';

    const isoTextured = axonMode === 'textured-lines' || axonMode === 'textured-translucent';
    const isoTranslucent = axonMode === 'textured-translucent';
    const isoHiddenThin = axonMode === 'hidden-thin' || axonMode === 'textured-translucent';

    const showRoomOverallDims =
      activeAgreementSheet === 'with-facades' && !config.hideAllDims && config.showOverallDims;

    const filterBoxesForSheet = (mod: SceneModule, boxes: StructuralBox[]) => {
      if (activeAgreementSheet === 'no-facades') {
        return boxes.filter((sb) => !sb.isExteriorFacade);
      }
      if (activeAgreementSheet === 'facades-only') {
        return boxes.filter((sb) => Boolean(sb.isExteriorFacade));
      }
      return boxes.filter(
        (sb) =>
          sb.isExteriorFacade !== false &&
          (sb.role !== 'hardware' || Boolean(sb.isExteriorFacade) || mod.hasOven),
      );
    };

    const sortBoxesForView = (boxes: StructuralBox[]) => {
      const rank = (r: StructuralBox['role']) =>
        r === 'body' ? 0 : r === 'top' ? 1 : r === 'front' ? 2 : 3;
      if (view === 'iso') return sortBoxesBackToFront(boxes);
      if (view === 'front') {
        return [...boxes].sort((a, b) => {
          const dz = a.cz - b.cz;
          if (Math.abs(dz) > 0.5) return dz;
          return rank(a.role) - rank(b.role);
        });
      }
      if (view === 'right') {
        return [...boxes].sort((a, b) => {
          const dx = a.cx - b.cx;
          if (Math.abs(dx) > 0.5) return dx;
          return rank(a.role) - rank(b.role);
        });
      }
      return [...boxes].sort((a, b) => a.cy - b.cy);
    };

    return (
      <g key={`view-${viewKeyPrefix}-${view}`}>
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
            setDraggingView({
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
            if (activeTool !== 'select' || e.button !== 0 || spacePressed) return;
            e.stopPropagation();
            const off = config.viewOffsets[view] ?? { dx: 0, dy: 0 };
            setDraggingView({
              view,
              startClientX: e.clientX,
              startClientY: e.clientY,
              origDx: off.dx,
              origDy: off.dy,
            });
          }}
        >
          <rect
            x={box.x + 2.5}
            y={box.y + 2.5}
            width={44}
            height={5}
            rx={0.7}
            fill="#f1f5f9"
            stroke="#cbd5e1"
            strokeWidth={thinMm}
          />
          <text x={box.x + 4.5} y={box.y + 5.8} fill="#0f172a" fontSize={2.6} fontWeight={700}>
            {VIEW_LABELS[view]}
          </text>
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
              stroke={activeAgreementSheet === 'facades-only' ? '#94a3b8' : '#0f172a'}
              strokeWidth={activeAgreementSheet === 'facades-only' ? thinMm * 1.1 : mainMm * 1.4}
              strokeDasharray={activeAgreementSheet === 'facades-only' ? '1.6 1.0' : undefined}
              strokeLinejoin="round"
            />
            {showRoomOverallDims &&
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
                    endStyle={lineSettings.dimEndStyle}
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
                  stroke={activeAgreementSheet === 'facades-only' ? '#cbd5e1' : '#334155'}
                  strokeWidth={activeAgreementSheet === 'facades-only' ? thinMm * 1.1 : mainMm}
                  strokeDasharray={activeAgreementSheet === 'facades-only' ? '1.6 1.0' : undefined}
                />
                {showRoomOverallDims && (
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
                      endStyle={lineSettings.dimEndStyle}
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
                      endStyle={lineSettings.dimEndStyle}
                    />
                  </>
                )}
              </g>
            );
          })()}

        {view === 'iso' && (
          <g className="pointer-events-none" opacity={activeAgreementSheet === 'facades-only' ? 0.35 : 1}>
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
            const specMatch = assemblyData.moduleSpecs.find((s) => s.module.id === m.id);
            const firstMatName =
              specMatch?.facadeRows[0]?.materialName ||
              specMatch?.carcassRows[0]?.materialName ||
              MATERIAL_MAP[m.frontMaterialId]?.name ||
              'ЛДСП 16 мм';
            const bodyCol = MATERIAL_MAP[m.bodyMaterialId]?.color ?? '#f1e5d1';
            const frontCol = MATERIAL_MAP[m.frontMaterialId]?.color ?? '#e8edf2';
            const topCol = MATERIAL_MAP[m.topMaterialId]?.color ?? '#e2e8f0';

            const renderMilledLines = (
              sb: StructuralBox,
              keyPrefix: string,
              clipPt?: Vec3Mm,
              clipNorm?: Vec3Mm,
              lineOpacity = 0.85,
            ) => {
              if (!sb.frontProfileId) return null;
              const feats = getMilledFacadeFeatureLines(sb);
              const segs: Array<[Vec3Mm, Vec3Mm]> = [];
              for (const loop of feats.ringLoops) {
                for (let li = 0; li < loop.length; li++) {
                  const a = loop[li];
                  const b = loop[(li + 1) % loop.length];
                  if (clipPt && clipNorm) {
                    const cl = clipSegmentByHalfSpace(a, b, clipPt, clipNorm);
                    if (cl) segs.push(cl);
                  } else {
                    segs.push([a, b]);
                  }
                }
              }
              for (const [a, b] of feats.miterSegments) {
                if (clipPt && clipNorm) {
                  const cl = clipSegmentByHalfSpace(a, b, clipPt, clipNorm);
                  if (cl) segs.push(cl);
                } else {
                  segs.push([a, b]);
                }
              }
              if (segs.length === 0) return null;
              return (
                <g className="pointer-events-none" opacity={lineOpacity}>
                  {segs.map(([a, b], si) => {
                    const pa = project(a);
                    const pb = project(b);
                    return (
                      <line
                        key={`${keyPrefix}-ml-${si}`}
                        x1={pa.sx}
                        y1={pa.sy}
                        x2={pb.sx}
                        y2={pb.sy}
                        stroke={strokeColor}
                        strokeWidth={thinMm * 0.95}
                      />
                    );
                  })}
                </g>
              );
            };

            const renderStructuralBox = (
              sb: StructuralBox,
              bIdx: number,
              dashedContour: boolean,
              hatchPoly: Array<{ x: number; y: number; z: number }> | null,
            ) => {
              const boxStroke = dashedContour ? '#475569' : strokeColor;
              const dash = dashedContour ? '1.0 0.9' : undefined;
              const op = dashedContour ? 0.55 : sb.isGlass ? 0.38 : 0.94;
              const orthoFill = dashedContour
                ? 'none'
                : sb.isGlass
                  ? '#dbeafe'
                  : sb.role === 'hardware'
                    ? '#cbd5e1'
                    : sb.role === 'top'
                      ? isSel
                        ? '#dbeafe'
                        : '#f8fafc'
                      : sb.role === 'front'
                        ? isSel
                          ? '#eff6ff'
                          : '#ffffff'
                        : fillColor;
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
                        fill={orthoFill}
                        fillOpacity={op}
                        stroke={boxStroke}
                        strokeWidth={thinMm * 1.15}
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
                const rw = Math.max(0.55, spanW * scaleFactor);
                const rh = Math.max(0.55, sb.h * scaleFactor);
                const showFaceMilling =
                  sb.frontProfileId &&
                  !dashedContour &&
                  ((view === 'front' && Math.abs(Math.cos(rad)) > 0.5) ||
                    (view === 'right' && Math.abs(Math.sin(rad)) > 0.5));
                return (
                  <g key={`sb-elev-${m.id}-${bIdx}`}>
                    <rect
                      x={c.sx - rw / 2}
                      y={c.sy - rh / 2}
                      width={rw}
                      height={rh}
                      fill={orthoFill}
                      fillOpacity={op}
                      stroke={boxStroke}
                      strokeWidth={thinMm * 1.1}
                      strokeDasharray={dash}
                    />
                    {showFaceMilling && renderMilledLines(sb, `sb-el-${m.id}-${bIdx}`)}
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
              const c3 = ptLocal(-hx, -hy, hz);
              const c4 = ptLocal(-hx, hy, -hz);
              const isoOp = dashedContour ? 0.35 : sb.isGlass ? 0.36 : isoTranslucent ? 0.44 : 0.98;
              const vis = getBoxVisibleFaces(sb);
              const faceFill = (fcKey: string) => {
                if (dashedContour) return 'none';
                if (sb.isGlass) return '#dbeafe';
                if (sb.role === 'hardware') {
                  return fcKey === 'right' || fcKey === 'left' ? '#94a3b8' : '#cbd5e1';
                }
                if (isSel) {
                  return fcKey === 'right' || fcKey === 'left'
                    ? '#bfdbfe'
                    : fcKey === 'top'
                      ? '#dbeafe'
                      : '#eff6ff';
                }
                if (isoTextured) {
                  return sb.role === 'top' ? topCol : sb.role === 'front' ? frontCol : bodyCol;
                }
                if (fcKey === 'top' || fcKey === 'bottom') return '#f8fafc';
                if (fcKey === 'right' || fcKey === 'left') return '#e2e8f0';
                return '#ffffff';
              };

              return (
                <g key={`sb-iso-${m.id}-${bIdx}`}>
                  {isoTranslucent && isoHiddenThin && !dashedContour && (
                    <g opacity={0.55}>
                      <line x1={c0.sx} y1={c0.sy} x2={c1.sx} y2={c1.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                      <line x1={c0.sx} y1={c0.sy} x2={c3.sx} y2={c3.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                      <line x1={c0.sx} y1={c0.sy} x2={c4.sx} y2={c4.sy} stroke="#64748b" strokeWidth={thinMm * 0.8} strokeDasharray="1.1 0.8" />
                    </g>
                  )}
                  {vis.map((fc) => (
                    <polygon
                      key={`sb-iso-fc-${m.id}-${bIdx}-${fc.key}`}
                      points={fc.pts
                        .map((p) => {
                          const sp = project(p);
                          return `${sp.sx},${sp.sy}`;
                        })
                        .join(' ')}
                      fill={faceFill(fc.key)}
                      fillOpacity={isoOp}
                      stroke={boxStroke}
                      strokeWidth={thinMm * 1.05}
                      strokeDasharray={dash}
                      strokeLinejoin="round"
                    />
                  ))}
                  {sb.frontProfileId && !dashedContour && renderMilledLines(sb, `sb-iso-${m.id}-${bIdx}`)}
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
            const mbMin = project({ x: mb.minX, y: mb.minY, z: mb.minZ });
            const mbMax = project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ });
            partHitBoxesRef.current.push({
              id: `agr-${view}-${m.id}`,
              sx: Math.min(mbMin.sx, mbMax.sx),
              sy: Math.min(mbMin.sy, mbMax.sy),
              sw: Math.max(2, Math.abs(mbMax.sx - mbMin.sx)),
              sh: Math.max(2, Math.abs(mbMax.sy - mbMin.sy)),
              partPosition: `${mIdx + 1}`,
              partName: m.name,
              materialName: firstMatName,
              planeAxes:
                view === 'iso'
                  ? { ux: 0.8660254, uy: 0.5, vx: 0, vy: -1 }
                  : { ux: 1, uy: 0, vx: 0, vy: 1 },
              isOccluded: false,
            });

            const sheetBoxes = sortBoxesForView(
              filterBoxesForSheet(m, getModuleStructuralBoxes(m)),
            );

            if (resolvedSection?.enabled) {
              if (sheetBoxes.length === 0) return null;
              const plane =
                resolvedSection.mode === 'plane' ? getEffectiveSectionPlane(resolvedSection) : null;
              const centerM = project({ x: m.x, y: m.y + m.h * 0.5, z: m.z });

              return (
                <g
                  key={`mod-sec-${viewKeyPrefix}-${view}-${m.id}`}
                  className="cursor-pointer"
                  onPointerDown={(e) => {
                    if (activeTool === 'select' && !e.altKey && !e.shiftKey) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelectedModId(m.id);
                  }}
                >
                  {sheetBoxes.map((sb, bIdx) => {
                    if (plane) {
                      const status = isBoxClippedByPlane(sb, plane);
                      if (status === 'clipped') return null;
                      const hatchPoly =
                        status === 'cut' ? computeMilledBoxPlaneIntersection(sb, plane) : null;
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
                      let polyCut = computeMilledBoxPlaneIntersection(sb, cutPlane);
                      if (polyCut.length >= 3) {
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
                          polyCut = clipPolygonByHalfSpace(polyCut, pt, norm);
                          if (polyCut.length < 3) break;
                        }
                        if (polyCut.length >= 3) localHatchPoly = polyCut;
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

            if (sheetBoxes.length === 0) return null;

            const centerPt = project({ x: m.x, y: m.y + m.h * 0.5, z: m.z });
            const topLeftFront = project({ x: mb.minX, y: mb.maxY, z: mb.maxZ });
            const topRightFront = project({ x: mb.maxX, y: mb.maxY, z: mb.maxZ });
            const planLeftFront = project({ x: mb.minX, y: 0, z: mb.maxZ });
            const planRightFront = project({ x: mb.maxX, y: 0, z: mb.maxZ });

            // Exterior facade panels for Sheet 3 ("Фасады") overall facade dimensions
            const facadePanels: Array<{
              cx: number;
              cy: number;
              cz: number;
              w: number;
              h: number;
              rotY: number;
            }> = (() => {
              if (activeAgreementSheet !== 'facades-only') return [];
              if (m.kind === 'wall-glass' && m.doorCount > 0 && !m.hasOven) {
                const plinthH = m.hasPlinth ? 100 : 0;
                const topThick = m.hasCountertop ? 38 : 0;
                const carcassH = Math.max(120, m.h - plinthH - topThick);
                const carcassD = m.hasCountertop ? Math.max(200, m.d - 35) : m.d - 18;
                const carcassCenterZ = m.hasCountertop ? -12 : -9;
                const frontZ = carcassCenterZ + carcassD / 2 + 10;
                const gap = 3;
                const doorW = (m.w - gap * (m.doorCount + 1)) / m.doorCount;
                const doorH = carcassH - 4;
                const doorY = plinthH + carcassH / 2;
                const radM = (m.rotationY * Math.PI) / 180;
                const cosM = Math.cos(radM);
                const sinM = Math.sin(radM);
                return Array.from({ length: m.doorCount }, (_, di) => {
                  const lx = -m.w / 2 + gap + doorW / 2 + di * (doorW + gap);
                  return {
                    cx: m.x + lx * cosM + frontZ * sinM,
                    cy: m.y + doorY,
                    cz: m.z - lx * sinM + frontZ * cosM,
                    w: doorW,
                    h: doorH,
                    rotY: m.rotationY,
                  };
                });
              }
              return sheetBoxes
                .filter((sb) => sb.role === 'front' && !sb.isGlass)
                .map((sb) => ({
                  cx: sb.cx,
                  cy: sb.cy,
                  cz: sb.cz,
                  w: sb.w,
                  h: sb.h,
                  rotY: sb.rotY,
                }));
            })();

            const renderFacadeSheetDims = () => {
              if (
                activeAgreementSheet !== 'facades-only' ||
                config.hideAllDims ||
                (!config.showModuleDims && !config.showOverallDims) ||
                facadePanels.length === 0
              ) {
                return null;
              }
              if (view === 'iso') return null;

              if (view === 'top') {
                const seen = new Set<string>();
                return facadePanels.map((fp, fi) => {
                  const key = `${Math.round(fp.cx / 5)}_${Math.round(fp.cz / 5)}`;
                  if (seen.has(key)) return null;
                  seen.add(key);
                  const rad = (fp.rotY * Math.PI) / 180;
                  const cos = Math.cos(rad);
                  const sin = Math.sin(rad);
                  const p1 = project({ x: fp.cx - (fp.w * 0.5) * cos, y: 0, z: fp.cz + (fp.w * 0.5) * sin });
                  const p2 = project({ x: fp.cx + (fp.w * 0.5) * cos, y: 0, z: fp.cz - (fp.w * 0.5) * sin });
                  return (
                    <GostLinearDimSvg
                      key={`fac-top-${m.id}-${fi}`}
                      x1={p1.sx}
                      y1={p1.sy}
                      x2={p2.sx}
                      y2={p2.sy}
                      text={`${Math.round(fp.w)}`}
                      offsetMm={3.0}
                      color={lineSettings.dimColor}
                      thinStrokeMm={thinMm}
                      fontSizeMm={lineSettings.textFontSizeMm}
                      fontItalic={lineSettings.textItalic}
                      arrowLenMm={lineSettings.arrowLenMm}
                      endStyle={lineSettings.dimEndStyle}
                    />
                  );
                });
              }

              const matchingPanels = facadePanels.filter((fp) => {
                const rad = (fp.rotY * Math.PI) / 180;
                return view === 'front'
                  ? Math.abs(Math.cos(rad)) > 0.45
                  : Math.abs(Math.sin(rad)) > 0.45;
              });
              if (matchingPanels.length === 0) return null;

              // One width per X-column (topmost panel), one height per unique row height
              const topByCol = new Map<string, (typeof matchingPanels)[number]>();
              const rowByHeightKey = new Map<string, (typeof matchingPanels)[number]>();
              for (const fp of matchingPanels) {
                const colKey =
                  view === 'front'
                    ? `${Math.round(fp.cx / 4)}_${Math.round(fp.w)}`
                    : `${Math.round(fp.cz / 4)}_${Math.round(fp.w)}`;
                const prevTop = topByCol.get(colKey);
                if (!prevTop || fp.cy > prevTop.cy) topByCol.set(colKey, fp);

                const rowKey = `${Math.round(fp.cy / 4)}_${Math.round(fp.h)}`;
                const prevRow = rowByHeightKey.get(rowKey);
                if (!prevRow || fp.cx > prevRow.cx) rowByHeightKey.set(rowKey, fp);
              }

              const projectPanelRect = (fp: (typeof matchingPanels)[number]) => {
                const c = project({ x: fp.cx, y: fp.cy, z: fp.cz });
                const rw = Math.max(0.8, fp.w * scaleFactor);
                const rh = Math.max(0.8, fp.h * scaleFactor);
                return {
                  rx: c.sx - rw / 2,
                  ry: c.sy - rh / 2,
                  rw,
                  rh,
                };
              };

              return (
                <>
                  {Array.from(topByCol.values()).map((fp, wi) => {
                    const { rx, ry, rw } = projectPanelRect(fp);
                    return (
                      <GostLinearDimSvg
                        key={`fac-w-${m.id}-${wi}`}
                        x1={rx}
                        y1={ry}
                        x2={rx + rw}
                        y2={ry}
                        text={`${Math.round(fp.w)}`}
                        offsetMm={-2.8}
                        color={lineSettings.dimColor}
                        thinStrokeMm={thinMm}
                        fontSizeMm={lineSettings.textFontSizeMm}
                        fontItalic={lineSettings.textItalic}
                        arrowLenMm={lineSettings.arrowLenMm}
                        endStyle={lineSettings.dimEndStyle}
                      />
                    );
                  })}
                  {Array.from(rowByHeightKey.values()).map((fp, hi) => {
                    const { rx, ry, rw, rh } = projectPanelRect(fp);
                    return (
                      <GostLinearDimSvg
                        key={`fac-h-${m.id}-${hi}`}
                        x1={rx + rw}
                        y1={ry + rh}
                        x2={rx + rw}
                        y2={ry}
                        text={`${Math.round(fp.h)}`}
                        offsetMm={-2.4}
                        color={lineSettings.dimColor}
                        thinStrokeMm={thinMm}
                        fontSizeMm={lineSettings.textFontSizeMm}
                        fontItalic={lineSettings.textItalic}
                        arrowLenMm={lineSettings.arrowLenMm}
                        endStyle={lineSettings.dimEndStyle}
                      />
                    );
                  })}
                </>
              );
            };

            return (
              <g
                key={`mod-${viewKeyPrefix}-${view}-${m.id}`}
                className="cursor-pointer"
                onPointerDown={(e) => {
                  if (activeTool === 'select' && !e.altKey && !e.shiftKey) e.stopPropagation();
                }}
                onClick={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  setSelectedModId(m.id);
                }}
              >
                {sheetBoxes.map((sb, bIdx) => renderStructuralBox(sb, bIdx, false, null))}
                {config.showPositionNumbers && (
                  <text
                    x={centerPt.sx}
                    y={centerPt.sy + 0.9}
                    textAnchor="middle"
                    fill={strokeColor}
                    fontSize={2.45}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {mIdx + 1}
                  </text>
                )}
                {activeAgreementSheet === 'with-facades' &&
                  !config.hideAllDims &&
                  config.showModuleDims &&
                  view === 'top' && (
                    <GostLinearDimSvg
                      x1={planLeftFront.sx}
                      y1={planLeftFront.sy}
                      x2={planRightFront.sx}
                      y2={planRightFront.sy}
                      text={`${Math.round(mb.maxX - mb.minX)}`}
                      offsetMm={3.4}
                      color={lineSettings.dimColor}
                      thinStrokeMm={thinMm}
                      fontSizeMm={lineSettings.textFontSizeMm}
                      fontItalic={lineSettings.textItalic}
                      arrowLenMm={lineSettings.arrowLenMm}
                      endStyle={lineSettings.dimEndStyle}
                    />
                  )}
                {activeAgreementSheet === 'with-facades' &&
                  !config.hideAllDims &&
                  config.showModuleDims &&
                  view === 'front' && (
                    <GostLinearDimSvg
                      x1={topLeftFront.sx}
                      y1={topLeftFront.sy}
                      x2={topRightFront.sx}
                      y2={topRightFront.sy}
                      text={`${Math.round(mb.maxX - mb.minX)}`}
                      offsetMm={-3.2}
                      color={lineSettings.dimColor}
                      thinStrokeMm={thinMm}
                      fontSizeMm={lineSettings.textFontSizeMm}
                      fontItalic={lineSettings.textItalic}
                      arrowLenMm={lineSettings.arrowLenMm}
                      endStyle={lineSettings.dimEndStyle}
                    />
                  )}
                {renderFacadeSheetDims()}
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
            const clipId = `agr-det-${viewKeyPrefix}-${view}`;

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

            const allVisibleBoxes = modules
              .filter((m) => m.visible)
              .flatMap((m) => {
                const bCol = MATERIAL_MAP[m.bodyMaterialId]?.color ?? '#f1e5d1';
                const fCol = MATERIAL_MAP[m.frontMaterialId]?.color ?? '#e8edf2';
                const tCol = MATERIAL_MAP[m.topMaterialId]?.color ?? '#e2e8f0';
                return filterBoxesForSheet(m, getModuleStructuralBoxes(m)).map((sb) => ({
                  sb,
                  fill: sb.role === 'front' ? fCol : sb.role === 'top' ? tCol : bCol,
                }));
              });

            const lc = resolvedSection.localCenter;
            const detRad = diaMm * 0.5;
            const cutPlane: PlaneMm = (() => {
              if (resolvedSection.mode === 'plane') return getEffectiveSectionPlane(resolvedSection);
              if (view === 'top') return { nx: 0, ny: -1, nz: 0, px: lc.x, py: lc.y, pz: lc.z };
              if (view === 'right') return { nx: -1, ny: 0, nz: 0, px: lc.x, py: lc.y, pz: lc.z };
              if (view === 'front') return { nx: 0, ny: 0, nz: -1, px: lc.x, py: lc.y, pz: lc.z };
              const cands: PlaneMm[] = [
                { nx: 0, ny: -1, nz: 0, px: lc.x, py: lc.y, pz: lc.z },
                { nx: 0, ny: 0, nz: -1, px: lc.x, py: lc.y, pz: lc.z },
                { nx: -1, ny: 0, nz: 0, px: lc.x, py: lc.y, pz: lc.z },
              ];
              let best = cands[0];
              let bestScore = -1;
              for (const cand of cands) {
                let score = 0;
                for (const item of allVisibleBoxes) {
                  const b = item.sb;
                  const near =
                    Math.abs(b.cx - lc.x) <= b.w * 0.5 + detRad &&
                    Math.abs(b.cy - lc.y) <= b.h * 0.5 + detRad &&
                    Math.abs(b.cz - lc.z) <= b.d * 0.5 + detRad;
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
            const cutPt: Vec3Mm = { x: cutPlane.px, y: cutPlane.py, z: cutPlane.pz };
            const cutNorm: Vec3Mm = { x: cutPlane.nx, y: cutPlane.ny, z: cutPlane.nz };

            const orderedBoxes =
              view === 'iso'
                ? [...allVisibleBoxes].sort(
                    (a, b) => a.sb.cx + a.sb.cy + a.sb.cz - (b.sb.cx + b.sb.cy + b.sb.cz),
                  )
                : allVisibleBoxes;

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
                  className="cursor-move"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const pt = clientToPaperCoords(e.clientX, e.clientY);
                    if (pt) {
                      setDraggingInset({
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
                    {orderedBoxes.map(({ sb, fill: boxMatFill }, idx) => {
                      const status = isBoxClippedByPlane(sb, cutPlane);
                      if (status === 'clipped') return null;

                      const drawMilledInset = (clipCut: boolean) => {
                        if (!sb.frontProfileId) return null;
                        const feats = getMilledFacadeFeatureLines(sb);
                        const segs: Array<[Vec3Mm, Vec3Mm]> = [];
                        for (const loop of feats.ringLoops) {
                          for (let li = 0; li < loop.length; li++) {
                            const a = loop[li];
                            const b = loop[(li + 1) % loop.length];
                            if (clipCut) {
                              const cl = clipSegmentByHalfSpace(a, b, cutPt, cutNorm);
                              if (cl) segs.push(cl);
                            } else {
                              segs.push([a, b]);
                            }
                          }
                        }
                        for (const [a, b] of feats.miterSegments) {
                          if (clipCut) {
                            const cl = clipSegmentByHalfSpace(a, b, cutPt, cutNorm);
                            if (cl) segs.push(cl);
                          } else {
                            segs.push([a, b]);
                          }
                        }
                        return segs.map(([a, b], si) => {
                          const pa = projectInset(a);
                          const pb = projectInset(b);
                          return (
                            <line
                              key={`agr-det-ml-${idx}-${si}`}
                              x1={pa.sx}
                              y1={pa.sy}
                              x2={pb.sx}
                              y2={pb.sy}
                              stroke="#0f172a"
                              strokeWidth={thinMm * 0.95}
                            />
                          );
                        });
                      };

                      if (view === 'iso') {
                        const vis = getBoxVisibleFaces(sb);
                        const capPoly =
                          status === 'cut' ? computeMilledBoxPlaneIntersection(sb, cutPlane) : [];
                        return (
                          <g key={`agr-det-${idx}`}>
                            {vis.map((fc) => {
                              const pts =
                                status === 'cut'
                                  ? clipPolygonByHalfSpace(fc.pts, cutPt, cutNorm)
                                  : fc.pts;
                              if (pts.length < 3) return null;
                              return (
                                <polygon
                                  key={`agr-det-${idx}-${fc.key}`}
                                  points={pts
                                    .map((p) => {
                                      const sp = projectInset(p);
                                      return `${sp.sx},${sp.sy}`;
                                    })
                                    .join(' ')}
                                  fill={isoTextured ? boxMatFill : fc.key === 'right' ? '#f1f5f9' : '#ffffff'}
                                  stroke="#0f172a"
                                  strokeWidth={thinMm * 1.15}
                                  strokeLinejoin="round"
                                />
                              );
                            })}
                            {drawMilledInset(status === 'cut')}
                            {capPoly.length >= 3 && (
                              <polygon
                                points={capPoly
                                  .map((p) => {
                                    const sp = projectInset(p);
                                    return `${sp.sx},${sp.sy}`;
                                  })
                                  .join(' ')}
                                fill="url(#gost-hatch)"
                                stroke="#0f172a"
                                strokeWidth={mainMm * 0.9}
                                strokeLinejoin="round"
                              />
                            )}
                          </g>
                        );
                      }

                      // Orthographic inset views: project uncut/clipped bounding polygon + hatch ONLY cross-section cap!
                      const rad = (sb.rotY * Math.PI) / 180;
                      const cos = Math.cos(rad);
                      const sin = Math.sin(rad);
                      const hx = sb.w * 0.5;
                      const hy = sb.h * 0.5;
                      const hz = sb.d * 0.5;
                      const ptW = (lx: number, ly: number, lz: number): Vec3Mm => ({
                        x: sb.cx + lx * cos + lz * sin,
                        y: sb.cy + ly,
                        z: sb.cz - lx * sin + lz * cos,
                      });
                      const orthoQuad =
                        view === 'top'
                          ? [ptW(-hx, hy, -hz), ptW(hx, hy, -hz), ptW(hx, hy, hz), ptW(-hx, hy, hz)]
                          : view === 'right'
                            ? [ptW(hx, -hy, -hz), ptW(hx, -hy, hz), ptW(hx, hy, hz), ptW(hx, hy, -hz)]
                            : [ptW(-hx, -hy, hz), ptW(hx, -hy, hz), ptW(hx, hy, hz), ptW(-hx, hy, hz)];
                      const clippedOrtho =
                        status === 'cut'
                          ? clipPolygonByHalfSpace(orthoQuad, cutPt, cutNorm)
                          : orthoQuad;
                      const capPoly =
                        status === 'cut' ? computeMilledBoxPlaneIntersection(sb, cutPlane) : [];

                      return (
                        <g key={`agr-det-${idx}`}>
                          {clippedOrtho.length >= 3 && (
                            <polygon
                              points={clippedOrtho
                                .map((p) => {
                                  const sp = projectInset(p);
                                  return `${sp.sx},${sp.sy}`;
                                })
                                .join(' ')}
                              fill={isoTextured ? boxMatFill : '#ffffff'}
                              stroke="#0f172a"
                              strokeWidth={thinMm * 1.15}
                            />
                          )}
                          {drawMilledInset(status === 'cut')}
                          {capPoly.length >= 3 && (
                            <polygon
                              points={capPoly
                                .map((p) => {
                                  const sp = projectInset(p);
                                  return `${sp.sx},${sp.sy}`;
                                })
                                .join(' ')}
                              fill="url(#gost-hatch)"
                              stroke="#0f172a"
                              strokeWidth={mainMm * 0.9}
                            />
                          )}
                        </g>
                      );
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

        {/* 3D Scene Custom Dimensions (filtered per Agreement Sheet with full GOST parity) */}
        {!config.hideAllDims &&
          config.showCustomDims &&
          customDimensions
            .filter((d) => {
              if (activeAgreementSheet === 'with-facades') return !d.interiorMeta;
              if (activeAgreementSheet === 'no-facades') return Boolean(d.interiorMeta);
              return false;
            })
            .map((d) => {
              const effScale = view === 'iso' ? scaleFactor * 0.78 : scaleFactor;
              if (d.kind === 'callout') {
                const anchor = project(d.p1);
                const shelf = project(d.p2);
                const shelfDir: 'left' | 'right' = shelf.sx >= anchor.sx ? 'right' : 'left';
                return (
                  <GostCalloutSvg
                    key={`cdim-call-${viewKeyPrefix}-${view}-${d.id}`}
                    callout={{
                      id: d.id,
                      docType,
                      anchorX: anchor.sx,
                      anchorY: anchor.sy,
                      shelfX: shelf.sx,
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
              const isFlipped = Boolean(
                d.textFlip ||
                  d.interiorMeta?.role === 'thickness' ||
                  d.interiorMeta?.role === 'callout',
              );

              return (
                <GostUserDimensionSvg
                  key={`cdim-${viewKeyPrefix}-${view}-${d.id}`}
                  dim={{
                    id: `cdim-${viewKeyPrefix}-${view}-${d.id}`,
                    docType,
                    kind: d.kind ?? 'linear',
                    view,
                    points: projectedPts,
                    offsetMm: Number(paperOffsetMm.toFixed(2)),
                    extDir,
                    axisLock: 'auto',
                    paperPerRealMm: effScale,
                    customText: cleanCustomText,
                    textFlip: isFlipped,
                    interiorMeta: d.interiorMeta,
                  }}
                  paperPerRealMm={effScale}
                  lineSettings={lineSettings}
                  color={lineSettings.dimColor}
                  onDelete={() => onDeleteCustomDimension(d.id)}
                />
              );
            })}
      </g>
    );
  };

  const selectedMod = modules.find((m) => m.id === selectedModId) ?? null;
  const currentAssemblyIdx =
    assemblyModuleId === '__overview__'
      ? -1
      : assemblyData.moduleSpecs.findIndex((s) => s.module.id === assemblyModuleId);

  const stepAssemblySheet = (delta: number) => {
    const order =
      activeAssemblyOrder.length > 0
        ? activeAssemblyOrder
        : ['__overview__', ...assemblyData.moduleSpecs.map((s) => s.module.id)];
    const curIdx = Math.max(0, order.indexOf(assemblyModuleId));
    const nextIdx = (curIdx + delta + order.length) % order.length;
    setAssemblyModuleId(order[nextIdx]);
    setIsPickingNodeFocus(false);
  };

  const roomLabelText = (room.name || projectName || 'Кухня').trim();
  const orderNumberText = config.stamp.orderNumber || orderName || 'Договор №001';

  // Loupe activation & positioning (centered directly on cursor / snap point)
  const showLoupe =
    Boolean(pointerPaper && pointerRelWrap) &&
    (isDimTool || isPickingNodeFocus || draggingFocus || activeTool === 'callout') &&
    !dimOffsetDrag;
  const loupeHalfMm = 10.5 / Math.max(1, Math.min(2.2, viewZoom));
  const loupeTarget =
    isDimTool && dimHover
      ? { sx: dimHover.sx, sy: dimHover.sy, label: dimHover.label || 'Привязка', snapped: Boolean(dimHover.kind) }
      : (isPickingNodeFocus || draggingFocus) && hoverFocusSnap
        ? { sx: hoverFocusSnap.sx, sy: hoverFocusSnap.sy, label: hoverFocusSnap.label, snapped: true }
        : pointerPaper
          ? { sx: pointerPaper.sx, sy: pointerPaper.sy, label: 'Свободно', snapped: false }
          : null;

  const nearbySnapDots =
    (isDimTool || activeTool === 'callout') && pointerPaper
      ? getAllSnapCandidates().filter(
          (c) => Math.hypot(c.sx - pointerPaper.sx, c.sy - pointerPaper.sy) < 20,
        )
      : [];

  const handleResetViewPositions = () => {
    if (docType === 'agreement') {
      updateConfig({
        ...config,
        viewOffsets: {
          top: { dx: 0, dy: 0 },
          front: { dx: 0, dy: 0 },
          right: { dx: 0, dy: 0 },
          iso: { dx: 0, dy: 0 },
        },
      });
    } else if (docType === 'assembly') {
      onUpdateSheetNodeState(activeSheetKey, {
        ...activeNodeState,
        carcassOffset: undefined,
        facadesOffset: undefined,
        overviewOffset: undefined,
      });
    }
  };

  const hasAssemblyOffsets = Boolean(
    activeNodeState.carcassOffset ||
      activeNodeState.facadesOffset ||
      activeNodeState.overviewOffset,
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/60">
      {/* Top Document Tabs & Export Bar (never printed) */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 text-xs print:hidden">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-slate-900">Чертежи (ГОСТ)</span>
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {DOC_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onChangeDocType(t.id);
                  resetActiveToolState();
                }}
                className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                  docType === t.id
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="hidden xl:inline rounded bg-slate-100 px-2 py-0.5 font-mono-num text-[11px] text-slate-600">
            {config.paperFormat} · {config.orientation === 'landscape' ? 'Альбомная' : 'Книжная'} ·{' '}
            {scaleLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenSettings?.()}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
            title="Толщина линий, цвета, параметры текста, размеров и кругового меню"
          >
            <Sliders className="h-3.5 w-3.5 text-blue-600" />
            <span>Настройки чертежа</span>
          </button>

          {(docType === 'assembly' || docType === 'agreement') && (
            <button
              type="button"
              onClick={handlePrintAllAlbum}
              className="flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>
                Печать альбома ({docType === 'agreement' ? activeAgreementOrder.length : activeAssemblyOrder.length} л.)
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileImage className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Печать / PDF</span>
          </button>
          <button
            type="button"
            onClick={() => setRightPanelOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-semibold transition-colors ${
              rightPanelOpen
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title="Свернуть/развернуть правую панель листа и библиотеки"
          >
            {rightPanelOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">Панель листа</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* GOST Interactive Drafting Tools + Zoom/Fit Strip (never printed) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-xs print:hidden">
        <div className="flex flex-wrap items-center gap-1">
          {TOOL_BUTTONS.map((btn) => {
            const active = activeTool === btn.id && !isPickingNodeFocus;
            return (
              <button
                key={btn.id}
                type="button"
                title={btn.label}
                onClick={() => {
                  if (active && btn.id !== 'select') {
                    resetActiveToolState();
                    setActiveTool('select');
                    return;
                  }
                  setActiveTool(btn.id);
                  resetActiveToolState();
                }}
                className={`flex items-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors ${
                  active
                    ? btn.id === 'callout'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : btn.id === 'select'
                        ? 'bg-slate-800 text-white shadow-sm'
                        : 'bg-blue-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {btn.icon}
                <span>{btn.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={addNote}
            className="ml-1 flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>+ Заметка</span>
          </button>

          <button
            type="button"
            onClick={() => updateConfig({ ...config, hideAllDims: !config.hideAllDims })}
            title="Временно скрыть или показать все размеры на чертеже"
            className={`ml-1 flex items-center gap-1.5 rounded-md border px-2 py-1 font-semibold transition-colors ${
              config.hideAllDims
                ? 'border-amber-300 bg-amber-100 text-amber-900 shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {config.hideAllDims ? (
              <Eye className="h-3.5 w-3.5 text-amber-700" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>{config.hideAllDims ? 'Показать размеры' : 'Скрыть размеры'}</span>
          </button>

          {isDimTool && (
            <div className="ml-2 flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-0.5">
              <span className="text-[11px] text-blue-900">Ось:</span>
              {(
                [
                  ['auto', 'Авто'],
                  ['h', 'Гориз.'],
                  ['v', 'Верт.'],
                ] as const
              ).map(([ax, lbl]) => (
                <button
                  key={ax}
                  type="button"
                  onClick={() => setDimAxisLock(ax)}
                  className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                    dimAxisLock === ax ? 'bg-blue-600 text-white' : 'text-blue-800 hover:bg-blue-100'
                  }`}
                >
                  {lbl}
                </button>
              ))}
              {(activeDimKind === 'chain' || activeDimKind === 'baseline') && (
                <label className="ml-1 flex items-center gap-1 text-[11px] text-blue-900">
                  <span>Вынос:</span>
                  <input
                    type="number"
                    step={2}
                    min={-30}
                    max={30}
                    value={dimOffsetMm}
                    onChange={(e) => setDimOffsetMm(Number(e.target.value) || 0)}
                    className="w-11 rounded border border-blue-200 bg-white px-1 py-0.5 font-mono-num text-[11px]"
                  />
                </label>
              )}
              {(activeDimKind === 'chain' ||
                activeDimKind === 'baseline' ||
                activeDimKind === 'reverse') &&
                dimPoints.length >= 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      commitDimPoints(
                        dimPoints,
                        activeDimKind,
                        activeDimKind === 'reverse' ? reverseRefLine?.offsetMm : undefined,
                        activeDimKind === 'reverse' ? reverseRefLine?.extDir : undefined,
                      )
                    }
                    className="ml-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    Завершить ({dimPoints.length} т.)
                  </button>
                )}
            </div>
          )}
        </div>

        {/* Zoom + Fit to Sheet + Assembly Sheet Stepper */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewZoom((z) => Math.max(0.4, Number((z / 1.2).toFixed(2))))}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Уменьшить (колёсико вниз)"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-11 text-center font-mono-num text-[11px] font-semibold text-slate-700">
              {Math.round(viewZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setViewZoom((z) => Math.min(6.0, Number((z * 1.2).toFixed(2))))}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Приблизить (колёсико вверх)"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToSheet}
              className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              title="Вписать чертёж в лист"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Вписать в лист</span>
            </button>
          </div>

          {docType === 'agreement' && (
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5">
              {AGREEMENT_SHEETS.map((sh) => {
                const isDel = deletedSheetKeys.includes(`agreement:${sh.id}`);
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => setAgreementSheet(sh.id)}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      agreementSheet === sh.id
                        ? 'bg-white text-blue-700 shadow-xs'
                        : isDel
                          ? 'text-slate-400 line-through hover:text-slate-600'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title={sh.label}
                  >
                    {sh.shortLabel}
                  </button>
                );
              })}
            </div>
          )}

          {docType === 'assembly' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepAssemblySheet(-1)}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                title="Предыдущий корпус"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <select
                value={assemblyModuleId}
                onChange={(e) => {
                  setAssemblyModuleId(e.target.value);
                  setIsPickingNodeFocus(false);
                }}
                className="max-w-52 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800"
              >
                <option value="__overview__">
                  Общая схема (1..{assemblyData.moduleSpecs.length})
                </option>
                {assemblyData.moduleSpecs.map((ms) => (
                  <option key={ms.module.id} value={ms.module.id}>
                    Корпус {ms.moduleIndex}: {ms.module.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => stepAssemblySheet(1)}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                title="Следующий корпус"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-num text-[11px] text-slate-500">
                {currentAssemblyIdx === -1
                  ? `Обзор · 1/${assemblyData.moduleSpecs.length + 1}`
                  : `${currentAssemblyIdx + 2}/${assemblyData.moduleSpecs.length + 1}`}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Center Interactive Drawing Canvas (Zoomable + Pannable + Centered Loupe) */}
        <div
          ref={canvasWrapRef}
          onWheel={handleCanvasWheel}
          onPointerDown={handleWrapPointerDown}
          onContextMenu={(e) => {
            if (lineSettings.useRadialMenu) {
              e.preventDefault();
              setRadialMenu({ x: e.clientX, y: e.clientY });
            }
          }}
          className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-200 p-4"
        >
          {isSheetDeleted ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-300 bg-white p-6 text-center shadow-lg">
              <div className="text-sm font-bold text-slate-800">Этот лист удалён из пакета</div>
              <p className="text-xs text-slate-500">
                Вы можете восстановить его или выбрать другой лист в библиотеке справа.
              </p>
              <button
                type="button"
                onClick={() => onToggleDeleteSheet(activeSheetKey)}
                className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Восстановить этот лист</span>
              </button>
            </div>
          ) : (
            <div
              className={`drawing-print-sheet relative bg-white shadow-xl border border-slate-300 transition-transform duration-75 ${
                printAlbumMode ? 'print:hidden' : ''
              }`}
              style={{
                aspectRatio: `${sheetSize.w} / ${sheetSize.h}`,
                height: config.orientation === 'portrait' ? '92%' : undefined,
                width: config.orientation === 'landscape' ? 'min(95%, 1080px)' : undefined,
                maxHeight: '94%',
                maxWidth: '96%',
                transform: `translate(${viewPan.x}px, ${viewPan.y}px) scale(${viewZoom})`,
                transformOrigin: 'center center',
              }}
            >
              <svg
                ref={svgRef}
                viewBox={`0 0 ${sheetSize.w} ${sheetSize.h}`}
                className="h-full w-full select-none"
                style={{
                  cursor:
                    panDrag || activeTool === 'pan' || spacePressed
                      ? 'grab'
                      : isDimTool || activeTool === 'callout' || isPickingNodeFocus
                        ? 'crosshair'
                        : 'default',
                }}
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerLeave={() => {
                  setPanDrag(null);
                  setDraggingInset(null);
                  setDraggingFocus(false);
                  setDraggingView(null);
                  setDraggingViewPart(null);
                  setDraggingContourCallout(null);
                  setDraggingNoteId(null);
                  setPointerPaper(null);
                  setPointerRelWrap(null);
                }}
                onClick={handleSvgClick}
                onContextMenu={handleSvgContextMenu}
              >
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

                {/* Mirrorable Sheet Content Group for Precision Vector Loupe */}
                <g id="drawing-sheet-scene">
                  <rect x={0} y={0} width={sheetSize.w} height={sheetSize.h} fill="#ffffff" />

                  <GostBorderAndRotatedHeader
                    frameX={layout.frameX}
                    frameY={layout.frameY}
                    frameW={layout.frameW}
                    frameH={layout.frameH}
                    mainStrokeMm={mainMm}
                    roomLabel={docType === 'agreement' ? roomLabelText : undefined}
                  />

                  {/* Document Type Content */}
                  {docType === 'agreement' && (
                    <>
                      {config.enabledViews.map((v) => renderAgreementView(v))}

                      {config.agreementNotes.trim().length > 0 && (
                        <g>
                          <foreignObject
                            x={layout.frameX + 4}
                            y={layout.frameY + layout.frameH - Math.max(layout.stampRect.h, 18) - 4}
                            width={Math.max(60, layout.stampRect.x - layout.frameX - 10)}
                            height={18}
                          >
                            <div
                              style={{
                                fontFamily: 'serif',
                                fontStyle: 'italic',
                                fontSize: '3.0px',
                                lineHeight: 1.3,
                                color: '#1e3a8a',
                              }}
                            >
                              {config.agreementNotes}
                            </div>
                          </foreignObject>
                        </g>
                      )}

                      {config.specPosition !== 'hidden' && layout.specRect.w > 0 && (
                        <g>
                          <rect
                            x={layout.specRect.x}
                            y={layout.specRect.y}
                            width={layout.specRect.w}
                            height={layout.specRect.h}
                            fill="#ffffff"
                            stroke="#0f172a"
                            strokeWidth={mainMm}
                          />
                          <text
                            x={layout.specRect.x + layout.specRect.w * 0.5}
                            y={layout.specRect.y + 5.0}
                            textAnchor="middle"
                            fontSize={2.8}
                            fontWeight={700}
                            fill="#0f172a"
                          >
                            МОДУЛИ ПРОЕКТА
                          </text>
                          {modules.slice(0, 16).map((m, idx) => {
                            const rowY = layout.specRect.y + 8 + idx * 5.2;
                            if (rowY + 5.2 > layout.specRect.y + layout.specRect.h - 5.5) return null;
                            return (
                              <g key={`agr-sp-${m.id}`}>
                                <line
                                  x1={layout.specRect.x}
                                  y1={rowY}
                                  x2={layout.specRect.x + layout.specRect.w}
                                  y2={rowY}
                                  stroke="#cbd5e1"
                                  strokeWidth={thinMm}
                                />
                                <text x={layout.specRect.x + 2} y={rowY + 3.7} fontSize={2.25} fill="#0f172a">
                                  {idx + 1}. {m.name.slice(0, config.specPosition === 'right' ? 20 : 40)}
                                </text>
                                <text
                                  x={layout.specRect.x + layout.specRect.w - 2}
                                  y={rowY + 3.7}
                                  textAnchor="end"
                                  fontSize={2.15}
                                  fontFamily="JetBrains Mono, monospace"
                                  fill="#334155"
                                >
                                  {m.w}×{m.h}×{m.d}
                                </text>
                              </g>
                            );
                          })}
                          <text
                            x={layout.specRect.x + 2}
                            y={layout.specRect.y + layout.specRect.h - 2}
                            fontSize={2.4}
                            fontWeight={700}
                            fill="#1d4ed8"
                          >
                            Итого: {formatCurrency(bom.totalCost)}
                          </text>
                        </g>
                      )}
                    </>
                  )}

                  {docType === 'assembly' && (
                    <AssemblySheetContent
                      frameX={layout.frameX}
                      frameY={layout.frameY}
                      frameW={layout.frameW}
                      frameH={layout.frameH}
                      room={room}
                      modules={modules}
                      moduleSpecs={assemblyData.moduleSpecs}
                      selectedModuleId={assemblyModuleId}
                      config={config}
                      lineSettings={lineSettings}
                      resolvedSection={resolvedSection}
                      nodeState={activeNodeState}
                      hitBoxesRef={partHitBoxesRef}
                      snapPointsRef={assemblySnapPointsRef}
                      focusSnapPointsRef={focusSnapPointsRef}
                      isPickingNodeFocus={isPickingNodeFocus || draggingFocus}
                      hoverFocusSnap={hoverFocusSnap}
                      onStartDragInset={(e, currentCenter) => {
                        const pt = clientToPaperCoords(e.clientX, e.clientY);
                        if (!pt) return;
                        setDraggingInset({
                          startPaperX: pt.sx,
                          startPaperY: pt.sy,
                          origCenterX: currentCenter.x,
                          origCenterY: currentCenter.y,
                        });
                      }}
                      onStartDragFocus={() => {
                        setDraggingFocus(true);
                      }}
                      onStartDragViewPart={(part, e) => {
                        if (activeTool !== 'select' || e.button !== 0 || e.altKey || e.shiftKey || spacePressed) return;
                        const pt = clientToPaperCoords(e.clientX, e.clientY);
                        if (!pt) return;
                        const current =
                          part === 'carcass'
                            ? activeNodeState.carcassOffset
                            : part === 'facades'
                              ? activeNodeState.facadesOffset
                              : activeNodeState.overviewOffset;
                        setDraggingViewPart({
                          part,
                          startPaperX: pt.sx,
                          startPaperY: pt.sy,
                          origDx: current?.dx ?? 0,
                          origDy: current?.dy ?? 0,
                        });
                      }}
                      viewZoom={viewZoom}
                      activeContourDragKey={draggingContourCallout?.key ?? null}
                      onStartDragContourCallout={(contourKey, rect) => {
                        if (activeTool !== 'select' || spacePressed) return;
                        setDraggingContourCallout({ key: contourKey, rect });
                      }}
                      clipIdSuffix="active"
                    />
                  )}

                  {docType === 'specification' && (
                    <SpecificationSheetContent
                      frameX={layout.frameX}
                      frameY={layout.frameY}
                      frameW={layout.frameW}
                      frameH={layout.frameH}
                      stampH={layout.stampRect.h}
                      projectName={projectName}
                      orderName={orderNumberText}
                      bom={bom}
                      moduleSpecs={assemblyData.moduleSpecs}
                      materialSummaries={assemblyData.materialSummaries}
                      totalHardware={assemblyData.totalHardware}
                      lineSettings={lineSettings}
                    />
                  )}

                  {/* Minimal Compact Title Block on Agreement & Specification */}
                  {docType !== 'assembly' && config.stampPosition !== 'hidden' && (() => {
                    const sheetMeta = AGREEMENT_SHEETS.find((s) => s.id === agreementSheet);
                    const agrIdx = Math.max(0, AGREEMENT_SHEETS.findIndex((s) => s.id === agreementSheet));
                    const effectiveConfig =
                      docType === 'agreement'
                        ? {
                            ...config,
                            stamp: {
                              ...config.stamp,
                              sheetNumber: `${agrIdx + 1}`,
                              sheetsTotal: `${AGREEMENT_SHEETS.length}`,
                            },
                          }
                        : config;
                    return (
                      <GostForm1StampSvg
                        x={layout.stampRect.x}
                        y={layout.stampRect.y}
                        w={layout.stampRect.w}
                        h={layout.stampRect.h}
                        roomLabel={roomLabelText}
                        orderNumber={orderNumberText}
                        subtitle={
                          docType === 'agreement' && sheetMeta
                            ? sheetMeta.stampSubtitle
                            : config.stamp.docSubtitle
                        }
                        config={effectiveConfig}
                        scaleLabel={scaleLabel}
                      />
                    );
                  })()}

                  {/* User GOST Dimensions (bound to views + interactive selection & sliding) */}
                  {!config.hideAllDims &&
                    currentDocDims.map((dim) => {
                      const shift = getDimRenderShift(dim);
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
                          key={dim.id}
                          dim={shiftedDim}
                          paperPerRealMm={scaleFactor}
                          lineSettings={lineSettings}
                          selected={dim.id === selectedDimId}
                          onSelectAndStartDrag={(e) => {
                            setSelectedDimId(dim.id);
                            const pt = clientToPaperCoords(e.clientX, e.clientY);
                            if (!pt) return;
                            const norm = getDimSlideNormal(shiftedDim);
                            setDimSlideDrag({
                              id: dim.id,
                              startPaperX: pt.sx,
                              startPaperY: pt.sy,
                              origOffsetMm: dim.offsetMm,
                              ux: norm.ux,
                              uy: norm.uy,
                            });
                          }}
                          onDelete={() => {
                            onDeleteDrawingDimension(dim.id);
                            if (selectedDimId === dim.id) setSelectedDimId(null);
                          }}
                        />
                      );
                    })}

                  {/* User Leader Callouts (with planar target squares) */}
                  {currentDocCallouts.map((c) => (
                    <GostCalloutSvg
                      key={c.id}
                      callout={c}
                      color={lineSettings.dimColor}
                      thinStrokeMm={thinMm}
                      fontSizeMm={lineSettings.textFontSizeMm}
                      onDelete={() => onDeleteDrawingCallout(c.id)}
                    />
                  ))}

                  {/* Notes */}
                  {config.annotations.map((n) => {
                    const nx = (n.xPct / 100) * sheetSize.w;
                    const ny = (n.yPct / 100) * sheetSize.h;
                    return (
                      <g
                        key={n.id}
                        transform={`translate(${nx}, ${ny})`}
                        className="cursor-move"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDraggingNoteId(n.id);
                        }}
                      >
                        <rect
                          x={0}
                          y={-3.5}
                          width={Math.max(24, n.text.length * 1.45 + 4)}
                          height={5}
                          rx={0.6}
                          fill="#fefce8"
                          stroke="#ca8a04"
                          strokeWidth={thinMm * 1.2}
                        />
                        <text x={2} y={-0.2} fontSize={2.3} fill="#713f12" fontWeight={500}>
                          {n.text}
                        </text>
                      </g>
                    );
                  })}
                </g>

                {/* Non-mirrored Overlays: Visible Snap Markers & Rubber-Bands */}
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

                {/* Step 3 Live Linear Dimension Offset Drag Preview */}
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

                {/* Reverse Linear Dimension Reference Line Preview */}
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

                {/* Live Multi-Point / 2-Point Rubber-Band Preview */}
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
                    const autoRestSegs =
                      chain.firstSizeAppeared && chain.fullSegments.length > chain.segments.length
                        ? chain.fullSegments.slice(chain.segments.length)
                        : [];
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
                        {autoRestSegs.map((seg, idx) => {
                          const s1 = rapidDrag.projectFn(seg.p1);
                          const s2 = rapidDrag.projectFn(seg.p2);
                          return (
                            <GostUserDimensionSvg
                              key={`rapid-int-rest-${idx}`}
                              dim={{
                                id: `__rapid_int_rest_${idx}__`,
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
                                customText: `${seg.lengthMm}`,
                              }}
                              paperPerRealMm={scaleFactor}
                              lineSettings={lineSettings}
                              color="#60a5fa"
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
              </svg>
            </div>
          )}

          {/* Tool Instruction Banner with Quick Exit & Dimension Settings */}
          {(isDimTool || isRapidDimTool || activeTool === 'callout' || isPickingNodeFocus) && (
            <div className="absolute left-1/2 top-2.5 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-blue-200 bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-800 shadow-md print:hidden">
              <span className="pointer-events-none">
                {isPickingNodeFocus
                  ? 'Кликните точку на модуле для привязки узла А'
                  : activeTool === 'dim-rapid-overall'
                    ? 'Зажмите ЛКМ на модуле и потяните в сторону — появится габарит Ш×В×Г'
                    : activeTool === 'dim-rapid-interior'
                      ? 'Зажмите ЛКМ в корпусе и потяните — после 1-го размера отпустите для автозаполнения'
                      : activeTool === 'callout'
                        ? 'Зажмите ЛКМ на детали, протяните к полке и отпустите'
                        : activeDimKind === 'linear' && dimOffsetDrag
                          ? 'Отведите курсор для выноса размерной линии и кликните 3-й раз'
                          : activeDimKind === 'reverse'
                            ? dimPoints.length === 0
                              ? 'Шаг 1: кликните начальную точку отсчёта'
                              : !reverseRefLine?.locked
                                ? 'Шаг 2: отведите размерную линию на нужное расстояние и кликните'
                                : `Шаг 3: кликайте точки вдоль линии (${dimPoints.length} т.), ПКМ — завершить`
                            : activeDimKind === 'chain' || activeDimKind === 'baseline'
                              ? dimPoints.length === 0
                                ? 'Кликните первую точку (привязка в лупе)'
                                : `Точек: ${dimPoints.length}. Кликайте дальше, ПКМ или «Завершить»`
                              : activeDimKind === 'radial' || activeDimKind === 'diameter'
                                ? dimPoints.length === 0
                                  ? 'Кликните центр окружности/узла'
                                  : 'Кликните точку на контуре'
                                : dimPoints.length === 0
                                  ? 'Кликните 1-ю точку размера (Shift+клик — быстрый размер)'
                                  : 'Кликните 2-ю точку размера'}
              </span>
              {onOpenSettings && (isDimTool || isRapidDimTool) && (
                <button
                  type="button"
                  onClick={() => onOpenSettings('dims')}
                  title="Параметры размеров (стрелки / засечки, шрифт, цвет)"
                  className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Sliders className="h-3 w-3 text-blue-600" />
                  <span>Параметры</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  resetActiveToolState();
                  setActiveTool('select');
                }}
                title="Выйти из режима (Esc)"
                className="flex items-center gap-0.5 rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-900"
              >
                <X className="h-3 w-3" />
                <span>Выйти</span>
              </button>
            </div>
          )}

          {/* Centered 4x CAD Snap Magnifier Loupe right under cursor */}
          {showLoupe && loupeTarget && pointerRelWrap && (
            <div
              className="pointer-events-none absolute z-30 flex flex-col items-center print:hidden"
              style={{
                left: pointerRelWrap.x,
                top: pointerRelWrap.y,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div className="h-36 w-36 overflow-hidden rounded-full border-2 border-blue-600/80 bg-white/95 shadow-2xl ring-2 ring-white/80">
                <svg
                  viewBox={`${loupeTarget.sx - loupeHalfMm} ${loupeTarget.sy - loupeHalfMm} ${loupeHalfMm * 2} ${loupeHalfMm * 2}`}
                  className="h-full w-full"
                >
                  <use href="#drawing-sheet-scene" />
                  <line
                    x1={loupeTarget.sx - loupeHalfMm}
                    y1={loupeTarget.sy}
                    x2={loupeTarget.sx + loupeHalfMm}
                    y2={loupeTarget.sy}
                    stroke="#ef4444"
                    strokeWidth={0.12}
                    strokeDasharray="0.8 0.5"
                    opacity={0.75}
                  />
                  <line
                    x1={loupeTarget.sx}
                    y1={loupeTarget.sy - loupeHalfMm}
                    x2={loupeTarget.sx}
                    y2={loupeTarget.sy + loupeHalfMm}
                    stroke="#ef4444"
                    strokeWidth={0.12}
                    strokeDasharray="0.8 0.5"
                    opacity={0.75}
                  />
                  <circle
                    cx={loupeTarget.sx}
                    cy={loupeTarget.sy}
                    r={loupeTarget.snapped ? 1.0 : 0.6}
                    fill={loupeTarget.snapped ? 'rgba(234, 88, 12, 0.25)' : 'none'}
                    stroke={loupeTarget.snapped ? '#ea580c' : '#2563eb'}
                    strokeWidth={0.22}
                  />
                </svg>
              </div>
              <div
                className={`mt-1 rounded px-2 py-0.5 text-[10px] font-semibold shadow ${
                  loupeTarget.snapped
                    ? 'bg-orange-600 text-white'
                    : 'bg-slate-800/90 text-white'
                }`}
              >
                {loupeTarget.label}
              </div>
            </div>
          )}

          {/* Interactive Callout Shelf Popover */}
          {pendingCallout && (
            <div
              className="fixed z-50 w-64 rounded-xl border border-emerald-200 bg-white p-2.5 text-xs shadow-2xl print:hidden"
              style={{
                left: Math.min(window.innerWidth - 270, Math.max(12, pendingCallout.clientX + 8)),
                top: Math.min(window.innerHeight - 250, Math.max(12, pendingCallout.clientY - 12)),
              }}
            >
              <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
                <span className="font-bold text-slate-900">Выноска на полку</span>
                <button
                  type="button"
                  onClick={() => setPendingCallout(null)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    commitCalloutChoice(
                      'partName',
                      pendingCallout.partName || 'Панель корпуса',
                    )
                  }
                  className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50"
                >
                  <span className="font-medium text-slate-700">Наименование панели</span>
                  <span className="max-w-28 truncate font-mono-num text-[11px] text-blue-700">
                    {pendingCallout.partName || 'Панель'}
                  </span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      commitCalloutChoice('position', pendingCallout.partPosition || '1')
                    }
                    className="flex flex-1 items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50"
                  >
                    <span className="font-medium text-slate-700">Номер (позиция)</span>
                    <span className="font-mono-num font-bold text-blue-700">
                      №{pendingCallout.partPosition || '1'}
                    </span>
                  </button>
                  <label
                    className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-1.5 py-1.5 text-[10px] text-slate-600"
                    title="Отобразить номер в кружке"
                  >
                    <input
                      type="checkbox"
                      checked={calloutCircleBadge}
                      onChange={(e) => setCalloutCircleBadge(e.target.checked)}
                    />
                    <span>(○)</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    commitCalloutChoice(
                      'material',
                      pendingCallout.materialName || 'ЛДСП 16 мм',
                    )
                  }
                  className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50"
                >
                  <span className="font-medium text-slate-700">Материал</span>
                  <span className="max-w-28 truncate text-[11px] text-blue-700">
                    {pendingCallout.materialName || 'ЛДСП 16 мм'}
                  </span>
                </button>

                <div className="mt-1 border-t border-slate-100 pt-1.5">
                  <div className="mb-1 text-[11px] font-medium text-slate-500">Вписать своё:</div>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={calloutCustomText}
                      onChange={(e) => setCalloutCustomText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitCalloutChoice('custom', calloutCustomText);
                      }}
                      placeholder="Свой текст выноски..."
                      className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => commitCalloutChoice('custom', calloutCustomText)}
                      className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                    >
                      ОК
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Rapid Interior Neighboring Modules Prompt with Cascade Animation + Sound */}
          {pendingNeighborInteriorPrompt && (
            <div
              className="fixed z-40 w-76 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-2xl print:hidden"
              style={{
                left: Math.min(window.innerWidth - 320, Math.max(12, pendingNeighborInteriorPrompt.clientX + 12)),
                top: Math.min(window.innerHeight - 170, Math.max(12, pendingNeighborInteriorPrompt.clientY + 12)),
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  Проставить внутренние размеры в соседних модулях?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const q = pendingNeighborInteriorPrompt.queuedCrossedPrompt;
                    setPendingNeighborInteriorPrompt(null);
                    if (q) setPendingInteriorPrompt(q);
                  }}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mb-2.5 text-[11px] text-slate-600">
                Найдено соседних модулей: {pendingNeighborInteriorPrompt.neighbors.length}. Размеры проставятся внутри корпусов по такому же принципу.
              </p>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const q = pendingNeighborInteriorPrompt.queuedCrossedPrompt;
                    setPendingNeighborInteriorPrompt(null);
                    if (q) setPendingInteriorPrompt(q);
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const {
                      neighbors,
                      axis,
                      sign,
                      projectFn,
                      scale,
                      view,
                      viewPart,
                      queuedCrossedPrompt,
                    } = pendingNeighborInteriorPrompt;
                    setPendingNeighborInteriorPrompt(null);
                    if (neighbors.length === 0) {
                      if (queuedCrossedPrompt) setPendingInteriorPrompt(queuedCrossedPrompt);
                      return;
                    }
                    if (cascadeRafRef.current) cancelAnimationFrame(cascadeRafRef.current);

                    const batchPayload: Array<Omit<CustomDimension, 'id'>> = [];
                    const animEntries: Array<{
                      s1: { sx: number; sy: number };
                      s2: { sx: number; sy: number };
                      p1: Vec3Mm;
                      p2: Vec3Mm;
                      text: string;
                    }> = [];

                    neighbors.forEach((n, nIdx) => {
                      const nGroupId = `int2d_nb_${Date.now().toString(36)}_${nIdx}_${Math.random().toString(36).slice(2, 5)}`;
                      n.result.fullSegments.forEach((seg) => {
                        batchPayload.push({
                          p1: seg.p1,
                          p2: seg.p2,
                          kind: 'linear',
                          offsetVec: n.result.offsetVec,
                          offsetMm: 0,
                          moduleId: n.moduleId,
                          customText: `${seg.lengthMm}`,
                          interiorMeta: {
                            groupId: nGroupId,
                            axis,
                            sign,
                            bayIndex: n.result.bayIndex,
                            startFrac: 0,
                            role: 'gap',
                          },
                        });
                        animEntries.push({
                          s1: projectFn(seg.p1),
                          s2: projectFn(seg.p2),
                          p1: seg.p1,
                          p2: seg.p2,
                          text: `${seg.lengthMm}`,
                        });
                      });
                    });

                    if (animEntries.length === 0) {
                      if (queuedCrossedPrompt) setPendingInteriorPrompt(queuedCrossedPrompt);
                      return;
                    }

                    const startBase = performance.now();
                    const staggerMs = 95;
                    const durationMs = 240;
                    const played = new Array<boolean>(animEntries.length).fill(false);

                    const tickNeighbors2D = () => {
                      const now = performance.now();
                      let allDone = true;
                      const visible: DrawingDimension[] = [];

                      animEntries.forEach((ae, idx) => {
                        const st = startBase + idx * staggerMs;
                        if (now >= st) {
                          if (!played[idx]) {
                            played[idx] = true;
                            playInteriorCascadeNote(idx, animEntries.length);
                          }
                          const t = Math.min(1, (now - st) / durationMs);
                          if (t < 1) allDone = false;
                          const eased = Math.max(0.08, 1 - Math.pow(1 - t, 3));
                          visible.push({
                            id: `__casc_nb_${idx}__`,
                            docType,
                            kind: 'linear',
                            view,
                            viewPart,
                            points: [
                              { sx: ae.s1.sx, sy: ae.s1.sy, p3: ae.p1 },
                              {
                                sx: ae.s1.sx + (ae.s2.sx - ae.s1.sx) * eased,
                                sy: ae.s1.sy + (ae.s2.sy - ae.s1.sy) * eased,
                                p3: ae.p2,
                              },
                            ],
                            offsetMm: 0,
                            axisLock: 'auto',
                            paperPerRealMm: scale,
                            customText: ae.text,
                          });
                        } else {
                          allDone = false;
                        }
                      });

                      setRapidCascadeDims(visible);

                      if (!allDone) {
                        cascadeRafRef.current = requestAnimationFrame(tickNeighbors2D);
                      } else {
                        cascadeRafRef.current = 0;
                        setRapidCascadeDims([]);
                        playInteriorCompleteChime();
                        if (onAddCustomDimensionsBatch) {
                          onAddCustomDimensionsBatch(batchPayload);
                        } else {
                          batchPayload.forEach((b) => onAddCustomDimension(b.p1, b.p2, b));
                        }
                        if (queuedCrossedPrompt) {
                          setPendingInteriorPrompt(queuedCrossedPrompt);
                        }
                      }
                    };

                    cascadeRafRef.current = requestAnimationFrame(tickNeighbors2D);
                  }}
                  className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  Да, проставить
                </button>
              </div>
            </div>
          )}

          {/* Rapid Interior Crossed-Element Thickness Inline Dimensions Prompt */}
          {pendingInteriorPrompt && (
            <div
              className="fixed z-40 w-72 rounded-xl border border-orange-200 bg-white p-3 text-xs shadow-2xl print:hidden"
              style={{
                left: Math.min(window.innerWidth - 300, Math.max(12, pendingInteriorPrompt.clientX + 12)),
                top: Math.min(window.innerHeight - 160, Math.max(12, pendingInteriorPrompt.clientY + 12)),
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  Проставить толщины деталей?
                </span>
                <button
                  type="button"
                  onClick={() => setPendingInteriorPrompt(null)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mb-2.5 text-[11px] text-slate-600">
                Пересечено полок/стоек: {pendingInteriorPrompt.crossedElements.length} (толщина{' '}
                {Array.from(
                  new Set(pendingInteriorPrompt.crossedElements.map((c) => `${Math.round(c.thicknessMm)} мм`)),
                ).join(', ')}
                ). Числа разместятся на той же размерной линии с противоположной стороны.
              </p>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingInteriorPrompt(null)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = pendingInteriorPrompt;
                    setPendingInteriorPrompt(null);
                    const batch: Array<Omit<CustomDimension, 'id'>> = p.crossedElements.map((el) => ({
                      p1: el.p1,
                      p2: el.p2,
                      kind: 'linear',
                      offsetVec: p.offsetVec,
                      offsetMm: 0,
                      textFlip: true,
                      moduleId: p.moduleId,
                      customText: `${Math.round(el.thicknessMm)}`,
                      interiorMeta: {
                        groupId: p.groupId,
                        axis: p.axis,
                        sign: p.sign,
                        bayIndex: p.bayIndex,
                        startFrac: p.startFrac,
                        role: 'thickness',
                      },
                    }));
                    if (onAddCustomDimensionsBatch) {
                      onAddCustomDimensionsBatch(batch);
                    } else {
                      batch.forEach((b) => onAddCustomDimension(b.p1, b.p2, b));
                    }
                  }}
                  className="rounded-md bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
                >
                  Да, проставить
                </button>
              </div>
            </div>
          )}

          {/* Rapid Overall Module Prompt: "Расставить все на уровне?" with Cascade Animation + Sound */}
          {pendingRowLevelPrompt && (
            <div
              className="fixed z-40 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-2xl print:hidden"
              style={{
                left: Math.min(window.innerWidth - 300, Math.max(12, pendingRowLevelPrompt.clientX + 12)),
                top: Math.min(window.innerHeight - 160, Math.max(12, pendingRowLevelPrompt.clientY + 12)),
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  Расставить все на уровне?
                </span>
                <button
                  type="button"
                  onClick={() => setPendingRowLevelPrompt(null)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mb-2.5 text-[11px] text-slate-600">
                Найдено модулей в ряду на этом уровне: {pendingRowLevelPrompt.dims.length}. Проставить цепным размером на том же вылете?
              </p>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingRowLevelPrompt(null)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetDims = pendingRowLevelPrompt.dims;
                    setPendingRowLevelPrompt(null);
                    if (targetDims.length === 0) return;
                    if (cascadeRafRef.current) cancelAnimationFrame(cascadeRafRef.current);

                    const startBase = performance.now();
                    const staggerMs = 125;
                    const durationMs = 280;
                    const played = new Array<boolean>(targetDims.length).fill(false);

                    const tick = () => {
                      const now = performance.now();
                      let allDone = true;
                      const visibleAnimated: DrawingDimension[] = [];

                      targetDims.forEach((td, idx) => {
                        const st = startBase + idx * staggerMs;
                        if (now >= st) {
                          if (!played[idx]) {
                            played[idx] = true;
                            playDimensionCascadeNote(idx + 1, targetDims.length + 1);
                          }
                          const t = Math.min(1, (now - st) / durationMs);
                          if (t < 1) allDone = false;
                          const eased = 1 - Math.pow(1 - t, 3);
                          visibleAnimated.push({
                            ...td,
                            offsetMm: Number(Math.max(1.2, td.offsetMm * eased).toFixed(2)),
                          });
                        } else {
                          allDone = false;
                        }
                      });

                      setRapidCascadeDims(visibleAnimated);

                      if (!allDone) {
                        cascadeRafRef.current = requestAnimationFrame(tick);
                      } else {
                        cascadeRafRef.current = 0;
                        setRapidCascadeDims([]);
                        playDimensionCompleteChime();
                        if (onAddDrawingDimensionsBatch) {
                          onAddDrawingDimensionsBatch(targetDims);
                        } else {
                          targetDims.forEach((d) => onAddDrawingDimension(d));
                        }
                      }
                    };

                    cascadeRafRef.current = requestAnimationFrame(tick);
                  }}
                  className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  Да
                </button>
              </div>
            </div>
          )}

          {/* Floating Inline Module Editor (2D ↔ 3D Real-Time Sync) */}
          {selectedMod && docType !== 'specification' && (
            <div className="absolute bottom-4 left-4 z-20 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-xl print:hidden">
              <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="truncate font-bold text-slate-900">Редактирование на чертеже</span>
                <button
                  type="button"
                  onClick={() => setSelectedModId(null)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={selectedMod.name}
                onChange={(e) => onUpdateModule(selectedMod.id, { name: e.target.value }, true)}
                className="mb-2 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-500">Ширина</span>
                  <input
                    type="number"
                    step={10}
                    min={100}
                    value={selectedMod.w}
                    onChange={(e) =>
                      onUpdateModule(selectedMod.id, { w: Number(e.target.value) || 100 }, true)
                    }
                    className="rounded border border-slate-200 px-1.5 py-1 font-mono-num text-xs"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-500">Высота</span>
                  <input
                    type="number"
                    step={10}
                    min={16}
                    value={selectedMod.h}
                    onChange={(e) =>
                      onUpdateModule(selectedMod.id, { h: Number(e.target.value) || 16 }, true)
                    }
                    className="rounded border border-slate-200 px-1.5 py-1 font-mono-num text-xs"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-500">Глубина</span>
                  <input
                    type="number"
                    step={10}
                    min={16}
                    value={selectedMod.d}
                    onChange={(e) =>
                      onUpdateModule(selectedMod.id, { d: Number(e.target.value) || 16 }, true)
                    }
                    className="rounded border border-slate-200 px-1.5 py-1 font-mono-num text-xs"
                  />
                </label>
              </div>
              {(selectedMod.doorCount > 0 || selectedMod.drawerCount > 0) && (
                <div className="mt-2 border-t border-slate-100 pt-2">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-slate-500">
                      Фрезеровка фасада (2D ↔ 3D)
                    </span>
                    <button
                      type="button"
                      onClick={() => setRightTab('library')}
                      className="text-[10px] font-semibold text-teal-700 hover:underline"
                    >
                      Каталог
                    </button>
                  </div>
                  <select
                    value={
                      selectedMod.frontStyle === 'flat'
                        ? 'flat'
                        : selectedMod.frontProfileId ?? 'fiesta-classic'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'flat') {
                        onUpdateModule(selectedMod.id, { frontStyle: 'flat' }, true);
                      } else {
                        onUpdateModule(
                          selectedMod.id,
                          { frontStyle: 'profile-classic', frontProfileId: val },
                          true,
                        );
                      }
                    }}
                    className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800"
                  >
                    {MILLING_CATALOG_ITEMS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.shortName} ({item.thicknessMm} мм)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Right Sheet Panel: Свойства листа + Библиотека и фрезеровка (NEVER printed) */}
        {rightPanelOpen && (
          <aside className="cad-scroll flex w-80 shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white text-xs print:hidden">
            {/* Panel Tab Header */}
            <div className="flex shrink-0 items-center border-b border-slate-200 bg-slate-50 p-1.5 gap-1">
              <button
                type="button"
                onClick={() => setRightTab('properties')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-colors ${
                  rightTab === 'properties'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                <span>Свойства листа</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('library')}
                title="Открыть папку библиотеки листов и выбора фрезеровки фасадов"
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-colors ${
                  rightTab === 'library'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path
                    d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l1.8 2H19.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-11Z"
                    fill="currentColor"
                    fillOpacity="0.14"
                  />
                  <rect x="7" y="10.5" width="10" height="5.5" rx="0.6" strokeWidth={1.35} />
                  <rect x="8.8" y="11.9" width="6.4" height="2.7" rx="0.2" strokeWidth={1.1} />
                </svg>
                <span>Библиотека</span>
              </button>
            </div>

            {rightTab === 'properties' ? (
              <div className="cad-scroll flex flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
                {/* Format, Orientation, Scale */}
                <div>
                  <div className="mb-1.5 font-semibold text-slate-800">
                    Лист ({DOC_TABS.find((t) => t.id === docType)?.label})
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={config.paperFormat}
                      onChange={(e) =>
                        updateConfig({ ...config, paperFormat: e.target.value as 'A4' | 'A3' })
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                    >
                      <option value="A4">Формат A4</option>
                      <option value="A3">Формат A3</option>
                    </select>
                    <select
                      value={config.orientation}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          orientation: e.target.value as 'landscape' | 'portrait',
                        })
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                    >
                      <option value="landscape">Альбомная</option>
                      <option value="portrait">Книжная</option>
                    </select>
                  </div>
                  {docType === 'agreement' && (
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">Масштаб видов:</span>
                      <select
                        value={config.scaleMode}
                        onChange={(e) =>
                          updateConfig({
                            ...config,
                            scaleMode: e.target.value as DrawingConfig['scaleMode'],
                          })
                        }
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num text-xs"
                      >
                        <option value="auto">Авто ({scaleLabel})</option>
                        <option value="1:10">1:10</option>
                        <option value="1:20">1:20</option>
                        <option value="1:25">1:25</option>
                        <option value="1:50">1:50</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Global Axonometry Display Mode (applies across all sheets automatically) */}
                {docType !== 'specification' && (
                  <div className="border-t border-slate-100 pt-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Отображение аксонометрии</span>
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                        На все листы
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      {AXON_MODES.map((m) => (
                        <label
                          key={m.id}
                          className={`flex cursor-pointer items-center gap-2 rounded border px-2 py-1 text-[11px] transition-colors ${
                            axonMode === m.id
                              ? 'border-blue-300 bg-blue-50 font-semibold text-blue-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="axon-display-mode"
                            checked={axonMode === m.id}
                            onChange={() => syncAxonDisplayMode(m.id)}
                            className="text-blue-600"
                          />
                          <span>{m.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Views & Independent Dragging */}
                {docType !== 'specification' && (
                  <div className="border-t border-slate-100 pt-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Компоновка видов</span>
                      <button
                        type="button"
                        onClick={handleResetViewPositions}
                        className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Сброс поз.</span>
                      </button>
                    </div>
                    {docType === 'agreement' ? (
                      <div className="flex flex-col gap-1">
                        {(['top', 'front', 'right', 'iso'] as DrawingViewKey[]).map((v) => (
                          <label key={v} className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={config.enabledViews.includes(v)}
                              onChange={() => toggleView(v)}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span>{VIEW_LABELS[v]}</span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={config.enabledViews.includes('iso')}
                            onChange={() => toggleView('iso')}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span>Аксонометрия корпуса</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={config.enabledViews.includes('front')}
                            onChange={() => toggleView('front')}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span>Аксонометрия фасадов (если есть)</span>
                        </label>
                        {hasAssemblyOffsets && (
                          <div className="mt-1 text-[10px] text-emerald-700">
                            Позиции видов скорректированы вручную
                          </div>
                        )}
                      </div>
                    )}
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                      <Move className="h-3 w-3 shrink-0" />
                      <span>Перетаскивайте любой вид напрямую мышкой</span>
                    </p>
                  </div>
                )}

                {/* Callout Bounding Rectangle Settings (Assembly) */}
                {docType === 'assembly' && assemblyModuleId !== '__overview__' && (
                  <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Область выносок (прямоугольник)</span>
                      <span className="font-mono-num text-[11px] text-blue-700">
                        {Math.round(config.calloutBoxPadMm ?? 11)} мм
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={34}
                      step={1}
                      value={config.calloutBoxPadMm ?? 11}
                      onChange={(e) =>
                        updateConfig({ ...config, calloutBoxPadMm: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600"
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(config.showCalloutBounds)}
                        onChange={(e) =>
                          updateConfig({ ...config, showCalloutBounds: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Показать контур прямоугольника выносок</span>
                    </label>
                  </div>
                )}

                {/* Node A & 3D Sections */}
                {docType !== 'specification' && (
                  <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Узел разреза А (лист)</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSheetNodeState(activeSheetKey, {
                            ...activeNodeState,
                            enabled: !activeNodeState.enabled,
                          })
                        }
                        className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                          activeNodeState.enabled
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {activeNodeState.enabled ? (
                          <>
                            <Eye className="h-3 w-3" />
                            <span>Вкл</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3 w-3" />
                            <span>Выкл</span>
                          </>
                        )}
                      </button>
                    </div>

                    {activeNodeState.enabled && (
                      <div className="flex flex-col gap-2 rounded-lg border border-sky-200 bg-sky-50/60 p-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-700">Диаметр узла:</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={60}
                              max={800}
                              step={10}
                              value={Math.round(activeNodeState.diameterMm)}
                              onChange={(e) =>
                                onUpdateSheetNodeState(activeSheetKey, {
                                  ...activeNodeState,
                                  diameterMm: Math.max(
                                    60,
                                    Math.min(800, Number(e.target.value) || 220),
                                  ),
                                })
                              }
                              className="w-16 rounded border border-sky-200 bg-white px-1.5 py-0.5 font-mono-num text-xs"
                            />
                            <span className="text-[10px] text-slate-500">мм</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={60}
                          max={600}
                          step={10}
                          value={Math.min(600, Math.max(60, activeNodeState.diameterMm))}
                          onChange={(e) =>
                            onUpdateSheetNodeState(activeSheetKey, {
                              ...activeNodeState,
                              diameterMm: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-600"
                        />

                        {docType === 'assembly' && assemblyModuleId !== '__overview__' && (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-600">Масштаб узла А:</span>
                              <select
                                value={config.detailScaleMode}
                                onChange={(e) =>
                                  updateConfig({
                                    ...config,
                                    detailScaleMode: e.target.value as DrawingConfig['detailScaleMode'],
                                  })
                                }
                                className="rounded border border-sky-200 bg-white px-2 py-0.5 font-mono-num text-[11px]"
                              >
                                <option value="auto">Авто</option>
                                <option value="2:1">2:1</option>
                                <option value="5:1">5:1</option>
                                <option value="10:1">10:1</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsPickingNodeFocus((v) => !v)}
                              className={`flex items-center justify-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                                isPickingNodeFocus
                                  ? 'bg-orange-600 text-white'
                                  : 'border border-sky-300 bg-white text-sky-800 hover:bg-sky-100'
                              }`}
                            >
                              <Crosshair className="h-3.5 w-3.5" />
                              <span>
                                {isPickingNodeFocus
                                  ? 'Кликните точку на модуле...'
                                  : 'Привязать узел к точке модуля'}
                              </span>
                            </button>
                          </>
                        )}

                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span>Перетащите круг А мышкой</span>
                          {(activeNodeState.insetPos || activeNodeState.focusLocal) && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSheetNodeState(activeSheetKey, {
                                  ...activeNodeState,
                                  insetPos: undefined,
                                  focusLocal: undefined,
                                })
                              }
                              className="text-blue-600 hover:underline"
                            >
                              Сброс поз.
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Available 3D Sections */}
                    <div className="mt-1 text-[11px] font-semibold text-slate-600">
                      Доступные 3D-разрезы и сечения:
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="drawing-section"
                        checked={selectedSectionId === null}
                        onChange={() => onSelectSectionId(null)}
                        className="text-sky-600"
                      />
                      <span>Без 3D-сечения сцены</span>
                    </label>
                    {activeSection.enabled && (
                      <label className="flex items-center gap-2 cursor-pointer rounded bg-sky-50 px-2 py-1 text-sky-900 font-medium">
                        <input
                          type="radio"
                          name="drawing-section"
                          checked={selectedSectionId === '__active__'}
                          onChange={() => onSelectSectionId('__active__')}
                          className="text-sky-600"
                        />
                        <span>
                          Текущий 3D-разрез ({activeSection.mode === 'plane' ? 'Плоскость' : 'Местный'})
                        </span>
                      </label>
                    )}
                    {savedSections.map((sec) => (
                      <div
                        key={sec.id}
                        className="flex items-center justify-between gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1"
                      >
                        <label className="flex min-w-0 flex-1 items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="drawing-section"
                            checked={selectedSectionId === sec.id}
                            onChange={() => onSelectSectionId(sec.id)}
                            className="text-sky-600"
                          />
                          <span className="truncate font-medium text-slate-700">{sec.name}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => onDeleteSavedSection(sec.id)}
                          className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Dimensions & Callouts Management */}
                <div className="border-t border-slate-100 pt-3 flex flex-col gap-1.5">
                  <div className="font-semibold text-slate-800">Размеры и выноски</div>
                  {docType === 'agreement' &&
                    (
                      [
                        ['showOverallDims', 'Габаритные цепи стен'],
                        ['showModuleDims', 'Размеры модулей'],
                        ['showCustomDims', '3D-размеры со сцены'],
                        ['showPositionNumbers', 'Номера позиций'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config[key]}
                          onChange={(e) => updateConfig({ ...config, [key]: e.target.checked })}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>{label}</span>
                      </label>
                    ))}

                  {docType === 'assembly' && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showPositionNumbers}
                        onChange={(e) =>
                          updateConfig({ ...config, showPositionNumbers: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Автовыноски позиций деталей</span>
                    </label>
                  )}

                  {currentDocDims.length > 0 && (
                    <div className="mt-1 flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-blue-700">
                        Размеры ГОСТ ({currentDocDims.length}):
                      </span>
                      {currentDocDims.map((d, idx) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between rounded bg-blue-50 px-2 py-0.5 text-[11px]"
                        >
                          <span>
                            #{idx + 1}{' '}
                            {d.kind === 'linear'
                              ? 'Линейный'
                              : d.kind === 'reverse'
                                ? `Наоборот (${d.points.length})`
                                : d.kind === 'chain'
                                  ? `Цепь (${d.points.length})`
                                  : d.kind === 'baseline'
                                    ? `От базы (${d.points.length})`
                                    : d.kind === 'radial'
                                      ? 'Радиус R'
                                      : 'Диаметр Ø'}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteDrawingDimension(d.id)}
                            className="text-red-600 hover:underline"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {currentDocCallouts.length > 0 && (
                    <div className="mt-1 flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-emerald-700">
                        Выноски ({currentDocCallouts.length}):
                      </span>
                      {currentDocCallouts.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px]"
                        >
                          <span className="truncate">{c.text}</span>
                          <button
                            type="button"
                            onClick={() => onDeleteDrawingCallout(c.id)}
                            className="text-red-600 hover:underline"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {docType === 'agreement' && customDimensions.length > 0 && (
                    <div className="mt-1 flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-orange-700">
                        3D-размеры ({customDimensions.length}):
                      </span>
                      {customDimensions.map((d, idx) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between rounded bg-orange-50 px-2 py-0.5 text-[11px] font-mono-num"
                        >
                          <span>
                            #{idx + 1}:{' '}
                            {Math.round(Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z))}{' '}
                            мм
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteCustomDimension(d.id)}
                            className="text-red-600 hover:underline"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Agreement Notes & Stamp */}
                <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
                  <div className="font-semibold text-slate-800">Штамп и таблицы</div>
                  {docType === 'agreement' && (
                    <>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-slate-500">Таблица модулей на листе</span>
                        <select
                          value={config.specPosition}
                          onChange={(e) =>
                            updateConfig({
                              ...config,
                              specPosition: e.target.value as DrawingConfig['specPosition'],
                            })
                          }
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
                        >
                          <option value="hidden">Скрыть (чистый лист)</option>
                          <option value="right">Справа колонкой</option>
                          <option value="bottom">Снизу таблицей</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-slate-500">Описание материалов (внизу)</span>
                        <textarea
                          rows={2}
                          value={config.agreementNotes}
                          onChange={(e) =>
                            updateConfig({ ...config, agreementNotes: e.target.value })
                          }
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
                        />
                      </label>
                    </>
                  )}

                  {docType !== 'assembly' && (
                    <select
                      value={config.stampPosition}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          stampPosition: e.target.value as DrawingConfig['stampPosition'],
                        })
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
                    >
                      <option value="bottom-right">Штамп: в правом нижнем углу</option>
                      <option value="bottom-full">Штамп: на всю ширину снизу</option>
                      <option value="hidden">Скрыть штамп</option>
                    </select>
                  )}

                  <div className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                    <input
                      type="text"
                      placeholder="Помещение / объект"
                      value={config.stamp.title}
                      onChange={(e) =>
                        updateConfig({ ...config, stamp: { ...config.stamp, title: e.target.value } })
                      }
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Договор / заказ №"
                      value={config.stamp.orderNumber}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          stamp: { ...config.stamp, orderNumber: e.target.value },
                        })
                      }
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Подзаголовок документа"
                      value={config.stamp.docSubtitle}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          stamp: { ...config.stamp, docSubtitle: e.target.value },
                        })
                      }
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        placeholder="Разработал"
                        value={config.stamp.author}
                        onChange={(e) =>
                          updateConfig({
                            ...config,
                            stamp: { ...config.stamp, author: e.target.value },
                          })
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Проверил"
                        value={config.stamp.checker}
                        onChange={(e) =>
                          updateConfig({
                            ...config,
                            stamp: { ...config.stamp, checker: e.target.value },
                          })
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        placeholder="Лист"
                        value={config.stamp.sheetNumber}
                        onChange={(e) =>
                          updateConfig({
                            ...config,
                            stamp: { ...config.stamp, sheetNumber: e.target.value },
                          })
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 font-mono-num text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Листов"
                        value={config.stamp.sheetsTotal}
                        onChange={(e) =>
                          updateConfig({
                            ...config,
                            stamp: { ...config.stamp, sheetsTotal: e.target.value },
                          })
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 font-mono-num text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Library Tab: Фрезеровка фасадов (2D ↔ 3D) + Библиотека чертежей */
              <div className="cad-scroll flex flex-1 flex-col gap-3 overflow-y-auto p-3">
                {/* Facade Milling Folder inside Drawings (synced 2D <-> 3D) */}
                {(() => {
                  const targetMod =
                    selectedMod ??
                    (docType === 'assembly' && assemblyModuleId !== '__overview__'
                      ? modules.find((m) => m.id === assemblyModuleId) ?? null
                      : null);
                  const currentProfileId = targetMod
                    ? targetMod.frontStyle === 'flat'
                      ? 'flat'
                      : targetMod.frontProfileId ?? 'fiesta-classic'
                    : null;

                  const applyMilling = (profileId: string, all = false) => {
                    const patch: Partial<SceneModule> =
                      profileId === 'flat'
                        ? { frontStyle: 'flat' }
                        : { frontStyle: 'profile-classic', frontProfileId: profileId };
                    if (!all && targetMod) {
                      onUpdateModule(targetMod.id, patch, true);
                    } else {
                      modules
                        .filter((m) => m.doorCount > 0 || m.drawerCount > 0)
                        .forEach((m) => onUpdateModule(m.id, patch, true));
                    }
                  };

                  return (
                    <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-2">
                      <div className="mb-1.5 flex items-center justify-between gap-1">
                        <span className="font-bold text-teal-900">
                          Фрезеровка фасадов (2D ↔ 3D)
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 border border-teal-200">
                          {targetMod ? targetMod.name.slice(0, 14) : 'Все модули'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {MILLING_CATALOG_ITEMS.map((item) => {
                          const isCur = currentProfileId === item.id;
                          const thumb = millingThumbnails[item.id];
                          return (
                            <div
                              key={item.id}
                              className={`group relative flex flex-col rounded-md border p-1.5 transition-colors ${
                                isCur
                                  ? 'border-teal-600 bg-white ring-1 ring-teal-500'
                                  : 'border-slate-200 bg-white hover:border-teal-400'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => applyMilling(item.id, !targetMod)}
                                className="flex flex-col items-stretch text-left"
                              >
                                <div className="relative h-14 w-full overflow-hidden rounded bg-slate-100">
                                  {thumb ? (
                                    <img
                                      src={thumb}
                                      alt={item.shortName}
                                      className="h-full w-full object-contain"
                                    />
                                  ) : (
                                    <MillingCrossSectionSvg item={item} className="h-full w-full" />
                                  )}
                                </div>
                                <div className="mt-1 truncate text-[10px] font-semibold text-slate-800">
                                  {item.shortName}
                                </div>
                                <div className="text-[9px] text-slate-500 font-mono-num">
                                  {item.thicknessMm} мм
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPreviewMillingItem(item);
                                }}
                                title="Увеличить 3D-профиль и сечение"
                                className="absolute right-1 top-1 rounded bg-white/90 p-1 text-slate-600 shadow-xs hover:bg-teal-600 hover:text-white"
                              >
                                <ZoomIn className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-between pt-1 border-t border-slate-200">
                  <span className="font-bold text-slate-700">Структура пакета листов</span>
                  {deletedSheetKeys.length > 0 && (
                    <button
                      type="button"
                      onClick={onRestoreDeletedSheets}
                      className="text-[11px] font-medium text-blue-600 hover:underline"
                    >
                      Восст. ({deletedSheetKeys.length})
                    </button>
                  )}
                </div>

                {/* Group 1: Agreement (3 sheets) */}
                <div>
                  <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    1. Согласование ({AGREEMENT_SHEETS.length})
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {AGREEMENT_SHEETS.map((sh) => {
                      const key = `agreement:${sh.id}`;
                      const active = docType === 'agreement' && agreementSheet === sh.id;
                      const deleted = deletedSheetKeys.includes(key);
                      const node = getNodeStateForSheet(key);
                      return (
                        <div
                          key={key}
                          className={`group flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                            active
                              ? 'border-blue-300 bg-blue-50 text-blue-900'
                              : deleted
                                ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                                : 'border-transparent hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onChangeDocType('agreement');
                              setAgreementSheet(sh.id);
                            }}
                            className="min-w-0 flex-1 truncate text-left font-medium"
                          >
                            {sh.label}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSheetNodeState(key, { ...node, enabled: !node.enabled })
                            }
                            title={node.enabled ? 'Скрыть узел А' : 'Показать узел А'}
                            className={`rounded p-1 ${
                              node.enabled
                                ? 'text-sky-600 hover:bg-sky-100'
                                : 'text-slate-300 hover:bg-slate-200 hover:text-slate-600'
                            }`}
                          >
                            {node.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleDeleteSheet(key)}
                            title={deleted ? 'Восстановить лист' : 'Удалить лист из пакета'}
                            className={`rounded p-1 ${
                              deleted
                                ? 'text-blue-600 hover:bg-blue-100'
                                : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                            }`}
                          >
                            {deleted ? <RotateCcw className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Group 2: Assembly Sheets */}
                <div>
                  <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    2. Сборочные чертежи ({assemblyData.moduleSpecs.length + 1})
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {(() => {
                      const key = 'assembly:__overview__';
                      const active = docType === 'assembly' && assemblyModuleId === '__overview__';
                      const deleted = deletedSheetKeys.includes(key);
                      return (
                        <div
                          className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                            active
                              ? 'border-blue-300 bg-blue-50 text-blue-900'
                              : deleted
                                ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                                : 'border-transparent hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onChangeDocType('assembly');
                              setAssemblyModuleId('__overview__');
                            }}
                            className="min-w-0 flex-1 truncate text-left font-medium"
                          >
                            Общая схема (корпусы 1..{assemblyData.moduleSpecs.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleDeleteSheet(key)}
                            title={deleted ? 'Восстановить лист' : 'Удалить лист'}
                            className={`rounded p-1 ${
                              deleted
                                ? 'text-blue-600 hover:bg-blue-100'
                                : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                            }`}
                          >
                            {deleted ? <RotateCcw className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      );
                    })()}

                    {assemblyData.moduleSpecs.map((ms) => {
                      const key = `assembly:${ms.module.id}`;
                      const active = docType === 'assembly' && assemblyModuleId === ms.module.id;
                      const deleted = deletedSheetKeys.includes(key);
                      const node = getNodeStateForSheet(key);
                      return (
                        <div
                          key={key}
                          className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                            active
                              ? 'border-blue-300 bg-blue-50 text-blue-900'
                              : deleted
                                ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                                : 'border-transparent hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onChangeDocType('assembly');
                              setAssemblyModuleId(ms.module.id);
                            }}
                            className="min-w-0 flex-1 truncate text-left"
                          >
                            <span className="font-mono-num font-bold text-blue-700 mr-1">
                              К{ms.moduleIndex}
                            </span>
                            <span>{ms.module.name}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSheetNodeState(key, { ...node, enabled: !node.enabled })
                            }
                            title={
                              node.enabled
                                ? 'Отключить узел А на этом модуле'
                                : 'Включить узел А на этом модуле'
                            }
                            className={`rounded p-1 ${
                              node.enabled
                                ? 'text-sky-600 hover:bg-sky-100'
                                : 'text-slate-300 hover:bg-slate-200 hover:text-slate-600'
                            }`}
                          >
                            {node.enabled ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleDeleteSheet(key)}
                            title={deleted ? 'Восстановить лист' : 'Удалить лист из пакета'}
                            className={`rounded p-1 ${
                              deleted
                                ? 'text-blue-600 hover:bg-blue-100'
                                : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                            }`}
                          >
                            {deleted ? (
                              <RotateCcw className="h-3.5 w-3.5" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Group 3: Specification */}
                <div>
                  <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    3. Спецификация
                  </div>
                  {(() => {
                    const key = 'specification:main';
                    const active = docType === 'specification';
                    const deleted = deletedSheetKeys.includes(key);
                    return (
                      <div
                        className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                          active
                            ? 'border-blue-300 bg-blue-50 text-blue-900'
                            : deleted
                              ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                              : 'border-transparent hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onChangeDocType('specification')}
                          className="min-w-0 flex-1 truncate text-left font-medium"
                        >
                          Спецификация материалов и раскрой
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleDeleteSheet(key)}
                          title={deleted ? 'Восстановить лист' : 'Удалить лист'}
                          className={`rounded p-1 ${
                            deleted
                              ? 'text-blue-600 hover:bg-blue-100'
                              : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                          }`}
                        >
                          {deleted ? (
                            <RotateCcw className="h-3.5 w-3.5" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Hidden Multi-Page Agreement Album for Print-All (3 sheets) */}
      {printAlbumMode && docType === 'agreement' && (
        <div className="drawing-print-album hidden print:block">
          {activeAgreementOrder.map((shId, idx) => {
            const shMeta = AGREEMENT_SHEETS.find((s) => s.id === shId);
            const shDims = drawingDimensions.filter(
              (d) =>
                d.docType === 'agreement' &&
                (d.agreementSheet ?? 'with-facades') === shId,
            );
            const shCalls = drawingCallouts.filter(
              (c) =>
                c.docType === 'agreement' &&
                (c.agreementSheet ?? 'with-facades') === shId,
            );
            const stampCfg: DrawingConfig = {
              ...config,
              stamp: {
                ...config.stamp,
                sheetNumber: `${idx + 1}`,
                sheetsTotal: `${activeAgreementOrder.length}`,
              },
            };
            return (
              <div key={shId} className="drawing-album-page">
                <svg viewBox={`0 0 ${sheetSize.w} ${sheetSize.h}`} className="h-full w-full">
                  <defs>
                    <pattern
                      id={`gost-hatch-agr-${idx}`}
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
                    roomLabel={roomLabelText}
                  />
                  {config.enabledViews.map((v) =>
                    renderAgreementView(v, shId, `alb-agr-${idx}`),
                  )}
                  {config.stampPosition !== 'hidden' && (
                    <GostForm1StampSvg
                      x={layout.stampRect.x}
                      y={layout.stampRect.y}
                      w={layout.stampRect.w}
                      h={layout.stampRect.h}
                      roomLabel={roomLabelText}
                      orderNumber={orderNumberText}
                      subtitle={shMeta?.stampSubtitle ?? config.stamp.docSubtitle}
                      config={stampCfg}
                      scaleLabel={scaleLabel}
                    />
                  )}
                  {!config.hideAllDims &&
                    shDims.map((dim) => (
                      <GostUserDimensionSvg
                        key={`alb-dim-${shId}-${dim.id}`}
                        dim={dim}
                        paperPerRealMm={scaleFactor}
                        lineSettings={lineSettings}
                      />
                    ))}
                  {shCalls.map((c) => (
                    <GostCalloutSvg
                      key={`alb-call-${shId}-${c.id}`}
                      callout={c}
                      color={lineSettings.dimColor}
                      thinStrokeMm={thinMm}
                      fontSizeMm={lineSettings.textFontSizeMm}
                    />
                  ))}
                </svg>
              </div>
            );
          })}
        </div>
      )}

      {/* Hidden Multi-Page Assembly Album for Print-All */}
      {printAlbumMode && docType === 'assembly' && (
        <div className="drawing-print-album hidden print:block">
          {activeAssemblyOrder.map((sheetModId, idx) => (
            <div key={sheetModId} className="drawing-album-page">
              <svg viewBox={`0 0 ${sheetSize.w} ${sheetSize.h}`} className="h-full w-full">
                <defs>
                  <pattern
                    id="gost-hatch-alb"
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
                  moduleSpecs={assemblyData.moduleSpecs}
                  selectedModuleId={sheetModId}
                  config={config}
                  lineSettings={lineSettings}
                  resolvedSection={resolvedSection}
                  nodeState={getNodeStateForSheet(`assembly:${sheetModId}`)}
                  hitBoxesRef={{ current: [] }}
                  clipIdSuffix={`alb-${idx}`}
                />
              </svg>
            </div>
          ))}
        </div>
      )}

      {/* Unified Radial Pie Menu (1:1 parity with 3D Viewport) */}
      {radialMenu && (
        <RadialPieMenu
          x={radialMenu.x}
          y={radialMenu.y}
          items={UNIFIED_RADIAL_COMMANDS}
          activeId={
            activeTool.startsWith('dim-') ? `dim:${activeTool.slice(4)}` : activeTool
          }
          onSelect={(id) => {
            setRadialMenu(null);
            if (id === 'select') {
              resetActiveToolState();
              setActiveTool('select');
              return;
            }
            if (id === 'sec:settings') {
              onOpenSettings?.();
              return;
            }
            if (id === 'sec:local') {
              const target =
                selectedMod ??
                (docType === 'assembly' && assemblyModuleId !== '__overview__'
                  ? modules.find((m) => m.id === assemblyModuleId) ?? null
                  : null);
              onUpdateSection?.({
                enabled: true,
                mode: 'local',
                localCenter: target
                  ? { x: target.x, y: target.y + target.h * 0.5, z: target.z }
                  : activeSection.localCenter,
              });
              onSelectSectionId('__active__');
              onUpdateSheetNodeState(activeSheetKey, { ...activeNodeState, enabled: true });
              return;
            }
            if (id === 'sec:plane') {
              const target =
                selectedMod ??
                (docType === 'assembly' && assemblyModuleId !== '__overview__'
                  ? modules.find((m) => m.id === assemblyModuleId) ?? null
                  : null);
              onUpdateSection?.({
                enabled: true,
                mode: 'plane',
                planePoint: target
                  ? { x: target.x, y: target.y + target.h * 0.5, z: target.z }
                  : activeSection.planePoint,
              });
              onSelectSectionId('__active__');
              return;
            }
            if (id.startsWith('dim:')) {
              resetActiveToolState();
              setActiveTool(`dim-${id.slice(4)}` as DrawingToolMode);
              return;
            }
            resetActiveToolState();
            setActiveTool(id as DrawingToolMode);
          }}
          onClose={() => setRadialMenu(null)}
        />
      )}

      {/* Facade Milling 3D Inspector Modal inside Drawings (2D <-> 3D sync) */}
      <MillingPreviewModal
        item={previewMillingItem}
        hasSelectedModuleWithFacades={Boolean(
          selectedMod && (selectedMod.doorCount > 0 || selectedMod.drawerCount > 0),
        )}
        selectedModuleName={selectedMod?.name}
        onApplySelected={(profileId) => {
          const target =
            selectedMod ??
            (docType === 'assembly' && assemblyModuleId !== '__overview__'
              ? modules.find((m) => m.id === assemblyModuleId) ?? null
              : null);
          if (!target) return;
          if (profileId === 'flat') {
            onUpdateModule(target.id, { frontStyle: 'flat' }, true);
          } else {
            onUpdateModule(
              target.id,
              { frontStyle: 'profile-classic', frontProfileId: profileId },
              true,
            );
          }
        }}
        onApplyAll={(profileId) => {
          const patch: Partial<SceneModule> =
            profileId === 'flat'
              ? { frontStyle: 'flat' }
              : { frontStyle: 'profile-classic', frontProfileId: profileId };
          modules
            .filter((m) => m.doorCount > 0 || m.drawerCount > 0)
            .forEach((m) => onUpdateModule(m.id, patch, true));
        }}
        onClose={() => setPreviewMillingItem(null)}
      />
    </div>
  );
};
