import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Download,
  FileImage,
  FileSpreadsheet,
  Layers,
  MessageSquarePlus,
  MousePointer,
  Move,
  PencilRuler,
  Printer,
  RotateCcw,
  Ruler,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { MATERIAL_MAP } from '../data/materials';
import {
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
  PriceConfig,
  RoomConfig,
  RoomFeature,
  SavedSection,
  SceneModule,
  SectionConfig,
} from '../types/furniture';
import { formatCurrency } from '../utils/costCalculator';
import { buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { getRoomBounds, getRoomPolygon, getRoomWalls } from '../utils/roomGeometry';
import {
  computeBoxPlaneIntersection,
  getEffectiveSectionPlane,
  getModuleStructuralBoxes,
  isBoxClippedByPlane,
  isPointInsideLocalCut,
  StructuralBox,
} from '../utils/sectionMath';
import { getModuleBounds } from '../utils/snapEngine';
import { AssemblySheetContent, PartHitBox } from './drawing/AssemblySheetContent';
import { SpecificationSheetContent } from './drawing/SpecificationSheetContent';
import {
  GostBorderAndRotatedHeader,
  GostCalloutSvg,
  GostForm1StampSvg,
  GostLinearDimSvg,
  GostUserDimensionSvg,
} from './GostSvgPrimitives';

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
  drawingDimensions: DrawingDimension[];
  onAddDrawingDimension: (dim: DrawingDimension) => void;
  onDeleteDrawingDimension: (id: string) => void;
  drawingCallouts: DrawingCallout[];
  onAddDrawingCallout: (callout: DrawingCallout) => void;
  onDeleteDrawingCallout: (id: string) => void;
  activeSection: SectionConfig;
  savedSections: SavedSection[];
  selectedSectionId: string | null;
  onSelectSectionId: (id: string | null) => void;
  onDeleteSavedSection: (id: string) => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onAddCustomDimension: (
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
  ) => void;
  onDeleteCustomDimension: (id: string) => void;
  onClose: () => void;
}

type DrawingViewKey = 'top' | 'front' | 'right' | 'iso';

type DrawingToolMode =
  | 'select'
  | 'dim-linear'
  | 'dim-chain'
  | 'dim-baseline'
  | 'dim-radial'
  | 'dim-diameter'
  | 'callout';

const VIEW_LABELS: Record<DrawingViewKey, string> = {
  top: 'План (Вид сверху)',
  front: 'Фронт (Вид спереди)',
  right: 'Профиль (Вид справа)',
  iso: '3D Аксонометрия',
};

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
  { id: 'select', label: 'Выбор и перемещение видов', shortLabel: 'Выбор', icon: <MousePointer className="h-3.5 w-3.5" /> },
  { id: 'dim-linear', label: 'Линейный размер (ГОСТ)', shortLabel: 'Линейный', icon: <Ruler className="h-3.5 w-3.5" /> },
  { id: 'dim-chain', label: 'Цепной линейный размер', shortLabel: 'Цепной', icon: <PencilRuler className="h-3.5 w-3.5" /> },
  { id: 'dim-baseline', label: 'Размер с общей размерной линией (от базы)', shortLabel: 'От базы', icon: <Layers className="h-3.5 w-3.5" /> },
  { id: 'dim-radial', label: 'Радиальный размер (R)', shortLabel: 'Радиус R', icon: <CircleDot className="h-3.5 w-3.5" /> },
  { id: 'dim-diameter', label: 'Диаметральный размер (Ø)', shortLabel: 'Диаметр Ø', icon: <CircleDot className="h-3.5 w-3.5" /> },
  { id: 'callout', label: 'Выноска (клик-тянуть-выбор)', shortLabel: 'Выноска', icon: <Tag className="h-3.5 w-3.5" /> },
];

interface SnapCandidate {
  sx: number;
  sy: number;
  p3?: { x: number; y: number; z: number };
  view: DrawingViewKey | 'sheet';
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
  drawingDimensions,
  onAddDrawingDimension,
  onDeleteDrawingDimension,
  drawingCallouts,
  onAddDrawingCallout,
  onDeleteDrawingCallout,
  activeSection,
  savedSections,
  selectedSectionId,
  onSelectSectionId,
  onDeleteSavedSection,
  onUpdateModule,
  onDeleteCustomDimension,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const partHitBoxesRef = useRef<PartHitBox[]>([]);

  const config = configsByDoc[docType];
  const updateConfig = (next: DrawingConfig) => onChangeConfig(docType, next);

  const [activeTool, setActiveTool] = useState<DrawingToolMode>('select');
  const [dimAxisLock, setDimAxisLock] = useState<'auto' | 'h' | 'v'>('auto');
  const [dimOffsetMm, setDimOffsetMm] = useState<number>(5);
  const [dimPoints, setDimPoints] = useState<SnapCandidate[]>([]);
  const [dimHover, setDimHover] = useState<SnapCandidate | null>(null);

  const [selectedModId, setSelectedModId] = useState<string | null>(null);
  const [assemblyModuleId, setAssemblyModuleId] = useState<string>('__overview__');
  const [customLocalFocus, setCustomLocalFocus] = useState<{ x: number; y: number; z: number } | null>(
    null,
  );

