import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileImage,
  FileSpreadsheet,
  Hand,
  Link2,
  Maximize2,
  MessageSquarePlus,
  MousePointer,
  PanelRightClose,
  PanelRightOpen,
  PencilRuler,
  Printer,
  RotateCcw,
  Ruler,
  ScanLine,
  Sliders,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AxonDisplayMode,
  CustomDimension,
  DimToolMode,
  DrawingCallout,
  DrawingCalloutSource,
  DrawingConfig,
  DrawingDimension,
  DrawingDimensionKind,
  DrawingDimPoint,
  SceneModule,
  SectionConfig,
  SheetNodeState,
} from '../types/furniture';
import { formatCurrency } from '../utils/costCalculator';
import { pxToPaperMm } from '../utils/drawingDefaults';
import { UNIFIED_DIM_TOOLS, isDimToolMode } from '../utils/dimTools';
import { DEFAULT_RESIZE_DIRECTIONS, ResizeDirections } from '../utils/mathEval';
import { MathNumberInput } from './MathNumberInput';
import { buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { getRoomBounds, getRoomPolygon, getRoomWalls } from '../utils/roomGeometry';
import {
  computeInteriorFillChain,
  computeNeighborInteriorFillDims,
  computeRapidModuleOverallDim,
  computeRowLevelOverallDims,
  InteriorCrossedElement,
  Vec3Mm,
} from '../utils/sectionMath';
import {
  playDimensionCascadeNote,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
  playToolExitClick,
} from '../utils/soundFx';
import { getModuleBounds } from '../utils/snapEngine';
import {
  AssemblySheetContent,
  AssemblySnapPoint,
  computeAssemblyModuleTransform,
  computeAssemblyOverviewTransform,
  ContourRect,
  isoProj,
  ModuleFocusSnapPoint,
  PartHitBox,
  projectPointOntoRectPerimeter,
} from './drawing/AssemblySheetContent';
import { AgreementViewRenderer } from './drawing/AgreementViewRenderer';
import { DrawingOverlays } from './drawing/DrawingOverlays';
import { DrawingRightPanel } from './drawing/DrawingRightPanel';
import {
  computeReverseRefLine,
  computeSmartExtOffset,
  DimSlideDragState,
  DOC_TABS,
  DraggingInsetState,
  DraggingViewState,
  DrawingSheetModalProps,
  DrawingToolMode,
  DrawingViewKey,
  getSheetKey,
  LoupeTargetState,
  PendingCalloutState,
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  SnapCandidate,
  UNIFIED_RADIAL_2D,
} from './drawing/drawingSheetTypes';
import { DrawingSettingsModal } from './drawing/DrawingSettingsModal';
import { RadialPieMenu } from './drawing/RadialPieMenu';
import { SpecificationSheetContent } from './drawing/SpecificationSheetContent';
import {
  GostBorderAndRotatedHeader,
  GostCalloutSvg,
  GostForm1StampSvg,
  GostUserDimensionSvg,
} from './GostSvgPrimitives';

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
  onDuplicateModule,
  onDeleteModule,
  moduleInteraction,
  onToggleModuleInteraction,
  selectedModuleId,
  onSelectModule,
  dimToolMode,
  onChangeDimToolMode,
  dimensionToolActive,
  onToggleDimensionTool,
  showDimensions,
  onToggleShowDimensions,
  onAddCustomDimension,
  onAddCustomDimensionsBatch,
  onUpdateCustomDimension,
  onDeleteCustomDimension,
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

  const [activeTool, setActiveTool] = useState<DrawingToolMode>('select');
  const [classicMenuOpen, setClassicMenuOpen] = useState(false);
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

  const [localSelectedModId, setLocalSelectedModId] = useState<string | null>(null);
  const selectedModId = onSelectModule ? (selectedModuleId ?? null) : localSelectedModId;
  const setSelectedModId = (id: string | null) => {
    setLocalSelectedModId(id);
    onSelectModule?.(id);
  };

  const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
  const [dimSlideDrag, setDimSlideDrag] = useState<DimSlideDragState | null>(null);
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
  const [pendingRowLevelPrompt, setPendingRowLevelPrompt] = useState<PendingRowLevelPromptState | null>(null);
  const [rapidCascadeDims, setRapidCascadeDims] = useState<DrawingDimension[]>([]);
  const cascadeRafRef = useRef<number>(0);
  const [assemblyModuleId, setAssemblyModuleId] = useState<string>('__overview__');

  // Collapsible Right Panel (sheet, annotations, stamp, library), never printed
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<'sheet' | 'annotations' | 'stamp' | 'library'>('sheet');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Radial Pie Menu & Classic Context Menu (unified with 3D)
  const [radialMenu, setRadialMenu] = useState<{ x: number; y: number } | null>(null);
  const [contextMenu2D, setContextMenu2D] = useState<{ x: number; y: number } | null>(null);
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
  const [draggingInset, setDraggingInset] = useState<DraggingInsetState | null>(null);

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
  const [pendingCallout, setPendingCallout] = useState<PendingCalloutState | null>(null);
  const [calloutCustomText, setCalloutCustomText] = useState('');
  const [calloutCircleBadge, setCalloutCircleBadge] = useState(false);
  const [pendingInteriorPrompt, setPendingInteriorPrompt] = useState<PendingInteriorPromptState | null>(null);
  const [interiorIncludeCrossed, setInteriorIncludeCrossed] = useState<boolean>(true);
  const rmbDownRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastInteriorCascadeKeyRef = useRef<string>('');

  const [draggingView, setDraggingView] = useState<DraggingViewState | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [printAlbumMode, setPrintAlbumMode] = useState(false);
  const [resizeDirs, setResizeDirs] = useState<ResizeDirections>(DEFAULT_RESIZE_DIRECTIONS);
  const [wrapSize, setWrapSize] = useState<{ w: number; h: number }>({ w: 960, h: 680 });

  useEffect(() => {
    if (!open) return;
    const el = canvasWrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setWrapSize({ w: r.width, h: r.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, rightPanelOpen, docType, config.paperFormat, config.orientation]);

  const fitToSheet = () => {
    const el = canvasWrapRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setWrapSize({ w: r.width, h: r.height });
      }
    }
    const isAtDefaultView =
      Math.abs(viewZoom - 1) < 0.01 && Math.abs(viewPan.x) < 1 && Math.abs(viewPan.y) < 1;
    setViewZoom(1);
    setViewPan({ x: 0, y: 0 });
    if (isAtDefaultView) {
      if (docType === 'agreement') {
        const hasOffsets = Object.values(config.viewOffsets).some(
          (o) => o && (Math.abs(o.dx) > 0.5 || Math.abs(o.dy) > 0.5),
        );
        if (hasOffsets) {
          updateConfig({
            ...config,
            viewOffsets: {
              top: { dx: 0, dy: 0 },
              front: { dx: 0, dy: 0 },
              right: { dx: 0, dy: 0 },
              iso: { dx: 0, dy: 0 },
            },
          });
        }
      } else if (docType === 'assembly') {
        const curNode = sheetNodeStates[`assembly:${assemblyModuleId}`];
        if (curNode && (curNode.carcassOffset || curNode.facadesOffset || curNode.overviewOffset)) {
          onUpdateSheetNodeState(`assembly:${assemblyModuleId}`, {
            ...curNode,
            carcassOffset: undefined,
            facadesOffset: undefined,
            overviewOffset: undefined,
          });
        }
      }
    }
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
    lastInteriorCascadeKeyRef.current = '';
  };

  const setToolUnified = (nextTool: DrawingToolMode) => {
    setActiveTool(nextTool);
    setClassicMenuOpen(false);
    if (isDimToolMode(nextTool)) {
      onChangeDimToolMode?.(nextTool);
      onToggleDimensionTool?.(true);
    } else if (nextTool === 'select') {
      onToggleDimensionTool?.(false);
    }
  };

  // Sync active tool when modal opens or 3D dimension mode changes
  useEffect(() => {
    if (!open) return;
    if (dimensionToolActive && dimToolMode) {
      setActiveTool(dimToolMode);
    } else if (dimensionToolActive === false) {
      setActiveTool((prev) => (isDimToolMode(prev) ? 'select' : prev));
    }
  }, [open, dimensionToolActive, dimToolMode]);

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
    if (open) {
      setViewZoom(1);
      setViewPan({ x: 0, y: 0 });
    }
  }, [open, config.paperFormat, config.orientation, docType, assemblyModuleId]);

  const drawingKeyCtxRef = useRef({
    radialMenu,
    contextMenu2D,
    classicMenuOpen,
    settingsOpen,
    selectedDimId,
    activeTool,
    activeDimKind: 'linear' as DrawingDimensionKind,
    dimPoints,
    dimOffsetDrag,
    reverseRefLine,
    calloutDrag,
    rapidDrag,
    pendingCallout,
    pendingInteriorPrompt,
    pendingRowLevelPrompt,
    isPickingNodeFocus,
    customDimensions,
    commitDimPoints: () => {},
    resetActiveToolState: () => {},
    setToolUnified: (_t: DrawingToolMode) => {},
    onDeleteCustomDimension,
    onDeleteDrawingDimension,
  });

  // Keyboard shortcuts inside Drawing Studio (Esc staged cancel, Del selected dim, Enter commit chain, Q radial menu, Space pan)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      const ctx = drawingKeyCtxRef.current;
      const modKey = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if (e.key === 'Escape') {
        if (
          ctx.radialMenu ||
          ctx.contextMenu2D ||
          ctx.classicMenuOpen ||
          ctx.settingsOpen ||
          ctx.pendingCallout ||
          ctx.pendingInteriorPrompt ||
          ctx.pendingRowLevelPrompt
        ) {
          setRadialMenu(null);
          setContextMenu2D(null);
          setClassicMenuOpen(false);
          setSettingsOpen(false);
          setPendingCallout(null);
          setPendingInteriorPrompt(null);
          setPendingRowLevelPrompt(null);
          return;
        }
        const hasDraft = Boolean(
          ctx.dimPoints.length > 0 ||
            ctx.dimOffsetDrag ||
            ctx.reverseRefLine ||
            ctx.calloutDrag ||
            ctx.rapidDrag,
        );
        if (hasDraft) {
          ctx.resetActiveToolState();
          playToolExitClick();
          return;
        }
        if (ctx.selectedDimId) {
          setSelectedDimId(null);
          return;
        }
        ctx.resetActiveToolState();
        ctx.setToolUnified('select');
        playToolExitClick();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.selectedDimId) {
        e.preventDefault();
        if (ctx.customDimensions.some((cd) => cd.id === ctx.selectedDimId)) {
          ctx.onDeleteCustomDimension(ctx.selectedDimId);
        } else {
          ctx.onDeleteDrawingDimension(ctx.selectedDimId);
        }
        setSelectedDimId(null);
      } else if (
        e.key === 'Enter' &&
        !modKey &&
        !e.altKey &&
        (ctx.activeDimKind === 'chain' ||
          ctx.activeDimKind === 'baseline' ||
          ctx.activeDimKind === 'reverse') &&
        ctx.dimPoints.length >= 2
      ) {
        e.preventDefault();
        ctx.commitDimPoints();
      } else if (
        !e.repeat &&
        !modKey &&
        !e.altKey &&
        (e.code === 'KeyQ' || key === 'q' || key === 'й')
      ) {
        e.preventDefault();
        setContextMenu2D(null);
        setClassicMenuOpen(false);
        setRadialMenu((prev) =>
          prev ? null : { x: lastClientPosRef.current.x, y: lastClientPosRef.current.y },
        );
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
  }, [open]);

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

  const activeSheetKey = getSheetKey(docType, assemblyModuleId);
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

  // Compact Paper Frame & Adaptive Zones (Portrait & A4/A3 aware)
  const layout = useMemo(() => {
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
          ? Math.min(frameH * 0.24, 14 + Math.min(modules.length, 6) * 4.8)
          : Math.min(52, 16 + modules.length * 5.6);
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
    const maxSpanY = Math.max(bounds.depth, room.height, 1000);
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
  }, [sheetSize, config, docType, modules.length, bounds, room.height]);

  const { scaleFactor, scaleLabel } = useMemo(() => {
    if (config.scaleMode !== 'auto') {
      const denom = Number(config.scaleMode.split(':')[1]) || 25;
      return { scaleFactor: 1 / denom, scaleLabel: config.scaleMode };
    }
    const cellPad = config.paperFormat === 'A4' ? 14 : 22;
    const cellW = Math.max(20, layout.drawArea.w / layout.cols - cellPad);
    const cellH = Math.max(20, layout.drawArea.h / layout.rows - cellPad);
    const maxSpanX = Math.max(bounds.width, bounds.depth, 1000);
    const maxSpanY = Math.max(bounds.depth, room.height, 1000);
    const s = Math.min(cellW / maxSpanX, cellH / maxSpanY);
    const niceDenom = Math.max(10, Math.round(1 / s / 5) * 5);
    return { scaleFactor: s, scaleLabel: `1:${niceDenom}` };
  }, [config.scaleMode, config.paperFormat, layout.drawArea, layout.cols, layout.rows, bounds, room.height]);

  const fitSheetPx = useMemo(() => {
    const availW = Math.max(240, wrapSize.w - 32);
    const availH = Math.max(200, wrapSize.h - 32);
    const s = Math.min(availW / sheetSize.w, availH / sheetSize.h);
    return {
      width: Math.max(120, Math.round(sheetSize.w * s)),
      height: Math.max(120, Math.round(sheetSize.h * s)),
    };
  }, [wrapSize, sheetSize]);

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
    activeTool === 'rapid-overall' || activeTool === 'rapid-interior';
  const isDimTool = isDimToolMode(activeTool) && !isRapidDimTool;
  const activeDimKind: DrawingDimensionKind =
    activeTool === 'reverse'
      ? 'reverse'
      : activeTool === 'chain'
        ? 'chain'
        : activeTool === 'baseline'
          ? 'baseline'
          : activeTool === 'radial'
            ? 'radial'
            : activeTool === 'diameter'
              ? 'diameter'
              : 'linear';

  const currentDocDims = drawingDimensions.filter(
    (d) =>
      d.docType === docType &&
      (docType !== 'assembly' || !d.moduleId || d.moduleId === assemblyModuleId),
  );

  const currentDocCallouts = drawingCallouts.filter(
    (c) =>
      c.docType === docType &&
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
    const pad = 2.4 / Math.max(0.6, Math.min(2, viewZoom));
    let best: PartHitBox | null = null;
    let bestArea = Infinity;
    for (const hb of partHitBoxesRef.current) {
      if (
        sx >= hb.sx - pad &&
        sx <= hb.sx + hb.sw + pad &&
        sy >= hb.sy - pad &&
        sy <= hb.sy + hb.sh + pad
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

  const paperExtDirToWorld = (
    view: DrawingViewKey | 'sheet',
    extDir?: { ux: number; uy: number },
  ): { x: number; y: number; z: number } | undefined => {
    if (!extDir) return undefined;
    if (view === 'top') return { x: extDir.ux, y: 0, z: extDir.uy };
    if (view === 'front') return { x: extDir.ux, y: -extDir.uy, z: 0 };
    if (view === 'right') return { x: 0, y: -extDir.uy, z: -extDir.ux };
    return undefined;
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
    const effScale = scaleOverride || scaleFactor;
    const axisLockUsed = overrideAxisLock ?? dimAxisLock;
    const view = pts[0].view;
    const canSync3d =
      docType === 'agreement' &&
      (view === 'top' || view === 'front' || view === 'right') &&
      pts.every((p) => Boolean(p.p3));

    if (canSync3d) {
      const p1w = pts[0].p3!;
      const p2w = pts[pts.length - 1].p3!;
      const raw纸Off =
        overrideOffsetMm ??
        (kind === 'linear' || kind === 'chain' || kind === 'baseline' || kind === 'reverse'
          ? dimOffsetMm
          : 0);
      let effDir = overrideExtDir;
      if (!effDir) {
        if (axisLockUsed === 'h') effDir = { ux: 0, uy: 1 };
        else if (axisLockUsed === 'v') effDir = { ux: 1, uy: 0 };
        else {
          const dx = pts[pts.length - 1].sx - pts[0].sx;
          const dy = pts[pts.length - 1].sy - pts[0].sy;
          const l = Math.hypot(dx, dy) || 1;
          effDir = { ux: -dy / l, uy: dx / l };
        }
      }
      const worldOffVec = paperExtDirToWorld(view, effDir) ?? { x: 0, y: 1, z: 0 };
      const worldOffMm = Math.round(raw纸Off / Math.max(0.005, effScale));
      onAddCustomDimension(p1w, p2w, {
        kind,
        points: pts.map((p) => p.p3!),
        offsetVec: worldOffVec,
        offsetMm: worldOffMm,
        customText: overrideCustomText,
      });
      setDimPoints([]);
      setDimOffsetDrag(null);
      setReverseRefLine(null);
      return;
    }

    const viewPart = pts[0].viewPart ?? pts[1].viewPart;
    const offSnap = getViewOffsetSnapshot(pts[0].view, viewPart);
    const id = `gdim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const dim: DrawingDimension = {
      id,
      docType,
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
      axisLock: axisLockUsed,
      paperPerRealMm: scaleOverride,
      customText: overrideCustomText,
    };
    onAddDrawingDimension(dim);
    setSelectedDimId(id);
    setDimPoints([]);
    setDimOffsetDrag(null);
    setReverseRefLine(null);
  };

  const hitTestIsoModule = (
    m: SceneModule,
    sx: number,
    sy: number,
    cx: number,
    cy: number,
    isoS: number,
    mid: { x: number; y: number; z: number },
    view: DrawingViewKey | 'sheet',
    viewPart?: 'carcass' | 'facades' | 'overview',
  ) => {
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
      // Fallback to frontmost vertical face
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
  };

  const findRapidHitAtPaper = (sx: number, sy: number) => {
    if (docType === 'agreement') {
      const midX = (bounds.minX + bounds.maxX) * 0.5;
      const midY = room.height * 0.5;
      const midZ = (bounds.minZ + bounds.maxZ) * 0.5;
      for (const view of config.enabledViews) {
        const proj = getViewProjector(view);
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
              viewPart: undefined as 'carcass' | 'facades' | 'overview' | undefined,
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
      if (assemblyModuleId === '__overview__' || assemblyData.moduleSpecs.length === 0) {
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
        assemblyData.moduleSpecs.find((sp) => sp.module.id === assemblyModuleId) ??
        assemblyData.moduleSpecs[0];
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
    if (e.button === 2) {
      rmbDownRef.current = { x: e.clientX, y: e.clientY, time: performance.now() };
      return;
    }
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
      setPendingInteriorPrompt(null);
      const hit = findRapidHitAtPaper(pt.sx, pt.sy);
      if (hit) {
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if unsupported
        }
        lastInteriorCascadeKeyRef.current = '';
        setRapidDrag({
          mode: activeTool === 'rapid-interior' ? 'rapid-interior' : 'rapid-overall',
          mod: hit.mod,
          view: hit.view,
          viewPart: hit.viewPart,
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
      setToolUnified('select');
      playToolExitClick();
      return;
    }

    // Callout tool or Quick Alt+LMB callout trigger from select tool
    if (activeTool === 'callout' || (activeTool === 'select' && e.altKey)) {
      if (!pt) return;
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      const snap = findNearestSnap(pt.sx, pt.sy);
      const anchorPt = snap.kind ? { sx: snap.sx, sy: snap.sy } : pt;
      const hit = hitTestPartBox(anchorPt.sx, anchorPt.sy) ?? hitTestPartBox(pt.sx, pt.sy);
      setPendingCallout(null);
      setCalloutDrag({
        anchorX: anchorPt.sx,
        anchorY: anchorPt.sy,
        shelfX: anchorPt.sx + 10,
        shelfY: anchorPt.sy - 8,
        partPosition: hit?.partPosition,
        partName: hit?.partName,
        materialName: hit?.materialName,
        planeAxes: hit?.planeAxes,
        isOccluded: hit?.isOccluded,
        hitFound: Boolean(hit),
      });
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
      if (dimSlideDrag.isCustom3d) {
        const realOffMm = Math.round(
          (dimSlideDrag.origOffsetMm + delta) / Math.max(0.005, dimSlideDrag.paperPerRealMm),
        );
        onUpdateCustomDimension?.(dimSlideDrag.id, { offsetMm: realOffMm });
      } else {
        onUpdateDrawingDimension?.(dimSlideDrag.id, {
          offsetMm: Number((dimSlideDrag.origOffsetMm + delta).toFixed(1)),
        });
      }
      return;
    }

    if (rapidDrag && pt) {
      const nextWorld = rapidDrag.unprojectFn(pt.sx, pt.sy);
      if (rapidDrag.mode === 'rapid-interior') {
        const chain = computeInteriorFillChain(rapidDrag.mod, rapidDrag.startWorld, nextWorld);
        if (chain.axisDirKey && chain.segments.length > 0 && chain.axisDirKey !== lastInteriorCascadeKeyRef.current) {
          lastInteriorCascadeKeyRef.current = chain.axisDirKey;
          const nSeg = chain.segments.length;
          chain.segments.forEach((_, idx) => {
            window.setTimeout(() => {
              playInteriorCascadeNote(idx, nSeg);
            }, idx * 55);
          });
        } else if (!chain.axisDirKey) {
          lastInteriorCascadeKeyRef.current = '';
        }
      }
      setRapidDrag((prev) =>
        prev ? { ...prev, curWorld: nextWorld } : null,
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
      activeTool === 'reverse' &&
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

  const swapTargetView = useMemo<DrawingViewKey | null>(() => {
    if (!draggingView || docType !== 'agreement') return null;
    const draggedBox = layout.viewBoxes[draggingView.view];
    const probe = draggedBox
      ? { sx: draggedBox.x + draggedBox.w * 0.5, sy: draggedBox.y + draggedBox.h * 0.5 }
      : pointerPaper;
    if (!probe) return null;
    for (const v of config.enabledViews) {
      if (v === draggingView.view) continue;
      const bb = layout.baseViewBoxes[v];
      if (
        bb &&
        probe.sx >= bb.x &&
        probe.sx <= bb.x + bb.w &&
        probe.sy >= bb.y &&
        probe.sy <= bb.y + bb.h
      ) {
        return v;
      }
    }
    return null;
  }, [draggingView, docType, layout.viewBoxes, layout.baseViewBoxes, config.enabledViews, pointerPaper]);

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (draggingView && swapTargetView && swapTargetView !== draggingView.view) {
      const idxA = config.enabledViews.indexOf(draggingView.view);
      const idxB = config.enabledViews.indexOf(swapTargetView);
      if (idxA !== -1 && idxB !== -1) {
        const nextViews = [...config.enabledViews];
        nextViews[idxA] = swapTargetView;
        nextViews[idxB] = draggingView.view;
        updateConfig({
          ...config,
          enabledViews: nextViews,
          viewOffsets: {
            ...config.viewOffsets,
            [draggingView.view]: { dx: 0, dy: 0 },
            [swapTargetView]: { dx: 0, dy: 0 },
          },
        });
      }
    }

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
              const rowCustomDims: Array<Omit<CustomDimension, 'id'>> = rowItems.map((it) => ({
                p1: it.p1,
                p2: it.p2,
                kind: 'linear',
                offsetVec: it.offsetVec,
                offsetMm: it.offsetMm,
                moduleId: it.moduleId,
              }));
              setPendingRowLevelPrompt({
                clientX: e.clientX,
                clientY: e.clientY,
                dims: rowDims,
                customDims: docType === 'agreement' ? rowCustomDims : undefined,
              });
            }
          }
        } else {
          const chain = computeInteriorFillChain(
            rapidDrag.mod,
            rapidDrag.startWorld,
            rapidDrag.curWorld,
          );
          const validSegs = [...chain.segments];
          if (chain.liveTail && chain.liveTail.lengthMm >= 12) {
            validSegs.push(chain.liveTail);
          }
          if (validSegs.length > 0) {
            if (docType === 'agreement' && onAddCustomDimensionsBatch) {
              const batch3d = validSegs
                .filter((seg) => Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y, seg.p2.z - seg.p1.z) >= 6)
                .map((seg) => ({
                  p1: seg.p1,
                  p2: seg.p2,
                  kind: 'linear' as const,
                  offsetVec: chain.offsetVec,
                  offsetMm: 0,
                  moduleId: rapidDrag.mod.id,
                  isInterior: true,
                }));
              if (batch3d.length > 0) onAddCustomDimensionsBatch(batch3d);
            } else {
              validSegs.forEach((seg) => {
                const s1 = rapidDrag.projectFn(seg.p1);
                const s2 = rapidDrag.projectFn(seg.p2);
                const segLenReal = Math.round(
                  Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y, seg.p2.z - seg.p1.z),
                );
                if (segLenReal < 6) return;
                commitDimPoints(
                  [
                    {
                      sx: s1.sx,
                      sy: s1.sy,
                      p3: seg.p1,
                      paperPerRealMm: rapidDrag.scale,
                      view: rapidDrag.view,
                      viewPart: rapidDrag.viewPart,
                    },
                    {
                      sx: s2.sx,
                      sy: s2.sy,
                      p3: seg.p2,
                      paperPerRealMm: rapidDrag.scale,
                      view: rapidDrag.view,
                      viewPart: rapidDrag.viewPart,
                    },
                  ],
                  'linear',
                  0,
                  undefined,
                  `${segLenReal}`,
                  'auto',
                );
              });
            }
            playInteriorCompleteChime();
          }

          const neighbors =
            docType === 'agreement' && validSegs.length > 0
              ? computeNeighborInteriorFillDims(
                  rapidDrag.mod,
                  modules,
                  chain.snappedStartWorld,
                  chain.snappedEndWorld,
                )
              : [];

          let mappedCrossed: Array<{
            anchorX: number;
            anchorY: number;
            shelfX: number;
            shelfY: number;
            shelfDir: 'left' | 'right';
            text: string;
            partName?: string;
          }> = [];

          if (chain.crossedElements.length > 0) {
            const pStart = rapidDrag.projectFn(chain.snappedStartWorld);
            const pEnd = rapidDrag.projectFn(chain.snappedEndWorld);
            const ldx = pEnd.sx - pStart.sx;
            const ldy = pEnd.sy - pStart.sy;
            const lLen = Math.hypot(ldx, ldy) || 1;
            const lux = ldx / lLen;
            const luy = ldy / lLen;
            let deg = (Math.atan2(ldy, ldx) * 180) / Math.PI;
            if (deg > 90) deg -= 180;
            if (deg <= -90) deg += 180;
            const rad = (deg * Math.PI) / 180;
            const labelSideX = Math.sin(rad);
            const labelSideY = -Math.cos(rad);
            const oppSideX = -labelSideX;
            const oppSideY = -labelSideY;

            mappedCrossed = chain.crossedElements.map((el: InteriorCrossedElement, idx: number) => {
              const mPaper = rapidDrag.projectFn(el.mid);
              const oPaper = rapidDrag.projectFn({
                x: el.mid.x + chain.oppositeDirWorld.x * 100,
                y: el.mid.y + chain.oppositeDirWorld.y * 100,
                z: el.mid.z + chain.oppositeDirWorld.z * 100,
              });
              const ox = oPaper.sx - mPaper.sx;
              const oy = oPaper.sy - mPaper.sy;
              const oLen = Math.hypot(ox, oy);
              let uxOpp = oppSideX;
              let uyOpp = oppSideY;
              if (oLen > 0.4) {
                const candX = ox / oLen;
                const candY = oy / oLen;
                if (candX * labelSideX + candY * labelSideY < 0.25) {
                  uxOpp = candX;
                  uyOpp = candY;
                }
              }
              const reach = 3.2 + (idx % 2) * 2.0;
              const stagger = (idx % 2 === 0 ? 1 : -1) * 0.8;
              const shelfDir: 'left' | 'right' =
                Math.abs(uxOpp) > 0.25
                  ? uxOpp >= 0
                    ? 'right'
                    : 'left'
                  : idx % 2 === 0
                    ? 'right'
                    : 'left';
              const shelfX = mPaper.sx + uxOpp * reach + lux * stagger + (shelfDir === 'right' ? 1.6 : -1.6);
              const shelfY = mPaper.sy + uyOpp * reach + luy * stagger;
              return {
                anchorX: mPaper.sx,
                anchorY: mPaper.sy,
                shelfX,
                shelfY,
                shelfDir,
                text: `${Math.round(el.thicknessMm)}`,
                partName: 'Толщина элемента',
              };
            });
          }

          if (neighbors.length > 0 || mappedCrossed.length > 0) {
            setInteriorIncludeCrossed(mappedCrossed.length > 0);
            setPendingInteriorPrompt({
              clientX: e.clientX,
              clientY: e.clientY,
              docType,
              moduleId: docType === 'assembly' ? assemblyModuleId : rapidDrag.mod.id,
              crossedElements: mappedCrossed,
              neighbors,
              projectFn: rapidDrag.projectFn,
              scale: rapidDrag.scale,
              view: rapidDrag.view,
            });
          }
        }
      }
      setRapidDrag(null);
      lastInteriorCascadeKeyRef.current = '';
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
        setActiveTool('linear');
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
      setToolUnified('select');
      playToolExitClick();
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
        setToolUnified('select');
        playToolExitClick();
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
    e.stopPropagation();
    const heldMs = rmbDownRef.current ? performance.now() - rmbDownRef.current.time : 0;
    const movedPx = rmbDownRef.current
      ? Math.hypot(e.clientX - rmbDownRef.current.x, e.clientY - rmbDownRef.current.y)
      : 0;
    rmbDownRef.current = null;
    if (movedPx > 6) return;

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

    // Smart Zero-Reach Exit on quick RMB when any placing tool is active
    const inPlacementMode =
      isDimTool || isRapidDimTool || activeTool === 'callout' || isPickingNodeFocus;
    if (inPlacementMode && !e.shiftKey && heldMs <= 240) {
      const hasDraft = Boolean(dimPoints.length > 0 || dimOffsetDrag || reverseRefLine || calloutDrag);
      if (hasDraft) {
        resetActiveToolState();
        playToolExitClick();
      } else {
        resetActiveToolState();
        setToolUnified('select');
        playToolExitClick();
      }
      return;
    }

    if (lineSettings.useRadialMenu) {
      setContextMenu2D(null);
      setRadialMenu({ x: e.clientX, y: e.clientY });
    } else {
      setRadialMenu(null);
      setContextMenu2D({ x: e.clientX, y: e.clientY });
    }
  };

  drawingKeyCtxRef.current = {
    radialMenu,
    contextMenu2D,
    classicMenuOpen,
    settingsOpen,
    selectedDimId,
    activeTool,
    activeDimKind,
    dimPoints,
    dimOffsetDrag,
    reverseRefLine,
    calloutDrag,
    rapidDrag,
    pendingCallout,
    pendingInteriorPrompt,
    pendingRowLevelPrompt,
    isPickingNodeFocus,
    customDimensions,
    commitDimPoints: () =>
      commitDimPoints(
        dimPoints,
        activeDimKind,
        activeDimKind === 'reverse' ? reverseRefLine?.offsetMm : undefined,
        activeDimKind === 'reverse' ? reverseRefLine?.extDir : undefined,
      ),
    resetActiveToolState,
    setToolUnified,
    onDeleteCustomDimension,
    onDeleteDrawingDimension,
  };

  const commitCalloutChoice = (source: DrawingCalloutSource, textValue: string) => {
    if (!pendingCallout) return;
    const trimmed = textValue.trim();
    if (!trimmed) return;
    const callout: DrawingCallout = {
      id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      docType,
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
    const svg = svgRef.current;
    if (!svg) return;
    const canvasW = Math.round(sheetSize.w * 7);
    const canvasH = Math.round(sheetSize.h * 7);
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    clone.setAttribute('width', String(canvasW));
    clone.setAttribute('height', String(canvasH));
    clone.setAttribute('viewBox', `0 0 ${sheetSize.w} ${sheetSize.h}`);
    const serializer = new XMLSerializer();
    const str = serializer.serializeToString(clone);
    const svgBlob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          URL.revokeObjectURL(url);
          if (pngBlob) {
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = `${projectName || 'чертеж'}_${docType}.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(pngUrl), 500);
          } else {
            const fallbackUrl = canvas.toDataURL('image/png');
            const a = document.createElement('a');
            a.href = fallbackUrl;
            a.download = `${projectName || 'чертеж'}_${docType}.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          }
        }, 'image/png');
      } else {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const activeAssemblyOrder = [
    '__overview__',
    ...assemblyData.moduleSpecs.map((s) => s.module.id),
  ].filter((id) => !deletedSheetKeys.includes(`assembly:${id}`));

  const handlePrintAllAssembly = () => {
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
  const loupeTarget: LoupeTargetState | null =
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
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
            title="Толщина линий, цвета, параметры текста, размеров и кругового меню"
          >
            <Sliders className="h-3.5 w-3.5 text-blue-600" />
            <span>Настройки чертежа</span>
          </button>

          {docType === 'assembly' && (
            <button
              type="button"
              onClick={handlePrintAllAssembly}
              className="flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Печать альбома ({activeAssemblyOrder.length} л.)</span>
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

      {/* Grouped CAD Drafting Tools + Zoom/Fit Strip (never printed) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-xs print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Group 1: Navigation */}
          <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              title="Выбор и перемещение видов/размеров (Esc / ПКМ)"
              onClick={() => {
                resetActiveToolState();
                setToolUnified('select');
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                activeTool === 'select' && !isPickingNodeFocus
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MousePointer className="h-3.5 w-3.5" />
              <span>Выбор</span>
            </button>
            <button
              type="button"
              title="Панорама листа (СКМ или Пробел+ЛКМ)"
              onClick={() => {
                resetActiveToolState();
                setToolUnified('pan');
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                activeTool === 'pan'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              <span>Рука</span>
            </button>
          </div>

          {/* Group 2: Auto Rapid Dimensions */}
          <div className="flex items-center rounded-md border border-orange-200 bg-orange-50/60 p-0.5">
            {UNIFIED_DIM_TOOLS.filter((t) => t.group === 'rapid').map((tool) => {
              const dt = tool.id;
              const active = activeTool === dt && !isPickingNodeFocus;
              return (
                <button
                  key={dt}
                  type="button"
                  title={tool.label}
                  onClick={() => {
                    resetActiveToolState();
                    setToolUnified(dt);
                  }}
                  className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    active
                      ? tool.id === 'rapid-interior'
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'bg-orange-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {tool.id === 'rapid-interior' ? (
                    <ScanLine className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                  <span>{tool.short}</span>
                </button>
              );
            })}
          </div>

          {/* Group 3: Classic GOST Dimensions Dropdown */}
          <div className="relative">
            {(() => {
              const activeClassic = UNIFIED_DIM_TOOLS.find(
                (t) => t.group === 'classic' && t.id === activeTool,
              );
              return (
                <button
                  type="button"
                  onClick={() => setClassicMenuOpen((v) => !v)}
                  title="Классические размеры ГОСТ (Линейный, Наоборот, Цепной, От базы, R, Ø)"
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition-colors ${
                    activeClassic
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <PencilRuler className="h-3.5 w-3.5" />
                  <span>{activeClassic ? activeClassic.short : 'ГОСТ размеры'}</span>
                  <ChevronDown className="h-3 w-3 opacity-80" />
                </button>
              );
            })()}
            {classicMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setClassicMenuOpen(false)} />
                <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Классические размеры
                  </div>
                  {UNIFIED_DIM_TOOLS.filter((t) => t.group === 'classic').map((tool) => {
                    const active = activeTool === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => {
                          resetActiveToolState();
                          setToolUnified(tool.id);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? 'bg-blue-50 font-semibold text-blue-700'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Ruler className="h-3.5 w-3.5 opacity-75" />
                          <span>{tool.short}</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="text-[10px] text-slate-400">{tool.sub}</span>
                          {active && <Check className="h-3.5 w-3.5 text-blue-600" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Group 4: Callouts, Notes & Visibility */}
          <button
            type="button"
            title="Выноска на полку (Alt+ЛКМ)"
            onClick={() => {
              resetActiveToolState();
              setToolUnified('callout');
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              activeTool === 'callout'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Выноска</span>
          </button>

          <button
            type="button"
            onClick={addNote}
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>+ Заметка</span>
          </button>

          <button
            type="button"
            onClick={() => {
              updateConfig({ ...config, hideAllDims: !config.hideAllDims });
              onToggleShowDimensions?.();
            }}
            title="Показать или скрыть размеры (синхронно с 3D)"
            className={`flex items-center gap-1 rounded-md border px-2 py-1 font-semibold transition-colors ${
              config.hideAllDims || showDimensions === false
                ? 'border-amber-300 bg-amber-100 text-amber-900 shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {config.hideAllDims || showDimensions === false ? (
              <EyeOff className="h-3.5 w-3.5 text-amber-700" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>
              {config.hideAllDims || showDimensions === false ? 'Размеры скрыты' : 'Размеры вкл'}
            </span>
          </button>

          {onToggleModuleInteraction && (
            <button
              type="button"
              onClick={onToggleModuleInteraction}
              title={
                moduleInteraction
                  ? 'Взаимодействие модулей ВКЛ: изменение габаритов корректирует соседние модули'
                  : 'Взаимодействие модулей ВЫКЛ: габариты каждого модуля меняются независимо'
              }
              className={`flex items-center gap-1 rounded-md border px-2 py-1 font-semibold transition-colors ${
                moduleInteraction
                  ? 'border-teal-400 bg-teal-50 text-teal-800 shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Link2 className={`h-3.5 w-3.5 ${moduleInteraction ? 'text-teal-600' : 'text-slate-500'}`} />
              <span>Связь модулей</span>
            </button>
          )}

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
                  <MathNumberInput
                    step={2}
                    min={-30}
                    max={30}
                    value={dimOffsetMm}
                    onCommit={(val) => setDimOffsetMm(val)}
                    advanceOnEnter={false}
                    className="w-11 rounded border border-blue-200 bg-white px-1 py-0.5 font-mono-num text-[11px] focus:border-blue-500 focus:outline-none"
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
          onPointerMove={(e) => {
            lastClientPosRef.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerDown={handleWrapPointerDown}
          onContextMenu={(e) => {
            e.preventDefault();
            if (lineSettings.useRadialMenu) {
              setContextMenu2D(null);
              setRadialMenu({ x: e.clientX, y: e.clientY });
            } else {
              setRadialMenu(null);
              setContextMenu2D({ x: e.clientX, y: e.clientY });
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
                width: `${fitSheetPx.width}px`,
                height: `${fitSheetPx.height}px`,
                transform: `translate(${viewPan.x}px, ${viewPan.y}px) scale(${viewZoom})`,
                transformOrigin: 'center center',
              }}
            >
              <svg
                ref={svgRef}
                data-recorder-source="2d-sheet"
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
                onDoubleClick={() => {
                  if (activeTool !== 'select' && activeTool !== 'pan') {
                    resetActiveToolState();
                    setToolUnified('select');
                    playToolExitClick();
                  }
                }}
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

                {/* Sheet white backdrop kept outside #drawing-sheet-scene so translucent loupe stays clear */}
                <rect x={0} y={0} width={sheetSize.w} height={sheetSize.h} fill="#ffffff" />

                {/* Mirrorable Sheet Content Group for Precision Vector Loupe */}
                <g id="drawing-sheet-scene">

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
                      {config.enabledViews.map((v) => {
                        const proj = getViewProjector(v);
                        if (!proj) return null;
                        return (
                          <AgreementViewRenderer
                            key={`view-${v}`}
                            view={v}
                            proj={proj}
                            bounds={bounds}
                            poly={poly}
                            walls={walls}
                            room={room}
                            modules={modules}
                            roomFeatures={roomFeatures}
                            customDimensions={customDimensions}
                            config={config}
                            lineSettings={lineSettings}
                            scaleFactor={scaleFactor}
                            thinMm={thinMm}
                            mainMm={mainMm}
                            axonMode={axonMode}
                            docType={docType}
                            selectedModId={selectedModId}
                            selectedDimId={selectedDimId}
                            activeTool={activeTool}
                            spacePressed={spacePressed}
                            resolvedSection={resolvedSection}
                            activeNodeState={activeNodeState}
                            moduleSpecs={assemblyData.moduleSpecs}
                            partHitBoxesRef={partHitBoxesRef}
                            getDimSlideNormal={getDimSlideNormal}
                            clientToPaperCoords={clientToPaperCoords}
                            onSelectModId={setSelectedModId}
                            onSetDraggingView={setDraggingView}
                            onSetDraggingInset={setDraggingInset}
                            onSetSelectedDimId={setSelectedDimId}
                            onSetDimSlideDrag={setDimSlideDrag}
                            onDeleteCustomDimension={onDeleteCustomDimension}
                          />
                        );
                      })}

                      {swapTargetView && layout.baseViewBoxes[swapTargetView] && (
                        <g className="pointer-events-none">
                          {(() => {
                            const tb = layout.baseViewBoxes[swapTargetView]!;
                            return (
                              <>
                                <rect
                                  x={tb.x + 1.5}
                                  y={tb.y + 1.5}
                                  width={Math.max(10, tb.w - 3)}
                                  height={Math.max(10, tb.h - 3)}
                                  fill="rgba(37, 99, 235, 0.1)"
                                  stroke="#2563eb"
                                  strokeWidth={0.55}
                                  strokeDasharray="2.4 1.4"
                                />
                                <rect
                                  x={tb.x + tb.w * 0.5 - 20}
                                  y={tb.y + tb.h * 0.5 - 3.5}
                                  width={40}
                                  height={7}
                                  rx={1.2}
                                  fill="#2563eb"
                                />
                                <text
                                  x={tb.x + tb.w * 0.5}
                                  y={tb.y + tb.h * 0.5 + 1.1}
                                  textAnchor="middle"
                                  fontSize={2.7}
                                  fontWeight={700}
                                  fill="#ffffff"
                                >
                                  Поменять местами
                                </text>
                              </>
                            );
                          })()}
                        </g>
                      )}

                      {config.agreementNotes.trim().length > 0 &&
                        (() => {
                          const notesX = layout.frameX + 4;
                          const notesY =
                            layout.frameY +
                            layout.frameH -
                            Math.max(layout.stampRect.h, 18) -
                            3;
                          const maxNoteW = Math.max(
                            52,
                            layout.stampRect.x - layout.frameX - 10,
                          );
                          const maxChars = Math.max(24, Math.floor(maxNoteW / 1.35));
                          const words = config.agreementNotes
                            .trim()
                            .replace(/\s+/g, ' ')
                            .split(' ');
                          const lines: string[] = [];
                          let cur = '';
                          for (const w of words) {
                            const cand = cur ? `${cur} ${w}` : w;
                            if (cand.length > maxChars && cur) {
                              lines.push(cur);
                              cur = w;
                            } else {
                              cur = cand;
                            }
                          }
                          if (cur) lines.push(cur);
                          const visLines = lines.slice(0, 4);
                          return (
                            <g>
                              {visLines.map((ln, li) => (
                                <text
                                  key={`agr-note-ln-${li}`}
                                  x={notesX}
                                  y={notesY + 2.8 + li * 3.8}
                                  fontFamily="serif"
                                  fontStyle="italic"
                                  fontSize={2.9}
                                  fill="#1e3a8a"
                                >
                                  {ln}
                                </text>
                              ))}
                            </g>
                          );
                        })()}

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
                            fontSize={layout.specRect.w < 70 ? 2.4 : 2.8}
                            fontWeight={700}
                            fill="#0f172a"
                          >
                            МОДУЛИ ПРОЕКТА
                          </text>
                          {modules.slice(0, 16).map((m, idx) => {
                            const rowY = layout.specRect.y + 8 + idx * 5.2;
                            if (rowY + 5.2 > layout.specRect.y + layout.specRect.h - 5.5) return null;
                            const nameSlice =
                              layout.specRect.w < 70
                                ? 13
                                : config.specPosition === 'right'
                                  ? 20
                                  : 40;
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
                                <text
                                  x={layout.specRect.x + 2}
                                  y={rowY + 3.7}
                                  fontSize={layout.specRect.w < 70 ? 2.0 : 2.25}
                                  fill="#0f172a"
                                >
                                  {idx + 1}. {m.name.slice(0, nameSlice)}
                                </text>
                                <text
                                  x={layout.specRect.x + layout.specRect.w - 2}
                                  y={rowY + 3.7}
                                  textAnchor="end"
                                  fontSize={layout.specRect.w < 70 ? 1.9 : 2.15}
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
                            fontSize={layout.specRect.w < 70 ? 2.15 : 2.4}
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
                      onStartDragInset={
                        activeTool === 'select' && !spacePressed
                          ? (e, currentCenter) => {
                              const pt = clientToPaperCoords(e.clientX, e.clientY);
                              if (!pt) return;
                              setDraggingInset({
                                startPaperX: pt.sx,
                                startPaperY: pt.sy,
                                origCenterX: currentCenter.x,
                                origCenterY: currentCenter.y,
                              });
                            }
                          : undefined
                      }
                      onStartDragFocus={
                        activeTool === 'select' && !spacePressed
                          ? () => {
                              setDraggingFocus(true);
                            }
                          : undefined
                      }
                      onStartDragViewPart={
                        activeTool === 'select' && !spacePressed
                          ? (part, e) => {
                              if (e.button !== 0 || e.altKey || e.shiftKey) return;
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
                            }
                          : undefined
                      }
                      viewZoom={viewZoom}
                      activeContourDragKey={draggingContourCallout?.key ?? null}
                      onStartDragContourCallout={
                        activeTool === 'select' && !spacePressed
                          ? (contourKey, rect) => {
                              setDraggingContourCallout({ key: contourKey, rect });
                            }
                          : undefined
                      }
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
                  {docType !== 'assembly' && config.stampPosition !== 'hidden' && (
                    <GostForm1StampSvg
                      x={layout.stampRect.x}
                      y={layout.stampRect.y}
                      w={layout.stampRect.w}
                      h={layout.stampRect.h}
                      roomLabel={roomLabelText}
                      orderNumber={orderNumberText}
                      subtitle={config.stamp.docSubtitle}
                      config={config}
                      scaleLabel={scaleLabel}
                    />
                  )}

                  {/* User GOST Dimensions (bound to views + interactive selection & sliding) */}
                  {!config.hideAllDims &&
                    showDimensions !== false &&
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
                              paperPerRealMm: scaleFactor,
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
              </svg>
            </div>
          )}

          {/* Tool Instruction Banner */}
          {(isDimTool || isRapidDimTool || activeTool === 'callout' || isPickingNodeFocus) && (
            <div className="pointer-events-none absolute left-1/2 top-2.5 z-20 -translate-x-1/2 rounded-md border border-blue-200 bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-800 shadow-sm print:hidden">
              {isPickingNodeFocus
                ? 'Кликните точку на модуле для привязки узла А (пустое место — отмена)'
                : activeTool === 'rapid-overall'
                  ? 'Зажмите ЛКМ на модуле и потяните в сторону — появится габарит Ш×В×Г (клик в пустоту — отмена)'
                  : activeTool === 'rapid-interior'
                    ? 'Протяните линию внутри модуля через полки и стойки — размеры проёмов ставятся автоматически'
                    : activeTool === 'callout'
                  ? 'Зажмите ЛКМ на детали, протяните к полке и отпустите (клик в пустоту — отмена)'
                  : activeDimKind === 'linear' && dimOffsetDrag
                    ? 'Отведите курсор для выноса размерной линии и кликните 3-й раз (Esc — отмена)'
                    : activeDimKind === 'reverse'
                      ? dimPoints.length === 0
                        ? 'Шаг 1: кликните начальную точку отсчёта'
                        : !reverseRefLine?.locked
                          ? 'Шаг 2: отведите размерную линию на нужное расстояние и кликните'
                          : `Шаг 3: кликайте точки вдоль линии (${dimPoints.length} т.), ПКМ / пустота — завершить`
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
            </div>
          )}

          <DrawingOverlays
            showLoupe={showLoupe}
            loupeTarget={loupeTarget}
            pointerRelWrap={pointerRelWrap}
            loupeHalfMm={loupeHalfMm}
            pendingCallout={pendingCallout}
            calloutCustomText={calloutCustomText}
            calloutCircleBadge={calloutCircleBadge}
            onClosePendingCallout={() => setPendingCallout(null)}
            onChangeCalloutCustomText={setCalloutCustomText}
            onChangeCalloutCircleBadge={setCalloutCircleBadge}
            onCommitCalloutChoice={commitCalloutChoice}
            pendingInteriorPrompt={pendingInteriorPrompt}
            interiorIncludeCrossed={interiorIncludeCrossed}
            onChangeInteriorIncludeCrossed={setInteriorIncludeCrossed}
            onSetPendingInteriorPrompt={setPendingInteriorPrompt}
            pendingRowLevelPrompt={pendingRowLevelPrompt}
            onSetPendingRowLevelPrompt={setPendingRowLevelPrompt}
            cascadeRafRef={cascadeRafRef}
            onSetRapidCascadeDims={setRapidCascadeDims}
            scaleFactor={scaleFactor}
            onAddDrawingCallout={onAddDrawingCallout}
            onAddCustomDimension={onAddCustomDimension}
            onAddCustomDimensionsBatch={onAddCustomDimensionsBatch}
            onAddDrawingDimensionsBatch={onAddDrawingDimensionsBatch}
            onAddDrawingDimension={onAddDrawingDimension}
            selectedMod={selectedMod}
            docType={docType}
            room={room}
            bounds={bounds}
            moduleInteraction={moduleInteraction}
            onToggleModuleInteraction={onToggleModuleInteraction}
            resizeDirs={resizeDirs}
            onChangeResizeDirs={setResizeDirs}
            onSelectModId={setSelectedModId}
            onUpdateModule={onUpdateModule}
            onDuplicateModule={onDuplicateModule}
            onDeleteModule={onDeleteModule}
          />
        </div>

        {/* Collapsible Right Sheet Panel: Свойства листа + Библиотека чертежей (NEVER printed) */}
        {rightPanelOpen && (
          <DrawingRightPanel
            rightTab={rightTab}
            onChangeRightTab={setRightTab}
            docType={docType}
            onChangeDocType={onChangeDocType}
            config={config}
            updateConfig={updateConfig}
            scaleLabel={scaleLabel}
            axonMode={axonMode}
            syncAxonDisplayMode={syncAxonDisplayMode}
            handleResetViewPositions={handleResetViewPositions}
            toggleView={toggleView}
            hasAssemblyOffsets={hasAssemblyOffsets}
            assemblyModuleId={assemblyModuleId}
            onSelectAssemblyModuleId={setAssemblyModuleId}
            activeSheetKey={activeSheetKey}
            activeNodeState={activeNodeState}
            getNodeStateForSheet={getNodeStateForSheet}
            onUpdateSheetNodeState={onUpdateSheetNodeState}
            isPickingNodeFocus={isPickingNodeFocus}
            onTogglePickingNodeFocus={() => setIsPickingNodeFocus((v) => !v)}
            activeSection={activeSection}
            savedSections={savedSections}
            selectedSectionId={selectedSectionId}
            onSelectSectionId={onSelectSectionId}
            onDeleteSavedSection={onDeleteSavedSection}
            currentDocDims={currentDocDims}
            onDeleteDrawingDimension={onDeleteDrawingDimension}
            currentDocCallouts={currentDocCallouts}
            onDeleteDrawingCallout={onDeleteDrawingCallout}
            customDimensions={customDimensions}
            onDeleteCustomDimension={onDeleteCustomDimension}
            deletedSheetKeys={deletedSheetKeys}
            onToggleDeleteSheet={onToggleDeleteSheet}
            onRestoreDeletedSheets={onRestoreDeletedSheets}
            moduleSpecs={assemblyData.moduleSpecs}
          />
        )}
      </div>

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

      {/* Classic Context Menu in 2D Drawings (mirrors 3D SceneContextMenu when radial mode is off) */}
      {contextMenu2D && (
        <div
          className="fixed inset-0 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setContextMenu2D(null);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu2D(null);
          }}
        >
          <div
            className="absolute w-64 rounded-lg border border-slate-200 bg-white p-1.5 text-xs shadow-2xl"
            style={{
              left: Math.max(8, Math.min(window.innerWidth - 268, contextMenu2D.x)),
              top: Math.max(8, Math.min(window.innerHeight - 360, contextMenu2D.y)),
            }}
          >
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Инструменты чертежа (Q — круг)
            </div>
            <div className="grid grid-cols-3 gap-1 px-1 pb-1.5">
              {(
                [
                  { id: 'select', label: 'Выбор' },
                  { id: 'pan', label: 'Рука' },
                  { id: 'callout', label: 'Выноска' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    resetActiveToolState();
                    setToolUnified(item.id);
                    setContextMenu2D(null);
                  }}
                  className={`rounded px-2 py-1 text-[11px] font-medium ${
                    activeTool === item.id
                      ? 'bg-slate-800 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="border-t border-slate-100 px-2 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Размеры (2D и 3D)
            </div>
            <div className="grid grid-cols-2 gap-1 px-1 pb-1.5">
              {UNIFIED_DIM_TOOLS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    resetActiveToolState();
                    setToolUnified(tool.id);
                    setContextMenu2D(null);
                  }}
                  className={`rounded px-2 py-1 text-left text-[11px] font-medium ${
                    activeTool === tool.id
                      ? 'bg-orange-600 text-white'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {tool.short}
                </button>
              ))}
            </div>

            {selectedDimId && (
              <div className="border-t border-slate-100 px-1 py-1">
                <button
                  type="button"
                  onClick={() => {
                    if (customDimensions.some((cd) => cd.id === selectedDimId)) {
                      onDeleteCustomDimension(selectedDimId);
                    } else {
                      onDeleteDrawingDimension(selectedDimId);
                    }
                    setSelectedDimId(null);
                    setContextMenu2D(null);
                  }}
                  className="w-full rounded bg-red-50 px-2 py-1 text-left font-semibold text-red-700 hover:bg-red-100"
                >
                  Удалить выбранный размер (Del)
                </button>
              </div>
            )}

            <div className="border-t border-slate-100 px-1 pt-1.5 pb-1 flex flex-col gap-1">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => {
                    fitToSheet();
                    setContextMenu2D(null);
                  }}
                  className="flex-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  Вписать в экран
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleResetViewPositions();
                    setContextMenu2D(null);
                  }}
                  className="flex-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  Сброс видов
                </button>
              </div>
              <div className="flex items-center justify-between gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu2D(null);
                    setSettingsOpen(true);
                  }}
                  className="flex-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  Настройки...
                </button>
                <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[10px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={Boolean(lineSettings.useRadialMenu)}
                    onChange={(e) =>
                      onChangeLineSettings({ ...lineSettings, useRadialMenu: e.target.checked })
                    }
                  />
                  <span>По умолчанию круг</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Radial Pie Menu */}
      {radialMenu && (
        <RadialPieMenu
          x={radialMenu.x}
          y={radialMenu.y}
          items={UNIFIED_RADIAL_2D}
          activeId={isDimToolMode(activeTool) ? `dim:${activeTool}` : activeTool}
          onSelect={(id) => {
            setRadialMenu(null);
            if (id === 'fit') {
              fitToSheet();
              return;
            }
            resetActiveToolState();
            if (id.startsWith('dim:')) {
              const mode = id.slice(4) as DimToolMode;
              setToolUnified(mode);
              return;
            }
            setToolUnified(id as DrawingToolMode);
          }}
          onClose={() => setRadialMenu(null)}
        />
      )}

      {/* Line, Text, Dimension & Interaction Settings Modal */}
      <DrawingSettingsModal
        open={settingsOpen}
        settings={lineSettings}
        onChange={onChangeLineSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
};
