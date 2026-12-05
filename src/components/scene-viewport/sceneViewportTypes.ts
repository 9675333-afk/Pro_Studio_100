import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AssemblyHardwareVisuals } from '../../three/assemblyChoreographer';
import { JsonScenarioDirector } from '../../three/jsonScenarioDirector';
import {
  KitchenScenario2Director,
  Scenario2DecorPatch,
} from '../../three/kitchenScenarioChoreographer';
import {
  CameraViewMode,
  CustomDimension,
  DimToolMode,
  GridStepMm,
  RenderMode,
  RoomConfig,
  RoomFeature,
  SceneLuminaireType,
  SceneModule,
  SceneVisualizationSettings,
  SectionConfig,
  SnapGuide,
} from '../../types/furniture';
import {
  AssemblySfxKind,
  AssemblyVisualPhase,
  CameraEffectPreset,
  NarrationDetailStyle,
  RecordedCueCategory,
  ScenarioCameraAnchor,
  ScenarioPlaybackProgress,
  ScenarioScriptV1,
  ScenarioTransitionState,
} from '../../types/recording';
import { UNIFIED_DIM_TOOLS, getUnifiedRadialCommands } from '../../utils/dimTools';
import {
  InteriorCrossedElement,
  NeighborInteriorModulePlan,
  RowLevelOverallDimItem,
} from '../../utils/sectionMath';
import { SnapSwapCandidate } from '../../utils/snapEngine';

export const MM_TO_M = 0.001;
export const M_TO_MM = 1000;

export const DIM_MODE_OPTIONS = UNIFIED_DIM_TOOLS;
export const SCENE_RADIAL_COMMANDS = getUnifiedRadialCommands('3d');

export interface SceneViewportHandle {
  captureScreenshot: (filename?: string) => void;
  resetCamera: () => void;
  getCardinalViewNormal: () => { x: number; y: number; z: number };
  renderFrameNow: () => void;
  toggleRadialMenuAtCursor: () => void;
  handleEscape: () => boolean;
  deleteSelectedDimension: () => boolean;
  commitPendingDimensionOnEnter: () => boolean;
  setRecordingCameraEffect: (effect: CameraEffectPreset, active: boolean) => void;
  focusModuleForVideo: (moduleId: string) => void;
  prepareAssemblyModuleId: (moduleId: string | null) => void;
  assembleModuleStepByStep: (
    mod: SceneModule,
    options: {
      onPhase?: (phase: AssemblyVisualPhase) => void;
      onSfx?: (sfx: AssemblySfxKind, variant?: number) => void;
      shouldAbort: () => boolean;
      isPaused: () => boolean;
    },
  ) => Promise<boolean>;
  clearAssemblyState: () => void;
  captureCurrentCameraPose: () => Omit<ScenarioCameraAnchor, 'id' | 'label'> | null;
  previewCameraAnchor: (anchor: ScenarioCameraAnchor) => void;
  runKitchenScenario2: (
    modules: SceneModule[],
    callbacks: {
      onCue: (
        title: string,
        phraseDetailed: string,
        phraseConcise: string,
        category: RecordedCueCategory,
        speak: boolean,
      ) => void;
      onSfx: (sfx: AssemblySfxKind, variant?: number) => void;
      onProgress?: (current: number, total: number) => void;
      onSetRenderMode: (mode: RenderMode) => void;
      onSetLuminaire: (luminaire: SceneLuminaireType, label: string) => void;
      onApplyDecorPatch: (patch: Scenario2DecorPatch) => void;
      onRestoreVisuals: () => void;
      onFadeOut: (alpha: number) => void;
      shouldAbort: () => boolean;
      isPaused: () => boolean;
      detailStyle: () => NarrationDetailStyle;
    },
  ) => Promise<boolean>;
  runJsonScenario: (
    script: ScenarioScriptV1,
    modules: SceneModule[],
    selectedId: string | null,
    callbacks: {
      onCue: (
        title: string,
        phraseDetailed: string,
        phraseConcise: string,
        category: RecordedCueCategory,
        speak: boolean,
      ) => void;
      onSfx: (sfx: AssemblySfxKind, variant?: number) => void;
      onProgress?: (progress: ScenarioPlaybackProgress) => void;
      onSetRenderMode: (mode: RenderMode) => void;
      onSetLighting: (patch: Partial<SceneVisualizationSettings>) => void;
      onUpdateModulesBatch: (nextModules: SceneModule[], stallRender?: boolean) => void;
      onRestoreVisuals: () => void;
      onFadeOut: (alpha: number) => void;
      onTransition?: (state: ScenarioTransitionState) => void;
      onWaitForSpeechIdle: (timeoutMs?: number) => Promise<void>;
      shouldAbort: () => boolean;
      isPaused: () => boolean;
      detailStyle: () => NarrationDetailStyle;
    },
    cameraAnchors?: ScenarioCameraAnchor[],
  ) => Promise<boolean>;
}

