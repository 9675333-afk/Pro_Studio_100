import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomBar } from './components/BottomBar';
import { CostModal } from './components/CostModal';
import { DrawingSheetModal } from './components/DrawingSheetModal';
import { FacadeShowroomModal } from './components/FacadeShowroomModal';
import { LeftSidebar } from './components/LeftSidebar';
import { ModuleCardModal } from './components/ModuleCardModal';
import { MoveDialog } from './components/MoveDialog';
import { RightSidebar } from './components/RightSidebar';
import { RoomModal } from './components/RoomModal';
import { SceneViewport, SceneViewportHandle } from './components/SceneViewport';
import { TopToolbar } from './components/TopToolbar';
import { VisualizationSettingsModal } from './components/VisualizationSettingsModal';
import { ROOM_FEATURE_MAP, TEMPLATE_MAP } from './data/catalog';
import { FACADE_PROFILE_MAP } from './data/facadeProfiles';
import { MATERIAL_MAP, createDefaultPriceConfig } from './data/materials';
import { PROJECT_PRESETS } from './data/presets';
import {
  CameraViewMode,
  CustomDimension,
  DimToolMode,
  DrawingCallout,
  DrawingConfig,
  DrawingConfigsByDoc,
  DrawingDimension,
  DrawingDocType,
  DrawingLineSettings,
  FrontStyle,
  GridStepMm,
  ModuleTemplate,
  PriceConfig,
  ProjectData,
  RenderMode,
  RoomConfig,
  RoomFeature,
  SavedSection,
  SceneModule,
  SceneVisualizationSettings,
  SectionConfig,
  SheetNodeState,
} from './types/furniture';
import { calculateBOM, exportBOMtoCSV } from './utils/costCalculator';
import { mergeLineSettings } from './utils/drawingDefaults';
import { getRoomBounds, snapToNearestWall } from './utils/roomGeometry';
import {
  DEFAULT_VISUALIZATION_SETTINGS,
  mergeVisualizationSettings,
} from './utils/sceneLighting';
import { createDefaultSectionConfig } from './utils/sectionMath';
import {
  computeCoupledNeighborResize,
  findAllCollidingIds,
  getEffectiveFootprint,
  snapPosition,
} from './utils/snapEngine';
import { playToolExitClick } from './utils/soundFx';

const AUTOSAVE_KEY = 'pro100_web_autosave_v1';
const RECENT_ORDERS_KEY = 'pro100_web_recent_orders_v1';
const LAST_RENDER_MODE_KEY = 'pro100_last_render_mode_v1';

const VALID_RENDER_MODES: RenderMode[] = [
  'wireframe',
  'sketch',
  'hidden-line',
  'color',
  'color-contours',
  'textured',
  'translucent',
  'realistic',
];

function loadSavedRenderMode(): RenderMode {
  try {
    const raw = localStorage.getItem(LAST_RENDER_MODE_KEY) as RenderMode | null;
    if (raw && VALID_RENDER_MODES.includes(raw)) {
      return raw === 'hidden-line' ? 'sketch' : raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'textured';
}

function loadRecentOrders(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 5);
  } catch {
    return [];
  }
}

function saveRecentOrders(list: string[]) {
  try {
    localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(list.slice(0, 5)));
  } catch {
    // ignore quota errors
  }
}

function sanitizeLoadedSection(sec: SectionConfig | undefined, room: RoomConfig): SectionConfig | undefined {
  if (!sec || typeof sec.enabled !== 'boolean') return undefined;
  const ny = sec.planeNormal?.y ?? 0;
  // Reset accidental oblique diagonal planeNormal saved by earlier builds back to clean cardinal axis
  const isTilted = Math.abs(ny) > 0.015 && Math.abs(ny) < 0.985;
  const fallback = createDefaultSectionConfig(room);
  return {
    ...fallback,
    ...sec,
    planeNormal: isTilted
      ? { x: 0, y: 0, z: -1 }
      : sec.planeNormal ?? fallback.planeNormal,
    planePoint: sec.planePoint ?? fallback.planePoint,
    localCenter: sec.localCenter ?? fallback.localCenter,
    pickPlaneActive: false,
    pickCenterActive: false,
  };
}

interface HistorySnapshot {
  room: RoomConfig;
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
}

function createDefaultDrawingConfig(
  docType: DrawingDocType,
  projectName: string,
  orderName = '',
  roomName = '',
): DrawingConfig {
  const baseStamp = {
    title: roomName || projectName || 'Кухня',
    orderNumber: orderName || 'Договор №001',
    docSubtitle:
      docType === 'agreement'
        ? 'Эскиз на согласование'
        : docType === 'assembly'
          ? 'Сборочный чертёж'
          : 'Спецификация материалов',
    author: 'Конструктор',
    checker: 'Тех. контроль',
    normControl: '',
    approver: '',
    company: 'Мебельное ателье',
    sheetNumber: '1',
    sheetsTotal: docType === 'agreement' ? '1' : '1',
  };

  if (docType === 'assembly') {
    return {
      paperFormat: 'A4',
      orientation: 'landscape',
      scaleMode: 'auto',
      enabledViews: ['iso', 'front'],
      axonDisplayMode: 'hidden-thin',
      calloutBoxPadMm: 11,
      showCalloutBounds: false,
      specPosition: 'bottom',
      stampPosition: 'bottom-right',
      showModuleDims: true,
      showOverallDims: true,
      showCustomDims: true,
      showPositionNumbers: true,
      showGrid: false,
      showSectionDetail: true,
      detailScaleMode: 'auto',
      agreementNotes: '',
      viewOffsets: {
        top: { dx: 0, dy: 0 },
        front: { dx: 0, dy: 0 },
        right: { dx: 0, dy: 0 },
        iso: { dx: 0, dy: 0 },
      },
      annotations: [],
      stamp: baseStamp,
    };
  }

  if (docType === 'specification') {
    return {
      paperFormat: 'A4',
      orientation: 'portrait',
      scaleMode: 'auto',
      enabledViews: ['top'],
      axonDisplayMode: 'hidden-thin',
      calloutBoxPadMm: 11,
      showCalloutBounds: false,
      specPosition: 'bottom',
      stampPosition: 'bottom-right',
      showModuleDims: false,
      showOverallDims: false,
      showCustomDims: false,
      showPositionNumbers: true,
      showGrid: false,
      showSectionDetail: false,
      detailScaleMode: 'auto',
      agreementNotes: '',
      viewOffsets: {
        top: { dx: 0, dy: 0 },
        front: { dx: 0, dy: 0 },
        right: { dx: 0, dy: 0 },
        iso: { dx: 0, dy: 0 },
      },
      annotations: [],
      stamp: baseStamp,
    };
  }

  // agreement
  return {
    paperFormat: 'A3',
    orientation: 'landscape',
    scaleMode: 'auto',
    enabledViews: ['top', 'front', 'right', 'iso'],
    axonDisplayMode: 'hidden-thin',
    calloutBoxPadMm: 11,
    showCalloutBounds: false,
    specPosition: 'hidden',
    stampPosition: 'bottom-right',
    showModuleDims: true,
    showOverallDims: true,
    showCustomDims: true,
    showPositionNumbers: true,
    showGrid: true,
    showSectionDetail: false,
    detailScaleMode: 'auto',
    agreementNotes:
      'Корпус — ЛДСП 16 мм влагостойкая. Кромка ПВХ 2 мм по передним торцам, 0,5 мм по остальным открытым. Фасады — МДФ 18 мм.',
    viewOffsets: {
      top: { dx: 0, dy: 0 },
      front: { dx: 0, dy: 0 },
      right: { dx: 0, dy: 0 },
      iso: { dx: 0, dy: 0 },
    },
    annotations: [],
    stamp: baseStamp,
  };
}

function createDefaultDrawingConfigs(
  projectName: string,
  orderName = '',
  roomName = '',
): DrawingConfigsByDoc {
  return {
    agreement: createDefaultDrawingConfig('agreement', projectName, orderName, roomName),
    assembly: createDefaultDrawingConfig('assembly', projectName, orderName, roomName),
    specification: createDefaultDrawingConfig('specification', projectName, orderName, roomName),
  };
}

function mergeDrawingConfigs(
  saved: Partial<DrawingConfigsByDoc> | undefined,
  projectName: string,
  orderName = '',
  roomName = '',
): DrawingConfigsByDoc {
  const defaults = createDefaultDrawingConfigs(projectName, orderName, roomName);
  if (!saved) return defaults;
  return {
    agreement: saved.agreement
      ? {
          ...defaults.agreement,
          ...saved.agreement,
          viewOffsets: { ...defaults.agreement.viewOffsets, ...(saved.agreement.viewOffsets ?? {}) },
          stamp: { ...defaults.agreement.stamp, ...(saved.agreement.stamp ?? {}) },
        }
      : defaults.agreement,
    assembly: saved.assembly
      ? {
          ...defaults.assembly,
          ...saved.assembly,
          viewOffsets: { ...defaults.assembly.viewOffsets, ...(saved.assembly.viewOffsets ?? {}) },
          stamp: { ...defaults.assembly.stamp, ...(saved.assembly.stamp ?? {}) },
        }
      : defaults.assembly,
    specification: saved.specification
      ? {
          ...defaults.specification,
          ...saved.specification,
          viewOffsets: { ...defaults.specification.viewOffsets, ...(saved.specification.viewOffsets ?? {}) },
          stamp: { ...defaults.specification.stamp, ...(saved.specification.stamp ?? {}) },
        }
      : defaults.specification,
  };
}

