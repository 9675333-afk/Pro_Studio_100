import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sliders, X } from 'lucide-react';
import { ROOM_FEATURE_MAP, TEMPLATE_MAP } from '../data/catalog';
import { MATERIAL_MAP } from '../data/materials';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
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
} from '../three/proceduralTextures';
import {
  CameraViewMode,
  CustomDimension,
  DimToolMode,
  DrawingLineSettings,
  GridStepMm,
  LocalCutShape,
  RenderMode,
  RoomConfig,
  RoomFeature,
  SceneModule,
  SectionConfig,
  SnapGuide,
} from '../types/furniture';
import { getRoomBounds, getRoomPolygon, getRoomWalls, snapToNearestWall } from '../utils/roomGeometry';
import {
  clipPolygonByHalfSpace,
  computeBoxPlaneIntersection,
  computeInteriorFillChain,
  computeNeighborInteriorDims,
  computeRapidModuleOverallDim,
  computeRowLevelOverallDims,
  getEffectiveSectionPlane,
  getScaledProfileRings,
  InteriorCrossedElement,
  InteriorFillSegment,
  NeighborInteriorDimBatch,
  RowLevelOverallDimItem,
} from '../utils/sectionMath';
import {
  playDimensionCascadeNote,
  playDimensionCompleteChime,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
} from '../utils/soundFx';
import { findAllCollidingIds, getModuleBounds, snapPosition } from '../utils/snapEngine';
import { RadialPieMenu, UNIFIED_RADIAL_COMMANDS } from './drawing/RadialPieMenu';

const MM_TO_M = 0.001;
const M_TO_MM = 1000;

export interface SceneViewportHandle {
  captureScreenshot: (filename?: string) => void;
  resetCamera: () => void;
  getCardinalViewNormal: () => { x: number; y: number; z: number };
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
  lineSettings?: DrawingLineSettings;
  onOpenSettings?: (panel?: 'dims' | 'text') => void;
  useRadialMenu?: boolean;
  onToggleRadialMenu?: () => void;
  section: SectionConfig;
  savedSectionCount?: number;
  onUpdateSection: (patch: Partial<SectionConfig>) => void;
  onCaptureSectionSnapshot?: () => void;
  onSelectEntity: (id: string | null, type: 'module' | 'feature' | null) => void;
  onMoveModuleLive: (id: string, x: number, y: number, z: number) => void;
  onMoveFeatureLive: (id: string, x: number, y: number, z: number, rotationY?: number) => void;
  onCommitHistory: () => void;
  onDropTemplate: (templateId: string, x: number, y: number, z: number) => void;
  onDropFeature: (templateId: string, x: number, y: number, z: number, rotationY: number) => void;
  onDropMaterial: (
    materialId: string,
    targetModuleId: string,
    partRole: 'body' | 'front' | 'top' | 'hardware',
    shiftKey: boolean,
  ) => void;
  onDropMilling: (
    profileId: string,
    targetModuleId: string,
    shiftKey: boolean,
  ) => void;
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

const DIM_MODE_OPTIONS: Array<{ id: DimToolMode; label: string; short: string }> = [
  { id: 'linear', label: 'Линейный (3 шага)', short: 'Линейный' },
  { id: 'reverse', label: 'Линейный наоборот', short: 'Наоборот' },
  { id: 'chain', label: 'Цепной размер', short: 'Цепной' },
  { id: 'baseline', label: 'От общей базы', short: 'От базы' },
  { id: 'radial', label: 'Радиальный (R)', short: 'Радиус R' },
  { id: 'diameter', label: 'Диаметральный (Ø)', short: 'Диаметр Ø' },
  { id: 'rapid-overall', label: 'Быстрый габарит модуля', short: 'Быстр. габарит' },
  { id: 'rapid-interior', label: 'Быстрый размер наполнения', short: 'Наполнение' },
];



function makeGostDimTextSprite(
  text: string,
  colorCss = '#1d4ed8',
  scaleFactor = 1,
  maxAnisotropy = 4,
  italic = true,
): THREE.Sprite {
  const cw = Math.max(192, Math.min(640, Math.ceil(text.length * 44 + 72)));
  const ch = 96;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, cw, ch);

  ctx.font = `${italic ? 'italic ' : ''}800 54px "JetBrains Mono", "Plus Jakarta Sans", monospace`;