export interface SceneViewportProps {
  room: RoomConfig;
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  cameraMode: CameraViewMode;
  renderMode: RenderMode;
  onChangeRenderMode?: (mode: RenderMode) => void;
  visualizationSettings?: SceneVisualizationSettings;
  gridStepMm: GridStepMm;
  magneticSnap: boolean;
  collisionDetection: boolean;
  blockCollisions: boolean;
  showGrid: boolean;
  showDimensions: boolean;
  verticalDragMode: boolean;
  dimensionToolActive: boolean;
  dimToolMode?: DimToolMode;
  onChangeDimToolMode?: (mode: DimToolMode) => void;
  onToggleDimensionTool?: (active?: boolean) => void;
  useRadialMenu?: boolean;
  onToggleRadialMenu?: () => void;
  section: SectionConfig;
  savedSectionCount?: number;
  onUpdateSection: (patch: Partial<SectionConfig>) => void;
  onCaptureSectionSnapshot?: () => void;
  onSelectEntity: (id: string | null, type: 'module' | 'feature' | null) => void;
  onOpenModuleCard?: (moduleId: string) => void;
  onMoveModuleLive: (id: string, x: number, y: number, z: number) => void;
  onMoveFeatureLive: (id: string, x: number, y: number, z: number, rotationY?: number) => void;
  onSwapModules?: (
    idA: string,
    patchA: { x: number; y: number; z: number; rotationY: number },
    idB: string,
    patchB: { x: number; y: number; z: number; rotationY: number },
    extraMoves?: Array<{ id: string; patch: { x: number; y: number; z: number; rotationY: number } }>,
  ) => void;
  onCommitHistory: () => void;
  onDropTemplate: (templateId: string, x: number, y: number, z: number) => void;
  onDropFeature: (templateId: string, x: number, y: number, z: number, rotationY: number) => void;
  onDropMaterial: (
    materialId: string,
    targetModuleId: string,
    partRole: 'body' | 'front' | 'top' | 'hardware',
    shiftKey: boolean,
  ) => void;
  onDropMilling?: (profileId: string, targetModuleId: string, shiftKey: boolean) => void;
  onAddCustomDimension: (
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
    extra?: Partial<Omit<CustomDimension, 'id' | 'p1' | 'p2'>>,
  ) => void;
  onAddCustomDimensionsBatch?: (dims: Array<Omit<CustomDimension, 'id'>>) => string[] | void;
  onUpdateCustomDimension?: (id: string, patch: Partial<CustomDimension>) => void;
  onDeleteCustomDimension?: (id: string) => void;
  onDeleteModule?: (id: string) => void;
  onDeleteFeature?: (id: string) => void;
  onDuplicateModule?: (id: string) => void;
  onRotateModule?: (id: string, deltaDeg: number) => void;
  materialRevision?: number;
}

export interface DragState {
  entityType: 'module' | 'feature';
  entityId: string;
  plane: THREE.Plane;
  grabOffset: THREE.Vector3;
  vertical: boolean;
  startX: number;
  startY: number;
  startZ: number;
  startRotY: number;
  originX: number;
  originY: number;
  originZ: number;
  originRotY: number;
  lastValidX: number;
  lastValidY: number;
  lastValidZ: number;
  moved: boolean;
}

