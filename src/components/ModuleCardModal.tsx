import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  Calculator,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Link2,
  Lock,
  Minus,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import { MODULE_CATEGORY_LABELS } from '../data/catalog';
import { FACADE_PROFILES } from '../data/facadeProfiles';
import { MATERIAL_MAP, MATERIALS } from '../data/materials';
import { buildFurnitureGroup } from '../three/furnitureBuilder';
import {
  EdgeThicknessMm,
  ModuleEdgeConfig,
  ModuleTemplate,
  PriceConfig,
  RenderMode,
  RoomConfig,
  SceneModule,
} from '../types/furniture';
import { calculateBOM, formatCurrency } from '../utils/costCalculator';
import { AssemblyPartSpecRow, buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { getRoomBounds } from '../utils/roomGeometry';
import { StructuralBox } from '../utils/sectionMath';
import {
  DEFAULT_RESIZE_DIRECTIONS,
  ResizeDirections,
  computeDirectionalResizePatch,
} from '../utils/mathEval';
import {
  ALL_COMPLECTATION_OPTIONS,
  COMPLECTATION_OPTION_LABELS,
  ComplectationOptionKey,
  DEFAULT_RELEVANT_OPTIONS_BY_KIND,
  RelevantOptionsMap,
  buildDynamicModuleName,
  loadRelevantOptionsByKind,
  saveRelevantOptionsByKind,
} from '../utils/moduleNamingAndOptions';
import { playDimensionRustleSound } from '../utils/soundFx';
import { MathNumberInput } from './MathNumberInput';
import { ResizeDirectionBar, ResizeDirectionSummary } from './ResizeDirectionControl';

export type CardPreviewRenderMode = 'wireframe' | 'textured' | 'sketch' | 'realistic';

interface BoxBoundsMm {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

interface ResizeAnimationState {
  active: boolean;
  startTime: number;
  isGrowing: boolean;
  oldBox: BoxBoundsMm;
  newBox: BoxBoundsMm;
  newW: number;
  newH: number;
  newD: number;
  currentModBox: BoxBoundsMm;
}

const MM = 0.001;

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function lerpBox(a: BoxBoundsMm, b: BoxBoundsMm, t: number): BoxBoundsMm {
  return {
    minX: a.minX + (b.minX - a.minX) * t,
    maxX: a.maxX + (b.maxX - a.maxX) * t,
    minY: a.minY + (b.minY - a.minY) * t,
    maxY: a.maxY + (b.maxY - a.maxY) * t,
    minZ: a.minZ + (b.minZ - a.minZ) * t,
    maxZ: a.maxZ + (b.maxZ - a.maxZ) * t,
  };
}

function computeAnchoredBoxes(
  oldW: number,
  oldH: number,
  oldD: number,
  newW: number,
  newH: number,
  newD: number,
  dirs: ResizeDirections,
): { oldBox: BoxBoundsMm; newBox: BoxBoundsMm } {
  const oldBox: BoxBoundsMm = {
    minX: -oldW * 0.5,
    maxX: oldW * 0.5,
    minY: 0,
    maxY: oldH,
    minZ: -oldD * 0.5,
    maxZ: oldD * 0.5,
  };

  let minX = -newW * 0.5;
  let maxX = newW * 0.5;
  if (dirs.w === 'pos') {
    minX = oldBox.minX;
    maxX = minX + newW;
  } else if (dirs.w === 'neg') {
    maxX = oldBox.maxX;
    minX = maxX - newW;
  }

  let minY = 0;
  let maxY = newH;
  if (dirs.h === 'pos') {
    minY = oldBox.minY;
    maxY = minY + newH;
  } else if (dirs.h === 'neg') {
    maxY = oldBox.maxY;
    minY = maxY - newH;
  } else {
    const midY = (oldBox.minY + oldBox.maxY) * 0.5;
    minY = midY - newH * 0.5;
    maxY = midY + newH * 0.5;
  }

  let minZ = -newD * 0.5;
  let maxZ = newD * 0.5;
  if (dirs.d === 'pos') {
    minZ = oldBox.minZ;
    maxZ = minZ + newD;
  } else if (dirs.d === 'neg') {
    maxZ = oldBox.maxZ;
    minZ = maxZ - newD;
  }

  return { oldBox, newBox: { minX, maxX, minY, maxY, minZ, maxZ } };
}

function createDraftModuleFromTemplate(tpl: ModuleTemplate): SceneModule {
  return {
    id: `preview_${tpl.id}`,
    templateId: tpl.id,
    name: tpl.name,
    kind: tpl.kind,
    x: 0,
    y: tpl.defaultY,
    z: 0,
    w: tpl.defaultDims.w,
    h: tpl.defaultDims.h,
    d: tpl.defaultDims.d,
    rotationY: 0,
    thickness: 16,
    frontStyle: tpl.defaultFrontStyle ?? 'profile-classic',
    frontProfileId: 'fiesta-classic',
    bodyMaterialId: tpl.defaultBodyMaterialId,
    frontMaterialId: tpl.defaultFrontMaterialId,
    topMaterialId: tpl.defaultTopMaterialId,
    doorCount: tpl.doorCount,
    drawerCount: tpl.drawerCount,
    shelfCount: tpl.shelfCount,
    hasCountertop: tpl.hasCountertop,
    hasPlinth: tpl.hasPlinth,
    hasRod: tpl.hasRod,
    hasSink: tpl.hasSink,
    hasOven: tpl.hasOven,
    hasBacklight: tpl.defaultBacklight ?? false,
    notes: '',
    visible: true,
    locked: false,
  };
}

interface ModuleCardModalProps {
  open: boolean;
  module: SceneModule | null;
  allModules?: SceneModule[];
  template: ModuleTemplate | null;
  room: RoomConfig;
  priceConfig: PriceConfig;
  moduleInteraction?: boolean;
  onToggleModuleInteraction?: () => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onApplyMaterialAll: (slot: 'body' | 'front' | 'top', materialId: string) => void;
  onApplyMillingAll?: (profileId: string) => void;
  onApplyEdgeConfigAll?: (edgeConfig: ModuleEdgeConfig) => void;
  onDuplicateModule?: (id: string) => void;
  onDeleteModule?: (id: string) => void;
  onOpenShowroom?: () => void;
  onAddCustomizedTemplate?: (
    templateId: string,
    overrides: Partial<Omit<SceneModule, 'id' | 'templateId'>>,
  ) => void;
  materialRevision?: number;
  onClose: () => void;
}

const PREVIEW_MODE_OPTIONS: Array<{
  id: CardPreviewRenderMode;
  label: string;
  title: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'wireframe',
    label: 'Каркас',
    title: 'Каркас: видимые рёбра чёткие, скрытые приглушены и полупрозрачны',
    icon: <Box className="h-3.5 w-3.5" />,
  },
  {
    id: 'textured',
    label: 'Текстуры + линии',
    title: 'Текстуры материалов с контурными линиями',
    icon: <Layers className="h-3.5 w-3.5" />,
  },
  {
    id: 'sketch',
    label: 'Без цвета + тени',
    title: 'Без цвета и текстур с тенями и линиями рёбер',
    icon: <Pencil className="h-3.5 w-3.5" />,
  },
  {
    id: 'realistic',
    label: 'Реализм',
    title: 'Реалистичное освещение без контурных линий',
    icon: <Sparkles className="h-3.5 w-3.5" />,
  },
];

export const ModuleCardModal: React.FC<ModuleCardModalProps> = ({
  open,
  module,
  allModules = [],
  template,
  room,
  priceConfig,
  moduleInteraction,
  onToggleModuleInteraction,
  onUpdateModule,
  onApplyMaterialAll,
  onApplyMillingAll,
  onApplyEdgeConfigAll,
  onDuplicateModule,
  onDeleteModule,
  onOpenShowroom,
  onAddCustomizedTemplate,
  materialRevision = 0,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneEngineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    amb: THREE.AmbientLight;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    floorMesh: THREE.Mesh;
    grid: THREE.GridHelper;
    rootGroup: THREE.Group;
    neighborGhostGroup: THREE.Group;
    neighborFillMat: THREE.MeshBasicMaterial;
    neighborEdgeMat: THREE.LineBasicMaterial;
    updateNeighborClipPlanes: (box: BoxBoundsMm) => void;
    highlightGroup: THREE.Group;
    ghostGroup: THREE.Group;
    ghostFillMat: THREE.MeshBasicMaterial;
    ghostWireMat: THREE.LineBasicMaterial;
    lastEntityId: string | null;
    resetView: () => void;
    requestRender: () => void;
  } | null>(null);

  const prevDimsRef = useRef<{ entityKey: string | null; w: number; h: number; d: number } | null>(
    null,
  );
  const resizeAnimRef = useRef<ResizeAnimationState | null>(null);

  const isPlaced = Boolean(module);
  const [draftState, setDraftState] = useState<{ templateId: string; mod: SceneModule } | null>(
    () =>
      template && !module
        ? { templateId: template.id, mod: createDraftModuleFromTemplate(template) }
        : null,
  );

  useEffect(() => {
    if (!open) {
      setDraftState(null);
      resizeAnimRef.current = null;
      prevDimsRef.current = null;
    }
  }, [open]);

  const templateDraft: SceneModule | null = useMemo(() => {
    if (!template || module) return null;
    if (draftState && draftState.templateId === template.id) {
      return draftState.mod;
    }
    return createDraftModuleFromTemplate(template);
  }, [template, module, draftState]);

  const activeMod: SceneModule | null = module ?? templateDraft;

  const [previewMode, setPreviewMode] = useState<CardPreviewRenderMode>('textured');
  const [rakingLight, setRakingLight] = useState(true);
  const [showNeighborGhosts, setShowNeighborGhosts] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    carcass: true,
    facade: true,
    countertop: true,
    hardware: true,
  });
  const [selectedPartKey, setSelectedPartKey] = useState<string | null>(null);
  const [highlightedBoxes, setHighlightedBoxes] = useState<StructuralBox[]>([]);
  const [showCostDetails, setShowCostDetails] = useState(false);
  const [resizeDirs, setResizeDirs] = useState<ResizeDirections>(DEFAULT_RESIZE_DIRECTIONS);
  const resizeDirsRef = useRef<ResizeDirections>(resizeDirs);
  resizeDirsRef.current = resizeDirs;

  const [autoNameEnabled, setAutoNameEnabled] = useState(true);
  const [showUnusedOptions, setShowUnusedOptions] = useState(false);
  const [relevantByKind, setRelevantByKind] = useState<RelevantOptionsMap>(() =>
    loadRelevantOptionsByKind(),
  );

  const entityKey = module ? `mod_${module.id}` : template ? `tpl_${template.id}` : null;

  useEffect(() => {
    setSelectedPartKey(null);
    setHighlightedBoxes([]);
    setAutoNameEnabled(true);
    setShowUnusedOptions(false);
    resizeAnimRef.current = null;
    prevDimsRef.current = null;
  }, [entityKey]);

  const bounds = useMemo(() => getRoomBounds(room), [room]);

  const moduleSpec = useMemo(() => {
    if (!activeMod) return null;
    const res = buildProjectAssemblySpecs([{ ...activeMod, visible: true }], priceConfig);
    return res.moduleSpecs[0] ?? null;
  }, [activeMod, priceConfig]);

  const moduleBom = useMemo(() => {
    if (!activeMod) return null;
    return calculateBOM([{ ...activeMod, visible: true }], priceConfig);
  }, [activeMod, priceConfig]);

  const supportsFacades = Boolean(
    activeMod &&
      activeMod.kind !== 'panel' &&
      activeMod.kind !== 'shelf-board' &&
      activeMod.kind !== 'countertop-board' &&
      (activeMod.doorCount > 0 || activeMod.drawerCount > 0),
  );

  const supportsMilling = Boolean(
    supportsFacades &&
      activeMod &&
      activeMod.kind !== 'wardrobe-sliding' &&
      activeMod.kind !== 'wall-glass',
  );

  const patchActive = (patch: Partial<SceneModule>) => {
    if (!activeMod) return;
    if (module) {
      onUpdateModule(module.id, patch, true);
    } else if (template) {
      setDraftState((prev) => {
        const base = prev && prev.templateId === template.id ? prev.mod : activeMod;
        return { templateId: template.id, mod: { ...base, ...patch } };
      });
    }
  };

  const patchComplectation = (patch: Partial<SceneModule>) => {
    if (!activeMod) return;
    const merged = { ...activeMod, ...patch };
    const nextPatch = autoNameEnabled
      ? { ...patch, name: buildDynamicModuleName(merged) }
      : patch;
    patchActive(nextPatch);
  };

  const relevantOptionsForKind: ComplectationOptionKey[] = useMemo(() => {
    if (!activeMod) return [];
    return relevantByKind[activeMod.kind] ?? DEFAULT_RELEVANT_OPTIONS_BY_KIND[activeMod.kind] ?? [];
  }, [activeMod, relevantByKind]);

  const toggleRelevantOption = (optKey: ComplectationOptionKey) => {
    if (!activeMod) return;
    const kind = activeMod.kind;
    setRelevantByKind((prev) => {
      const current = prev[kind] ?? DEFAULT_RELEVANT_OPTIONS_BY_KIND[kind] ?? [];
      const exists = current.includes(optKey);
      const nextList = exists
        ? current.filter((k) => k !== optKey)
        : ALL_COMPLECTATION_OPTIONS.filter((k) => k === optKey || current.includes(k));
      const updated = { ...prev, [kind]: nextList };
      saveRelevantOptionsByKind(updated);
      return updated;
    });
  };

  const resetRelevantOptionsForKind = () => {
    if (!activeMod) return;
    const kind = activeMod.kind;
    setRelevantByKind((prev) => {
      const updated = { ...prev, [kind]: [...DEFAULT_RELEVANT_OPTIONS_BY_KIND[kind]] };
      saveRelevantOptionsByKind(updated);
      return updated;
    });
  };

  // Initialize Three.js WebGL stage once per modal open
  useEffect(() => {
    if (!open || !mountRef.current) return;
    const container = mountRef.current;
    const width = container.clientWidth || 520;
    const height = container.clientHeight || 440;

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
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    renderer.domElement.dataset.recorderSource = 'modal-3d';
    (renderer.domElement as unknown as { __pro100RenderNow?: () => void }).__pro100RenderNow = () => {
      renderer.render(scene, camera);
    };
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2f6');

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 40);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    const amb = new THREE.AmbientLight(0xffffff, 0.55);
    scene.add(amb);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.75);
    keyLight.position.set(-2.4, 3.2, 1.8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0003;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.48);
    fillLight.position.set(2.5, 1.2, 1.8);
    scene.add(fillLight);

    const floorGeo = new THREE.CircleGeometry(1.4, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.92,
      metalness: 0.0,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const grid = new THREE.GridHelper(2.4, 14, 0xcbd5e1, 0xdbe2ec);
    scene.add(grid);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const neighborClipPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), 1),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 1),
      new THREE.Plane(new THREE.Vector3(0, -1, 0), 1),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), 1),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), 1),
    ];
    const updateNeighborClipPlanes = (box: BoxBoundsMm) => {
      const marginXz = 320;
      const marginTop = 300;
      const marginBot = 120;
      neighborClipPlanes[0].constant = -(box.minX - marginXz) * MM;
      neighborClipPlanes[1].constant = (box.maxX + marginXz) * MM;
      neighborClipPlanes[2].constant = -(box.minY - marginBot) * MM;
      neighborClipPlanes[3].constant = (box.maxY + marginTop) * MM;
      neighborClipPlanes[4].constant = -(box.minZ - marginXz) * MM;
      neighborClipPlanes[5].constant = (box.maxZ + marginXz) * MM;
    };
    const neighborFillMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      clippingPlanes: neighborClipPlanes,
    });
    const neighborEdgeMat = new THREE.LineBasicMaterial({
      color: 0x475569,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      clippingPlanes: neighborClipPlanes,
    });
    const neighborGhostGroup = new THREE.Group();
    scene.add(neighborGhostGroup);

    const highlightGroup = new THREE.Group();
    scene.add(highlightGroup);

    const ghostBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const ghostEdgeGeo = new THREE.EdgesGeometry(ghostBoxGeo);
    const ghostFillMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ghostWireMat = new THREE.LineBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.88,
      depthTest: false,
    });
    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    const ghostFillMesh = new THREE.Mesh(ghostBoxGeo, ghostFillMat);
    ghostFillMesh.renderOrder = 6;
    const ghostWireLine = new THREE.LineSegments(ghostEdgeGeo, ghostWireMat);
    ghostWireLine.renderOrder = 7;
    ghostGroup.add(ghostFillMesh, ghostWireLine);
    scene.add(ghostGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;

    let disposed = false;
    let rafId = 0;
    let syncTimerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let contextLost = false;

    const T_PHASE1 = 380;
    const T_PHASE2 = 340;
    const T_FADE = 280;
    const T_TOTAL = T_PHASE1 + T_PHASE2 + T_FADE;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        syncTimerId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      let polls = 0;
      const poll = () => {
        if (disposed) return;
        polls += 1;
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED && polls < 40) {
          syncTimerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          syncTimerId = window.setTimeout(cb, 80);
        }
      };
      syncTimerId = window.setTimeout(poll, 5);
    }

    const stepAndRender = () => {
      if (disposed || contextLost) {
        renderBusy = false;
        return;
      }

      let animActive = false;
      const anim = resizeAnimRef.current;
      if (anim && anim.active) {
        const elapsed = performance.now() - anim.startTime;
        let modBox: BoxBoundsMm | null = null;
        let ghostBox: BoxBoundsMm | null = null;
        let ghostAlpha = 1;

        if (elapsed < T_PHASE1) {
          const p = easeInOutCubic(elapsed / T_PHASE1);
          if (anim.isGrowing) {
            // При увеличении сначала рамка занимает новые габариты
            ghostBox = lerpBox(anim.oldBox, anim.newBox, p);
            modBox = anim.oldBox;
          } else {
            // При уменьшении сначала модуль сжимается в выбранную сторону внутри исходной рамки
            modBox = lerpBox(anim.oldBox, anim.newBox, p);
            ghostBox = anim.oldBox;
          }
          ghostAlpha = 1;
          animActive = true;
        } else if (elapsed < T_PHASE1 + T_PHASE2) {
          const p = easeInOutCubic((elapsed - T_PHASE1) / T_PHASE2);
          if (anim.isGrowing) {
            // Затем модуль подтягивается к новой рамке
            ghostBox = anim.newBox;
            modBox = lerpBox(anim.oldBox, anim.newBox, p);
          } else {
            // Затем рамка подтягивается к новым габаритам модуля
            modBox = anim.newBox;
            ghostBox = lerpBox(anim.oldBox, anim.newBox, p);
          }
          ghostAlpha = 1;
          animActive = true;
        } else if (elapsed < T_TOTAL) {
          const p = easeOutCubic((elapsed - T_PHASE1 - T_PHASE2) / T_FADE);
          modBox = anim.newBox;
          ghostBox = anim.newBox;
          ghostAlpha = 1 - p;
          animActive = true;
        } else {
          // Завершение: возвращаем центр rootGroup в (0, 0, 0) без скачка камеры
          anim.active = false;
          const finishCx = (anim.newBox.minX + anim.newBox.maxX) * 0.5 * MM;
          const finishMinY = anim.newBox.minY * MM;
          const finishCz = (anim.newBox.minZ + anim.newBox.maxZ) * 0.5 * MM;
          rootGroup.scale.set(1, 1, 1);
          rootGroup.position.set(0, 0, 0);
          neighborGhostGroup.position.set(0, 0, 0);
          updateNeighborClipPlanes({
            minX: -anim.newW * 0.5,
            maxX: anim.newW * 0.5,
            minY: 0,
            maxY: anim.newH,
            minZ: -anim.newD * 0.5,
            maxZ: anim.newD * 0.5,
          });
          camera.position.x -= finishCx;
          camera.position.y -= finishMinY;
          camera.position.z -= finishCz;
          controls.target.x -= finishCx;
          controls.target.y -= finishMinY;
          controls.target.z -= finishCz;
          floorMesh.position.y = -0.002;
          grid.position.y = -0.001;
          ghostGroup.visible = false;
          resizeAnimRef.current = null;
        }

        if (animActive && modBox && ghostBox) {
          anim.currentModBox = modBox;
          const mw = Math.max(10, modBox.maxX - modBox.minX);
          const mh = Math.max(10, modBox.maxY - modBox.minY);
          const md = Math.max(10, modBox.maxZ - modBox.minZ);
          const mcx = (modBox.minX + modBox.maxX) * 0.5;
          const mcz = (modBox.minZ + modBox.maxZ) * 0.5;

          rootGroup.scale.set(mw / anim.newW, mh / anim.newH, md / anim.newD);
          rootGroup.position.set(mcx * MM, modBox.minY * MM, mcz * MM);

          const gw = Math.max(10, ghostBox.maxX - ghostBox.minX) * MM;
          const gh = Math.max(10, ghostBox.maxY - ghostBox.minY) * MM;
          const gd = Math.max(10, ghostBox.maxZ - ghostBox.minZ) * MM;
          ghostGroup.visible = ghostAlpha > 0.01;
          ghostGroup.position.set(
            (ghostBox.minX + ghostBox.maxX) * 0.5 * MM,
            (ghostBox.minY + ghostBox.maxY) * 0.5 * MM,
            (ghostBox.minZ + ghostBox.maxZ) * 0.5 * MM,
          );
          ghostGroup.scale.set(gw, gh, gd);
          ghostFillMat.opacity = 0.09 * ghostAlpha;
          ghostWireMat.opacity = 0.9 * ghostAlpha;

          const lowestY = Math.min(modBox.minY, ghostBox.minY) * MM;
          floorMesh.position.y = lowestY - 0.002;
          grid.position.y = lowestY - 0.001;
        }
      }

      const controlsMoving = controls.update();
      renderer.render(scene, camera);

      const done = () => {
        renderBusy = false;
        if (!disposed && !contextLost && (renderDirty || animActive || controlsMoving)) {
          requestRender();
        }
      };
      if (isSoftwareGl) afterDraw(done);
      else done();
    };

    const requestRender = () => {
      if (disposed || contextLost) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        renderDirty = false;
        stepAndRender();
      });
    };

    const resetView = () => {
      rootGroup.scale.set(1, 1, 1);
      rootGroup.position.set(0, 0, 0);
      const box = new THREE.Box3().setFromObject(rootGroup);
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.3);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const fitDist = (maxDim * 0.78) / Math.tan(fovRad / 2) + maxDim * 0.45;
      const viewDir = new THREE.Vector3(0.68, 0.42, 1.0).normalize();
      camera.position.copy(center).addScaledVector(viewDir, fitDist);
      controls.minDistance = maxDim * 0.55;
      controls.maxDistance = maxDim * 5.2;
      controls.target.copy(center);
      controls.update();
      requestRender();
    };

    sceneEngineRef.current = {
      scene,
      camera,
      renderer,
      controls,
      amb,
      keyLight,
      fillLight,
      floorMesh,
      grid,
      rootGroup,
      neighborGhostGroup,
      neighborFillMat,
      neighborEdgeMat,
      updateNeighborClipPlanes,
      highlightGroup,
      ghostGroup,
      ghostFillMat,
      ghostWireMat,
      lastEntityId: null,
      resetView,
      requestRender,
    };

    controls.addEventListener('change', requestRender);
    requestRender();

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLost = true;
      renderBusy = false;
    };
    const handleContextRestored = () => {
      contextLost = false;
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const ro = new ResizeObserver(() => {
      if (disposed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(syncTimerId);
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      sceneEngineRef.current = null;
      resizeAnimRef.current = null;
      controls.dispose();
      rootGroup.traverse((obj) => {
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
      highlightGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          (obj as THREE.Mesh).geometry?.dispose();
        }
      });
      neighborGhostGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          if (!obj.userData?.isSharedGeo) {
            (obj as THREE.Mesh).geometry?.dispose();
          }
        }
      });
      neighborFillMat.dispose();
      neighborEdgeMat.dispose();
      ghostBoxGeo.dispose();
      ghostEdgeGeo.dispose();
      ghostFillMat.dispose();
      ghostWireMat.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      envTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [open]);

  // Rebuild 3D geometry whenever active module, mode, or lighting changes (preserving camera orbit)
  useEffect(() => {
    const eng = sceneEngineRef.current;
    if (!open || !eng || !activeMod) return;

    // Если предыдущая анимация ещё идёт — фиксируем текущее положение камеры относительно (0,0,0)
    if (resizeAnimRef.current && resizeAnimRef.current.active) {
      const cur = resizeAnimRef.current.currentModBox;
      const shiftX = (cur.minX + cur.maxX) * 0.5 * MM;
      const shiftY = cur.minY * MM;
      const shiftZ = (cur.minZ + cur.maxZ) * 0.5 * MM;
      eng.camera.position.x -= shiftX;
      eng.camera.position.y -= shiftY;
      eng.camera.position.z -= shiftZ;
      eng.controls.target.x -= shiftX;
      eng.controls.target.y -= shiftY;
      eng.controls.target.z -= shiftZ;
      eng.neighborGhostGroup.position.set(0, 0, 0);
      resizeAnimRef.current = null;
    }

    while (eng.rootGroup.children.length > 0) {
      const child = eng.rootGroup.children[0];
      eng.rootGroup.remove(child);
      child.traverse((obj) => {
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

    // Rebuild partial ghost neighbors around placed module
    while (eng.neighborGhostGroup.children.length > 0) {
      const child = eng.neighborGhostGroup.children[0];
      eng.neighborGhostGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          if (!obj.userData?.isSharedGeo) {
            (obj as THREE.Mesh).geometry?.dispose();
          }
        }
      });
    }

    if (module && showNeighborGhosts && allModules.length > 1) {
      const rad = THREE.MathUtils.degToRad(activeMod.rotationY);
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      for (const other of allModules) {
        if (other.id === activeMod.id || !other.visible) continue;
        const dx = other.x - activeMod.x;
        const dz = other.z - activeMod.z;
        const localX = dx * cos - dz * sin;
        const localZ = dx * sin + dz * cos;
        const localY = other.y - activeMod.y;

        const maxSpanX = (activeMod.w + Math.max(other.w, other.d)) * 0.5 + 480;
        const maxSpanZ = (activeMod.d + Math.max(other.w, other.d)) * 0.5 + 480;
        if (
          Math.abs(localX) > maxSpanX ||
          Math.abs(localZ) > maxSpanZ ||
          localY > activeMod.h + 480 ||
          localY + other.h < -480
        ) {
          continue;
        }

        const ghostModGrp = buildFurnitureGroup({ ...other, visible: true }, 1, 'sketch');
        ghostModGrp.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            if (obj.userData?.disposeMaterial && mesh.material) {
              const oldMat = mesh.material;
              if (Array.isArray(oldMat)) oldMat.forEach((m) => m.dispose());
              else oldMat.dispose();
            }
            mesh.material = eng.neighborFillMat;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.renderOrder = 1;
            mesh.userData.disposeMaterial = false;
          } else if ((obj as THREE.LineSegments).isLineSegments) {
            const line = obj as THREE.LineSegments;
            if (obj.userData?.disposeMaterial && line.material) {
              const oldMat = line.material;
              if (Array.isArray(oldMat)) oldMat.forEach((m) => m.dispose());
              else oldMat.dispose();
            }
            line.material = eng.neighborEdgeMat;
            line.renderOrder = 2;
            line.userData.disposeMaterial = false;
          }
        });
        ghostModGrp.position.set(localX * MM, localY * MM, localZ * MM);
        ghostModGrp.rotation.y = THREE.MathUtils.degToRad(other.rotationY - activeMod.rotationY);
        eng.neighborGhostGroup.add(ghostModGrp);
      }
    }

    const mappedMode: RenderMode = previewMode;
    const grp = buildFurnitureGroup({ ...activeMod, visible: true }, 4, mappedMode);
    if (previewMode !== 'wireframe') {
      grp.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).castShadow = true;
          (obj as THREE.Mesh).receiveShadow = true;
        }
      });
    }
    eng.rootGroup.add(grp);

    const isWire = previewMode === 'wireframe';
    eng.scene.background = new THREE.Color(isWire ? '#f8fafc' : '#eef2f6');
    eng.floorMesh.visible = !isWire;
    eng.grid.visible = !isWire;
    eng.scene.environmentIntensity = previewMode === 'sketch' ? 0.22 : 0.55;
    eng.amb.intensity = previewMode === 'sketch' ? 0.45 : rakingLight ? 0.52 : 0.78;
    eng.keyLight.intensity = previewMode === 'sketch' ? 1.45 : rakingLight ? 1.75 : 1.25;
    eng.keyLight.position.set(rakingLight ? -2.4 : 1.4, 3.2, rakingLight ? 1.8 : 2.6);
    eng.fillLight.intensity = rakingLight ? 0.45 : 0.72;

    const prev = prevDimsRef.current;
    const isSameEntity = eng.lastEntityId === entityKey && prev?.entityKey === entityKey;
    const dimsChanged =
      isSameEntity &&
      Boolean(prev && (prev.w !== activeMod.w || prev.h !== activeMod.h || prev.d !== activeMod.d));

    if (dimsChanged && prev) {
      const { oldBox, newBox } = computeAnchoredBoxes(
        prev.w,
        prev.h,
        prev.d,
        activeMod.w,
        activeMod.h,
        activeMod.d,
        resizeDirsRef.current,
      );
      const dw = activeMod.w - prev.w;
      const dh = activeMod.h - prev.h;
      const dd = activeMod.d - prev.d;
      const isGrowing = dw + dh + dd > 0;

      eng.rootGroup.scale.set(
        prev.w / Math.max(10, activeMod.w),
        prev.h / Math.max(10, activeMod.h),
        prev.d / Math.max(10, activeMod.d),
      );
      eng.rootGroup.position.set(0, 0, 0);

      const finishCx = (newBox.minX + newBox.maxX) * 0.5 * MM;
      const finishMinY = newBox.minY * MM;
      const finishCz = (newBox.minZ + newBox.maxZ) * 0.5 * MM;
      eng.neighborGhostGroup.position.set(finishCx, finishMinY, finishCz);
      eng.updateNeighborClipPlanes({
        minX: Math.min(oldBox.minX, newBox.minX),
        maxX: Math.max(oldBox.maxX, newBox.maxX),
        minY: Math.min(oldBox.minY, newBox.minY),
        maxY: Math.max(oldBox.maxY, newBox.maxY),
        minZ: Math.min(oldBox.minZ, newBox.minZ),
        maxZ: Math.max(oldBox.maxZ, newBox.maxZ),
      });

      eng.ghostGroup.visible = true;
      eng.ghostGroup.position.set(
        (oldBox.minX + oldBox.maxX) * 0.5 * MM,
        (oldBox.minY + oldBox.maxY) * 0.5 * MM,
        (oldBox.minZ + oldBox.maxZ) * 0.5 * MM,
      );
      eng.ghostGroup.scale.set(prev.w * MM, prev.h * MM, prev.d * MM);
      eng.ghostFillMat.opacity = 0.09;
      eng.ghostWireMat.opacity = 0.9;

      resizeAnimRef.current = {
        active: true,
        startTime: performance.now(),
        isGrowing,
        oldBox,
        newBox,
        newW: Math.max(10, activeMod.w),
        newH: Math.max(10, activeMod.h),
        newD: Math.max(10, activeMod.d),
        currentModBox: oldBox,
      };
      playDimensionRustleSound(isGrowing);
    } else {
      eng.rootGroup.scale.set(1, 1, 1);
      eng.rootGroup.position.set(0, 0, 0);
      eng.neighborGhostGroup.position.set(0, 0, 0);
      eng.updateNeighborClipPlanes({
        minX: -activeMod.w * 0.5,
        maxX: activeMod.w * 0.5,
        minY: 0,
        maxY: activeMod.h,
        minZ: -activeMod.d * 0.5,
        maxZ: activeMod.d * 0.5,
      });
      eng.ghostGroup.visible = false;
      resizeAnimRef.current = null;
    }

    prevDimsRef.current = {
      entityKey,
      w: activeMod.w,
      h: activeMod.h,
      d: activeMod.d,
    };

    const box = new THREE.Box3().setFromObject(eng.rootGroup);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.3);
    if (!resizeAnimRef.current) {
      eng.floorMesh.position.y = box.min.y - 0.002;
      eng.grid.position.y = box.min.y - 0.001;
    }
    eng.floorMesh.scale.setScalar(Math.max(0.9, maxDim * 0.95));
    eng.grid.scale.setScalar(Math.max(0.85, maxDim * 0.85));

    if (eng.lastEntityId !== entityKey) {
      eng.lastEntityId = entityKey;
      eng.resetView();
    }
    eng.requestRender();
  }, [
    open,
    entityKey,
    activeMod?.kind,
    activeMod?.w,
    activeMod?.h,
    activeMod?.d,
    activeMod?.x,
    activeMod?.y,
    activeMod?.z,
    activeMod?.rotationY,
    activeMod?.thickness,
    activeMod?.frontStyle,
    activeMod?.frontProfileId,
    activeMod?.edgeConfig,
    activeMod?.bodyMaterialId,
    activeMod?.frontMaterialId,
    activeMod?.topMaterialId,
    activeMod?.doorCount,
    activeMod?.drawerCount,
    activeMod?.shelfCount,
    activeMod?.hasCountertop,
    activeMod?.hasPlinth,
    activeMod?.hasRod,
    activeMod?.hasSink,
    activeMod?.hasOven,
    activeMod?.hasBacklight,
    previewMode,
    rakingLight,
    showNeighborGhosts,
    allModules,
    materialRevision,
  ]);

  // Highlight clicked part in 3D preview
  useEffect(() => {
    const eng = sceneEngineRef.current;
    if (!open || !eng) return;

    while (eng.highlightGroup.children.length > 0) {
      const child = eng.highlightGroup.children[0];
      eng.highlightGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          (obj as THREE.Mesh).geometry?.dispose();
          const mat = (obj as THREE.Mesh).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat?.dispose();
        }
      });
    }

    if (highlightedBoxes.length === 0) {
      eng.requestRender();
      return;
    }
    const MM = 0.001;
    for (const b of highlightedBoxes) {
      const boxGeo = new THREE.BoxGeometry(
        Math.max(0.01, b.w * MM + 0.006),
        Math.max(0.01, b.h * MM + 0.006),
        Math.max(0.01, b.d * MM + 0.006),
      );
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(boxGeo, fillMat);
      fillMesh.position.set(b.cx * MM, b.cy * MM, b.cz * MM);
      fillMesh.renderOrder = 8;

      const edgeGeo = new THREE.EdgesGeometry(boxGeo);
      const edgeMat = new THREE.LineBasicMaterial({ color: 0x1d4ed8, depthTest: false });
      const edgeLine = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLine.position.copy(fillMesh.position);
      edgeLine.renderOrder = 9;

      eng.highlightGroup.add(fillMesh, edgeLine);
    }
    eng.requestRender();
  }, [open, highlightedBoxes]);

  if (!open || !activeMod) return null;

  const numInput = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (val: number) => void,
    footer?: React.ReactNode,
  ) => (
    <div className="flex flex-col gap-0.5">
      <label className="flex flex-col gap-0.5">
        <span className="text-[10px] font-medium text-slate-500">{label}</span>
        <MathNumberInput
          value={value}
          min={min}
          max={max}
          step={step}
          onCommit={onChange}
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono-num text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
        />
      </label>
      {footer}
    </div>
  );

  const renderStepperOption = (
    optKey: ComplectationOptionKey,
    label: string,
    value: number,
    min: number,
    max: number,
    onChange: (nextVal: number) => void,
  ) => {
    const isRel = relevantOptionsForKind.includes(optKey);
    return (
      <div
        key={optKey}
        className={`flex flex-col gap-1 rounded-lg border px-2 py-1.5 transition-colors ${
          isRel
            ? 'border-slate-200 bg-white'
            : 'border-dashed border-slate-300 bg-slate-100/75 text-slate-600'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-medium text-slate-700 truncate">{label}</span>
          {showUnusedOptions && (
            <button
              type="button"
              onClick={() => toggleRelevantOption(optKey)}
              title={
                isRel
                  ? 'Убрать из списка релевантных для этого типа модуля'
                  : 'Принудительно включить в список релевантных для этого типа модуля'
              }
              className={`shrink-0 rounded p-0.5 transition-colors ${
                isRel
                  ? 'text-blue-600 hover:bg-blue-50'
                  : 'text-slate-400 hover:bg-white hover:text-emerald-600'
              }`}
            >
              {isRel ? <Pin className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            </button>
          )}
        </div>
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            disabled={value <= min}
            onClick={() => onChange(Math.max(min, value - 1))}
            className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-200 disabled:opacity-35"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="w-5 text-center font-mono-num text-xs font-bold text-slate-900">
            {value}
          </span>
          <button
            type="button"
            disabled={value >= max}
            onClick={() => onChange(Math.min(max, value + 1))}
            className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-200 disabled:opacity-35"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  const renderToggleOption = (
    optKey: ComplectationOptionKey,
    label: string,
    active: boolean,
    onClick: () => void,
    accent: 'blue' | 'amber' | 'teal' = 'blue',
  ) => {
    const isRel = relevantOptionsForKind.includes(optKey);
    const activeCls =
      accent === 'amber'
        ? 'border-amber-400 bg-amber-50 text-amber-900 font-semibold'
        : accent === 'teal'
          ? 'border-teal-500 bg-teal-50 text-teal-900 font-semibold'
          : 'border-blue-500 bg-blue-50 text-blue-900 font-semibold';
    return (
      <div
        key={optKey}
        className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] transition-colors ${
          active
            ? activeCls
            : isRel
              ? 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              : 'border-dashed border-slate-300 bg-slate-100/75 text-slate-500 hover:bg-slate-100'
        }`}
      >
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center justify-between gap-1.5 text-left"
        >
          <span className="truncate">{label}</span>
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              active
                ? accent === 'amber'
                  ? 'bg-amber-500'
                  : accent === 'teal'
                    ? 'bg-teal-600'
                    : 'bg-blue-600'
                : 'bg-slate-300'
            }`}
          />
        </button>
        {showUnusedOptions && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleRelevantOption(optKey);
            }}
            title={
              isRel
                ? 'Убрать из списка релевантных для этого типа'
                : 'Принудительно включить в список для этого типа'
            }
            className={`ml-0.5 shrink-0 rounded p-0.5 transition-colors ${
              isRel
                ? 'text-blue-600 hover:bg-white/80'
                : 'text-slate-400 hover:bg-white hover:text-emerald-600'
            }`}
          >
            {isRel ? <Pin className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          </button>
        )}
      </div>
    );
  };

  const handleTogglePartRow = (key: string, boxes: StructuralBox[]) => {
    if (selectedPartKey === key) {
      setSelectedPartKey(null);
      setHighlightedBoxes([]);
    } else {
      setSelectedPartKey(key);
      setHighlightedBoxes(boxes);
    }
  };

  const renderPartGroup = (
    groupKey: string,
    title: string,
    rows: AssemblyPartSpecRow[],
    accentClass: string,
  ) => {
    if (rows.length === 0) return null;
    const isExpanded = expandedGroups[groupKey] ?? true;
    return (
      <div key={groupKey} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setExpandedGroups((prev) => ({ ...prev, [groupKey]: !isExpanded }))}
          className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
        >
          <span className="flex items-center gap-1.5">
            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span className={accentClass}>{title}</span>
          </span>
          <span className="font-mono-num text-[10px] text-slate-500">{rows.length}</span>
        </button>
        {isExpanded && (
          <div className="divide-y divide-slate-100">
            {rows.map((r) => {
              const rowKey = `${groupKey}_${r.position}_${r.partName}`;
              const isSel = selectedPartKey === rowKey;
              return (
                <button
                  key={rowKey}
                  type="button"
                  onClick={() => handleTogglePartRow(rowKey, r.localBoxes)}
                  title="Клик — подсветить деталь на 3D-модели"
                  className={`flex w-full flex-col gap-0.5 px-2.5 py-1.5 text-left transition-colors ${
                    isSel ? 'bg-blue-50 text-blue-950' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-medium">
                      <span className="mr-1 font-mono-num text-[10px] text-slate-400">
                        {r.position}.
                      </span>
                      {r.partName}
                    </span>
                    <span className="shrink-0 font-mono-num text-[10px] font-semibold text-slate-600">
                      ×{r.quantity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="font-mono-num">
                      {r.lengthMm}×{r.widthMm}×{r.thicknessMm} мм
                    </span>
                    <span className="truncate max-w-[115px]">{r.materialName}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const activeProfileId =
    activeMod.frontStyle === 'flat' ? 'flat' : (activeMod.frontProfileId ?? 'fiesta-classic');

  const bodyMat = MATERIAL_MAP[activeMod.bodyMaterialId];
  const frontMat = MATERIAL_MAP[activeMod.frontMaterialId];
  const topMat = MATERIAL_MAP[activeMod.topMaterialId];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex h-[90vh] max-h-[860px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-3 text-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold flex items-center gap-2 truncate">
              <Box className="h-4 w-4 shrink-0 text-blue-400" />
              <span className="truncate">{activeMod.name}</span>
              <span className="font-mono-num text-xs font-normal text-slate-400 shrink-0">
                {activeMod.w}×{activeMod.h}×{activeMod.d} мм
              </span>
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5 truncate">
              {isPlaced
                ? 'Карточка модуля сцены · Все изменения сразу применяются к 3D-сцене, смете и чертежам'
                : `${template ? MODULE_CATEGORY_LABELS[template.category] : 'Каталог'} · Настройте параметры и добавьте модуль в комнату`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {module && (
              <>
                <button
                  type="button"
                  onClick={() => onUpdateModule(module.id, { visible: !module.visible }, true)}
                  title={module.visible ? 'Скрыть модуль в сцене' : 'Показать модуль в сцене'}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                  {module.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateModule(module.id, { locked: !module.locked }, true)}
                  title={module.locked ? 'Разблокировать модуль' : 'Заблокировать положение'}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                  {module.locked ? (
                    <Lock className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Unlock className="h-4 w-4" />
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 3-Column Studio Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left Column: Nested Module Structure Tree */}
          <div className="cad-scroll hidden lg:flex lg:col-span-3 flex-col gap-2.5 overflow-y-auto border-r border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Структура модуля
              </span>
              {selectedPartKey && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPartKey(null);
                    setHighlightedBoxes([]);
                  }}
                  className="text-[10px] font-medium text-blue-600 hover:underline"
                >
                  Снять выделение
                </button>
              )}
            </div>

            {moduleSpec && (
              <div className="flex flex-col gap-2">
                {renderPartGroup('carcass', 'Корпус', moduleSpec.carcassRows, 'text-slate-800')}
                {renderPartGroup('facade', 'Фасады', moduleSpec.facadeRows, 'text-teal-800')}
                {renderPartGroup('countertop', 'Столешница', moduleSpec.countertopRows, 'text-amber-800')}

                {(moduleSpec.hardwareRows.length > 0 || activeMod.hasBacklight) && (
                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({ ...prev, hardware: !prev.hardware }))
                      }
                      className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <span className="flex items-center gap-1.5">
                        {expandedGroups.hardware ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        <Wrench className="h-3 w-3 text-slate-500" />
                        <span>Фурнитура и свет</span>
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-500">
                        {moduleSpec.hardwareRows.length + (activeMod.hasBacklight ? 1 : 0)}
                      </span>
                    </button>
                    {expandedGroups.hardware && (
                      <div className="divide-y divide-slate-100 px-2.5 py-1 text-[11px]">
                        {moduleSpec.hardwareRows.map((hw, idx) => (
                          <div key={`${hw.code}_${idx}`} className="flex items-center justify-between gap-2 py-1">
                            <span className="truncate text-slate-700">{hw.name}</span>
                            <span className="shrink-0 font-mono-num text-[10px] font-semibold text-slate-600">
                              {hw.quantity} шт
                            </span>
                          </div>
                        ))}
                        {activeMod.hasBacklight && (
                          <div className="flex items-center justify-between gap-2 py-1 text-amber-800">
                            <span className="truncate">Профиль LED с рассеивателем</span>
                            <span className="shrink-0 font-mono-num text-[10px] font-semibold">
                              1 компл.
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Center Column: Interactive 3D Viewport with Top Mode Switcher Icons */}
          <div className="relative flex min-h-[300px] lg:col-span-5 flex-col bg-slate-100">
            {/* Compact Top View-Mode Icon Strip */}
            <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex items-center justify-between gap-2">
              <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-xs">
                {PREVIEW_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreviewMode(opt.id)}
                    title={opt.title}
                    className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                      previewMode === opt.id
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {opt.icon}
                    <span className="hidden xl:inline">{opt.label}</span>
                  </button>
                ))}
              </div>

              <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-xs">
                {module && allModules.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setShowNeighborGhosts((v) => !v)}
                    title={
                      showNeighborGhosts
                        ? 'Скрыть призраки соседних модулей'
                        : 'Показать частичные призраки соседних модулей'
                    }
                    className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                      showNeighborGhosts
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">Соседи</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRakingLight((v) => !v)}
                  title="Боковой рельефный свет для оценки фрезеровки"
                  className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                    rakingLight
                      ? 'bg-amber-100 text-amber-900'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => sceneEngineRef.current?.resetView()}
                  title="Сбросить ракурс камеры"
                  className="flex items-center rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 w-full" ref={mountRef} />

            <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] text-white">
              ЛКМ — вращение · ПКМ — сдвиг · Колесико — масштаб
            </div>
          </div>

          {/* Right Column: All Editable Parameters + Notes + Live Price */}
          <div className="flex min-h-0 lg:col-span-4 flex-col border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50">
            <div className="cad-scroll flex-1 overflow-y-auto p-4 space-y-4">
              {/* Dynamic Template Name */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Наименование модуля
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!autoNameEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setAutoNameEnabled(true);
                          patchActive({ name: buildDynamicModuleName(activeMod) });
                        }}
                        title="Собрать название автоматически из выбранного наполнения"
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-600 hover:bg-blue-50"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        <span>По составу</span>
                      </button>
                    )}
                    <label className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-500">
                      <input
                        type="checkbox"
                        checked={autoNameEnabled}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setAutoNameEnabled(on);
                          if (on) {
                            patchActive({ name: buildDynamicModuleName(activeMod) });
                          }
                        }}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Автошаблон</span>
                    </label>
                  </div>
                </div>
                <input
                  type="text"
                  value={activeMod.name}
                  onChange={(e) => {
                    setAutoNameEnabled(false);
                    patchActive({ name: e.target.value });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                {template?.description && (
                  <p className="mt-1 text-[11px] leading-snug text-slate-500">
                    {template.description}
                  </p>
                )}
              </div>

              {/* Dimensions & Thickness */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Габариты (мм)
                  </span>
                  <div className="flex items-center gap-2">
                    {module && onToggleModuleInteraction && (
                      <button
                        type="button"
                        onClick={onToggleModuleInteraction}
                        title={
                          moduleInteraction
                            ? 'Взаимодействие модулей ВКЛ: изменение габаритов корректирует соседние модули'
                            : 'Взаимодействие модулей ВЫКЛ: габариты меняются независимо'
                        }
                        className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                          moduleInteraction
                            ? 'border-teal-400 bg-teal-50 text-teal-800 shadow-xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Link2 className="h-3 w-3" />
                        <span>Связь</span>
                      </button>
                    )}
                    <span className="text-[10px] font-medium text-slate-500">
                      ЛДСП:
                      <select
                        value={activeMod.thickness}
                        onChange={(e) => patchActive({ thickness: Number(e.target.value) })}
                        className="ml-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono-num text-[11px] font-semibold text-slate-900"
                      >
                        <option value={16}>16 мм</option>
                        <option value={18}>18 мм</option>
                        <option value={22}>22 мм</option>
                      </select>
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {numInput(
                    'Ширина',
                    activeMod.w,
                    100,
                    bounds.width,
                    10,
                    (w) =>
                      module
                        ? patchActive(computeDirectionalResizePatch(module, 'w', w, resizeDirs))
                        : patchActive({ w }),
                    <ResizeDirectionBar
                      axis="w"
                      value={resizeDirs.w}
                      onChange={(wDir) => setResizeDirs((prev) => ({ ...prev, w: wDir }))}
                    />,
                  )}
                  {numInput(
                    'Высота',
                    activeMod.h,
                    16,
                    room.height,
                    10,
                    (h) =>
                      module
                        ? patchActive(computeDirectionalResizePatch(module, 'h', h, resizeDirs))
                        : patchActive({ h }),
                    <ResizeDirectionBar
                      axis="h"
                      value={resizeDirs.h}
                      onChange={(hDir) => setResizeDirs((prev) => ({ ...prev, h: hDir }))}
                    />,
                  )}
                  {numInput(
                    'Глубина',
                    activeMod.d,
                    16,
                    bounds.depth,
                    10,
                    (d) =>
                      module
                        ? patchActive(computeDirectionalResizePatch(module, 'd', d, resizeDirs))
                        : patchActive({ d }),
                    <ResizeDirectionBar
                      axis="d"
                      value={resizeDirs.d}
                      onChange={(dDir) => setResizeDirs((prev) => ({ ...prev, d: dDir }))}
                    />,
                  )}
                </div>
                <ResizeDirectionSummary dirs={resizeDirs} />
              </div>

              {/* Position & Rotation in Room (when editing placed module) */}
              {module && (
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Позиция в комнате (мм)
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {numInput('X', module.x, bounds.minX, bounds.maxX, 10, (x) =>
                      patchActive({ x }),
                    )}
                    {numInput(
                      'Y (низ)',
                      module.y,
                      0,
                      Math.max(0, room.height - module.h),
                      10,
                      (y) => patchActive({ y }),
                    )}
                    {numInput('Z', module.z, bounds.minZ, bounds.maxZ, 10, (z) =>
                      patchActive({ z }),
                    )}
                    {numInput('Поворот°', module.rotationY, -360, 360, 15, (rotationY) =>
                      patchActive({ rotationY }),
                    )}
                  </div>
                </div>
              )}

              {/* Context-aware Complectation Controls with per-kind memory */}
              {(() => {
                const stepperDefs: Array<{
                  key: ComplectationOptionKey;
                  label: string;
                  value: number;
                  min: number;
                  max: number;
                  onChange: (v: number) => void;
                }> = [
                  {
                    key: 'doors',
                    label: COMPLECTATION_OPTION_LABELS.doors,
                    value: activeMod.doorCount,
                    min: 0,
                    max: 4,
                    onChange: (doorCount) => patchComplectation({ doorCount }),
                  },
                  {
                    key: 'drawers',
                    label: COMPLECTATION_OPTION_LABELS.drawers,
                    value: activeMod.drawerCount,
                    min: 0,
                    max: 6,
                    onChange: (drawerCount) => patchComplectation({ drawerCount }),
                  },
                  {
                    key: 'shelves',
                    label: COMPLECTATION_OPTION_LABELS.shelves,
                    value: activeMod.shelfCount,
                    min: 0,
                    max: 8,
                    onChange: (shelfCount) => patchComplectation({ shelfCount }),
                  },
                ];

                const toggleDefs: Array<{
                  key: ComplectationOptionKey;
                  label: string;
                  active: boolean;
                  accent?: 'blue' | 'amber' | 'teal';
                  onClick: () => void;
                }> = [
                  {
                    key: 'countertop',
                    label: COMPLECTATION_OPTION_LABELS.countertop,
                    active: activeMod.hasCountertop,
                    onClick: () => patchComplectation({ hasCountertop: !activeMod.hasCountertop }),
                  },
                  {
                    key: 'plinth',
                    label: COMPLECTATION_OPTION_LABELS.plinth,
                    active: activeMod.hasPlinth,
                    onClick: () => patchComplectation({ hasPlinth: !activeMod.hasPlinth }),
                  },
                  {
                    key: 'backlight',
                    label: COMPLECTATION_OPTION_LABELS.backlight,
                    active: Boolean(activeMod.hasBacklight),
                    accent: 'amber',
                    onClick: () => patchComplectation({ hasBacklight: !activeMod.hasBacklight }),
                  },
                  {
                    key: 'rod',
                    label: COMPLECTATION_OPTION_LABELS.rod,
                    active: activeMod.hasRod,
                    onClick: () => patchComplectation({ hasRod: !activeMod.hasRod }),
                  },
                  {
                    key: 'sink',
                    label: COMPLECTATION_OPTION_LABELS.sink,
                    active: activeMod.hasSink,
                    onClick: () => patchComplectation({ hasSink: !activeMod.hasSink }),
                  },
                  {
                    key: 'oven',
                    label: COMPLECTATION_OPTION_LABELS.oven,
                    active: activeMod.hasOven,
                    onClick: () => patchComplectation({ hasOven: !activeMod.hasOven }),
                  },
                ];

                const visibleSteppers = showUnusedOptions
                  ? stepperDefs
                  : stepperDefs.filter((s) => relevantOptionsForKind.includes(s.key));
                const visibleToggles = showUnusedOptions
                  ? toggleDefs
                  : toggleDefs.filter((t) => relevantOptionsForKind.includes(t.key));
                const hiddenCount =
                  ALL_COMPLECTATION_OPTIONS.length - relevantOptionsForKind.length;

                return (
                  <div className="border-t border-slate-200 pt-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Комплектация
                      </span>
                      <div className="flex items-center gap-2">
                        {showUnusedOptions && (
                          <button
                            type="button"
                            onClick={resetRelevantOptionsForKind}
                            title="Вернуть стандартный набор релевантных опций для этого типа"
                            className="text-[10px] font-medium text-slate-500 hover:text-blue-600 hover:underline"
                          >
                            Сбросить список
                          </button>
                        )}
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 select-none">
                          <input
                            type="checkbox"
                            checked={showUnusedOptions}
                            onChange={(e) => setShowUnusedOptions(e.target.checked)}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span>Показать неиспользуемые</span>
                          {!showUnusedOptions && hiddenCount > 0 && (
                            <span className="rounded bg-slate-200/80 px-1 font-mono-num text-[10px] text-slate-600">
                              +{hiddenCount}
                            </span>
                          )}
                        </label>
                      </div>
                    </div>

                    {visibleSteppers.length === 0 && visibleToggles.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-500">
                        Для этого типа модуля все дополнительные опции скрыты. Включите «Показать неиспользуемые», чтобы добавить нужные.
                      </div>
                    ) : (
                      <>
                        {visibleSteppers.length > 0 && (
                          <div className="grid grid-cols-3 gap-1.5">
                            {visibleSteppers.map((s) =>
                              renderStepperOption(s.key, s.label, s.value, s.min, s.max, s.onChange),
                            )}
                          </div>
                        )}
                        {visibleToggles.length > 0 && (
                          <div className="grid grid-cols-2 gap-1.5">
                            {visibleToggles.map((t) =>
                              renderToggleOption(t.key, t.label, t.active, t.onClick, t.accent),
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {showUnusedOptions && (
                      <div className="flex items-center gap-1 text-[10px] text-slate-500">
                        <Plus className="h-3 w-3 shrink-0 text-emerald-600" />
                        <span>
                          Нажмите <span className="font-semibold">+</span> на неактивной опции, чтобы закрепить её в списке для этого типа модуля.
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Materials */}
              <div className="border-t border-slate-200 pt-3 space-y-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Материалы
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded border border-slate-300"
                        style={{ backgroundColor: bodyMat?.color ?? '#e2e8f0' }}
                      />
                      Корпус
                    </span>
                    {module && (
                      <button
                        type="button"
                        onClick={() => onApplyMaterialAll('body', activeMod.bodyMaterialId)}
                        className="text-[10px] font-medium text-blue-600 hover:underline"
                      >
                        Ко всем модулям
                      </button>
                    )}
                  </div>
                  <select
                    value={activeMod.bodyMaterialId}
                    onChange={(e) => patchActive({ bodyMaterialId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                  >
                    {MATERIALS.filter((m) => m.category !== 'glass').map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                {supportsFacades && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="h-3 w-3 rounded border border-slate-300"
                          style={{ backgroundColor: frontMat?.color ?? '#cbd5e1' }}
                        />
                        Фасады
                      </span>
                      {module && (
                        <button
                          type="button"
                          onClick={() => onApplyMaterialAll('front', activeMod.frontMaterialId)}
                          className="text-[10px] font-medium text-blue-600 hover:underline"
                        >
                          Ко всем модулям
                        </button>
                      )}
                    </div>
                    <select
                      value={activeMod.frontMaterialId}
                      onChange={(e) => patchActive({ frontMaterialId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                    >
                      {MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {activeMod.hasCountertop && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="h-3 w-3 rounded border border-slate-300"
                          style={{ backgroundColor: topMat?.color ?? '#e2e8f0' }}
                        />
                        Столешница
                      </span>
                      {module && (
                        <button
                          type="button"
                          onClick={() => onApplyMaterialAll('top', activeMod.topMaterialId)}
                          className="text-[10px] font-medium text-blue-600 hover:underline"
                        >
                          Ко всем модулям
                        </button>
                      )}
                    </div>
                    <select
                      value={activeMod.topMaterialId}
                      onChange={(e) => patchActive({ topMaterialId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                    >
                      {MATERIALS.filter(
                        (m) => m.category === 'countertop' || m.category === 'ldsp',
                      ).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Facade Milling */}
              {supportsMilling && (
                <div className="border-t border-slate-200 pt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Фрезеровка фасада
                    </span>
                    <div className="flex items-center gap-2">
                      {module && onApplyMillingAll && (
                        <button
                          type="button"
                          onClick={() => onApplyMillingAll(activeProfileId)}
                          className="text-[10px] font-medium text-teal-700 hover:underline"
                        >
                          Ко всем
                        </button>
                      )}
                      {module && onOpenShowroom && (
                        <button
                          type="button"
                          onClick={onOpenShowroom}
                          title="Открыть 3D выставочный зал фасадов и освещения"
                          className="text-[10px] font-semibold text-blue-600 hover:underline"
                        >
                          Шоурум фасадов
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {FACADE_PROFILES.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          patchActive({
                            frontStyle: 'profile-classic',
                            frontProfileId: p.id,
                          })
                        }
                        className={`rounded-md px-2 py-1 text-[10px] font-medium border transition-colors ${
                          activeProfileId === p.id
                            ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {p.shortName}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => patchActive({ frontStyle: 'flat' })}
                      className={`rounded-md px-2 py-1 text-[10px] font-medium border transition-colors ${
                        activeProfileId === 'flat'
                          ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Гладкий
                    </button>
                  </div>
                </div>
              )}

              {/* Edge Banding / Bevel Radius */}
              {(() => {
                const isSingleBoard =
                  activeMod.kind === 'panel' ||
                  activeMod.kind === 'shelf-board' ||
                  activeMod.kind === 'countertop-board';
                const currentEdges: Required<ModuleEdgeConfig> = {
                  frontEdgeMm: activeMod.edgeConfig?.frontEdgeMm ?? 2,
                  bodyVisibleEdgeMm: activeMod.edgeConfig?.bodyVisibleEdgeMm ?? 1,
                  bodyHiddenEdgeMm: activeMod.edgeConfig?.bodyHiddenEdgeMm ?? 0.5,
                  topEdgeMm: activeMod.edgeConfig?.topEdgeMm ?? 2,
                };
                const rawEdgeRows: Array<{
                  key: keyof ModuleEdgeConfig;
                  label: string;
                  value: EdgeThicknessMm;
                  show: boolean;
                }> = [
                  {
                    key: 'frontEdgeMm',
                    label: isSingleBoard ? 'Кромка панели' : 'Фасады',
                    value: currentEdges.frontEdgeMm,
                    show: supportsFacades || activeMod.kind === 'panel' || activeMod.kind === 'shelf-board',
                  },
                  {
                    key: 'bodyVisibleEdgeMm',
                    label: 'Корпус (лицо)',
                    value: currentEdges.bodyVisibleEdgeMm,
                    show: !isSingleBoard,
                  },
                  {
                    key: 'bodyHiddenEdgeMm',
                    label: 'Корпус (скрытые)',
                    value: currentEdges.bodyHiddenEdgeMm,
                    show: !isSingleBoard,
                  },
                  {
                    key: 'topEdgeMm',
                    label: 'Столешница',
                    value: currentEdges.topEdgeMm,
                    show: activeMod.hasCountertop || activeMod.kind === 'countertop-board',
                  },
                ];
                const edgeRows = rawEdgeRows.filter((r) => r.show);

                if (edgeRows.length === 0) return null;
                const EDGE_STEPS: EdgeThicknessMm[] = [0, 0.5, 1, 2];

                return (
                  <div className="border-t border-slate-200 pt-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Кромка (завал в 3D)
                      </span>
                      {module && onApplyEdgeConfigAll && (
                        <button
                          type="button"
                          onClick={() => onApplyEdgeConfigAll(currentEdges)}
                          className="text-[10px] font-medium text-blue-600 hover:underline"
                        >
                          Ко всем
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {edgeRows.map((row) => (
                        <div key={row.key} className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-600 truncate">{row.label}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {EDGE_STEPS.map((stepVal) => {
                              const active = row.value === stepVal;
                              return (
                                <button
                                  key={stepVal}
                                  type="button"
                                  onClick={() =>
                                    patchActive({
                                      edgeConfig: {
                                        ...activeMod.edgeConfig,
                                        [row.key]: stepVal,
                                      },
                                    })
                                  }
                                  className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] border transition-colors ${
                                    active
                                      ? 'border-blue-600 bg-blue-50 text-blue-900 font-semibold'
                                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  {stepVal === 0 ? '0' : `${stepVal} мм`}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Notes (Printed on Assembly Drawings) */}
              <div className="border-t border-slate-200 pt-3">
                <div className="mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <FileText className="h-3 w-3 text-slate-400" />
                    Примечание к модулю
                  </span>
                  <span className="text-[10px] text-slate-400">Выводится на сборочный чертёж</span>
                </div>
                <textarea
                  rows={2}
                  value={activeMod.notes ?? ''}
                  onChange={(e) => patchActive({ notes: e.target.value })}
                  placeholder="Например: Вырез под коммуникации слева, петли с доводчиком 110°, усиленная кромка..."
                  className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Live Price Calculation */}
              {moduleBom && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/75 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-blue-800">
                        <Calculator className="h-3 w-3" />
                        <span>Стоимость модуля</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-blue-700">
                        Плита {moduleBom.totalAreaSqm.toFixed(2)} м² · Кромка{' '}
                        {moduleBom.totalEdgeM.toFixed(1)} м
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono-num text-base font-extrabold text-blue-900">
                        {formatCurrency(moduleBom.totalCost)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCostDetails((v) => !v)}
                        className="text-[10px] font-medium text-blue-700 hover:underline"
                      >
                        {showCostDetails ? 'Скрыть детали' : 'Разбивка'}
                      </button>
                    </div>
                  </div>
                  {showCostDetails && (
                    <div className="mt-2.5 space-y-1 border-t border-blue-200/80 pt-2 text-[11px] text-slate-700">
                      <div className="flex justify-between">
                        <span>Материалы (с запасом раскроя)</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.materialsCost)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Кромка ПВХ</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.edgeCost)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Фурнитура</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.hardwareCost)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Распил, кромление и сборка</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.laborCost)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Action Bar */}
            <div className="border-t border-slate-200 bg-white px-4 py-3 shrink-0">
              {module ? (
                <div className="flex items-center gap-2">
                  {onDuplicateModule && (
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateModule(module.id);
                        onClose();
                      }}
                      className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Дубль</span>
                    </button>
                  )}
                  {onDeleteModule && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteModule(module.id);
                        onClose();
                      }}
                      className="flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="ml-auto flex-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-xs"
                  >
                    Готово
                  </button>
                </div>
              ) : (
                template &&
                onAddCustomizedTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddCustomizedTemplate(template.id, {
                        name: activeMod.name,
                        w: activeMod.w,
                        h: activeMod.h,
                        d: activeMod.d,
                        thickness: activeMod.thickness,
                        frontStyle: activeMod.frontStyle,
                        frontProfileId: activeMod.frontProfileId,
                        edgeConfig: activeMod.edgeConfig,
                        bodyMaterialId: activeMod.bodyMaterialId,
                        frontMaterialId: activeMod.frontMaterialId,
                        topMaterialId: activeMod.topMaterialId,
                        doorCount: activeMod.doorCount,
                        drawerCount: activeMod.drawerCount,
                        shelfCount: activeMod.shelfCount,
                        hasCountertop: activeMod.hasCountertop,
                        hasPlinth: activeMod.hasPlinth,
                        hasRod: activeMod.hasRod,
                        hasSink: activeMod.hasSink,
                        hasOven: activeMod.hasOven,
                        hasBacklight: activeMod.hasBacklight,
                        notes: activeMod.notes,
                      });
                      onClose();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-xs"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Добавить модуль в комнату</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