function createInitialProject(): ProjectData {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProjectData;
      if (
        parsed &&
        Array.isArray(parsed.modules) &&
        parsed.room &&
        Number.isFinite(parsed.room.width) &&
        Number.isFinite(parsed.room.depth) &&
        Number.isFinite(parsed.room.height)
      ) {
        const validPoly =
          Array.isArray(parsed.room.polygon) &&
          parsed.room.polygon.length >= 3 &&
          parsed.room.polygon.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z))
            ? parsed.room.polygon
            : undefined;
        const roomObj: RoomConfig = {
          name: typeof parsed.room.name === 'string' ? parsed.room.name : undefined,
          width: Math.max(1000, parsed.room.width),
          depth: Math.max(1000, parsed.room.depth),
          height: Math.max(1800, parsed.room.height),
          polygon: validPoly,
        };
        const defaultPrices = createDefaultPriceConfig();
        return {
          name: parsed.name || 'Проект кухни',
          orderName: typeof parsed.orderName === 'string' ? parsed.orderName : '',
          room: roomObj,
          modules: parsed.modules.filter((m) => m && m.id && Number.isFinite(m.w) && Number.isFinite(m.h) && Number.isFinite(m.d)),
          roomFeatures: Array.isArray(parsed.roomFeatures)
            ? parsed.roomFeatures.filter((f) => f && f.id && Number.isFinite(f.w))
            : [],
          customDimensions: Array.isArray(parsed.customDimensions)
            ? parsed.customDimensions.filter((d) => d && d.id && d.p1 && d.p2)
            : [],
          drawingDimensions: Array.isArray(parsed.drawingDimensions)
            ? parsed.drawingDimensions.filter((d) => d && d.id && Array.isArray(d.points))
            : [],
          drawingCallouts: Array.isArray(parsed.drawingCallouts)
            ? parsed.drawingCallouts.filter((c) => c && c.id && typeof c.text === 'string')
            : [],
          drawingConfigs: parsed.drawingConfigs,
          drawingLineSettings: mergeLineSettings(parsed.drawingLineSettings),
          sheetNodeStates:
            parsed.sheetNodeStates && typeof parsed.sheetNodeStates === 'object'
              ? parsed.sheetNodeStates
              : {},
          deletedSheetKeys: Array.isArray(parsed.deletedSheetKeys)
            ? parsed.deletedSheetKeys.filter((k): k is string => typeof k === 'string')
            : [],
          savedSections: Array.isArray(parsed.savedSections)
            ? parsed.savedSections.filter((s) => s && s.id && s.section)
            : [],
          activeSection: sanitizeLoadedSection(parsed.activeSection, roomObj),
          visualizationSettings: mergeVisualizationSettings(parsed.visualizationSettings),
          priceConfig: parsed.priceConfig
            ? {
                ...defaultPrices,
                ...parsed.priceConfig,
                materialPrices: {
                  ...defaultPrices.materialPrices,
                  ...(parsed.priceConfig.materialPrices ?? {}),
                },
              }
            : defaultPrices,
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  const preset = PROJECT_PRESETS[0];
  return {
    name: preset.name,
    room: { ...preset.room },
    modules: preset.modules.map((m) => ({ ...m })),
    roomFeatures: [],
    customDimensions: [],
    drawingDimensions: [],
    drawingCallouts: [],
    visualizationSettings: { ...DEFAULT_VISUALIZATION_SETTINGS },
    priceConfig: createDefaultPriceConfig(),
  };
}