  const textColor =
    colorCss === '#1d4ed8' || colorCss === '#2563eb'
      ? '#1d4ed8'
      : colorCss === '#ea580c'
        ? '#c2410c'
        : colorCss === '#047857'
          ? '#065f46'
          : colorCss;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  ctx.fillText(text, cw * 0.5, ch * 0.5 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  const baseH = 0.088 * scaleFactor;
  const baseW = (cw / ch) * baseH;
  sprite.scale.set(baseW, baseH, 1);
  sprite.userData.isDimSprite = true;
  sprite.userData.baseScaleX = baseW;
  sprite.userData.baseScaleY = baseH;
  sprite.renderOrder = 22;
  return sprite;
}

export const SceneViewport = forwardRef<SceneViewportHandle, SceneViewportProps>(
  function SceneViewport(props, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);
    const [hoverState, setHoverState] = useState<'none' | 'grab' | 'crosshair'>('none');
    const [materialDropHint, setMaterialDropHint] = useState<string | null>(null);
    const [millingDropHint, setMillingDropHint] = useState<string | null>(null);
    const [dimDraftInfo, setDimDraftInfo] = useState<{
      step: 1 | 2 | 3;
      distMm?: number;
      count?: number;
    } | null>(null);
    const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
    const selectedDimIdRef = useRef<string | null>(null);
    selectedDimIdRef.current = selectedDimId;

    const [pendingInteriorPrompt, setPendingInteriorPrompt] = useState<{
      clientX: number;
      clientY: number;
      moduleId: string;
      crossedElements: InteriorCrossedElement[];
      offsetVec: { x: number; y: number; z: number };
      groupId?: string;
      axis?: 'x' | 'y' | 'z';
      sign?: 1 | -1;
      bayIndex?: number;
      startFrac?: number;
    } | null>(null);

    const [pendingNeighborInteriorPrompt, setPendingNeighborInteriorPrompt] = useState<{
      clientX: number;
      clientY: number;
      anchorModuleId: string;
      axis: 'x' | 'y' | 'z';
      sign: 1 | -1;
      bayIndex: number;
      neighbors: NeighborInteriorDimBatch[];
      queuedCrossedPrompt?: {
        clientX: number;
        clientY: number;
        moduleId: string;
        crossedElements: InteriorCrossedElement[];
        offsetVec: { x: number; y: number; z: number };
        groupId: string;
        axis: 'x' | 'y' | 'z';
        sign: 1 | -1;
        bayIndex: number;
        startFrac: number;
      } | null;
    } | null>(null);

    const [pendingRowLevelPrompt, setPendingRowLevelPrompt] = useState<{
      clientX: number;
      clientY: number;
      items: RowLevelOverallDimItem[];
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
        segments: InteriorFillSegment[];
        liveTail: InteriorFillSegment | null;
        fullSegments: InteriorFillSegment[];
        crossedElements: InteriorCrossedElement[];
        fullCrossedElements: InteriorCrossedElement[];
        firstSizeAppeared: boolean;
        axis: 'x' | 'y' | 'z';
        sign: 1 | -1;
        bayIndex: number;
        startFrac: number;
        offsetVec: { x: number; y: number; z: number };
        probeStart: { x: number; y: number; z: number };
        probeEnd: { x: number; y: number; z: number };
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
        animMode?: 'offset' | 'draw';
        labelText?: string;
        colorHex?: number;
        colorCss?: string;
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
      camAnim: {
        active: boolean;
        targetPos: THREE.Vector3;
        targetLook: THREE.Vector3;
        targetOrthoZoom: number;
      };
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
    }));

    // Initialize WebGL Scene once
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = (() => {
        try {
          const probe = document.createElement('canvas').getContext('webgl2');
          if (!probe) return true;
          const ext = probe.getExtension('WEBGL_debug_renderer_info');
          const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
          const gpu = String(probe.getParameter(param));
          probe.getExtension('WEBGL_lose_context')?.loseContext();
          return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        } catch {
          return true;
        }
      })();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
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

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      container.appendChild(renderer.domElement);

      const maxAnisotropy = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef1f6');
      scene.fog = new THREE.Fog('#eef1f6', 16, 40);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmremGenerator.dispose();

      const hemiLight = new THREE.HemisphereLight(0xf1f5ff, 0xded6cc, 0.72);
      hemiLight.position.set(2, 8, 2);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.35);
      keyLight.position.set(5.5, 6.5, 6.0);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.42);
      rimLight.position.set(-4, 4, -3);
      scene.add(rimLight);

      const aspect = width / Math.max(1, height);
      const perspCam = new THREE.PerspectiveCamera(42, aspect, 0.05, 60);
      const frustumHalfH = 2.4;
      const orthoCam = new THREE.OrthographicCamera(
        -frustumHalfH * aspect,
        frustumHalfH * aspect,
        frustumHalfH,
        -frustumHalfH,
        -30,
        50,
      );

      const controls = new OrbitControls(perspCam as THREE.Camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.09;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.minDistance = 0.8;
      controls.maxDistance = 20;

      const roomGroup = new THREE.Group();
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

          eng.controls.update();

          // Keep 3D dimension labels consistently legible regardless of camera distance/zoom
          const tmpSpritePos = new THREE.Vector3();
          const adaptDimSprite = (obj: THREE.Object3D) => {
            if (obj.userData?.isDimSprite) {
              const bx = (obj.userData.baseScaleX as number) || 0.28;
              const by = (obj.userData.baseScaleY as number) || 0.09;
              let adapt = 1;
              if (eng.activeCam instanceof THREE.PerspectiveCamera) {
                obj.getWorldPosition(tmpSpritePos);
                const dist = tmpSpritePos.distanceTo(eng.activeCam.position);
                adapt = THREE.MathUtils.clamp(dist / 2.5, 0.72, 1.95);
              } else {
                adapt = THREE.MathUtils.clamp(1 / Math.max(0.25, eng.orthoCam.zoom), 0.75, 1.95);
              }
              obj.scale.set(bx * adapt, by * adapt, 1);
            }
          };
          dimsGroup.traverse(adaptDimSprite);
          customDimsGroup.traverse(adaptDimSprite);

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
      });

      const disposeGroupChildren = (grp: THREE.Group) => {
        while (grp.children.length > 0) {
          const child = grp.children[0];
          grp.remove(child);
          child.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments || (obj as THREE.Line).isLine) {
              (obj as THREE.Mesh).geometry?.dispose();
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
              polygonOffsetFactor: 1,
              polygonOffsetUnits: 1,
            })
          : new THREE.MeshStandardMaterial({ color: '#f6f3ee', roughness: 0.92, metalness: 0.0 });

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
              polygonOffsetFactor: 1,
              polygonOffsetUnits: 1,
            });
          } else {
            wallMat = new THREE.MeshStandardMaterial({
              color: '#fbf9f6',
              roughness: 0.92,
              metalness: 0.0,
              side: THREE.FrontSide,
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

        // Fit directional shadow frustum to room bounds
        const rw = bounds.width * MM_TO_M;
        const rd = bounds.depth * MM_TO_M;
        const cx = ((bounds.minX + bounds.maxX) * 0.5) * MM_TO_M;
        const cz = ((bounds.minZ + bounds.maxZ) * 0.5) * MM_TO_M;
        const halfShadow = Math.max(3.5, Math.max(rw, rd) * 0.85);
        keyLight.shadow.camera.left = -halfShadow;
        keyLight.shadow.camera.right = halfShadow;
        keyLight.shadow.camera.top = halfShadow;
        keyLight.shadow.camera.bottom = -halfShadow;
        keyLight.shadow.camera.updateProjectionMatrix();
        keyLight.target.position.set(cx, 0.8, cz);
        keyLight.target.updateMatrixWorld();
        keyLight.position.set(cx + 3.4, rh + 3.8, cz + rd * 0.6 + 2.5);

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
              if (
                ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) &&
                !obj.userData.isSharedGeo
              ) {
                (obj as THREE.Mesh).geometry?.dispose();
              }
            });
            moduleMeshes.delete(id);
          }
        }

        for (const mod of modules) {
          const sig = JSON.stringify([
            renderMode,
            mod.kind,
            mod.w,
            mod.h,
            mod.d,
            mod.thickness,
            mod.frontStyle ?? 'profile-classic',
            mod.frontProfileId ?? 'fiesta-classic',
            mod.bodyMaterialId,
            mod.frontMaterialId,
            mod.topMaterialId,
            mod.doorCount,
            mod.drawerCount,
            mod.shelfCount,
            mod.hasCountertop,
            mod.hasPlinth,
            mod.hasRod,
            mod.hasSink,
            mod.hasOven,
            mod.y > 900,
          ]);

          let grp = moduleMeshes.get(mod.id);
          if (!grp || grp.userData.signature !== sig) {
            if (grp) {
              modulesGroup.remove(grp);
              grp.traverse((obj) => {
                if (
                  ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) &&
                  !obj.userData.isSharedGeo
                ) {
                  (obj as THREE.Mesh).geometry?.dispose();
                }
              });
            }
            grp = buildFurnitureGroup(mod, maxAnisotropy, renderMode);
            grp.userData.signature = sig;
            moduleMeshes.set(mod.id, grp);
            modulesGroup.add(grp);
          }

          grp.visible = mod.visible;
          grp.position.set(mod.x * MM_TO_M, mod.y * MM_TO_M, mod.z * MM_TO_M);
          grp.rotation.set(0, THREE.MathUtils.degToRad(mod.rotationY), 0);
        }

        // Room Features (Doors, Windows, Communications)
        const activeFeatIds = new Set(roomFeatures.map((f) => f.id));
        for (const [id, grp] of featureMeshes.entries()) {
          if (!activeFeatIds.has(id)) {
            featuresGroup.remove(grp);
            grp.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                (obj as THREE.Mesh).geometry?.dispose();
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
            const ls = propsRef.current.lineSettings;
            const endStyle = ls?.dimEndStyle ?? 'arrow';
            const fontScale = (ls?.textFontSizeMm ?? 2.35) / 2.35;
            const fontItalic = ls?.textItalic ?? true;
            const arrowLenM = Math.max(0.024, (ls?.arrowLenMm ?? 2.2) * 0.02);
            const autoDimColorCss = ls?.dimColor || '#1d4ed8';
            const autoDimColorHex = parseInt(autoDimColorCss.replace('#', ''), 16) || 0x1d4ed8;
            const colorHex = selectedType === 'feature' ? 0x047857 : autoDimColorHex;
            const colorCss = selectedType === 'feature' ? '#047857' : autoDimColorCss;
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
              const termMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
              if (endStyle === 'tick') {
                const refPerp = extN.lengthSq() > 0.01 ? extN.clone().normalize() : new THREE.Vector3(0, 1, 0);
                const slashDir = dir.clone().add(refPerp).normalize();
                const tickGeo = new THREE.CylinderGeometry(0.0032, 0.0032, arrowLenM * 1.15, 6);
                const t1 = new THREE.Mesh(tickGeo, termMat);
                t1.position.copy(b1);
                t1.quaternion.setFromUnitVectors(upVec, slashDir);
                t1.renderOrder = 20;
                t1.userData.disposeMaterial = true;
                const t2 = new THREE.Mesh(tickGeo.clone(), termMat);
                t2.position.copy(b2);
                t2.quaternion.setFromUnitVectors(upVec, slashDir);
                t2.renderOrder = 20;
                dimGroup.add(t1, t2);
              } else {
                const arrowGeo = new THREE.ConeGeometry(arrowLenM * 0.22, arrowLenM, 8);
                arrowGeo.translate(0, -arrowLenM * 0.5, 0);
                const arr2 = new THREE.Mesh(arrowGeo, termMat);
                arr2.position.copy(b2);
                arr2.quaternion.setFromUnitVectors(upVec, dir);
                arr2.renderOrder = 20;
                arr2.userData.disposeMaterial = true;
                const arr1 = new THREE.Mesh(arrowGeo.clone(), termMat);
                arr1.position.copy(b1);
                arr1.quaternion.setFromUnitVectors(upVec, dir.clone().negate());
                arr1.renderOrder = 20;
                dimGroup.add(arr1, arr2);
              }

              const sp = makeGostDimTextSprite(
                textStr,
                colorCss,
                fontScale,
                renderer.capabilities.getMaxAnisotropy(),
                fontItalic,
              );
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
        const { customDimensions, showDimensions } = propsRef.current;
        const eng = engineRef.current;
        disposeGroupChildren(customDimsGroup);

        const ls = propsRef.current.lineSettings;
        const endStyle = ls?.dimEndStyle ?? 'arrow';
        const fontScale = (ls?.textFontSizeMm ?? 2.35) / 2.35;
        const fontItalic = ls?.textItalic ?? true;
        const baseArrowLenM = Math.max(0.024, (ls?.arrowLenMm ?? 2.2) * 0.02);
        const defaultDimColorCss = ls?.dimColor || '#1d4ed8';
        const defaultDimColorHex = parseInt(defaultDimColorCss.replace('#', ''), 16) || 0x1d4ed8;
        const maxAniso = renderer.capabilities.getMaxAnisotropy();

        const makeText = (txt: string, css: string, sMult = 1) =>
          makeGostDimTextSprite(txt, css, fontScale * sMult, maxAniso, fontItalic);

        const hitCylGeoMat = new THREE.MeshBasicMaterial({ visible: false });
        const upY = new THREE.Vector3(0, 1, 0);

        const addArrow = (
          tip: THREE.Vector3,
          dirUnit: THREE.Vector3,
          colorHex: number,
          lenM = baseArrowLenM,
        ) => {
          if (endStyle === 'tick') {
            const camDir = new THREE.Vector3(0, 0, -1);
            if (eng?.activeCam) eng.activeCam.getWorldDirection(camDir);
            let perp = new THREE.Vector3().crossVectors(dirUnit, camDir);
            if (perp.lengthSq() < 1e-4) {
              perp = new THREE.Vector3().crossVectors(dirUnit, new THREE.Vector3(0, 1, 0));
            }
            if (perp.lengthSq() < 1e-4) {
              perp = new THREE.Vector3(1, 0, 0);
            }
            perp.normalize();
            const slashDir = dirUnit.clone().add(perp).normalize();
            const tickGeo = new THREE.CylinderGeometry(0.0032, 0.0032, lenM * 1.15, 6);
            const tickMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
            const tMesh = new THREE.Mesh(tickGeo, tickMat);
            tMesh.position.copy(tip);
            tMesh.quaternion.setFromUnitVectors(upY, slashDir);
            tMesh.renderOrder = 20;
            tMesh.userData.disposeMaterial = true;
            customDimsGroup.add(tMesh);
            return;
          }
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
              if (left.lengthSq() > 0.01) return left.normalize().multiplyScalar(0.076);
            }
            return new THREE.Vector3(-0.076, 0, 0);
          }
          return new THREE.Vector3(0, 0.044, 0);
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
          textFlip = false,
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

          const outsideText = !textFlip && segLenM < 0.095;
          const compactInwardArrows = textFlip && segLenM < 0.095;
          if (endStyle === 'tick') {
            addArrow(v1, uDir, colorHex, baseArrowLenM);
            addArrow(v2, uDir, colorHex, baseArrowLenM);
          } else if (compactInwardArrows) {
            addArrow(v1, uDir, colorHex, Math.min(baseArrowLenM, 0.032));
            addArrow(v2, uDir.clone().negate(), colorHex, Math.min(baseArrowLenM, 0.032));
          } else if (!outsideText) {
            addArrow(v1, uDir.clone().negate(), colorHex, baseArrowLenM);
            addArrow(v2, uDir, colorHex, baseArrowLenM);
          } else {
            addArrow(v1, uDir, colorHex, Math.min(baseArrowLenM, 0.036));
            addArrow(v2, uDir.clone().negate(), colorHex, Math.min(baseArrowLenM, 0.036));
            const tailEnd = v2.clone().addScaledVector(uDir, 0.12);
            const tailLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([v2, tailEnd]),
              mat.clone(),
            );
            tailLine.renderOrder = 19;
            tailLine.userData.disposeMaterial = true;
            customDimsGroup.add(tailLine);
          }

          addHitCylinder(v1, v2, dimId);

          const lift = computeTextLiftDir(uDir);
          const mid = outsideText
            ? v2.clone().addScaledVector(uDir, 0.072).add(lift)
            : textFlip
              ? v1.clone().add(v2).multiplyScalar(0.5).addScaledVector(lift, -0.92)
              : v1.clone().add(v2).multiplyScalar(0.5).add(lift);
          const label = customText || `${distMm}`;
          const sprite = makeText(label, colorCss);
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

            const sp = makeText(`${distMm}`, colorCss);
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
          const zeroSp = makeText('0', colorCss, 0.9);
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
            const sp = makeText(`${val}`, colorCss);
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

            const sp = makeText(label, colorCss);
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

            const sp = makeText(label, colorCss);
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
          offsetMm = 140,
          customText?: string,
          dimId?: string,
        ) => {
          const anchor = new THREE.Vector3(p1.x * MM_TO_M, p1.y * MM_TO_M, p1.z * MM_TO_M);
          const offDir = offsetVec
            ? new THREE.Vector3(offsetVec.x, offsetVec.y, offsetVec.z).normalize()
            : new THREE.Vector3(1, 0.3, 0).normalize();
          const elbow = anchor.clone().addScaledVector(offDir, Math.max(40, offsetMm) * MM_TO_M);
          const shelfHorizSign = offDir.x >= -0.05 ? 1 : -1;
          const shelfEnd = elbow.clone().add(new THREE.Vector3(shelfHorizSign * 0.13, 0, 0));

          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(0.011, 8, 8),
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

          const sp = makeText(customText || '16', colorCss);
          sp.position.copy(elbow).add(shelfEnd).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.032, 0));
          if (dimId) sp.userData.customDimId = dimId;
          customDimsGroup.add(sp);
        };

        const activeDimId = selectedDimIdRef.current;

        if (showDimensions) {
          for (const d of customDimensions) {
            const isSel = activeDimId === d.id;
            const colorHex = isSel ? 0xea580c : defaultDimColorHex;
            const colorCss = isSel ? '#ea580c' : defaultDimColorCss;

            if (d.kind === 'callout') {
              drawGostCallout(d.p1, colorHex, colorCss, d.offsetVec, d.offsetMm ?? 140, d.customText, d.id);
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

            const isFlipped = Boolean(
              d.textFlip || d.interiorMeta?.role === 'thickness' || d.interiorMeta?.role === 'callout',
            );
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
              isFlipped,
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

            // Render interior clear-gap intervals strictly inside carcass behind facades
            for (const seg of ri.segments) {
              drawGostLinear(seg.p1, seg.p2, 0x1d4ed8, '#1d4ed8', ri.offsetVec, 0, `${seg.lengthMm}`);
            }
            if (ri.liveTail) {
              drawGostLinear(
                ri.liveTail.p1,
                ri.liveTail.p2,
                0xea580c,
                '#ea580c',
                ri.offsetVec,
                0,
                `${ri.liveTail.lengthMm}`,
              );
            }
            // Faint guide preview for remaining full-span intervals that auto-complete on release
            if (ri.firstSizeAppeared && ri.fullSegments.length > ri.segments.length) {
              const rest = ri.fullSegments.slice(ri.segments.length);
              for (const seg of rest) {
                drawGostLinear(seg.p1, seg.p2, 0x60a5fa, '#2563eb', ri.offsetVec, 0, `${seg.lengthMm}`);
              }
            }
          }

          // Smooth sequential cascade animation for row-level and interior dimensions
          if (eng.cascadeAnims.length > 0) {
            const now = performance.now();
            for (const anim of eng.cascadeAnims) {
              if (now < anim.startTime) continue;
              const t = Math.min(1, (now - anim.startTime) / anim.duration);
              const eased = 1 - Math.pow(1 - t, 3);
              if (anim.animMode === 'draw') {
                const curP2 = {
                  x: Math.round(anim.p1.x + (anim.p2.x - anim.p1.x) * Math.max(0.08, eased)),
                  y: Math.round(anim.p1.y + (anim.p2.y - anim.p1.y) * Math.max(0.08, eased)),
                  z: Math.round(anim.p1.z + (anim.p2.z - anim.p1.z) * Math.max(0.08, eased)),
                };
                drawGostLinear(
                  anim.p1,
                  curP2,
                  anim.colorHex ?? 0x1d4ed8,
                  anim.colorCss ?? '#1d4ed8',
                  anim.offsetVec,
                  0,
                  anim.labelText,
                );
              } else {
                const curOff = Math.max(8, Math.round(anim.targetOffsetMm * eased));
                drawGostLinear(anim.p1, anim.p2, 0x2563eb, '#2563eb', anim.offsetVec, curOff);
              }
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
          requestRender();
          return;
        }

        sectionShaderUniforms.uSectionAnyEnabled.value = 1;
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
            const frontProfileId = mesh.userData.frontProfileId as string | undefined;
            const hx = dims.w * 0.5 * MM_TO_M;
            const hy = dims.h * 0.5 * MM_TO_M;
            const hz = dims.d * 0.5 * MM_TO_M;
            const meshCenter = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
            const boxR = Math.hypot(hx, hy, hz);
            if (meshCenter.distanceTo(centerM) > boxR + radiusM + 0.02) return;

            const buildProfileCapShaderMat = () => {
              const invMat = mesh.matrixWorld.clone().invert();
              const ringCountMax = 16;
              const ringD = new Float32Array(ringCountMax);
              const ringH = new Float32Array(ringCountMax);
              let ringCount = 0;

              if (frontProfileId) {
                const scaled = getScaledProfileRings(dims.w, dims.h, dims.d, frontProfileId);
                ringCount = Math.min(ringCountMax, scaled.length);
                for (let i = 0; i < ringCount; i++) {
                  ringD[i] = scaled[i].d * MM_TO_M;
                  ringH[i] = scaled[i].h * MM_TO_M;
                }
              }

              return new THREE.ShaderMaterial({
                side: THREE.DoubleSide,
                polygonOffset: true,
                polygonOffsetFactor: -1,
                polygonOffsetUnits: -1,
                uniforms: {
                  uBoxInvMat: { value: invMat },
                  uHalfExtents: { value: new THREE.Vector3(hx, hy, hz) },
                  uWireframeOnly: { value: renderMode === 'wireframe' ? 1.0 : 0.0 },
                  uHasProfile: { value: frontProfileId ? 1.0 : 0.0 },
                  uRingCount: { value: ringCount },
                  uRingD: { value: ringD },
                  uRingH: { value: ringH },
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
                  uniform float uHasProfile;
                  uniform int uRingCount;
                  uniform float uRingD[16];
                  uniform float uRingH[16];
                  varying vec3 vWorldPos;

                  float evalProfileZ(float distFromEdge) {
                    if (uRingCount <= 0) return uHalfExtents.z;
                    float hVal = uRingH[uRingCount - 1];
                    if (distFromEdge <= uRingD[0]) {
                      hVal = uRingH[0];
                    } else {
                      for (int i = 0; i < 15; i++) {
                        if (i >= uRingCount - 1) break;
                        float dA = uRingD[i];
                        float dB = uRingD[i + 1];
                        if (distFromEdge <= dB + 0.0001) {
                          float span = dB - dA;
                          if (span <= 0.00015) {
                            hVal = (distFromEdge >= dB) ? uRingH[i + 1] : uRingH[i];
                          } else {
                            float t = clamp((distFromEdge - dA) / span, 0.0, 1.0);
                            hVal = mix(uRingH[i], uRingH[i + 1], t);
                          }
                          break;
                        }
                      }
                    }
                    return -uHalfExtents.z + hVal;
                  }

                  void main() {
                    vec3 localP = (uBoxInvMat * vec4(vWorldPos, 1.0)).xyz;
                    vec3 d = uHalfExtents - abs(localP);
                    float minXY = min(d.x, d.y);
                    if (minXY < -0.0004 || localP.z < -uHalfExtents.z - 0.0004 || localP.z > uHalfExtents.z + 0.0004) {
                      discard;
                    }

                    float minD = min(minXY, min(d.z, localP.z + uHalfExtents.z));
                    if (uHasProfile > 0.5) {
                      float distFromEdge = max(0.0, minXY);
                      float zFront = evalProfileZ(distFromEdge);
                      float dFront = zFront - localP.z;
                      if (dFront < -0.0003) discard;

                      float dBack = localP.z + uHalfExtents.z;
                      float dStepWall = 1.0;
                      for (int i = 0; i < 15; i++) {
                        if (i >= uRingCount - 1) break;
                        if (abs(uRingD[i + 1] - uRingD[i]) <= 0.00025) {
                          float zLow = -uHalfExtents.z + min(uRingH[i], uRingH[i + 1]) - 0.0006;
                          float zHigh = -uHalfExtents.z + max(uRingH[i], uRingH[i + 1]) + 0.0006;
                          if (localP.z >= zLow && localP.z <= zHigh) {
                            dStepWall = min(dStepWall, abs(distFromEdge - uRingD[i]));
                          }
                        }
                      }
                      minD = min(min(minXY, dBack), min(dFront, dStepWall));
                    } else if (minD < -0.0005) {
                      discard;
                    }

                    float edge = step(minD, 0.0020);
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
            };

            if (section.localShape === 'box') {
              if (frontProfileId) {
                // Exact profiled cutaway caps on the 6 inward-facing box planes
                const capShaderMat = buildProfileCapShaderMat();
                const boxFaces: Array<{ pos: THREE.Vector3; rx: number; ry: number }> = [
                  { pos: new THREE.Vector3(centerM.x - radiusM, centerM.y, centerM.z), rx: 0, ry: Math.PI / 2 },
                  { pos: new THREE.Vector3(centerM.x + radiusM, centerM.y, centerM.z), rx: 0, ry: -Math.PI / 2 },
                  { pos: new THREE.Vector3(centerM.x, centerM.y - radiusM, centerM.z), rx: -Math.PI / 2, ry: 0 },
                  { pos: new THREE.Vector3(centerM.x, centerM.y + radiusM, centerM.z), rx: Math.PI / 2, ry: 0 },
                  { pos: new THREE.Vector3(centerM.x, centerM.y, centerM.z - radiusM), rx: 0, ry: 0 },
                  { pos: new THREE.Vector3(centerM.x, centerM.y, centerM.z + radiusM), rx: 0, ry: Math.PI },
                ];
                const planeGeo = new THREE.PlaneGeometry(radiusM * 2, radiusM * 2);
                boxFaces.forEach((bf) => {
                  const cap = new THREE.Mesh(planeGeo, capShaderMat);
                  cap.position.copy(bf.pos);
                  cap.rotation.set(bf.rx, bf.ry, 0);
                  cap.raycast = noopRay;
                  cap.renderOrder = 5;
                  cap.userData.disposeMaterial = true;
                  sectionCapGroup.add(cap);
                });
                return;
              }

              // 6 inward-facing cube faces for regular rectangular boards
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
              // Sphere or Cylinder OBB/profile-clipped 45-deg cross-section hatch surface
              const capShaderMat = buildProfileCapShaderMat();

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
                addCapPart(new THREE.SphereGeometry(radiusM, 36, 24), centerM);
              } else {
                addCapPart(new THREE.CylinderGeometry(radiusM, radiusM, radiusM * 2, 36, 1, true), centerM);
                addCapPart(
                  new THREE.CircleGeometry(radiusM, 36),
                  new THREE.Vector3(centerM.x, centerM.y + radiusM, centerM.z),
                  -Math.PI / 2,
                );
                addCapPart(
                  new THREE.CircleGeometry(radiusM, 36),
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
        camAnim,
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

      const onPointerDown = (e: PointerEvent) => {
        if (e.button === 2) {
          rmbDownPos = { x: e.clientX, y: e.clientY };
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
            setPendingNeighborInteriorPrompt(null);
            setPendingInteriorPrompt(null);
            const hit = findHitEntity(e.clientX, e.clientY);
            if (!hit || hit.entityType !== 'module') {
              setSelectedDimId(null);
              propsRef.current.onToggleDimensionTool?.(false);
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

        eng.dragState = {
          entityType: hit.entityType,
          entityId: entity.id,
          plane,
          grabOffset,
          vertical,
          startX: entity.x,
          startY: entity.y,
          startZ: entity.z,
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
              eng.rapidInteriorPreview = {
                segments: res.segments,
                liveTail: res.liveTail,
                fullSegments: res.fullSegments,
                crossedElements: res.crossedElements,
                fullCrossedElements: res.fullCrossedElements,
                firstSizeAppeared: res.firstSizeAppeared,
                axis: res.axis,
                sign: res.sign,
                bayIndex: res.bayIndex,
                startFrac: res.startFrac,
                offsetVec: res.offsetVec,
                probeStart: res.snappedStartWorld,
                probeEnd: res.snappedEndWorld,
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

          const useMagnetic = propsRef.current.magneticSnap || e.altKey;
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
            const testList = propsRef.current.modules.map((m) =>
              m.id === mod.id ? { ...m, x: finalX, y: finalY, z: finalZ } : m,
            );
            const colliding = findAllCollidingIds(testList);
            if (colliding.has(mod.id)) {
              finalX = eng.dragState.lastValidX;
              finalY = eng.dragState.lastValidY;
              finalZ = eng.dragState.lastValidZ;
            } else {
              eng.dragState.lastValidX = finalX;
              eng.dragState.lastValidY = finalY;
              eng.dragState.lastValidZ = finalZ;
            }
          } else {
            eng.dragState.lastValidX = finalX;
            eng.dragState.lastValidY = finalY;
            eng.dragState.lastValidZ = finalZ;
          }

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
            const ri = eng.rapidInteriorPreview;
            if (ri.firstSizeAppeared && ri.fullSegments.length > 0) {
              const groupId = `int_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
              const anchorPayload = ri.fullSegments.map((seg) => ({
                p1: seg.p1,
                p2: seg.p2,
                kind: 'linear' as const,
                offsetVec: ri.offsetVec,
                offsetMm: 0,
                moduleId: rDrag.mod.id,
                customText: `${seg.lengthMm}`,
                interiorMeta: {
                  groupId,
                  axis: ri.axis,
                  sign: ri.sign,
                  bayIndex: ri.bayIndex,
                  startFrac: ri.startFrac,
                  role: 'gap' as const,
                },
              }));

              const neighbors = computeNeighborInteriorDims(
                rDrag.mod,
                propsRef.current.modules,
                ri.axis,
                ri.sign,
                ri.bayIndex,
              );

              const queuedCrossed =
                ri.fullCrossedElements.length > 0
                  ? {
                      clientX: e.clientX,
                      clientY: e.clientY,
                      moduleId: rDrag.mod.id,
                      crossedElements: ri.fullCrossedElements,
                      offsetVec: ri.offsetVec,
                      groupId,
                      axis: ri.axis,
                      sign: ri.sign,
                      bayIndex: ri.bayIndex,
                      startFrac: ri.startFrac,
                    }
                  : null;

              const showPostCommitDialogs = () => {
                if (neighbors.length > 0) {
                  setPendingNeighborInteriorPrompt({
                    clientX: e.clientX,
                    clientY: e.clientY,
                    anchorModuleId: rDrag.mod.id,
                    axis: ri.axis,
                    sign: ri.sign,
                    bayIndex: ri.bayIndex,
                    neighbors,
                    queuedCrossedPrompt: queuedCrossed,
                  });
                } else if (queuedCrossed) {
                  setPendingInteriorPrompt(queuedCrossed);
                }
              };

              if (anchorPayload.length === 1) {
                playInteriorCascadeNote(0, 1);
                if (propsRef.current.onAddCustomDimensionsBatch) {
                  const createdIds = propsRef.current.onAddCustomDimensionsBatch(anchorPayload);
                  if (Array.isArray(createdIds) && createdIds[0]) {
                    setSelectedDimId(createdIds[0]);
                  }
                } else {
                  anchorPayload.forEach((d) =>
                    propsRef.current.onAddCustomDimension(d.p1, d.p2, d),
                  );
                }
                showPostCommitDialogs();
              } else {
                // Animate all intervals auto-completing along the dragged direction with pleasant interior sound
                if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);
                const nowStart = performance.now();
                eng.cascadeAnims = anchorPayload.map((it, idx) => ({
                  moduleId: it.moduleId,
                  p1: it.p1,
                  p2: it.p2,
                  offsetVec: it.offsetVec,
                  targetOffsetMm: 0,
                  startTime: nowStart + idx * 95,
                  duration: 240,
                  playedSound: false,
                  animMode: 'draw' as const,
                  labelText: it.customText,
                  colorHex: 0x1d4ed8,
                  colorCss: '#1d4ed8',
                }));

                const tickInteriorAnchor = () => {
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
                    currentEng.cascadeRafId = requestAnimationFrame(tickInteriorAnchor);
                  } else {
                    currentEng.cascadeAnims = [];
                    currentEng.cascadeRafId = 0;
                    playInteriorCompleteChime();
                    if (propsRef.current.onAddCustomDimensionsBatch) {
                      const createdIds = propsRef.current.onAddCustomDimensionsBatch(anchorPayload);
                      if (Array.isArray(createdIds) && createdIds[0]) {
                        setSelectedDimId(createdIds[0]);
                      }
                    } else {
                      anchorPayload.forEach((d) =>
                        propsRef.current.onAddCustomDimension(d.p1, d.p2, d),
                      );
                    }
                    currentEng.updateCustomDims(null);
                    showPostCommitDialogs();
                  }
                };

                eng.cascadeRafId = requestAnimationFrame(tickInteriorAnchor);
              }
            }
          }
          eng.rapidOverallPreview = null;
          eng.rapidInteriorPreview = null;
          eng.updateCustomDims(null);
          return;
        }

        if (!eng.dragState) return;
        const wasMoved = eng.dragState.moved;
        eng.dragState = null;
        eng.controls.enabled = true;
        eng.updateSnapGuides([]);
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
          renderer.domElement.releasePointerCapture(e.pointerId);
        }
        if (wasMoved) {
          propsRef.current.onCommitHistory();
        }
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
          return;
        }
        rmbDownPos = null;

        // If finishing a chain/baseline/reverse dimension in progress, commit it
        if (propsRef.current.dimensionToolActive && eng.dimChainPts.length >= 2) {
          const pts = [...eng.dimChainPts];
          const mode = propsRef.current.dimToolMode ?? 'chain';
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

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);
      renderer.domElement.addEventListener('contextmenu', onContextMenu);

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
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        controls.dispose();
        disposeGroupChildren(roomGroup);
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
      props.lineSettings,
    ]);

    useEffect(() => {
      engineRef.current?.updateSectionVisuals();
    }, [props.section, props.room]);

    useEffect(() => {
      engineRef.current?.updateCustomDims(null);
    }, [props.customDimensions, selectedDimId, props.showDimensions, props.lineSettings]);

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

      if (hasMat) {
        setMillingDropHint(null);
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          const mod = props.modules.find((m) => m.id === hit.moduleId);
          const roleLabel =
            hit.partRole === 'top'
              ? 'Столешница'
              : hit.partRole === 'body'
                ? 'Корпус'
                : 'Фасад';
          setMaterialDropHint(mod ? `${mod.name} → ${roleLabel}` : null);
        } else {
          setMaterialDropHint(null);
        }
      }

      if (hasMilling) {
        setMaterialDropHint(null);
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          const mod = props.modules.find((m) => m.id === hit.moduleId);
          const profName =
            dragMilling === 'flat'
              ? 'Гладкий 18 мм (без фрезеровки)'
              : dragMilling
                ? FACADE_PROFILE_MAP[dragMilling]?.name
                : null;
          if (mod && profName) {
            const hasFacades = mod.doorCount > 0 || mod.drawerCount > 0;
            setMillingDropHint(
              hasFacades
                ? `${mod.name} → ${profName} (Shift — на все модули)`
                : `У «${mod.name}» нет фасадов (Shift — применить ко всем)`,
            );
          } else {
            setMillingDropHint(null);
          }
        } else {
          setMillingDropHint(null);
        }
      }
    };

    const handleDragLeave = () => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.ghostMesh.visible = false;
      eng.updateSnapGuides([]);
      setMaterialDropHint(null);
      setMillingDropHint(null);
      eng.requestRender();
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const eng = engineRef.current;
      if (!eng) return;

      eng.ghostMesh.visible = false;
      eng.updateSnapGuides([]);
      setMaterialDropHint(null);
      setMillingDropHint(null);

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
      if (millingId && (millingId === 'flat' || FACADE_PROFILE_MAP[millingId])) {
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          props.onDropMilling(millingId, hit.moduleId, e.shiftKey);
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

        {millingDropHint && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-teal-300 bg-teal-700 px-3 py-1.5 text-xs font-medium text-white shadow-md">
            Замена фасада: {millingDropHint}
          </div>
        )}

        {props.dimensionToolActive && (
          <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-lg border border-orange-300 bg-white/95 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 shadow-lg backdrop-blur-xs">
            {DIM_MODE_OPTIONS.map((opt) => {
              const active = (props.dimToolMode ?? 'linear') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={active ? 'Нажмите ещё раз чтобы выйти из режима' : opt.label}
                  onClick={() => {
                    if (active) {
                      props.onToggleDimensionTool?.(false);
                    } else {
                      props.onChangeDimToolMode?.(opt.id);
                    }
                  }}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    active ? 'bg-orange-600 text-white' : 'text-slate-600 hover:bg-orange-50'
                  }`}
                >
                  {opt.short}
                </button>
              );
            })}
            <span className="ml-1 border-l border-slate-200 pl-2 text-[10px] text-slate-500">
              {(props.dimToolMode ?? 'linear') === 'rapid-overall'
                ? 'Тяните от грани модуля (клик мимо — выход)'
                : (props.dimToolMode ?? 'linear') === 'rapid-interior'
                  ? 'Тяните внутри корпуса, отпустите после 1-го размера (клик мимо — выход)'
                  : dimDraftInfo?.step === 3
                    ? 'Клик 3 — вынос размера'
                    : dimDraftInfo?.step === 2
                      ? `Длина: ${dimDraftInfo.distMm ?? 0} мм`
                      : 'Укажите точки (ПКМ — меню)'}
            </span>
            <div className="ml-1 flex items-center gap-1 border-l border-slate-200 pl-2">
              {props.onOpenSettings && (
                <button
                  type="button"
                  onClick={() => props.onOpenSettings?.('dims')}
                  title="Параметры размеров (стрелки / засечки, шрифт, цвет)"
                  className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Sliders className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => props.onToggleDimensionTool?.(false)}
                title="Выйти из режима размеров (Esc)"
                className="flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100"
              >
                <X className="h-3 w-3" />
                <span>Выйти</span>
              </button>
            </div>
          </div>
        )}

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
                      className="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      Выйти из размеров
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
            items={UNIFIED_RADIAL_COMMANDS}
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

        {/* Rapid Interior Neighboring Modules Prompt with Cascade Animation + Sound */}
        {pendingNeighborInteriorPrompt && (
          <div
            className="fixed z-50 w-76 rounded-xl border border-blue-200 bg-white p-3 text-xs text-slate-800 shadow-2xl"
            style={{
              left: Math.min(window.innerWidth - 320, Math.max(10, pendingNeighborInteriorPrompt.clientX + 12)),
              top: Math.min(window.innerHeight - 170, Math.max(10, pendingNeighborInteriorPrompt.clientY - 12)),
            }}
          >
            <div className="font-bold text-slate-900">
              Проставить внутренние размеры в соседних модулях?
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Найдено соседних модулей: {pendingNeighborInteriorPrompt.neighbors.length}. Размеры проставятся внутри корпусов по такому же принципу.
            </p>
            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const q = pendingNeighborInteriorPrompt.queuedCrossedPrompt;
                  setPendingNeighborInteriorPrompt(null);
                  if (q) setPendingInteriorPrompt(q);
                }}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                Нет
              </button>
              <button
                type="button"
                onClick={() => {
                  const { neighbors, axis, sign, queuedCrossedPrompt } = pendingNeighborInteriorPrompt;
                  setPendingNeighborInteriorPrompt(null);
                  const eng = engineRef.current;
                  if (!eng || neighbors.length === 0) {
                    if (queuedCrossedPrompt) setPendingInteriorPrompt(queuedCrossedPrompt);
                    return;
                  }
                  if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);

                  const batchPayload: Array<Omit<CustomDimension, 'id'>> = [];
                  const animList: typeof eng.cascadeAnims = [];
                  const nowStart = performance.now();
                  let stepIdx = 0;

                  neighbors.forEach((n, nIdx) => {
                    const nGroupId = `int_nb_${Date.now().toString(36)}_${nIdx}_${Math.random().toString(36).slice(2, 5)}`;
                    n.result.fullSegments.forEach((seg) => {
                      const item: Omit<CustomDimension, 'id'> = {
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
                      };
                      batchPayload.push(item);
                      animList.push({
                        moduleId: n.moduleId,
                        p1: seg.p1,
                        p2: seg.p2,
                        offsetVec: n.result.offsetVec,
                        targetOffsetMm: 0,
                        startTime: nowStart + stepIdx * 95,
                        duration: 240,
                        playedSound: false,
                        animMode: 'draw',
                        labelText: `${seg.lengthMm}`,
                        colorHex: 0x1d4ed8,
                        colorCss: '#1d4ed8',
                      });
                      stepIdx++;
                    });
                  });

                  if (animList.length === 0) {
                    if (queuedCrossedPrompt) setPendingInteriorPrompt(queuedCrossedPrompt);
                    return;
                  }

                  eng.cascadeAnims = animList;

                  const tickNeighborCascade = () => {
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
                      currentEng.cascadeRafId = requestAnimationFrame(tickNeighborCascade);
                    } else {
                      currentEng.cascadeAnims = [];
                      currentEng.cascadeRafId = 0;
                      playInteriorCompleteChime();
                      if (propsRef.current.onAddCustomDimensionsBatch) {
                        propsRef.current.onAddCustomDimensionsBatch(batchPayload);
                      } else {
                        batchPayload.forEach((b) =>
                          propsRef.current.onAddCustomDimension(b.p1, b.p2, b),
                        );
                      }
                      currentEng.updateCustomDims(null);
                      if (queuedCrossedPrompt) {
                        setPendingInteriorPrompt(queuedCrossedPrompt);
                      }
                    }
                  };

                  eng.cascadeRafId = requestAnimationFrame(tickNeighborCascade);
                }}
                className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                Да, проставить
              </button>
            </div>
          </div>
        )}

        {/* Rapid Interior Fill Crossed-Element Thickness Prompt (same chain, opposite side) */}
        {pendingInteriorPrompt && (
          <div
            className="fixed z-50 w-76 rounded-xl border border-blue-200 bg-white p-3 text-xs text-slate-800 shadow-2xl"
            style={{
              left: Math.min(window.innerWidth - 320, Math.max(10, pendingInteriorPrompt.clientX + 12)),
              top: Math.min(window.innerHeight - 170, Math.max(10, pendingInteriorPrompt.clientY - 12)),
            }}
          >
            <div className="font-bold text-slate-900">
              Проставить толщины пересечённых деталей?
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Пересечено полок / стоек: {pendingInteriorPrompt.crossedElements.length}. Разместить их размеры на этой же линии с противоположной стороны от просветов?
            </p>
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
                  const {
                    crossedElements,
                    moduleId,
                    offsetVec,
                    groupId,
                    axis,
                    sign,
                    bayIndex,
                    startFrac,
                  } = pendingInteriorPrompt;
                  const batch = crossedElements.map((el, idx) => ({
                    p1: el.p1,
                    p2: el.p2,
                    kind: 'linear' as const,
                    offsetVec,
                    offsetMm: 0,
                    textFlip: true,
                    customText: `${el.thicknessMm}`,
                    moduleId,
                    interiorMeta:
                      groupId && axis && sign
                        ? {
                            groupId,
                            axis,
                            sign,
                            bayIndex: bayIndex ?? 0,
                            startFrac: startFrac ?? 0,
                            role: 'thickness' as const,
                            calloutIndex: idx,
                          }
                        : undefined,
                  }));
                  if (props.onAddCustomDimensionsBatch) {
                    props.onAddCustomDimensionsBatch(batch);
                  } else {
                    batch.forEach((b) =>
                      props.onAddCustomDimension(b.p1, b.p2, b),
                    );
                  }
                  setPendingInteriorPrompt(null);
                }}
                className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                Да, проставить
              </button>
            </div>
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

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6">
            <div className="max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow-sm">
              <p className="text-base font-semibold text-slate-900">Ошибка 3D-рендеринга</p>
              <p className="mt-2 text-sm text-slate-600">{webglError}</p>
            </div>
          </div>
        )}
      </div>
    );
  },
);