export interface RapidDragState {
  mode: 'overall' | 'interior';
  mod: SceneModule;
  startWorldMm: { x: number; y: number; z: number };
  hitNormalWorld: { x: number; y: number; z: number };
  dragPlane: THREE.Plane;
  lastInteriorSegCount: number;
  lastCascadeKey: string;
  cascadeAnimStart: number;
  cascadeSoundIdx: number;
}

export interface DimSlideDragState {
  dimId: string;
  p1: { x: number; y: number; z: number };
  p2: { x: number; y: number; z: number };
  offsetVec: { x: number; y: number; z: number };
  dragPlane: THREE.Plane;
  moved: boolean;
}

export interface ContextMenuState {
  x: number;
  y: number;
  targetType: 'module' | 'feature' | 'dim' | 'empty';
  targetId?: string;
  worldPt?: { x: number; y: number; z: number };
  hitNormal?: { x: number; y: number; z: number };
}

export interface RadialMenuState {
  x: number;
  y: number;
  worldPt?: { x: number; y: number; z: number };
  hitNormal?: { x: number; y: number; z: number };
  targetType?: 'module' | 'feature' | 'dim' | 'empty';
  targetId?: string;
}

export interface PendingInteriorPromptState {
  clientX: number;
  clientY: number;
  moduleId: string;
  crossedElements: InteriorCrossedElement[];
  offsetVec: { x: number; y: number; z: number };
  neighbors: NeighborInteriorModulePlan[];
  occludedByFront?: boolean;
}

export interface PendingRowLevelPromptState {
  clientX: number;
  clientY: number;
  items: RowLevelOverallDimItem[];
}

export interface PendingSwapPromptState {
  clientX: number;
  clientY: number;
  candidate: SnapSwapCandidate;
  fromDragged: { x: number; y: number; z: number; rotY: number };
  fromNeighbor: { x: number; y: number; z: number; rotY: number };
  extraFroms?: Array<{
    id: string;
    from: { x: number; y: number; z: number; rotY: number };
    arcSign: 1 | -0.45;
  }>;
}