function makeUniqueId(prefix = 'mod'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const initial = useMemo(() => createInitialProject(), []);

  const [projectName, setProjectName] = useState(initial.name);
  const [orderName, setOrderName] = useState(initial.orderName ?? '');
  const [recentOrders, setRecentOrders] = useState<string[]>(() => loadRecentOrders());
  const [room, setRoom] = useState<RoomConfig>(initial.room);
  const [modules, setModules] = useState<SceneModule[]>(initial.modules);
  const [roomFeatures, setRoomFeatures] = useState<RoomFeature[]>(initial.roomFeatures ?? []);
  const [customDimensions, setCustomDimensions] = useState<CustomDimension[]>(
    initial.customDimensions ?? [],
  );
  const [priceConfig, setPriceConfig] = useState<PriceConfig>(initial.priceConfig);

  const [selectedId, setSelectedId] = useState<string | null>(initial.modules[0]?.id ?? null);
  const [selectedType, setSelectedType] = useState<'module' | 'feature' | null>(
    initial.modules[0] ? 'module' : null,
  );

  const [cameraMode, setCameraMode] = useState<CameraViewMode>('perspective');
  const [renderMode, setRenderMode] = useState<RenderMode>(() => loadSavedRenderMode());
  const [gridStepMm, setGridStepMm] = useState<GridStepMm>(50);
  const [magneticSnap, setMagneticSnap] = useState(true);
  const [collisionDetection, setCollisionDetection] = useState(true);
  const [blockCollisions, setBlockCollisions] = useState(true);
  const [moduleInteraction, setModuleInteraction] = useState(false);
  const [verticalDragMode, setVerticalDragMode] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [dimensionToolActive, setDimensionToolActive] = useState(false);
  const [dimToolMode, setDimToolMode] = useState<DimToolMode>('linear');

  const [costModalOpen, setCostModalOpen] = useState(false);
  const [showroomModalOpen, setShowroomModalOpen] = useState(false);
  const [visualizationModalOpen, setVisualizationModalOpen] = useState(false);
  const [openedCardModuleId, setOpenedCardModuleId] = useState<string | null>(null);
  const [inspectedTemplate, setInspectedTemplate] = useState<ModuleTemplate | null>(null);
  const [visualizationSettings, setVisualizationSettings] = useState<SceneVisualizationSettings>(
    () => mergeVisualizationSettings(initial.visualizationSettings),
  );
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [drawingModalOpen, setDrawingModalOpen] = useState(false);
  const [drawingDocType, setDrawingDocType] = useState<DrawingDocType>('agreement');
  const [drawingConfigs, setDrawingConfigs] = useState<DrawingConfigsByDoc>(() =>
    mergeDrawingConfigs(
      initial.drawingConfigs,
      initial.name,
      initial.orderName ?? '',
      initial.room.name ?? '',
    ),
  );
  const [drawingLineSettings, setDrawingLineSettings] = useState<DrawingLineSettings>(() =>
    mergeLineSettings(initial.drawingLineSettings),
  );
  const [drawingDimensions, setDrawingDimensions] = useState<DrawingDimension[]>(
    () => initial.drawingDimensions ?? [],
  );
  const [drawingCallouts, setDrawingCallouts] = useState<DrawingCallout[]>(
    () => initial.drawingCallouts ?? [],
  );
  const [sheetNodeStates, setSheetNodeStates] = useState<Record<string, SheetNodeState>>(
    () => initial.sheetNodeStates ?? {},
  );
  const [deletedSheetKeys, setDeletedSheetKeys] = useState<string[]>(
    () => initial.deletedSheetKeys ?? [],
  );
  const [section, setSection] = useState<SectionConfig>(
    () => initial.activeSection ?? createDefaultSectionConfig(initial.room),
  );
  const [savedSections, setSavedSections] = useState<SavedSection[]>(
    () => initial.savedSections ?? [],
  );
  const [selectedDrawingSectionId, setSelectedDrawingSectionId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Undo / Redo history
  const [history, setHistory] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);
  const lastCommittedRef = useRef<HistorySnapshot>({
    room: initial.room,
    modules: initial.modules,
    roomFeatures: initial.roomFeatures ?? [],
    customDimensions: initial.customDimensions ?? [],
  });

  const viewportRef = useRef<SceneViewportHandle | null>(null);
  const clipboardRef = useRef<SceneModule | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Autosave to localStorage
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const data: ProjectData = {
          name: projectName,
          orderName,
          room,
          modules,
          roomFeatures,
          customDimensions,
          drawingDimensions,
          drawingCallouts,
          drawingConfigs,
          drawingLineSettings,
          sheetNodeStates,
          deletedSheetKeys,
          savedSections,
          activeSection: section,
          visualizationSettings,
          priceConfig,
        };
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(data));
      } catch {
        // ignore quota errors
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [
    projectName,
    orderName,
    room,
    modules,
    roomFeatures,
    customDimensions,
    drawingDimensions,
    drawingCallouts,
    drawingConfigs,
    drawingLineSettings,
    sheetNodeStates,
    deletedSheetKeys,
    savedSections,
    section,
    visualizationSettings,
    priceConfig,
  ]);

  const pushHistory = useCallback(
    (
      nextRoom: RoomConfig,
      nextModules: SceneModule[],
      nextFeatures: RoomFeature[] = roomFeatures,
      nextDims: CustomDimension[] = customDimensions,
    ) => {
      const prev = lastCommittedRef.current;
      setHistory((h) => [...h.slice(-39), prev]);
      setFuture([]);
      lastCommittedRef.current = {
        room: { ...nextRoom, polygon: nextRoom.polygon?.map((p) => ({ ...p })) },
        modules: nextModules.map((m) => ({ ...m })),
        roomFeatures: nextFeatures.map((f) => ({ ...f })),
        customDimensions: nextDims.map((d) => ({ ...d, p1: { ...d.p1 }, p2: { ...d.p2 } })),
      };
    },
    [roomFeatures, customDimensions],
  );

  const commitCurrentToHistory = useCallback(() => {
    setHistory((h) => [...h.slice(-39), lastCommittedRef.current]);
    setFuture([]);
    lastCommittedRef.current = {
      room: { ...room, polygon: room.polygon?.map((p) => ({ ...p })) },
      modules: modules.map((m) => ({ ...m })),
      roomFeatures: roomFeatures.map((f) => ({ ...f })),
      customDimensions: customDimensions.map((d) => ({ ...d, p1: { ...d.p1 }, p2: { ...d.p2 } })),
    };
  }, [room, modules, roomFeatures, customDimensions]);

  const handleUndo = useCallback(() => {
    setHistory((prevHist) => {
      if (prevHist.length === 0) return prevHist;
      const target = prevHist[prevHist.length - 1];
      setFuture((f) => [lastCommittedRef.current, ...f]);
      lastCommittedRef.current = target;
      setRoom(target.room);
      setModules(target.modules);
      setRoomFeatures(target.roomFeatures);
      setCustomDimensions(target.customDimensions);
      return prevHist.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((prevFut) => {
      if (prevFut.length === 0) return prevFut;
      const target = prevFut[0];
      setHistory((h) => [...h, lastCommittedRef.current]);
      lastCommittedRef.current = target;
      setRoom(target.room);
      setModules(target.modules);
      setRoomFeatures(target.roomFeatures);
      setCustomDimensions(target.customDimensions);
      return prevFut.slice(1);
    });
  }, []);

  const handleSelectEntity = useCallback((id: string | null, type: 'module' | 'feature' | null) => {
    setSelectedId(id);
    setSelectedType(type);
  }, []);

  const selectedModule = useMemo(
    () => (selectedType === 'module' ? modules.find((m) => m.id === selectedId) ?? null : null),
    [modules, selectedId, selectedType],
  );

  const selectedFeature = useMemo(
    () =>
      selectedType === 'feature' ? roomFeatures.find((f) => f.id === selectedId) ?? null : null,
    [roomFeatures, selectedId, selectedType],
  );

  const selectedEntity = selectedModule ?? selectedFeature;

  const openedCardModule = useMemo(
    () => (openedCardModuleId ? modules.find((m) => m.id === openedCardModuleId) ?? null : null),
    [modules, openedCardModuleId],
  );

  const handleOpenModuleCard = useCallback((moduleId: string) => {
    setSelectedId(moduleId);
    setSelectedType('module');
    setInspectedTemplate(null);
    setOpenedCardModuleId(moduleId);
  }, []);

  const collidingIds = useMemo(
    () => (collisionDetection ? findAllCollidingIds(modules) : new Set<string>()),
    [modules, collisionDetection],
  );

  const bom = useMemo(() => calculateBOM(modules, priceConfig), [modules, priceConfig]);

  const getCameraSectionNormal = useCallback((mode: CameraViewMode) => {
    switch (mode) {
      case 'top':
        return { x: 0, y: -1, z: 0 };
      case 'front':
        return { x: 0, y: 0, z: -1 };
      case 'back':
        return { x: 0, y: 0, z: 1 };
      case 'right':
        return { x: -1, y: 0, z: 0 };
      case 'left':
        return { x: 1, y: 0, z: 0 };
      case 'axonometry':
      case 'perspective':
      default:
        return viewportRef.current?.getCardinalViewNormal() ?? { x: 0, y: 0, z: -1 };
    }
  }, []);

  const handleUpdateSection = useCallback((patch: Partial<SectionConfig>) => {
    setSection((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSetSectionPlaneAxis = useCallback(
    (axis: 'front' | 'profile' | 'plan') => {
      const b = getRoomBounds(room);
      const normal =
        axis === 'plan'
          ? { x: 0, y: -1, z: 0 }
          : axis === 'profile'
            ? { x: -1, y: 0, z: 0 }
            : { x: 0, y: 0, z: -1 };
      setSection((prev) => ({
        ...prev,
        planeNormal: normal,
        planePoint: {
          x: Math.round((b.minX + b.maxX) * 0.5),
          y: Math.round(room.height * 0.5),
          z: Math.round((b.minZ + b.maxZ) * 0.5),
        },
        planeOffsetMm: 0,
        pickPlaneActive: false,
      }));
    },
    [room],
  );

  const handleAlignSectionToCamera = useCallback(
    (targetMode: CameraViewMode = cameraMode) => {
      const b = getRoomBounds(room);
      const normal = getCameraSectionNormal(targetMode);
      setSection((prev) => ({
        ...prev,
        planeNormal: normal,
        planePoint: {
          x: Math.round((b.minX + b.maxX) * 0.5),
          y: Math.round(room.height * 0.5),
          z: Math.round((b.minZ + b.maxZ) * 0.5),
        },
        planeOffsetMm: 0,
        pickPlaneActive: false,
      }));
    },
    [cameraMode, room, getCameraSectionNormal],
  );

  const handleToggleSectionEnabled = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        setSection((prev) => ({
          ...prev,
          enabled: false,
          pickPlaneActive: false,
          pickCenterActive: false,
        }));
        return;
      }
      const b = getRoomBounds(room);
      const normal = getCameraSectionNormal(cameraMode);
      setSection((prev) => ({
        ...prev,
        enabled: true,
        planeNormal: normal,
        planePoint: {
          x: Math.round((b.minX + b.maxX) * 0.5),
          y: Math.round(room.height * 0.5),
          z: Math.round((b.minZ + b.maxZ) * 0.5),
        },
        planeOffsetMm: 0,
        pickPlaneActive: false,
        pickCenterActive: prev.mode === 'local',
      }));
    },
    [cameraMode, room, getCameraSectionNormal],
  );

  const handleChangeCameraMode = useCallback(
    (mode: CameraViewMode) => {
      setCameraMode(mode);
      if (
        section.enabled &&
        section.mode === 'plane' &&
        mode !== 'perspective' &&
        mode !== 'axonometry'
      ) {
        handleAlignSectionToCamera(mode);
      }
    },
    [section.enabled, section.mode, handleAlignSectionToCamera],
  );

  const handleCaptureSectionSnapshot = useCallback(() => {
    const index = savedSections.length + 1;
    const shapeLabel =
      section.localShape === 'sphere'
        ? 'Сфера'
        : section.localShape === 'box'
          ? 'Куб'
          : 'Цилиндр';
    const name =
      section.mode === 'plane'
        ? `Разрез ${index} (Плоскость)`
        : `Сечение ${index} (${shapeLabel} Ø${section.localDiameterMm})`;
    const snap: SavedSection = {
      id: makeUniqueId('sec'),
      name,
      createdAt: new Date().toISOString(),
      section: {
        ...section,
        enabled: true,
        pickPlaneActive: false,
        pickCenterActive: false,
        planeNormal: { ...section.planeNormal },
        planePoint: { ...section.planePoint },
        localCenter: { ...section.localCenter },
      },
    };
    setSavedSections((prev) => [...prev, snap]);
    setSelectedDrawingSectionId(snap.id);
    notify(`«${name}» сохранён — автоматически подтянется в Чертежи`);
  }, [savedSections.length, section, notify]);

  const handleDeleteSavedSection = useCallback(
    (id: string) => {
      setSavedSections((prev) => prev.filter((s) => s.id !== id));
      setSelectedDrawingSectionId((prev) => (prev === id ? null : prev));
    },
    [],
  );

  const handleOpenDrawingModal = useCallback(() => {
    if (section.enabled) {
      setSelectedDrawingSectionId('__active__');
    } else if (savedSections.length > 0) {
      setSelectedDrawingSectionId((prev) => {
        if (prev && savedSections.some((s) => s.id === prev)) return prev;
        return savedSections[savedSections.length - 1].id;
      });
    } else {
      setSelectedDrawingSectionId(null);
    }
    setDrawingModalOpen(true);
  }, [section.enabled, savedSections]);

  // Add module from template at specified or auto-snapped position
  const addModuleFromTemplate = useCallback(
    (
      templateId: string,
      dropX?: number,
      dropY?: number,
      dropZ?: number,
      overrides?: Partial<Omit<SceneModule, 'id' | 'templateId'>>,
    ) => {
      const tpl = TEMPLATE_MAP[templateId];
      if (!tpl) return;

      const effW = overrides?.w ?? tpl.defaultDims.w;
      const effH = overrides?.h ?? tpl.defaultDims.h;
      const effD = overrides?.d ?? tpl.defaultDims.d;

      const bounds = getRoomBounds(room);
      const rawX = dropX ?? Math.round((bounds.minX + bounds.maxX) / 2);
      const rawY = dropY ?? tpl.defaultY;
      const rawZ = dropZ ?? Math.round(bounds.minZ + effD / 2);

      const candidate: SceneModule = {
        id: makeUniqueId('mod'),
        templateId: tpl.id,
        name: overrides?.name ?? tpl.name,
        kind: tpl.kind,
        x: rawX,
        y: rawY,
        z: rawZ,
        w: effW,
        h: effH,
        d: effD,
        rotationY: 0,
        thickness: overrides?.thickness ?? 16,
        frontStyle: overrides?.frontStyle ?? tpl.defaultFrontStyle ?? 'profile-classic',
        frontProfileId: overrides?.frontProfileId,
        bodyMaterialId: overrides?.bodyMaterialId ?? tpl.defaultBodyMaterialId,
        frontMaterialId: overrides?.frontMaterialId ?? tpl.defaultFrontMaterialId,
        topMaterialId: overrides?.topMaterialId ?? tpl.defaultTopMaterialId,
        doorCount: overrides?.doorCount ?? tpl.doorCount,
        drawerCount: overrides?.drawerCount ?? tpl.drawerCount,
        shelfCount: overrides?.shelfCount ?? tpl.shelfCount,
        hasCountertop: overrides?.hasCountertop ?? tpl.hasCountertop,
        hasPlinth: overrides?.hasPlinth ?? tpl.hasPlinth,
        hasRod: overrides?.hasRod ?? tpl.hasRod,
        hasSink: overrides?.hasSink ?? tpl.hasSink,
        hasOven: overrides?.hasOven ?? tpl.hasOven,
        hasBacklight: overrides?.hasBacklight ?? tpl.defaultBacklight ?? false,
        notes: overrides?.notes ?? '',
        visible: true,
        locked: false,
      };

      const snapped = snapPosition(candidate, modules, room, {
        gridStepMm,
        magneticSnap,
        clampToRoom: true,
      });
      candidate.x = snapped.x;
      candidate.y = snapped.y;
      candidate.z = snapped.z;

      const nextModules = [...modules, candidate];
      setModules(nextModules);
      setSelectedId(candidate.id);
      setSelectedType('module');
      pushHistory(room, nextModules);
    },
    [modules, room, gridStepMm, magneticSnap, pushHistory],
  );

  // Add room feature (door, window, radiator, pipe, vent, outlet, column)
  const addFeatureFromTemplate = useCallback(
    (
      templateId: string,
      dropX?: number,
      dropY?: number,
      dropZ?: number,
      dropRotY?: number,
    ) => {
      const tpl = ROOM_FEATURE_MAP[templateId];
      if (!tpl) return;

      const bounds = getRoomBounds(room);
      let x = dropX ?? Math.round((bounds.minX + bounds.maxX) / 2);
      const y = dropY ?? tpl.defaultY;
      let z = dropZ ?? Math.round(bounds.minZ + tpl.defaultDims.d / 2);
      let rotationY = dropRotY ?? 0;

      if (tpl.wallSnap && dropX === undefined) {
        const wallSnap = snapToNearestWall(x, z, tpl.defaultDims.d, room, 3000);
        if (wallSnap) {
          x = wallSnap.x;
          z = wallSnap.z;
          rotationY = wallSnap.rotationY;
        }
      }

      const feat: RoomFeature = {
        id: makeUniqueId('rf'),
        templateId: tpl.id,
        kind: tpl.kind,
        name: tpl.name,
        x,
        y: Math.min(Math.max(0, y), Math.max(0, room.height - tpl.defaultDims.h)),
        z,
        w: tpl.defaultDims.w,
        h: Math.min(tpl.defaultDims.h, room.height),
        d: tpl.defaultDims.d,
        rotationY,
        wallSnap: tpl.wallSnap,
        visible: true,
        locked: false,
      };

      const nextFeatures = [...roomFeatures, feat];
      setRoomFeatures(nextFeatures);
      setSelectedId(feat.id);
      setSelectedType('feature');
      pushHistory(room, modules, nextFeatures);
      notify(`Добавлено: ${tpl.name}`);
    },
    [room, modules, roomFeatures, pushHistory, notify],
  );

  const handleMoveModuleLive = useCallback((id: string, x: number, y: number, z: number) => {
    setModules((prev) => prev.map((m) => (m.id === id ? { ...m, x, y, z } : m)));
  }, []);

  const handleMoveFeatureLive = useCallback(
    (id: string, x: number, y: number, z: number, rotationY?: number) => {
      setRoomFeatures((prev) =>
        prev.map((f) =>
          f.id === id ? { ...f, x, y, z, rotationY: rotationY ?? f.rotationY } : f,
        ),
      );
    },
    [],
  );

  const handleUpdateModule = useCallback(
    (id: string, patch: Partial<SceneModule>, commitHistory = true) => {
      const bounds = getRoomBounds(room);
      const clampMod = (m: SceneModule): SceneModule => {
        const { effW, effD } = getEffectiveFootprint(m.w, m.d, m.rotationY);
        return {
          ...m,
          x: Math.round(
            Math.max(bounds.minX + effW / 2, Math.min(bounds.maxX - effW / 2, m.x)),
          ),
          z: Math.round(
            Math.max(bounds.minZ + effD / 2, Math.min(bounds.maxZ - effD / 2, m.z)),
          ),
          y: Math.round(Math.max(0, Math.min(Math.max(0, room.height - m.h), m.y))),
        };
      };
      setModules((prev) => {
        const oldMod = prev.find((m) => m.id === id);
        if (!oldMod) return prev;
        const merged = clampMod({ ...oldMod, ...patch });
        let next: SceneModule[];
        if (moduleInteraction) {
          const coupled = computeCoupledNeighborResize(prev, id, oldMod, merged, room);
          next = coupled ? coupled.modules : prev.map((m) => (m.id === id ? merged : m));
        } else {
          next = prev.map((m) => (m.id === id ? merged : m));
        }
        if (commitHistory) pushHistory(room, next);
        return next;
      });
    },
    [room, moduleInteraction, pushHistory],
  );

  const handleSwapModules = useCallback(
    (
      idA: string,
      patchA: { x: number; y: number; z: number; rotationY: number },
      idB: string,
      patchB: { x: number; y: number; z: number; rotationY: number },
    ) => {
      const modA = modules.find((m) => m.id === idA);
      const modB = modules.find((m) => m.id === idB);
      setModules((prev) => {
        const next = prev.map((m) => {
          if (m.id === idA) return { ...m, ...patchA };
          if (m.id === idB) return { ...m, ...patchB };
          return m;
        });
        pushHistory(room, next);
        return next;
      });
      if (modA && modB) {
        notify(`Модули «${modA.name}» и «${modB.name}» поменялись местами`);
      }
    },
    [modules, room, pushHistory, notify],
  );

  const handleUpdateFeature = useCallback(
    (id: string, patch: Partial<RoomFeature>, commitHistory = true) => {
      setRoomFeatures((prev) => {
        const next = prev.map((f) => {
          if (f.id !== id) return f;
          const merged = { ...f, ...patch };
          merged.y = Math.round(Math.max(0, Math.min(Math.max(0, room.height - merged.h), merged.y)));
          return merged;
        });
        if (commitHistory) pushHistory(room, modules, next);
        return next;
      });
    },
    [room, modules, pushHistory],
  );

  const handleRotateSelected = useCallback(
    (deltaDeg: number) => {
      if (selectedModule) {
        const nextRot = (((selectedModule.rotationY + deltaDeg) % 360) + 360) % 360;
        handleUpdateModule(selectedModule.id, { rotationY: nextRot }, true);
      } else if (selectedFeature) {
        const nextRot = (((selectedFeature.rotationY + deltaDeg) % 360) + 360) % 360;
        handleUpdateFeature(selectedFeature.id, { rotationY: nextRot }, true);
      }
    },
    [selectedModule, selectedFeature, handleUpdateModule, handleUpdateFeature],
  );

  const handleDuplicateSelected = useCallback(() => {
    if (selectedModule) {
      const { effW } = getEffectiveFootprint(
        selectedModule.w,
        selectedModule.d,
        selectedModule.rotationY,
      );
      const copy: SceneModule = {
        ...selectedModule,
        id: makeUniqueId('mod'),
        x: selectedModule.x + effW,
        locked: false,
      };
      const snapped = snapPosition(copy, modules, room, {
        gridStepMm,
        magneticSnap,
        clampToRoom: true,
      });
      copy.x = snapped.x;
      copy.y = snapped.y;
      copy.z = snapped.z;
      const next = [...modules, copy];
      setModules(next);
      setSelectedId(copy.id);
      setSelectedType('module');
      pushHistory(room, next);
    } else if (selectedFeature) {
      const copy: RoomFeature = {
        ...selectedFeature,
        id: makeUniqueId('rf'),
        x: selectedFeature.x + 250,
        locked: false,
      };
      const next = [...roomFeatures, copy];
      setRoomFeatures(next);
      setSelectedId(copy.id);
      setSelectedType('feature');
      pushHistory(room, modules, next);
    }
  }, [selectedModule, selectedFeature, modules, roomFeatures, room, gridStepMm, magneticSnap, pushHistory]);

  const handleDuplicateModule = useCallback(
    (id: string) => {
      const target = modules.find((m) => m.id === id);
      if (!target) return;
      const { effW } = getEffectiveFootprint(target.w, target.d, target.rotationY);
      const copy: SceneModule = {
        ...target,
        id: makeUniqueId('mod'),
        x: target.x + effW,
        locked: false,
      };
      const snapped = snapPosition(copy, modules, room, {
        gridStepMm,
        magneticSnap,
        clampToRoom: true,
      });
      copy.x = snapped.x;
      copy.y = snapped.y;
      copy.z = snapped.z;
      const next = [...modules, copy];
      setModules(next);
      setSelectedId(copy.id);
      setSelectedType('module');
      pushHistory(room, next);
    },
    [modules, room, gridStepMm, magneticSnap, pushHistory],
  );

  const handleToggleDimensionTool = useCallback(
    (active?: boolean) => {
      setDimensionToolActive((prev) => (active === undefined ? !prev : active));
      if (active === true || (active === undefined && !dimensionToolActive)) {
        setShowDimensions(true);
      }
    },
    [dimensionToolActive],
  );

  const handleChangeRenderMode = useCallback((mode: RenderMode) => {
    setRenderMode(mode);
    try {
      localStorage.setItem(LAST_RENDER_MODE_KEY, mode);
    } catch {
      // ignore quota errors
    }
  }, []);

  const handleDeleteModule = useCallback(
    (id: string) => {
      const next = modules.filter((m) => m.id !== id);
      setModules(next);
      if (selectedId === id) {
        setSelectedId(null);
        setSelectedType(null);
      }
      pushHistory(room, next);
    },
    [modules, selectedId, room, pushHistory],
  );

  const handleDeleteFeature = useCallback(
    (id: string) => {
      const next = roomFeatures.filter((f) => f.id !== id);
      setRoomFeatures(next);
      if (selectedId === id) {
        setSelectedId(null);
        setSelectedType(null);
      }
      pushHistory(room, modules, next);
    },
    [roomFeatures, selectedId, room, modules, pushHistory],
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedType === 'module' && selectedId) {
      handleDeleteModule(selectedId);
    } else if (selectedType === 'feature' && selectedId) {
      handleDeleteFeature(selectedId);
    }
  }, [selectedType, selectedId, handleDeleteModule, handleDeleteFeature]);

  const handleAddCustomDimension = useCallback(
    (
      p1: { x: number; y: number; z: number },
      p2: { x: number; y: number; z: number },
      extra?: Partial<Omit<CustomDimension, 'id' | 'p1' | 'p2'>>,
    ) => {
      const dim: CustomDimension = {
        id: makeUniqueId('dim'),
        p1,
        p2,
        ...extra,
      };
      const nextDims = [...customDimensions, dim];
      setCustomDimensions(nextDims);
      pushHistory(room, modules, roomFeatures, nextDims);
      const len = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z));
      notify(`Размер добавлен: ${extra?.customText || `${len} мм`}`);
    },
    [customDimensions, room, modules, roomFeatures, pushHistory, notify],
  );

  const handleAddCustomDimensionsBatch = useCallback(
    (dims: Array<Omit<CustomDimension, 'id'>>) => {
      if (dims.length === 0) return [];
      const created = dims.map((d) => ({
        ...d,
        id: makeUniqueId('dim'),
      }));
      const nextDims = [...customDimensions, ...created];
      setCustomDimensions(nextDims);
      pushHistory(room, modules, roomFeatures, nextDims);
      notify(`Добавлено размеров: ${created.length}`);
      return created.map((c) => c.id);
    },
    [customDimensions, room, modules, roomFeatures, pushHistory, notify],
  );

  const handleUpdateCustomDimension = useCallback(
    (id: string, patch: Partial<CustomDimension>) => {
      setCustomDimensions((prev) =>
        prev.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      );
    },
    [],
  );

  const handleDeleteCustomDimension = useCallback(
    (id: string) => {
      const nextDims = customDimensions.filter((d) => d.id !== id);
      setCustomDimensions(nextDims);
      pushHistory(room, modules, roomFeatures, nextDims);
    },
    [customDimensions, room, modules, roomFeatures, pushHistory],
  );

  const handleUpdateDrawingDimension = useCallback(
    (id: string, patch: Partial<DrawingDimension>) => {
      setDrawingDimensions((prev) =>
        prev.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      );
    },
    [],
  );

  const handleToggleRadialMenu = useCallback(() => {
    setDrawingLineSettings((prev) => {
      const nextVal = !prev.useRadialMenu;
      notify(nextVal ? 'Круговое меню включено' : 'Круговое меню отключено');
      return { ...prev, useRadialMenu: nextVal };
    });
  }, [notify]);

  const handleMoveDialogAction = useCallback(
    (dx: number, dy: number, dz: number, duplicate: boolean) => {
      if (selectedModule) {
        if (duplicate) {
          const bounds = getRoomBounds(room);
          const copy: SceneModule = {
            ...selectedModule,
            id: makeUniqueId('mod'),
            x: selectedModule.x + dx,
            y: selectedModule.y + dy,
            z: selectedModule.z + dz,
            locked: false,
          };
          const { effW, effD } = getEffectiveFootprint(copy.w, copy.d, copy.rotationY);
          copy.x = Math.max(bounds.minX + effW / 2, Math.min(bounds.maxX - effW / 2, copy.x));
          copy.z = Math.max(bounds.minZ + effD / 2, Math.min(bounds.maxZ - effD / 2, copy.z));
          copy.y = Math.max(0, Math.min(Math.max(0, room.height - copy.h), copy.y));
          const next = [...modules, copy];
          setModules(next);
          setSelectedId(copy.id);
          setSelectedType('module');
          pushHistory(room, next);
        } else {
          handleUpdateModule(
            selectedModule.id,
            {
              x: selectedModule.x + dx,
              y: selectedModule.y + dy,
              z: selectedModule.z + dz,
            },
            true,
          );
        }
      } else if (selectedFeature) {
        if (duplicate) {
          const copy: RoomFeature = {
            ...selectedFeature,
            id: makeUniqueId('rf'),
            x: selectedFeature.x + dx,
            y: Math.max(0, Math.min(room.height - selectedFeature.h, selectedFeature.y + dy)),
            z: selectedFeature.z + dz,
            locked: false,
          };
          const next = [...roomFeatures, copy];
          setRoomFeatures(next);
          setSelectedId(copy.id);
          setSelectedType('feature');
          pushHistory(room, modules, next);
        } else {
          handleUpdateFeature(
            selectedFeature.id,
            {
              x: selectedFeature.x + dx,
              y: selectedFeature.y + dy,
              z: selectedFeature.z + dz,
            },
            true,
          );
        }
      }
    },
    [
      selectedModule,
      selectedFeature,
      modules,
      roomFeatures,
      room,
      pushHistory,
      handleUpdateModule,
      handleUpdateFeature,
    ],
  );

  const handleApplyMaterial = useCallback(
    (materialId: string, slot: 'body' | 'front' | 'top', applyToAll: boolean) => {
      const key =
        slot === 'body' ? 'bodyMaterialId' : slot === 'front' ? 'frontMaterialId' : 'topMaterialId';
      if (applyToAll || !selectedModule) {
        if (!selectedModule && !applyToAll) {
          notify('Выделите модуль или зажмите Shift для замены во всем проекте');
          return;
        }
        const next = modules.map((m) => ({ ...m, [key]: materialId }));
        setModules(next);
        pushHistory(room, next);
        notify('Материал применен ко всем модулям проекта');
      } else {
        handleUpdateModule(selectedModule.id, { [key]: materialId }, true);
      }
    },
    [selectedModule, modules, room, pushHistory, handleUpdateModule, notify],
  );

  const handleApplyMaterialAll = useCallback(
    (slot: 'body' | 'front' | 'top', materialId: string) => {
      const key =
        slot === 'body' ? 'bodyMaterialId' : slot === 'front' ? 'frontMaterialId' : 'topMaterialId';
      const next = modules.map((m) => ({ ...m, [key]: materialId }));
      setModules(next);
      pushHistory(room, next);
      notify('Материал применен ко всем модулям');
    },
    [modules, room, pushHistory, notify],
  );

  const handleApplyFrontStyleAll = useCallback(
    (style: FrontStyle) => {
      const next = modules.map((m) => ({ ...m, frontStyle: style }));
      setModules(next);
      pushHistory(room, next);
      notify(
        style === 'profile-classic'
          ? 'Фрезеровка Fiesta 22 мм применена ко всем модулям'
          : 'Гладкий фасад 18 мм применен ко всем модулям',
      );
    },
    [modules, room, pushHistory, notify],
  );

  const handleDropMaterial = useCallback(
    (
      materialId: string,
      targetModuleId: string,
      partRole: 'body' | 'front' | 'top' | 'hardware',
      shiftKey: boolean,
    ) => {
      const mat = MATERIAL_MAP[materialId];
      if (!mat) return;
      const target = modules.find((m) => m.id === targetModuleId);
      if (!target) return;

      let slot: 'body' | 'front' | 'top' = 'front';
      if (partRole === 'top' && target.hasCountertop) {
        slot = 'top';
      } else if (partRole === 'body') {
        slot = 'body';
      } else if (mat.category === 'countertop' && target.hasCountertop) {
        slot = 'top';
      } else if (target.doorCount === 0 && target.drawerCount === 0) {
        slot = 'body';
      }

      const key =
        slot === 'body' ? 'bodyMaterialId' : slot === 'front' ? 'frontMaterialId' : 'topMaterialId';

      const slotLabel = slot === 'top' ? 'столешница' : slot === 'body' ? 'корпус' : 'фасад';

      if (shiftKey) {
        const next = modules.map((m) => ({ ...m, [key]: materialId }));
        setModules(next);
        pushHistory(room, next);
        notify(`Текстура «${mat.name}» (${slotLabel}) применена ко всем модулям`);
      } else {
        handleUpdateModule(targetModuleId, { [key]: materialId }, true);
        setSelectedId(targetModuleId);
        setSelectedType('module');
        notify(`Текстура «${mat.name}» → ${target.name} (${slotLabel})`);
      }
    },
    [modules, room, pushHistory, handleUpdateModule, notify],
  );

  const handleApplyMilling = useCallback(
    (profileId: string, applyToAll: boolean, targetModuleId?: string) => {
      const targetMod = targetModuleId
        ? modules.find((m) => m.id === targetModuleId) ?? null
        : selectedModule;
      const isFlat = profileId === 'flat';
      const patch: Partial<SceneModule> = isFlat
        ? { frontStyle: 'flat' }
        : { frontStyle: 'profile-classic', frontProfileId: profileId };
      const label = isFlat
        ? 'Гладкий фасад 18 мм'
        : FACADE_PROFILE_MAP[profileId]?.name ?? 'Фрезеровка';

      if (applyToAll) {
        if (modules.length === 0) return;
        const next = modules.map((m) =>
          m.doorCount > 0 || m.drawerCount > 0 ? { ...m, ...patch } : m,
        );
        setModules(next);
        pushHistory(room, next);
        notify(`Геометрия фасада «${label}» применена ко всем модулям с фасадами`);
      } else if (targetMod) {
        if (targetMod.doorCount === 0 && targetMod.drawerCount === 0) {
          notify(`У модуля «${targetMod.name}» нет фасадов`);
          return;
        }
        handleUpdateModule(targetMod.id, patch, true);
        if (targetModuleId) {
          setSelectedId(targetMod.id);
          setSelectedType('module');
        }
        notify(`Геометрия фасада «${label}» → ${targetMod.name}`);
      } else {
        notify('Выделите модуль с фасадом или примените ко всем');
      }
    },
    [modules, selectedModule, room, pushHistory, handleUpdateModule, notify],
  );

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const p = PROJECT_PRESETS.find((x) => x.id === presetId);
      if (!p) return;
      const cloned = p.modules.map((m) => ({ ...m }));
      setProjectName(p.name);
      setRoom({ ...p.room });
      setModules(cloned);
      setRoomFeatures([]);
      setCustomDimensions([]);
      setDrawingDimensions([]);
      setDrawingCallouts([]);
      setSheetNodeStates({});
      setDeletedSheetKeys([]);
      setSavedSections([]);
      setSelectedDrawingSectionId(null);
      setSection(createDefaultSectionConfig(p.room));
      setDrawingConfigs(createDefaultDrawingConfigs(p.name, orderName, p.room.name ?? ''));
      setSelectedId(cloned[0]?.id ?? null);
      setSelectedType(cloned[0] ? 'module' : null);
      pushHistory(p.room, cloned, [], []);
      notify(`Загружен шаблон «${p.name}»`);
    },
    [orderName, pushHistory, notify],
  );

  const handleExportJson = useCallback(() => {
    const data: ProjectData = {
      name: projectName,
      orderName,
      room,
      modules,
      roomFeatures,
      customDimensions,
      drawingDimensions,
      drawingCallouts,
      drawingConfigs,
      drawingLineSettings,
      sheetNodeStates,
      deletedSheetKeys,
      savedSections,
      activeSection: section,
      visualizationSettings,
      priceConfig,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = projectName.trim().replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_') || 'pro100_project';
    a.download = `${safeName}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('Проект сохранен в JSON');
  }, [
    projectName,
    orderName,
    room,
    modules,
    roomFeatures,
    customDimensions,
    drawingDimensions,
    drawingCallouts,
    drawingConfigs,
    drawingLineSettings,
    sheetNodeStates,
    deletedSheetKeys,
    savedSections,
    section,
    visualizationSettings,
    priceConfig,
    notify,
  ]);

  const handleImportJson = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result)) as ProjectData;
          if (!parsed || !Array.isArray(parsed.modules) || !parsed.room) {
            notify('Неверный формат файла проекта');
            return;
          }
          const rf = Array.isArray(parsed.roomFeatures) ? parsed.roomFeatures : [];
          const cd = Array.isArray(parsed.customDimensions) ? parsed.customDimensions : [];
          const importedName = parsed.name || 'Импортированный проект';
          setProjectName(importedName);
          const importedOrder = typeof parsed.orderName === 'string' ? parsed.orderName.trim() : '';
          setOrderName(importedOrder);
          if (importedOrder) {
            setRecentOrders((prev) => {
              const next = [importedOrder, ...prev.filter((o) => o !== importedOrder)].slice(0, 5);
              saveRecentOrders(next);
              return next;
            });
          }
          setRoom(parsed.room);
          setModules(parsed.modules);
          setRoomFeatures(rf);
          setCustomDimensions(cd);
          setDrawingDimensions(
            Array.isArray(parsed.drawingDimensions) ? parsed.drawingDimensions : [],
          );
          setDrawingCallouts(
            Array.isArray(parsed.drawingCallouts) ? parsed.drawingCallouts : [],
          );
          setDrawingConfigs(
            mergeDrawingConfigs(
              parsed.drawingConfigs,
              importedName,
              importedOrder,
              parsed.room.name ?? '',
            ),
          );
          setDrawingLineSettings(mergeLineSettings(parsed.drawingLineSettings));
          setSheetNodeStates(
            parsed.sheetNodeStates && typeof parsed.sheetNodeStates === 'object'
              ? parsed.sheetNodeStates
              : {},
          );
          setDeletedSheetKeys(
            Array.isArray(parsed.deletedSheetKeys) ? parsed.deletedSheetKeys : [],
          );
          setSavedSections(Array.isArray(parsed.savedSections) ? parsed.savedSections : []);
          const loadedSec = sanitizeLoadedSection(parsed.activeSection, parsed.room);
          if (loadedSec) setSection(loadedSec);
          if (parsed.visualizationSettings) {
            setVisualizationSettings(mergeVisualizationSettings(parsed.visualizationSettings));
          }
          if (parsed.priceConfig) setPriceConfig(parsed.priceConfig);
          setSelectedId(parsed.modules[0]?.id ?? null);
          setSelectedType(parsed.modules[0] ? 'module' : null);
          pushHistory(parsed.room, parsed.modules, rf, cd);
          notify('Проект загружен');
        } catch {
          notify('Не удалось прочитать JSON-файл');
        }
      };
      reader.readAsText(file);
    },
    [pushHistory, notify],
  );

  // Keyboard shortcuts (PRO100 style)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isEditingInput) return;
      if (e.key === 'Escape' && (openedCardModuleId || inspectedTemplate)) {
        if (showroomModalOpen) {
          setShowroomModalOpen(false);
          return;
        }
        setOpenedCardModuleId(null);
        setInspectedTemplate(null);
        return;
      }
      if (
        drawingModalOpen ||
        showroomModalOpen ||
        roomModalOpen ||
        costModalOpen ||
        openedCardModuleId ||
        inspectedTemplate
      ) {
        return;
      }

      const modKey = e.ctrlKey || e.metaKey;

      if (modKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (modKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (modKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleExportJson();
        return;
      }
      if (modKey && e.key.toLowerCase() === 'c' && selectedModule) {
        e.preventDefault();
        clipboardRef.current = { ...selectedModule };
        notify('Модуль скопирован в буфер');
        return;
      }
      if (modKey && e.key.toLowerCase() === 'v' && clipboardRef.current) {
        e.preventDefault();
        const src = clipboardRef.current;
        const { effW } = getEffectiveFootprint(src.w, src.d, src.rotationY);
        const pasted: SceneModule = {
          ...src,
          id: makeUniqueId('mod'),
          x: src.x + effW,
          locked: false,
        };
        const snapped = snapPosition(pasted, modules, room, {
          gridStepMm,
          magneticSnap,
          clampToRoom: true,
        });
        pasted.x = snapped.x;
        pasted.y = snapped.y;
        pasted.z = snapped.z;
        const next = [...modules, pasted];
        setModules(next);
        setSelectedId(pasted.id);
        setSelectedType('module');
        pushHistory(room, next);
        return;
      }
      if (e.key === 'Insert') {
        e.preventDefault();
        addModuleFromTemplate('p-panel');
        return;
      }
      if (modKey && e.key.toLowerCase() === 'd' && selectedEntity) {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (modKey && e.key.toLowerCase() === 'm' && selectedEntity) {
        e.preventDefault();
        setMoveDialogOpen((v) => !v);
        return;
      }
      if (modKey && (e.key === '[' || e.key === 'х') && selectedEntity) {
        e.preventDefault();
        handleRotateSelected(90);
        return;
      }
      if (modKey && (e.key === ']' || e.key === 'ъ') && selectedEntity) {
        e.preventDefault();
        handleRotateSelected(-90);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedEntity) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }
      if (e.key.toLowerCase() === 'r' && !modKey) {
        viewportRef.current?.resetCamera();
        return;
      }
      if (e.key === 'Escape') {
        if (visualizationModalOpen) {
          setVisualizationModalOpen(false);
          return;
        }
        if (dimensionToolActive) {
          setDimensionToolActive(false);
          playToolExitClick();
          return;
        }
        setSelectedId(null);
        setSelectedType(null);
        setMoveDialogOpen(false);
        return;
      }

      // Arrow keys nudge selected entity: 1mm (Shift = 10mm)
      if (selectedEntity && !selectedEntity.locked) {
        const step = e.shiftKey ? 10 : 1;
        const applyPatch = (patch: Partial<Pick<SceneModule, 'x' | 'y' | 'z'>>) => {
          if (selectedType === 'module') handleUpdateModule(selectedEntity.id, patch, true);
          else handleUpdateFeature(selectedEntity.id, patch, true);
        };
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          applyPatch({ x: selectedEntity.x - step });
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          applyPatch({ x: selectedEntity.x + step });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (modKey || verticalDragMode) applyPatch({ y: selectedEntity.y + step });
          else applyPatch({ z: selectedEntity.z - step });
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (modKey || verticalDragMode) applyPatch({ y: selectedEntity.y - step });
          else applyPatch({ z: selectedEntity.z + step });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedModule,
    selectedEntity,
    selectedType,
    verticalDragMode,
    dimensionToolActive,
    drawingModalOpen,
    showroomModalOpen,
    visualizationModalOpen,
    roomModalOpen,
    costModalOpen,
    openedCardModuleId,
    inspectedTemplate,
    modules,
    room,
    gridStepMm,
    magneticSnap,
    handleUndo,
    handleRedo,
    handleExportJson,
    addModuleFromTemplate,
    pushHistory,
    notify,
    handleDuplicateSelected,
    handleRotateSelected,
    handleDeleteSelected,
    handleUpdateModule,
    handleUpdateFeature,
  ]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100 text-slate-900">
      <TopToolbar
        projectName={projectName}
        orderName={orderName}
        roomName={room.name}
        onRenameProject={setProjectName}
        onSelectPreset={handleSelectPreset}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        canUndo={history.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        gridStepMm={gridStepMm}
        onChangeGridStep={setGridStepMm}
        magneticSnap={magneticSnap}
        onToggleMagneticSnap={() => setMagneticSnap((v) => !v)}
        collisionDetection={collisionDetection}
        onToggleCollisionDetection={() => setCollisionDetection((v) => !v)}
        blockCollisions={blockCollisions}
        onToggleBlockCollisions={() => setBlockCollisions((v) => !v)}
        moduleInteraction={moduleInteraction}
        onToggleModuleInteraction={() => {
          setModuleInteraction((v) => {
            const nextVal = !v;
            notify(
              nextVal
                ? 'Взаимодействие модулей включено: габариты соседей подстраиваются'
                : 'Взаимодействие модулей выключено: габариты меняются независимо',
            );
            return nextVal;
          });
        }}
        verticalDragMode={verticalDragMode}
        onToggleVerticalDragMode={() => setVerticalDragMode((v) => !v)}
        showGrid={showGrid}
        onToggleShowGrid={() => setShowGrid((v) => !v)}
        showDimensions={showDimensions}
        onToggleShowDimensions={() => setShowDimensions((v) => !v)}
        dimensionToolActive={dimensionToolActive}
        dimToolMode={dimToolMode}
        onChangeDimToolMode={setDimToolMode}
        onToggleDimensionTool={handleToggleDimensionTool}
        renderMode={renderMode}
        onChangeRenderMode={handleChangeRenderMode}
        visualizationOpen={visualizationModalOpen}
        onToggleVisualization={() => setVisualizationModalOpen((v) => !v)}
        hasSelection={Boolean(selectedEntity)}
        onRotateSelected={handleRotateSelected}
        onOpenMoveDialog={() => setMoveDialogOpen((v) => !v)}
        onDuplicateSelected={handleDuplicateSelected}
        onDeleteSelected={handleDeleteSelected}
        onOpenRoomModal={() => setRoomModalOpen(true)}
        onOpenDrawingModal={handleOpenDrawingModal}
        onOpenCostModal={() => setCostModalOpen(true)}
        onExportCsv={() => {
          exportBOMtoCSV(bom, projectName);
          notify('Смета экспортирована в CSV');
        }}
        onCaptureScreenshot={() => {
          viewportRef.current?.captureScreenshot(`${projectName || 'pro100'}_3d.png`);
          notify('Скриншот 3D-сцены сохранен');
        }}
        totalCost={bom.totalCost}
      />

      {/* Main CAD Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar
          modules={modules}
          roomFeatures={roomFeatures}
          customDimensions={customDimensions}
          selectedId={selectedId}
          selectedType={selectedType}
          room={room}
          priceConfig={priceConfig}
          collidingIds={collidingIds}
          onSelectEntity={handleSelectEntity}
          onOpenModuleCard={handleOpenModuleCard}
          onUpdateModule={handleUpdateModule}
          onUpdateFeature={handleUpdateFeature}
          onDeleteModule={handleDeleteModule}
          onDeleteFeature={handleDeleteFeature}
          onDeleteCustomDimension={handleDeleteCustomDimension}
        />

        <main className="relative min-w-0 min-h-0 h-full flex-1 overflow-hidden">
          <SceneViewport
            ref={viewportRef}
            room={room}
            modules={modules}
            roomFeatures={roomFeatures}
            customDimensions={customDimensions}
            selectedId={selectedId}
            selectedType={selectedType}
            cameraMode={cameraMode}
            renderMode={renderMode}
            onChangeRenderMode={handleChangeRenderMode}
            visualizationSettings={visualizationSettings}
            gridStepMm={gridStepMm}
            magneticSnap={magneticSnap}
            collisionDetection={collisionDetection}
            blockCollisions={blockCollisions}
            showGrid={showGrid}
            showDimensions={showDimensions}
            verticalDragMode={verticalDragMode}
            dimensionToolActive={dimensionToolActive}
            dimToolMode={dimToolMode}
            onChangeDimToolMode={setDimToolMode}
            onToggleDimensionTool={handleToggleDimensionTool}
            useRadialMenu={drawingLineSettings.useRadialMenu}
            onToggleRadialMenu={handleToggleRadialMenu}
            section={section}
            savedSectionCount={savedSections.length}
            onUpdateSection={handleUpdateSection}
            onCaptureSectionSnapshot={handleCaptureSectionSnapshot}
            onSelectEntity={handleSelectEntity}
            onOpenModuleCard={handleOpenModuleCard}
            onMoveModuleLive={handleMoveModuleLive}
            onMoveFeatureLive={handleMoveFeatureLive}
            onSwapModules={handleSwapModules}
            onCommitHistory={commitCurrentToHistory}
            onDropTemplate={(tplId, x, y, z) => addModuleFromTemplate(tplId, x, y, z)}
            onDropFeature={(tplId, x, y, z, rotY) =>
              addFeatureFromTemplate(tplId, x, y, z, rotY)
            }
            onDropMaterial={handleDropMaterial}
            onDropMilling={(profileId, targetModId, shiftKey) =>
              handleApplyMilling(profileId, shiftKey, targetModId)
            }
            onAddCustomDimension={handleAddCustomDimension}
            onAddCustomDimensionsBatch={handleAddCustomDimensionsBatch}
            onUpdateCustomDimension={handleUpdateCustomDimension}
            onDeleteCustomDimension={handleDeleteCustomDimension}
            onDeleteModule={handleDeleteModule}
            onDeleteFeature={handleDeleteFeature}
            onDuplicateModule={handleDuplicateModule}
            onRotateModule={(id, deltaDeg) => {
              const target = modules.find((m) => m.id === id);
              if (!target) return;
              const nextRot = (((target.rotationY + deltaDeg) % 360) + 360) % 360;
              handleUpdateModule(id, { rotationY: nextRot }, true);
            }}
          />

          {/* Subtle Toast Notification */}
          {toast && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 shadow-md">
              {toast}
            </div>
          )}
        </main>

        <RightSidebar
          selectedId={selectedId}
          selectedType={selectedType}
          selectedModuleName={selectedModule?.name}
          hasSelectedModuleWithFacades={Boolean(
            selectedModule && (selectedModule.doorCount > 0 || selectedModule.drawerCount > 0),
          )}
          priceConfig={priceConfig}
          onAddModule={(tplId) => addModuleFromTemplate(tplId)}
          onInspectTemplate={(tpl) => {
            setOpenedCardModuleId(null);
            setInspectedTemplate(tpl);
          }}
          onAddFeature={(tplId) => addFeatureFromTemplate(tplId)}
          onApplyMaterial={handleApplyMaterial}
          onApplyMilling={(profileId, applyToAll) => handleApplyMilling(profileId, applyToAll)}
        />
      </div>

      <BottomBar
        cameraMode={cameraMode}
        onChangeCameraMode={handleChangeCameraMode}
        onResetCamera={() => viewportRef.current?.resetCamera()}
        room={room}
        orderName={orderName}
        moduleCount={modules.length}
        featureCount={roomFeatures.length}
        gridStepMm={gridStepMm}
        renderMode={renderMode}
        selectedEntity={selectedEntity}
        collidingCount={collidingIds.size}
        section={section}
        savedSectionCount={savedSections.length}
        onToggleSectionEnabled={handleToggleSectionEnabled}
        onUpdateSection={handleUpdateSection}
        onAlignSectionToCamera={() => handleAlignSectionToCamera()}
        onSetSectionPlaneAxis={handleSetSectionPlaneAxis}
        onCaptureSectionSnapshot={handleCaptureSectionSnapshot}
      />

      <MoveDialog
        open={moveDialogOpen}
        selected={selectedEntity ? { id: selectedEntity.id, name: selectedEntity.name } : null}
        onMove={handleMoveDialogAction}
        onClose={() => setMoveDialogOpen(false)}
      />

      <RoomModal
        open={roomModalOpen}
        room={room}
        orderName={orderName}
        recentOrders={recentOrders}
        onSave={(nextRoom, nextOrderName) => {
          setRoom(nextRoom);
          setOrderName(nextOrderName);
          if (nextOrderName) {
            setRecentOrders((prev) => {
              const updated = [nextOrderName, ...prev.filter((o) => o !== nextOrderName)].slice(
                0,
                5,
              );
              saveRecentOrders(updated);
              return updated;
            });
          }
          pushHistory(nextRoom, modules);
          const roomLabel = nextRoom.name ? `«${nextRoom.name}» ` : '';
          notify(
            `Помещение ${roomLabel}обновлено (${nextRoom.width} × ${nextRoom.depth} × ${nextRoom.height} мм)`,
          );
        }}
        onClose={() => setRoomModalOpen(false)}
      />

      <DrawingSheetModal
        open={drawingModalOpen}
        projectName={projectName}
        orderName={orderName}
        room={room}
        modules={modules}
        roomFeatures={roomFeatures}
        customDimensions={customDimensions}
        bom={bom}
        priceConfig={priceConfig}
        docType={drawingDocType}
        onChangeDocType={setDrawingDocType}
        configsByDoc={drawingConfigs}
        onChangeConfig={(doc, next) =>
          setDrawingConfigs((prev) => ({
            ...prev,
            [doc]: next,
          }))
        }
        lineSettings={drawingLineSettings}
        onChangeLineSettings={setDrawingLineSettings}
        drawingDimensions={drawingDimensions}
        onAddDrawingDimension={(dim) => setDrawingDimensions((prev) => [...prev, dim])}
        onAddDrawingDimensionsBatch={(dims) =>
          setDrawingDimensions((prev) => [...prev, ...dims])
        }
        onUpdateDrawingDimension={handleUpdateDrawingDimension}
        onDeleteDrawingDimension={(id) =>
          setDrawingDimensions((prev) => prev.filter((d) => d.id !== id))
        }
        drawingCallouts={drawingCallouts}
        onAddDrawingCallout={(c) => setDrawingCallouts((prev) => [...prev, c])}
        onDeleteDrawingCallout={(id) =>
          setDrawingCallouts((prev) => prev.filter((c) => c.id !== id))
        }
        activeSection={section}
        savedSections={savedSections}
        selectedSectionId={selectedDrawingSectionId}
        onSelectSectionId={setSelectedDrawingSectionId}
        onDeleteSavedSection={handleDeleteSavedSection}
        sheetNodeStates={sheetNodeStates}
        onUpdateSheetNodeState={(sheetKey, next) =>
          setSheetNodeStates((prev) => ({ ...prev, [sheetKey]: next }))
        }
        deletedSheetKeys={deletedSheetKeys}
        onToggleDeleteSheet={(sheetKey) =>
          setDeletedSheetKeys((prev) =>
            prev.includes(sheetKey)
              ? prev.filter((k) => k !== sheetKey)
              : [...prev, sheetKey],
          )
        }
        onRestoreDeletedSheets={() => setDeletedSheetKeys([])}
        selectedModuleId={selectedType === 'module' ? selectedId : null}
        onSelectModule={(id) => {
          setSelectedId(id);
          setSelectedType(id ? 'module' : null);
        }}
        onUpdateModule={handleUpdateModule}
        onDuplicateModule={handleDuplicateModule}
        onDeleteModule={handleDeleteModule}
        moduleInteraction={moduleInteraction}
        onToggleModuleInteraction={() => {
          setModuleInteraction((v) => {
            const nextVal = !v;
            notify(
              nextVal
                ? 'Взаимодействие модулей включено: габариты соседей подстраиваются'
                : 'Взаимодействие модулей выключено: габариты меняются независимо',
            );
            return nextVal;
          });
        }}
        dimToolMode={dimToolMode}
        onChangeDimToolMode={setDimToolMode}
        dimensionToolActive={dimensionToolActive}
        onToggleDimensionTool={handleToggleDimensionTool}
        showDimensions={showDimensions}
        onToggleShowDimensions={() => setShowDimensions((v) => !v)}
        onAddCustomDimension={handleAddCustomDimension}
        onAddCustomDimensionsBatch={handleAddCustomDimensionsBatch}
        onUpdateCustomDimension={handleUpdateCustomDimension}
        onDeleteCustomDimension={handleDeleteCustomDimension}
        onClose={() => setDrawingModalOpen(false)}
      />

      <FacadeShowroomModal
        open={showroomModalOpen}
        currentProfileId={selectedModule?.frontProfileId ?? 'fiesta-classic'}
        currentMaterialId={selectedModule?.frontMaterialId ?? 'mdf-fiesta-teal'}
        priceConfig={priceConfig}
        selectedModule={selectedModule}
        onSelectProfile={(profileId, materialId, applyToAll) => {
          const patch: Partial<SceneModule> = {
            frontStyle: 'profile-classic',
            frontProfileId: profileId,
            ...(materialId ? { frontMaterialId: materialId } : {}),
          };
          const profName = FACADE_PROFILE_MAP[profileId]?.shortName ?? profileId;
          if (!applyToAll && selectedModule) {
            if (selectedModule.doorCount === 0 && selectedModule.drawerCount === 0) {
              notify(`У модуля «${selectedModule.name}» нет фасадов`);
              return;
            }
            handleUpdateModule(selectedModule.id, patch, true);
            notify(
              materialId
                ? `Геометрия «${profName}» и декор применены к «${selectedModule.name}»`
                : `Геометрия фасада «${profName}» применена к «${selectedModule.name}»`,
            );
          } else if (modules.length > 0) {
            const next = modules.map((m) =>
              m.doorCount > 0 || m.drawerCount > 0 ? { ...m, ...patch } : m,
            );
            setModules(next);
            pushHistory(room, next);
            notify(
              materialId
                ? `Геометрия «${profName}» и декор применены ко всем модулям`
                : `Геометрия фасада «${profName}» применена ко всем модулям с фасадами`,
            );
          }
        }}
        onClose={() => setShowroomModalOpen(false)}
      />

      <CostModal
        open={costModalOpen}
        projectName={projectName}
        bom={bom}
        priceConfig={priceConfig}
        onUpdatePriceConfig={setPriceConfig}
        onClose={() => setCostModalOpen(false)}
      />

      <VisualizationSettingsModal
        open={visualizationModalOpen}
        settings={visualizationSettings}
        renderMode={renderMode}
        selectedModule={selectedModule}
        backlightCount={modules.filter((m) => m.hasBacklight).length}
        windowCount={roomFeatures.filter((f) => f.kind === 'window' && f.visible).length}
        onChange={(patch) => setVisualizationSettings((prev) => ({ ...prev, ...patch }))}
        onReset={() => {
          setVisualizationSettings({ ...DEFAULT_VISUALIZATION_SETTINGS });
          notify('Настройки освещения и визуализации сброшены');
        }}
        onSwitchRenderMode={handleChangeRenderMode}
        onToggleSelectedBacklight={() => {
          if (!selectedModule) return;
          handleUpdateModule(
            selectedModule.id,
            { hasBacklight: !selectedModule.hasBacklight },
            true,
          );
        }}
        onSetWallBacklights={(enabled) => {
          const next = modules.map((m) => {
            const isUpperOrShowcase =
              m.kind === 'wall-cabinet' ||
              m.kind === 'wall-glass' ||
              m.kind === 'hood-cabinet' ||
              m.kind === 'open-shelf' ||
              m.kind === 'shelf-board' ||
              (m.y >= 900 && !m.hasPlinth);
            if (!enabled) return { ...m, hasBacklight: false };
            return isUpperOrShowcase ? { ...m, hasBacklight: true } : m;
          });
          setModules(next);
          pushHistory(room, next);
          notify(
            enabled
              ? 'LED-подсветка включена на верхних и открытых модулях'
              : 'LED-подсветка снята со всех модулей',
          );
        }}
        onQuickAddWindow={() => addFeatureFromTemplate('rf-window-1400')}
        onClose={() => setVisualizationModalOpen(false)}
      />

      <ModuleCardModal
        open={Boolean(openedCardModule || inspectedTemplate)}
        module={openedCardModule}
        allModules={modules}
        template={openedCardModule ? (TEMPLATE_MAP[openedCardModule.templateId] ?? null) : inspectedTemplate}
        room={room}
        priceConfig={priceConfig}
        moduleInteraction={moduleInteraction}
        onToggleModuleInteraction={() => {
          setModuleInteraction((v) => {
            const nextVal = !v;
            notify(
              nextVal
                ? 'Взаимодействие модулей включено: габариты соседей подстраиваются'
                : 'Взаимодействие модулей выключено: габариты меняются независимо',
            );
            return nextVal;
          });
        }}
        onUpdateModule={handleUpdateModule}
        onApplyMaterialAll={handleApplyMaterialAll}
        onApplyMillingAll={(profileId) => handleApplyMilling(profileId, true)}
        onDuplicateModule={handleDuplicateModule}
        onDeleteModule={handleDeleteModule}
        onOpenShowroom={() => setShowroomModalOpen(true)}
        onAddCustomizedTemplate={(tplId, overrides) => {
          addModuleFromTemplate(tplId, undefined, undefined, undefined, overrides);
          notify('Модуль с выбранными параметрами добавлен в комнату');
        }}
        onClose={() => {
          setOpenedCardModuleId(null);
          setInspectedTemplate(null);
        }}
      />
    </div>
  );
}
