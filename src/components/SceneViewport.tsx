import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { ROOM_FEATURE_MAP, TEMPLATE_MAP } from '../data/catalog';
import { MATERIAL_MAP } from '../data/materials';
import {
  buildFurnitureGroup,
  buildRoomFeatureGroup,
  buildSelectionGizmo,
} from '../three/furnitureBuilder';
import {
  createPro100GridTexture,
  createSectionHatchTexture,
  disposeCachedTexturesAndMaterials,
  sectionShaderUniforms,
  sharedSectionClipPlanes,
  syncRealisticPhotoSheetsForScene,
  syncSectionMaterialsSide,
} from '../three/proceduralTextures';
import {
  getEffectivePhotoSheetMeta,
  initPhotoSheetStore,
  subscribePhotoSheets,
} from '../utils/photoSheetStore';
import {
  CameraViewMode,
  CustomDimension,
  DimToolMode,
  GridStepMm,
  LocalCutShape,
  RenderMode,
  RoomConfig,
  RoomFeature,
  SceneLuminaireType,
  SceneModule,
  SceneVisualizationSettings,
  SectionConfig,
  SnapGuide,
} from '../types/furniture';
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
} from '../types/recording';
import {
  KitchenScenario2Director,
  Scenario2DecorPatch,
} from '../three/kitchenScenarioChoreographer';
import { JsonScenarioDirector } from '../three/jsonScenarioDirector';
import {
  applyAssemblyPhaseFrame,
  AssemblyHardwareVisuals,
  buildPhaseSchedule,
  collectModuleAssemblyParts,
  computeFastenersForModule,
  getIdealCameraPoseForPhase,
  ModuleAssemblyPlan,
  PhaseFrameTracker,
  restoreModuleAssemblyParts,
} from '../three/assemblyChoreographer';
import { DEFAULT_VISUALIZATION_SETTINGS, kelvinToColor } from '../utils/sceneLighting';
import { getRoomBounds, getRoomPolygon, getRoomWalls, snapToNearestWall } from '../utils/roomGeometry';
import {
  clipPolygonByHalfSpace,
  computeBoxPlaneIntersection,
  computeInteriorFillChain,
  computeNeighborInteriorFillDims,
  computeRapidModuleOverallDim,
  computeRowLevelOverallDims,
  getEffectiveSectionPlane,
  InteriorCrossedElement,
  NeighborInteriorModulePlan,
  RowLevelOverallDimItem,
} from '../utils/sectionMath';
import { UNIFIED_DIM_TOOLS, UNIFIED_DIM_TOOL_MAP, getUnifiedRadialCommands } from '../utils/dimTools';
import { getWebGLSupportState, markWebGLUnavailable } from '../utils/webglSupport';
import {
  playDimensionCascadeNote,
  playDimensionCompleteChime,
  playDimensionRustleSound,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
  playToolExitClick,
} from '../utils/soundFx';
import {
  findAllCollidingIds,
  findCollisions,
  findSnapSwapCandidate,
  getModuleBounds,
  resolveBlockedDragPosition,
  snapPosition,
  SnapSwapCandidate,
} from '../utils/snapEngine';
import { RadialPieMenu } from './drawing/RadialPieMenu';

const MM_TO_M = 0.001;
const M_TO_MM = 1000;

export interface SceneViewportHandle {
  captureScreenshot: (filename?: string) => void;
  resetCamera: () => void;
  getCardinalViewNormal: () => { x: number; y: number; z: number };
  renderFrameNow: () => void;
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

interface SceneViewportProps {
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

interface DragState {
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

interface RapidDragState {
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

interface DimSlideDragState {
  dimId: string;
  p1: { x: number; y: number; z: number };
  p2: { x: number; y: number; z: number };
  offsetVec: { x: number; y: number; z: number };
  dragPlane: THREE.Plane;
  moved: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  targetType: 'module' | 'feature' | 'dim' | 'empty';
  targetId?: string;
  worldPt?: { x: number; y: number; z: number };
  hitNormal?: { x: number; y: number; z: number };
}

const DIM_MODE_OPTIONS = UNIFIED_DIM_TOOLS;
const SCENE_RADIAL_COMMANDS = getUnifiedRadialCommands('3d');

function makeGostDimTextSprite(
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

export const SceneViewport = forwardRef<SceneViewportHandle, SceneViewportProps>(
  function SceneViewport(props, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);
    const [hoverState, setHoverState] = useState<'none' | 'grab' | 'crosshair'>('none');
    const [materialDropHint, setMaterialDropHint] = useState<string | null>(null);
    const [scenarioTransition, setScenarioTransition] = useState<ScenarioTransitionState>({
      effect: 'fade-black',
      alpha: 0,
      barsRatio: 0,
    });
    const [dimDraftInfo, setDimDraftInfo] = useState<{
      step: 1 | 2 | 3;
      distMm?: number;
      count?: number;
    } | null>(null);
    const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
    const [photoSheetRev, setPhotoSheetRev] = useState(0);
    const selectedDimIdRef = useRef<string | null>(null);
    selectedDimIdRef.current = selectedDimId;

    useEffect(() => {
      let mounted = true;
      void initPhotoSheetStore().then(() => {
        if (mounted) setPhotoSheetRev((r) => r + 1);
      });
      const unsub = subscribePhotoSheets(() => {
        if (mounted) setPhotoSheetRev((r) => r + 1);
      });
      return () => {
        mounted = false;
        unsub();
      };
    }, []);

    const [pendingInteriorPrompt, setPendingInteriorPrompt] = useState<{
      clientX: number;
      clientY: number;
      moduleId: string;
      crossedElements: InteriorCrossedElement[];
      offsetVec: { x: number; y: number; z: number };
      neighbors: NeighborInteriorModulePlan[];
      occludedByFront?: boolean;
    } | null>(null);
    const [interiorIncludeCrossed, setInteriorIncludeCrossed] = useState<boolean>(true);

    const [pendingRowLevelPrompt, setPendingRowLevelPrompt] = useState<{
      clientX: number;
      clientY: number;
      items: RowLevelOverallDimItem[];
    } | null>(null);

    const [pendingSwapPrompt, setPendingSwapPrompt] = useState<{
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
    } | null>(null);

    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [radialMenu, setRadialMenu] = useState<{
      x: number;
      y: number;
      worldPt?: { x: number; y: number; z: number };
      hitNormal?: { x: number; y: number; z: number };
      targetType?: 'module' | 'feature' | 'dim' | 'empty';
      targetId?: string;
    } | null>(null);

    const propsRef = useRef(props);
    propsRef.current = props;

    // Remembers each module's last non-colliding position before an overlapping Shift+drag drop
    const preOverlapOriginsRef = useRef<
      Map<string, { x: number; y: number; z: number; rotationY: number }>
    >(new Map());

    const engineRef = useRef<{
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
        segments: Array<{ p1: { x: number; y: number; z: number }; p2: { x: number; y: number; z: number }; lengthMm: number }>;
        liveTail: { p1: { x: number; y: number; z: number }; p2: { x: number; y: number; z: number }; lengthMm: number } | null;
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
    } | null>(null);

    useImperativeHandle(ref, () => ({
      captureScreenshot(filename = 'pro100_project_3d.png') {
        const eng = engineRef.current;
        if (!eng) return;
        const prevGizmoVis = eng.gizmoGroup.visible;
        const prevGuidesVis = eng.guidesGroup.visible;
        const prevHelperVis = eng.sectionHelperGroup.visible;
        eng.gizmoGroup.visible = false;
        eng.guidesGroup.visible = false;
        eng.sectionHelperGroup.visible = false;
        eng.dimCursorMesh.visible = false;
        eng.renderer.render(eng.scene, eng.activeCam);
        const dataUrl = eng.renderer.domElement.toDataURL('image/png');
        eng.gizmoGroup.visible = prevGizmoVis;
        eng.guidesGroup.visible = prevGuidesVis;
        eng.sectionHelperGroup.visible = prevHelperVis;
        eng.requestRender();

        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      },
      resetCamera() {
        const eng = engineRef.current;
        if (!eng) return;
        eng.applyCameraPreset(propsRef.current.cameraMode, false);
      },
      getCardinalViewNormal() {
        const eng = engineRef.current;
        if (!eng) return { x: 0, y: 0, z: -1 };
        const dir = new THREE.Vector3();
        eng.activeCam.getWorldDirection(dir);
        const ax = Math.abs(dir.x);
        const ay = Math.abs(dir.y);
        const az = Math.abs(dir.z);
        if (ay > ax * 1.4 && ay > az * 1.4) {
          return { x: 0, y: dir.y < 0 ? -1 : 1, z: 0 };
        }
        if (ax > az) {
          return { x: dir.x >= 0 ? 1 : -1, y: 0, z: 0 };
        }
        return { x: 0, y: 0, z: dir.z >= 0 ? 1 : -1 };
      },
      renderFrameNow() {
        const eng = engineRef.current;
        if (!eng) return;
        const now = performance.now();
        eng.jsonScenarioDirector?.tick(now);
        eng.stepAssemblyTick(0.033, now);
        eng.controls.update();
        if (eng.camOrbit.active && Math.abs(eng.camOrbit.curRollDeg) > 0.05) {
          eng.activeCam.rotateZ(THREE.MathUtils.degToRad(eng.camOrbit.curRollDeg));
        }
        eng.renderer.render(eng.scene, eng.activeCam);
      },
      setRecordingCameraEffect(effect: CameraEffectPreset, active: boolean) {
        const eng = engineRef.current;
        if (!eng) return;
        eng.recordingFx.effect = effect;
        eng.recordingFx.active = active;
        eng.recordingFx.userInteracting = false;
        eng.recordingFx.resumeAt = 0;
        eng.recordingFx.pendulumElapsed = 0;
        eng.recordingFx.pendulumBaseOffset.copy(eng.activeCam.position).sub(eng.controls.target);
        if (active && effect !== 'none') {
          eng.requestRender();
        }
      },
      focusModuleForVideo(moduleId: string) {
        const eng = engineRef.current;
        if (!eng) return;
        const mod = propsRef.current.modules.find((m) => m.id === moduleId);
        if (!mod) return;
        const look = new THREE.Vector3(
          mod.x * MM_TO_M,
          (mod.y + mod.h * 0.55) * MM_TO_M,
          mod.z * MM_TO_M,
        );
        const span = Math.max(mod.w, mod.h, mod.d, 600) * MM_TO_M;
        const dist = Math.max(1.65, span * 2.15);
        const rad = THREE.MathUtils.degToRad(mod.rotationY);
        const fwdX = Math.sin(rad);
        const fwdZ = Math.cos(rad);
        const sideX = Math.cos(rad);
        const sideZ = -Math.sin(rad);
        const pos = new THREE.Vector3(
          look.x + fwdX * dist * 0.88 + sideX * dist * 0.48,
          look.y + dist * 0.42,
          look.z + fwdZ * dist * 0.88 + sideZ * dist * 0.48,
        );
        if (eng.activeCam !== eng.perspCam) {
          eng.perspCam.position.copy(eng.activeCam.position);
          eng.activeCam = eng.perspCam;
          eng.controls.object = eng.perspCam;
          eng.controls.enableRotate = true;
        }
        eng.camAnim.targetLook.copy(look);
        eng.camAnim.targetPos.copy(pos);
        eng.camAnim.active = true;
        eng.recordingFx.pendulumBaseOffset.copy(pos).sub(look);
        eng.recordingFx.pendulumElapsed = 0;
        eng.requestRender();
      },
      prepareAssemblyModuleId(moduleId: string | null) {
        const eng = engineRef.current;
        if (!eng) return;
        eng.pendingAssemblyModuleId = moduleId;
      },
      assembleModuleStepByStep(mod, options) {
        const eng = engineRef.current;
        if (!eng) return Promise.resolve(false);
        return eng.startAssemblyForModule(mod, options);
      },
      clearAssemblyState() {
        const eng = engineRef.current;
        if (eng?.kitchenScenario2Director) {
          eng.scene.remove(eng.kitchenScenario2Director.root);
          eng.kitchenScenario2Director.dispose();
          eng.kitchenScenario2Director = null;
        }
        if (eng?.jsonScenarioDirector) {
          eng.scene.remove(eng.jsonScenarioDirector.root);
          eng.jsonScenarioDirector.dispose();
          eng.jsonScenarioDirector = null;
        }
        if (eng) {
          eng.scenarioLightingOverride = null;
        }
        setScenarioTransition({ effect: 'fade-black', alpha: 0, barsRatio: 0 });
        eng?.clearAssembly();
      },
      captureCurrentCameraPose() {
        const eng = engineRef.current;
        if (!eng) return null;
        const cam = eng.activeCam;
        const tgt = eng.controls.target;
        const dx = cam.position.x - tgt.x;
        const dy = cam.position.y - tgt.y;
        const dz = cam.position.z - tgt.z;
        const radiusM = Math.max(0.22, Math.hypot(dx, dz));
        const azimuthDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dx, dz)) * 10) / 10;
        const fovDeg = Math.round((eng.activeCam === eng.perspCam ? eng.perspCam.fov : 42) * 10) / 10;
        return {
          lookX: Math.round(tgt.x * 1000) / 1000,
          lookY: Math.round(tgt.y * 1000) / 1000,
          lookZ: Math.round(tgt.z * 1000) / 1000,
          azimuthDeg,
          elevationM: Math.round(dy * 1000) / 1000,
          radiusM: Math.round(radiusM * 1000) / 1000,
          fovDeg,
          rollDeg: 0,
        };
      },
      previewCameraAnchor(anchor: ScenarioCameraAnchor) {
        const eng = engineRef.current;
        if (!eng) return;
        const azRad = THREE.MathUtils.degToRad(anchor.azimuthDeg);
        const look = new THREE.Vector3(anchor.lookX, anchor.lookY, anchor.lookZ);
        const pos = new THREE.Vector3(
          anchor.lookX + Math.sin(azRad) * anchor.radiusM,
          Math.max(0.08, anchor.lookY + anchor.elevationM),
          anchor.lookZ + Math.cos(azRad) * anchor.radiusM,
        );
        if (eng.activeCam !== eng.perspCam) {
          eng.perspCam.position.copy(eng.activeCam.position);
          eng.activeCam = eng.perspCam;
          eng.controls.object = eng.perspCam;
          eng.controls.enableRotate = true;
        }
        if (Math.abs(eng.perspCam.fov - anchor.fovDeg) > 0.1) {
          eng.perspCam.fov = anchor.fovDeg;
          eng.perspCam.updateProjectionMatrix();
        }
        eng.camAnim.targetLook.copy(look);
        eng.camAnim.targetPos.copy(pos);
        eng.camAnim.active = true;
        eng.recordingFx.pendulumBaseOffset.copy(pos).sub(look);
        eng.recordingFx.pendulumElapsed = 0;
        eng.requestRender();
      },
      runKitchenScenario2(modules, callbacks) {
        const eng = engineRef.current;
        if (!eng) return Promise.resolve(false);
        if (eng.kitchenScenario2Director) {
          eng.scene.remove(eng.kitchenScenario2Director.root);
          eng.kitchenScenario2Director.dispose();
          eng.kitchenScenario2Director = null;
        }
        const bounds = getRoomBounds(propsRef.current.room);
        const roomCenter = {
          x: (bounds.minX + bounds.maxX) * 0.5,
          z: (bounds.minZ + bounds.maxZ) * 0.5,
        };
        const director = new KitchenScenario2Director(
          modules,
          roomCenter,
          eng.moduleMeshes,
          eng.maxAnisotropy,
          {
            onCue: callbacks.onCue,
            onSfx: callbacks.onSfx,
            onProgress: callbacks.onProgress,
            onSetRenderMode: callbacks.onSetRenderMode,
            onSetLuminaire: callbacks.onSetLuminaire,
            onApplyDecorPatch: (patch) => {
              callbacks.onApplyDecorPatch(patch);
              window.setTimeout(() => director.rebindModuleGroups(), 90);
            },
            onRestoreVisuals: callbacks.onRestoreVisuals,
            onFadeOut: (alpha) => {
              setScenarioTransition({ effect: 'fade-black', alpha, barsRatio: 0 });
              callbacks.onFadeOut(alpha);
            },
            onCameraTarget: (pose) => {
              eng.setCamOrbitTarget(pose);
            },
            shouldAbort: callbacks.shouldAbort,
            isPaused: callbacks.isPaused,
            detailStyle: callbacks.detailStyle,
          },
        );
        eng.scene.add(director.root);
        eng.kitchenScenario2Director = director;
        eng.requestRender();

        return director.start().then((completed) => {
          eng.scene.remove(director.root);
          director.dispose();
          if (eng.kitchenScenario2Director === director) {
            eng.kitchenScenario2Director = null;
          }
          setScenarioTransition({ effect: 'fade-black', alpha: 0, barsRatio: 0 });
          eng.requestRender();
          return completed;
        });
      },
      runJsonScenario(script, modules, selectedId, callbacks, cameraAnchors) {
        const eng = engineRef.current;
        if (!eng) return Promise.resolve(false);
        if (eng.kitchenScenario2Director) {
          eng.scene.remove(eng.kitchenScenario2Director.root);
          eng.kitchenScenario2Director.dispose();
          eng.kitchenScenario2Director = null;
        }
        if (eng.jsonScenarioDirector) {
          eng.scene.remove(eng.jsonScenarioDirector.root);
          eng.jsonScenarioDirector.dispose();
          eng.jsonScenarioDirector = null;
        }
        const bounds = getRoomBounds(propsRef.current.room);
        const roomCenter = {
          x: (bounds.minX + bounds.maxX) * 0.5,
          z: (bounds.minZ + bounds.maxZ) * 0.5,
        };
        const director = new JsonScenarioDirector(
          script,
          modules,
          selectedId,
          roomCenter,
          eng.moduleMeshes,
          eng.maxAnisotropy,
          {
            onCue: callbacks.onCue,
            onSfx: callbacks.onSfx,
            onProgress: callbacks.onProgress,
            onSetRenderMode: callbacks.onSetRenderMode,
            onSetLighting: callbacks.onSetLighting,
            initialLighting: propsRef.current.visualizationSettings ?? DEFAULT_VISUALIZATION_SETTINGS,
            onLightingFrame: (patch) => {
              if (!patch) {
                eng.scenarioLightingOverride = null;
              } else {
                eng.scenarioLightingOverride = {
                  ...(eng.scenarioLightingOverride ?? {}),
                  ...patch,
                };
              }
              eng.requestRender();
            },
            onUpdateModulesBatch: (nextMods, stallRender) => {
              callbacks.onUpdateModulesBatch(nextMods, stallRender);
              window.setTimeout(() => director.rebindModuleGroups(), 75);
            },
            onRestoreVisuals: () => {
              eng.scenarioLightingOverride = null;
              callbacks.onRestoreVisuals();
            },
            onFadeOut: (alpha) => {
              callbacks.onFadeOut(alpha);
            },
            onTransition: (st) => {
              setScenarioTransition(st);
              callbacks.onTransition?.(st);
            },
            onCameraTarget: (pose) => {
              eng.setCamOrbitTarget(pose);
            },
            onWaitForSpeechIdle: callbacks.onWaitForSpeechIdle,
            shouldAbort: callbacks.shouldAbort,
            isPaused: callbacks.isPaused,
            detailStyle: callbacks.detailStyle,
          },
          {
            roomFeatures: propsRef.current.roomFeatures,
            roomBounds: {
              minX: bounds.minX * MM_TO_M,
              maxX: bounds.maxX * MM_TO_M,
              minZ: bounds.minZ * MM_TO_M,
              maxZ: bounds.maxZ * MM_TO_M,
              height: propsRef.current.room.height * MM_TO_M,
            },
            isSoftwareGl: eng.isSoftwareGl,
            cameraAnchors,
          },
        );
        eng.scene.add(director.root);
        eng.jsonScenarioDirector = director;
        eng.requestRender();

        return director.start().then((completed) => {
          eng.scene.remove(director.root);
          director.dispose();
          if (eng.jsonScenarioDirector === director) {
            eng.jsonScenarioDirector = null;
          }
          eng.scenarioLightingOverride = null;
          setScenarioTransition({ effect: 'fade-black', alpha: 0, barsRatio: 0 });
          eng.clearAssembly();
          eng.requestRender();
          return completed;
        });
      },
    }));

    // Initialize WebGL Scene once
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const webglSupport = getWebGLSupportState();
      if (!webglSupport.supported) {
        setWebglError('Не удалось инициализировать WebGL 3D-сцену в текущем браузере.');
        return;
      }
      const isSoftwareGl = webglSupport.isSoftwareGl;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        markWebGLUnavailable();
        setWebglError('Не удалось инициализировать WebGL 3D-сцену в текущем браузере.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.localClippingEnabled = true;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.dataset.recorderSource = '3d';

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      container.appendChild(renderer.domElement);

      const maxAnisotropy = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());

      if (!isSoftwareGl) {
        RectAreaLightUniformsLib.init();
      }

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef1f6');
      scene.fog = new THREE.Fog('#eef1f6', 16, 40);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmremGenerator.dispose();
      scene.environmentIntensity =
        propsRef.current.visualizationSettings?.envIntensity ??
        DEFAULT_VISUALIZATION_SETTINGS.envIntensity;

      const hemiLight = new THREE.HemisphereLight(0xf1f5ff, 0xded6cc, 0.55);
      hemiLight.position.set(2, 8, 2);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.05);
      keyLight.position.set(5.5, 6.5, 6.0);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight, keyLight.target);

      const centerSpot = new THREE.SpotLight(0xfff1e0, 24, 14, Math.PI / 3.2, 0.55, 1.15);
      centerSpot.position.set(0.4, 2.55, 1.5);
      centerSpot.target.position.set(0, 0.9, 0.5);
      centerSpot.castShadow = !isSoftwareGl;
      centerSpot.shadow.mapSize.set(2048, 2048);
      centerSpot.shadow.camera.near = 0.3;
      centerSpot.shadow.camera.far = 14;
      centerSpot.shadow.bias = -0.00025;
      centerSpot.shadow.normalBias = 0.015;
      scene.add(centerSpot, centerSpot.target);

      const rakingLight = new THREE.DirectionalLight(0xfff1e0, 0.38);
      rakingLight.position.set(4.5, 1.5, 0.8);
      rakingLight.castShadow = !isSoftwareGl;
      rakingLight.shadow.mapSize.set(2048, 2048);
      rakingLight.shadow.camera.near = 0.5;
      rakingLight.shadow.camera.far = 24;
      rakingLight.shadow.bias = -0.0003;
      rakingLight.shadow.normalBias = 0.018;
      scene.add(rakingLight, rakingLight.target);