export interface SceneEngineState {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  perspCam: THREE.PerspectiveCamera;
  orthoCam: THREE.OrthographicCamera;
  activeCam: THREE.Camera;
  controls: OrbitControls;
  roomGroup: THREE.Group;
  modulesGroup: THREE.Group;
  featuresGroup: THREE.Group;
  gizmoGroup: THREE.Group;
  guidesGroup: THREE.Group;
  dimsGroup: THREE.Group;
  customDimsGroup: THREE.Group;
  sectionCapGroup: THREE.Group;
  sectionContoursGroup: THREE.Group;
  sectionHelperGroup: THREE.Group;
  ghostMesh: THREE.Mesh;
  dimCursorMesh: THREE.Mesh;
  dimStartPoint: { x: number; y: number; z: number } | null;
  dimEndPoint: { x: number; y: number; z: number } | null;
  dimOffsetVec: { x: number; y: number; z: number } | null;
  dimOffsetMm: number;
  dimOffsetLocked: boolean;
  dimChainPts: Array<{ x: number; y: number; z: number }>;
  rapidOverallPreview: {
    p1: { x: number; y: number; z: number };
    p2: { x: number; y: number; z: number };
    offsetVec: { x: number; y: number; z: number };
    offsetMm: number;
    axis: 'w' | 'h' | 'd';
  } | null;
  rapidInteriorPreview: {
    segments: Array<{
      p1: { x: number; y: number; z: number };
      p2: { x: number; y: number; z: number };
      lengthMm: number;
    }>;
    liveTail: {
      p1: { x: number; y: number; z: number };
      p2: { x: number; y: number; z: number };
      lengthMm: number;
    } | null;
    crossedElements: InteriorCrossedElement[];
    offsetVec: { x: number; y: number; z: number };
    probeStart: { x: number; y: number; z: number };
    probeEnd: { x: number; y: number; z: number };
    animStart?: number;
  } | null;
  cascadeAnims: Array<{
    moduleId: string;
    p1: { x: number; y: number; z: number };
    p2: { x: number; y: number; z: number };
    offsetVec: { x: number; y: number; z: number };
    targetOffsetMm: number;
    startTime: number;
    duration: number;
    playedSound: boolean;
  }>;
  cascadeRafId: number;
  rapidDrag: RapidDragState | null;
  dimSlideDrag: DimSlideDragState | null;
  moduleMeshes: Map<string, THREE.Group>;
  featureMeshes: Map<string, THREE.Group>;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  requestRender: () => void;
  applyCameraPreset: (mode: CameraViewMode, immediate?: boolean) => void;
  rebuildRoom: () => void;
  syncEntities: () => void;
  updateGizmoAndDims: () => void;
  updateCustomDims: (previewEnd?: { x: number; y: number; z: number } | null) => void;
  updateSnapGuides: (guides: SnapGuide[]) => void;
  updateSectionVisuals: () => void;
  dragState: DragState | null;
  swapAnim: {
    idA: string;
    fromA: { x: number; y: number; z: number; rotY: number };
    toA: { x: number; y: number; z: number; rotY: number };
    idB: string;
    fromB: { x: number; y: number; z: number; rotY: number };
    toB: { x: number; y: number; z: number; rotY: number };
    extraAnims?: Array<{
      id: string;
      from: { x: number; y: number; z: number; rotY: number };
      to: { x: number; y: number; z: number; rotY: number };
      arcSign: 1 | -0.45;
    }>;
    arcPerpX: number;
    arcPerpZ: number;
    startTime: number;
    duration: number;
  } | null;
  camAnim: {
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
    targetOrthoZoom: number;
  };
  recordingFx: {
    effect: CameraEffectPreset;
    active: boolean;
    userInteracting: boolean;
    resumeAt: number;
    pendulumElapsed: number;
    pendulumBaseOffset: THREE.Vector3;
  };
  pendingAssemblyModuleId: string | null;
  assemblyHw: AssemblyHardwareVisuals;
  camOrbit: {
    active: boolean;
    curLook: THREE.Vector3;
    targetLook: THREE.Vector3;
    curAz: number;
    targetAz: number;
    curR: number;
    targetR: number;
    curH: number;
    targetH: number;
    curFov: number;
    targetFov: number;
    curRollDeg: number;
    targetRollDeg: number;
    damping: number;
  };
  stepAssemblyTick: (dt: number, nowMs: number) => boolean;
  startAssemblyForModule: (
    mod: SceneModule,
    options: {
      onPhase?: (phase: AssemblyVisualPhase) => void;
      onSfx?: (sfx: AssemblySfxKind, variant?: number) => void;
      shouldAbort: () => boolean;
      isPaused: () => boolean;
    },
  ) => Promise<boolean>;
  clearAssembly: () => void;
  isAssemblingModule: (id: string) => boolean;
  setCamOrbitTarget: (pose: {
    lookX: number;
    lookY: number;
    lookZ: number;
    azimuthRad: number;
    radiusM: number;
    heightOffsetM: number;
    fovDeg?: number;
    rollDeg?: number;
    damping?: number;
  }) => void;
  kitchenScenario2Director: KitchenScenario2Director | null;
  jsonScenarioDirector: JsonScenarioDirector | null;
  scenarioLightingOverride: Partial<SceneVisualizationSettings> | null;
}

export function makeGostDimTextSprite(
  text: string,
  colorCss = '#1d4ed8',
  scaleFactor = 1,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'italic 700 32px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.strokeText(text, 128, 37);
  ctx.fillStyle = colorCss;
  ctx.fillText(text, 128, 37);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.28 * scaleFactor, 0.08 * scaleFactor, 1);
  sprite.renderOrder = 22;
  return sprite;
}