  // Interactive Callout Drag + Popover State
  const [calloutDrag, setCalloutDrag] = useState<{
    anchorX: number;
    anchorY: number;
    shelfX: number;
    shelfY: number;
    partPosition?: string;
    partName?: string;
    materialName?: string;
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
  } | null>(null);
  const [calloutCustomText, setCalloutCustomText] = useState('');
  const [calloutCircleBadge, setCalloutCircleBadge] = useState(false);

  const [draggingView, setDraggingView] = useState<{
    view: DrawingViewKey;
    startClientX: number;
    startClientY: number;
    origDx: number;
    origDy: number;
  } | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [printAlbumMode, setPrintAlbumMode] = useState(false);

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

  // Paper Frame & Zones
  const layout = useMemo(() => {
    const frameX = 20;
    const frameY = 5;
    const frameW = sheetSize.w - 25;
    const frameH = sheetSize.h - 10;

    const isForm1 = docType !== 'assembly';
    const stampH =
      !isForm1 || config.stampPosition === 'hidden'
        ? 0
        : config.stampPosition === 'bottom-full'
          ? 34
          : 40;
    const stampW = config.stampPosition === 'bottom-full' ? frameW : Math.min(185, frameW * 0.62);
    const stampX = config.stampPosition === 'bottom-full' ? frameX : frameX + frameW - stampW;
    const stampY = frameY + frameH - stampH;

    let specRect = { x: 0, y: 0, w: 0, h: 0 };
    let drawW = frameW;
    let drawH = frameH;

    if (docType === 'agreement') {
      if (config.specPosition === 'right') {
        const sw = config.paperFormat === 'A3' ? 110 : 84;
        const sh =
          config.stampPosition === 'bottom-full' || config.stampPosition === 'bottom-right'
            ? frameH - stampH
            : frameH;
        specRect = { x: frameX + frameW - sw, y: frameY, w: sw, h: sh };
        drawW = frameW - sw;
        if (config.stampPosition === 'bottom-full') drawH = frameH - stampH;
      } else if (config.specPosition === 'bottom') {
        const sh = Math.min(54, 16 + modules.length * 6);
        specRect = {
          x: frameX,
          y: frameY + frameH - stampH - sh,
          w: frameW,
          h: sh,
        };
        drawH = frameH - stampH - sh;
      } else if (config.stampPosition === 'bottom-full') {
        drawH = frameH - stampH;
      }
    }

    const drawArea = { x: frameX, y: frameY, w: drawW, h: drawH };

    const views = config.enabledViews.length > 0 ? config.enabledViews : (['top'] as DrawingViewKey[]);
    const cols = views.length === 1 ? 1 : 2;
    const rows = Math.ceil(views.length / cols);
    const cellW = drawArea.w / cols;
    const cellH = drawArea.h / rows;

    const viewBoxes: Partial<Record<DrawingViewKey, { x: number; y: number; w: number; h: number }>> = {};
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
    const views = config.enabledViews.length > 0 ? config.enabledViews : (['top'] as DrawingViewKey[]);
    const cols = views.length === 1 ? 1 : 2;
    const rows = Math.ceil(views.length / cols);
    const cellW = layout.drawArea.w / cols - 28;
    const cellH = layout.drawArea.h / rows - 28;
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

    return { box, project, unproject };
  };

  // Precompute snap candidates for Agreement views
  const snapCandidates = useMemo(() => {
    if (docType !== 'agreement') return [] as SnapCandidate[];
    const pts3D: Array<{ x: number; y: number; z: number }> = [];
    for (const p of poly) {
      pts3D.push({ x: p.x, y: 0, z: p.z });
      pts3D.push({ x: p.x, y: room.height, z: p.z });
    }
    for (const m of modules) {
      if (!m.visible) continue;
      const b = getModuleBounds(m);
      for (const bx of [b.minX, b.maxX]) {
        for (const by of [b.minY, b.maxY]) {
          for (const bz of [b.minZ, b.maxZ]) {
            pts3D.push({ x: bx, y: by, z: bz });
          }
        }
      }
    }
    const res: SnapCandidate[] = [];
    for (const view of config.enabledViews) {
      const proj = getViewProjector(view);
      if (!proj) continue;
      for (const p3 of pts3D) {
        const { sx, sy } = proj.project(p3);
        res.push({ sx, sy, p3, view });
      }
    }
    return res;
  }, [docType, poly, room.height, modules, config.enabledViews, layout, scaleFactor]);

  if (!open) return null;

  const isDimTool = activeTool.startsWith('dim-');
  const activeDimKind: DrawingDimensionKind =
    activeTool === 'dim-chain'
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

  const findNearestSnap = (sx: number, sy: number): SnapCandidate => {
    let best: SnapCandidate | null = null;
    let bestDist = 4.2;
    for (const c of snapCandidates) {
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
        const { box, unproject } = proj;
        if (sx >= box.x && sx <= box.x + box.w && sy >= box.y && sy <= box.y + box.h) {
          return { sx, sy, p3: unproject(sx, sy), view };
        }
      }
    }
    return { sx, sy, view: 'sheet' };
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

  const commitDimPoints = (pts: SnapCandidate[]) => {
    if (pts.length < 2) return;
    const dim: DrawingDimension = {
      id: `gdim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      docType,
      moduleId: docType === 'assembly' ? assemblyModuleId : undefined,
      kind: activeDimKind,
      view: pts[0].view,
      points: pts.map((p): DrawingDimPoint => ({ sx: p.sx, sy: p.sy, p3: p.p3 })),
      offsetMm: activeDimKind === 'linear' || activeDimKind === 'chain' || activeDimKind === 'baseline' ? dimOffsetMm : 0,
      axisLock: dimAxisLock,
    };
    onAddDrawingDimension(dim);
    setDimPoints([]);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;

    if (activeTool === 'callout') {
      e.stopPropagation();
      const pt = clientToPaperCoords(e.clientX, e.clientY);
      if (!pt) return;
      const hit = hitTestPartBox(pt.sx, pt.sy);
      setPendingCallout(null);
      setCalloutDrag({
        anchorX: pt.sx,
        anchorY: pt.sy,
        shelfX: pt.sx + 10,
        shelfY: pt.sy - 8,
        partPosition: hit?.partPosition,
        partName: hit?.partName,
        materialName: hit?.materialName,
      });
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (calloutDrag) {
      const pt = clientToPaperCoords(e.clientX, e.clientY);
      if (pt) {
        setCalloutDrag((prev) => (prev ? { ...prev, shelfX: pt.sx, shelfY: pt.sy } : null));
      }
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

    if (isDimTool) {
      const pt = clientToPaperCoords(e.clientX, e.clientY);
      if (pt) {
        setDimHover(findNearestSnap(pt.sx, pt.sy));
      }
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    setDraggingView(null);
    setDraggingNoteId(null);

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
      });
      setCalloutCustomText(calloutDrag.partName || '');
      setCalloutDrag(null);
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isDimTool) return;
    const pt = clientToPaperCoords(e.clientX, e.clientY);
    if (!pt) return;
    const snap = findNearestSnap(pt.sx, pt.sy);

    if (activeDimKind === 'linear' || activeDimKind === 'radial' || activeDimKind === 'diameter') {
      if (dimPoints.length === 0) {
        setDimPoints([snap]);
      } else {
        const dist = Math.hypot(snap.sx - dimPoints[0].sx, snap.sy - dimPoints[0].sy);
        if (dist >= 1.5) {
          commitDimPoints([dimPoints[0], snap]);
        } else {
          setDimPoints([]);
        }
      }
      return;
    }

    // chain or baseline: accumulate points
    setDimPoints((prev) => [...prev, snap]);
  };

  const handleSvgContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    if ((activeDimKind === 'chain' || activeDimKind === 'baseline') && dimPoints.length >= 2) {
      e.preventDefault();
      commitDimPoints(dimPoints);
    }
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

  // Clear hit boxes before each render pass so Agreement + Assembly populate accurately
  partHitBoxesRef.current = [];

  const renderAgreementView = (view: DrawingViewKey) => {
    const proj = getViewProjector(view);
    if (!proj) return null;
    const { box, project } = proj;

    const showLocalDetailInset =
      config.showSectionDetail && resolvedSection?.enabled && resolvedSection.mode === 'local';

    return (
      <g key={`view-${view}`}>
        <rect
          x={box.x + 1.5}
          y={box.y + 1.5}
          width={Math.max(10, box.w - 3)}
          height={Math.max(10, box.h - 3)}
          fill={config.showGrid ? '#fdfcfb' : '#ffffff'}
          stroke="#cbd5e1"
          strokeWidth={0.22}
          strokeDasharray="1.5 1.5"
        />

        {/* Draggable View Title */}
        <g
          className="cursor-move"
          onPointerDown={(e) => {
            if (activeTool !== 'select') return;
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
            strokeWidth={0.2}
          />
          <text x={box.x + 4.5} y={box.y + 5.8} fill="#0f172a" fontSize={2.6} fontWeight={700}>
            {VIEW_LABELS[view]}
          </text>
        </g>

        {/* Room Geometry */}
        {view === 'top' && (
          <g>
            <polygon
              points={poly
                .map((p) => {
                  const pt = project({ x: p.x, y: 0, z: p.z });
                  return `${pt.sx},${pt.sy}`;
                })
                .join(' ')}
              fill="#ffffff"
              stroke="#0f172a"
              strokeWidth={0.65}
              strokeLinejoin="round"
            />
            {config.showOverallDims &&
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
                    color="#1d4ed8"
                  />
                );
              })}
          </g>
        )}

        {(view === 'front' || view === 'right') && (() => {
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
            <g>
              <rect x={rx} y={ry} width={rw} height={rh} fill="#ffffff" stroke="#334155" strokeWidth={0.45} />
              {config.showOverallDims && (
                <>
                  <GostLinearDimSvg
                    x1={rx}
                    y1={ry + rh}
                    x2={rx + rw}
                    y2={ry + rh}
                    text={`${view === 'front' ? bounds.width : bounds.depth}`}
                    offsetMm={6.5}
                    color="#1d4ed8"
                  />
                  <GostLinearDimSvg
                    x1={rx}
                    y1={ry + rh}
                    x2={rx}
                    y2={ry}
                    text={`${room.height}`}
                    offsetMm={-7.5}
                    color="#1d4ed8"
                  />
                </>
              )}
            </g>
          );
        })()}

        {view === 'iso' && (
          <g>
            <polygon
              points={poly
                .map((p) => {
                  const pt = project({ x: p.x, y: 0, z: p.z });
                  return `${pt.sx},${pt.sy}`;
                })
                .join(' ')}
              fill="#f8fafc"
              stroke="#64748b"
              strokeWidth={0.35}
            />
            {walls.map((w) => {
              const b1 = project({ x: w.x1, y: 0, z: w.z1 });
              const b2 = project({ x: w.x2, y: 0, z: w.z2 });
              const t1 = project({ x: w.x1, y: room.height, z: w.z1 });
              const t2 = project({ x: w.x2, y: room.height, z: w.z2 });
              return (
                <g key={`iso-wall-${w.index}`} opacity={0.5}>
                  <line x1={b1.sx} y1={b1.sy} x2={t1.sx} y2={t1.sy} stroke="#94a3b8" strokeWidth={0.22} />
                  <line x1={t1.sx} y1={t1.sy} x2={t2.sx} y2={t2.sy} stroke="#94a3b8" strokeWidth={0.22} />
                  <line x1={b1.sx} y1={b1.sy} x2={b2.sx} y2={b2.sy} stroke="#64748b" strokeWidth={0.3} />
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
                    strokeWidth={0.32}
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
                  strokeWidth={0.28}
                  strokeDasharray="1 0.8"
                />
              );
            }
            return null;
          })}

        {/* Furniture Modules */}
        {modules
          .filter((m) => m.visible)
          .map((m, mIdx) => {
            const isSel = m.id === selectedModId;
            const strokeColor = isSel ? '#2563eb' : '#0f172a';
            const fillColor = isSel ? '#dbeafe' : '#ffffff';
            const specMatch = assemblyData.moduleSpecs.find((s) => s.module.id === m.id);
            const firstMatName =
              specMatch?.facadeRows[0]?.materialName ||
              specMatch?.carcassRows[0]?.materialName ||
              MATERIAL_MAP[m.frontMaterialId]?.name ||
              'ЛДСП 16 мм';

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
                    strokeWidth={0.4}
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
                        strokeWidth={0.26}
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
                      strokeWidth={0.24}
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
              const c2 = ptLocal(hx, -hy, hz);
              const c3 = ptLocal(-hx, -hy, hz);
              const c4 = ptLocal(-hx, hy, -hz);
              const c5 = ptLocal(hx, hy, -hz);
              const c6 = ptLocal(hx, hy, hz);
              const c7 = ptLocal(-hx, hy, hz);
              const c1 = ptLocal(hx, -hy, -hz);
              return (
                <g key={`sb-iso-${m.id}-${bIdx}`}>
                  <polygon
                    points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                    fill={dashedContour ? 'none' : isSel ? '#dbeafe' : '#f8fafc'}
                    stroke={boxStroke}
                    strokeWidth={0.22}
                    strokeDasharray={dash}
                  />
                  <polygon
                    points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                    fill={dashedContour ? 'none' : isSel ? '#eff6ff' : '#ffffff'}
                    stroke={boxStroke}
                    strokeWidth={0.22}
                    strokeDasharray={dash}
                  />
                  <polygon
                    points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
                    fill={dashedContour ? 'none' : isSel ? '#bfdbfe' : '#e2e8f0'}
                    stroke={boxStroke}
                    strokeWidth={0.22}
                    strokeDasharray={dash}
                  />
                  {hatchEl}
                </g>
              );
            };

            // Register bounding hitbox for Callout picking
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
            });

            if (resolvedSection?.enabled) {
              const sBoxes = getModuleStructuralBoxes(m);
              const plane =
                resolvedSection.mode === 'plane' ? getEffectiveSectionPlane(resolvedSection) : null;
              const centerM = project({ x: m.x, y: m.y + m.h * 0.5, z: m.z });

              return (
                <g
                  key={`mod-sec-${view}-${m.id}`}
                  className="cursor-pointer"
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelectedModId(m.id);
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
                    if (inside && !resolvedSection.showContours) return null;
                    return renderStructuralBox(sb, bIdx, inside, null);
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
                  className="cursor-pointer"
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelectedModId(m.id);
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
                      strokeWidth={isSel ? 0.55 : 0.34}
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
                  {config.showModuleDims && (
                    <GostLinearDimSvg
                      x1={center.sx - wP / 2}
                      y1={center.sy + dP / 2}
                      x2={center.sx + wP / 2}
                      y2={center.sy + dP / 2}
                      text={`${m.w}`}
                      offsetMm={3.4}
                      color="#1d4ed8"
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
                  className="cursor-pointer"
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelectedModId(m.id);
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
                    strokeWidth={isSel ? 0.55 : 0.34}
                  />
                  {view === 'front' && m.doorCount === 2 && (
                    <line x1={rx + rw / 2} y1={ry} x2={rx + rw / 2} y2={ry + rh} stroke={strokeColor} strokeWidth={0.22} />
                  )}
                  {view === 'front' &&
                    m.drawerCount > 0 &&
                    Array.from({ length: m.drawerCount - 1 }).map((_, idx) => {
                      const dy = ry + ((idx + 1) * rh) / m.drawerCount;
                      return (
                        <line key={idx} x1={rx} y1={dy} x2={rx + rw} y2={dy} stroke={strokeColor} strokeWidth={0.2} />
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
                  {config.showModuleDims && view === 'front' && (
                    <GostLinearDimSvg
                      x1={rx}
                      y1={ry}
                      x2={rx + rw}
                      y2={ry}
                      text={`${m.w}`}
                      offsetMm={-3.2}
                      color="#1d4ed8"
                    />
                  )}
                </g>
              );
            }

            // 3D Isometric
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

            return (
              <g
                key={`mod-iso-${m.id}`}
                className="cursor-pointer"
                onClick={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  setSelectedModId(m.id);
                }}
              >
                <polygon
                  points={`${corners[4].sx},${corners[4].sy} ${corners[5].sx},${corners[5].sy} ${corners[6].sx},${corners[6].sy} ${corners[7].sx},${corners[7].sy}`}
                  fill={isSel ? '#dbeafe' : '#f8fafc'}
                  stroke={strokeColor}
                  strokeWidth={isSel ? 0.5 : 0.3}
                />
                <polygon
                  points={`${corners[3].sx},${corners[3].sy} ${corners[2].sx},${corners[2].sy} ${corners[6].sx},${corners[6].sy} ${corners[7].sx},${corners[7].sy}`}
                  fill={isSel ? '#eff6ff' : '#ffffff'}
                  stroke={strokeColor}
                  strokeWidth={isSel ? 0.5 : 0.3}
                />
                <polygon
                  points={`${corners[2].sx},${corners[2].sy} ${corners[1].sx},${corners[1].sy} ${corners[5].sx},${corners[5].sy} ${corners[6].sx},${corners[6].sy}`}
                  fill={isSel ? '#bfdbfe' : '#e2e8f0'}
                  stroke={strokeColor}
                  strokeWidth={isSel ? 0.5 : 0.3}
                />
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

        {/* Plane Section Trace А—А */}
        {resolvedSection?.enabled &&
          resolvedSection.mode === 'plane' &&
          (() => {
            const pl = getEffectiveSectionPlane(resolvedSection);
            if (view === 'top' && Math.abs(pl.ny) < 0.35) {
              const pA = project({ x: pl.px - pl.nz * 1800, y: 0, z: pl.pz + pl.nx * 1800 });
              const pB = project({ x: pl.px + pl.nz * 1800, y: 0, z: pl.pz - pl.nx * 1800 });
              return (
                <g>
                  <line
                    x1={pA.sx}
                    y1={pA.sy}
                    x2={pB.sx}
                    y2={pB.sy}
                    stroke="#0284c7"
                    strokeWidth={0.55}
                    strokeDasharray="3.2 1.2 0.8 1.2"
                  />
                  <text x={pA.sx + 1} y={pA.sy - 1} fontSize={2.6} fontWeight={700} fill="#0284c7">А</text>
                  <text x={pB.sx + 1} y={pB.sy - 1} fontSize={2.6} fontWeight={700} fill="#0284c7">А</text>
                </g>
              );
            }
            return null;
          })()}

        {/* Optional Local Cutaway Indicator + Magnified Detail on Agreement (ONLY when showSectionDetail is enabled) */}
        {showLocalDetailInset && resolvedSection && view === 'front' && (() => {
          const c = project(resolvedSection.localCenter);
          const rP = Math.max(4, (resolvedSection.localDiameterMm * 0.5) * scaleFactor);
          const insetR = 16;
          const insetCx = box.x + box.w - insetR - 5;
          const insetCy = box.y + insetR + 7;
          const dScale = (insetR * 1.65) / Math.max(120, resolvedSection.localDiameterMm * 0.55);
          const clipId = `agr-det-${view}`;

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
                strokeWidth={0.38}
                strokeDasharray="1.5 1.0"
              />
              <line x1={c.sx + rP} y1={c.sy} x2={insetCx - insetR} y2={insetCy} stroke="#0f172a" strokeWidth={0.28} />
              <circle cx={insetCx} cy={insetCy} r={insetR} fill="#ffffff" stroke="#0f172a" strokeWidth={0.4} />
              <g clipPath={`url(#${clipId})`}>
                {modules.filter((m) => m.visible).flatMap((m) =>
                  getModuleStructuralBoxes(m).map((sb, idx) => {
                    const rx = insetCx + (sb.cx - resolvedSection.localCenter.x) * dScale;
                    const ry = insetCy - (sb.cy - resolvedSection.localCenter.y) * dScale;
                    const rw = Math.max(1, sb.w * dScale);
                    const rh = Math.max(1, sb.h * dScale);
                    return (
                      <rect
                        key={`agr-det-${m.id}-${idx}`}
                        x={rx - rw * 0.5}
                        y={ry - rh * 0.5}
                        width={rw}
                        height={rh}
                        fill="url(#gost-hatch)"
                        stroke="#0f172a"
                        strokeWidth={0.32}
                      />
                    );
                  }),
                )}
              </g>
              <text x={insetCx} y={insetCy - insetR - 1.2} textAnchor="middle" fontSize={2.3} fontWeight={700} fill="#0f172a">
                А (увел.)
              </text>
            </g>
          );
        })()}

