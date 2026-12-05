import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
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
import { isDimToolMode } from '../utils/dimTools';
import { DEFAULT_RESIZE_DIRECTIONS, ResizeDirections } from '../utils/mathEval';
import { buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { exportSvgsToPdf } from '../utils/pdfExport';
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
import {
  AssemblySheetContent,
  AssemblySnapPoint,
  ContourRect,
  ModuleFocusSnapPoint,
  PartHitBox,
  projectPointOntoRectPerimeter,
} from './drawing/AssemblySheetContent';
import { AgreementViewRenderer } from './drawing/AgreementViewRenderer';
import { DrawingAlbumPrint } from './drawing/DrawingAlbumPrint';
import { DrawingContextMenu2D } from './drawing/DrawingContextMenu2D';
import { DrawingOverlays } from './drawing/DrawingOverlays';
import {
  buildAgreementSnapCandidates,
  computeDrawingLayout,
  computeDrawingScale,
  computeSheetSize,
  createAgreementViewProjector,
  findRapidHitAtPaper as findRapidHitOnSheet,
} from './drawing/drawingProjector';
import { DrawingRightPanel } from './drawing/DrawingRightPanel';
import { DrawingRubberBandLayer, RapidDragState } from './drawing/DrawingRubberBandLayer';
import { DrawingSettingsModal } from './drawing/DrawingSettingsModal';
import { DrawingTopToolbar } from './drawing/DrawingTopToolbar';
import {
  CalloutDragDraftState,
  CalloutEditDragState,
  computeReverseRefLine,
  computeSmartExtOffset,
  DimSlideDragState,
  DraggingInsetState,
  DraggingViewState,
  DrawingSheetModalProps,
  DrawingToolMode,
  DrawingViewKey,
  EditingCalloutState,
  getSheetKey,
  LoupeTargetState,
  PendingCalloutState,
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  SnapCandidate,
  UNIFIED_RADIAL_2D,
} from './drawing/drawingSheetTypes';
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
  onUpdateDrawingCallout,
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
  const albumContainerRef = useRef<HTMLDivElement | null>(null);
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
  const [rapidDrag, setRapidDrag] = useState<RapidDragState | null>(null);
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
  const [calloutDrag, setCalloutDrag] = useState<CalloutDragDraftState | null>(null);
  const [pendingCallout, setPendingCallout] = useState<PendingCalloutState | null>(null);
  const [selectedCalloutId, setSelectedCalloutId] = useState<string | null>(null);
  const [calloutEditDrag, setCalloutEditDrag] = useState<CalloutEditDragState | null>(null);
  const [editingCalloutPos, setEditingCalloutPos] = useState<EditingCalloutState | null>(null);
  const [calloutCustomText, setCalloutCustomText] = useState('');
  const [calloutCircleBadge, setCalloutCircleBadge] = useState(false);
  const [pendingInteriorPrompt, setPendingInteriorPrompt] = useState<PendingInteriorPromptState | null>(null);
  const [interiorIncludeCrossed, setInteriorIncludeCrossed] = useState<boolean>(true);
  const rmbDownRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastInteriorCascadeKeyRef = useRef<string>('');

  const [draggingView, setDraggingView] = useState<DraggingViewState | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [printAlbumMode, setPrintAlbumMode] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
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
    setCalloutEditDrag(null);
    setPendingCallout(null);
    setEditingCalloutPos(null);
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
    selectedCalloutId,
    activeTool,
    activeDimKind: 'linear' as DrawingDimensionKind,
    dimPoints,
    dimOffsetDrag,
    reverseRefLine,
    calloutDrag,
    rapidDrag,
    pendingCallout,
    editingCalloutPos,
    pendingInteriorPrompt,
    pendingRowLevelPrompt,
    isPickingNodeFocus,
    customDimensions,
    commitDimPoints: () => {},
    resetActiveToolState: () => {},
    setToolUnified: (_t: DrawingToolMode) => {},
    onDeleteCustomDimension,
    onDeleteDrawingDimension,
    onDeleteDrawingCallout,
  });

  // Keyboard shortcuts inside Drawing Studio (Esc staged cancel, Del selected dim/callout, Enter commit chain, Q radial menu, Space pan)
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
          ctx.editingCalloutPos ||
          ctx.pendingInteriorPrompt ||
          ctx.pendingRowLevelPrompt
        ) {
          setRadialMenu(null);
          setContextMenu2D(null);
          setClassicMenuOpen(false);
          setSettingsOpen(false);
          setPendingCallout(null);
          setEditingCalloutPos(null);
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
        if (ctx.selectedDimId || ctx.selectedCalloutId) {
          setSelectedDimId(null);
          setSelectedCalloutId(null);
          return;
        }
        ctx.resetActiveToolState();
        ctx.setToolUnified('select');
        playToolExitClick();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.selectedCalloutId) {
        e.preventDefault();
        ctx.onDeleteDrawingCallout(ctx.selectedCalloutId);
        if (ctx.editingCalloutPos?.id === ctx.selectedCalloutId) {
          setEditingCalloutPos(null);
        }
        setSelectedCalloutId(null);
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

  const sheetSize = useMemo(
    () => computeSheetSize(config),
    [config.paperFormat, config.orientation],
  );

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
  const layout = useMemo(
    () =>
      computeDrawingLayout(
        sheetSize,
        config,
        docType,
        modules.length,
        bounds,
        room.height,
      ),
    [sheetSize, config, docType, modules.length, bounds, room.height],
  );

  const { scaleFactor, scaleLabel } = useMemo(
    () => computeDrawingScale(config, layout, bounds, room.height),
    [config.scaleMode, config.paperFormat, layout.drawArea, layout.cols, layout.rows, bounds, room.height],
  );

  const fitSheetPx = useMemo(() => {
    const availW = Math.max(240, wrapSize.w - 32);
    const availH = Math.max(200, wrapSize.h - 32);
    const s = Math.min(availW / sheetSize.w, availH / sheetSize.h);
    return {
      width: Math.max(120, Math.round(sheetSize.w * s)),
      height: Math.max(120, Math.round(sheetSize.h * s)),
    };
  }, [wrapSize, sheetSize]);

  const getViewProjector = (view: DrawingViewKey) =>
    createAgreementViewProjector(view, layout, bounds, room.height, scaleFactor);

  // Precompute snap candidates for Agreement views
  const agreementSnapCandidates = useMemo(() => {
    if (docType !== 'agreement') return [] as SnapCandidate[];
    return buildAgreementSnapCandidates(
      poly,
      walls,
      room.height,
      modules,
      config.enabledViews,
      layout,
      bounds,
      scaleFactor,
    );
  }, [docType, poly, walls, room.height, modules, config.enabledViews, layout, bounds, scaleFactor]);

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

  const getDimRenderShiftForNode = (
    dim: DrawingDimension,
    nodeState: SheetNodeState,
  ) => {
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
          ? nodeState.carcassOffset
          : dim.viewPart === 'facades'
            ? nodeState.facadesOffset
            : nodeState.overviewOffset;
      return {
        dx: (cur?.dx ?? 0) - (dim.anchorOffsetDx ?? 0),
        dy: (cur?.dy ?? 0) - (dim.anchorOffsetDy ?? 0),
      };
    }
    return { dx: 0, dy: 0 };
  };

  const getDimRenderShift = (dim: DrawingDimension) =>
    getDimRenderShiftForNode(dim, activeNodeState);

  const getCalloutRenderShiftForNode = (
    callout: DrawingCallout,
    nodeState: SheetNodeState,
  ) => {
    if (docType === 'agreement' && callout.view && callout.view !== 'sheet') {
      const cur = config.viewOffsets[callout.view] ?? { dx: 0, dy: 0 };
      return {
        dx: cur.dx - (callout.anchorOffsetDx ?? 0),
        dy: cur.dy - (callout.anchorOffsetDy ?? 0),
      };
    }
    if (docType === 'assembly' && callout.viewPart) {
      const cur =
        callout.viewPart === 'carcass'
          ? nodeState.carcassOffset
          : callout.viewPart === 'facades'
            ? nodeState.facadesOffset
            : nodeState.overviewOffset;
      return {
        dx: (cur?.dx ?? 0) - (callout.anchorOffsetDx ?? 0),
        dy: (cur?.dy ?? 0) - (callout.anchorOffsetDy ?? 0),
      };
    }
    return { dx: 0, dy: 0 };
  };

  const getCalloutRenderShift = (callout: DrawingCallout) =>
    getCalloutRenderShiftForNode(callout, activeNodeState);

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

  const findRapidHitAtPaper = (sx: number, sy: number) =>
    findRapidHitOnSheet({
      sx,
      sy,
      docType,
      assemblyModuleId,
      config,
      layout,
      bounds,
      room,
      modules,
      moduleSpecs: assemblyData.moduleSpecs,
      activeNodeState,
      scaleFactor,
    });

  const resolveCalloutHostView = (
    sx: number,
    sy: number,
    snap: SnapCandidate,
    hit: PartHitBox | null,
  ): {
    view: DrawingViewKey | 'sheet';
    viewPart?: 'carcass' | 'facades' | 'overview';
    anchorOffsetDx: number;
    anchorOffsetDy: number;
  } => {
    let view: DrawingViewKey | 'sheet' = 'sheet';
    let viewPart: 'carcass' | 'facades' | 'overview' | undefined;

    if (docType === 'agreement') {
      if (snap.kind && snap.view !== 'sheet') {
        view = snap.view;
      } else if (hit?.view && hit.view !== 'sheet') {
        view = hit.view;
      } else {
        for (const v of config.enabledViews) {
          const b = layout.viewBoxes[v];
          if (b && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
            view = v;
            break;
          }
        }
      }
    } else if (docType === 'assembly') {
      viewPart =
        (snap.kind ? snap.viewPart : undefined) ??
        hit?.viewPart ??
        findRapidHitAtPaper(sx, sy)?.viewPart ??
        (assemblyModuleId === '__overview__' ? 'overview' : undefined);
      view = viewPart ? 'iso' : 'sheet';
    }

    const offSnap = getViewOffsetSnapshot(view, viewPart);
    return {
      view,
      viewPart,
      anchorOffsetDx: offSnap.dx,
      anchorOffsetDy: offSnap.dy,
    };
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
      const host = resolveCalloutHostView(anchorPt.sx, anchorPt.sy, snap, hit);
      setPendingCallout(null);
      setCalloutDrag({
        anchorX: anchorPt.sx,
        anchorY: anchorPt.sy,
        shelfX: anchorPt.sx + 10,
        shelfY: anchorPt.sy - 8,
        view: host.view,
        viewPart: host.viewPart,
        anchorOffsetDx: host.anchorOffsetDx,
        anchorOffsetDy: host.anchorOffsetDy,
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
      setSelectedCalloutId(null);
      setEditingCalloutPos(null);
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

    if (calloutEditDrag && pt) {
      const targetCallout = drawingCallouts.find((c) => c.id === calloutEditDrag.id);
      if (targetCallout && onUpdateDrawingCallout) {
        const moved =
          calloutEditDrag.moved ||
          Math.hypot(pt.sx - calloutEditDrag.startPaperX, pt.sy - calloutEditDrag.startPaperY) > 0.35;
        if (moved !== calloutEditDrag.moved) {
          setCalloutEditDrag((prev) => (prev ? { ...prev, moved } : null));
        }
        if (calloutEditDrag.target === 'shelf') {
          const rawX = calloutEditDrag.origX + (pt.sx - calloutEditDrag.startPaperX);
          const rawY = calloutEditDrag.origY + (pt.sy - calloutEditDrag.startPaperY);
          const nextShelfX = Number(rawX.toFixed(2));
          const nextShelfY = Number(rawY.toFixed(2));
          onUpdateDrawingCallout(targetCallout.id, {
            shelfX: nextShelfX,
            shelfY: nextShelfY,
            shelfDir: nextShelfX >= targetCallout.anchorX ? 'right' : 'left',
          });
        } else {
          const curShift = getCalloutRenderShift(targetCallout);
          const renderedX = calloutEditDrag.origX + curShift.dx + (pt.sx - calloutEditDrag.startPaperX);
          const renderedY = calloutEditDrag.origY + curShift.dy + (pt.sy - calloutEditDrag.startPaperY);
          const snap = findNearestSnap(renderedX, renderedY);
          const finalRenderedX = snap.kind ? snap.sx : renderedX;
          const finalRenderedY = snap.kind ? snap.sy : renderedY;

          const hasBoundHost = Boolean(
            (targetCallout.view && targetCallout.view !== 'sheet') || targetCallout.viewPart,
          );
          if (hasBoundHost) {
            const nextAnchorX = Number((finalRenderedX - curShift.dx).toFixed(2));
            const nextAnchorY = Number((finalRenderedY - curShift.dy).toFixed(2));
            onUpdateDrawingCallout(targetCallout.id, {
              anchorX: nextAnchorX,
              anchorY: nextAnchorY,
              shelfDir: targetCallout.shelfX >= nextAnchorX ? 'right' : 'left',
            });
          } else {
            const hit = hitTestPartBox(finalRenderedX, finalRenderedY);
            const host = resolveCalloutHostView(finalRenderedX, finalRenderedY, snap, hit);
            const nextAnchorX = Number(finalRenderedX.toFixed(2));
            const nextAnchorY = Number(finalRenderedY.toFixed(2));
            const nextShelfX = Number((targetCallout.shelfX + curShift.dx).toFixed(2));
            const nextShelfY = Number((targetCallout.shelfY + curShift.dy).toFixed(2));
            onUpdateDrawingCallout(targetCallout.id, {
              anchorX: nextAnchorX,
              anchorY: nextAnchorY,
              shelfX: nextShelfX,
              shelfY: nextShelfY,
              shelfDir: nextShelfX >= nextAnchorX ? 'right' : 'left',
              view: host.view,
              viewPart: host.viewPart,
              anchorOffsetDx: host.anchorOffsetDx,
              anchorOffsetDy: host.anchorOffsetDy,
            });
          }
        }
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

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (draggingView && swapTargetView && swapTargetView !== draggingView.view) {
      const viewA = draggingView.view;
      const viewB = swapTargetView;
      const idxA = config.enabledViews.indexOf(viewA);
      const idxB = config.enabledViews.indexOf(viewB);
      if (idxA !== -1 && idxB !== -1) {
        const baseA = layout.baseViewBoxes[viewA];
        const baseB = layout.baseViewBoxes[viewB];
        if (baseA && baseB) {
          const dxAB = baseB.x + baseB.w * 0.5 - (baseA.x + baseA.w * 0.5);
          const dyAB = baseB.y + baseB.h * 0.5 - (baseA.y + baseA.h * 0.5);
          for (const c of drawingCallouts) {
            if (c.docType !== 'agreement' || (c.view !== viewA && c.view !== viewB)) continue;
            const sign = c.view === viewA ? 1 : -1;
            const shiftX = sign * dxAB - (c.anchorOffsetDx ?? 0);
            const shiftY = sign * dyAB - (c.anchorOffsetDy ?? 0);
            onUpdateDrawingCallout?.(c.id, {
              anchorX: Number((c.anchorX + shiftX).toFixed(2)),
              anchorY: Number((c.anchorY + shiftY).toFixed(2)),
              shelfX: Number((c.shelfX + shiftX).toFixed(2)),
              shelfY: Number((c.shelfY + shiftY).toFixed(2)),
              anchorOffsetDx: 0,
              anchorOffsetDy: 0,
            });
          }
          for (const d of drawingDimensions) {
            if (d.docType !== 'agreement' || (d.view !== viewA && d.view !== viewB)) continue;
            const sign = d.view === viewA ? 1 : -1;
            const shiftX = sign * dxAB - (d.anchorOffsetDx ?? 0);
            const shiftY = sign * dyAB - (d.anchorOffsetDy ?? 0);
            onUpdateDrawingDimension?.(d.id, {
              points: d.points.map((p) => ({
                ...p,
                sx: Number((p.sx + shiftX).toFixed(2)),
                sy: Number((p.sy + shiftY).toFixed(2)),
              })),
              anchorOffsetDx: 0,
              anchorOffsetDy: 0,
            });
          }
        }
        const nextViews = [...config.enabledViews];
        nextViews[idxA] = viewB;
        nextViews[idxB] = viewA;
        updateConfig({
          ...config,
          enabledViews: nextViews,
          viewOffsets: {
            ...config.viewOffsets,
            [viewA]: { dx: 0, dy: 0 },
            [viewB]: { dx: 0, dy: 0 },
          },
        });
      }
    }

    setPanDrag(null);
    setDimSlideDrag(null);
    setCalloutEditDrag(null);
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
            const intOff = getViewOffsetSnapshot(rapidDrag.view, rapidDrag.viewPart);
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
              viewPart: rapidDrag.viewPart,
              anchorOffsetDx: intOff.dx,
              anchorOffsetDy: intOff.dy,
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
        view: calloutDrag.view,
        viewPart: calloutDrag.viewPart,
        anchorOffsetDx: calloutDrag.anchorOffsetDx,
        anchorOffsetDy: calloutDrag.anchorOffsetDy,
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
        setSelectedCalloutId(null);
        setEditingCalloutPos(null);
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
    selectedCalloutId,
    activeTool,
    activeDimKind,
    dimPoints,
    dimOffsetDrag,
    reverseRefLine,
    calloutDrag,
    rapidDrag,
    pendingCallout,
    editingCalloutPos,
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
    onDeleteDrawingCallout,
  };

  const commitCalloutChoice = (source: DrawingCalloutSource, textValue: string) => {
    if (!pendingCallout) return;
    const trimmed = textValue.trim();
    if (!trimmed) return;
    const callout: DrawingCallout = {
      id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      docType,
      moduleId: docType === 'assembly' ? assemblyModuleId : undefined,
      view: pendingCallout.view,
      viewPart: pendingCallout.viewPart,
      anchorOffsetDx: pendingCallout.anchorOffsetDx,
      anchorOffsetDy: pendingCallout.anchorOffsetDy,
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

  const handleDownloadPdf = async () => {
    const svg = svgRef.current;
    if (!svg || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await exportSvgsToPdf(
        [{ svgElement: svg, widthMm: sheetSize.w, heightMm: sheetSize.h }],
        `${projectName || 'чертеж'}_${docType}`,
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintAllAssembly = async () => {
    if (isExportingPdf || activeAssemblyOrder.length === 0) return;
    setIsExportingPdf(true);
    setPrintAlbumMode(true);
    try {
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      });
      const svgs = Array.from(
        albumContainerRef.current?.querySelectorAll('svg') ?? [],
      ) as SVGSVGElement[];
      if (svgs.length > 0) {
        await exportSvgsToPdf(
          svgs.map((svgElement) => ({
            svgElement,
            widthMm: sheetSize.w,
            heightMm: sheetSize.h,
          })),
          `${projectName || 'чертеж'}_альбом_сборка`,
        );
      }
    } finally {
      setPrintAlbumMode(false);
      setIsExportingPdf(false);
    }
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
      <DrawingTopToolbar
        docType={docType}
        onChangeDocType={onChangeDocType}
        config={config}
        updateConfig={updateConfig}
        scaleLabel={scaleLabel}
        onOpenSettings={() => setSettingsOpen(true)}
        isExportingPdf={isExportingPdf}
        printAlbumMode={printAlbumMode}
        isSheetDeleted={isSheetDeleted}
        activeAssemblyOrderCount={activeAssemblyOrder.length}
        onPrintAllAssembly={handlePrintAllAssembly}
        onDownloadSvg={handleDownloadSvg}
        onDownloadPng={handleDownloadPng}
        onDownloadPdf={handleDownloadPdf}
        rightPanelOpen={rightPanelOpen}
        onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
        onClose={onClose}
        activeTool={activeTool}
        isPickingNodeFocus={isPickingNodeFocus}
        classicMenuOpen={classicMenuOpen}
        onToggleClassicMenu={() => setClassicMenuOpen((v) => !v)}
        onCloseClassicMenu={() => setClassicMenuOpen(false)}
        resetActiveToolState={resetActiveToolState}
        setToolUnified={setToolUnified}
        onAddNote={addNote}
        showDimensions={showDimensions}
        onToggleShowDimensions={onToggleShowDimensions}
        moduleInteraction={moduleInteraction}
        onToggleModuleInteraction={onToggleModuleInteraction}
        isDimTool={isDimTool}
        activeDimKind={activeDimKind}
        dimAxisLock={dimAxisLock}
        onChangeDimAxisLock={setDimAxisLock}
        dimOffsetMm={dimOffsetMm}
        onChangeDimOffsetMm={setDimOffsetMm}
        dimPoints={dimPoints}
        reverseRefLocked={Boolean(reverseRefLine?.locked)}
        onCommitMultiPointDim={() =>
          commitDimPoints(
            dimPoints,
            activeDimKind,
            activeDimKind === 'reverse' ? reverseRefLine?.offsetMm : undefined,
            activeDimKind === 'reverse' ? reverseRefLine?.extDir : undefined,
          )
        }
        viewZoom={viewZoom}
        onZoomOut={() => setViewZoom((z) => Math.max(0.4, Number((z / 1.2).toFixed(2))))}
        onZoomIn={() => setViewZoom((z) => Math.min(6.0, Number((z * 1.2).toFixed(2))))}
        onFitToSheet={fitToSheet}
        assemblyModuleId={assemblyModuleId}
        onSelectAssemblyModuleId={(id) => {
          setAssemblyModuleId(id);
          setIsPickingNodeFocus(false);
        }}
        onStepAssemblySheet={stepAssemblySheet}
        moduleSpecs={assemblyData.moduleSpecs}
        currentAssemblyIdx={currentAssemblyIdx}
      />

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
                  setCalloutEditDrag(null);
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

                  {/* User Leader Callouts (bound to views + interactive shelf/anchor edit) */}
                  {currentDocCallouts.map((c) => {
                    const shift = getCalloutRenderShift(c);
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
                    const allowCalloutInteract =
                      !isDimTool &&
                      !isRapidDimTool &&
                      activeTool !== 'callout' &&
                      activeTool !== 'pan' &&
                      !spacePressed &&
                      !isPickingNodeFocus;
                    return (
                      <GostCalloutSvg
                        key={c.id}
                        callout={shiftedCallout}
                        color={lineSettings.dimColor}
                        thinStrokeMm={thinMm}
                        fontSizeMm={lineSettings.textFontSizeMm}
                        selected={c.id === selectedCalloutId}
                        onSelectAndStartDragShelf={
                          allowCalloutInteract
                            ? (e) => {
                                setSelectedDimId(null);
                                setSelectedCalloutId(c.id);
                                const pt = clientToPaperCoords(e.clientX, e.clientY);
                                if (!pt) return;
                                setCalloutEditDrag({
                                  id: c.id,
                                  target: 'shelf',
                                  startPaperX: pt.sx,
                                  startPaperY: pt.sy,
                                  origX: c.shelfX,
                                  origY: c.shelfY,
                                  moved: false,
                                });
                              }
                            : undefined
                        }
                        onStartDragAnchor={
                          allowCalloutInteract
                            ? (e) => {
                                setSelectedDimId(null);
                                setSelectedCalloutId(c.id);
                                const pt = clientToPaperCoords(e.clientX, e.clientY);
                                if (!pt) return;
                                setCalloutEditDrag({
                                  id: c.id,
                                  target: 'anchor',
                                  startPaperX: pt.sx,
                                  startPaperY: pt.sy,
                                  origX: c.anchorX,
                                  origY: c.anchorY,
                                  moved: false,
                                });
                              }
                            : undefined
                        }
                        onEdit={
                          allowCalloutInteract
                            ? (e) => {
                                setSelectedDimId(null);
                                setSelectedCalloutId(c.id);
                                setEditingCalloutPos({
                                  id: c.id,
                                  clientX: e.clientX,
                                  clientY: e.clientY,
                                });
                              }
                            : undefined
                        }
                      />
                    );
                  })}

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
                <DrawingRubberBandLayer
                  docType={docType}
                  scaleFactor={scaleFactor}
                  lineSettings={lineSettings}
                  viewZoom={viewZoom}
                  nearbySnapDots={nearbySnapDots}
                  dimHover={dimHover}
                  dimOffsetDrag={dimOffsetDrag}
                  dimAxisLock={dimAxisLock}
                  dimOffsetMm={dimOffsetMm}
                  activeDimKind={activeDimKind}
                  dimPoints={dimPoints}
                  reverseRefLine={reverseRefLine}
                  isDimTool={isDimTool}
                  rapidDrag={rapidDrag}
                  rapidCascadeDims={rapidCascadeDims}
                  calloutDrag={calloutDrag}
                />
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
            editingCallout={
              editingCalloutPos
                ? (drawingCallouts.find((c) => c.id === editingCalloutPos.id) ?? null)
                : null
            }
            editingCalloutPos={editingCalloutPos}
            onCloseEditingCallout={() => setEditingCalloutPos(null)}
            onUpdateDrawingCallout={onUpdateDrawingCallout}
            onDeleteDrawingCallout={(id) => {
              onDeleteDrawingCallout(id);
              if (selectedCalloutId === id) setSelectedCalloutId(null);
            }}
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
            selectedCalloutId={selectedCalloutId}
            onSelectCalloutId={setSelectedCalloutId}
            onUpdateDrawingCallout={onUpdateDrawingCallout}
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

      {/* Offscreen Multi-Page Assembly Album for PDF & Print Export */}
      {printAlbumMode && docType === 'assembly' && (
        <DrawingAlbumPrint
          albumContainerRef={albumContainerRef}
          activeAssemblyOrder={activeAssemblyOrder}
          sheetSize={sheetSize}
          layout={layout}
          mainMm={mainMm}
          thinMm={thinMm}
          room={room}
          modules={modules}
          moduleSpecs={assemblyData.moduleSpecs}
          config={config}
          lineSettings={lineSettings}
          resolvedSection={resolvedSection}
          getNodeStateForSheet={getNodeStateForSheet}
          drawingDimensions={drawingDimensions}
          drawingCallouts={drawingCallouts}
          showDimensions={showDimensions}
          scaleFactor={scaleFactor}
          getDimRenderShiftForNode={getDimRenderShiftForNode}
          getCalloutRenderShiftForNode={getCalloutRenderShiftForNode}
        />
      )}

      {/* Classic Context Menu in 2D Drawings (mirrors 3D SceneContextMenu when radial mode is off) */}
      <DrawingContextMenu2D
        pos={contextMenu2D}
        activeTool={activeTool}
        selectedDimId={selectedDimId}
        selectedCalloutId={selectedCalloutId}
        customDimensions={customDimensions}
        lineSettings={lineSettings}
        onClose={() => setContextMenu2D(null)}
        onResetActiveToolState={resetActiveToolState}
        onSetToolUnified={setToolUnified}
        onDeleteCustomDimension={onDeleteCustomDimension}
        onDeleteDrawingDimension={onDeleteDrawingDimension}
        onClearSelectedDimId={() => setSelectedDimId(null)}
        onEditSelectedCallout={(id, x, y) =>
          setEditingCalloutPos({ id, clientX: x, clientY: y })
        }
        onDeleteSelectedCallout={(id) => {
          onDeleteDrawingCallout(id);
          setSelectedCalloutId(null);
          setEditingCalloutPos(null);
        }}
        onFitToSheet={fitToSheet}
        onResetViewPositions={handleResetViewPositions}
        onOpenSettings={() => setSettingsOpen(true)}
        onChangeLineSettings={onChangeLineSettings}
      />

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