      const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.42);
      rimLight.position.set(-4, 4, -3);
      scene.add(rimLight, rimLight.target);

      const backlightLightsGroup = new THREE.Group();
      const pooledBacklights: THREE.PointLight[] = Array.from({ length: 8 }, () => {
        const pt = new THREE.PointLight(0xffe7c2, 0, 2.4, 1.65);
        pt.castShadow = false;
        pt.visible = false;
        backlightLightsGroup.add(pt);
        return pt;
      });
      scene.add(backlightLightsGroup);

      const windowLightsGroup = new THREE.Group();
      const pooledWindowSpots: THREE.SpotLight[] = Array.from({ length: 4 }, (_, idx) => {
        const sp = new THREE.SpotLight(0xeef6ff, 0, 9, Math.PI / 3.4, 0.72, 1.05);
        if (idx === 0 && !isSoftwareGl) {
          sp.castShadow = true;
          sp.shadow.mapSize.set(1024, 1024);
          sp.shadow.camera.near = 0.25;
          sp.shadow.camera.far = 12;
          sp.shadow.bias = -0.0004;
          sp.shadow.normalBias = 0.02;
        } else {
          sp.castShadow = false;
        }
        sp.visible = false;
        windowLightsGroup.add(sp, sp.target);
        return sp;
      });
      scene.add(windowLightsGroup);

      let rectLeft: THREE.RectAreaLight | null = null;
      let rectRight: THREE.RectAreaLight | null = null;
      if (!isSoftwareGl) {
        rectLeft = new THREE.RectAreaLight(0xffffff, 0, 1.35, 0.75);
        rectLeft.position.set(-1.1, 2.45, 1.4);
        scene.add(rectLeft);

        rectRight = new THREE.RectAreaLight(0xffffff, 0, 1.35, 0.75);
        rectRight.position.set(1.1, 2.45, 1.4);
        scene.add(rectRight);
      }

      const aspect = width / Math.max(1, height);
      const perspCam = new THREE.PerspectiveCamera(42, aspect, 0.12, 42);
      const frustumHalfH = 2.4;
      const orthoCam = new THREE.OrthographicCamera(
        -frustumHalfH * aspect,
        frustumHalfH * aspect,
        frustumHalfH,
        -frustumHalfH,
        -18,
        28,
      );

      const controls = new OrbitControls(perspCam as THREE.Camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.09;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.minDistance = 0.25;
      controls.maxDistance = 20;

      const roomGroup = new THREE.Group();
      const luminairesGroup = new THREE.Group();
      const modulesGroup = new THREE.Group();
      const featuresGroup = new THREE.Group();
      const gizmoGroup = new THREE.Group();
      const guidesGroup = new THREE.Group();
      const dimsGroup = new THREE.Group();
      const customDimsGroup = new THREE.Group();
      const sectionCapGroup = new THREE.Group();
      const sectionContoursGroup = new THREE.Group();
      const sectionHelperGroup = new THREE.Group();
      scene.add(
        roomGroup,
        luminairesGroup,
        modulesGroup,
        featuresGroup,
        sectionCapGroup,
        sectionContoursGroup,
        sectionHelperGroup,
        gizmoGroup,
        guidesGroup,
        dimsGroup,
        customDimsGroup,
      );

      const hatchTex = createSectionHatchTexture(maxAnisotropy);
      const hatchCapMat = new THREE.MeshBasicMaterial({
        map: hatchTex,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const hatchOutlineMat = new THREE.LineBasicMaterial({
        color: 0x0f172a,
      });
      const localContourMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uLocalCutShape: sectionShaderUniforms.uLocalCutShape,
          uLocalCutCenter: sectionShaderUniforms.uLocalCutCenter,
          uLocalCutRadius: sectionShaderUniforms.uLocalCutRadius,
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uLocalCutShape;
          uniform vec3 uLocalCutCenter;
          uniform float uLocalCutRadius;
          varying vec3 vWorldPos;
          void main() {
            vec3 d = vWorldPos - uLocalCutCenter;
            bool inside = false;
            if (uLocalCutShape < 0.5) {
              inside = length(d) <= uLocalCutRadius;
            } else if (uLocalCutShape < 1.5) {
              inside = max(max(abs(d.x), abs(d.y)), abs(d.z)) <= uLocalCutRadius;
            } else {
              inside = (length(d.xz) <= uLocalCutRadius) && (abs(d.y) <= uLocalCutRadius);
            }
            if (!inside) discard;
            gl_FragColor = vec4(0.18, 0.28, 0.45, 0.22);
          }
        `,
      });

      // Drag-from-catalog Ghost Mesh
      const ghostGeo = new THREE.BoxGeometry(1, 1, 1);
      const ghostMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const ghostMesh = new THREE.Mesh(ghostGeo, ghostMat);
      ghostMesh.visible = false;
      const ghostEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghostGeo),
        new THREE.LineBasicMaterial({ color: 0x1d4ed8 }),
      );
      ghostMesh.add(ghostEdges);
      scene.add(ghostMesh);

      // Dimension tool snap cursor sphere
      const dimCursorGeo = new THREE.SphereGeometry(0.032, 14, 14);
      const dimCursorMat = new THREE.MeshBasicMaterial({ color: 0xea580c, depthTest: false });
      const dimCursorMesh = new THREE.Mesh(dimCursorGeo, dimCursorMat);
      dimCursorMesh.visible = false;
      dimCursorMesh.renderOrder = 25;
      scene.add(dimCursorMesh);

      const moduleMeshes = new Map<string, THREE.Group>();
      const featureMeshes = new Map<string, THREE.Group>();

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      const clock = new THREE.Clock();

      const camAnim = {
        active: false,
        targetPos: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
        targetOrthoZoom: 1,
      };

      const recordingFx = {
        effect: 'none' as CameraEffectPreset,
        active: false,
        userInteracting: false,
        resumeAt: 0,
        pendulumElapsed: 0,
        pendulumBaseOffset: new THREE.Vector3(),
      };

      const assemblyHw = new AssemblyHardwareVisuals();
      scene.add(assemblyHw.root);

      const camOrbit = {
        active: false,
        curLook: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
        curAz: -0.52,
        targetAz: -0.52,
        curR: 2.2,
        targetR: 2.2,
        curH: 0.9,
        targetH: 0.9,
        curFov: 42,
        targetFov: 42,
        curRollDeg: 0,
        targetRollDeg: 0,
        damping: 5.4,
      };

      interface ActiveAssemblySession {
        moduleId: string;
        plan: ModuleAssemblyPlan;
        schedule: ReturnType<typeof buildPhaseSchedule>;
        scheduleIndex: number;
        phaseStartedAt: number;
        pausedTotalMs: number;
        pauseStartedAt: number | null;
        tracker: PhaseFrameTracker;
        onPhase?: (phase: AssemblyVisualPhase) => void;
        onSfx?: (sfx: AssemblySfxKind, variant?: number) => void;
        shouldAbort: () => boolean;
        isPaused: () => boolean;
        resolve: (completed: boolean) => void;
      }
      let assemblySession: ActiveAssemblySession | null = null;
      let lastAssemblyStepAt = 0;

      const setCamOrbitTarget = (pose: {
        lookX: number;
        lookY: number;
        lookZ: number;
        azimuthRad: number;
        radiusM: number;
        heightOffsetM: number;
        fovDeg?: number;
        rollDeg?: number;
        damping?: number;
      }) => {
        if (!camOrbit.active) {
          // Initialize smoothly from current perspective camera relative to target
          const relX = perspCam.position.x - pose.lookX;
          const relZ = perspCam.position.z - pose.lookZ;
          const relY = perspCam.position.y - pose.lookY;
          camOrbit.curLook.copy(controls.target);
          camOrbit.curAz = Math.atan2(relX, relZ);
          camOrbit.curR = Math.max(0.25, Math.hypot(relX, relZ));
          camOrbit.curH = relY;
          camOrbit.curFov = perspCam.fov;
          camOrbit.curRollDeg = 0;
          camOrbit.active = true;
          controls.minDistance = 0.22;
        }
        camOrbit.targetLook.set(pose.lookX, pose.lookY, pose.lookZ);
        camOrbit.targetAz = pose.azimuthRad;
        camOrbit.targetR = pose.radiusM;
        camOrbit.targetH = pose.heightOffsetM;
        camOrbit.targetFov = pose.fovDeg ?? 42;
        camOrbit.targetRollDeg = pose.rollDeg ?? 0;
        camOrbit.damping = pose.damping ?? 5.4;
      };

      const clearAssembly = () => {
        if (assemblySession) {
          const prev = assemblySession;
          assemblySession = null;
          restoreModuleAssemblyParts(prev.plan.parts);
          prev.plan.group.position.set(
            prev.plan.finalXMm * MM_TO_M,
            prev.plan.finalYMm * MM_TO_M,
            prev.plan.finalZMm * MM_TO_M,
          );
          prev.plan.group.rotation.set(0, THREE.MathUtils.degToRad(prev.plan.finalRotDeg), 0);
          prev.plan.group.visible = prev.plan.mod.visible;
          prev.resolve(false);
        }
        if (engineRef.current) {
          engineRef.current.pendingAssemblyModuleId = null;
        }
        assemblyHw.hideAllFasteners();
        assemblyHw.root.visible = false;
        camOrbit.active = false;
        camOrbit.curRollDeg = 0;
        camOrbit.targetRollDeg = 0;
        camOrbit.curFov = 42;
        camOrbit.targetFov = 42;
        controls.minDistance = 0.25;
        if (Math.abs(perspCam.fov - 42) > 0.05) {
          perspCam.fov = 42;
          perspCam.updateProjectionMatrix();
        }
        requestRender();
      };

      const stepAssemblyTick = (dtInput: number, nowMs: number): boolean => {
        if (nowMs - lastAssemblyStepAt < 10) {
          return Boolean(assemblySession || camOrbit.active);
        }
        const dt =
          lastAssemblyStepAt > 0
            ? Math.min(0.06, Math.max(0.008, (nowMs - lastAssemblyStepAt) / 1000))
            : Math.min(0.05, dtInput || 0.016);
        lastAssemblyStepAt = nowMs;

        let keepAnimating = false;
        const eng = engineRef.current;

        if (assemblySession && eng) {
          const s = assemblySession;
          if (s.shouldAbort()) {
            clearAssembly();
            return false;
          }

          if (s.isPaused()) {
            if (s.pauseStartedAt === null) {
              s.pauseStartedAt = nowMs;
            }
            return true;
          } else if (s.pauseStartedAt !== null) {
            s.pausedTotalMs += Math.max(0, nowMs - s.pauseStartedAt);
            s.pauseStartedAt = null;
          }

          s.plan.group.visible = s.plan.mod.visible;
          const entry = s.schedule[s.scheduleIndex];
          if (entry) {
            const elapsed = Math.max(0, nowMs - s.phaseStartedAt - s.pausedTotalMs);
            const rawT = Math.min(1, elapsed / Math.max(120, entry.durationMs));
            applyAssemblyPhaseFrame(s.plan, assemblyHw, entry.phase, rawT, s.tracker, s.onSfx);

            if (rawT >= 1) {
              s.scheduleIndex += 1;
              if (s.scheduleIndex < s.schedule.length) {
                const nextEntry = s.schedule[s.scheduleIndex];
                s.phaseStartedAt = nowMs;
                s.pausedTotalMs = 0;
                s.pauseStartedAt = null;
                s.onPhase?.(nextEntry.phase);
                setCamOrbitTarget(getIdealCameraPoseForPhase(s.plan, nextEntry.phase));
              } else {
                // Finished full per-part assembly of this module!
                restoreModuleAssemblyParts(s.plan.parts);
                s.plan.group.position.set(
                  s.plan.finalXMm * MM_TO_M,
                  s.plan.finalYMm * MM_TO_M,
                  s.plan.finalZMm * MM_TO_M,
                );
                s.plan.group.rotation.set(
                  0,
                  THREE.MathUtils.degToRad(s.plan.finalRotDeg),
                  0,
                );
                assemblyHw.hideAllFasteners();
                assemblySession = null;
                eng.pendingAssemblyModuleId = null;
                s.resolve(true);
              }
            }
          }
          keepAnimating = true;
        }

        if (camOrbit.active && eng) {
          if (eng.activeCam !== eng.perspCam) {
            eng.perspCam.position.copy(eng.activeCam.position);
            eng.activeCam = eng.perspCam;
            eng.controls.object = eng.perspCam;
            eng.controls.enableRotate = true;
          }
          eng.controls.minDistance = 0.22;
          const k = camOrbit.damping || 5.4;
          const alpha = 1 - Math.exp(-k * dt);
          const diffAz = Math.atan2(
            Math.sin(camOrbit.targetAz - camOrbit.curAz),
            Math.cos(camOrbit.targetAz - camOrbit.curAz),
          );
          camOrbit.curAz += diffAz * alpha;
          camOrbit.curR = THREE.MathUtils.lerp(camOrbit.curR, camOrbit.targetR, alpha);
          camOrbit.curH = THREE.MathUtils.lerp(camOrbit.curH, camOrbit.targetH, alpha);
          camOrbit.curFov = THREE.MathUtils.lerp(camOrbit.curFov, camOrbit.targetFov, alpha);
          camOrbit.curRollDeg = THREE.MathUtils.lerp(camOrbit.curRollDeg, camOrbit.targetRollDeg, alpha);
          camOrbit.curLook.lerp(camOrbit.targetLook, alpha);

          if (Math.abs(eng.perspCam.fov - camOrbit.curFov) > 0.04) {
            eng.perspCam.fov = camOrbit.curFov;
            eng.perspCam.updateProjectionMatrix();
          }

          eng.activeCam.position.set(
            camOrbit.curLook.x + Math.sin(camOrbit.curAz) * camOrbit.curR,
            Math.max(0.08, camOrbit.curLook.y + camOrbit.curH),
            camOrbit.curLook.z + Math.cos(camOrbit.curAz) * camOrbit.curR,
          );
          eng.controls.target.copy(camOrbit.curLook);
          keepAnimating = true;
        }

        return keepAnimating;
      };

      const startAssemblyForModule = (
        mod: SceneModule,
        options: {
          onPhase?: (phase: AssemblyVisualPhase) => void;
          onSfx?: (sfx: AssemblySfxKind, variant?: number) => void;
          shouldAbort: () => boolean;
          isPaused: () => boolean;
        },
      ): Promise<boolean> => {
        clearAssembly();
        if (engineRef.current) {
          engineRef.current.pendingAssemblyModuleId = mod.id;
        }
        return new Promise<boolean>((resolve) => {
          let waitAttempts = 0;
          const tryBindGroup = () => {
            if (options.shouldAbort()) {
              if (engineRef.current) engineRef.current.pendingAssemblyModuleId = null;
              resolve(false);
              return;
            }
            const grp = moduleMeshes.get(mod.id);
            if (!grp) {
              waitAttempts++;
              if (waitAttempts < 40) {
                window.requestAnimationFrame(tryBindGroup);
                return;
              }
              if (engineRef.current) engineRef.current.pendingAssemblyModuleId = null;
              resolve(false);
              return;
            }

            const bounds = getRoomBounds(propsRef.current.room);
            const cxMm = (bounds.minX + bounds.maxX) * 0.5;
            const czMm = (bounds.minZ + bounds.maxZ) * 0.5;
            const stageY = mod.y >= 900 ? Math.min(360, mod.y * 0.32) : 0;

            const parts = collectModuleAssemblyParts(grp);
            const { bolts, nails } = computeFastenersForModule(mod);
            const hasLeft = parts.some((p) => p.stage === 'side-left');
            const hasRight = parts.some((p) => p.stage === 'side-right');
            const hasBottomOrRoof = parts.some((p) => p.stage === 'bottom' || p.stage === 'roof');
            const isStandaloneBoard =
              mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board';

            const plan: ModuleAssemblyPlan = {
              mod,
              group: grp,
              parts,
              stageXMm: cxMm,
              stageYMm: stageY,
              stageZMm: czMm,
              finalXMm: mod.x,
              finalYMm: mod.y,
              finalZMm: mod.z,
              finalRotDeg: mod.rotationY,
              spanM: Math.max(mod.w, mod.h, mod.d, 550) * MM_TO_M,
              hasScrews: !isStandaloneBoard && hasLeft && hasRight && hasBottomOrRoof,
              hasBack: parts.some((p) => p.stage === 'back'),
              hasInterior: parts.some((p) => p.stage === 'interior'),
              hasFacades: parts.some((p) => p.stage === 'facade' || p.stage === 'countertop'),
              isStandaloneBoard,
              bolts,
              nails,
            };

            const schedule = buildPhaseSchedule(plan);
            const tracker: PhaseFrameTracker = {
              firedPartSlides: new Set(),
              firedCarcassLock: false,
              firedBolts: new Set(),
              firedNails: new Set(),
              firedInterior: new Set(),
              firedFacades: new Set(),
              firedDock: false,
            };

            assemblyHw.root.visible = true;
            assemblyHw.hideAllFasteners();
            assemblyHw.positionStagePad(
              plan.stageXMm * MM_TO_M,
              plan.stageZMm * MM_TO_M,
              mod.w,
              mod.d,
            );

            const firstPhase = schedule[0].phase;
            applyAssemblyPhaseFrame(plan, assemblyHw, firstPhase, 0, tracker, options.onSfx);
            grp.visible = mod.visible;
            options.onPhase?.(firstPhase);
            setCamOrbitTarget(getIdealCameraPoseForPhase(plan, firstPhase));

            assemblySession = {
              moduleId: mod.id,
              plan,
              schedule,
              scheduleIndex: 0,
              phaseStartedAt: performance.now(),
              pausedTotalMs: 0,
              pauseStartedAt: null,
              tracker,
              onPhase: options.onPhase,
              onSfx: options.onSfx,
              shouldAbort: options.shouldAbort,
              isPaused: options.isPaused,
              resolve,
            };
            lastAssemblyStepAt = 0;
            requestRender();
          };
          tryBindGroup();
        });
      };

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || !gl.fenceSync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const _visColorA = new THREE.Color();
      const _visColorB = new THREE.Color();
      const _visSunColor = new THREE.Color();
      const _visBacklightColor = new THREE.Color();
      const _visWindowColor = new THREE.Color();
      const _tmpVecA = new THREE.Vector3();
      const roomCenterState = { cx: 2.0, cz: 1.5, rh: 2.7, maxSpan: 5.0 };
      let rakingCustomActive = false;
      let roomLightingScale = 1.0;
      const lampLensMats: THREE.MeshStandardMaterial[] = [];
      let softboxDiffuserMat: THREE.MeshStandardMaterial | null = null;
      let trackFixturesGroup: THREE.Group | null = null;
      let softboxFixturesGroup: THREE.Group | null = null;

      const visState = {
        bg: new THREE.Color('#eef1f6'),
        envIntensity:
          propsRef.current.visualizationSettings?.envIntensity ??
          DEFAULT_VISUALIZATION_SETTINGS.envIntensity,
        exposure:
          propsRef.current.visualizationSettings?.exposure ??
          DEFAULT_VISUALIZATION_SETTINGS.exposure,
        hemiIntensity: 0.55,
        keyIntensity: 1.05,
        centerSpotIntensity: 24,
        rakingIntensity: 0.38,
        rimIntensity: 0.42,
        rectIntensity: 0,
        softboxEmissive: 0,
        lensEmissive: 1.35,
        backlightIntensity:
          propsRef.current.visualizationSettings?.backlightIntensity ??
          DEFAULT_VISUALIZATION_SETTINGS.backlightIntensity,
        windowIntensity:
          propsRef.current.visualizationSettings?.windowLightIntensity ??
          DEFAULT_VISUALIZATION_SETTINGS.windowLightIntensity,
      };

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          const eng = engineRef.current;
          if (!eng) {
            renderBusy = false;
            return;
          }

          const dt = Math.min(0.05, clock.getDelta() || 0.016);

          // Step Showroom-derived 3D scene lighting rig + Backlight + Environment smoothly
          const baseVis = propsRef.current.visualizationSettings ?? DEFAULT_VISUALIZATION_SETTINGS;
          const visOverride = eng.scenarioLightingOverride;
          const vis = visOverride ? { ...baseVis, ...visOverride } : baseVis;
          const curRenderMode = propsRef.current.renderMode;
          const curCamMode = propsRef.current.cameraMode;
          const mult = vis.lightIntensity;
          const sunMult = vis.sunIntensity ?? 1.0;
          const kelvinColor = kelvinToColor(vis.colorTempK, _visColorA);
          const sunColor = kelvinToColor(vis.sunColorTempK ?? vis.colorTempK, _visSunColor);
          const backlightColor = kelvinToColor(vis.backlightColorTempK, _visBacklightColor);
          const windowColor = kelvinToColor(vis.windowLightTempK, _visWindowColor);

          let targetBgHex = 0xeef1f6;
          let targetHemi = 0.52 * (0.65 + mult * 0.35);
          let targetKey = 1.02 * mult * sunMult;
          let targetCenterSpot = 24 * mult * roomLightingScale;
          let targetRaking = 0.38 * mult;
          let targetRim = 0.44 * mult;
          let targetRect = 0;
          let targetEnv = vis.envIntensity * Math.min(1.35, 0.65 + mult * 0.35);
          let targetSoftboxEmissive = 0;
          let targetLensEmissive = Math.max(0.45, mult * 1.4);

          if (vis.luminaireType === 'grazing-raking') {
            targetBgHex = 0xd6dde8;
            targetHemi = 0.24;
            targetKey = 0.42 * mult * sunMult;
            targetCenterSpot = 8 * mult * roomLightingScale;
            targetRaking = 2.55 * mult;
            targetRim = 0.36 * mult;
            targetEnv = vis.envIntensity * 0.42;
            targetLensEmissive = 0.3 * mult;
          } else if (vis.luminaireType === 'studio-softbox') {
            targetBgHex = 0xf4f7fb;
            targetHemi = 0.68 * Math.min(1.3, 0.7 + mult * 0.3);
            targetKey = 0.88 * mult * sunMult;
            targetCenterSpot = 8 * mult * roomLightingScale;
            targetRaking = isSoftwareGl ? 1.28 * mult : 0.56 * mult;
            targetRim = 0.58 * mult;
            targetRect = isSoftwareGl ? 0 : 7.2 * mult;
            targetEnv = vis.envIntensity * 1.25 * Math.min(1.35, 0.7 + mult * 0.3);
            targetSoftboxEmissive = 1.35 * mult;
            targetLensEmissive = 0.25 * mult;
          } else if (vis.luminaireType === 'evening-gallery') {
            targetBgHex = curRenderMode === 'wireframe' ? 0xeef1f6 : 0x131823;
            targetHemi = 0.11;
            targetKey = 0.2 * mult * sunMult;
            targetCenterSpot = 42 * mult * roomLightingScale;
            targetRaking = 0.36 * mult;
            targetRim = 0.85 * mult;
            targetEnv = vis.envIntensity * 0.2;
            targetLensEmissive = Math.max(0.55, mult * 1.65);
          }

          if (vis.rakingIntensity !== undefined) {
            targetRaking = vis.rakingIntensity;
          }
          if (vis.rimIntensity !== undefined) {
            targetRim = vis.rimIntensity;
          }

          if (curRenderMode === 'wireframe') {
            targetBgHex = 0xeef1f6;
          }

          const targetBacklight =
            vis.backlightEnabled && curRenderMode !== 'wireframe' ? vis.backlightIntensity : 0;
          const targetWindowLight =
            vis.windowLightEnabled && curRenderMode !== 'wireframe' ? vis.windowLightIntensity : 0;

          const targetExposure = vis.exposure;
          const wantShadows = !isSoftwareGl && vis.shadowsEnabled;
          if (renderer.shadowMap.enabled !== wantShadows) {
            renderer.shadowMap.enabled = wantShadows;
            keyLight.castShadow = wantShadows;
            centerSpot.castShadow = wantShadows;
            rakingLight.castShadow = wantShadows;
            if (pooledWindowSpots[0]) pooledWindowSpots[0].castShadow = wantShadows;
            renderer.shadowMap.needsUpdate = true;
          }

          // Shadow softness (PCFSoftShadowMap radius)
          const shadowRadius = vis.shadowSoftness ?? 2.2;
          if (Math.abs(keyLight.shadow.radius - shadowRadius) > 0.05) {
            keyLight.shadow.radius = shadowRadius;
            centerSpot.shadow.radius = shadowRadius;
            rakingLight.shadow.radius = shadowRadius;
            if (pooledWindowSpots[0]) pooledWindowSpots[0].shadow.radius = shadowRadius;
          }

          // Edge smoothing / HiDPI supersampling scale
          const baseDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
          const targetPr = isSoftwareGl
            ? 1
            : Math.min(2.5, Math.max(1, baseDpr * ((vis.antialiasScale ?? 1.5) / 1.5)));
          if (Math.abs(renderer.getPixelRatio() - targetPr) > 0.02) {
            renderer.setPixelRatio(targetPr);
            const cw = container.clientWidth || 1;
            const ch = container.clientHeight || 1;
            renderer.setSize(cw, ch, false);
          }

          const lambdaLight = visOverride ? 22 : 10;
          if (isSoftwareGl) {
            visState.bg.setHex(targetBgHex);
            visState.envIntensity = targetEnv;
            visState.exposure = targetExposure;
            visState.hemiIntensity = targetHemi;
            visState.keyIntensity = targetKey;
            visState.centerSpotIntensity = targetCenterSpot;
            visState.rakingIntensity = targetRaking;
            visState.rimIntensity = targetRim;
            visState.rectIntensity = targetRect;
            visState.softboxEmissive = targetSoftboxEmissive;
            visState.lensEmissive = targetLensEmissive;
            visState.backlightIntensity = targetBacklight;
            visState.windowIntensity = targetWindowLight;
          } else {
            const cAlpha = 1 - Math.exp(-lambdaLight * dt);
            visState.bg.lerp(_visColorB.setHex(targetBgHex), cAlpha);
            visState.envIntensity = THREE.MathUtils.damp(visState.envIntensity, targetEnv, lambdaLight, dt);
            visState.exposure = THREE.MathUtils.damp(visState.exposure, targetExposure, lambdaLight, dt);
            visState.hemiIntensity = THREE.MathUtils.damp(visState.hemiIntensity, targetHemi, lambdaLight, dt);
            visState.keyIntensity = THREE.MathUtils.damp(visState.keyIntensity, targetKey, lambdaLight, dt);
            visState.centerSpotIntensity = THREE.MathUtils.damp(visState.centerSpotIntensity, targetCenterSpot, lambdaLight, dt);
            visState.rakingIntensity = THREE.MathUtils.damp(visState.rakingIntensity, targetRaking, lambdaLight, dt);
            visState.rimIntensity = THREE.MathUtils.damp(visState.rimIntensity, targetRim, lambdaLight, dt);
            visState.rectIntensity = THREE.MathUtils.damp(visState.rectIntensity, targetRect, lambdaLight, dt);
            visState.softboxEmissive = THREE.MathUtils.damp(visState.softboxEmissive, targetSoftboxEmissive, lambdaLight, dt);
            visState.lensEmissive = THREE.MathUtils.damp(visState.lensEmissive, targetLensEmissive, lambdaLight, dt);
            visState.backlightIntensity = THREE.MathUtils.damp(visState.backlightIntensity, targetBacklight, lambdaLight, dt);
            visState.windowIntensity = THREE.MathUtils.damp(visState.windowIntensity, targetWindowLight, lambdaLight, dt);
          }

          (scene.background as THREE.Color).copy(visState.bg);
          if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(visState.bg);
          scene.environmentIntensity = visState.envIntensity;
          renderer.toneMappingExposure = visState.exposure;

          hemiLight.intensity = visState.hemiIntensity;
          hemiLight.color.setHex(0xdbeafe).lerp(kelvinColor, 0.28);

          // Spherical Sun / KeyLight placement
          const sunAzRad = THREE.MathUtils.degToRad(vis.sunAzimuthDeg ?? 38);
          const sunElRad = THREE.MathUtils.degToRad(vis.sunElevationDeg ?? 48);
          const sunDist = Math.max(6.5, roomCenterState.maxSpan * 1.45);
          keyLight.target.position.set(roomCenterState.cx, 0.8, roomCenterState.cz);
          keyLight.target.updateMatrixWorld();
          keyLight.position.set(
            roomCenterState.cx + Math.sin(sunAzRad) * Math.cos(sunElRad) * sunDist,
            0.8 + Math.sin(sunElRad) * sunDist,
            roomCenterState.cz + Math.cos(sunAzRad) * Math.cos(sunElRad) * sunDist,
          );
          keyLight.intensity = visState.keyIntensity;
          keyLight.color.copy(sunColor);

          centerSpot.intensity = visState.centerSpotIntensity;
          centerSpot.color.copy(kelvinColor);

          if (vis.rakingAzimuthDeg !== undefined) {
            rakingCustomActive = true;
            const rakeAzRad = THREE.MathUtils.degToRad(vis.rakingAzimuthDeg);
            const rakeDist = Math.max(3.6, roomCenterState.maxSpan * 0.88);
            const aimY = Math.min(0.95, roomCenterState.rh * 0.36);
            rakingLight.target.position.set(roomCenterState.cx, aimY, roomCenterState.cz);
            rakingLight.target.updateMatrixWorld();
            rakingLight.position.set(
              roomCenterState.cx + Math.sin(rakeAzRad) * rakeDist,
              Math.max(1.08, roomCenterState.rh * 0.48),
              roomCenterState.cz + Math.cos(rakeAzRad) * rakeDist,
            );
          } else if (rakingCustomActive) {
            rakingCustomActive = false;
            rakingLight.position.set(
              roomCenterState.cx + roomCenterState.maxSpan * 0.85 + 1.5,
              Math.max(1.25, roomCenterState.rh * 0.52),
              roomCenterState.cz + 0.55,
            );
          }
          rakingLight.intensity = visState.rakingIntensity;
          rakingLight.color.copy(kelvinColor);

          rimLight.intensity = visState.rimIntensity;
          rimLight.color.setHex(0x93c5fd).lerp(kelvinColor, 0.22);

          if (rectLeft && rectRight) {
            rectLeft.intensity = visState.rectIntensity;
            rectLeft.color.copy(kelvinColor);
            rectRight.intensity = visState.rectIntensity;
            rectRight.color.copy(kelvinColor);
          }

          // Furniture LED Backlight pooled PointLights + LED strips
          const litModules = propsRef.current.modules.filter((m) => m.visible && m.hasBacklight);
          const blActive = visState.backlightIntensity > 0.01 && curRenderMode !== 'wireframe';
          for (let i = 0; i < pooledBacklights.length; i++) {
            const pt = pooledBacklights[i];
            const mod = blActive ? litModules[i] : undefined;
            const grp = mod ? moduleMeshes.get(mod.id) : undefined;
            if (mod && grp) {
              grp.updateMatrixWorld(true);
              const loc = grp.userData.backlightAnchorLocal as
                | { x: number; y: number; z: number }
                | undefined;
              _tmpVecA.set(loc?.x ?? 0, loc?.y ?? -0.05, loc?.z ?? 0);
              grp.localToWorld(_tmpVecA);
              pt.position.copy(_tmpVecA);
              pt.color.copy(backlightColor);
              pt.intensity = visState.backlightIntensity * 1.55;
              pt.distance = 0.8 + (vis.backlightSpread ?? 1.15) * 1.35;
              pt.visible = true;
            } else {
              pt.intensity = 0;
              pt.visible = false;
            }
          }
          modulesGroup.traverse((obj) => {
            if (obj.userData?.isBacklightStrip && (obj as THREE.Mesh).isMesh) {
              const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
              mat.emissive.copy(backlightColor);
              mat.emissiveIntensity = blActive
                ? 0.55 + visState.backlightIntensity * 0.95
                : 0.02;
            }
          });

          // Window Daylight Influence based on installed window positions & inward normals
          const activeWindows = propsRef.current.roomFeatures.filter(
            (f) => f.kind === 'window' && f.visible,
          );
          const winActive = visState.windowIntensity > 0.01 && curRenderMode !== 'wireframe';
          for (let i = 0; i < pooledWindowSpots.length; i++) {
            const sp = pooledWindowSpots[i];
            const winFeat = winActive ? activeWindows[i] : undefined;
            if (winFeat) {
              const rotRad = THREE.MathUtils.degToRad(winFeat.rotationY);
              const nx = Math.sin(rotRad);
              const nz = Math.cos(rotRad);
              const wx = winFeat.x * MM_TO_M;
              const wy = (winFeat.y + winFeat.h * 0.55) * MM_TO_M;
              const wz = winFeat.z * MM_TO_M;
              sp.position.set(wx - nx * 0.48, wy + 0.22, wz - nz * 0.48);
              sp.target.position.set(wx + nx * 2.4, Math.max(0.2, wy - 0.85), wz + nz * 2.4);
              sp.target.updateMatrixWorld();
              sp.distance = Math.max(6.5, roomCenterState.maxSpan * 1.5);
              sp.angle = Math.min(Math.PI * 0.44, 0.62 + winFeat.w * MM_TO_M * 0.16);
              sp.color.copy(windowColor);
              sp.intensity = visState.windowIntensity * 26;
              sp.castShadow = i === 0 && wantShadows;
              if (i === 0) {
                sp.shadow.camera.far = sp.distance;
                sp.shadow.camera.updateProjectionMatrix();
              }
              sp.visible = true;
            } else {
              sp.intensity = 0;
              sp.castShadow = false;
              sp.visible = false;
            }
          }
          featuresGroup.traverse((obj) => {
            if (obj.userData?.isWindowGlass && (obj as THREE.Mesh).isMesh) {
              const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
              mat.emissive.copy(windowColor);
              mat.emissiveIntensity = winActive
                ? Math.min(1.45, 0.18 + visState.windowIntensity * 0.48)
                : 0.04;
            }
          });

          // Toggle physical ceiling fixtures cleanly (hidden in wireframe and top-down CAD plan)
          const showFixtures =
            vis.showCeilingFixtures && curRenderMode !== 'wireframe' && curCamMode !== 'top';
          luminairesGroup.visible = showFixtures;
          if (trackFixturesGroup) {
            trackFixturesGroup.visible = vis.luminaireType !== 'studio-softbox';
          }
          if (softboxFixturesGroup) {
            softboxFixturesGroup.visible = vis.luminaireType === 'studio-softbox';
          }
          if (softboxDiffuserMat) {
            softboxDiffuserMat.emissive.copy(kelvinColor);
            softboxDiffuserMat.emissiveIntensity = visState.softboxEmissive;
          }
          for (const lMat of lampLensMats) {
            lMat.emissive.copy(kelvinColor);
            lMat.emissiveIntensity = visState.lensEmissive;
          }

          _visColorB.setHex(targetBgHex);
          if (
            !isSoftwareGl &&
            (Math.abs(visState.centerSpotIntensity - targetCenterSpot) > 0.08 ||
              Math.abs(visState.rakingIntensity - targetRaking) > 0.02 ||
              Math.abs(visState.backlightIntensity - targetBacklight) > 0.01 ||
              Math.abs(visState.windowIntensity - targetWindowLight) > 0.01 ||
              Math.abs(visState.envIntensity - targetEnv) > 0.004 ||
              Math.abs(visState.exposure - targetExposure) > 0.003 ||
              Math.abs(_visColorB.r - visState.bg.r) +
                Math.abs(_visColorB.g - visState.bg.g) +
                Math.abs(_visColorB.b - visState.bg.b) >
                0.01)
          ) {
            renderDirty = true;
          }

          if (camAnim.active) {
            if (eng.isSoftwareGl) {
              eng.activeCam.position.copy(camAnim.targetPos);
              eng.controls.target.copy(camAnim.targetLook);
              if (eng.activeCam === eng.orthoCam) {
                eng.orthoCam.zoom = camAnim.targetOrthoZoom;
                eng.orthoCam.updateProjectionMatrix();
              }
              camAnim.active = false;
            } else {
              const alpha = 1 - Math.exp(-10 * dt);
              eng.activeCam.position.lerp(camAnim.targetPos, alpha);
              eng.controls.target.lerp(camAnim.targetLook, alpha);
              if (eng.activeCam === eng.orthoCam) {
                eng.orthoCam.zoom = THREE.MathUtils.lerp(
                  eng.orthoCam.zoom,
                  camAnim.targetOrthoZoom,
                  alpha,
                );
                eng.orthoCam.updateProjectionMatrix();
              }
              if (
                eng.activeCam.position.distanceTo(camAnim.targetPos) < 0.01 &&
                eng.controls.target.distanceTo(camAnim.targetLook) < 0.01
              ) {
                eng.activeCam.position.copy(camAnim.targetPos);
                eng.controls.target.copy(camAnim.targetLook);
                camAnim.active = false;
              } else {
                renderDirty = true;
              }
            }
          }

          if (eng.swapAnim) {
            const sa = eng.swapAnim;
            const elapsed = performance.now() - sa.startTime;
            const rawT = Math.min(1, Math.max(0, elapsed / sa.duration));
            const ease =
              rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
            const arc = Math.sin(rawT * Math.PI);
            const lerpAngle = (a: number, b: number, t: number) => {
              const diff = ((b - a + 540) % 360) - 180;
              return a + diff * t;
            };
            const grpA = moduleMeshes.get(sa.idA);
            const grpB = moduleMeshes.get(sa.idB);
            if (grpA) {
              grpA.position.set(
                (THREE.MathUtils.lerp(sa.fromA.x, sa.toA.x, ease) + sa.arcPerpX * arc) * MM_TO_M,
                THREE.MathUtils.lerp(sa.fromA.y, sa.toA.y, ease) * MM_TO_M,
                (THREE.MathUtils.lerp(sa.fromA.z, sa.toA.z, ease) + sa.arcPerpZ * arc) * MM_TO_M,
              );
              grpA.rotation.set(
                0,
                THREE.MathUtils.degToRad(lerpAngle(sa.fromA.rotY, sa.toA.rotY, ease)),
                0,
              );
            }
            if (grpB) {
              grpB.position.set(
                (THREE.MathUtils.lerp(sa.fromB.x, sa.toB.x, ease) - sa.arcPerpX * 0.45 * arc) * MM_TO_M,
                THREE.MathUtils.lerp(sa.fromB.y, sa.toB.y, ease) * MM_TO_M,
                (THREE.MathUtils.lerp(sa.fromB.z, sa.toB.z, ease) - sa.arcPerpZ * 0.45 * arc) * MM_TO_M,
              );
              grpB.rotation.set(
                0,
                THREE.MathUtils.degToRad(lerpAngle(sa.fromB.rotY, sa.toB.rotY, ease)),
                0,
              );
            }
            if (sa.extraAnims) {
              for (const ea of sa.extraAnims) {
                const grpE = moduleMeshes.get(ea.id);
                if (!grpE) continue;
                grpE.position.set(
                  (THREE.MathUtils.lerp(ea.from.x, ea.to.x, ease) +
                    sa.arcPerpX * ea.arcSign * arc) *
                    MM_TO_M,
                  THREE.MathUtils.lerp(ea.from.y, ea.to.y, ease) * MM_TO_M,
                  (THREE.MathUtils.lerp(ea.from.z, ea.to.z, ease) +
                    sa.arcPerpZ * ea.arcSign * arc) *
                    MM_TO_M,
                );
                grpE.rotation.set(
                  0,
                  THREE.MathUtils.degToRad(lerpAngle(ea.from.rotY, ea.to.rotY, ease)),
                  0,
                );
              }
            }
            if (rawT < 1) {
              renderDirty = true;
            } else {
              eng.swapAnim = null;
            }
          }

          if (
            recordingFx.active &&
            recordingFx.effect !== 'none' &&
            !recordingFx.userInteracting &&
            performance.now() > recordingFx.resumeAt &&
            !eng.dragState &&
            !eng.dimSlideDrag &&
            !eng.rapidDrag &&
            !camAnim.active &&
            eng.controls.enableRotate &&
            !eng.isSoftwareGl
          ) {
            if (recordingFx.effect === 'orbit-slow' || recordingFx.effect === 'mode-reveal') {
              const offset = eng.activeCam.position.clone().sub(eng.controls.target);
              offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.24 * dt);
              eng.activeCam.position.copy(eng.controls.target).add(offset);
              renderDirty = true;
            } else if (recordingFx.effect === 'follow-active') {
              const offset = eng.activeCam.position.clone().sub(eng.controls.target);
              offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.12 * dt);
              eng.activeCam.position.copy(eng.controls.target).add(offset);
              renderDirty = true;
            } else if (recordingFx.effect === 'pendulum') {
              recordingFx.pendulumElapsed += dt;
              const angle = Math.sin(recordingFx.pendulumElapsed * 0.48) * 0.44;
              const bobY = Math.sin(recordingFx.pendulumElapsed * 0.34) * 0.14;
              const offset = recordingFx.pendulumBaseOffset
                .clone()
                .applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
              offset.y = Math.max(0.25, offset.y + bobY);
              eng.activeCam.position.copy(eng.controls.target).add(offset);
              renderDirty = true;
            }
          }

          const nowPerf = performance.now();
          const isScenario2Running = eng.kitchenScenario2Director?.tick(nowPerf) ?? false;
          const isJsonScenarioRunning = eng.jsonScenarioDirector?.tick(nowPerf) ?? false;
          if (stepAssemblyTick(dt, nowPerf) || isScenario2Running || isJsonScenarioRunning) {
            renderDirty = true;
          }

          eng.controls.update();
          if (camOrbit.active && Math.abs(camOrbit.curRollDeg) > 0.05) {
            eng.activeCam.rotateZ(THREE.MathUtils.degToRad(camOrbit.curRollDeg));
          }
          renderer.render(scene, eng.activeCam);

          const done = () => {
            renderBusy = false;
            if (renderDirty) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      controls.addEventListener('change', requestRender);
      controls.addEventListener('start', () => {
        camAnim.active = false;
        recordingFx.userInteracting = true;
      });
      controls.addEventListener('end', () => {
        recordingFx.userInteracting = false;
        recordingFx.resumeAt = performance.now() + 950;
        recordingFx.pendulumBaseOffset.copy(activeCamRefGet().position).sub(controls.target);
        recordingFx.pendulumElapsed = 0;
      });

      function activeCamRefGet(): THREE.Camera {
        return engineRef.current?.activeCam ?? perspCam;
      }

      const disposeGroupChildren = (grp: THREE.Group) => {
        while (grp.children.length > 0) {
          const child = grp.children[0];
          grp.remove(child);
          child.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments || (obj as THREE.Line).isLine) {
              if (!obj.userData?.isSharedGeo) {
                (obj as THREE.Mesh).geometry?.dispose();
              }
              if (obj.userData?.disposeMaterial && (obj as THREE.Mesh).material) {
                const mat = (obj as THREE.Mesh).material;
                if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
                else mat.dispose();
              }
            }
            if ((obj as THREE.Sprite).isSprite) {
              const sp = obj as THREE.Sprite;
              sp.material.map?.dispose();
              sp.material.dispose();
            }
          });
        }
      };

      const rebuildRoom = () => {
        const { room, showGrid } = propsRef.current;
        disposeGroupChildren(roomGroup);

        const poly = getRoomPolygon(room);
        const walls = getRoomWalls(room);
        const bounds = getRoomBounds(room);
        const rh = room.height * MM_TO_M;

        const floorTex = showGrid
          ? createPro100GridTexture('#faf7f2', '#edd5c5', '#dfa987', maxAnisotropy)
          : null;
        const wallTex = showGrid
          ? createPro100GridTexture('#fcfaf7', '#efdad0', '#e2b79c', maxAnisotropy)
          : null;

        // Polygonal Floor (Shape in XY -> rotateX(-PI/2) puts (x, -y) -> (x, 0, z))
        const shape = new THREE.Shape();
        poly.forEach((p, idx) => {
          const xm = p.x * MM_TO_M;
          const ym = -p.z * MM_TO_M;
          if (idx === 0) shape.moveTo(xm, ym);
          else shape.lineTo(xm, ym);
        });
        shape.closePath();

        const floorGeo = new THREE.ShapeGeometry(shape);
        // Scale planar UVs so 0.5m = 1 texture tile (matching 500mm PRO100 grid!)
        const posAttr = floorGeo.attributes.position;
        const uvAttr = floorGeo.attributes.uv;
        for (let i = 0; i < posAttr.count; i++) {
          const px = posAttr.getX(i);
          const py = posAttr.getY(i);
          uvAttr.setXY(i, px / 0.5, -py / 0.5);
        }
        uvAttr.needsUpdate = true;
        floorGeo.rotateX(-Math.PI / 2);

        const floorMat = floorTex
          ? new THREE.MeshStandardMaterial({
              map: floorTex,
              roughness: 0.92,
              metalness: 0.0,
              polygonOffset: true,
              polygonOffsetFactor: 2,
              polygonOffsetUnits: 2,
            })
          : new THREE.MeshStandardMaterial({
              color: '#f6f3ee',
              roughness: 0.92,
              metalness: 0.0,
              polygonOffset: true,
              polygonOffsetFactor: 2,
              polygonOffsetUnits: 2,
            });

        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.receiveShadow = true;
        roomGroup.add(floorMesh);

        // Build each wall segment (supports non-orthogonal & angled walls!)
        for (const w of walls) {
          const lenM = w.lengthMm * MM_TO_M;
          const midX = ((w.x1 + w.x2) * 0.5) * MM_TO_M;
          const midZ = ((w.z1 + w.z2) * 0.5) * MM_TO_M;

          const wallGeo = new THREE.PlaneGeometry(lenM, rh);
          let wallMat: THREE.MeshStandardMaterial;
          if (wallTex) {
            const wt = wallTex.clone();
            wt.needsUpdate = true;
            wt.repeat.set(lenM / 0.5, rh / 0.5);
            wallMat = new THREE.MeshStandardMaterial({
              map: wt,
              roughness: 0.92,
              metalness: 0.0,
              side: THREE.FrontSide,
              polygonOffset: true,
              polygonOffsetFactor: 2,
              polygonOffsetUnits: 2,
            });
          } else {
            wallMat = new THREE.MeshStandardMaterial({
              color: '#fbf9f6',
              roughness: 0.92,
              metalness: 0.0,
              side: THREE.FrontSide,
              polygonOffset: true,
              polygonOffsetFactor: 2,
              polygonOffsetUnits: 2,
            });
          }

          const wallMesh = new THREE.Mesh(wallGeo, wallMat);
          wallMesh.position.set(midX, rh / 2, midZ);
          // Default PlaneGeometry normal is +Z; rotateY(atan2(nx, nz)) aligns normal with inward (nx, nz)
          wallMesh.rotation.y = Math.atan2(w.nx, w.nz);
          wallMesh.receiveShadow = true;
          roomGroup.add(wallMesh);

          // Crisp corner vertical line
          const cornerLineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(w.x1 * MM_TO_M, 0, w.z1 * MM_TO_M),
            new THREE.Vector3(w.x1 * MM_TO_M, rh, w.z1 * MM_TO_M),
            new THREE.Vector3(w.x1 * MM_TO_M, rh, w.z1 * MM_TO_M),
            new THREE.Vector3(w.x2 * MM_TO_M, rh, w.z2 * MM_TO_M),
          ]);
          roomGroup.add(
            new THREE.LineSegments(cornerLineGeo, new THREE.LineBasicMaterial({ color: 0xcbd5e1 })),
          );
        }

        // Fit directional & showroom lights + physical ceiling fixtures to room bounds
        const rw = bounds.width * MM_TO_M;
        const rd = bounds.depth * MM_TO_M;
        const cx = ((bounds.minX + bounds.maxX) * 0.5) * MM_TO_M;
        const cz = ((bounds.minZ + bounds.maxZ) * 0.5) * MM_TO_M;
        const halfShadow = Math.max(3.5, Math.max(rw, rd) * 0.85);
        roomLightingScale = Math.max(1.0, Math.min(2.2, (rw * rd) / 8.5));
        roomCenterState.cx = cx;
        roomCenterState.cz = cz;
        roomCenterState.rh = rh;
        roomCenterState.maxSpan = Math.max(rw, rd, rh);

        keyLight.shadow.camera.left = -halfShadow;
        keyLight.shadow.camera.right = halfShadow;
        keyLight.shadow.camera.top = halfShadow;
        keyLight.shadow.camera.bottom = -halfShadow;
        keyLight.shadow.camera.updateProjectionMatrix();
        keyLight.target.position.set(cx, 0.8, cz);
        keyLight.target.updateMatrixWorld();

        const railY = Math.max(2.05, rh - 0.07);
        const railZ = cz + rd * 0.14;
        const furnitureAimY = Math.min(0.95, rh * 0.36);

        centerSpot.position.set(cx + rw * 0.06, railY - 0.09, railZ + 0.15);
        centerSpot.target.position.set(cx, furnitureAimY, cz);
        centerSpot.target.updateMatrixWorld();
        centerSpot.distance = Math.max(10, Math.max(rw, rd, rh) * 2.8);
        centerSpot.shadow.camera.far = centerSpot.distance;
        centerSpot.shadow.camera.updateProjectionMatrix();

        rakingLight.shadow.camera.left = -halfShadow;
        rakingLight.shadow.camera.right = halfShadow;
        rakingLight.shadow.camera.top = halfShadow;
        rakingLight.shadow.camera.bottom = -halfShadow;
        rakingLight.shadow.camera.updateProjectionMatrix();
        rakingLight.target.position.set(cx, furnitureAimY, cz);
        rakingLight.target.updateMatrixWorld();
        rakingLight.position.set(cx + rw * 0.85 + 2.4, Math.max(1.25, rh * 0.52), cz + 0.55);

        rimLight.target.position.set(cx, furnitureAimY, cz);
        rimLight.target.updateMatrixWorld();
        rimLight.position.set(cx - rw * 0.9 - 1.5, rh + 1.4, cz - rd * 0.65 - 1.2);

        const sbSpread = Math.min(1.45, Math.max(0.75, rw * 0.28));
        if (rectLeft && rectRight) {
          rectLeft.position.set(cx - sbSpread, railY - 0.08, railZ + 0.28);
          rectLeft.lookAt(cx, furnitureAimY, cz);
          rectRight.position.set(cx + sbSpread, railY - 0.08, railZ + 0.28);
          rectRight.lookAt(cx, furnitureAimY, cz);
        }

        // Rebuild physical ceiling luminaires synced to room geometry
        disposeGroupChildren(luminairesGroup);
        lampLensMats.length = 0;
        const noopRay = () => {};

        const trackGrp = new THREE.Group();
        const railW = Math.min(2.8, Math.max(1.2, rw * 0.62));
        const railMat = new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          roughness: 0.35,
          metalness: 0.78,
        });
        const railBar = new THREE.Mesh(new THREE.BoxGeometry(railW, 0.032, 0.042), railMat);
        railBar.position.set(cx, railY, railZ);
        railBar.userData.disposeMaterial = true;
        railBar.raycast = noopRay;
        trackGrp.add(railBar);

        const spotOffsets = [-railW * 0.36, 0, railW * 0.36];
        const barrelGeo = new THREE.CylinderGeometry(0.036, 0.04, 0.12, 16);
        barrelGeo.rotateX(Math.PI / 2);
        const lensGeo = new THREE.CircleGeometry(0.032, 16);

        spotOffsets.forEach((ox, idx) => {
          const sx = cx + ox;
          const aimX = cx + ox * 0.55;
          const aimZ = cz - rd * 0.15 + (idx === 1 ? 0.1 : 0);

          const fixGrp = new THREE.Group();
          fixGrp.position.set(sx, railY, railZ);

          const stem = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.075, 0.026), railMat);
          stem.position.y = -0.038;
          stem.raycast = noopRay;
          fixGrp.add(stem);

          const head = new THREE.Group();
          head.position.set(0, -0.085, 0);
          head.lookAt(aimX, furnitureAimY, aimZ);

          const barrel = new THREE.Mesh(barrelGeo.clone(), railMat);
          barrel.raycast = noopRay;
          head.add(barrel);

          const lensMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xffeedd,
            emissiveIntensity: 1.35,
            roughness: 0.15,
            metalness: 0.1,
          });
          lampLensMats.push(lensMat);
          const lens = new THREE.Mesh(lensGeo.clone(), lensMat);
          lens.position.z = 0.062;
          lens.userData.disposeMaterial = true;
          lens.raycast = noopRay;
          head.add(lens);

          fixGrp.add(head);
          trackGrp.add(fixGrp);
        });
        barrelGeo.dispose();
        lensGeo.dispose();
        luminairesGroup.add(trackGrp);
        trackFixturesGroup = trackGrp;

        const sbGrp = new THREE.Group();
        const sbFrameMat = new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          roughness: 0.4,
          metalness: 0.65,
        });
        const sbDiffMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveIntensity: 0,
          roughness: 0.25,
        });
        softboxDiffuserMat = sbDiffMat;

        [-sbSpread, sbSpread].forEach((sx, idx) => {
          const panel = new THREE.Group();
          panel.position.set(cx + sx, railY - 0.04, railZ + 0.28);
          panel.lookAt(cx, furnitureAimY, cz);
          const casing = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.48, 0.036), sbFrameMat);
          casing.userData.disposeMaterial = idx === 0;
          casing.raycast = noopRay;
          const diff = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.42), sbDiffMat);
          diff.position.z = 0.02;
          diff.userData.disposeMaterial = idx === 0;
          diff.raycast = noopRay;
          panel.add(casing, diff);
          sbGrp.add(panel);
        });
        luminairesGroup.add(sbGrp);
        softboxFixturesGroup = sbGrp;

        requestRender();
      };

      const syncEntities = () => {
        const { modules, roomFeatures, renderMode } = propsRef.current;

        // Modules
        const activeModIds = new Set(modules.map((m) => m.id));
        for (const [id, grp] of moduleMeshes.entries()) {
          if (!activeModIds.has(id)) {
            modulesGroup.remove(grp);
            grp.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                if (!obj.userData?.isSharedGeo) {
                  (obj as THREE.Mesh).geometry?.dispose();
                }
                if (obj.userData?.disposeMaterial && (obj as THREE.Mesh).material) {
                  const mat = (obj as THREE.Mesh).material;
                  if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
                  else mat.dispose();
                }
              }
            });
            moduleMeshes.delete(id);
          }
        }

        for (const mod of modules) {
          const bodyMeta = renderMode === 'realistic' ? getEffectivePhotoSheetMeta(mod.bodyMaterialId) : undefined;
          const frontMeta = renderMode === 'realistic' ? getEffectivePhotoSheetMeta(mod.frontMaterialId) : undefined;
          const topMeta = renderMode === 'realistic' ? getEffectivePhotoSheetMeta(mod.topMaterialId) : undefined;
          const sheetCutSig =
            renderMode === 'realistic'
              ? [
                  bodyMeta ? `${bodyMeta.sheetWidthMm}x${bodyMeta.sheetLengthMm}` : '',
                  frontMeta ? `${frontMeta.sheetWidthMm}x${frontMeta.sheetLengthMm}` : '',
                  topMeta ? `${topMeta.sheetWidthMm}x${topMeta.sheetLengthMm}` : '',
                ].join('|')
              : '';
          const sig = JSON.stringify([
            renderMode,
            mod.kind,
            mod.w,
            mod.h,
            mod.d,
            mod.thickness,
            mod.frontStyle ?? 'profile-classic',
            mod.frontProfileId ?? 'fiesta-classic',
            mod.edgeConfig ? JSON.stringify(mod.edgeConfig) : '',
            mod.bodyMaterialId,
            mod.frontMaterialId,
            mod.topMaterialId,
            sheetCutSig,
            mod.doorCount,
            mod.drawerCount,
            mod.shelfCount,
            mod.hasCountertop,
            mod.hasPlinth,
            mod.hasRod,
            mod.hasSink,
            mod.hasOven,
            Boolean(mod.hasBacklight),
            mod.y > 900,
          ]);

          let grp = moduleMeshes.get(mod.id);
          if (!grp || grp.userData.signature !== sig) {
            if (grp) {
              modulesGroup.remove(grp);
              grp.traverse((obj) => {
                if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                  if (!obj.userData?.isSharedGeo) {
                    (obj as THREE.Mesh).geometry?.dispose();
                  }
                  if (obj.userData?.disposeMaterial && (obj as THREE.Mesh).material) {
                    const mat = (obj as THREE.Mesh).material;
                    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
                    else mat.dispose();
                  }
                }
              });
            }
            grp = buildFurnitureGroup(mod, maxAnisotropy, renderMode);
            grp.userData.signature = sig;
            moduleMeshes.set(mod.id, grp);
            modulesGroup.add(grp);
          }

          const activeSwap = engineRef.current?.swapAnim;
          const isSwapAnimating =
            activeSwap !== null &&
            activeSwap !== undefined &&
            (mod.id === activeSwap.idA ||
              mod.id === activeSwap.idB ||
              Boolean(activeSwap.extraAnims?.some((ea) => ea.id === mod.id)));
          const isAssemblingThis =
            engineRef.current?.isAssemblingModule(mod.id) ||
            engineRef.current?.pendingAssemblyModuleId === mod.id;
          if (isAssemblingThis) {
            grp.visible = Boolean(assemblySession && assemblySession.moduleId === mod.id) && mod.visible;
          } else {
            grp.visible = mod.visible;
            if (!isSwapAnimating) {
              grp.position.set(mod.x * MM_TO_M, mod.y * MM_TO_M, mod.z * MM_TO_M);
              grp.rotation.set(0, THREE.MathUtils.degToRad(mod.rotationY), 0);
            }
          }
        }
        if (engineRef.current?.jsonScenarioDirector?.isActive()) {
          engineRef.current.jsonScenarioDirector.rebindModuleGroups();
        }

        // Room Features (Doors, Windows, Communications)
        const activeFeatIds = new Set(roomFeatures.map((f) => f.id));
        for (const [id, grp] of featureMeshes.entries()) {
          if (!activeFeatIds.has(id)) {
            featuresGroup.remove(grp);
            grp.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                (obj as THREE.Mesh).geometry?.dispose();
                if (obj.userData?.disposeMaterial && (obj as THREE.Mesh).material) {
                  const mat = (obj as THREE.Mesh).material;
                  if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
                  else mat.dispose();
                }
              }
            });
            featureMeshes.delete(id);
          }
        }

        for (const feat of roomFeatures) {
          const sig = JSON.stringify([renderMode, feat.kind, feat.w, feat.h, feat.d]);
          let grp = featureMeshes.get(feat.id);
          if (!grp || grp.userData.signature !== sig) {
            if (grp) {
              featuresGroup.remove(grp);
              grp.traverse((obj) => {
                if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                  (obj as THREE.Mesh).geometry?.dispose();
                  if (obj.userData?.disposeMaterial && (obj as THREE.Mesh).material) {
                    const mat = (obj as THREE.Mesh).material;
                    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
                    else mat.dispose();
                  }
                }
              });
            }
            grp = buildRoomFeatureGroup(feat, renderMode);
            grp.userData.signature = sig;
            featureMeshes.set(feat.id, grp);
            featuresGroup.add(grp);
          }
          grp.visible = feat.visible;
          grp.position.set(feat.x * MM_TO_M, feat.y * MM_TO_M, feat.z * MM_TO_M);
          grp.rotation.set(0, THREE.MathUtils.degToRad(feat.rotationY), 0);
        }

        requestRender();
      };

      const updateGizmoAndDims = () => {
        const {
          modules,
          roomFeatures,
          selectedId,
          selectedType,
          collisionDetection,
          showDimensions,
        } = propsRef.current;
        disposeGroupChildren(gizmoGroup);
        disposeGroupChildren(dimsGroup);

        const collidingIds = collisionDetection ? findAllCollidingIds(modules) : new Set<string>();

        for (const cid of collidingIds) {
          if (selectedType === 'module' && cid === selectedId) continue;
          const m = modules.find((x) => x.id === cid);
          if (!m || !m.visible) continue;
          const warnGizmo = buildSelectionGizmo(m.w, m.h, m.d, true);
          warnGizmo.position.set(m.x * MM_TO_M, m.y * MM_TO_M, m.z * MM_TO_M);
          warnGizmo.rotation.set(0, THREE.MathUtils.degToRad(m.rotationY), 0);
          gizmoGroup.add(warnGizmo);
        }

        const selEntity =
          selectedType === 'feature'
            ? roomFeatures.find((f) => f.id === selectedId)
            : modules.find((m) => m.id === selectedId);

        if (selEntity && selEntity.visible) {
          const isColliding = selectedType === 'module' && collidingIds.has(selEntity.id);
          const accent = selectedType === 'feature' ? 0x059669 : undefined;
          const g = buildSelectionGizmo(selEntity.w, selEntity.h, selEntity.d, isColliding, accent);
          g.position.set(selEntity.x * MM_TO_M, selEntity.y * MM_TO_M, selEntity.z * MM_TO_M);
          g.rotation.set(0, THREE.MathUtils.degToRad(selEntity.rotationY), 0);
          gizmoGroup.add(g);

          if (showDimensions) {
            const dimGroup = new THREE.Group();
            dimGroup.position.set(
              selEntity.x * MM_TO_M,
              selEntity.y * MM_TO_M,
              selEntity.z * MM_TO_M,
            );
            dimGroup.rotation.set(0, THREE.MathUtils.degToRad(selEntity.rotationY), 0);

            const w = selEntity.w * MM_TO_M;
            const h = selEntity.h * MM_TO_M;
            const d = selEntity.d * MM_TO_M;
            const colorHex = selectedType === 'feature' ? 0x047857 : 0x1d4ed8;
            const colorCss = selectedType === 'feature' ? '#047857' : '#1d4ed8';
            const upVec = new THREE.Vector3(0, 1, 0);

            const addAutoGostDim = (
              a1: THREE.Vector3,
              a2: THREE.Vector3,
              b1: THREE.Vector3,
              b2: THREE.Vector3,
              extN: THREE.Vector3,
              textStr: string,
              textOffset: THREE.Vector3,
            ) => {
              const lMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
              const eMat = new THREE.LineBasicMaterial({
                color: colorHex,
                depthTest: false,
                transparent: true,
                opacity: 0.78,
              });
              const mainLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([b1, b2]), lMat);
              mainLine.renderOrder = 19;
              mainLine.userData.disposeMaterial = true;
              const extEnd1 = b1.clone().addScaledVector(extN, 0.024);
              const extEnd2 = b2.clone().addScaledVector(extN, 0.024);
              const ext1 = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a1, extEnd1]), eMat);
              const ext2 = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a2, extEnd2]), eMat);
              ext1.renderOrder = 18;
              ext2.renderOrder = 18;
              ext1.userData.disposeMaterial = true;
              dimGroup.add(mainLine, ext1, ext2);

              const dir = new THREE.Vector3().subVectors(b2, b1).normalize();
              const arrowGeo = new THREE.ConeGeometry(0.01, 0.044, 8);
              arrowGeo.translate(0, -0.022, 0);
              const arrowMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
              const arr2 = new THREE.Mesh(arrowGeo, arrowMat);
              arr2.position.copy(b2);
              arr2.quaternion.setFromUnitVectors(upVec, dir);
              arr2.renderOrder = 20;
              arr2.userData.disposeMaterial = true;
              const arr1 = new THREE.Mesh(arrowGeo.clone(), arrowMat);
              arr1.position.copy(b1);
              arr1.quaternion.setFromUnitVectors(upVec, dir.clone().negate());
              arr1.renderOrder = 20;
              dimGroup.add(arr1, arr2);

              const sp = makeGostDimTextSprite(textStr, colorCss);
              sp.position.copy(b1).add(b2).multiplyScalar(0.5).add(textOffset);
              dimGroup.add(sp);
            };

            addAutoGostDim(
              new THREE.Vector3(-w / 2, h, d / 2),
              new THREE.Vector3(w / 2, h, d / 2),
              new THREE.Vector3(-w / 2, h + 0.085, d / 2),
              new THREE.Vector3(w / 2, h + 0.085, d / 2),
              new THREE.Vector3(0, 1, 0),
              `${selEntity.w}`,
              new THREE.Vector3(0, 0.038, 0),
            );

            addAutoGostDim(
              new THREE.Vector3(w / 2, 0, d / 2),
              new THREE.Vector3(w / 2, h, d / 2),
              new THREE.Vector3(w / 2 + 0.085, 0, d / 2),
              new THREE.Vector3(w / 2 + 0.085, h, d / 2),
              new THREE.Vector3(1, 0, 0),
              `${selEntity.h}`,
              new THREE.Vector3(0.068, 0, 0),
            );

            addAutoGostDim(
              new THREE.Vector3(w / 2, 0.02, -d / 2),
              new THREE.Vector3(w / 2, 0.02, d / 2),
              new THREE.Vector3(w / 2 + 0.085, 0.02, -d / 2),
              new THREE.Vector3(w / 2 + 0.085, 0.02, d / 2),
              new THREE.Vector3(1, 0, 0),
              `${selEntity.d}`,
              new THREE.Vector3(0.068, 0.032, 0),
            );

            dimsGroup.add(dimGroup);
          }
        }

        requestRender();
      };

      const updateCustomDims = (previewEnd: { x: number; y: number; z: number } | null = null) => {
        const { customDimensions, showDimensions, renderMode, section, modules } = propsRef.current;
        const eng = engineRef.current;
        disposeGroupChildren(customDimsGroup);

        const hitCylGeoMat = new THREE.MeshBasicMaterial({ visible: false });
        const upY = new THREE.Vector3(0, 1, 0);

        const addArrow = (
          tip: THREE.Vector3,
          dirUnit: THREE.Vector3,
          colorHex: number,
          lenM = 0.044,
        ) => {
          const arrowGeo = new THREE.ConeGeometry(lenM * 0.21, lenM, 8);
          arrowGeo.translate(0, -lenM * 0.5, 0);
          const arrowMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
          const m = new THREE.Mesh(arrowGeo, arrowMat);
          m.position.copy(tip);
          m.quaternion.setFromUnitVectors(upY, dirUnit);
          m.renderOrder = 20;
          m.userData.disposeMaterial = true;
          customDimsGroup.add(m);
        };

        const addHitCylinder = (a: THREE.Vector3, b: THREE.Vector3, dimId?: string) => {
          if (!dimId) return;
          const segVec = new THREE.Vector3().subVectors(b, a);
          const segLen = segVec.length();
          if (segLen < 0.01) return;
          const hitCyl = new THREE.Mesh(
            new THREE.CylinderGeometry(0.04, 0.04, segLen, 6),
            hitCylGeoMat,
          );
          hitCyl.position.addVectors(a, b).multiplyScalar(0.5);
          hitCyl.quaternion.setFromUnitVectors(upY, segVec.normalize());
          hitCyl.userData.customDimId = dimId;
          customDimsGroup.add(hitCyl);
        };

        const computeTextLiftDir = (dir: THREE.Vector3): THREE.Vector3 => {
          // Match 2D GOST: horizontal text sits UP (+Y), vertical text sits LEFT (-X / camera-left)
          const cam = eng?.activeCam;
          if (Math.abs(dir.y) > 0.72) {
            if (cam) {
              const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
              const left = camRight.clone().negate();
              left.y = 0;
              if (left.lengthSq() > 0.01) return left.normalize().multiplyScalar(0.062);
            }
            return new THREE.Vector3(-0.062, 0, 0);
          }
          return new THREE.Vector3(0, 0.036, 0);
        };

        const drawGostLinear = (
          p1: { x: number; y: number; z: number },
          p2: { x: number; y: number; z: number },
          colorHex: number,
          colorCss: string,
          offsetVec?: { x: number; y: number; z: number },
          offsetMm = 0,
          customText?: string,
          dimId?: string,
          isSelected = false,
        ) => {
          const raw1 = new THREE.Vector3(p1.x * MM_TO_M, p1.y * MM_TO_M, p1.z * MM_TO_M);
          const raw2 = new THREE.Vector3(p2.x * MM_TO_M, p2.y * MM_TO_M, p2.z * MM_TO_M);
          const distMm = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z));
          if (distMm < 2) return;

          const offVecM = offsetVec
            ? new THREE.Vector3(offsetVec.x, offsetVec.y, offsetVec.z)
                .normalize()
                .multiplyScalar(offsetMm * MM_TO_M)
            : new THREE.Vector3();

          const v1 = raw1.clone().add(offVecM);
          const v2 = raw2.clone().add(offVecM);
          const segVec = new THREE.Vector3().subVectors(v2, v1);
          const segLenM = segVec.length();
          if (segLenM < 0.002) return;
          const uDir = segVec.clone().normalize();

          const mat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v1, v2]), mat);
          line.renderOrder = 19;
          line.userData.disposeMaterial = true;
          customDimsGroup.add(line);

          if (isSelected) {
            const hlMat = new THREE.LineBasicMaterial({
              color: 0xfb923c,
              depthTest: false,
              transparent: true,
              opacity: 0.45,
            });
            const hlOff = new THREE.Vector3(0, 0.005, 0);
            const hl = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([v1.clone().add(hlOff), v2.clone().add(hlOff)]),
              hlMat,
            );
            hl.renderOrder = 18;
            hl.userData.disposeMaterial = true;
            customDimsGroup.add(hl);
          }

          if (offVecM.lengthSq() > 1e-5) {
            const extMat = new THREE.LineBasicMaterial({
              color: colorHex,
              depthTest: false,
              transparent: true,
              opacity: 0.78,
            });
            const protrude = offVecM.clone().normalize().multiplyScalar(0.024);
            const ext1 = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([raw1, v1.clone().add(protrude)]),
              extMat,
            );
            const ext2 = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([raw2, v2.clone().add(protrude)]),
              extMat,
            );
            ext1.renderOrder = 18;
            ext2.renderOrder = 18;
            ext1.userData.disposeMaterial = true;
            customDimsGroup.add(ext1, ext2);
          }

          // Sharp GOST arrowheads (pointing outward for normal spans, inward outside if very short)
          const outsideText = segLenM < 0.085;
          if (!outsideText) {
            addArrow(v1, uDir.clone().negate(), colorHex);
            addArrow(v2, uDir, colorHex);
          } else {
            addArrow(v1, uDir, colorHex, 0.034);
            addArrow(v2, uDir.clone().negate(), colorHex, 0.034);
          }

          addHitCylinder(v1, v2, dimId);

          const lift = computeTextLiftDir(uDir);
          const mid = v1.clone().add(v2).multiplyScalar(0.5).add(outsideText ? lift.clone().multiplyScalar(1.15) : lift);
          const label = customText || `${distMm}`;
          const sprite = makeGostDimTextSprite(label, colorCss);
          sprite.position.copy(mid);
          if (dimId) sprite.userData.customDimId = dimId;
          customDimsGroup.add(sprite);
        };

        const drawGostChain = (
          pts: Array<{ x: number; y: number; z: number }>,
          colorHex: number,
          colorCss: string,
          offsetVec?: { x: number; y: number; z: number },
          offsetMm = 0,
          dimId?: string,
        ) => {
          if (pts.length < 2) return;
          const p0 = new THREE.Vector3(pts[0].x * MM_TO_M, pts[0].y * MM_TO_M, pts[0].z * MM_TO_M);
          const pLast = new THREE.Vector3(
            pts[pts.length - 1].x * MM_TO_M,
            pts[pts.length - 1].y * MM_TO_M,
            pts[pts.length - 1].z * MM_TO_M,
          );
          const refVec = new THREE.Vector3().subVectors(pLast, p0);
          const uDir =
            refVec.lengthSq() > 1e-6
              ? refVec.clone().normalize()
              : new THREE.Vector3(1, 0, 0);
          const offVecM = offsetVec
            ? new THREE.Vector3(offsetVec.x, offsetVec.y, offsetVec.z)
                .normalize()
                .multiplyScalar(offsetMm * MM_TO_M)
            : new THREE.Vector3();
          const lineOrigin = p0.clone().add(offVecM);

          const proj = pts.map((pt) => {
            const raw = new THREE.Vector3(pt.x * MM_TO_M, pt.y * MM_TO_M, pt.z * MM_TO_M);
            const t = new THREE.Vector3().subVectors(raw, p0).dot(uDir);
            return {
              pt,
              raw,
              onLine: lineOrigin.clone().addScaledVector(uDir, t),
            };
          });

          if (offVecM.lengthSq() > 1e-5) {
            const extMat = new THREE.LineBasicMaterial({
              color: colorHex,
              depthTest: false,
              transparent: true,
              opacity: 0.78,
            });
            const extNorm = offVecM.clone().normalize().multiplyScalar(0.024);
            proj.forEach((pp, i) => {
              const extLine = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([pp.raw, pp.onLine.clone().add(extNorm)]),
                extMat,
              );
              extLine.renderOrder = 18;
              if (i === 0) extLine.userData.disposeMaterial = true;
              customDimsGroup.add(extLine);
            });
          }

          const lineMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
          const lift = computeTextLiftDir(uDir);
          for (let i = 0; i < proj.length - 1; i++) {
            const a = proj[i];
            const b = proj[i + 1];
            const distMm = Math.round(
              Math.hypot(b.pt.x - a.pt.x, b.pt.y - a.pt.y, b.pt.z - a.pt.z),
            );
            if (distMm < 2) continue;
            const seg = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([a.onLine, b.onLine]),
              lineMat.clone(),
            );
            seg.renderOrder = 19;
            seg.userData.disposeMaterial = true;
            customDimsGroup.add(seg);
            const segDir = new THREE.Vector3().subVectors(b.onLine, a.onLine).normalize();
            addArrow(a.onLine, segDir.clone().negate(), colorHex);
            addArrow(b.onLine, segDir, colorHex);
            addHitCylinder(a.onLine, b.onLine, dimId);

            const sp = makeGostDimTextSprite(`${distMm}`, colorCss);
            sp.position.copy(a.onLine).add(b.onLine).multiplyScalar(0.5).add(lift);
            if (dimId) sp.userData.customDimId = dimId;
            customDimsGroup.add(sp);
          }
        };

        const drawGostBaseline = (
          pts: Array<{ x: number; y: number; z: number }>,
          colorHex: number,
          colorCss: string,
          offsetVec?: { x: number; y: number; z: number },
          offsetMm = 60,
          dimId?: string,
        ) => {
          if (pts.length < 2) return;
          const p0 = new THREE.Vector3(pts[0].x * MM_TO_M, pts[0].y * MM_TO_M, pts[0].z * MM_TO_M);
          const pLast = new THREE.Vector3(
            pts[pts.length - 1].x * MM_TO_M,
            pts[pts.length - 1].y * MM_TO_M,
            pts[pts.length - 1].z * MM_TO_M,
          );
          const refVec = new THREE.Vector3().subVectors(pLast, p0);
          const uDir =
            refVec.lengthSq() > 1e-6
              ? refVec.clone().normalize()
              : new THREE.Vector3(1, 0, 0);
          const offVecM = offsetVec
            ? new THREE.Vector3(offsetVec.x, offsetVec.y, offsetVec.z)
                .normalize()
                .multiplyScalar(offsetMm * MM_TO_M)
            : new THREE.Vector3();
          const lineOrigin = p0.clone().add(offVecM);

          const proj = pts.map((pt) => {
            const raw = new THREE.Vector3(pt.x * MM_TO_M, pt.y * MM_TO_M, pt.z * MM_TO_M);
            const t = new THREE.Vector3().subVectors(raw, p0).dot(uDir);
            return {
              pt,
              raw,
              onLine: lineOrigin.clone().addScaledVector(uDir, t),
            };
          });

          const first = proj[0];
          const last = proj[proj.length - 1];
          const lineMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
          const sharedLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([first.onLine, last.onLine]),
            lineMat,
          );
          sharedLine.renderOrder = 19;
          sharedLine.userData.disposeMaterial = true;
          customDimsGroup.add(sharedLine);
          addHitCylinder(first.onLine, last.onLine, dimId);

          if (offVecM.lengthSq() > 1e-5) {
            const extMat = new THREE.LineBasicMaterial({
              color: colorHex,
              depthTest: false,
              transparent: true,
              opacity: 0.78,
            });
            const extNorm = offVecM.clone().normalize().multiplyScalar(0.024);
            proj.forEach((pp, i) => {
              const ext = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([pp.raw, pp.onLine.clone().add(extNorm)]),
                extMat,
              );
              ext.renderOrder = 18;
              if (i === 0) ext.userData.disposeMaterial = true;
              customDimsGroup.add(ext);
            });
          }

          // Hollow zero datum marker + "0"
          const zeroGeo = new THREE.SphereGeometry(0.014, 10, 10);
          const zeroMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
          const zeroMesh = new THREE.Mesh(zeroGeo, zeroMat);
          zeroMesh.position.copy(first.onLine);
          zeroMesh.renderOrder = 21;
          zeroMesh.userData.disposeMaterial = true;
          customDimsGroup.add(zeroMesh);

          const lift = computeTextLiftDir(uDir);
          const zeroSp = makeGostDimTextSprite('0', colorCss, 0.9);
          zeroSp.position.copy(first.onLine).add(lift);
          customDimsGroup.add(zeroSp);

          for (let i = 1; i < proj.length; i++) {
            const pp = proj[i];
            const sVec = new THREE.Vector3().subVectors(pp.onLine, first.onLine);
            if (sVec.lengthSq() < 1e-6) continue;
            const sDir = sVec.normalize();
            addArrow(pp.onLine, sDir, colorHex);
            const val = Math.round(
              Math.hypot(
                pp.pt.x - first.pt.x,
                pp.pt.y - first.pt.y,
                pp.pt.z - first.pt.z,
              ),
            );
            const sp = makeGostDimTextSprite(`${val}`, colorCss);
            sp.position.copy(pp.onLine).addScaledVector(sDir, -0.052).add(lift);
            if (dimId) sp.userData.customDimId = dimId;
            customDimsGroup.add(sp);
          }
        };

        const drawGostRadialOrDiameter = (
          p1: { x: number; y: number; z: number },
          p2: { x: number; y: number; z: number },
          isDiameter: boolean,
          colorHex: number,
          colorCss: string,
          customText?: string,
          dimId?: string,
        ) => {
          const c = new THREE.Vector3(p1.x * MM_TO_M, p1.y * MM_TO_M, p1.z * MM_TO_M);
          const rim = new THREE.Vector3(p2.x * MM_TO_M, p2.y * MM_TO_M, p2.z * MM_TO_M);
          const dVec = new THREE.Vector3().subVectors(rim, c);
          const rM = dVec.length();
          if (rM < 0.004) return;
          const u = dVec.clone().normalize();
          const distMm = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z));
          const label = customText
            ? customText.replace(/\s*мм$/i, '')
            : isDiameter
              ? `Ø${distMm * 2}`
              : `R${distMm}`;

          const lineMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
          const camRight = eng?.activeCam
            ? new THREE.Vector3(1, 0, 0).applyQuaternion(eng.activeCam.quaternion)
            : new THREE.Vector3(1, 0, 0);
          camRight.y = 0;
          if (camRight.lengthSq() < 0.01) camRight.set(1, 0, 0);
          camRight.normalize();
          const shelfSign = u.dot(camRight) >= 0 ? 1 : -1;
          const shelfDir = camRight.clone().multiplyScalar(shelfSign);

          if (!isDiameter) {
            const cDot = new THREE.Mesh(
              new THREE.SphereGeometry(0.01, 8, 8),
              new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false }),
            );
            cDot.position.copy(c);
            cDot.renderOrder = 20;
            cDot.userData.disposeMaterial = true;
            customDimsGroup.add(cDot);

            const tipEnd = rM < 0.09 ? rim.clone().addScaledVector(u, 0.09) : rim.clone();
            const shelfEnd = tipEnd.clone().addScaledVector(shelfDir, 0.14);
            const rLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([c, tipEnd, shelfEnd]),
              lineMat,
            );
            rLine.renderOrder = 19;
            rLine.userData.disposeMaterial = true;
            customDimsGroup.add(rLine);
            addArrow(rim, u, colorHex);
            addHitCylinder(c, tipEnd, dimId);
            addHitCylinder(tipEnd, shelfEnd, dimId);

            const sp = makeGostDimTextSprite(label, colorCss);
            sp.position.copy(tipEnd).add(shelfEnd).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.032, 0));
            if (dimId) sp.userData.customDimId = dimId;
            customDimsGroup.add(sp);
          } else {
            const opp = c.clone().sub(dVec);
            const leadEnd = rim.clone().addScaledVector(u, 0.08);
            const shelfEnd = leadEnd.clone().addScaledVector(shelfDir, 0.15);

            // Dashed reference circle perpendicular to view/plane
            const perpA = u.clone();
            const tmp = Math.abs(perpA.y) < 0.85 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
            const perpB = new THREE.Vector3().crossVectors(perpA, tmp).normalize();
            const circPts: THREE.Vector3[] = [];
            for (let s = 0; s <= 40; s++) {
              const ang = (s / 40) * Math.PI * 2;
              circPts.push(
                c
                  .clone()
                  .addScaledVector(perpA, Math.cos(ang) * rM)
                  .addScaledVector(perpB, Math.sin(ang) * rM),
              );
            }
            const circLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(circPts),
              new THREE.LineDashedMaterial({
                color: colorHex,
                dashSize: 0.025,
                gapSize: 0.018,
                transparent: true,
                opacity: 0.48,
                depthTest: false,
              }),
            );
            circLine.computeLineDistances();
            circLine.renderOrder = 18;
            circLine.userData.disposeMaterial = true;
            customDimsGroup.add(circLine);

            const dLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([opp, leadEnd, shelfEnd]),
              lineMat,
            );
            dLine.renderOrder = 19;
            dLine.userData.disposeMaterial = true;
            customDimsGroup.add(dLine);
            addArrow(rim, u, colorHex);
            addArrow(opp, u.clone().negate(), colorHex);
            addHitCylinder(opp, leadEnd, dimId);
            addHitCylinder(leadEnd, shelfEnd, dimId);

            const sp = makeGostDimTextSprite(label, colorCss);
            sp.position.copy(leadEnd).add(shelfEnd).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.032, 0));
            if (dimId) sp.userData.customDimId = dimId;
            customDimsGroup.add(sp);
          }
        };

        const drawGostCallout = (
          p1: { x: number; y: number; z: number },
          colorHex: number,
          colorCss: string,
          offsetVec?: { x: number; y: number; z: number },
          offsetMm = 30,
          customText?: string,
          dimId?: string,
        ) => {
          const anchor = new THREE.Vector3(p1.x * MM_TO_M, p1.y * MM_TO_M, p1.z * MM_TO_M);
          const offDir = offsetVec
            ? new THREE.Vector3(offsetVec.x, offsetVec.y, offsetVec.z).normalize()
            : new THREE.Vector3(1, 0.25, 0).normalize();
          const elbow = anchor.clone().addScaledVector(offDir, Math.max(18, offsetMm) * MM_TO_M);
          const shelfHorizSign = offDir.x >= -0.05 ? 1 : -1;
          const shelfEnd = elbow.clone().add(new THREE.Vector3(shelfHorizSign * 0.055, 0, 0));

          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(0.0085, 8, 8),
            new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false }),
          );
          dot.position.copy(anchor);
          dot.renderOrder = 20;
          dot.userData.disposeMaterial = true;
          customDimsGroup.add(dot);

          const cMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
          const cLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([anchor, elbow, shelfEnd]),
            cMat,
          );
          cLine.renderOrder = 19;
          cLine.userData.disposeMaterial = true;
          customDimsGroup.add(cLine);

          addHitCylinder(anchor, elbow, dimId);
          addHitCylinder(elbow, shelfEnd, dimId);

          const sp = makeGostDimTextSprite(customText || '16', colorCss, 0.88);
          sp.position.copy(elbow).add(shelfEnd).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.022, 0));
          if (dimId) sp.userData.customDimId = dimId;
          customDimsGroup.add(sp);
        };

        const activeDimId = selectedDimIdRef.current;
        const viewShowsInternals =
          renderMode === 'translucent' || renderMode === 'wireframe' || Boolean(section.enabled);
        const modById = new Map(modules.map((m) => [m.id, m]));

        if (showDimensions) {
          for (const d of customDimensions) {
            if (d.isInterior && !viewShowsInternals && d.moduleId) {
              const hostMod = modById.get(d.moduleId);
              if (hostMod && (hostMod.doorCount > 0 || hostMod.drawerCount > 0)) {
                continue;
              }
            }
            const isSel = activeDimId === d.id;
            const colorHex = isSel ? 0xea580c : 0x1d4ed8;
            const colorCss = isSel ? '#ea580c' : '#1d4ed8';

            if (d.kind === 'callout') {
              drawGostCallout(d.p1, colorHex, colorCss, d.offsetVec, d.offsetMm ?? 30, d.customText, d.id);
              continue;
            }

            if (d.kind === 'radial' || d.kind === 'diameter') {
              drawGostRadialOrDiameter(
                d.p1,
                d.p2,
                d.kind === 'diameter',
                colorHex,
                colorCss,
                d.customText,
                d.id,
              );
              continue;
            }

            if (d.points && d.points.length >= 2) {
              if (d.kind === 'baseline') {
                drawGostBaseline(d.points, colorHex, colorCss, d.offsetVec, d.offsetMm ?? 60, d.id);
              } else {
                drawGostChain(d.points, colorHex, colorCss, d.offsetVec, d.offsetMm ?? 0, d.id);
              }
              continue;
            }

            drawGostLinear(
              d.p1,
              d.p2,
              colorHex,
              colorCss,
              d.offsetVec,
              d.offsetMm ?? 0,
              d.customText?.replace(/\s*мм$/i, ''),
              d.id,
              isSel,
            );
          }
        }

        // Live drafts & previews
        if (eng) {
          const activeMode = propsRef.current.dimToolMode ?? 'linear';
          if (eng.dimStartPoint && eng.dimEndPoint) {
            drawGostLinear(
              eng.dimStartPoint,
              eng.dimEndPoint,
              0xea580c,
              '#ea580c',
              eng.dimOffsetVec ?? undefined,
              eng.dimOffsetMm,
            );
          } else if (eng.dimChainPts.length > 0 && previewEnd) {
            const pts = [...eng.dimChainPts, previewEnd];
            if (activeMode === 'baseline') {
              drawGostBaseline(
                pts,
                0xea580c,
                '#ea580c',
                eng.dimOffsetVec ?? undefined,
                eng.dimOffsetMm || 60,
              );
            } else {
              drawGostChain(
                pts,
                0xea580c,
                '#ea580c',
                eng.dimOffsetVec ?? undefined,
                eng.dimOffsetMm,
              );
            }
          } else if (eng.dimStartPoint && previewEnd) {
            if (activeMode === 'radial' || activeMode === 'diameter') {
              drawGostRadialOrDiameter(
                eng.dimStartPoint,
                previewEnd,
                activeMode === 'diameter',
                0xea580c,
                '#ea580c',
              );
            } else {
              drawGostLinear(
                eng.dimStartPoint,
                previewEnd,
                0xea580c,
                '#ea580c',
                eng.dimOffsetVec ?? undefined,
                eng.dimOffsetMm,
              );
            }
          }

          if (eng.rapidOverallPreview) {
            const rp = eng.rapidOverallPreview;
            drawGostLinear(rp.p1, rp.p2, 0xea580c, '#ea580c', rp.offsetVec, rp.offsetMm);
          }

          if (eng.rapidInteriorPreview) {
            const ri = eng.rapidInteriorPreview;
            const probeMat = new THREE.LineDashedMaterial({
              color: 0xea580c,
              dashSize: 0.024,
              gapSize: 0.014,
              depthTest: false,
            });
            const probeLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(
                  ri.probeStart.x * MM_TO_M,
                  ri.probeStart.y * MM_TO_M,
                  ri.probeStart.z * MM_TO_M,
                ),
                new THREE.Vector3(
                  ri.probeEnd.x * MM_TO_M,
                  ri.probeEnd.y * MM_TO_M,
                  ri.probeEnd.z * MM_TO_M,
                ),
              ]),
              probeMat,
            );
            probeLine.computeLineDistances();
            probeLine.renderOrder = 21;
            probeLine.userData.disposeMaterial = true;
            customDimsGroup.add(probeLine);

            // Render each gapped clear-space dimension along shelf boundary with sequential cascade reveal
            const nowAnim = performance.now();
            const baseAnim = ri.animStart ?? nowAnim - 1000;
            ri.segments.forEach((seg, idx) => {
              const tStart = baseAnim + idx * 65;
              if (nowAnim < tStart) return;
              const isAppearing = nowAnim < tStart + 140;
              drawGostLinear(
                seg.p1,
                seg.p2,
                isAppearing ? 0xea580c : 0x1d4ed8,
                isAppearing ? '#ea580c' : '#1d4ed8',
                ri.offsetVec,
                0,
              );
            });
            if (ri.liveTail) {
              drawGostLinear(
                ri.liveTail.p1,
                ri.liveTail.p2,
                0xea580c,
                '#ea580c',
                ri.offsetVec,
                0,
              );
            }
          }

          // Smooth sequential cascade animation for row-level chain dimensions
          if (eng.cascadeAnims.length > 0) {
            const now = performance.now();
            for (const anim of eng.cascadeAnims) {
              if (now < anim.startTime) continue;
              const t = Math.min(1, (now - anim.startTime) / anim.duration);
              const eased = 1 - Math.pow(1 - t, 3);
              const curOff = Math.max(8, Math.round(anim.targetOffsetMm * eased));
              drawGostLinear(anim.p1, anim.p2, 0x2563eb, '#2563eb', anim.offsetVec, curOff);
            }
          }
        }

        requestRender();
      };

      const updateSnapGuides = (guides: SnapGuide[]) => {
        disposeGroupChildren(guidesGroup);
        if (guides.length === 0) {
          requestRender();
          return;
        }

        const guideMat = new THREE.LineBasicMaterial({
          color: 0xef4444,
          depthTest: false,
        });

        for (const g of guides) {
          const pts: THREE.Vector3[] = [];
          const val = g.valueMm * MM_TO_M;
          const a1 = g.minA * MM_TO_M;
          const a2 = g.maxA * MM_TO_M;
          const b = g.constB * MM_TO_M;

          if (g.axis === 'x') {
            pts.push(new THREE.Vector3(val, b, a1), new THREE.Vector3(val, b, a2));
            pts.push(new THREE.Vector3(val, 0.01, a1), new THREE.Vector3(val, 2.5, a1));
          } else if (g.axis === 'z') {
            pts.push(new THREE.Vector3(a1, b, val), new THREE.Vector3(a2, b, val));
            pts.push(new THREE.Vector3(a1, 0.01, val), new THREE.Vector3(a1, 2.5, val));
          } else {
            pts.push(new THREE.Vector3(a1, val, b), new THREE.Vector3(a2, val, b));
          }

          const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), guideMat);
          line.renderOrder = 15;
          guidesGroup.add(line);
        }

        requestRender();
      };

      const LOCAL_BOX_CORNERS: ReadonlyArray<readonly [number, number, number]> = [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
      ];
      const LOCAL_BOX_EDGES: ReadonlyArray<readonly [number, number]> = [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [4, 5],
        [5, 6],
        [6, 7],
        [7, 4],
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
      ];

      const updateSectionVisuals = () => {
        const { section, renderMode } = propsRef.current;
        disposeGroupChildren(sectionCapGroup);
        disposeGroupChildren(sectionContoursGroup);
        disposeGroupChildren(sectionHelperGroup);

        if (!section.enabled) {
          sharedSectionClipPlanes[0].set(new THREE.Vector3(0, 1, 0), 1e6);
          sectionShaderUniforms.uLocalCutEnabled.value = 0;
          sectionShaderUniforms.uSectionAnyEnabled.value = 0;
          syncSectionMaterialsSide(false, scene);
          requestRender();
          return;
        }

        sectionShaderUniforms.uSectionAnyEnabled.value = 1;
        syncSectionMaterialsSide(true, scene);
        const noopRay = () => {};

        if (section.mode === 'plane') {
          sectionShaderUniforms.uLocalCutEnabled.value = 0;
          const eff = getEffectiveSectionPlane(section);
          const normal = new THREE.Vector3(eff.nx, eff.ny, eff.nz).normalize();
          const pointM = new THREE.Vector3(eff.px * MM_TO_M, eff.py * MM_TO_M, eff.pz * MM_TO_M);
          sharedSectionClipPlanes[0].setFromNormalAndCoplanarPoint(normal, pointM);

          // Orthonormal basis on the cut plane for 45-degree hatch UV alignment
          const refAxis =
            Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
          const tangentT = new THREE.Vector3().crossVectors(normal, refAxis).normalize();
          const tangentB = new THREE.Vector3().crossVectors(normal, tangentT).normalize();
          const capOffset = normal.clone().multiplyScalar(0.0007);

          const intersectMeshBox = (mesh: THREE.Mesh) => {
            const dims = mesh.userData.boxDimsMm as { w: number; h: number; d: number } | undefined;
            if (!dims) return;
            const hx = dims.w * 0.5 * MM_TO_M;
            const hy = dims.h * 0.5 * MM_TO_M;
            const hz = dims.d * 0.5 * MM_TO_M;

            const corners: THREE.Vector3[] = [];
            const dists: number[] = [];
            for (const [sx, sy, sz] of LOCAL_BOX_CORNERS) {
              const wp = new THREE.Vector3(sx * hx, sy * hy, sz * hz).applyMatrix4(mesh.matrixWorld);
              corners.push(wp);
              dists.push(wp.clone().sub(pointM).dot(normal));
            }

            const hits: THREE.Vector3[] = [];
            const pushUnique = (pt: THREE.Vector3) => {
              for (const existing of hits) {
                if (existing.distanceToSquared(pt) < 1e-6) return;
              }
              hits.push(pt);
            };

            for (const [ia, ib] of LOCAL_BOX_EDGES) {
              const da = dists[ia];
              const db = dists[ib];
              const ca = corners[ia];
              const cb = corners[ib];
              if (Math.abs(da) < 1e-4) pushUnique(ca.clone());
              if (Math.abs(db) < 1e-4) pushUnique(cb.clone());
              if ((da > 1e-4 && db < -1e-4) || (da < -1e-4 && db > 1e-4)) {
                const t = da / (da - db);
                pushUnique(new THREE.Vector3().lerpVectors(ca, cb, t));
              }
            }

            if (hits.length < 3) return;

            const centroid = new THREE.Vector3();
            for (const h of hits) centroid.add(h);
            centroid.divideScalar(hits.length);

            const sorted = hits
              .map((h) => {
                const rel = h.clone().sub(centroid);
                return {
                  h,
                  angle: Math.atan2(rel.dot(tangentB), rel.dot(tangentT)),
                };
              })
              .sort((a, b) => a.angle - b.angle)
              .map((item) => item.h.add(capOffset));

            if (renderMode !== 'wireframe') {
              const positions: number[] = [];
              const uvs: number[] = [];
              const uvScale = 4.2;
              for (let i = 1; i < sorted.length - 1; i++) {
                const tri = [sorted[0], sorted[i], sorted[i + 1]];
                for (const p of tri) {
                  positions.push(p.x, p.y, p.z);
                  uvs.push(p.dot(tangentT) * uvScale, p.dot(tangentB) * uvScale);
                }
              }
              const capGeo = new THREE.BufferGeometry();
              capGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
              capGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
              capGeo.computeVertexNormals();
              const capMesh = new THREE.Mesh(capGeo, hatchCapMat);
              capMesh.raycast = noopRay;
              capMesh.renderOrder = 5;
              sectionCapGroup.add(capMesh);
            }

            const loopGeo = new THREE.BufferGeometry().setFromPoints(sorted);
            const loop = new THREE.LineLoop(loopGeo, hatchOutlineMat);
            loop.raycast = noopRay;
            loop.renderOrder = 6;
            sectionCapGroup.add(loop);
          };

          const collectFromGroup = (parent: THREE.Group) => {
            parent.updateMatrixWorld(true);
            for (const grp of parent.children) {
              if (!grp.visible) continue;
              grp.traverse((obj) => {
                const m = obj as THREE.Mesh;
                if (m.isMesh && m.userData.boxDimsMm) {
                  intersectMeshBox(m);
                }
              });
            }
          };

          collectFromGroup(modulesGroup);
          collectFromGroup(featuresGroup);

          // Room-bounded translucent section plane guide
          const roomBounds = getRoomBounds(propsRef.current.room);
          const roomH = propsRef.current.room.height;
          const roomBox = {
            cx: (roomBounds.minX + roomBounds.maxX) * 0.5,
            cy: roomH * 0.5,
            cz: (roomBounds.minZ + roomBounds.maxZ) * 0.5,
            w: Math.max(200, roomBounds.width),
            h: Math.max(200, roomH),
            d: Math.max(200, roomBounds.depth),
            rotY: 0,
          };

          let roomPolyMm = computeBoxPlaneIntersection(roomBox, eff);
          if (roomPolyMm.length < 3) {
            // If plane offset pushes outside room box, intersect at clamped room depth and translate
            const cornersMm = [
              [roomBounds.minX, 0, roomBounds.minZ],
              [roomBounds.maxX, 0, roomBounds.minZ],
              [roomBounds.minX, roomH, roomBounds.minZ],
              [roomBounds.maxX, roomH, roomBounds.minZ],
              [roomBounds.minX, 0, roomBounds.maxZ],
              [roomBounds.maxX, 0, roomBounds.maxZ],
              [roomBounds.minX, roomH, roomBounds.maxZ],
              [roomBounds.maxX, roomH, roomBounds.maxZ],
            ];
            let dMin = Infinity;
            let dMax = -Infinity;
            for (const [cx, cy, cz] of cornersMm) {
              const proj = cx * eff.nx + cy * eff.ny + cz * eff.nz;
              if (proj < dMin) dMin = proj;
              if (proj > dMax) dMax = proj;
            }
            const dEff = eff.px * eff.nx + eff.py * eff.ny + eff.pz * eff.nz;
            const span = Math.max(2, dMax - dMin);
            const margin = Math.min(20, span * 0.05);
            const dClamped = Math.max(dMin + margin, Math.min(dMax - margin, dEff));
            const delta = dEff - dClamped;
            const clampedPlane = {
              ...eff,
              px: eff.px - eff.nx * delta,
              py: eff.py - eff.ny * delta,
              pz: eff.pz - eff.nz * delta,
            };
            const basePoly = computeBoxPlaneIntersection(roomBox, clampedPlane);
            roomPolyMm = basePoly.map((v) => ({
              x: v.x + eff.nx * delta,
              y: v.y + eff.ny * delta,
              z: v.z + eff.nz * delta,
            }));
          }

          if (roomPolyMm.length >= 3) {
            const polyM = roomPolyMm.map(
              (v) => new THREE.Vector3(v.x * MM_TO_M, v.y * MM_TO_M, v.z * MM_TO_M),
            );
            const triPositions: number[] = [];
            for (let i = 1; i < polyM.length - 1; i++) {
              triPositions.push(
                polyM[0].x,
                polyM[0].y,
                polyM[0].z,
                polyM[i].x,
                polyM[i].y,
                polyM[i].z,
                polyM[i + 1].x,
                polyM[i + 1].y,
                polyM[i + 1].z,
              );
            }
            const planeFillGeo = new THREE.BufferGeometry();
            planeFillGeo.setAttribute(
              'position',
              new THREE.Float32BufferAttribute(triPositions, 3),
            );
            const planeFillMat = new THREE.MeshBasicMaterial({
              color: 0x0284c7,
              transparent: true,
              opacity: 0.035,
              side: THREE.DoubleSide,
              depthWrite: false,
            });
            const planeFillMesh = new THREE.Mesh(planeFillGeo, planeFillMat);
            planeFillMesh.raycast = noopRay;
            planeFillMesh.renderOrder = 3;
            sectionHelperGroup.add(planeFillMesh);

            const planeBorderGeo = new THREE.BufferGeometry().setFromPoints(polyM);
            const planeBorder = new THREE.LineLoop(
              planeBorderGeo,
              new THREE.LineBasicMaterial({
                color: 0x0284c7,
                transparent: true,
                opacity: 0.34,
                depthWrite: false,
              }),
            );
            planeBorder.raycast = noopRay;
            planeBorder.renderOrder = 4;
            sectionHelperGroup.add(planeBorder);
          }
        } else {
          // Local cutaway mode (Sphere / Cube / Cylinder)
          sharedSectionClipPlanes[0].set(new THREE.Vector3(0, 1, 0), 1e6);
          const centerM = new THREE.Vector3(
            section.localCenter.x * MM_TO_M,
            section.localCenter.y * MM_TO_M,
            section.localCenter.z * MM_TO_M,
          );
          const radiusM = Math.max(0.05, section.localDiameterMm * 0.5 * MM_TO_M);
          sectionShaderUniforms.uLocalCutEnabled.value = 1;
          sectionShaderUniforms.uLocalCutShape.value =
            section.localShape === 'sphere' ? 0 : section.localShape === 'box' ? 1 : 2;
          sectionShaderUniforms.uLocalCutCenter.value.copy(centerM);
          sectionShaderUniforms.uLocalCutRadius.value = radiusM;

          // Subtle semi-transparent center marker
          const centerDot = new THREE.Mesh(
            new THREE.SphereGeometry(0.014, 12, 12),
            new THREE.MeshBasicMaterial({
              color: 0x0ea5e9,
              transparent: true,
              opacity: 0.45,
              depthWrite: false,
            }),
          );
          centerDot.position.copy(centerM);
          centerDot.raycast = noopRay;
          sectionHelperGroup.add(centerDot);

          const softLineMat = new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: section.localShape === 'box' ? 0.2 : 0.16,
            depthWrite: false,
          });
          const softShellMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.028,
            depthWrite: false,
            side: THREE.FrontSide,
          });

          if (section.localShape === 'sphere') {
            const shellGeo = new THREE.SphereGeometry(radiusM, 24, 16);
            const shell = new THREE.Mesh(shellGeo, softShellMat);
            shell.position.copy(centerM);
            shell.raycast = noopRay;
            sectionHelperGroup.add(shell);

            const makeCirclePts = (plane: 'xy' | 'xz' | 'yz') => {
              const pts: THREE.Vector3[] = [];
              const segs = 48;
              for (let i = 0; i < segs; i++) {
                const a = (i / segs) * Math.PI * 2;
                const c = Math.cos(a) * radiusM;
                const s = Math.sin(a) * radiusM;
                if (plane === 'xy') pts.push(new THREE.Vector3(c, s, 0));
                else if (plane === 'xz') pts.push(new THREE.Vector3(c, 0, s));
                else pts.push(new THREE.Vector3(0, c, s));
              }
              return pts;
            };
            for (const p of ['xy', 'xz', 'yz'] as const) {
              const ring = new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints(makeCirclePts(p)),
                softLineMat,
              );
              ring.position.copy(centerM);
              ring.raycast = noopRay;
              sectionHelperGroup.add(ring);
            }
          } else if (section.localShape === 'box') {
            const boxGeo = new THREE.BoxGeometry(radiusM * 2, radiusM * 2, radiusM * 2);
            const shell = new THREE.Mesh(boxGeo, softShellMat);
            shell.position.copy(centerM);
            shell.raycast = noopRay;
            sectionHelperGroup.add(shell);

            const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), softLineMat);
            edges.position.copy(centerM);
            edges.raycast = noopRay;
            sectionHelperGroup.add(edges);
          } else {
            const cylGeo = new THREE.CylinderGeometry(radiusM, radiusM, radiusM * 2, 28);
            const shell = new THREE.Mesh(cylGeo, softShellMat);
            shell.position.copy(centerM);
            shell.raycast = noopRay;
            sectionHelperGroup.add(shell);

            const segs = 40;
            for (const yOff of [-radiusM, radiusM]) {
              const pts: THREE.Vector3[] = [];
              for (let i = 0; i < segs; i++) {
                const a = (i / segs) * Math.PI * 2;
                pts.push(new THREE.Vector3(Math.cos(a) * radiusM, yOff, Math.sin(a) * radiusM));
              }
              const ring = new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints(pts),
                softLineMat,
              );
              ring.position.copy(centerM);
              ring.raycast = noopRay;
              sectionHelperGroup.add(ring);
            }
            const vertPts: THREE.Vector3[] = [];
            for (const [vx, vz] of [
              [radiusM, 0],
              [-radiusM, 0],
              [0, radiusM],
              [0, -radiusM],
            ]) {
              vertPts.push(new THREE.Vector3(vx, -radiusM, vz), new THREE.Vector3(vx, radiusM, vz));
            }
            const verts = new THREE.LineSegments(
              new THREE.BufferGeometry().setFromPoints(vertPts),
              softLineMat,
            );
            verts.position.copy(centerM);
            verts.raycast = noopRay;
            sectionHelperGroup.add(verts);
          }

          // Light wireframe contours remaining inside the cutaway volume
          if (section.showContours) {
            const tmpPos = new THREE.Vector3();
            const tmpQuat = new THREE.Quaternion();
            const tmpScale = new THREE.Vector3();
            const addContoursFrom = (parent: THREE.Group) => {
              parent.updateMatrixWorld(true);
              for (const grp of parent.children) {
                if (!grp.visible) continue;
                grp.traverse((obj) => {
                  const m = obj as THREE.Mesh;
                  if (!m.isMesh || !m.geometry) return;
                  const edgesGeo = new THREE.EdgesGeometry(m.geometry, 25);
                  const segs = new THREE.LineSegments(edgesGeo, localContourMat);
                  m.matrixWorld.decompose(tmpPos, tmpQuat, tmpScale);
                  segs.position.copy(tmpPos);
                  segs.quaternion.copy(tmpQuat);
                  segs.scale.copy(tmpScale);
                  segs.raycast = noopRay;
                  segs.renderOrder = 4;
                  sectionContoursGroup.add(segs);
                });
              }
            };
            addContoursFrom(modulesGroup);
            addContoursFrom(featuresGroup);
          }

          // Cross-section hatching & crisp cut edges along the local cutaway boundary!
          const buildLocalCutHatchForMesh = (mesh: THREE.Mesh) => {
            const dims = mesh.userData.boxDimsMm as { w: number; h: number; d: number } | undefined;
            if (!dims) return;
            const hx = dims.w * 0.5 * MM_TO_M;
            const hy = dims.h * 0.5 * MM_TO_M;
            const hz = dims.d * 0.5 * MM_TO_M;
            const meshCenter = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
            const boxR = Math.hypot(hx, hy, hz);
            if (meshCenter.distanceTo(centerM) > boxR + radiusM + 0.02) return;

            if (section.localShape === 'box') {
              // 6 inward-facing cube faces
              const faces: Array<{ pt: THREE.Vector3; n: THREE.Vector3 }> = [
                { pt: new THREE.Vector3(centerM.x - radiusM, centerM.y, centerM.z), n: new THREE.Vector3(1, 0, 0) },
                { pt: new THREE.Vector3(centerM.x + radiusM, centerM.y, centerM.z), n: new THREE.Vector3(-1, 0, 0) },
                { pt: new THREE.Vector3(centerM.x, centerM.y - radiusM, centerM.z), n: new THREE.Vector3(0, 1, 0) },
                { pt: new THREE.Vector3(centerM.x, centerM.y + radiusM, centerM.z), n: new THREE.Vector3(0, -1, 0) },
                { pt: new THREE.Vector3(centerM.x, centerM.y, centerM.z - radiusM), n: new THREE.Vector3(0, 0, 1) },
                { pt: new THREE.Vector3(centerM.x, centerM.y, centerM.z + radiusM), n: new THREE.Vector3(0, 0, -1) },
              ];

              const corners: THREE.Vector3[] = [];
              for (const [sx, sy, sz] of LOCAL_BOX_CORNERS) {
                corners.push(new THREE.Vector3(sx * hx, sy * hy, sz * hz).applyMatrix4(mesh.matrixWorld));
              }

              for (let fi = 0; fi < faces.length; fi++) {
                const face = faces[fi];
                const dists = corners.map((c) => c.clone().sub(face.pt).dot(face.n));
                const hits: THREE.Vector3[] = [];
                const pushUnique = (pt: THREE.Vector3) => {
                  for (const ex of hits) {
                    if (ex.distanceToSquared(pt) < 1e-7) return;
                  }
                  hits.push(pt);
                };
                for (const [ia, ib] of LOCAL_BOX_EDGES) {
                  const da = dists[ia];
                  const db = dists[ib];
                  if (Math.abs(da) < 1e-4) pushUnique(corners[ia].clone());
                  if (Math.abs(db) < 1e-4) pushUnique(corners[ib].clone());
                  if ((da > 1e-4 && db < -1e-4) || (da < -1e-4 && db > 1e-4)) {
                    const t = da / (da - db);
                    pushUnique(new THREE.Vector3().lerpVectors(corners[ia], corners[ib], t));
                  }
                }
                if (hits.length < 3) continue;

                const refAx = Math.abs(face.n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
                const tanT = new THREE.Vector3().crossVectors(face.n, refAx).normalize();
                const tanB = new THREE.Vector3().crossVectors(face.n, tanT).normalize();
                const centroid = new THREE.Vector3();
                for (const h of hits) centroid.add(h);
                centroid.divideScalar(hits.length);

                let polyMm = hits
                  .map((h) => {
                    const rel = h.clone().sub(centroid);
                    return { h, angle: Math.atan2(rel.dot(tanB), rel.dot(tanT)) };
                  })
                  .sort((a, b) => a.angle - b.angle)
                  .map((item) => ({
                    x: item.h.x * M_TO_MM,
                    y: item.h.y * M_TO_MM,
                    z: item.h.z * M_TO_MM,
                  }));

                for (let oi = 0; oi < faces.length; oi++) {
                  if (oi === fi) continue;
                  const oface = faces[oi];
                  polyMm = clipPolygonByHalfSpace(
                    polyMm,
                    { x: oface.pt.x * M_TO_MM, y: oface.pt.y * M_TO_MM, z: oface.pt.z * M_TO_MM },
                    { x: oface.n.x, y: oface.n.y, z: oface.n.z },
                  );
                  if (polyMm.length < 3) break;
                }
                if (polyMm.length < 3) continue;

                const polyM = polyMm.map((v) =>
                  new THREE.Vector3(v.x * MM_TO_M, v.y * MM_TO_M, v.z * MM_TO_M).addScaledVector(
                    face.n,
                    0.0007,
                  ),
                );
                if (renderMode !== 'wireframe') {
                  const positions: number[] = [];
                  const uvs: number[] = [];
                  for (let i = 1; i < polyM.length - 1; i++) {
                    for (const p of [polyM[0], polyM[i], polyM[i + 1]]) {
                      positions.push(p.x, p.y, p.z);
                      uvs.push(p.dot(tanT) * 4.2, p.dot(tanB) * 4.2);
                    }
                  }
                  const capGeo = new THREE.BufferGeometry();
                  capGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                  capGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
                  capGeo.computeVertexNormals();
                  const capMesh = new THREE.Mesh(capGeo, hatchCapMat);
                  capMesh.raycast = noopRay;
                  capMesh.renderOrder = 5;
                  sectionCapGroup.add(capMesh);
                }
                const loop = new THREE.LineLoop(
                  new THREE.BufferGeometry().setFromPoints(polyM),
                  hatchOutlineMat,
                );
                loop.raycast = noopRay;
                loop.renderOrder = 6;
                sectionCapGroup.add(loop);
              }
            } else {
              // Sphere or Cylinder OBB-clipped 45-deg cross-section hatch surface
              const invMat = mesh.matrixWorld.clone().invert();
              const capShaderMat = new THREE.ShaderMaterial({
                side: THREE.DoubleSide,
                polygonOffset: true,
                polygonOffsetFactor: -1,
                polygonOffsetUnits: -1,
                uniforms: {
                  uBoxInvMat: { value: invMat },
                  uHalfExtents: { value: new THREE.Vector3(hx, hy, hz) },
                  uWireframeOnly: { value: renderMode === 'wireframe' ? 1.0 : 0.0 },
                },
                vertexShader: `
                  varying vec3 vWorldPos;
                  void main() {
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                  }
                `,
                fragmentShader: `
                  uniform mat4 uBoxInvMat;
                  uniform vec3 uHalfExtents;
                  uniform float uWireframeOnly;
                  varying vec3 vWorldPos;
                  void main() {
                    vec3 localP = (uBoxInvMat * vec4(vWorldPos, 1.0)).xyz;
                    vec3 d = uHalfExtents - abs(localP);
                    float minD = min(min(d.x, d.y), d.z);
                    if (minD < -0.0005) discard;
                    float edge = step(minD, 0.0024);
                    if (uWireframeOnly > 0.5) {
                      if (edge < 0.5) discard;
                      gl_FragColor = vec4(0.06, 0.09, 0.16, 1.0);
                      return;
                    }
                    float diag = fract((vWorldPos.x + vWorldPos.y + vWorldPos.z) * 28.0);
                    float hatch = step(diag, 0.22);
                    vec3 col = mix(vec3(0.95, 0.96, 0.98), vec3(0.08, 0.14, 0.24), max(hatch, edge));
                    gl_FragColor = vec4(col, 1.0);
                  }
                `,
              });

              const addCapPart = (geo: THREE.BufferGeometry, pos: THREE.Vector3, rotX = 0) => {
                const cap = new THREE.Mesh(geo, capShaderMat);
                cap.position.copy(pos);
                if (rotX !== 0) cap.rotation.x = rotX;
                cap.raycast = noopRay;
                cap.renderOrder = 5;
                cap.userData.disposeMaterial = true;
                sectionCapGroup.add(cap);
              };

              if (section.localShape === 'sphere') {
                addCapPart(new THREE.SphereGeometry(radiusM, 28, 20), centerM);
              } else {
                addCapPart(new THREE.CylinderGeometry(radiusM, radiusM, radiusM * 2, 32, 1, true), centerM);
                addCapPart(
                  new THREE.CircleGeometry(radiusM, 32),
                  new THREE.Vector3(centerM.x, centerM.y + radiusM, centerM.z),
                  -Math.PI / 2,
                );
                addCapPart(
                  new THREE.CircleGeometry(radiusM, 32),
                  new THREE.Vector3(centerM.x, centerM.y - radiusM, centerM.z),
                  Math.PI / 2,
                );
              }
            }
          };

          const collectLocalCutFromGroup = (parent: THREE.Group) => {
            parent.updateMatrixWorld(true);
            for (const grp of parent.children) {
              if (!grp.visible) continue;
              grp.traverse((obj) => {
                const m = obj as THREE.Mesh;
                if (m.isMesh && m.userData.boxDimsMm) {
                  buildLocalCutHatchForMesh(m);
                }
              });
            }
          };

          collectLocalCutFromGroup(modulesGroup);
          collectLocalCutFromGroup(featuresGroup);
        }

        requestRender();
      };

      const applyCameraPreset = (mode: CameraViewMode, immediate = false) => {
        const { room } = propsRef.current;
        const bounds = getRoomBounds(room);
        const cx = ((bounds.minX + bounds.maxX) * 0.5) * MM_TO_M;
        const cy = (room.height * MM_TO_M) * 0.42;
        const cz = ((bounds.minZ + bounds.maxZ) * 0.5) * MM_TO_M;
        const maxSpan = Math.max(bounds.width, bounds.depth, room.height) * MM_TO_M;

        const look = new THREE.Vector3(cx, cy, cz);
        const pos = new THREE.Vector3();
        let useOrtho = true;
        let orthoZoom = 1.0;
        const baseScale = Math.max(0.55, Math.min(1.4, 4.2 / Math.max(2.0, maxSpan)));

        switch (mode) {
          case 'perspective':
            useOrtho = false;
            pos.set(cx + maxSpan * 0.62, cy + maxSpan * 0.48, cz + maxSpan * 1.12);
            controls.enableRotate = true;
            controls.maxPolarAngle = Math.PI * 0.495;
            break;
          case 'axonometry':
            pos.set(cx + 6.5, cy + 5.2, cz + 6.5);
            orthoZoom = 0.88 * baseScale;
            controls.enableRotate = true;
            controls.maxPolarAngle = Math.PI * 0.495;
            break;
          case 'top':
            look.set(cx, 0, cz);
            pos.set(cx, 8.0, cz + 0.001);
            orthoZoom = 0.92 * baseScale;
            controls.enableRotate = false;
            break;
          case 'front':
            pos.set(cx, cy, cz + 8.0);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'back':
            pos.set(cx, cy, cz - 8.0);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'right':
            pos.set(cx + 8.0, cy, cz);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'left':
            pos.set(cx - 8.0, cy, cz);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
        }

        const eng = engineRef.current;
        if (!eng) return;

        const nextCam = useOrtho ? orthoCam : perspCam;
        if (eng.activeCam !== nextCam) {
          nextCam.position.copy(pos);
          eng.activeCam = nextCam;
          controls.object = nextCam;
        }

        if (immediate || isSoftwareGl) {
          eng.activeCam.position.copy(pos);
          controls.target.copy(look);
          if (useOrtho) {
            orthoCam.zoom = orthoZoom;
            orthoCam.updateProjectionMatrix();
          }
          camAnim.active = false;
          controls.update();
          requestRender();
        } else {
          camAnim.targetPos.copy(pos);
          camAnim.targetLook.copy(look);
          camAnim.targetOrthoZoom = orthoZoom;
          camAnim.active = true;
          requestRender();
        }
      };

      engineRef.current = {
        scene,
        renderer,
        perspCam,
        orthoCam,
        activeCam: perspCam,
        controls,
        roomGroup,
        modulesGroup,
        featuresGroup,
        gizmoGroup,
        guidesGroup,
        dimsGroup,
        customDimsGroup,
        sectionCapGroup,
        sectionContoursGroup,
        sectionHelperGroup,
        ghostMesh,
        dimCursorMesh,
        dimStartPoint: null,
        dimEndPoint: null,
        dimOffsetVec: null,
        dimOffsetMm: 0,
        dimOffsetLocked: false,
        dimChainPts: [],
        rapidOverallPreview: null,
        rapidInteriorPreview: null,
        cascadeAnims: [],
        cascadeRafId: 0,
        rapidDrag: null,
        dimSlideDrag: null,
        moduleMeshes,
        featureMeshes,
        isSoftwareGl,
        maxAnisotropy,
        requestRender,
        applyCameraPreset,
        rebuildRoom,
        syncEntities,
        updateGizmoAndDims,
        updateCustomDims,
        updateSnapGuides,
        updateSectionVisuals,
        dragState: null,
        swapAnim: null,
        camAnim,
        recordingFx,
        pendingAssemblyModuleId: null,
        assemblyHw,
        camOrbit,
        setCamOrbitTarget,
        kitchenScenario2Director: null,
        jsonScenarioDirector: null,
        scenarioLightingOverride: null,
        stepAssemblyTick,
        startAssemblyForModule,
        clearAssembly,
        isAssemblingModule: (id: string) => assemblySession?.moduleId === id,
      };

      rebuildRoom();
      syncEntities();
      updateGizmoAndDims();
      updateCustomDims(null);
      updateSectionVisuals();
      applyCameraPreset(propsRef.current.cameraMode, true);

      if (!isSoftwareGl) {
        renderer.compile(scene, perspCam);
      }

      // Precision Raycasting (Mesh-only, zero 1m LineSegments false-grabs!)
      const raycaster = new THREE.Raycaster();
      raycaster.params.Line.threshold = 0.008;
      const pointerNdc = new THREE.Vector2();
      const hitPoint = new THREE.Vector3();
      const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

      const updatePointerNdc = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      };

      const findHitDimId = (clientX: number, clientY: number): string | null => {
        const eng = engineRef.current;
        if (!eng) return null;
        updatePointerNdc(clientX, clientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);
        const hits = raycaster.intersectObjects(eng.customDimsGroup.children, true);
        for (const h of hits) {
          const did = h.object.userData?.customDimId as string | undefined;
          if (did) return did;
        }
        return null;
      };

      const findHitEntity = (clientX: number, clientY: number) => {
        const eng = engineRef.current;
        if (!eng) return null;
        updatePointerNdc(clientX, clientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);

        const hits = raycaster
          .intersectObjects([...eng.modulesGroup.children, ...eng.featuresGroup.children], true)
          .filter((h) => (h.object as THREE.Mesh).isMesh);

        if (hits.length === 0) return null;

        const firstHit = hits[0];
        const firstMesh = firstHit.object as THREE.Mesh;
        const partRole = (firstMesh.userData.partRole as 'body' | 'front' | 'top' | 'hardware') ?? 'front';

        const worldNormal = new THREE.Vector3(0, 0, 1);
        if (firstHit.face) {
          const nMat = new THREE.Matrix3().getNormalMatrix(firstMesh.matrixWorld);
          worldNormal.copy(firstHit.face.normal).applyMatrix3(nMat).normalize();
        }

        let obj: THREE.Object3D | null = firstMesh;
        while (obj && !obj.userData.moduleId && !obj.userData.featureId) {
          obj = obj.parent;
        }
        if (!obj) return null;

        if (obj.userData.moduleId) {
          return {
            entityType: 'module' as const,
            entityId: obj.userData.moduleId as string,
            partRole,
            point: firstHit.point.clone(),
            normal: worldNormal,
          };
        }
        if (obj.userData.featureId) {
          return {
            entityType: 'feature' as const,
            entityId: obj.userData.featureId as string,
            partRole,
            point: firstHit.point.clone(),
            normal: worldNormal,
          };
        }
        return null;
      };

      // Snap 3D cursor for Dimension Tool to room corners & module bounding corners
      const computeSnappedDimPoint = (clientX: number, clientY: number) => {
        const eng = engineRef.current;
        if (!eng) return null;
        updatePointerNdc(clientX, clientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);

        // First check mesh hits for 3D surface snapping, else intersect floor/view plane
        const hits = raycaster
          .intersectObjects(
            [...eng.modulesGroup.children, ...eng.featuresGroup.children, ...eng.roomGroup.children],
            true,
          )
          .filter((h) => (h.object as THREE.Mesh).isMesh);

        const rawPt = new THREE.Vector3();
        let hitRoomOrMesh = false;
        if (hits.length > 0) {
          rawPt.copy(hits[0].point);
          hitRoomOrMesh = true;
        } else if (!raycaster.ray.intersectPlane(floorPlane, rawPt)) {
          return null;
        }

        let px = rawPt.x * M_TO_MM;
        let py = Math.max(0, rawPt.y * M_TO_MM);
        let pz = rawPt.z * M_TO_MM;

        // Collect candidate 3D snap vertices (room corners + module corners & edge midpoints)
        const candidates: Array<{ x: number; y: number; z: number }> = [];
        const poly = getRoomPolygon(propsRef.current.room);
        for (const p of poly) {
          candidates.push({ x: p.x, y: 0, z: p.z });
          candidates.push({ x: p.x, y: propsRef.current.room.height, z: p.z });
        }
        for (const m of propsRef.current.modules) {
          if (!m.visible) continue;
          const b = getModuleBounds(m);
          for (const bx of [b.minX, b.maxX]) {
            for (const by of [b.minY, b.maxY]) {
              for (const bz of [b.minZ, b.maxZ]) {
                candidates.push({ x: bx, y: by, z: bz });
              }
            }
          }
          candidates.push({ x: m.x, y: b.minY, z: b.maxZ });
          candidates.push({ x: m.x, y: b.maxY, z: b.maxZ });
          candidates.push({ x: m.x, y: m.y + m.h * 0.5, z: m.z });
        }

        let bestDist = 110; // 110mm vertex snap radius
        let snappedToVertex = false;
        for (const c of candidates) {
          const d = Math.hypot(c.x - px, c.y - py, c.z - pz);
          if (d < bestDist) {
            bestDist = d;
            px = c.x;
            py = c.y;
            pz = c.z;
            snappedToVertex = true;
          }
        }

        const step = propsRef.current.gridStepMm || 10;
        if (!snappedToVertex) {
          px = Math.round(px / step) * step;
          py = Math.round(py / step) * step;
          pz = Math.round(pz / step) * step;
        }

        return {
          x: Math.round(px),
          y: Math.round(py),
          z: Math.round(pz),
          snapped: snappedToVertex || (hitRoomOrMesh && hits[0].object.parent !== eng.roomGroup),
        };
      };

      const computePerpOffset3D = (
        p1: { x: number; y: number; z: number },
        p2: { x: number; y: number; z: number },
        cursorClientX: number,
        cursorClientY: number,
      ): { offsetVec: { x: number; y: number; z: number }; offsetMm: number } => {
        const eng = engineRef.current;
        if (!eng) return { offsetVec: { x: 0, y: 1, z: 0 }, offsetMm: 100 };
        const mid = new THREE.Vector3(
          ((p1.x + p2.x) * 0.5) * MM_TO_M,
          ((p1.y + p2.y) * 0.5) * MM_TO_M,
          ((p1.z + p2.z) * 0.5) * MM_TO_M,
        );
        const camDir = new THREE.Vector3();
        eng.activeCam.getWorldDirection(camDir);
        const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, mid);
        updatePointerNdc(cursorClientX, cursorClientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);
        const ipt = new THREE.Vector3();
        if (!raycaster.ray.intersectPlane(dragPlane, ipt)) {
          return { offsetVec: { x: 0, y: 1, z: 0 }, offsetMm: 100 };
        }
        const edge = new THREE.Vector3(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
        if (edge.lengthSq() < 1) edge.set(1, 0, 0);
        edge.normalize();
        const deltaMm = ipt.sub(mid).multiplyScalar(M_TO_MM);
        // Project out component parallel to edge
        const perp = deltaMm.clone().addScaledVector(edge, -deltaMm.dot(edge));
        const lenMm = perp.length();
        if (lenMm < 5) {
          const fallback = new THREE.Vector3().crossVectors(edge, camDir).normalize();
          if (fallback.lengthSq() < 0.1) fallback.set(0, 1, 0);
          return {
            offsetVec: {
              x: Number(fallback.x.toFixed(4)),
              y: Number(fallback.y.toFixed(4)),
              z: Number(fallback.z.toFixed(4)),
            },
            offsetMm: 120,
          };
        }
        // Snap offsetVec cleanly toward nearest cardinal axis if within ~18 deg
        const dir = perp.clone().normalize();
        const cardinals = [
          new THREE.Vector3(1, 0, 0),
          new THREE.Vector3(-1, 0, 0),
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(0, -1, 0),
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(0, 0, -1),
        ];
        for (const c of cardinals) {
          if (dir.dot(c) > 0.92 && Math.abs(c.dot(edge)) < 0.35) {
            dir.copy(c);
            break;
          }
        }
        return {
          offsetVec: {
            x: Number(dir.x.toFixed(4)),
            y: Number(dir.y.toFixed(4)),
            z: Number(dir.z.toFixed(4)),
          },
          offsetMm: Math.round(perp.dot(dir)),
        };
      };

      const startDimSlide = (dim: CustomDimension, clientX: number, clientY: number, pointerId: number) => {
        const eng = engineRef.current;
        if (!eng) return;
        const p1 = dim.points?.[0] ?? dim.p1;
        const p2 = dim.points?.[dim.points.length - 1] ?? dim.p2;
        const mid = new THREE.Vector3(
          ((p1.x + p2.x) * 0.5) * MM_TO_M,
          ((p1.y + p2.y) * 0.5) * MM_TO_M,
          ((p1.z + p2.z) * 0.5) * MM_TO_M,
        );
        const camDir = new THREE.Vector3();
        eng.activeCam.getWorldDirection(camDir);
        const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, mid);

        let offsetVec = dim.offsetVec;
        if (!offsetVec) {
          const edge = new THREE.Vector3(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z).normalize();
          const perp = new THREE.Vector3().crossVectors(camDir, edge).normalize();
          if (perp.lengthSq() < 0.1) perp.set(0, 1, 0);
          offsetVec = {
            x: Number(perp.x.toFixed(4)),
            y: Number(perp.y.toFixed(4)),
            z: Number(perp.z.toFixed(4)),
          };
        }

        setSelectedDimId(dim.id);
        eng.dimSlideDrag = {
          dimId: dim.id,
          p1,
          p2,
          offsetVec,
          dragPlane,
          moved: false,
        };
        eng.controls.enabled = false;
        renderer.domElement.setPointerCapture(pointerId);
        eng.updateCustomDims(null);
      };

      let rmbDownPos: { x: number; y: number } | null = null;
      let rmbDownTime = 0;

      const onPointerDown = (e: PointerEvent) => {
        if (e.button === 2) {
          rmbDownPos = { x: e.clientX, y: e.clientY };
          rmbDownTime = performance.now();
          return;
        }
        if (e.button !== 0) return;

        setContextMenu(null);
        setRadialMenu(null);

        const eng = engineRef.current;
        if (!eng) return;

        // Section Plane picking by clicking a module face OR room wall
        const sec = propsRef.current.section;
        if (
          sec.enabled &&
          sec.mode === 'plane' &&
          (sec.pickPlaneActive ||
            (e.shiftKey &&
              !propsRef.current.dimensionToolActive &&
              (propsRef.current.cameraMode === 'perspective' ||
                propsRef.current.cameraMode === 'axonometry')))
        ) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          const hits = raycaster
            .intersectObjects([...eng.modulesGroup.children, ...eng.roomGroup.children], true)
            .filter((h) => (h.object as THREE.Mesh).isMesh);
          const firstHit = hits[0];
          const hitFace = firstHit?.face;
          if (firstHit && hitFace) {
            const nMat = new THREE.Matrix3().getNormalMatrix(firstHit.object.matrixWorld);
            const wn = hitFace.normal.clone().applyMatrix3(nMat).normalize();
            if (Math.abs(wn.y) < 0.015) {
              wn.y = 0;
              wn.normalize();
            }
            const camDir = new THREE.Vector3();
            eng.activeCam.getWorldDirection(camDir);
            if (wn.dot(camDir) < 0) {
              wn.negate();
            }
            propsRef.current.onUpdateSection({
              planeNormal: {
                x: Number(wn.x.toFixed(4)),
                y: Number(wn.y.toFixed(4)),
                z: Number(wn.z.toFixed(4)),
              },
              planePoint: {
                x: Math.round(firstHit.point.x * M_TO_MM),
                y: Math.round(firstHit.point.y * M_TO_MM),
                z: Math.round(firstHit.point.z * M_TO_MM),
              },
              planeOffsetMm: 0,
              pickPlaneActive: false,
            });
            return;
          }
        }

        // Local Cutaway Center picking by clicking anywhere in 3D scene
        if (
          sec.enabled &&
          sec.mode === 'local' &&
          (sec.pickCenterActive || (e.shiftKey && !propsRef.current.dimensionToolActive))
        ) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          const hits = raycaster
            .intersectObjects(
              [...eng.modulesGroup.children, ...eng.featuresGroup.children, ...eng.roomGroup.children],
              true,
            )
            .filter((h) => (h.object as THREE.Mesh).isMesh);
          let pt: THREE.Vector3 | null = null;
          if (hits.length > 0) {
            pt = hits[0].point;
          } else {
            const fallback = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(floorPlane, fallback)) pt = fallback;
          }
          if (pt) {
            propsRef.current.onUpdateSection({
              localCenter: {
                x: Math.round(pt.x * M_TO_MM),
                y: Math.round(Math.max(0, pt.y * M_TO_MM)),
                z: Math.round(pt.z * M_TO_MM),
              },
              pickCenterActive: false,
            });
            return;
          }
        }

        // Check if clicking an existing placed 3D dimension to select & slide it
        const isIdleDim =
          !propsRef.current.dimensionToolActive ||
          (!eng.dimStartPoint && !eng.dimEndPoint && eng.dimChainPts.length === 0);
        if (isIdleDim) {
          const hitDimId = findHitDimId(e.clientX, e.clientY);
          if (hitDimId) {
            const dimObj = propsRef.current.customDimensions.find((d) => d.id === hitDimId);
            if (dimObj) {
              startDimSlide(dimObj, e.clientX, e.clientY, e.pointerId);
              return;
            }
          }
        }

        // Dimension Placement Mode (Unified with 2D Drawings + Rapid Modes)
        if (propsRef.current.dimensionToolActive) {
          const mode: DimToolMode = propsRef.current.dimToolMode ?? 'linear';

          // Rapid Overall / Rapid Interior Drag Tools
          if (mode === 'rapid-overall' || mode === 'rapid-interior') {
            setPendingRowLevelPrompt(null);
            const hit = findHitEntity(e.clientX, e.clientY);
            if (!hit || hit.entityType !== 'module') {
              setSelectedDimId(null);
              eng.updateCustomDims(null);
              return;
            }
            const mod = propsRef.current.modules.find((m) => m.id === hit.entityId);
            if (!mod) return;
            const camDir = new THREE.Vector3();
            eng.activeCam.getWorldDirection(camDir);
            const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, hit.point);
            eng.rapidDrag = {
              mode: mode === 'rapid-overall' ? 'overall' : 'interior',
              mod,
              startWorldMm: {
                x: Math.round(hit.point.x * M_TO_MM),
                y: Math.round(Math.max(0, hit.point.y * M_TO_MM)),
                z: Math.round(hit.point.z * M_TO_MM),
              },
              hitNormalWorld: {
                x: hit.normal.x,
                y: hit.normal.y,
                z: hit.normal.z,
              },
              dragPlane,
              lastInteriorSegCount: 0,
              lastCascadeKey: '',
              cascadeAnimStart: 0,
              cascadeSoundIdx: 0,
            };
            eng.controls.enabled = false;
            renderer.domElement.setPointerCapture(e.pointerId);
            return;
          }

          // Step 3 commit for Linear Dimension
          if (mode === 'linear' && eng.dimStartPoint && eng.dimEndPoint) {
            propsRef.current.onAddCustomDimension(eng.dimStartPoint, eng.dimEndPoint, {
              kind: 'linear',
              offsetVec: eng.dimOffsetVec ?? undefined,
              offsetMm: eng.dimOffsetMm,
            });
            eng.dimStartPoint = null;
            eng.dimEndPoint = null;
            eng.dimOffsetVec = null;
            eng.dimOffsetMm = 0;
            setDimDraftInfo({ step: 1 });
            eng.updateCustomDims(null);
            return;
          }

          const pt = computeSnappedDimPoint(e.clientX, e.clientY);
          if (!pt) return;

          if (mode === 'linear') {
            if (!eng.dimStartPoint) {
              eng.dimStartPoint = { x: pt.x, y: pt.y, z: pt.z };
              setDimDraftInfo({ step: 2, distMm: 0 });
              eng.updateCustomDims(eng.dimStartPoint);
            } else {
              const dist = Math.hypot(
                pt.x - eng.dimStartPoint.x,
                pt.y - eng.dimStartPoint.y,
                pt.z - eng.dimStartPoint.z,
              );
              if (dist >= 10) {
                eng.dimEndPoint = { x: pt.x, y: pt.y, z: pt.z };
                const off = computePerpOffset3D(eng.dimStartPoint, eng.dimEndPoint, e.clientX, e.clientY);
                eng.dimOffsetVec = off.offsetVec;
                eng.dimOffsetMm = Math.abs(off.offsetMm) < 25 ? 120 : off.offsetMm;
                setDimDraftInfo({ step: 3, distMm: Math.round(dist) });
                eng.updateCustomDims(null);
              }
            }
            return;
          }

          if (mode === 'radial' || mode === 'diameter') {
            if (!eng.dimStartPoint) {
              eng.dimStartPoint = { x: pt.x, y: pt.y, z: pt.z };
              setDimDraftInfo({ step: 2, distMm: 0 });
              eng.updateCustomDims(eng.dimStartPoint);
            } else {
              const dist = Math.round(
                Math.hypot(
                  pt.x - eng.dimStartPoint.x,
                  pt.y - eng.dimStartPoint.y,
                  pt.z - eng.dimStartPoint.z,
                ),
              );
              if (dist >= 8) {
                propsRef.current.onAddCustomDimension(eng.dimStartPoint, { x: pt.x, y: pt.y, z: pt.z }, {
                  kind: mode,
                  customText: mode === 'radial' ? `R${dist}` : `Ø${dist * 2}`,
                });
              }
              eng.dimStartPoint = null;
              setDimDraftInfo({ step: 1 });
              eng.updateCustomDims(null);
            }
            return;
          }

          // Reverse, Chain, Baseline
          if (mode === 'reverse') {
            if (eng.dimChainPts.length === 0) {
              eng.dimChainPts = [{ x: pt.x, y: pt.y, z: pt.z }];
              eng.dimOffsetLocked = false;
              setDimDraftInfo({ step: 2, count: 1 });
              eng.updateCustomDims({ x: pt.x, y: pt.y, z: pt.z });
              return;
            }
            if (!eng.dimOffsetLocked) {
              eng.dimOffsetLocked = true;
              setDimDraftInfo({ step: 3, count: eng.dimChainPts.length });
              return;
            }
          }

          // Empty click finishes chain/baseline/reverse if >= 2 points
          if (!pt.snapped && eng.dimChainPts.length >= 2) {
            const pts = [...eng.dimChainPts];
            propsRef.current.onAddCustomDimension(pts[0], pts[pts.length - 1], {
              kind: mode as 'chain' | 'baseline' | 'reverse',
              points: pts,
              offsetVec: eng.dimOffsetVec ?? { x: 0, y: 1, z: 0 },
              offsetMm: eng.dimOffsetMm || 100,
            });
            eng.dimChainPts = [];
            eng.dimOffsetVec = null;
            eng.dimOffsetMm = 0;
            eng.dimOffsetLocked = false;
            setDimDraftInfo({ step: 1 });
            eng.updateCustomDims(null);
            return;
          }

          eng.dimChainPts = [...eng.dimChainPts, { x: pt.x, y: pt.y, z: pt.z }];
          if (eng.dimChainPts.length === 2 && !eng.dimOffsetVec) {
            const off = computePerpOffset3D(eng.dimChainPts[0], eng.dimChainPts[1], e.clientX, e.clientY);
            eng.dimOffsetVec = off.offsetVec;
            eng.dimOffsetMm = 110;
          }
          setDimDraftInfo({ step: 2, count: eng.dimChainPts.length });
          eng.updateCustomDims({ x: pt.x, y: pt.y, z: pt.z });
          return;
        }

        // Normal selection / drag
        setSelectedDimId(null);
        const hit = findHitEntity(e.clientX, e.clientY);
        if (!hit) {
          if (propsRef.current.selectedId !== null) {
            propsRef.current.onSelectEntity(null, null);
          }
          eng.updateCustomDims(null);
          return;
        }

        propsRef.current.onSelectEntity(hit.entityId, hit.entityType);

        const entity =
          hit.entityType === 'module'
            ? propsRef.current.modules.find((m) => m.id === hit.entityId)
            : propsRef.current.roomFeatures.find((f) => f.id === hit.entityId);
        if (!entity || entity.locked) return;

        const vertical = propsRef.current.verticalDragMode || e.ctrlKey || e.metaKey;
        const plane = new THREE.Plane();
        if (vertical) {
          const camDir = new THREE.Vector3();
          eng.activeCam.getWorldDirection(camDir);
          camDir.y = 0;
          if (camDir.lengthSq() < 0.001) camDir.set(0, 0, -1);
          camDir.normalize();
          plane.setFromNormalAndCoplanarPoint(camDir, hit.point);
        } else {
          plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), hit.point);
        }

        const entPos = new THREE.Vector3(
          entity.x * MM_TO_M,
          entity.y * MM_TO_M,
          entity.z * MM_TO_M,
        );
        const grabOffset = new THREE.Vector3().subVectors(hit.point, entPos);

        let cleanOrigin = {
          x: entity.x,
          y: entity.y,
          z: entity.z,
          rotationY: entity.rotationY,
        };
        if (hit.entityType === 'module') {
          const modEntity = entity as SceneModule;
          const currentlyColliding =
            findCollisions(modEntity, propsRef.current.modules).length > 0;
          if (!currentlyColliding) {
            preOverlapOriginsRef.current.set(modEntity.id, cleanOrigin);
          } else {
            cleanOrigin = preOverlapOriginsRef.current.get(modEntity.id) ?? cleanOrigin;
          }
        }

        setPendingSwapPrompt(null);
        eng.dragState = {
          entityType: hit.entityType,
          entityId: entity.id,
          plane,
          grabOffset,
          vertical,
          startX: entity.x,
          startY: entity.y,
          startZ: entity.z,
          startRotY: entity.rotationY,
          originX: cleanOrigin.x,
          originY: cleanOrigin.y,
          originZ: cleanOrigin.z,
          originRotY: cleanOrigin.rotationY,
          lastValidX: entity.x,
          lastValidY: entity.y,
          lastValidZ: entity.z,
          moved: false,
        };
        eng.controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
      };

      let lastHoverCheck = 0;
      const onPointerMove = (e: PointerEvent) => {
        const eng = engineRef.current;
        if (!eng) return;

        // Sliding an active placed 3D dimension along its measurement plane
        if (eng.dimSlideDrag) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          if (raycaster.ray.intersectPlane(eng.dimSlideDrag.dragPlane, hitPoint)) {
            const { p1, p2, offsetVec } = eng.dimSlideDrag;
            const midMm = new THREE.Vector3(
              (p1.x + p2.x) * 0.5,
              (p1.y + p2.y) * 0.5,
              (p1.z + p2.z) * 0.5,
            );
            const curMm = hitPoint.clone().multiplyScalar(M_TO_MM);
            const ov = new THREE.Vector3(offsetVec.x, offsetVec.y, offsetVec.z).normalize();
            const nextOffsetMm = Math.round(curMm.sub(midMm).dot(ov));
            eng.dimSlideDrag.moved = true;
            propsRef.current.onUpdateCustomDimension?.(eng.dimSlideDrag.dimId, {
              offsetVec,
              offsetMm: nextOffsetMm,
            });
          }
          return;
        }

        // Rapid Overall / Interior Drag Preview
        if (eng.rapidDrag) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          if (raycaster.ray.intersectPlane(eng.rapidDrag.dragPlane, hitPoint)) {
            const curWorldMm = {
              x: Math.round(hitPoint.x * M_TO_MM),
              y: Math.round(Math.max(0, hitPoint.y * M_TO_MM)),
              z: Math.round(hitPoint.z * M_TO_MM),
            };
            if (eng.rapidDrag.mode === 'overall') {
              const res = computeRapidModuleOverallDim(
                eng.rapidDrag.mod,
                eng.rapidDrag.startWorldMm,
                eng.rapidDrag.hitNormalWorld,
                curWorldMm,
              );
              eng.rapidOverallPreview = res;
              eng.rapidInteriorPreview = null;
            } else {
              const res = computeInteriorFillChain(
                eng.rapidDrag.mod,
                eng.rapidDrag.startWorldMm,
                curWorldMm,
              );
              const totalSegs = res.segments.length;
              if (res.axisDirKey && totalSegs > 0 && res.axisDirKey !== eng.rapidDrag.lastCascadeKey) {
                eng.rapidDrag.lastCascadeKey = res.axisDirKey;
                eng.rapidDrag.cascadeAnimStart = performance.now();
                eng.rapidDrag.cascadeSoundIdx = 0;
                if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);

                const stepReveal = () => {
                  const currentEng = engineRef.current;
                  if (!currentEng || !currentEng.rapidDrag || currentEng.rapidDrag.mode !== 'interior') {
                    return;
                  }
                  const elapsed = performance.now() - currentEng.rapidDrag.cascadeAnimStart;
                  const targetCount = Math.min(totalSegs, Math.floor(elapsed / 65) + 1);
                  while (currentEng.rapidDrag.cascadeSoundIdx < targetCount) {
                    playInteriorCascadeNote(currentEng.rapidDrag.cascadeSoundIdx, totalSegs);
                    currentEng.rapidDrag.cascadeSoundIdx += 1;
                  }
                  currentEng.updateCustomDims(null);
                  if (elapsed < totalSegs * 65 + 150) {
                    currentEng.cascadeRafId = requestAnimationFrame(stepReveal);
                  } else {
                    currentEng.cascadeRafId = 0;
                  }
                };
                eng.cascadeRafId = requestAnimationFrame(stepReveal);
              } else if (!res.axisDirKey) {
                eng.rapidDrag.lastCascadeKey = '';
              }
              eng.rapidInteriorPreview = {
                segments: res.segments,
                liveTail: res.liveTail,
                crossedElements: res.crossedElements,
                offsetVec: res.offsetVec,
                probeStart: res.snappedStartWorld,
                probeEnd: res.snappedEndWorld,
                animStart: eng.rapidDrag.cascadeAnimStart,
              };
              eng.rapidOverallPreview = null;
            }
            eng.updateCustomDims(null);
          }
          return;
        }

        if (propsRef.current.dimensionToolActive) {
          const mode: DimToolMode = propsRef.current.dimToolMode ?? 'linear';
          if (mode === 'linear' && eng.dimStartPoint && eng.dimEndPoint) {
            const off = computePerpOffset3D(eng.dimStartPoint, eng.dimEndPoint, e.clientX, e.clientY);
            eng.dimOffsetVec = off.offsetVec;
            eng.dimOffsetMm = off.offsetMm;
            eng.updateCustomDims(null);
            setHoverState('crosshair');
            return;
          }
          if (mode === 'reverse' && eng.dimChainPts.length === 1 && !eng.dimOffsetLocked) {
            const pt = computeSnappedDimPoint(e.clientX, e.clientY);
            if (pt) {
              const p0 = eng.dimChainPts[0];
              const vx = pt.x - p0.x;
              const vy = pt.y - p0.y;
              const vz = pt.z - p0.z;
              const len = Math.hypot(vx, vy, vz);
              if (len >= 5) {
                eng.dimOffsetVec = {
                  x: Number((vx / len).toFixed(4)),
                  y: Number((vy / len).toFixed(4)),
                  z: Number((vz / len).toFixed(4)),
                };
                eng.dimOffsetMm = Math.round(len);
              }
              eng.updateCustomDims(pt);
            }
            setHoverState('crosshair');
            return;
          }

          const pt = computeSnappedDimPoint(e.clientX, e.clientY);
          if (pt) {
            eng.dimCursorMesh.visible = true;
            eng.dimCursorMesh.position.set(pt.x * MM_TO_M, pt.y * MM_TO_M, pt.z * MM_TO_M);
            if (eng.dimStartPoint) {
              const distMm = Math.round(
                Math.hypot(
                  pt.x - eng.dimStartPoint.x,
                  pt.y - eng.dimStartPoint.y,
                  pt.z - eng.dimStartPoint.z,
                ),
              );
              setDimDraftInfo({ step: 2, distMm });
              eng.updateCustomDims(pt);
            } else if (eng.dimChainPts.length > 0) {
              eng.updateCustomDims(pt);
            } else {
              eng.requestRender();
            }
          }
          setHoverState('crosshair');
          return;
        } else if (eng.dimCursorMesh.visible) {
          eng.dimCursorMesh.visible = false;
          eng.requestRender();
        }

        if (eng.dragState) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          if (!raycaster.ray.intersectPlane(eng.dragState.plane, hitPoint)) return;

          const rawPos = hitPoint.sub(eng.dragState.grabOffset);

          if (eng.dragState.entityType === 'feature') {
            const feat = propsRef.current.roomFeatures.find((f) => f.id === eng.dragState!.entityId);
            if (!feat) return;
            const rawX = rawPos.x * M_TO_MM;
            const rawY = eng.dragState.vertical
              ? Math.max(0, Math.min(propsRef.current.room.height - feat.h, rawPos.y * M_TO_MM))
              : eng.dragState.startY;
            const rawZ = eng.dragState.vertical ? eng.dragState.startZ : rawPos.z * M_TO_MM;

            let nextX = Math.round(rawX);
            let nextZ = Math.round(rawZ);
            let nextRot = feat.rotationY;

            const step = propsRef.current.gridStepMm;
            if (step > 0) {
              nextX = Math.round(nextX / step) * step;
              nextZ = Math.round(nextZ / step) * step;
            }

            if (feat.wallSnap && !eng.dragState.vertical) {
              const wallSnap = snapToNearestWall(
                rawX,
                rawZ,
                feat.d,
                propsRef.current.room,
                420,
              );
              if (wallSnap) {
                nextX = wallSnap.x;
                nextZ = wallSnap.z;
                nextRot = wallSnap.rotationY;
              }
            }

            const finalY = Math.round(rawY);
            if (
              nextX !== feat.x ||
              finalY !== feat.y ||
              nextZ !== feat.z ||
              nextRot !== feat.rotationY
            ) {
              eng.dragState.moved = true;
              propsRef.current.onMoveFeatureLive(feat.id, nextX, finalY, nextZ, nextRot);
            }
            return;
          }

          // Dragging furniture module
          const mod = propsRef.current.modules.find((m) => m.id === eng.dragState!.entityId);
          if (!mod) return;

          const rawX = rawPos.x * M_TO_MM;
          const rawY = eng.dragState.vertical ? rawPos.y * M_TO_MM : eng.dragState.startY;
          const rawZ = eng.dragState.vertical ? eng.dragState.startZ : rawPos.z * M_TO_MM;

          const useMagnetic =
            propsRef.current.magneticSnap || e.altKey || (propsRef.current.blockCollisions && e.shiftKey);
          const snapped = snapPosition(
            { ...mod, x: rawX, y: rawY, z: rawZ },
            propsRef.current.modules,
            propsRef.current.room,
            {
              gridStepMm: propsRef.current.gridStepMm,
              magneticSnap: useMagnetic,
              clampToRoom: true,
              snapVertical: eng.dragState.vertical,
            },
          );

          eng.updateSnapGuides(snapped.guides);

          let finalX = snapped.x;
          let finalY = snapped.y;
          let finalZ = snapped.z;

          if (propsRef.current.blockCollisions && !e.shiftKey) {
            const resolved = resolveBlockedDragPosition(
              { ...mod, x: finalX, y: finalY, z: finalZ },
              {
                x: eng.dragState.lastValidX,
                y: eng.dragState.lastValidY,
                z: eng.dragState.lastValidZ,
              },
              propsRef.current.modules,
            );
            finalX = resolved.x;
            finalY = resolved.y;
            finalZ = resolved.z;
          }

          eng.dragState.lastValidX = finalX;
          eng.dragState.lastValidY = finalY;
          eng.dragState.lastValidZ = finalZ;

          if (finalX !== mod.x || finalY !== mod.y || finalZ !== mod.z) {
            eng.dragState.moved = true;
            propsRef.current.onMoveModuleLive(mod.id, finalX, finalY, finalZ);
          }
          return;
        }

        const now = performance.now();
        if (now - lastHoverCheck > 45) {
          lastHoverCheck = now;
          const hit = findHitEntity(e.clientX, e.clientY);
          setHoverState(hit ? 'grab' : 'none');
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const eng = engineRef.current;
        if (!eng) return;

        if (eng.dimSlideDrag) {
          const moved = eng.dimSlideDrag.moved;
          eng.dimSlideDrag = null;
          eng.controls.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (moved) propsRef.current.onCommitHistory();
          return;
        }

        if (eng.rapidDrag) {
          const rDrag = eng.rapidDrag;
          eng.rapidDrag = null;
          eng.controls.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (rDrag.mode === 'overall' && eng.rapidOverallPreview) {
            const rp = eng.rapidOverallPreview;
            propsRef.current.onAddCustomDimension(rp.p1, rp.p2, {
              kind: 'linear',
              offsetVec: rp.offsetVec,
              offsetMm: rp.offsetMm,
              moduleId: rDrag.mod.id,
            });
            playDimensionCascadeNote(0, 1);
            const rowItems = computeRowLevelOverallDims(
              rDrag.mod,
              propsRef.current.modules,
              rp,
            );
            if (rowItems.length > 0) {
              setPendingRowLevelPrompt({
                clientX: e.clientX,
                clientY: e.clientY,
                items: rowItems,
              });
            }
          } else if (rDrag.mode === 'interior' && eng.rapidInteriorPreview) {
            if (eng.cascadeRafId) {
              cancelAnimationFrame(eng.cascadeRafId);
              eng.cascadeRafId = 0;
            }
            const ri = eng.rapidInteriorPreview;
            const list = [...ri.segments];
            if (ri.liveTail && ri.liveTail.lengthMm >= 10) list.push(ri.liveTail);
            if (list.length > 0) {
              const payload = list.map((seg) => ({
                p1: seg.p1,
                p2: seg.p2,
                kind: 'linear' as const,
                offsetVec: ri.offsetVec,
                offsetMm: 0,
                moduleId: rDrag.mod.id,
                isInterior: true,
              }));
              if (propsRef.current.onAddCustomDimensionsBatch) {
                const createdIds = propsRef.current.onAddCustomDimensionsBatch(payload);
                if (Array.isArray(createdIds) && createdIds[0]) {
                  setSelectedDimId(createdIds[0]);
                }
              } else {
                payload.forEach((d) =>
                  propsRef.current.onAddCustomDimension(d.p1, d.p2, {
                    kind: d.kind,
                    offsetVec: d.offsetVec,
                    offsetMm: d.offsetMm,
                    moduleId: d.moduleId,
                    isInterior: true,
                  }),
                );
              }
              playInteriorCompleteChime();

              const neighbors = computeNeighborInteriorFillDims(
                rDrag.mod,
                propsRef.current.modules,
                ri.probeStart,
                ri.probeEnd,
              );
              const { renderMode: curRenderMode, section: curSection } = propsRef.current;
              const isOpaqueFront =
                curRenderMode !== 'translucent' &&
                curRenderMode !== 'wireframe' &&
                !curSection.enabled &&
                (rDrag.mod.doorCount > 0 || rDrag.mod.drawerCount > 0);
              if (neighbors.length > 0 || ri.crossedElements.length > 0 || isOpaqueFront) {
                setInteriorIncludeCrossed(ri.crossedElements.length > 0);
                setPendingInteriorPrompt({
                  clientX: e.clientX,
                  clientY: e.clientY,
                  moduleId: rDrag.mod.id,
                  crossedElements: ri.crossedElements,
                  offsetVec: ri.offsetVec,
                  neighbors,
                  occludedByFront: isOpaqueFront,
                });
              }
            }
          }
          eng.rapidOverallPreview = null;
          eng.rapidInteriorPreview = null;
          eng.updateCustomDims(null);
          return;
        }

        if (!eng.dragState) {
          return;
        }
        const dragSnapshot = { ...eng.dragState };
        const wasMoved = dragSnapshot.moved;
        eng.dragState = null;
        eng.controls.enabled = true;
        eng.updateSnapGuides([]);
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
          renderer.domElement.releasePointerCapture(e.pointerId);
        }
        if (wasMoved) {
          propsRef.current.onCommitHistory();
          if (dragSnapshot.entityType === 'module' && propsRef.current.onSwapModules) {
            const curMod = propsRef.current.modules.find((m) => m.id === dragSnapshot.entityId);
            if (curMod) {
              const droppedMod: SceneModule = {
                ...curMod,
                x: dragSnapshot.lastValidX,
                y: dragSnapshot.lastValidY,
                z: dragSnapshot.lastValidZ,
              };
              const modulesWithDropped = propsRef.current.modules.map((m) =>
                m.id === droppedMod.id ? droppedMod : m,
              );
              const stillColliding = findCollisions(droppedMod, modulesWithDropped).length > 0;
              if (!stillColliding) {
                preOverlapOriginsRef.current.delete(curMod.id);
              }
              const swapCand = findSnapSwapCandidate(
                droppedMod,
                {
                  x: dragSnapshot.originX,
                  y: dragSnapshot.originY,
                  z: dragSnapshot.originZ,
                  rotationY: dragSnapshot.originRotY,
                },
                propsRef.current.modules,
                propsRef.current.room,
              );
              if (swapCand) {
                const nb = propsRef.current.modules.find((m) => m.id === swapCand.neighborId);
                if (nb) {
                  const lowIsDragged = dragSnapshot.originY + curMod.h < nb.y + nb.h;
                  const extraFroms = swapCand.extraMoves
                    ?.map((em) => {
                      const uMod = propsRef.current.modules.find((m) => m.id === em.id);
                      if (!uMod) return null;
                      return {
                        id: em.id,
                        from: { x: uMod.x, y: uMod.y, z: uMod.z, rotY: uMod.rotationY },
                        arcSign: (lowIsDragged ? 1 : -0.45) as 1 | -0.45,
                      };
                    })
                    .filter((item): item is NonNullable<typeof item> => item !== null);
                  setPendingSwapPrompt({
                    clientX: e.clientX,
                    clientY: e.clientY,
                    candidate: swapCand,
                    fromDragged: {
                      x: droppedMod.x,
                      y: droppedMod.y,
                      z: droppedMod.z,
                      rotY: curMod.rotationY,
                    },
                    fromNeighbor: {
                      x: nb.x,
                      y: nb.y,
                      z: nb.z,
                      rotY: nb.rotationY,
                    },
                    extraFroms: extraFroms && extraFroms.length > 0 ? extraFroms : undefined,
                  });
                }
              }
            }
          }
        }
      };

      const cancelActiveDimDraft = (eng: NonNullable<typeof engineRef.current>) => {
        eng.dimStartPoint = null;
        eng.dimEndPoint = null;
        eng.dimChainPts = [];
        eng.dimOffsetVec = null;
        eng.dimOffsetMm = 0;
        eng.dimOffsetLocked = false;
        eng.rapidDrag = null;
        eng.rapidOverallPreview = null;
        eng.rapidInteriorPreview = null;
        eng.dimCursorMesh.visible = false;
        setDimDraftInfo({ step: 1 });
        eng.updateCustomDims(null);
      };

      const onContextMenu = (e: MouseEvent) => {
        e.preventDefault();
        const eng = engineRef.current;
        if (!eng) return;

        // Ignore if RMB was dragged to pan OrbitControls
        if (
          rmbDownPos &&
          Math.hypot(e.clientX - rmbDownPos.x, e.clientY - rmbDownPos.y) > 6
        ) {
          rmbDownPos = null;
          rmbDownTime = 0;
          return;
        }
        const heldMs = rmbDownTime ? performance.now() - rmbDownTime : 0;
        rmbDownPos = null;
        rmbDownTime = 0;

        // Smart Zero-Reach Dimension Workflow on Quick RMB:
        // 1) If finishing a chain/baseline/reverse with >= 2 pts -> commit it
        // 2) Else if mid-draft -> cancel current draft step back to step 1
        // 3) Else (idle) -> exit dimension mode cleanly (Hold RMB >240ms or Shift+RMB opens menu)
        if (propsRef.current.dimensionToolActive) {
          if (eng.dimChainPts.length >= 2) {
            const pts = [...eng.dimChainPts];
            const mode = propsRef.current.dimToolMode ?? 'chain';
            propsRef.current.onAddCustomDimension(pts[0], pts[pts.length - 1], {
              kind: mode as 'chain' | 'baseline' | 'reverse',
              points: pts,
              offsetVec: eng.dimOffsetVec ?? { x: 0, y: 1, z: 0 },
              offsetMm: eng.dimOffsetMm || 100,
            });
            cancelActiveDimDraft(eng);
            return;
          }

          const hasDraft = Boolean(
            eng.dimStartPoint || eng.dimEndPoint || eng.dimChainPts.length > 0,
          );
          if (!e.shiftKey && heldMs <= 240) {
            if (hasDraft) {
              cancelActiveDimDraft(eng);
              playToolExitClick();
            } else {
              cancelActiveDimDraft(eng);
              setPendingInteriorPrompt(null);
              setPendingRowLevelPrompt(null);
              propsRef.current.onToggleDimensionTool?.(false);
              playToolExitClick();
            }
            return;
          }
        }

        // Hit-test for context target: dim first, then module/feature, else room/empty
        const hitDimId = findHitDimId(e.clientX, e.clientY);
        if (hitDimId) {
          setSelectedDimId(hitDimId);
          eng.updateCustomDims(null);
          if (propsRef.current.useRadialMenu) {
            setRadialMenu({ x: e.clientX, y: e.clientY, targetType: 'dim', targetId: hitDimId });
          } else {
            setContextMenu({ x: e.clientX, y: e.clientY, targetType: 'dim', targetId: hitDimId });
          }
          return;
        }

        const hit = findHitEntity(e.clientX, e.clientY);
        if (hit) {
          propsRef.current.onSelectEntity(hit.entityId, hit.entityType);
          const worldPt = {
            x: Math.round(hit.point.x * M_TO_MM),
            y: Math.round(Math.max(0, hit.point.y * M_TO_MM)),
            z: Math.round(hit.point.z * M_TO_MM),
          };
          const hitNormal = { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z };
          if (propsRef.current.useRadialMenu) {
            setRadialMenu({
              x: e.clientX,
              y: e.clientY,
              targetType: hit.entityType,
              targetId: hit.entityId,
              worldPt,
              hitNormal,
            });
          } else {
            setContextMenu({
              x: e.clientX,
              y: e.clientY,
              targetType: hit.entityType,
              targetId: hit.entityId,
              worldPt,
              hitNormal,
            });
          }
          return;
        }

        const snapPt = computeSnappedDimPoint(e.clientX, e.clientY);
        const worldPt = snapPt ? { x: snapPt.x, y: snapPt.y, z: snapPt.z } : undefined;
        if (propsRef.current.useRadialMenu) {
          setRadialMenu({ x: e.clientX, y: e.clientY, targetType: 'empty', worldPt });
        } else {
          setContextMenu({ x: e.clientX, y: e.clientY, targetType: 'empty', worldPt });
        }
      };

      const onDblClick = (e: MouseEvent) => {
        const eng = engineRef.current;
        if (!eng) return;
        if (propsRef.current.dimensionToolActive) {
          cancelActiveDimDraft(eng);
          setPendingInteriorPrompt(null);
          setPendingRowLevelPrompt(null);
          propsRef.current.onToggleDimensionTool?.(false);
          playToolExitClick();
          return;
        }
        const sec = propsRef.current.section;
        if (sec.enabled && sec.mode === 'plane' && sec.pickPlaneActive) return;
        if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
        const hit = findHitEntity(e.clientX, e.clientY);
        if (hit && hit.entityType === 'module') {
          propsRef.current.onSelectEntity(hit.entityId, 'module');
          propsRef.current.onOpenModuleCard?.(hit.entityId);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);
      renderer.domElement.addEventListener('contextmenu', onContextMenu);
      renderer.domElement.addEventListener('dblclick', onDblClick);

      const resizeObserver = new ResizeObserver(() => {
        const eng = engineRef.current;
        if (!eng || !container) return;
        const cw = container.clientWidth || 1;
        const ch = container.clientHeight || 1;
        const asp = cw / ch;
        eng.perspCam.aspect = asp;
        eng.perspCam.updateProjectionMatrix();

        eng.orthoCam.left = -frustumHalfH * asp;
        eng.orthoCam.right = frustumHalfH * asp;
        eng.orthoCam.top = frustumHalfH;
        eng.orthoCam.bottom = -frustumHalfH;
        eng.orthoCam.updateProjectionMatrix();

        eng.renderer.setSize(cw, ch, false);
        eng.requestRender();
      });
      resizeObserver.observe(container);

      const handleContextLost = (ev: Event) => {
        ev.preventDefault();
        setWebglError('Контекст 3D-рендеринга временно приостановлен. Перезагрузите страницу.');
      };
      const handleContextRestored = () => {
        setWebglError(null);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        if (engineRef.current?.cascadeRafId) {
          cancelAnimationFrame(engineRef.current.cascadeRafId);
        }
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
        renderer.domElement.removeEventListener('contextmenu', onContextMenu);
        renderer.domElement.removeEventListener('dblclick', onDblClick);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        controls.dispose();
        disposeGroupChildren(roomGroup);
        disposeGroupChildren(luminairesGroup);
        disposeGroupChildren(modulesGroup);
        disposeGroupChildren(featuresGroup);
        disposeGroupChildren(gizmoGroup);
        disposeGroupChildren(guidesGroup);
        disposeGroupChildren(dimsGroup);
        disposeGroupChildren(customDimsGroup);
        disposeGroupChildren(sectionCapGroup);
        disposeGroupChildren(sectionContoursGroup);
        disposeGroupChildren(sectionHelperGroup);
        hatchCapMat.dispose();
        hatchOutlineMat.dispose();
        localContourMat.dispose();
        ghostGeo.dispose();
        ghostMat.dispose();
        dimCursorGeo.dispose();
        dimCursorMat.dispose();
        clearAssembly();
        assemblyHw.dispose();
        scene.remove(assemblyHw.root);
        syncRealisticPhotoSheetsForScene(false, [], 1);
        disposeCachedTexturesAndMaterials();
        renderer.dispose();
        if (renderer.domElement.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
        engineRef.current = null;
      };
    }, []);

    useEffect(() => {
      engineRef.current?.rebuildRoom();
    }, [props.room, props.showGrid]);

    useEffect(() => {
      engineRef.current?.requestRender();
    }, [
      props.visualizationSettings,
      props.modules,
      props.roomFeatures,
      props.renderMode,
      props.cameraMode,
      props.materialRevision,
    ]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.syncEntities();
      eng.updateGizmoAndDims();
      eng.updateSectionVisuals();
    }, [
      props.modules,
      props.roomFeatures,
      props.selectedId,
      props.selectedType,
      props.collisionDetection,
      props.showDimensions,
      props.renderMode,
      props.materialRevision,
      photoSheetRev,
    ]);

    useEffect(() => {
      if (engineRef.current?.dragState) return;
      for (const id of Array.from(preOverlapOriginsRef.current.keys())) {
        const mod = props.modules.find((m) => m.id === id);
        if (!mod || findCollisions(mod, props.modules).length === 0) {
          preOverlapOriginsRef.current.delete(id);
        }
      }
    }, [props.modules]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const isRealistic = props.renderMode === 'realistic';
      const activeIds = new Set<string>();
      if (isRealistic) {
        for (const mod of props.modules) {
          if (!mod.visible) continue;
          activeIds.add(mod.bodyMaterialId);
          activeIds.add(mod.frontMaterialId);
          if (mod.hasCountertop) {
            activeIds.add(mod.topMaterialId);
          }
        }
      }
      syncRealisticPhotoSheetsForScene(
        isRealistic,
        Array.from(activeIds),
        eng.maxAnisotropy,
        () => {
          const currentEng = engineRef.current;
          if (!currentEng) return;
          currentEng.syncEntities();
          currentEng.requestRender();
        },
      );
    }, [props.renderMode, props.modules, props.materialRevision, photoSheetRev]);

    useEffect(() => {
      engineRef.current?.updateSectionVisuals();
    }, [props.section, props.room]);

    useEffect(() => {
      engineRef.current?.updateCustomDims(null);
    }, [
      props.customDimensions,
      selectedDimId,
      props.showDimensions,
      props.renderMode,
      props.section.enabled,
      props.modules,
    ]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.dimStartPoint = null;
      eng.dimEndPoint = null;
      eng.dimOffsetVec = null;
      eng.dimOffsetMm = 0;
      eng.dimOffsetLocked = false;
      eng.dimChainPts = [];
      eng.rapidOverallPreview = null;
      eng.rapidInteriorPreview = null;
      if (!props.dimensionToolActive) {
        eng.dimCursorMesh.visible = false;
        setDimDraftInfo(null);
        setHoverState('none');
      } else {
        setDimDraftInfo({ step: 1 });
        setHoverState('crosshair');
      }
      eng.updateCustomDims(null);
    }, [props.dimensionToolActive, props.dimToolMode]);

    useEffect(() => {
      engineRef.current?.applyCameraPreset(props.cameraMode, false);
    }, [props.cameraMode]);

    // Drag & Drop from Library Panel
    const raycasterDnd = useRef(new THREE.Raycaster());
    const ndcDnd = useRef(new THREE.Vector2());
    const planeDnd = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
    const hitDnd = useRef(new THREE.Vector3());

    const computeDropCoords = (clientX: number, clientY: number, templateId: string) => {
      const eng = engineRef.current;
      const tpl = TEMPLATE_MAP[templateId];
      if (!eng || !tpl) return null;

      const rect = eng.renderer.domElement.getBoundingClientRect();
      ndcDnd.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcDnd.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;

      planeDnd.current.set(new THREE.Vector3(0, 1, 0), -tpl.defaultY * MM_TO_M);
      raycasterDnd.current.setFromCamera(ndcDnd.current, eng.activeCam);

      if (!raycasterDnd.current.ray.intersectPlane(planeDnd.current, hitDnd.current)) {
        const bounds = getRoomBounds(props.room);
        return {
          x: Math.round((bounds.minX + bounds.maxX) / 2),
          y: tpl.defaultY,
          z: Math.round(bounds.minZ + tpl.defaultDims.d / 2),
          guides: [] as SnapGuide[],
          tpl,
        };
      }

      const rawX = hitDnd.current.x * M_TO_MM;
      const rawZ = hitDnd.current.z * M_TO_MM;
      const snapped = snapPosition(
        {
          id: '__ghost',
          x: rawX,
          y: tpl.defaultY,
          z: rawZ,
          w: tpl.defaultDims.w,
          h: tpl.defaultDims.h,
          d: tpl.defaultDims.d,
          rotationY: 0,
        },
        props.modules,
        props.room,
        {
          gridStepMm: props.gridStepMm,
          magneticSnap: props.magneticSnap,
          clampToRoom: true,
        },
      );

      return { ...snapped, tpl };
    };

    const computeFeatureDropCoords = (clientX: number, clientY: number, templateId: string) => {
      const eng = engineRef.current;
      const tpl = ROOM_FEATURE_MAP[templateId];
      if (!eng || !tpl) return null;

      const rect = eng.renderer.domElement.getBoundingClientRect();
      ndcDnd.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcDnd.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      planeDnd.current.set(new THREE.Vector3(0, 1, 0), -tpl.defaultY * MM_TO_M);
      raycasterDnd.current.setFromCamera(ndcDnd.current, eng.activeCam);

      let rawX = props.room.width / 2;
      let rawZ = tpl.defaultDims.d / 2;
      if (raycasterDnd.current.ray.intersectPlane(planeDnd.current, hitDnd.current)) {
        rawX = hitDnd.current.x * M_TO_MM;
        rawZ = hitDnd.current.z * M_TO_MM;
      }

      let x = Math.round(rawX);
      let z = Math.round(rawZ);
      let rot = 0;

      if (tpl.wallSnap) {
        const wallSnap = snapToNearestWall(rawX, rawZ, tpl.defaultDims.d, props.room, 900);
        if (wallSnap) {
          x = wallSnap.x;
          z = wallSnap.z;
          rot = wallSnap.rotationY;
        }
      }
      return { x, y: tpl.defaultY, z, rotationY: rot, tpl };
    };

    const findMeshHitForMaterial = (clientX: number, clientY: number) => {
      const eng = engineRef.current;
      if (!eng) return null;
      const rect = eng.renderer.domElement.getBoundingClientRect();
      ndcDnd.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcDnd.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycasterDnd.current.setFromCamera(ndcDnd.current, eng.activeCam);
      const hits = raycasterDnd.current
        .intersectObjects(eng.modulesGroup.children, true)
        .filter((h) => (h.object as THREE.Mesh).isMesh);
      if (hits.length === 0) return null;

      const mesh = hits[0].object as THREE.Mesh;
      const partRole = (mesh.userData.partRole as 'body' | 'front' | 'top' | 'hardware') ?? 'front';
      let obj: THREE.Object3D | null = mesh;
      while (obj && !obj.userData.moduleId) {
        obj = obj.parent;
      }
      if (!obj?.userData.moduleId) return null;
      return { moduleId: obj.userData.moduleId as string, partRole };
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      const dragTpl = (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl;
      const dragFeat = (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat;
      const dragMat = (window as unknown as { __pro100DragMat?: string }).__pro100DragMat;
      const dragMilling = (window as unknown as { __pro100DragMilling?: string }).__pro100DragMilling;

      const hasTpl = e.dataTransfer.types.includes('application/x-pro100-template') || Boolean(dragTpl);
      const hasFeat = e.dataTransfer.types.includes('application/x-pro100-feature') || Boolean(dragFeat);
      const hasMat = e.dataTransfer.types.includes('application/x-pro100-material') || Boolean(dragMat);
      const hasMilling = e.dataTransfer.types.includes('application/x-pro100-milling') || Boolean(dragMilling);
      if (!hasTpl && !hasFeat && !hasMat && !hasMilling) return;

      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';

      const eng = engineRef.current;
      if (!eng) return;

      if (hasTpl && dragTpl) {
        const res = computeDropCoords(e.clientX, e.clientY, dragTpl);
        if (!res) return;
        eng.ghostMesh.visible = true;
        eng.ghostMesh.scale.set(
          res.tpl.defaultDims.w * MM_TO_M,
          res.tpl.defaultDims.h * MM_TO_M,
          res.tpl.defaultDims.d * MM_TO_M,
        );
        eng.ghostMesh.position.set(
          res.x * MM_TO_M,
          (res.y + res.tpl.defaultDims.h / 2) * MM_TO_M,
          res.z * MM_TO_M,
        );
        eng.ghostMesh.rotation.set(0, 0, 0);
        eng.updateSnapGuides(res.guides);
        eng.requestRender();
        return;
      }

      if (hasFeat && dragFeat) {
        const res = computeFeatureDropCoords(e.clientX, e.clientY, dragFeat);
        if (!res) return;
        eng.ghostMesh.visible = true;
        eng.ghostMesh.scale.set(
          res.tpl.defaultDims.w * MM_TO_M,
          res.tpl.defaultDims.h * MM_TO_M,
          res.tpl.defaultDims.d * MM_TO_M,
        );
        eng.ghostMesh.position.set(
          res.x * MM_TO_M,
          (res.y + res.tpl.defaultDims.h / 2) * MM_TO_M,
          res.z * MM_TO_M,
        );
        eng.ghostMesh.rotation.set(0, THREE.MathUtils.degToRad(res.rotationY), 0);
        eng.requestRender();
        return;
      }

      if (hasMat || hasMilling) {
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          const mod = props.modules.find((m) => m.id === hit.moduleId);
          if (hasMilling) {
            setMaterialDropHint(mod ? `${mod.name} → Фрезеровка фасада` : null);
          } else {
            const roleLabel =
              hit.partRole === 'top'
                ? 'Столешница'
                : hit.partRole === 'body'
                  ? 'Корпус'
                  : 'Фасад';
            setMaterialDropHint(mod ? `${mod.name} → ${roleLabel}` : null);
          }
        } else {
          setMaterialDropHint(null);
        }
      }
    };

    const handleDragLeave = () => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.ghostMesh.visible = false;
      eng.updateSnapGuides([]);
      setMaterialDropHint(null);
      eng.requestRender();
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const eng = engineRef.current;
      if (!eng) return;

      eng.ghostMesh.visible = false;
      eng.updateSnapGuides([]);
      setMaterialDropHint(null);

      const templateId =
        e.dataTransfer.getData('application/x-pro100-template') ||
        (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl;
      if (templateId && TEMPLATE_MAP[templateId]) {
        const res = computeDropCoords(e.clientX, e.clientY, templateId);
        if (res) {
          props.onDropTemplate(templateId, res.x, res.y, res.z);
        }
        (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl = undefined;
        eng.requestRender();
        return;
      }

      const featureId =
        e.dataTransfer.getData('application/x-pro100-feature') ||
        (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat;
      if (featureId && ROOM_FEATURE_MAP[featureId]) {
        const res = computeFeatureDropCoords(e.clientX, e.clientY, featureId);
        if (res) {
          props.onDropFeature(featureId, res.x, res.y, res.z, res.rotationY);
        }
        (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat = undefined;
        eng.requestRender();
        return;
      }

      const materialId =
        e.dataTransfer.getData('application/x-pro100-material') ||
        (window as unknown as { __pro100DragMat?: string }).__pro100DragMat;
      if (materialId && MATERIAL_MAP[materialId]) {
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          props.onDropMaterial(materialId, hit.moduleId, hit.partRole, e.shiftKey);
        }
        (window as unknown as { __pro100DragMat?: string }).__pro100DragMat = undefined;
      }

      const millingId =
        e.dataTransfer.getData('application/x-pro100-milling') ||
        (window as unknown as { __pro100DragMilling?: string }).__pro100DragMilling;
      if (millingId) {
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          props.onDropMilling?.(millingId, hit.moduleId, e.shiftKey);
        }
        (window as unknown as { __pro100DragMilling?: string }).__pro100DragMilling = undefined;
      }
      eng.requestRender();
    };

    return (
      <div
        className="absolute inset-0 overflow-hidden bg-[#eef1f6]"
        style={{
          cursor:
            hoverState === 'crosshair' ||
            (props.section.enabled &&
              ((props.section.mode === 'plane' && props.section.pickPlaneActive) ||
                (props.section.mode === 'local' && props.section.pickCenterActive)))
              ? 'crosshair'
              : hoverState === 'grab'
                ? 'grab'
                : 'default',
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div ref={mountRef} className="absolute inset-0" />

        {materialDropHint && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-blue-300 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-md">
            Назначить текстуру: {materialDropHint}
          </div>
        )}

        {props.dimensionToolActive && (() => {
          const mode = props.dimToolMode ?? 'linear';
          const def = UNIFIED_DIM_TOOL_MAP[mode] ?? UNIFIED_DIM_TOOLS[0];
          const hint =
            mode === 'rapid-overall' || mode === 'rapid-interior'
              ? def.hint3D
              : dimDraftInfo?.step === 3
                ? 'Клик 3 — вынос размера (ПКМ — отмена)'
                : dimDraftInfo?.step === 2
                  ? `Длина: ${dimDraftInfo.distMm ?? 0} мм (ПКМ — сброс)`
                  : def.hint3D;
          return (
            <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 shadow-lg">
              <span className="rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
                {def.short}
              </span>
              <span className="text-slate-600 whitespace-nowrap">{hint}</span>
              <button
                type="button"
                onClick={() => {
                  props.onToggleDimensionTool?.(false);
                  playToolExitClick();
                }}
                title="Выйти в режим выбора (или ПКМ / 2×ЛКМ)"
                className="ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                Выход
              </button>
            </div>
          );
        })()}

        {selectedDimId && !props.dimensionToolActive && (
          <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 shadow-md">
            <span>Размер выбран — потяните его за линию или</span>
            <button
              type="button"
              onClick={() => {
                props.onDeleteCustomDimension?.(selectedDimId);
                setSelectedDimId(null);
              }}
              className="rounded bg-red-50 px-2 py-0.5 font-semibold text-red-700 hover:bg-red-100"
            >
              Удалить
            </button>
            <button
              type="button"
              onClick={() => setSelectedDimId(null)}
              className="text-slate-400 hover:text-slate-700"
            >
              ×
            </button>
          </div>
        )}

        {props.section.enabled && props.section.mode === 'plane' && props.section.pickPlaneActive && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-sky-400 bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
            Кликните по стене или грани модуля, чтобы задать секущую плоскость (или Shift+клик)
          </div>
        )}

        {props.section.enabled && props.section.mode === 'local' && props.section.pickCenterActive && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-sky-400 bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
            Кликните в 3D-сцене, чтобы задать центр местного сечения (или Shift+клик)
          </div>
        )}

        {/* Right-Click 3D Context Menu with Selective Delete, Radial Toggle & Section Settings */}
        {contextMenu && (
          <div
            className="fixed inset-0 z-50"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setContextMenu(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          >
            <div
              className="cad-scroll fixed max-h-[85vh] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-800 shadow-2xl"
              style={{
                left: Math.min(window.innerWidth - 296, Math.max(8, contextMenu.x)),
                top: Math.min(window.innerHeight - 420, Math.max(8, contextMenu.y)),
              }}
            >
              {/* Header + Radial Switch */}
              <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5">
                <span className="font-bold text-slate-900">
                  {contextMenu.targetType === 'dim'
                    ? 'Выбранный размер'
                    : contextMenu.targetType === 'module'
                      ? 'Действия с модулем'
                      : contextMenu.targetType === 'feature'
                        ? 'Элемент помещения'
                        : '3D-сцена'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const { x, y, targetType, targetId, worldPt, hitNormal } = contextMenu;
                    setContextMenu(null);
                    setRadialMenu({ x, y, targetType, targetId, worldPt, hitNormal });
                  }}
                  className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                >
                  Круговое меню
                </button>
              </div>

              {/* Target-Specific Selective Deletion & Actions */}
              {contextMenu.targetType === 'dim' && contextMenu.targetId && (
                <div className="mb-2 flex flex-col gap-1 border-b border-slate-100 pb-2">
                  <button
                    type="button"
                    onClick={() => {
                      props.onDeleteCustomDimension?.(contextMenu.targetId!);
                      if (selectedDimId === contextMenu.targetId) setSelectedDimId(null);
                      setContextMenu(null);
                    }}
                    className="rounded-md bg-red-50 px-2.5 py-1.5 text-left font-semibold text-red-700 hover:bg-red-100"
                  >
                    Удалить этот размер
                  </button>
                </div>
              )}

              {contextMenu.targetType === 'module' && contextMenu.targetId && (
                <div className="mb-2 flex flex-col gap-1 border-b border-slate-100 pb-2">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        props.onDuplicateModule?.(contextMenu.targetId!);
                        setContextMenu(null);
                      }}
                      className="rounded border border-slate-200 px-2 py-1 text-left hover:bg-slate-50"
                    >
                      Дублировать
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        props.onRotateModule?.(contextMenu.targetId!, 90);
                        setContextMenu(null);
                      }}
                      className="rounded border border-slate-200 px-2 py-1 text-left hover:bg-slate-50"
                    >
                      Повернуть +90°
                    </button>
                  </div>
                  {contextMenu.worldPt && (
                    <button
                      type="button"
                      onClick={() => {
                        props.onUpdateSection({
                          enabled: true,
                          mode: 'local',
                          localCenter: contextMenu.worldPt!,
                          pickCenterActive: false,
                        });
                        setContextMenu(null);
                      }}
                      className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-left font-medium text-sky-800 hover:bg-sky-100"
                    >
                      Поставить местное сечение здесь
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      props.onDeleteModule?.(contextMenu.targetId!);
                      setContextMenu(null);
                    }}
                    className="rounded-md bg-red-50 px-2.5 py-1.5 text-left font-semibold text-red-700 hover:bg-red-100"
                  >
                    Удалить модуль
                  </button>
                </div>
              )}

              {contextMenu.targetType === 'feature' && contextMenu.targetId && (
                <div className="mb-2 flex flex-col gap-1 border-b border-slate-100 pb-2">
                  <button
                    type="button"
                    onClick={() => {
                      props.onDeleteFeature?.(contextMenu.targetId!);
                      setContextMenu(null);
                    }}
                    className="rounded-md bg-red-50 px-2.5 py-1.5 text-left font-semibold text-red-700 hover:bg-red-100"
                  >
                    Удалить элемент помещения
                  </button>
                </div>
              )}

              {/* Dimension Tools inside Context Menu */}
              <div className="mb-2 border-b border-slate-100 pb-2">
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>Размеры в 3D</span>
                  {props.dimensionToolActive && (
                    <button
                      type="button"
                      onClick={() => {
                        props.onToggleDimensionTool?.(false);
                        setContextMenu(null);
                      }}
                      className="text-[10px] font-semibold text-red-600 hover:underline"
                    >
                      Отключить
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {DIM_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        props.onChangeDimToolMode?.(opt.id);
                        props.onToggleDimensionTool?.(true);
                        setContextMenu(null);
                      }}
                      className={`rounded border px-2 py-1 text-left text-[11px] transition-colors ${
                        props.dimensionToolActive && (props.dimToolMode ?? 'linear') === opt.id
                          ? 'border-orange-400 bg-orange-50 font-semibold text-orange-800'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              </div>

              {/* Embedded Local Section / Plane Section Settings */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Настройки разреза и сечения</span>
                  <label className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-sky-700">
                    <input
                      type="checkbox"
                      checked={props.section.enabled}
                      onChange={(e) =>
                        props.onUpdateSection({
                          enabled: e.target.checked,
                          localCenter:
                            e.target.checked && contextMenu.worldPt
                              ? contextMenu.worldPt
                              : props.section.localCenter,
                        })
                      }
                    />
                    <span>Вкл</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-1 rounded border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      props.onUpdateSection({
                        enabled: true,
                        mode: 'plane',
                        pickCenterActive: false,
                      })
                    }
                    className={`rounded py-1 text-[11px] font-medium ${
                      props.section.mode === 'plane'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    Плоскость
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      props.onUpdateSection({
                        enabled: true,
                        mode: 'local',
                        localCenter: contextMenu.worldPt ?? props.section.localCenter,
                        pickPlaneActive: false,
                      })
                    }
                    className={`rounded py-1 text-[11px] font-medium ${
                      props.section.mode === 'local'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    Местное сечение
                  </button>
                </div>

                {props.section.mode === 'local' ? (
                  <div className="flex flex-col gap-1.5 rounded-lg border border-sky-100 bg-sky-50/70 p-2">
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['sphere', 'Сфера'],
                          ['box', 'Куб'],
                          ['cylinder', 'Цилиндр'],
                        ] as Array<[LocalCutShape, string]>
                      ).map(([sh, lbl]) => (
                        <button
                          key={sh}
                          type="button"
                          onClick={() => props.onUpdateSection({ enabled: true, mode: 'local', localShape: sh })}
                          className={`rounded py-0.5 text-[11px] font-medium ${
                            props.section.localShape === sh
                              ? 'bg-sky-600 text-white'
                              : 'bg-white text-slate-700 hover:bg-sky-100'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span>Диаметр / размер:</span>
                      <span className="font-mono-num font-bold text-sky-800">
                        {props.section.localDiameterMm} мм
                      </span>
                    </div>
                    <input
                      type="range"
                      min={200}
                      max={3000}
                      step={20}
                      value={props.section.localDiameterMm}
                      onChange={(e) =>
                        props.onUpdateSection({
                          enabled: true,
                          mode: 'local',
                          localDiameterMm: Number(e.target.value),
                        })
                      }
                      className="w-full accent-sky-600"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-1 text-[11px]">
                        <input
                          type="checkbox"
                          checked={props.section.showContours}
                          onChange={(e) =>
                            props.onUpdateSection({ showContours: e.target.checked })
                          }
                        />
                        <span>Лёгкие контуры</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          props.onUpdateSection({
                            enabled: true,
                            mode: 'local',
                            pickCenterActive: true,
                          });
                          setContextMenu(null);
                        }}
                        className="rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-800 hover:bg-sky-100"
                      >
                        Указать центр
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 rounded-lg border border-sky-100 bg-sky-50/70 p-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span>Смещение плоскости:</span>
                      <span className="font-mono-num font-bold text-sky-800">
                        {props.section.planeOffsetMm} мм
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2500}
                      max={2500}
                      step={10}
                      value={props.section.planeOffsetMm}
                      onChange={(e) =>
                        props.onUpdateSection({
                          enabled: true,
                          mode: 'plane',
                          planeOffsetMm: Number(e.target.value),
                        })
                      }
                      className="w-full accent-sky-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        props.onUpdateSection({
                          enabled: true,
                          mode: 'plane',
                          pickPlaneActive: true,
                        });
                        setContextMenu(null);
                      }}
                      className="rounded border border-sky-300 bg-white px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      Указать по грани / стене
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-1 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      props.onCaptureSectionSnapshot?.();
                      setContextMenu(null);
                    }}
                    className="flex-1 rounded bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
                  >
                    В чертежи {props.savedSectionCount ? `(${props.savedSectionCount})` : ''}
                  </button>
                  <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[10px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={Boolean(props.useRadialMenu)}
                      onChange={() => props.onToggleRadialMenu?.()}
                    />
                    <span>По умолчанию круг</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Radial Pie Menu in 3D Scene */}
        {radialMenu && (
          <RadialPieMenu
            x={radialMenu.x}
            y={radialMenu.y}
            items={SCENE_RADIAL_COMMANDS}
            activeId={
              props.dimensionToolActive ? `dim:${props.dimToolMode ?? 'linear'}` : 'select'
            }
            onSelect={(id) => {
              const { x, y, targetType, targetId, worldPt, hitNormal } = radialMenu;
              setRadialMenu(null);
              if (id === 'select') {
                props.onToggleDimensionTool?.(false);
                return;
              }
              if (id === 'sec:settings') {
                setContextMenu({
                  x,
                  y,
                  targetType: targetType ?? 'empty',
                  targetId,
                  worldPt,
                  hitNormal,
                });
                return;
              }
              if (id === 'sec:local') {
                props.onToggleDimensionTool?.(false);
                props.onUpdateSection({
                  enabled: true,
                  mode: 'local',
                  localCenter: worldPt ?? props.section.localCenter,
                  pickCenterActive: !worldPt,
                });
                return;
              }
              if (id === 'sec:plane') {
                props.onToggleDimensionTool?.(false);
                props.onUpdateSection({
                  enabled: true,
                  mode: 'plane',
                  pickPlaneActive: true,
                });
                return;
              }
              if (id.startsWith('dim:')) {
                const mode = id.slice(4) as DimToolMode;
                props.onChangeDimToolMode?.(mode);
                props.onToggleDimensionTool?.(true);
              }
            }}
            onClose={() => setRadialMenu(null)}
          />
        )}

        {pendingInteriorPrompt && (
          <div
            className="fixed z-50 w-80 rounded-xl border border-teal-200 bg-white p-3 text-xs text-slate-800 shadow-2xl"
            style={{
              left: Math.min(window.innerWidth - 332, Math.max(10, pendingInteriorPrompt.clientX + 12)),
              top: Math.min(window.innerHeight - 200, Math.max(10, pendingInteriorPrompt.clientY - 12)),
            }}
          >
            {pendingInteriorPrompt.neighbors.length > 0 ? (
              <>
                <div className="font-bold text-slate-900">
                  Проставить внутренние размеры в соседних модулях?
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Найдено соседних модулей в ряду: <span className="font-semibold text-teal-700">{pendingInteriorPrompt.neighbors.length}</span>. Построить каскадно по их полкам и перегородкам?
                </p>
                {pendingInteriorPrompt.occludedByFront && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                    <span>Размеры за фасадами (включите «Прозрачный»)</span>
                    {props.onChangeRenderMode && (
                      <button
                        type="button"
                        onClick={() => props.onChangeRenderMode?.('translucent')}
                        className="shrink-0 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-700"
                      >
                        Прозрачный
                      </button>
                    )}
                  </div>
                )}
                {pendingInteriorPrompt.crossedElements.length > 0 && (
                  <label className="mt-2 flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                    <input
                      type="checkbox"
                      checked={interiorIncludeCrossed}
                      onChange={(e) => setInteriorIncludeCrossed(e.target.checked)}
                    />
                    <span>
                      Вынести толщину пересечённых полок/стоек ({pendingInteriorPrompt.crossedElements.length})
                    </span>
                  </label>
                )}
                <div className="mt-2.5 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingInteriorPrompt(null)}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Нет
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const promptData = pendingInteriorPrompt;
                      const includeCrossed = interiorIncludeCrossed;
                      setPendingInteriorPrompt(null);
                      const eng = engineRef.current;
                      if (!eng) return;

                      // Build compact callouts tightly hugging the dimension line
                      const calloutBatch: Array<Omit<CustomDimension, 'id'>> = [];
                      if (includeCrossed) {
                        const addCalloutsFor = (
                          modId: string,
                          elems: InteriorCrossedElement[],
                        ) => {
                          elems.forEach((el, idx) => {
                            const ox = el.oppositeDirWorld.x;
                            const oy = el.oppositeDirWorld.y + (idx % 2 === 0 ? 0.14 : 0.28);
                            const oz = el.oppositeDirWorld.z;
                            const len = Math.hypot(ox, oy, oz) || 1;
                            calloutBatch.push({
                              p1: el.mid,
                              p2: el.p2,
                              kind: 'callout',
                              offsetVec: {
                                x: Number((ox / len).toFixed(4)),
                                y: Number((oy / len).toFixed(4)),
                                z: Number((oz / len).toFixed(4)),
                              },
                              offsetMm: 26 + (idx % 2) * 14,
                              customText: `${el.thicknessMm}`,
                              moduleId: modId,
                              isInterior: true,
                            });
                          });
                        };
                        addCalloutsFor(promptData.moduleId, promptData.crossedElements);
                        promptData.neighbors.forEach((n) =>
                          addCalloutsFor(n.moduleId, n.crossedElements),
                        );
                      }

                      // Build staggered interior segments across all neighboring modules
                      const animItems: typeof eng.cascadeAnims = [];
                      const finalBatch: Array<Omit<CustomDimension, 'id'>> = [];
                      const nowStart = performance.now();
                      let segStep = 0;

                      promptData.neighbors.forEach((n) => {
                        n.segments.forEach((seg) => {
                          animItems.push({
                            moduleId: n.moduleId,
                            p1: seg.p1,
                            p2: seg.p2,
                            offsetVec: n.offsetVec,
                            targetOffsetMm: 0,
                            startTime: nowStart + segStep * 65,
                            duration: 150,
                            playedSound: false,
                          });
                          finalBatch.push({
                            p1: seg.p1,
                            p2: seg.p2,
                            kind: 'linear',
                            offsetVec: n.offsetVec,
                            offsetMm: 0,
                            moduleId: n.moduleId,
                            isInterior: true,
                          });
                          segStep += 1;
                        });
                      });

                      if (animItems.length === 0) {
                        if (calloutBatch.length > 0) {
                          propsRef.current.onAddCustomDimensionsBatch?.(calloutBatch);
                        }
                        return;
                      }

                      if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);
                      eng.cascadeAnims = animItems;

                      const tickInteriorCascade = () => {
                        const currentEng = engineRef.current;
                        if (!currentEng) return;
                        const now = performance.now();
                        let allDone = true;

                        currentEng.cascadeAnims.forEach((anim, idx) => {
                          if (now >= anim.startTime && !anim.playedSound) {
                            anim.playedSound = true;
                            playInteriorCascadeNote(idx, currentEng.cascadeAnims.length);
                          }
                          if (now < anim.startTime + anim.duration) {
                            allDone = false;
                          }
                        });

                        currentEng.updateCustomDims(null);

                        if (!allDone) {
                          currentEng.cascadeRafId = requestAnimationFrame(tickInteriorCascade);
                        } else {
                          currentEng.cascadeAnims = [];
                          currentEng.cascadeRafId = 0;
                          playInteriorCompleteChime();
                          const combined = [...finalBatch, ...calloutBatch];
                          if (propsRef.current.onAddCustomDimensionsBatch) {
                            propsRef.current.onAddCustomDimensionsBatch(combined);
                          } else {
                            combined.forEach((b) =>
                              propsRef.current.onAddCustomDimension(b.p1, b.p2, {
                                kind: b.kind,
                                offsetVec: b.offsetVec,
                                offsetMm: b.offsetMm,
                                customText: b.customText,
                                moduleId: b.moduleId,
                                isInterior: true,
                              }),
                            );
                          }
                          currentEng.updateCustomDims(null);
                        }
                      };

                      eng.cascadeRafId = requestAnimationFrame(tickInteriorCascade);
                    }}
                    className="rounded-md bg-teal-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                  >
                    Да, каскадом
                  </button>
                </div>
              </>
            ) : pendingInteriorPrompt.crossedElements.length > 0 ? (
              <>
                <div className="font-bold text-slate-900">
                  Проставить размеры пересечённых элементов?
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Пересечено полок / стоек: {pendingInteriorPrompt.crossedElements.length}. Вынести их толщину рядом с размерной линией?
                </p>
                {pendingInteriorPrompt.occludedByFront && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                    <span>Размеры за фасадами (нужен «Прозрачный» режим)</span>
                    {props.onChangeRenderMode && (
                      <button
                        type="button"
                        onClick={() => props.onChangeRenderMode?.('translucent')}
                        className="shrink-0 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-700"
                      >
                        Прозрачный
                      </button>
                    )}
                  </div>
                )}
                <div className="mt-2.5 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingInteriorPrompt(null)}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Нет
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const { crossedElements, moduleId } = pendingInteriorPrompt;
                      const batch = crossedElements.map((el, idx) => {
                        const ox = el.oppositeDirWorld.x;
                        const oy = el.oppositeDirWorld.y + (idx % 2 === 0 ? 0.14 : 0.28);
                        const oz = el.oppositeDirWorld.z;
                        const len = Math.hypot(ox, oy, oz) || 1;
                        return {
                          p1: el.mid,
                          p2: el.p2,
                          kind: 'callout' as const,
                          offsetVec: {
                            x: Number((ox / len).toFixed(4)),
                            y: Number((oy / len).toFixed(4)),
                            z: Number((oz / len).toFixed(4)),
                          },
                          offsetMm: 26 + (idx % 2) * 14,
                          customText: `${el.thicknessMm}`,
                          moduleId,
                          isInterior: true,
                        };
                      });
                      if (props.onAddCustomDimensionsBatch) {
                        props.onAddCustomDimensionsBatch(batch);
                      } else {
                        batch.forEach((b) =>
                          props.onAddCustomDimension(b.p1, b.p2, {
                            kind: b.kind,
                            offsetVec: b.offsetVec,
                            offsetMm: b.offsetMm,
                            customText: b.customText,
                            moduleId: b.moduleId,
                            isInterior: true,
                          }),
                        );
                      }
                      playInteriorCompleteChime();
                      setPendingInteriorPrompt(null);
                    }}
                    className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    Да, вынести ({pendingInteriorPrompt.crossedElements.length})
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="font-bold text-slate-900">
                  Внутренние размеры за фасадами
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Размеры проставлены на границе полок внутри модуля. В обычном режиме они скрыты фасадами — переключить на «Прозрачный»?
                </p>
                <div className="mt-2.5 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingInteriorPrompt(null)}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Оставить как есть
                  </button>
                  {props.onChangeRenderMode && (
                    <button
                      type="button"
                      onClick={() => {
                        props.onChangeRenderMode?.('translucent');
                        setPendingInteriorPrompt(null);
                      }}
                      className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      Включить «Прозрачный»
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Rapid Overall Module Prompt: "Расставить все на уровне?" with Cascade Animation + Sound */}
        {pendingRowLevelPrompt && (
          <div
            className="fixed z-50 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-2xl"
            style={{
              left: Math.min(window.innerWidth - 300, Math.max(10, pendingRowLevelPrompt.clientX + 12)),
              top: Math.min(window.innerHeight - 160, Math.max(10, pendingRowLevelPrompt.clientY - 12)),
            }}
          >
            <div className="font-bold text-slate-900">
              Расставить все на уровне?
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Найдено модулей в ряду на этом уровне: {pendingRowLevelPrompt.items.length}. Проставить цепным размером на том же вылете?
            </p>
            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setPendingRowLevelPrompt(null)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                Нет
              </button>
              <button
                type="button"
                onClick={() => {
                  const items = pendingRowLevelPrompt.items;
                  setPendingRowLevelPrompt(null);
                  const eng = engineRef.current;
                  if (!eng || items.length === 0) return;
                  if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);

                  const nowStart = performance.now();
                  eng.cascadeAnims = items.map((it, idx) => ({
                    moduleId: it.moduleId,
                    p1: it.p1,
                    p2: it.p2,
                    offsetVec: it.offsetVec,
                    targetOffsetMm: it.offsetMm,
                    startTime: nowStart + idx * 125,
                    duration: 280,
                    playedSound: false,
                  }));

                  const tickCascade = () => {
                    const currentEng = engineRef.current;
                    if (!currentEng) return;
                    const now = performance.now();
                    let allDone = true;

                    currentEng.cascadeAnims.forEach((anim, idx) => {
                      if (now >= anim.startTime && !anim.playedSound) {
                        anim.playedSound = true;
                        playDimensionCascadeNote(idx + 1, currentEng.cascadeAnims.length + 1);
                      }
                      if (now < anim.startTime + anim.duration) {
                        allDone = false;
                      }
                    });

                    currentEng.updateCustomDims(null);

                    if (!allDone) {
                      currentEng.cascadeRafId = requestAnimationFrame(tickCascade);
                    } else {
                      currentEng.cascadeAnims = [];
                      currentEng.cascadeRafId = 0;
                      playDimensionCompleteChime();
                      const batch = items.map((it) => ({
                        p1: it.p1,
                        p2: it.p2,
                        kind: 'linear' as const,
                        offsetVec: it.offsetVec,
                        offsetMm: it.offsetMm,
                        moduleId: it.moduleId,
                      }));
                      if (propsRef.current.onAddCustomDimensionsBatch) {
                        propsRef.current.onAddCustomDimensionsBatch(batch);
                      } else {
                        batch.forEach((b) =>
                          propsRef.current.onAddCustomDimension(b.p1, b.p2, {
                            kind: b.kind,
                            offsetVec: b.offsetVec,
                            offsetMm: b.offsetMm,
                            moduleId: b.moduleId,
                          }),
                        );
                      }
                      currentEng.updateCustomDims(null);
                    }
                  };

                  eng.cascadeRafId = requestAnimationFrame(tickCascade);
                }}
                className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                  Да
                </button>
              </div>
            </div>
          )}

        {/* Side-Coincidence Auto-Snap Swap Prompt */}
        {pendingSwapPrompt && (
          <div
            className="fixed z-50 w-80 rounded-xl border border-indigo-200 bg-white p-3 text-xs text-slate-800 shadow-2xl"
            style={{
              left: Math.min(window.innerWidth - 332, Math.max(12, pendingSwapPrompt.clientX + 12)),
              top: Math.min(window.innerHeight - 170, Math.max(12, pendingSwapPrompt.clientY - 12)),
            }}
          >
            <div className="font-bold text-slate-900">
              Поменять модули местами?
            </div>
            <p className="mt-1 text-[11px] leading-snug text-slate-600">
              Сторона «{pendingSwapPrompt.candidate.draggedName}» совпала с «{pendingSwapPrompt.candidate.neighborName}». Поменять их местами?
              {pendingSwapPrompt.candidate.extraMoves &&
                pendingSwapPrompt.candidate.extraMoves.length > 0 && (
                  <span className="mt-1 block text-indigo-700 font-medium">
                    Верхний модуль ({pendingSwapPrompt.candidate.extraMoves.map((m) => `«${m.name}»`).join(', ')}) также перенесётся с нижним модулем.
                  </span>
                )}
            </p>
            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setPendingSwapPrompt(null)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                Нет
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = pendingSwapPrompt;
                  setPendingSwapPrompt(null);
                  const { candidate, fromDragged, fromNeighbor, extraFroms } = p;
                  const extraMovesPayload = candidate.extraMoves?.map((em) => ({
                    id: em.id,
                    patch: em.target,
                  }));
                  const eng = engineRef.current;
                  if (eng) {
                    const vx = candidate.targetNeighbor.x - fromNeighbor.x;
                    const vz = candidate.targetNeighbor.z - fromNeighbor.z;
                    const len = Math.hypot(vx, vz) || 1;
                    let perpX = -vz / len;
                    let perpZ = vx / len;
                    if (perpZ < 0 || (Math.abs(perpZ) < 0.05 && perpX < 0)) {
                      perpX = -perpX;
                      perpZ = -perpZ;
                    }
                    const arcMag = Math.min(340, Math.max(140, len * 0.28));
                    const extraAnims = candidate.extraMoves
                      ?.map((em) => {
                        const fromInfo = extraFroms?.find((f) => f.id === em.id);
                        if (!fromInfo) return null;
                        return {
                          id: em.id,
                          from: fromInfo.from,
                          to: {
                            x: em.target.x,
                            y: em.target.y,
                            z: em.target.z,
                            rotY: em.target.rotationY,
                          },
                          arcSign: fromInfo.arcSign,
                        };
                      })
                      .filter((item): item is NonNullable<typeof item> => item !== null);
                    eng.swapAnim = {
                      idA: candidate.draggedId,
                      fromA: fromDragged,
                      toA: {
                        x: candidate.targetDragged.x,
                        y: candidate.targetDragged.y,
                        z: candidate.targetDragged.z,
                        rotY: candidate.targetDragged.rotationY,
                      },
                      idB: candidate.neighborId,
                      fromB: fromNeighbor,
                      toB: {
                        x: candidate.targetNeighbor.x,
                        y: candidate.targetNeighbor.y,
                        z: candidate.targetNeighbor.z,
                        rotY: candidate.targetNeighbor.rotationY,
                      },
                      extraAnims: extraAnims && extraAnims.length > 0 ? extraAnims : undefined,
                      arcPerpX: perpX * arcMag,
                      arcPerpZ: perpZ * arcMag,
                      startTime: performance.now(),
                      duration: 450,
                    };
                    playDimensionRustleSound(true);
                    eng.requestRender();
                  }
                  preOverlapOriginsRef.current.delete(candidate.draggedId);
                  preOverlapOriginsRef.current.delete(candidate.neighborId);
                  candidate.extraMoves?.forEach((em) =>
                    preOverlapOriginsRef.current.delete(em.id),
                  );
                  propsRef.current.onSwapModules?.(
                    candidate.draggedId,
                    candidate.targetDragged,
                    candidate.neighborId,
                    candidate.targetNeighbor,
                    extraMovesPayload,
                  );
                }}
                className="rounded-md bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
              >
                Да
              </button>
            </div>
          </div>
        )}

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6">
            <div className="max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow-sm">
              <p className="text-base font-semibold text-slate-900">Ошибка 3D-рендеринга</p>
              <p className="mt-2 text-sm text-slate-600">{webglError}</p>
            </div>
          </div>
        )}

        {scenarioTransition.barsRatio > 0.005 && (
          <div className="pointer-events-none fixed inset-0 z-40">
            <div
              className="absolute top-0 left-0 right-0 bg-black"
              style={{ height: `${(scenarioTransition.barsRatio * 11.5).toFixed(2)}%` }}
            />
            <div
              className="absolute bottom-0 left-0 right-0 bg-black"
              style={{ height: `${(scenarioTransition.barsRatio * 11.5).toFixed(2)}%` }}
            />
          </div>
        )}

        {scenarioTransition.alpha > 0.005 && (
          <div className="pointer-events-none fixed inset-0 z-40">
            {scenarioTransition.effect === 'fade-black' && (
              <div
                className="absolute inset-0 bg-slate-950"
                style={{ opacity: scenarioTransition.alpha }}
              />
            )}
            {scenarioTransition.effect === 'fade-white' && (
              <div
                className="absolute inset-0 bg-amber-50"
                style={{ opacity: scenarioTransition.alpha }}
              />
            )}
            {scenarioTransition.effect === 'flash-glint' && (
              <div
                className="absolute inset-0"
                style={{
                  opacity: scenarioTransition.alpha,
                  background:
                    'radial-gradient(circle at 52% 45%, rgba(255,252,235,0.96) 0%, rgba(255,241,196,0.58) 42%, rgba(255,235,180,0) 82%)',
                }}
              />
            )}
            {scenarioTransition.effect === 'iris' && (
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(circle at center, rgba(2,6,23,0) ${Math.max(
                    0,
                    (1 - scenarioTransition.alpha) * 76,
                  ).toFixed(1)}%, rgba(2,6,23,${Math.min(
                    1,
                    scenarioTransition.alpha * 1.15,
                  ).toFixed(3)}) ${Math.max(
                    1,
                    (1 - scenarioTransition.alpha) * 95,
                  ).toFixed(1)}%)`,
                }}
              />
            )}
            {scenarioTransition.effect === 'curtain-wipe' && (
              <>
                <div
                  className="absolute top-0 bottom-0 left-0 bg-slate-950"
                  style={{ width: `${(scenarioTransition.alpha * 50.5).toFixed(2)}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 right-0 bg-slate-950"
                  style={{ width: `${(scenarioTransition.alpha * 50.5).toFixed(2)}%` }}
                />
              </>
            )}
          </div>
        )}
      </div>
    );
  },
);