        {/* 3D Scene Custom Dimensions projected onto Agreement Views */}
        {config.showCustomDims &&
          customDimensions.map((d) => {
            const p1 = project(d.p1);
            const p2 = project(d.p2);
            const lenMm = Math.round(Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z));
            return (
              <GostLinearDimSvg
                key={`cdim-${view}-${d.id}`}
                x1={p1.sx}
                y1={p1.sy}
                x2={p2.sx}
                y2={p2.sy}
                text={`${lenMm}`}
                color="#c2410c"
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
    const order = ['__overview__', ...assemblyData.moduleSpecs.map((s) => s.module.id)];
    const curIdx = Math.max(0, order.indexOf(assemblyModuleId));
    const nextIdx = (curIdx + delta + order.length) % order.length;
    setAssemblyModuleId(order[nextIdx]);
    setCustomLocalFocus(null);
  };

  const roomLabelText = (room.name || projectName || 'Кухня').trim();
  const orderNumberText = config.stamp.orderNumber || orderName || 'Договор №001';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/60">
      {/* Top Document Tabs & Export Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 text-xs">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-slate-900">Чертежи (ГОСТ)</span>
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {DOC_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onChangeDocType(t.id);
                  setDimPoints([]);
                  setPendingCallout(null);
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
            {config.paperFormat} · {config.orientation === 'landscape' ? 'Альбомная' : 'Книжная'} · {scaleLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {docType === 'assembly' && (
            <button
              type="button"
              onClick={handlePrintAllAssembly}
              className="flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Печать альбома ({assemblyData.moduleSpecs.length + 1} л.)</span>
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
            onClick={onClose}
            className="ml-1 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* GOST Interactive Drafting Tools Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {TOOL_BUTTONS.map((btn) => {
            const active = activeTool === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                title={btn.label}
                onClick={() => {
                  setActiveTool(btn.id);
                  setDimPoints([]);
                  setCalloutDrag(null);
                  setPendingCallout(null);
                }}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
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
              {(activeDimKind === 'linear' ||
                activeDimKind === 'chain' ||
                activeDimKind === 'baseline') && (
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
              {(activeDimKind === 'chain' || activeDimKind === 'baseline') &&
                dimPoints.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => commitDimPoints(dimPoints)}
                    className="ml-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    Завершить ({dimPoints.length} т.)
                  </button>
                )}
            </div>
          )}
        </div>

        {/* Assembly Sheet Selector (only on Сборочные tab) */}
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
                setCustomLocalFocus(null);
              }}
              className="max-w-60 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800"
            >
              <option value="__overview__">Общая схема (номера корпусов 1..{assemblyData.moduleSpecs.length})</option>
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

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Settings Dock (Independent per Tab!) */}
        <aside className="cad-scroll w-72 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-3.5 text-xs flex flex-col gap-3.5">
          {/* Paper & Scale */}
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

          {/* Agreement-only View Layout & Notes */}
          {docType === 'agreement' && (
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-slate-800">Компоновка видов</span>
                <button
                  type="button"
                  onClick={() =>
                    updateConfig({
                      ...config,
                      viewOffsets: {
                        top: { dx: 0, dy: 0 },
                        front: { dx: 0, dy: 0 },
                        right: { dx: 0, dy: 0 },
                        iso: { dx: 0, dy: 0 },
                      },
                    })
                  }
                  className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Сброс</span>
                </button>
              </div>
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
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                <Move className="h-3 w-3" />
                <span>Заголовок вида можно перетащить</span>
              </p>

              <label className="mt-2.5 flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-600">
                  Описание материалов (внизу листа)
                </span>
                <textarea
                  rows={3}
                  value={config.agreementNotes}
                  onChange={(e) => updateConfig({ ...config, agreementNotes: e.target.value })}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
                />
              </label>
            </div>
          )}

          {/* Section / Cutaway & Detail Inset Settings */}
          <div className="border-t border-slate-100 pt-3 flex flex-col gap-1.5">
            <div className="font-semibold text-slate-800">Разрезы и выносной элемент А</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.showSectionDetail}
                onChange={(e) =>
                  updateConfig({ ...config, showSectionDetail: e.target.checked })
                }
                className="rounded border-slate-300 text-sky-600"
              />
              <span>
                {docType === 'assembly'
                  ? 'Выносить узел разреза А (М 2:1 / 5:1)'
                  : 'Показывать выносной круг разреза'}
              </span>
            </label>
            {config.showSectionDetail && docType === 'assembly' && (
              <div className="flex items-center justify-between gap-2 pl-5">
                <span className="text-[11px] text-slate-500">Масштаб узла А:</span>
                <select
                  value={config.detailScaleMode}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      detailScaleMode: e.target.value as DrawingConfig['detailScaleMode'],
                    })
                  }
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-num text-[11px]"
                >
                  <option value="auto">Авто</option>
                  <option value="2:1">2:1</option>
                  <option value="5:1">5:1</option>
                  <option value="10:1">10:1</option>
                </select>
              </div>
            )}

            <label className="flex items-center gap-2 cursor-pointer mt-1">
              <input
                type="radio"
                name="drawing-section"
                checked={selectedSectionId === null}
                onChange={() => onSelectSectionId(null)}
                className="text-sky-600"
              />
              <span>Без активного 3D-разреза</span>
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
                      #{idx + 1}: {Math.round(Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z))} мм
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

          {/* Stamp & Table Placement */}
          <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
            <div className="font-semibold text-slate-800">Штамп (ГОСТ 2.104)</div>
            {docType === 'agreement' && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-slate-500">Спецификация на листе</span>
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
                <option value="bottom-right">В правом нижнем углу</option>
                <option value="bottom-full">На всю ширину снизу</option>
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
        </aside>

        {/* Center Interactive Drawing Canvas */}
        <div className="relative flex flex-1 items-center justify-center overflow-auto bg-slate-200 p-5">
          <div
            className={`drawing-print-sheet relative bg-white shadow-xl border border-slate-300 ${
              printAlbumMode ? 'print:hidden' : ''
            }`}
            style={{
              aspectRatio: `${sheetSize.w} / ${sheetSize.h}`,
              width: config.orientation === 'landscape' ? 'min(96%, 1120px)' : 'min(82%, 720px)',
              maxHeight: '95%',
            }}
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${sheetSize.w} ${sheetSize.h}`}
              className="h-full w-full select-none"
              style={{
                cursor:
                  isDimTool || activeTool === 'callout'
                    ? 'crosshair'
                    : 'default',
              }}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerLeave={() => {
                setDraggingView(null);
                setDraggingNoteId(null);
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
                  <line x1="0" y1="0" x2="0" y2="2.1" stroke="#0f172a" strokeWidth="0.36" />
                </pattern>
              </defs>

              <rect x={0} y={0} width={sheetSize.w} height={sheetSize.h} fill="#ffffff" />

              {/* GOST 2.104 Outer Frame + Left Inventory Strip + Rotated Top-Left Room Label */}
              <GostBorderAndRotatedHeader
                frameX={layout.frameX}
                frameY={layout.frameY}
                frameW={layout.frameW}
                frameH={layout.frameH}
                roomLabel={docType === 'agreement' ? roomLabelText : undefined}
              />

              {/* Document Type Content */}
              {docType === 'agreement' && (
                <>
                  {config.enabledViews.map((v) => renderAgreementView(v))}

                  {/* Agreement Bottom-Left Notes Box (like PDF Page 1) */}
                  {config.agreementNotes.trim().length > 0 && (
                    <g>
                      <foreignObject
                        x={layout.frameX + 6}
                        y={layout.frameY + layout.frameH - 34}
                        width={Math.max(60, layout.stampRect.x - layout.frameX - 12)}
                        height={30}
                      >
                        <div
                          style={{
                            fontFamily: 'serif',
                            fontStyle: 'italic',
                            fontSize: '3.1px',
                            lineHeight: 1.35,
                            color: '#1e3a8a',
                          }}
                        >
                          {config.agreementNotes}
                        </div>
                      </foreignObject>
                    </g>
                  )}

                  {/* Optional Spec Table on Agreement Sheet */}
                  {config.specPosition !== 'hidden' && layout.specRect.w > 0 && (
                    <g>
                      <rect
                        x={layout.specRect.x}
                        y={layout.specRect.y}
                        width={layout.specRect.w}
                        height={layout.specRect.h}
                        fill="#ffffff"
                        stroke="#0f172a"
                        strokeWidth={0.4}
                      />
                      <text
                        x={layout.specRect.x + layout.specRect.w * 0.5}
                        y={layout.specRect.y + 4.8}
                        textAnchor="middle"
                        fontSize={2.6}
                        fontWeight={700}
                        fill="#0f172a"
                      >
                        МОДУЛИ ПРОЕКТА
                      </text>
                      {modules.slice(0, 16).map((m, idx) => {
                        const rowY = layout.specRect.y + 8 + idx * 5;
                        if (rowY + 5 > layout.specRect.y + layout.specRect.h - 5) return null;
                        return (
                          <g key={`agr-sp-${m.id}`}>
                            <line
                              x1={layout.specRect.x}
                              y1={rowY}
                              x2={layout.specRect.x + layout.specRect.w}
                              y2={rowY}
                              stroke="#cbd5e1"
                              strokeWidth={0.2}
                            />
                            <text x={layout.specRect.x + 2} y={rowY + 3.5} fontSize={2.0} fill="#0f172a">
                              {idx + 1}. {m.name.slice(0, config.specPosition === 'right' ? 22 : 42)}
                            </text>
                            <text
                              x={layout.specRect.x + layout.specRect.w - 2}
                              y={rowY + 3.5}
                              textAnchor="end"
                              fontSize={1.95}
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
                        fontSize={2.2}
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
                  resolvedSection={resolvedSection}
                  customLocalFocus={customLocalFocus}
                  onSelectLocalFocus={setCustomLocalFocus}
                  hitBoxesRef={partHitBoxesRef}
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
                />
              )}

              {/* GOST Form 1 Stamp on Agreement & Specification */}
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

              {/* User GOST Dimensions (all 5 kinds) */}
              {currentDocDims.map((dim) => (
                <GostUserDimensionSvg
                  key={dim.id}
                  dim={dim}
                  paperPerRealMm={scaleFactor}
                  onDelete={() => onDeleteDrawingDimension(dim.id)}
                />
              ))}

              {/* User Leader Callouts (Выноски) */}
              {currentDocCallouts.map((c) => (
                <GostCalloutSvg
                  key={c.id}
                  callout={c}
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
                      strokeWidth={0.25}
                    />
                    <text x={2} y={-0.2} fontSize={2.3} fill="#713f12" fontWeight={500}>
                      {n.text}
                    </text>
                  </g>
                );
              })}

              {/* Live GOST Dimension Rubber-Band Preview */}
              {isDimTool && dimHover && (
                <circle cx={dimHover.sx} cy={dimHover.sy} r={1.1} fill="#ea580c" fillOpacity={0.85} />
              )}
              {isDimTool && dimPoints.length > 0 && (
                <g>
                  {dimPoints.map((pt, i) => (
                    <circle key={i} cx={pt.sx} cy={pt.sy} r={1.2} fill="#2563eb" />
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
                          activeDimKind === 'linear' ||
                          activeDimKind === 'chain' ||
                          activeDimKind === 'baseline'
                            ? dimOffsetMm
                            : 0,
                        axisLock: dimAxisLock,
                      }}
                      paperPerRealMm={scaleFactor}
                      color="#ea580c"
                    />
                  )}
                </g>
              )}

              {/* Live Callout Drag Preview */}
              {calloutDrag && (
                <g>
                  <line
                    x1={calloutDrag.anchorX}
                    y1={calloutDrag.anchorY}
                    x2={calloutDrag.shelfX}
                    y2={calloutDrag.shelfY}
                    stroke="#059669"
                    strokeWidth={0.35}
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
                    strokeWidth={0.35}
                  />
                  <circle cx={calloutDrag.anchorX} cy={calloutDrag.anchorY} r={0.7} fill="#059669" />
                </g>
              )}
            </svg>

            {/* Tool Instruction Banner */}
            {(isDimTool || activeTool === 'callout') && (
              <div className="pointer-events-none absolute left-1/2 top-2.5 -translate-x-1/2 rounded-md border border-blue-200 bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-800 shadow-sm">
                {activeTool === 'callout'
                  ? 'Зажмите ЛКМ на панели, протяните до полки и отпустите — выберите подпись'
                  : activeDimKind === 'chain' || activeDimKind === 'baseline'
                    ? dimPoints.length === 0
                      ? 'Кликните базовую (первую) точку размерной цепи'
                      : `Точек: ${dimPoints.length}. Кликайте дальше, ПКМ или «Завершить» чтобы зафиксировать`
                    : activeDimKind === 'radial' || activeDimKind === 'diameter'
                      ? dimPoints.length === 0
                        ? 'Кликните центр окружности/узла'
                        : 'Кликните точку на радиусе/контуре'
                      : dimPoints.length === 0
                        ? 'Кликните первую точку размера'
                        : 'Кликните вторую точку размера'}
              </div>
            )}
          </div>

          {/* Interactive Callout Shelf Popover (appears upon LMB release) */}
          {pendingCallout && (
            <div
              className="fixed z-50 w-64 rounded-xl border border-emerald-200 bg-white p-2.5 text-xs shadow-2xl"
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
                      commitCalloutChoice(
                        'position',
                        pendingCallout.partPosition || '1',
                      )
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
                    title="Отобразить номер в кружке как на общем сборочном чертеже"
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

          {/* Floating Inline Module Editor (when user clicks a module on Agreement) */}
          {selectedMod && docType === 'agreement' && (
            <div className="absolute bottom-4 left-4 z-20 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                <span className="font-bold text-slate-900 truncate">Редактирование на чертеже</span>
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
            </div>
          )}
        </div>
      </div>

      {/* Hidden Multi-Page Assembly Album for Print-All */}
      {printAlbumMode && docType === 'assembly' && (
        <div className="drawing-print-album hidden print:block">
          {['__overview__', ...assemblyData.moduleSpecs.map((s) => s.module.id)].map((sheetModId, idx) => (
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
                    <line x1="0" y1="0" x2="0" y2="2.1" stroke="#0f172a" strokeWidth="0.36" />
                  </pattern>
                </defs>
                <rect x={0} y={0} width={sheetSize.w} height={sheetSize.h} fill="#ffffff" />
                <GostBorderAndRotatedHeader
                  frameX={layout.frameX}
                  frameY={layout.frameY}
                  frameW={layout.frameW}
                  frameH={layout.frameH}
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
                  resolvedSection={resolvedSection}
                  hitBoxesRef={{ current: [] }}
                  clipIdSuffix={`alb-${idx}`}
                />
              </svg>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
