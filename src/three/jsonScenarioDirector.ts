import * as THREE from 'three';
import {
  RenderMode,
  RoomFeature,
  SceneModule,
  SceneVisualizationSettings,
} from '../types/furniture';
import {
  AssemblySfxKind,
  NarrationDetailStyle,
  RecordedCueCategory,
  ScenarioAssembleStep,
  ScenarioCameraAnchor,
  ScenarioCameraStep,
  ScenarioCueStep,
  ScenarioDecorStep,
  ScenarioExplodeStep,
  ScenarioFacadesMotionStep,
  ScenarioFadeStep,
  ScenarioLightingMood,
  ScenarioPartStageGroup,
  ScenarioPlaybackProgress,
  ScenarioScriptV1,
  ScenarioSetFacadeProfileStep,
  ScenarioSetLightingStep,
  ScenarioSetMaterialStep,
  ScenarioSetRenderModeStep,
  ScenarioSfxStep,
  ScenarioStep,
  ScenarioTransitionEffect,
  ScenarioTransitionState,
  ScenarioTransitionStep,
  ScenarioVisibilityStep,
  ScenarioWaitStep,
  TargetSelector,
} from '../types/recording';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { MATERIAL_MAP } from '../data/materials';
import { classifyScenarioModuleTier, resolveScenarioTargets } from '../utils/scenarioDsl';
import { DEFAULT_VISUALIZATION_SETTINGS } from '../utils/sceneLighting';
import {
  AssemblyBoltSlot,
  AssemblyPartRecord,
  CameraOrbitPose,
  clamp01,
  collectModuleAssemblyParts,
  computeFastenersForModule,
  easeInOutCubic,
  easeOutCubic,
  restoreModuleAssemblyParts,
} from './assemblyChoreographer';
import { AssemblyPartStage } from './furnitureBuilder';
import { getFurnitureMaterial } from './proceduralTextures';
import { RoomWorldBounds, ScenarioPropsManager } from './scenarioProps';

const MM_TO_M = 0.001;
const ALL_STAGE_GROUPS: ScenarioPartStageGroup[] = [
  'carcass',
  'back',
  'interior',
  'facade',
  'countertop',
  'plinth',
  'handles',
];

interface FacadeMeta {
  kind: 'door' | 'drawer' | 'sliding';
  hingeSide?: 'left' | 'right';
  hingeXMm?: number;
  hingeZMm?: number;
  doorW?: number;
  doorH?: number;
  wMm?: number;
  hMm?: number;
  cxMm?: number;
  cyMm?: number;
  czMm?: number;
}

interface ModuleRuntimeEntry {
  mod: SceneModule;
  tier: 'tall' | 'upper' | 'lower';
  group: THREE.Group;
  parts: AssemblyPartRecord[];
  bolts: AssemblyBoltSlot[];
  hasLeftAndRight: boolean;
  isWallHung: boolean;
  isLowerKitchen: boolean;
  moduleVisible: boolean;
  stageVisible: Record<ScenarioPartStageGroup, boolean>;
}

interface FacadeRuntimeSlot {
  sortX: number;
  modEntry: ModuleRuntimeEntry;
  subIdx: number;
  kind: 'door' | 'drawer' | 'sliding';
  hingeSide: 'left' | 'right';
  hingeXM: number;
  hingeZM: number;
  doorWM: number;
  doorHM: number;
  cyM: number;
  frontZM: number;
  drawerBoxMesh?: THREE.Mesh;
  hingeMeshes: THREE.Group[];
  meshes: AssemblyPartRecord[];
  handles: AssemblyPartRecord[];
}

export interface JsonScenarioCallbacks {
  onCue: (
    title: string,
    phraseDetailed: string,
    phraseConcise: string,
    category: RecordedCueCategory,
    speak: boolean,
  ) => void;
  onSfx: (kind: AssemblySfxKind, variant?: number) => void;
  onProgress?: (progress: ScenarioPlaybackProgress) => void;
  onSetRenderMode: (mode: RenderMode) => void;
  onSetLighting: (patch: Partial<SceneVisualizationSettings>) => void;
  onLightingFrame?: (patch: Partial<SceneVisualizationSettings> | null) => void;
  initialLighting?: SceneVisualizationSettings;
  onUpdateModulesBatch: (nextModules: SceneModule[], stallRender?: boolean) => void;
  onRestoreVisuals: () => void;
  onFadeOut: (alpha: number) => void;
  onTransition?: (state: ScenarioTransitionState) => void;
  onCameraTarget: (pose: CameraOrbitPose) => void;
  onWaitForSpeechIdle: (timeoutMs?: number) => Promise<void>;
  shouldAbort: () => boolean;
  isPaused: () => boolean;
  detailStyle: () => NarrationDetailStyle;
}

interface StepRunner {
  onEnter: () => void;
  tick: (deltaMs: number) => boolean; // returns true while running, false when complete
}

function mapStageToGroup(stage: AssemblyPartStage, obj: THREE.Object3D): ScenarioPartStageGroup {
  if (stage === 'bottom' || stage === 'side-left' || stage === 'side-right' || stage === 'roof') {
    return 'carcass';
  }
  if (stage === 'back') return 'back';
  if (stage === 'interior') return 'interior';
  if (stage === 'countertop') return 'countertop';
  if (stage === 'plinth') return 'plinth';
  if (obj.userData?.isHandle) return 'handles';
  return 'facade';
}

function rotateAroundHingeY(
  obj: THREE.Object3D,
  restPos: THREE.Vector3,
  hingeXM: number,
  hingeZM: number,
  angleRad: number,
): void {
  const dx = restPos.x - hingeXM;
  const dz = restPos.z - hingeZM;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  obj.position.set(hingeXM + dx * c + dz * s, restPos.y, hingeZM - dx * s + dz * c);
  obj.rotation.set(0, angleRad, 0);
}

function describeStepForProgress(step: ScenarioStep): string {
  switch (step.type) {
    case 'cue':
      return step.title || 'Титр';
    case 'sfx':
      return `Звук: ${step.sound}`;
    case 'camera':
      return 'Камера';
    case 'visibility':
      return step.visible ? 'Показать детали' : 'Скрыть детали';
    case 'assemble':
      return 'Сборка модулей';
    case 'facades-motion':
      return 'Движение фасадов';
    case 'set-material':
      return 'Смена декора';
    case 'set-facade-profile':
      return 'Смена фрезеровки';
    case 'set-render-mode':
      return `Режим ${step.mode}`;
    case 'set-lighting':
      return 'Настройка света';
    case 'explode':
      return 'Разнесённый вид (CAD)';
    case 'decor':
      return 'Декор и атмосфера';
    case 'transition':
      return 'Кинопереход';
    case 'fade':
      return 'Переход затемнения';
    case 'wait':
      return 'Пауза';
    case 'parallel':
      return step.label || 'Параллельная сцена';
  }
}

export class JsonScenarioDirector {
  public readonly root: THREE.Group;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  private readonly stageDisc: THREE.Mesh;
  private readonly stageRing: THREE.Mesh;
  private readonly boltGroups: THREE.Group[] = [];
  private readonly dowelMeshes: THREE.Mesh[] = [];
  private readonly hangerGroups: THREE.Group[] = [];
  private readonly wallRailGroup: THREE.Group;
  private readonly wallRailBar: THREE.Mesh;
  private readonly railScrews: THREE.Mesh[] = [];
  private readonly sharedPlinthMesh: THREE.Mesh;
  private readonly drawerBoxMeshes: THREE.Mesh[] = [];
  private readonly hingePropGroups: THREE.Group[] = [];

  private readonly script: ScenarioScriptV1;
  private readonly selectedId: string | null;
  private readonly moduleMeshesMap: Map<string, THREE.Group>;
  private readonly callbacks: JsonScenarioCallbacks;
  private readonly maxAnisotropy: number;

  private readonly entries: ModuleRuntimeEntry[] = [];
  private readonly entryMap = new Map<string, ModuleRuntimeEntry>();
  private facadeSlots: FacadeRuntimeSlot[] = [];

  private readonly stageXM: number;
  private readonly stageZM: number;
  private readonly sceneBounds: { cx: number; cy: number; cz: number; minY: number; maxY: number; span: number };
  private readonly propsManager: ScenarioPropsManager;
  private readonly anchorsMap = new Map<number, ScenarioCameraAnchor>();

  private currentModules: SceneModule[];
  private currentLighting: SceneVisualizationSettings;
  private currentFadeAlpha = 0;
  private transitionState: ScenarioTransitionState = {
    effect: 'fade-black',
    alpha: 0,
    barsRatio: 0,
  };
  private stepIdx = 0;
  private activeRunner: StepRunner | null = null;
  private activeBgCameraTrack: StepRunner | null = null;
  private activeBgLightingTrack: StepRunner | null = null;
  private activeBgTransitionTrack: StepRunner | null = null;
  private gapRemainingMs = 0;
  private lastTickMs = 0;
  private done = false;
  private resolveFn: ((completed: boolean) => void) | null = null;
  private uidCounter = 0;

  private readonly zincMat: THREE.MeshStandardMaterial;
  private readonly drawerLdsMat: THREE.MeshStandardMaterial;
  private readonly hingeCupGeo: THREE.BoxGeometry;
  private readonly hingePlateGeo: THREE.BoxGeometry;

  constructor(
    script: ScenarioScriptV1,
    modules: SceneModule[],
    selectedId: string | null,
    roomCenterMm: { x: number; z: number },
    moduleMeshesMap: Map<string, THREE.Group>,
    maxAnisotropy: number,
    callbacks: JsonScenarioCallbacks,
    sceneEnv?: {
      roomFeatures?: RoomFeature[];
      roomBounds?: RoomWorldBounds;
      isSoftwareGl?: boolean;
      cameraAnchors?: ScenarioCameraAnchor[];
    },
  ) {
    this.script = script;
    for (const a of sceneEnv?.cameraAnchors ?? []) {
      this.anchorsMap.set(a.id, a);
    }
    for (const a of script.anchors ?? []) {
      this.anchorsMap.set(a.id, a);
    }
    this.currentModules = modules.map((m) => ({ ...m }));
    this.currentLighting = {
      ...DEFAULT_VISUALIZATION_SETTINGS,
      ...(callbacks.initialLighting ?? {}),
    };
    this.selectedId = selectedId;
    this.moduleMeshesMap = moduleMeshesMap;
    this.maxAnisotropy = maxAnisotropy;
    this.callbacks = callbacks;

    this.stageXM = roomCenterMm.x * MM_TO_M;
    this.stageZM = roomCenterMm.z * MM_TO_M;

    const fallbackBounds: RoomWorldBounds = {
      minX: this.stageXM - 2.4,
      maxX: this.stageXM + 2.4,
      minZ: this.stageZM - 2.0,
      maxZ: this.stageZM + 2.0,
      height: 2.7,
    };

    this.root = new THREE.Group();
    this.root.name = 'jsonScenarioDirectorRoot';

    this.propsManager = new ScenarioPropsManager(
      this.currentModules,
      sceneEnv?.roomFeatures ?? [],
      sceneEnv?.roomBounds ?? fallbackBounds,
      maxAnisotropy,
      sceneEnv?.isSoftwareGl ?? false,
    );
    this.root.add(this.propsManager.root);

    // Materials & Shared Props
    this.zincMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      metalness: 0.88,
      roughness: 0.22,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.65,
      roughness: 0.4,
    });
    const dowelWoodMat = new THREE.MeshStandardMaterial({
      color: 0xd7b17e,
      metalness: 0.02,
      roughness: 0.72,
    });
    const hangerBodyMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.1,
      roughness: 0.55,
    });
    this.drawerLdsMat = new THREE.MeshStandardMaterial({
      color: 0xf1f0eb,
      roughness: 0.75,
      metalness: 0.02,
    });
    this.ownedMats.push(
      this.zincMat,
      darkSteelMat,
      dowelWoodMat,
      hangerBodyMat,
      this.drawerLdsMat,
    );

    // Stage floor turntable pad
    const discGeo = new THREE.CircleGeometry(0.5, 48);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stageDisc = new THREE.Mesh(discGeo, discMat);
    this.stageDisc.position.set(this.stageXM, 0.003, this.stageZM);
    this.stageDisc.visible = false;

    const ringGeo = new THREE.RingGeometry(0.49, 0.53, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stageRing = new THREE.Mesh(ringGeo, ringMat);
    this.stageRing.position.set(this.stageXM, 0.004, this.stageZM);
    this.stageRing.visible = false;
    this.root.add(this.stageDisc, this.stageRing);
    this.ownedGeos.push(discGeo, ringGeo);
    this.ownedMats.push(discMat, ringMat);

    // Euro-screws pool
    const shankGeo = new THREE.CylinderGeometry(0.0042, 0.0038, 0.048, 12);
    shankGeo.rotateZ(-Math.PI / 2);
    shankGeo.translate(0.024, 0, 0);
    const headGeo = new THREE.CylinderGeometry(0.0086, 0.0048, 0.007, 14);
    headGeo.rotateZ(-Math.PI / 2);
    headGeo.translate(0.001, 0, 0);
    const hexGeo = new THREE.CylinderGeometry(0.0044, 0.0044, 0.003, 6);
    hexGeo.rotateZ(-Math.PI / 2);
    hexGeo.translate(-0.0028, 0, 0);
    this.ownedGeos.push(shankGeo, headGeo, hexGeo);

    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      g.add(
        new THREE.Mesh(shankGeo, this.zincMat),
        new THREE.Mesh(headGeo, this.zincMat),
        new THREE.Mesh(hexGeo, darkSteelMat),
      );
      g.visible = false;
      this.boltGroups.push(g);
      this.root.add(g);
    }

    // Wooden dowels pool
    const dowelGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.036, 10);
    dowelGeo.rotateZ(-Math.PI / 2);
    this.ownedGeos.push(dowelGeo);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(dowelGeo, dowelWoodMat);
      m.visible = false;
      this.dowelMeshes.push(m);
      this.root.add(m);
    }

    // Upper cabinet suspension brackets
    const hBoxGeo = new THREE.BoxGeometry(0.022, 0.056, 0.044);
    const hHookGeo = new THREE.BoxGeometry(0.008, 0.02, 0.024);
    this.ownedGeos.push(hBoxGeo, hHookGeo);
    for (let i = 0; i < 2; i++) {
      const hg = new THREE.Group();
      hg.add(new THREE.Mesh(hBoxGeo, hangerBodyMat));
      const hook = new THREE.Mesh(hHookGeo, this.zincMat);
      hook.position.set(0, 0.014, -0.026);
      hg.add(hook);
      hg.visible = false;
      this.hangerGroups.push(hg);
      this.root.add(hg);
    }

    // Wall Mounting Rail
    this.wallRailGroup = new THREE.Group();
    this.wallRailGroup.visible = false;
    const railBarGeo = new THREE.BoxGeometry(1, 0.038, 0.007);
    this.wallRailBar = new THREE.Mesh(railBarGeo, this.zincMat);
    this.wallRailGroup.add(this.wallRailBar);
    this.ownedGeos.push(railBarGeo);

    const railScrewGeo = new THREE.CylinderGeometry(0.004, 0.0025, 0.036, 10);
    railScrewGeo.rotateX(Math.PI / 2);
    this.ownedGeos.push(railScrewGeo);
    for (let i = 0; i < 8; i++) {
      const sc = new THREE.Mesh(railScrewGeo, darkSteelMat);
      sc.visible = false;
      this.railScrews.push(sc);
      this.wallRailGroup.add(sc);
    }
    this.root.add(this.wallRailGroup);

    // Continuous Shared Plinth Kickplate
    const sPlinthGeo = new THREE.BoxGeometry(1, 0.1, 0.018);
    const lowerMatId =
      this.currentModules.find((m) => classifyScenarioModuleTier(m) === 'lower')?.bodyMaterialId ??
      'ldsp-white';
    const sPlinthMat = getFurnitureMaterial(lowerMatId, maxAnisotropy);
    this.sharedPlinthMesh = new THREE.Mesh(sPlinthGeo, sPlinthMat);
    this.sharedPlinthMesh.visible = false;
    this.sharedPlinthMesh.castShadow = true;
    this.sharedPlinthMesh.receiveShadow = true;
    this.root.add(this.sharedPlinthMesh);
    this.ownedGeos.push(sPlinthGeo);

    this.hingeCupGeo = new THREE.BoxGeometry(0.036, 0.022, 0.016);
    this.hingePlateGeo = new THREE.BoxGeometry(0.012, 0.044, 0.034);
    this.ownedGeos.push(this.hingeCupGeo, this.hingePlateGeo);

    // Initialize runtime entries from current modules
    for (const m of this.currentModules) {
      if (!m.visible) continue;
      const grp = moduleMeshesMap.get(m.id);
      if (!grp) continue;
      const parts = collectModuleAssemblyParts(grp);
      const { bolts } = computeFastenersForModule(m);
      const tier = classifyScenarioModuleTier(m);
      const isStandalone =
        m.kind === 'panel' || m.kind === 'shelf-board' || m.kind === 'countertop-board';
      const hasL = parts.some((p) => p.stage === 'side-left');
      const hasR = parts.some((p) => p.stage === 'side-right');

      const entry: ModuleRuntimeEntry = {
        mod: { ...m },
        tier,
        group: grp,
        parts,
        bolts,
        hasLeftAndRight: !isStandalone && hasL && hasR,
        isWallHung: tier === 'upper',
        isLowerKitchen: tier === 'lower' && m.hasCountertop && m.kind !== 'corner-cabinet',
        moduleVisible: m.visible,
        stageVisible: {
          carcass: true,
          back: true,
          interior: true,
          facade: true,
          countertop: true,
          plinth: true,
          handles: true,
        },
      };
      this.entries.push(entry);
      this.entryMap.set(m.id, entry);
    }

    this.sceneBounds = this.computeBounds(this.entries);
    this.rebuildFacadeSlots();
  }

  private computeBounds(list: ModuleRuntimeEntry[]): {
    cx: number;
    cy: number;
    cz: number;
    minY: number;
    maxY: number;
    span: number;
  } {
    if (list.length === 0) {
      return { cx: this.stageXM, cy: 0.9, cz: this.stageZM, minY: 0, maxY: 1.8, span: 2.6 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const e of list) {
      const hw = e.mod.w * 0.5 * MM_TO_M;
      const hd = e.mod.d * 0.5 * MM_TO_M;
      const mx = e.mod.x * MM_TO_M;
      const mz = e.mod.z * MM_TO_M;
      minX = Math.min(minX, mx - hw);
      maxX = Math.max(maxX, mx + hw);
      minY = Math.min(minY, e.mod.y * MM_TO_M);
      maxY = Math.max(maxY, (e.mod.y + e.mod.h) * MM_TO_M);
      minZ = Math.min(minZ, mz - hd);
      maxZ = Math.max(maxZ, mz + hd);
    }
    return {
      cx: (minX + maxX) * 0.5,
      cy: minY + (maxY - minY) * 0.48,
      cz: (minZ + maxZ) * 0.5,
      minY,
      maxY,
      span: Math.max(1.0, maxX - minX, maxY - minY, maxZ - minZ),
    };
  }

  private rebuildFacadeSlots(): void {
    for (const db of this.drawerBoxMeshes) db.parent?.remove(db);
    for (const hg of this.hingePropGroups) hg.parent?.remove(hg);
    this.drawerBoxMeshes.length = 0;
    this.hingePropGroups.length = 0;
    this.facadeSlots = [];

    for (const modEntry of this.entries) {
      const fParts = modEntry.parts.filter(
        (p) => p.stage === 'facade' && !p.obj.userData.isHandle,
      );
      const hParts = modEntry.parts.filter(
        (p) => p.stage === 'facade' && p.obj.userData.isHandle,
      );
      const bySub = new Map<number, AssemblyPartRecord[]>();
      for (const fp of fParts) {
        const list = bySub.get(fp.subIdx) ?? [];
        list.push(fp);
        bySub.set(fp.subIdx, list);
      }
      const subIndices = [...bySub.keys()].sort((a, b) => a - b);

      for (const subIdx of subIndices) {
        const meshes = bySub.get(subIdx)!;
        const handles = hParts.filter((h) => h.subIdx === subIdx);
        const primaryObj = meshes[0]?.obj;
        const meta = primaryObj?.userData?.facadeMeta as FacadeMeta | undefined;
        const kind = meta?.kind ?? 'door';
        const hingeSide = meta?.hingeSide ?? 'left';
        const hingeXM = (meta?.hingeXMm ?? -modEntry.mod.w * 0.25) * MM_TO_M;
        const hingeZM = (meta?.hingeZMm ?? modEntry.mod.d * 0.48) * MM_TO_M;
        const cyM = (meta?.cyMm ?? modEntry.mod.h * 0.5) * MM_TO_M;
        const doorHM = (meta?.doorH ?? modEntry.mod.h * 0.7) * MM_TO_M;
        const doorWM = (meta?.doorW ?? modEntry.mod.w * 0.5) * MM_TO_M;
        const frontZM = ((meta?.czMm ?? modEntry.mod.d * 0.48) - 10) * MM_TO_M;

        let drawerBoxMesh: THREE.Mesh | undefined;
        const hingeMeshes: THREE.Group[] = [];

        if (kind === 'drawer') {
          const bw = Math.max(0.18, ((meta?.wMm ?? modEntry.mod.w) - 56) * MM_TO_M);
          const bh = Math.max(0.06, (meta?.hMm ?? 140) * 0.68 * MM_TO_M);
          const bd = Math.max(0.24, Math.min(0.45, (modEntry.mod.d - 85) * MM_TO_M));
          const bGeo = new THREE.BoxGeometry(bw, bh, bd);
          this.ownedGeos.push(bGeo);
          drawerBoxMesh = new THREE.Mesh(bGeo, this.drawerLdsMat);
          drawerBoxMesh.position.set(
            (meta?.cxMm ?? 0) * MM_TO_M,
            cyM - 0.008,
            frontZM - bd * 0.5 - 0.008,
          );
          drawerBoxMesh.userData.restZ = drawerBoxMesh.position.z;
          drawerBoxMesh.visible = false;
          modEntry.group.add(drawerBoxMesh);
          this.drawerBoxMeshes.push(drawerBoxMesh);
        } else if (kind === 'door') {
          for (const yFrac of [-0.34, 0.34]) {
            const hg = new THREE.Group();
            const cup = new THREE.Mesh(this.hingeCupGeo, this.zincMat);
            const plate = new THREE.Mesh(this.hingePlateGeo, this.zincMat);
            plate.position.set(hingeSide === 'left' ? -0.018 : 0.018, 0, -0.014);
            hg.add(cup, plate);
            hg.position.set(
              hingeXM + (hingeSide === 'left' ? 0.012 : -0.012),
              cyM + doorHM * yFrac,
              hingeZM - 0.006,
            );
            hg.visible = false;
            modEntry.group.add(hg);
            hingeMeshes.push(hg);
            this.hingePropGroups.push(hg);
          }
        }

        const sortX = modEntry.mod.x * MM_TO_M + (primaryObj?.position.x ?? 0);
        this.facadeSlots.push({
          sortX,
          modEntry,
          subIdx,
          kind,
          hingeSide,
          hingeXM,
          hingeZM,
          doorWM,
          doorHM,
          cyM,
          frontZM,
          drawerBoxMesh,
          hingeMeshes,
          meshes,
          handles,
        });
      }
    }
  }

  private applyEntryVisibility(entry: ModuleRuntimeEntry): void {
    entry.group.visible = entry.moduleVisible;
    for (const p of entry.parts) {
      const sg = mapStageToGroup(p.stage, p.obj);
      p.obj.visible = p.restVis && entry.stageVisible[sg];
    }
  }

  private hideHardwareOverlays(): void {
    this.stageDisc.visible = false;
    this.stageRing.visible = false;
    this.wallRailGroup.visible = false;
    for (const b of this.boltGroups) b.visible = false;
    for (const d of this.dowelMeshes) d.visible = false;
    for (const h of this.hangerGroups) h.visible = false;
  }

  /** Rebinds module group references if React rebuilt mesh groups during material/profile swaps */
  public rebindModuleGroups(): void {
    let anyChanged = false;
    for (const entry of this.entries) {
      const latest = this.moduleMeshesMap.get(entry.mod.id);
      if (latest && latest !== entry.group) {
        anyChanged = true;
        entry.group = latest;
        entry.parts = collectModuleAssemblyParts(latest);
        for (const p of entry.parts) {
          p.obj.position.copy(p.restPos);
          p.obj.scale.copy(p.restScale);
        }
        latest.position.set(
          entry.mod.x * MM_TO_M,
          entry.mod.y * MM_TO_M,
          entry.mod.z * MM_TO_M,
        );
        latest.rotation.set(0, THREE.MathUtils.degToRad(entry.mod.rotationY), 0);
        this.applyEntryVisibility(entry);
      } else if (latest) {
        latest.visible = entry.moduleVisible;
      }
    }
    if (anyChanged) {
      this.rebuildFacadeSlots();
    }
  }

  public start(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolveFn = resolve;
      this.stepIdx = 0;
      this.gapRemainingMs = 0;
      this.lastTickMs = performance.now();

      if (this.script.defaults?.renderMode) {
        this.callbacks.onSetRenderMode(this.script.defaults.renderMode);
      }
      if (this.script.defaults?.luminaireType) {
        this.currentLighting.luminaireType = this.script.defaults.luminaireType;
        if (this.callbacks.onLightingFrame) {
          this.callbacks.onLightingFrame({ luminaireType: this.script.defaults.luminaireType });
        } else {
          this.callbacks.onSetLighting({ luminaireType: this.script.defaults.luminaireType });
        }
      }

      this.enterTopStep(0);
    });
  }

  public isActive(): boolean {
    return !this.done;
  }

  public tick(nowMs: number): boolean {
    if (this.done) return false;
    if (this.callbacks.shouldAbort()) {
      this.finish(false);
      return false;
    }

    if (this.callbacks.isPaused()) {
      this.lastTickMs = nowMs;
      return true;
    }

    const rawDelta = Math.max(0, nowMs - this.lastTickMs);
    this.lastTickMs = nowMs;
    // Clamp freeze/hang spikes: if PC/WebGL stalled > 160ms, advance animation clock by only 16ms
    const deltaMs = rawDelta > 160 ? 16 : rawDelta;

    // Advance 60 FPS live decor & atmosphere animations (curtain wind, sunbeams, dust, coffee steam)
    this.propsManager.tick(
      deltaMs,
      this.currentLighting.sunAzimuthDeg ?? 38,
      this.currentLighting.sunElevationDeg ?? 48,
      this.currentLighting.sunIntensity ?? 1.0,
    );

    // Independent continuous background tracks (non-blocking camera flybys, lighting sweeps & transitions)
    if (this.activeBgCameraTrack) {
      if (!this.activeBgCameraTrack.tick(deltaMs)) {
        this.activeBgCameraTrack = null;
      }
    }
    if (this.activeBgLightingTrack) {
      if (!this.activeBgLightingTrack.tick(deltaMs)) {
        this.activeBgLightingTrack = null;
      }
    }
    if (this.activeBgTransitionTrack) {
      if (!this.activeBgTransitionTrack.tick(deltaMs)) {
        this.activeBgTransitionTrack = null;
      }
    }

    if (this.gapRemainingMs > 0) {
      this.gapRemainingMs = Math.max(0, this.gapRemainingMs - deltaMs);
      if (this.gapRemainingMs > 0) return true;
      this.enterTopStep(this.stepIdx);
      return !this.done;
    }

    if (!this.activeRunner) {
      this.finish(true);
      return false;
    }

    const stillRunning = this.activeRunner.tick(deltaMs);
    if (!stillRunning && !this.done) {
      this.stepIdx += 1;
      if (this.stepIdx >= this.script.steps.length) {
        this.finish(true);
        return false;
      }
      const gap = this.script.defaults?.stepGapMs ?? 0;
      if (gap > 0) {
        this.activeRunner = null;
        this.gapRemainingMs = gap;
      } else {
        this.enterTopStep(this.stepIdx);
      }
    }

    return !this.done;
  }

  private enterTopStep(idx: number): void {
    const step = this.script.steps[idx];
    if (!step) {
      this.finish(true);
      return;
    }
    this.callbacks.onProgress?.({
      current: idx + 1,
      total: this.script.steps.length,
      stepLabel: describeStepForProgress(step),
    });
    this.activeRunner = this.createStepRunner(step);
    this.activeRunner.onEnter();
  }

  private resolveTargetEntries(selector?: TargetSelector): ModuleRuntimeEntry[] {
    const mods = resolveScenarioTargets(this.currentModules, this.selectedId, selector);
    return mods
      .map((m) => this.entryMap.get(m.id))
      .filter((e): e is ModuleRuntimeEntry => Boolean(e));
  }

  private computeCameraEndpoints(step: ScenarioCameraStep): {
    start: CameraOrbitPose;
    end: CameraOrbitPose;
    sweepRad: number;
    oscillateCycles: number;
    handheld: number;
  } {
    const targetEntries = step.target
      ? this.resolveTargetEntries(step.target)
      : this.entries.filter((e) => e.moduleVisible);
    const visibleFallback = this.entries.filter((e) => e.moduleVisible);
    const baseEntries = targetEntries.length > 0 ? targetEntries : visibleFallback;

    let startBounds =
      baseEntries.length > 0 ? this.computeBounds(baseEntries) : this.sceneBounds;
    let endBounds = startBounds;
    let propFacingAzRad: number | undefined;

    if (step.endTarget) {
      const endEntries = this.resolveTargetEntries(step.endTarget);
      if (endEntries.length > 0) {
        endBounds = this.computeBounds(endEntries);
      }
    } else if (step.preset === 'glide' && baseEntries.length >= 2) {
      startBounds = this.computeBounds([baseEntries[0]]);
      endBounds = this.computeBounds([baseEntries[baseEntries.length - 1]]);
    }

    const explicitProp =
      step.targetProp ?? (step.preset === 'window-breeze' ? 'window' : undefined);
    if (explicitProp && explicitProp !== 'furniture') {
      const anchor = this.propsManager.getAnchorBounds(explicitProp);
      if (anchor) {
        startBounds = {
          cx: anchor.cx,
          cy: anchor.cy,
          cz: anchor.cz,
          minY: anchor.cy - anchor.span * 0.35,
          maxY: anchor.cy + anchor.span * 0.35,
          span: anchor.span,
        };
        endBounds = startBounds;
        propFacingAzRad = anchor.facingAzimuthRad;
      }
    }

    if (step.focusYFrac !== undefined) {
      const f = clamp01(step.focusYFrac);
      startBounds = {
        ...startBounds,
        cy: THREE.MathUtils.lerp(startBounds.minY, startBounds.maxY, f),
      };
      endBounds = {
        ...endBounds,
        cy: THREE.MathUtils.lerp(endBounds.minY, endBounds.maxY, f),
      };
    }

    let defaultAzDeg = -22;
    let defaultEndAzDeg: number | undefined;
    let defaultElev = 0.52;
    let defaultEndElev: number | undefined;
    let defaultDist = 1.05;
    let defaultEndDist: number | undefined;
    let defaultSweepDeg = 56;
    let defaultFovDeg = 42;
    let defaultEndFovDeg: number | undefined;

    switch (step.preset) {
      case 'close-up':
        defaultAzDeg = -34;
        defaultElev = 0.16;
        defaultDist = 0.62;
        defaultFovDeg = 34;
        break;
      case 'macro-texture':
        defaultAzDeg = -36;
        defaultEndAzDeg = -14;
        defaultElev = 0.08;
        defaultEndElev = 0.14;
        defaultDist = 0.42;
        defaultEndDist = 0.36;
        defaultFovDeg = 26;
        defaultEndFovDeg = 24;
        break;
      case 'bevel-glint': {
        const lightAzDeg =
          this.currentLighting.rakingAzimuthDeg ??
          this.currentLighting.sunAzimuthDeg ??
          52;
        const reflectDeg = Math.max(-68, Math.min(68, -lightAzDeg * 0.72));
        defaultAzDeg = reflectDeg - 14;
        defaultEndAzDeg = reflectDeg + 14;
        defaultElev = 0.12;
        defaultEndElev = 0.06;
        defaultDist = 0.54;
        defaultEndDist = 0.48;
        defaultFovDeg = 28;
        defaultEndFovDeg = 26;
        break;
      }
      case 'window-breeze': {
        const faceDeg = propFacingAzRad !== undefined ? THREE.MathUtils.radToDeg(propFacingAzRad) : 90;
        defaultAzDeg = faceDeg + 18;
        defaultEndAzDeg = faceDeg - 16;
        defaultElev = 0.08;
        defaultEndElev = 0.14;
        defaultDist = 1.08;
        defaultEndDist = 0.92;
        defaultFovDeg = 38;
        break;
      }
      case 'room-overview':
        defaultAzDeg = -20;
        defaultElev = 0.68;
        defaultDist = 1.15;
        break;
      case 'focus':
        defaultAzDeg = -26;
        defaultElev = 0.42;
        defaultDist = 0.95;
        break;
      case 'orbit':
        defaultAzDeg = -32;
        defaultElev = 0.55;
        defaultDist = 1.06;
        defaultSweepDeg = 68;
        break;
      case 'orbit-360':
        defaultAzDeg = -25;
        defaultElev = 0.58;
        defaultDist = 1.12;
        defaultSweepDeg = 360;
        break;
      case 'pendulum':
        defaultAzDeg = 0;
        defaultElev = 0.48;
        defaultDist = 1.05;
        defaultSweepDeg = 52;
        break;
      case 'glide':
        defaultAzDeg = -14;
        defaultEndAzDeg = 14;
        defaultElev = 0.34;
        defaultDist = 0.88;
        break;
      case 'dolly':
        defaultAzDeg = -22;
        defaultElev = 0.44;
        defaultDist = 1.38;
        defaultEndDist = 0.76;
        break;
      case 'crane':
        defaultAzDeg = -24;
        defaultElev = 0.14;
        defaultEndElev = 1.18;
        defaultDist = 1.08;
        defaultEndDist = 1.18;
        break;
    }

    const startAzDeg = step.azimuthDeg ?? defaultAzDeg;
    const endAzDeg =
      step.endAzimuthDeg ??
      (step.preset === 'orbit' || step.preset === 'orbit-360'
        ? startAzDeg + (step.orbitSweepDeg ?? defaultSweepDeg)
        : defaultEndAzDeg ?? startAzDeg);

    const startElev = step.elevationM ?? defaultElev;
    const endElev = step.endElevationM ?? defaultEndElev ?? startElev;
    const startDist = step.distanceFactor ?? defaultDist;
    const endDist = step.endDistanceFactor ?? defaultEndDist ?? startDist;

    const startFov = step.fovDeg ?? defaultFovDeg;
    const endFov = step.endFovDeg ?? step.fovDeg ?? defaultEndFovDeg ?? startFov;
    const startRoll = step.rollDeg ?? 0;
    const endRoll = step.endRollDeg ?? step.rollDeg ?? 0;

    const isMacro =
      step.preset === 'macro-texture' ||
      step.preset === 'bevel-glint' ||
      step.preset === 'close-up' ||
      startDist < 0.7 ||
      endDist < 0.7;
    const minRadiusClamp = isMacro ? 0.25 : 0.75;

    const startAnchor =
      step.anchorId !== undefined ? this.anchorsMap.get(step.anchorId) : undefined;
    const endAnchor =
      step.endAnchorId !== undefined ? this.anchorsMap.get(step.endAnchorId) : undefined;

    const start: CameraOrbitPose = startAnchor
      ? {
          lookX: startAnchor.lookX,
          lookY: startAnchor.lookY,
          lookZ: startAnchor.lookZ,
          azimuthRad: THREE.MathUtils.degToRad(startAnchor.azimuthDeg),
          radiusM: Math.max(0.22, startAnchor.radiusM),
          heightOffsetM: startAnchor.elevationM,
          fovDeg: step.fovDeg ?? startAnchor.fovDeg,
          rollDeg: step.rollDeg ?? startAnchor.rollDeg ?? 0,
        }
      : {
          lookX: startBounds.cx,
          lookY: startBounds.cy,
          lookZ: startBounds.cz,
          azimuthRad: THREE.MathUtils.degToRad(startAzDeg),
          radiusM: Math.max(minRadiusClamp, startBounds.span * 1.12 * startDist),
          heightOffsetM: startElev,
          fovDeg: startFov,
          rollDeg: startRoll,
        };

    let end: CameraOrbitPose;
    if (endAnchor) {
      const rawEndAzRad = THREE.MathUtils.degToRad(endAnchor.azimuthDeg);
      const shortestDelta = Math.atan2(
        Math.sin(rawEndAzRad - start.azimuthRad),
        Math.cos(rawEndAzRad - start.azimuthRad),
      );
      end = {
        lookX: endAnchor.lookX,
        lookY: endAnchor.lookY,
        lookZ: endAnchor.lookZ,
        azimuthRad: start.azimuthRad + shortestDelta,
        radiusM: Math.max(0.22, endAnchor.radiusM),
        heightOffsetM: endAnchor.elevationM,
        fovDeg: step.endFovDeg ?? endAnchor.fovDeg,
        rollDeg: step.endRollDeg ?? endAnchor.rollDeg ?? 0,
      };
    } else if (startAnchor) {
      const sweepFromAnchorDeg =
        step.endAzimuthDeg !== undefined
          ? step.endAzimuthDeg - startAnchor.azimuthDeg
          : step.preset === 'orbit' || step.preset === 'orbit-360'
            ? step.orbitSweepDeg ?? defaultSweepDeg
            : 0;
      const anchorDistRatio =
        step.endDistanceFactor !== undefined
          ? step.endDistanceFactor / Math.max(0.2, step.distanceFactor ?? 1)
          : 1;
      end = {
        lookX: startAnchor.lookX,
        lookY: startAnchor.lookY,
        lookZ: startAnchor.lookZ,
        azimuthRad: start.azimuthRad + THREE.MathUtils.degToRad(sweepFromAnchorDeg),
        radiusM: Math.max(0.22, start.radiusM * anchorDistRatio),
        heightOffsetM: step.endElevationM ?? start.heightOffsetM,
        fovDeg: step.endFovDeg ?? start.fovDeg,
        rollDeg: step.endRollDeg ?? start.rollDeg ?? 0,
      };
    } else {
      end = {
        lookX: endBounds.cx,
        lookY: endBounds.cy,
        lookZ: endBounds.cz,
        azimuthRad: THREE.MathUtils.degToRad(endAzDeg),
        radiusM: Math.max(minRadiusClamp, endBounds.span * 1.12 * endDist),
        heightOffsetM: endElev,
        fovDeg: endFov,
        rollDeg: endRoll,
      };
    }

    return {
      start,
      end,
      sweepRad: THREE.MathUtils.degToRad(step.orbitSweepDeg ?? defaultSweepDeg),
      oscillateCycles: Math.max(0.5, step.oscillateCycles ?? 1),
      handheld: clamp01(step.handheld ?? 0),
    };
  }

  private createStepRunner(step: ScenarioStep): StepRunner {
    switch (step.type) {
      case 'cue':
        return this.makeCueRunner(step);
      case 'sfx':
        return this.makeSfxRunner(step);
      case 'camera':
        return this.makeCameraRunner(step);
      case 'visibility':
        return this.makeVisibilityRunner(step);
      case 'assemble':
        return this.makeAssembleRunner(step);
      case 'facades-motion':
        return this.makeFacadesMotionRunner(step);
      case 'set-material':
        return this.makeSetMaterialRunner(step);
      case 'set-facade-profile':
        return this.makeSetFacadeProfileRunner(step);
      case 'set-render-mode':
        return this.makeSetRenderModeRunner(step);
      case 'set-lighting':
        return this.makeSetLightingRunner(step);
      case 'explode':
        return this.makeExplodeRunner(step);
      case 'decor':
        return this.makeDecorRunner(step);
      case 'transition':
        return this.makeTransitionRunner(step);
      case 'fade':
        return this.makeFadeRunner(step);
      case 'wait':
        return this.makeWaitRunner(step);
      case 'parallel':
        return this.makeParallelRunner(step.steps);
    }
  }

  private makeCueRunner(step: ScenarioCueStep): StepRunner {
    let elapsed = 0;
    let speechIdle = !step.waitForSpeech;
    const duration = step.durationMs ?? 450;
    return {
      onEnter: () => {
        const title = step.title ?? 'Комментарий';
        const detailed = step.phrase;
        const concise = step.concisePhrase ?? step.phrase;
        this.callbacks.onCue(
          title,
          detailed,
          concise,
          step.category ?? 'module',
          step.speak ?? true,
        );
        if (step.waitForSpeech) {
          this.callbacks.onWaitForSpeechIdle(9500).then(() => {
            speechIdle = true;
          });
        }
      },
      tick: (dt) => {
        elapsed += dt;
        return elapsed < duration || !speechIdle;
      },
    };
  }

  private makeSfxRunner(step: ScenarioSfxStep): StepRunner {
    let elapsed = 0;
    const count = Math.max(1, step.count ?? 1);
    const stagger = Math.max(20, step.staggerMs ?? 140);
    const duration = step.durationMs ?? (count > 1 ? count * stagger + 140 : 200);
    let nextHitIdx = 0;
    const variantBase = step.variant ?? 0;

    return {
      onEnter: () => {
        this.callbacks.onSfx(step.sound, variantBase);
        nextHitIdx = 1;
      },
      tick: (dt) => {
        elapsed += dt;
        while (nextHitIdx < count && elapsed >= nextHitIdx * stagger) {
          this.callbacks.onSfx(step.sound, variantBase + nextHitIdx);
          nextHitIdx += 1;
        }
        return elapsed < duration;
      },
    };
  }

  private makeCameraRunner(step: ScenarioCameraStep): StepRunner {
    const defaultDur =
      step.preset === 'orbit-360'
        ? 7800
        : step.preset === 'glide' || step.preset === 'crane' || step.preset === 'dolly'
          ? 3400
          : step.preset === 'orbit' ||
              step.preset === 'pendulum' ||
              step.preset === 'window-breeze' ||
              step.preset === 'bevel-glint'
            ? 3200
            : step.preset === 'macro-texture'
              ? 2800
              : 1300;
    const duration = Math.max(150, step.durationMs ?? defaultDur);

    const applyEasing = (t: number): number => {
      switch (step.easing) {
        case 'linear':
          return t;
        case 'ease-out':
          return easeOutCubic(t);
        case 'ease-in':
          return t * t * t;
        default:
          return easeInOutCubic(t);
      }
    };

    const createTrajectoryTrack = (): StepRunner => {
      let elapsed = 0;
      let endpoints: ReturnType<JsonScenarioDirector['computeCameraEndpoints']> | null = null;
      const isContinuous =
        step.preset === 'orbit' ||
        step.preset === 'orbit-360' ||
        step.preset === 'pendulum' ||
        step.preset === 'glide' ||
        step.preset === 'dolly' ||
        step.preset === 'crane' ||
        step.preset === 'macro-texture' ||
        step.preset === 'bevel-glint' ||
        step.preset === 'window-breeze' ||
        step.endAzimuthDeg !== undefined ||
        step.endElevationM !== undefined ||
        step.endDistanceFactor !== undefined ||
        step.endTarget !== undefined ||
        step.fovDeg !== undefined ||
        step.endFovDeg !== undefined ||
        step.rollDeg !== undefined ||
        step.endRollDeg !== undefined ||
        step.anchorId !== undefined ||
        step.endAnchorId !== undefined ||
        (step.handheld ?? 0) > 0;

      return {
        onEnter: () => {
          endpoints = this.computeCameraEndpoints(step);
          this.callbacks.onCameraTarget({
            ...endpoints.start,
            damping: 5.4,
          });
        },
        tick: (dt) => {
          elapsed += dt;
          if (endpoints && isContinuous) {
            const rawT = clamp01(elapsed / duration);
            const u = applyEasing(rawT);
            const { start, end, sweepRad, oscillateCycles, handheld } = endpoints;
            const azBase =
              step.preset === 'pendulum'
                ? start.azimuthRad + Math.sin(rawT * Math.PI * 2 * oscillateCycles) * (sweepRad * 0.5)
                : THREE.MathUtils.lerp(start.azimuthRad, end.azimuthRad, u);

            const tSec = elapsed * 0.001;
            const driftAz = handheld > 0 ? Math.sin(tSec * 1.65) * 0.014 * handheld : 0;
            const driftY = handheld > 0 ? Math.cos(tSec * 2.15) * 0.014 * handheld : 0;
            const driftRoll = handheld > 0 ? Math.sin(tSec * 1.25) * 0.7 * handheld : 0;

            this.callbacks.onCameraTarget({
              lookX: THREE.MathUtils.lerp(start.lookX, end.lookX, u),
              lookY: THREE.MathUtils.lerp(start.lookY, end.lookY, u) + driftY,
              lookZ: THREE.MathUtils.lerp(start.lookZ, end.lookZ, u),
              azimuthRad: azBase + driftAz,
              radiusM: THREE.MathUtils.lerp(start.radiusM, end.radiusM, u),
              heightOffsetM: THREE.MathUtils.lerp(start.heightOffsetM, end.heightOffsetM, u),
              fovDeg: THREE.MathUtils.lerp(start.fovDeg ?? 42, end.fovDeg ?? 42, u),
              rollDeg: THREE.MathUtils.lerp(start.rollDeg ?? 0, end.rollDeg ?? 0, u) + driftRoll,
              damping: elapsed > 260 ? 15 : 6.4,
            });
          }
          return elapsed < duration;
        },
      };
    };

    if (step.blocking === false) {
      return {
        onEnter: () => {
          const track = createTrajectoryTrack();
          this.activeBgCameraTrack = track;
          track.onEnter();
        },
        tick: () => false,
      };
    }

    const blockingTrack = createTrajectoryTrack();
    return {
      onEnter: () => {
        this.activeBgCameraTrack = null;
        blockingTrack.onEnter();
      },
      tick: (dt) => blockingTrack.tick(dt),
    };
  }

  private makeVisibilityRunner(step: ScenarioVisibilityStep): StepRunner {
    let elapsed = 0;
    let targets: ModuleRuntimeEntry[] = [];
    let appliedCount = 0;
    const stagger = Math.max(0, step.staggerMs ?? 0);
    const duration = Math.max(60, step.durationMs ?? 200);

    const applyEntry = (entry: ModuleRuntimeEntry) => {
      if (!step.stages || step.stages.length === 0) {
        entry.moduleVisible = step.visible;
        for (const sg of ALL_STAGE_GROUPS) {
          entry.stageVisible[sg] = step.visible;
        }
      } else {
        if (step.visible) entry.moduleVisible = true;
        for (const sg of step.stages) {
          entry.stageVisible[sg] = step.visible;
        }
      }
      this.applyEntryVisibility(entry);
    };

    return {
      onEnter: () => {
        targets = this.resolveTargetEntries(step.target);
        if (stagger <= 0) {
          targets.forEach(applyEntry);
          appliedCount = targets.length;
        }
      },
      tick: (dt) => {
        elapsed += dt;
        if (stagger > 0) {
          while (appliedCount < targets.length && elapsed >= appliedCount * stagger) {
            applyEntry(targets[appliedCount]);
            appliedCount += 1;
          }
        }
        return elapsed < duration;
      },
    };
  }

  private makeAssembleRunner(step: ScenarioAssembleStep): StepRunner {
    let targets: ModuleRuntimeEntry[] = [];
    const allowedStages = new Set<ScenarioPartStageGroup>(
      step.stages && step.stages.length > 0 ? step.stages : ALL_STAGE_GROUPS,
    );
    const mode = step.mode ?? 'part-by-part';
    const withFasteners = step.withFasteners ?? true;
    const withWallRail = step.withWallRail ?? false;
    const withPlinth = step.withPlinth ?? false;

    const uid = ++this.uidCounter;
    const fired = new Set<string>();
    const once = (key: string, fn: () => void) => {
      if (fired.has(key)) return;
      fired.add(key);
      fn();
    };

    if (mode === 'instant') {
      let elapsed = 0;
      const duration = Math.max(200, step.stepDurationMs ?? 350);
      return {
        onEnter: () => {
          targets = this.resolveTargetEntries(step.target);
          targets.forEach((entry, idx) => {
            entry.moduleVisible = true;
            for (const sg of allowedStages) entry.stageVisible[sg] = true;
            this.applyEntryVisibility(entry);
            entry.group.position.set(
              entry.mod.x * MM_TO_M,
              entry.mod.y * MM_TO_M,
              entry.mod.z * MM_TO_M,
            );
            entry.group.rotation.set(0, THREE.MathUtils.degToRad(entry.mod.rotationY), 0);
            if (idx === 0) this.callbacks.onSfx('module-install', 0);
          });
        },
        tick: (dt) => {
          elapsed += dt;
          return targets.length > 0 && elapsed < duration;
        },
      };
    }

    if (mode === 'tier-cascade') {
      let elapsed = 0;
      const baseDur = Math.max(400, step.stepDurationMs ?? 2000);
      const stagger = Math.max(60, step.staggerMs ?? 180);
      let plinthExtraMs = withPlinth ? 1050 : 0;
      let totalDur = baseDur;
      let plinthSpan: { minX: number; maxX: number; cz: number; d: number } | null = null;
      const cascadeItems: Array<{
        entry: ModuleRuntimeEntry;
        p: AssemblyPartRecord;
        sg: ScenarioPartStageGroup;
        idx: number;
      }> = [];

      return {
        onEnter: () => {
          targets = this.resolveTargetEntries(step.target);
          if (targets.length === 0) return;

          for (const e of targets) {
            e.moduleVisible = true;
            e.group.visible = true;
            e.group.position.set(e.mod.x * MM_TO_M, e.mod.y * MM_TO_M, e.mod.z * MM_TO_M);
            e.group.rotation.set(0, THREE.MathUtils.degToRad(e.mod.rotationY), 0);
            for (const p of e.parts) {
              const sg = mapStageToGroup(p.stage, p.obj);
              if (allowedStages.has(sg)) {
                e.stageVisible[sg] = true;
                p.obj.visible = false;
                cascadeItems.push({ entry: e, p, sg, idx: cascadeItems.length });
              }
            }
          }

          const plinthMods = withPlinth
            ? this.entries.filter((e) => e.mod.hasPlinth && e.mod.y < 100 && e.moduleVisible)
            : [];
          if (plinthMods.length > 0) {
            let minX = Infinity;
            let maxX = -Infinity;
            let sumZ = 0;
            let maxD = 0.6;
            for (const pm of plinthMods) {
              minX = Math.min(minX, (pm.mod.x - pm.mod.w * 0.5) * MM_TO_M);
              maxX = Math.max(maxX, (pm.mod.x + pm.mod.w * 0.5) * MM_TO_M);
              sumZ += pm.mod.z * MM_TO_M;
              maxD = Math.max(maxD, pm.mod.d * MM_TO_M);
            }
            plinthSpan = {
              minX,
              maxX,
              cz: sumZ / plinthMods.length,
              d: maxD,
            };
          } else {
            plinthExtraMs = 0;
          }

          totalDur = baseDur + Math.max(0, cascadeItems.length - 1) * Math.min(stagger, 140) + plinthExtraMs;
        },
        tick: (dt) => {
          if (targets.length === 0) return false;
          elapsed += dt;
          const mainWindow = Math.max(400, totalDur - plinthExtraMs);
          const n = Math.max(1, cascadeItems.length);
          const uAll = clamp01(elapsed / mainWindow);

          for (const item of cascadeItems) {
            const start = (item.idx / n) * 0.68;
            const u = clamp01((uAll - start) / 0.32);
            if (u <= 0) {
              item.p.obj.visible = false;
              continue;
            }
            item.p.obj.visible = item.p.restVis;
            const e = easeOutCubic(u);
            if (item.sg === 'countertop') {
              item.p.obj.position.set(
                item.p.restPos.x,
                item.p.restPos.y + (1 - e) * 0.42,
                item.p.restPos.z,
              );
              if (u > 0.4) {
                once(`cas_${uid}_${item.idx}`, () => this.callbacks.onSfx('carcass-lock', item.idx));
              }
            } else if (item.sg === 'interior') {
              item.p.obj.position.set(
                item.p.restPos.x,
                item.p.restPos.y + (1 - e) * 0.015,
                item.p.restPos.z + (1 - e) * 0.44,
              );
              if (u > 0.15) {
                once(`cas_${uid}_${item.idx}`, () => this.callbacks.onSfx('shelf-slide', item.idx));
              }
            } else if (item.sg === 'facade' || item.sg === 'handles') {
              item.p.obj.position.set(
                item.p.restPos.x,
                item.p.restPos.y,
                item.p.restPos.z + (1 - e) * 0.42,
              );
              if (u > 0.45) {
                once(`cas_${uid}_${item.idx}`, () =>
                  this.callbacks.onSfx('facade-hinge', item.idx),
                );
              }
            } else {
              item.p.obj.position.set(
                item.p.restPos.x,
                item.p.restPos.y + (1 - e) * 0.25,
                item.p.restPos.z,
              );
            }
          }

          if (plinthSpan && elapsed >= mainWindow) {
            const pu = easeOutCubic(clamp01((elapsed - mainWindow) / plinthExtraMs));
            const pw = Math.max(0.5, plinthSpan.maxX - plinthSpan.minX - 0.01);
            const pcx = (plinthSpan.minX + plinthSpan.maxX) * 0.5;
            this.sharedPlinthMesh.visible = true;
            this.sharedPlinthMesh.scale.set(pw, 1, 1);
            this.sharedPlinthMesh.position.set(
              pcx,
              0.05,
              plinthSpan.cz + plinthSpan.d * 0.5 - 0.08 + (1 - pu) * 0.52,
            );
            if (pu > 0.7) {
              once(`plinth_${uid}`, () => this.callbacks.onSfx('carcass-lock', 2));
            }
          }

          if (elapsed >= totalDur) {
            for (const item of cascadeItems) {
              item.p.obj.position.copy(item.p.restPos);
              item.p.obj.scale.copy(item.p.restScale);
              item.p.obj.visible = item.p.restVis;
            }
            return false;
          }
          return true;
        },
      };
    }

    // Mode 'part-by-part'
    let elapsed = 0;
    const perModMs = Math.max(700, step.stepDurationMs ?? 3300);
    let railInfo: { minX: number; maxX: number; y: number; z: number } | null = null;
    let railDurMs = 0;
    let plinthDurMs = 0;
    let plinthSpan: { minX: number; maxX: number; cz: number; d: number } | null = null;
    let activeModIdx = -1;

    const finalizeModuleEntry = (entry: ModuleRuntimeEntry) => {
      entry.moduleVisible = true;
      for (const sg of allowedStages) entry.stageVisible[sg] = true;
      for (const p of entry.parts) {
        p.obj.position.copy(p.restPos);
        p.obj.scale.copy(p.restScale);
      }
      entry.group.position.set(
        entry.mod.x * MM_TO_M,
        entry.mod.y * MM_TO_M,
        entry.mod.z * MM_TO_M,
      );
      entry.group.rotation.set(0, THREE.MathUtils.degToRad(entry.mod.rotationY), 0);
      this.applyEntryVisibility(entry);
    };

    return {
      onEnter: () => {
        targets = this.resolveTargetEntries(step.target);
        if (targets.length === 0) return;

        // Check wall rail if enabled and upper modules present
        const uppers = targets.filter((t) => t.tier === 'upper');
        if (withWallRail && uppers.length > 0) {
          let minX = Infinity;
          let maxX = -Infinity;
          let sumY = 0;
          let minZ = Infinity;
          for (const ue of uppers) {
            minX = Math.min(minX, (ue.mod.x - ue.mod.w * 0.5) * MM_TO_M);
            maxX = Math.max(maxX, (ue.mod.x + ue.mod.w * 0.5) * MM_TO_M);
            sumY += (ue.mod.y + ue.mod.h - 65) * MM_TO_M;
            minZ = Math.min(minZ, (ue.mod.z - ue.mod.d * 0.5) * MM_TO_M);
          }
          railInfo = {
            minX: minX + 0.03,
            maxX: maxX - 0.03,
            y: sumY / uppers.length,
            z: minZ + 0.005,
          };
          railDurMs = 1250;
          this.callbacks.onCameraTarget({
            lookX: (railInfo.minX + railInfo.maxX) * 0.5,
            lookY: railInfo.y,
            lookZ: railInfo.z,
            azimuthRad: 0.25,
            radiusM: Math.max(1.85, (railInfo.maxX - railInfo.minX) * 0.95),
            heightOffsetM: 0.25,
          });
        }

        if (withPlinth) {
          const plinthMods = targets.filter((e) => e.mod.hasPlinth && e.mod.y < 100);
          if (plinthMods.length > 0) {
            let minX = Infinity;
            let maxX = -Infinity;
            let sumZ = 0;
            let maxD = 0.6;
            for (const pm of plinthMods) {
              minX = Math.min(minX, (pm.mod.x - pm.mod.w * 0.5) * MM_TO_M);
              maxX = Math.max(maxX, (pm.mod.x + pm.mod.w * 0.5) * MM_TO_M);
              sumZ += pm.mod.z * MM_TO_M;
              maxD = Math.max(maxD, pm.mod.d * MM_TO_M);
            }
            plinthSpan = { minX, maxX, cz: sumZ / plinthMods.length, d: maxD };
            plinthDurMs = 1050;
          }
        }
      },
      tick: (dt) => {
        if (targets.length === 0) return false;
        elapsed += dt;

        // 1. Optional Wall Rail Phase
        if (railInfo && elapsed < railDurMs) {
          const t = clamp01(elapsed / railDurMs);
          const len = Math.max(0.4, railInfo.maxX - railInfo.minX);
          const cx = (railInfo.minX + railInfo.maxX) * 0.5;
          const u = easeOutCubic(clamp01(t / 0.45));
          this.wallRailGroup.visible = true;
          this.wallRailGroup.position.set(cx, railInfo.y, railInfo.z + (1 - u) * 0.25);
          this.wallRailBar.scale.set(len * Math.max(0.1, u), 1, 1);
          if (u > 0.15) once(`rail_${uid}`, () => this.callbacks.onSfx('wall-rail', 0));
          const scCount = this.railScrews.length;
          for (let i = 0; i < scCount; i++) {
            const sc = this.railScrews[i];
            const st = 0.42 + (i / scCount) * 0.44;
            if (t < st) sc.visible = false;
            else {
              const su = clamp01((t - st) / 0.14);
              sc.visible = true;
              const sx = THREE.MathUtils.lerp(-len * 0.45, len * 0.45, i / Math.max(1, scCount - 1));
              sc.position.set(sx, 0, (1 - su) * 0.08 - 0.004);
              sc.rotation.z = su * Math.PI * 8;
              if (su > 0.1) once(`rail_sc_${uid}_${i}`, () => this.callbacks.onSfx('euro-screw', i));
            }
          }
          return true;
        }

        // 2. Per-Module Assembly Window
        const modsWindow = targets.length * perModMs;
        const modElapsed = elapsed - railDurMs;
        if (modElapsed < modsWindow) {
          const modIdx = Math.min(targets.length - 1, Math.floor(modElapsed / perModMs));
          const localT = clamp01((modElapsed - modIdx * perModMs) / perModMs);
          const entry = targets[modIdx];

          if (modIdx !== activeModIdx) {
            if (activeModIdx >= 0 && targets[activeModIdx]) {
              finalizeModuleEntry(targets[activeModIdx]);
            }
            activeModIdx = modIdx;
            entry.moduleVisible = true;
            entry.group.visible = true;
            this.stageDisc.visible = true;
            this.stageRing.visible = true;
            const sc = Math.max(0.75, Math.max(entry.mod.w, entry.mod.d) * MM_TO_M * 1.15);
            this.stageDisc.scale.set(sc, 1, sc);
            this.stageRing.scale.set(sc, 1, sc);
            this.callbacks.onCameraTarget({
              lookX: this.stageXM,
              lookY: entry.mod.h * 0.5 * MM_TO_M,
              lookZ: this.stageZM,
              azimuthRad: -0.45,
              radiusM: Math.max(1.5, entry.mod.h * MM_TO_M * 1.32),
              heightOffsetM: 0.62,
            });
          }

          const { mod, group, parts, bolts } = entry;
          const tMm = mod.thickness || 16;
          const stageY = entry.isWallHung ? 0.35 : 0;
          const fx = mod.x * MM_TO_M;
          const fy = mod.y * MM_TO_M;
          const fz = mod.z * MM_TO_M;

          if (localT < 0.82) {
            group.position.set(this.stageXM, stageY, this.stageZM);
            group.rotation.set(0, 0, 0);
          } else {
            const dt = easeInOutCubic((localT - 0.82) / 0.18);
            const arcY = Math.sin(dt * Math.PI) * 0.08;
            group.position.set(
              THREE.MathUtils.lerp(this.stageXM, fx, dt),
              THREE.MathUtils.lerp(stageY, fy, dt) + arcY,
              THREE.MathUtils.lerp(this.stageZM, fz, dt),
            );
            group.rotation.set(
              0,
              THREE.MathUtils.degToRad(THREE.MathUtils.lerp(0, mod.rotationY, dt)),
              0,
            );
            if (localT >= 0.93) {
              once(`dock_${uid}_${mod.id}`, () => this.callbacks.onSfx('module-install', modIdx));
            }
          }

          const hoverX = entry.hasLeftAndRight ? 0.13 : 0;
          const joinT = localT >= 0.39 ? clamp01((localT - 0.39) / 0.13) : 0;
          const curHoverX = hoverX * (1 - easeInOutCubic(joinT));

          for (const p of parts) {
            const st = p.stage;
            const sg = mapStageToGroup(st, p.obj);
            if (!allowedStages.has(sg)) {
              p.obj.visible = Boolean(entry.stageVisible[sg]) && p.restVis;
              continue;
            }
            if (st === 'bottom') {
              const u = clamp01(localT / 0.12);
              p.obj.visible = p.restVis;
              const e = easeOutCubic(u);
              p.obj.position.set(
                p.restPos.x,
                p.restPos.y + (1 - e) * 0.05,
                p.restPos.z + (1 - e) * 0.85,
              );
              if (u > 0.12) once(`sb_${uid}_${mod.id}`, () => this.callbacks.onSfx('part-slide', 0));
            } else if (st === 'side-left') {
              const u = clamp01((localT - 0.06) / 0.14);
              p.obj.visible = p.restVis && localT >= 0.05;
              const e = easeOutCubic(u);
              p.obj.position.set(
                p.restPos.x - curHoverX - (1 - e) * 0.65,
                p.restPos.y,
                p.restPos.z,
              );
              if (u > 0.12) once(`sl_${uid}_${mod.id}`, () => this.callbacks.onSfx('part-slide', 1));
            } else if (st === 'side-right') {
              const u = clamp01((localT - 0.1) / 0.14);
              p.obj.visible = p.restVis && localT >= 0.09;
              const e = easeOutCubic(u);
              p.obj.position.set(
                p.restPos.x + curHoverX + (1 - e) * 0.65,
                p.restPos.y,
                p.restPos.z,
              );
              if (u > 0.12) once(`sr_${uid}_${mod.id}`, () => this.callbacks.onSfx('part-slide', 2));
            } else if (st === 'roof') {
              const u = clamp01((localT - 0.14) / 0.12);
              p.obj.visible = p.restVis && localT >= 0.13;
              const e = easeOutCubic(u);
              p.obj.position.set(p.restPos.x, p.restPos.y + (1 - e) * 0.42, p.restPos.z);
              if (u > 0.12) once(`st_${uid}_${mod.id}`, () => this.callbacks.onSfx('part-slide', 3));
            } else if (st === 'back') {
              const u = clamp01((localT - 0.41) / 0.11);
              p.obj.visible = p.restVis && localT >= 0.4;
              const e = easeOutCubic(u);
              p.obj.position.set(p.restPos.x, p.restPos.y, p.restPos.z - (1 - e) * 0.52);
            } else if (p.obj.userData.isLeg) {
              if (localT < 0.68) {
                p.obj.visible = false;
              } else {
                const u = clamp01((localT - 0.68) / 0.13);
                p.obj.visible = true;
                const e = easeOutCubic(u);
                p.obj.position.set(p.restPos.x, p.restPos.y - (1 - e) * 0.15, p.restPos.z);
                p.obj.rotation.set(0, e * Math.PI * 3, 0);
                if (u > 0.25) {
                  once(`leg_${uid}_${mod.id}_${p.subIdx}`, () =>
                    this.callbacks.onSfx('leg-attach', p.subIdx),
                  );
                }
              }
            } else if (st === 'interior') {
              const u = clamp01((localT - 0.58) / 0.15);
              p.obj.visible = p.restVis && localT >= 0.58;
              const e = easeOutCubic(u);
              p.obj.position.set(p.restPos.x, p.restPos.y, p.restPos.z + (1 - e) * 0.36);
              if (u > 0.2) once(`sh_${uid}_${mod.id}`, () => this.callbacks.onSfx('shelf-slide', p.subIdx));
            } else if (st === 'facade' || st === 'countertop' || st === 'plinth') {
              const u = clamp01((localT - 0.68) / 0.16);
              p.obj.visible = p.restVis && localT >= 0.68;
              const e = easeOutCubic(u);
              p.obj.position.set(
                p.restPos.x,
                p.restPos.y + (st === 'countertop' ? (1 - e) * 0.24 : 0),
                p.restPos.z + (st === 'countertop' ? 0 : (1 - e) * 0.36),
              );
              if (u > 0.3 && st === 'facade') {
                once(`fac_${uid}_${mod.id}`, () => this.callbacks.onSfx('facade-hinge', modIdx));
              }
            }
          }

          if (localT >= 0.49) {
            once(`lock_${uid}_${mod.id}`, () => this.callbacks.onSfx('carcass-lock', 0));
          }

          for (const b of this.boltGroups) b.visible = false;
          for (const d of this.dowelMeshes) d.visible = false;
          for (const h of this.hangerGroups) h.visible = false;

          if (withFasteners && entry.hasLeftAndRight) {
            if (localT >= 0.24 && localT < 0.48) {
              const du = easeOutCubic(clamp01((localT - 0.24) / 0.14));
              bolts.forEach((slot, bIdx) => {
                const dm = this.dowelMeshes[bIdx];
                if (!dm) return;
                const dir = slot.side === 'left' ? 1 : -1;
                const innerEndX = this.stageXM + slot.x + dir * tMm * MM_TO_M;
                dm.visible = true;
                dm.position.set(
                  innerEndX - dir * ((1 - du) * 0.048 + 0.008),
                  stageY + slot.y,
                  this.stageZM + slot.z,
                );
                if (du > 0.2) {
                  once(`dw_${uid}_${mod.id}_${bIdx}`, () =>
                    this.callbacks.onSfx('dowel-insert', bIdx),
                  );
                }
              });
            }
            if (localT >= 0.52 && localT < 0.72) {
              const su = clamp01((localT - 0.52) / 0.15);
              const se = easeOutCubic(su);
              bolts.forEach((slot, bIdx) => {
                const bg = this.boltGroups[bIdx];
                if (!bg) return;
                const dir = slot.side === 'left' ? 1 : -1;
                bg.visible = true;
                bg.position.set(
                  this.stageXM + slot.x - dir * ((1 - se) * 0.095 + 0.002),
                  stageY + slot.y,
                  this.stageZM + slot.z,
                );
                bg.rotation.set(su * Math.PI * 10, slot.side === 'left' ? 0 : Math.PI, 0);
              });
              if (su > 0.1) once(`es1_${uid}_${mod.id}`, () => this.callbacks.onSfx('euro-screw', 0));
              if (su > 0.48) once(`es2_${uid}_${mod.id}`, () => this.callbacks.onSfx('euro-screw', 2));
            }
          }

          if (entry.isWallHung && localT >= 0.68 && localT < 0.84) {
            const hu = easeOutCubic(clamp01((localT - 0.68) / 0.13));
            const hw = (mod.w * 0.5 - tMm - 18) * MM_TO_M;
            const hy = stageY + (mod.h - tMm - 32) * MM_TO_M;
            const hz = this.stageZM - (mod.d * 0.5 - 32) * MM_TO_M;
            this.hangerGroups[0].visible = true;
            this.hangerGroups[0].position.set(this.stageXM - hw, hy, hz + (1 - hu) * 0.14);
            this.hangerGroups[1].visible = true;
            this.hangerGroups[1].position.set(this.stageXM + hw, hy, hz + (1 - hu) * 0.14);
          }

          return true;
        }

        // Finalize last module
        if (activeModIdx >= 0 && targets[activeModIdx]) {
          finalizeModuleEntry(targets[activeModIdx]);
          activeModIdx = -1;
        }
        this.hideHardwareOverlays();

        // 3. Optional Shared Plinth Phase
        if (plinthSpan && modElapsed < modsWindow + plinthDurMs) {
          const pu = easeOutCubic(clamp01((modElapsed - modsWindow) / plinthDurMs));
          const pw = Math.max(0.5, plinthSpan.maxX - plinthSpan.minX - 0.01);
          const pcx = (plinthSpan.minX + plinthSpan.maxX) * 0.5;
          this.sharedPlinthMesh.visible = true;
          this.sharedPlinthMesh.scale.set(pw, 1, 1);
          this.sharedPlinthMesh.position.set(
            pcx,
            0.05,
            plinthSpan.cz + plinthSpan.d * 0.5 - 0.08 + (1 - pu) * 0.52,
          );
          if (pu > 0.7) once(`pl_end_${uid}`, () => this.callbacks.onSfx('carcass-lock', 2));
          return true;
        }

        return false;
      },
    };
  }

  private makeFacadesMotionRunner(step: ScenarioFacadesMotionStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(300, step.durationMs ?? (step.action === 'wave' ? 3200 : 1400));
    const maxAngle = step.angleDeg ?? 64;
    const pullM = (step.drawerPullMm ?? 270) * MM_TO_M;
    const uid = ++this.uidCounter;
    const fired = new Set<string>();
    const once = (key: string, fn: () => void) => {
      if (fired.has(key)) return;
      fired.add(key);
      fn();
    };
    let slots: FacadeRuntimeSlot[] = [];

    const applySlotOpenFactor = (slot: FacadeRuntimeSlot, factor: number) => {
      if (slot.kind === 'door') {
        const ang =
          THREE.MathUtils.degToRad(slot.hingeSide === 'left' ? -maxAngle : maxAngle) * factor;
        for (const mp of slot.meshes) {
          mp.obj.visible = mp.restVis;
          rotateAroundHingeY(mp.obj, mp.restPos, slot.hingeXM, slot.hingeZM, ang);
        }
        for (const hp of slot.handles) {
          hp.obj.visible = hp.restVis;
          rotateAroundHingeY(hp.obj, hp.restPos, slot.hingeXM, slot.hingeZM, ang);
        }
      } else if (slot.kind === 'drawer') {
        const curPull = factor * pullM;
        for (const mp of slot.meshes) {
          mp.obj.visible = mp.restVis;
          mp.obj.position.set(mp.restPos.x, mp.restPos.y, mp.restPos.z + curPull);
        }
        for (const hp of slot.handles) {
          hp.obj.visible = hp.restVis;
          hp.obj.position.set(hp.restPos.x, hp.restPos.y, hp.restPos.z + curPull);
        }
        if (slot.drawerBoxMesh) {
          slot.drawerBoxMesh.visible = factor > 0.02;
          const rz = (slot.drawerBoxMesh.userData.restZ as number) ?? 0;
          slot.drawerBoxMesh.position.z = rz + curPull;
        }
      }
    };

    return {
      onEnter: () => {
        const targetEntries = new Set(this.resolveTargetEntries(step.target));
        slots = this.facadeSlots
          .filter((s) => targetEntries.has(s.modEntry) && s.kind !== 'sliding')
          .sort((a, b) => a.sortX - b.sortX);
      },
      tick: (dt) => {
        if (slots.length === 0) return false;
        elapsed += dt;
        const t = clamp01(elapsed / duration);
        const n = slots.length;

        slots.forEach((slot, idx) => {
          let openFactor = 0;
          if (step.action === 'wave') {
            const openStart = (idx / n) * 0.34;
            const closeStart = 0.54 + ((n - 1 - idx) / n) * 0.34;
            if (t >= openStart && t < 0.52) {
              openFactor = easeOutCubic(clamp01((t - openStart) / 0.18));
              if (openFactor > 0.12) {
                once(`fo_${uid}_${idx}`, () => this.callbacks.onSfx('door-open', idx));
              }
            } else if (t >= 0.52 && t < closeStart) {
              openFactor = 1;
            } else if (t >= closeStart) {
              const cu = easeInOutCubic(clamp01((t - closeStart) / 0.16));
              openFactor = 1 - cu;
              if (cu > 0.7) {
                once(`fc_${uid}_${idx}`, () => this.callbacks.onSfx('door-close', idx));
              }
            }
          } else if (step.action === 'open') {
            const start = (idx / n) * 0.45;
            openFactor = easeOutCubic(clamp01((t - start) / 0.55));
            if (openFactor > 0.12) {
              once(`fo_${uid}_${idx}`, () => this.callbacks.onSfx('door-open', idx));
            }
          } else {
            const start = ((n - 1 - idx) / n) * 0.45;
            const cu = easeInOutCubic(clamp01((t - start) / 0.55));
            openFactor = 1 - cu;
            if (cu > 0.7) {
              once(`fc_${uid}_${idx}`, () => this.callbacks.onSfx('door-close', idx));
            }
          }
          applySlotOpenFactor(slot, openFactor);
        });

        if (elapsed >= duration) {
          if (step.action === 'wave' || step.action === 'close') {
            slots.forEach((slot) => applySlotOpenFactor(slot, 0));
          } else {
            slots.forEach((slot) => applySlotOpenFactor(slot, 1));
          }
          return false;
        }
        return true;
      },
    };
  }

  private makeSetMaterialRunner(step: ScenarioSetMaterialStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(250, step.durationMs ?? 1100);
    let skipped = false;
    return {
      onEnter: () => {
        if (!MATERIAL_MAP[step.materialId]) {
          skipped = true;
          return;
        }
        const targets = this.resolveTargetEntries(step.target);
        if (targets.length === 0) {
          skipped = true;
          return;
        }
        const targetIds = new Set(targets.map((e) => e.mod.id));
        const nextMods = this.currentModules.map((m) => {
          if (!targetIds.has(m.id)) return m;
          const updated: SceneModule =
            step.slot === 'body'
              ? { ...m, bodyMaterialId: step.materialId }
              : step.slot === 'top'
                ? { ...m, topMaterialId: step.materialId }
                : { ...m, frontMaterialId: step.materialId };
          const entry = this.entryMap.get(m.id);
          if (entry) entry.mod = updated;
          return updated;
        });
        this.currentModules = nextMods;
        this.callbacks.onUpdateModulesBatch(nextMods, true);
        if (step.sfx !== false) {
          this.callbacks.onSfx(step.sfx ?? 'decor-swap', 0);
        }
      },
      tick: (dt) => {
        if (skipped) return false;
        elapsed += dt;
        return elapsed < duration;
      },
    };
  }

  private makeSetFacadeProfileRunner(step: ScenarioSetFacadeProfileStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(250, step.durationMs ?? 1100);
    let skipped = false;
    return {
      onEnter: () => {
        const targets = this.resolveTargetEntries(step.target).filter(
          (e) => e.mod.doorCount > 0 || e.mod.drawerCount > 0,
        );
        if (targets.length === 0) {
          skipped = true;
          return;
        }
        const profileId =
          step.frontProfileId && FACADE_PROFILE_MAP[step.frontProfileId]
            ? step.frontProfileId
            : 'fiesta-classic';
        const targetIds = new Set(targets.map((e) => e.mod.id));
        const nextMods = this.currentModules.map((m) => {
          if (!targetIds.has(m.id)) return m;
          const updated: SceneModule = {
            ...m,
            frontStyle: step.frontStyle,
            ...(step.frontStyle === 'profile-classic' ? { frontProfileId: profileId } : {}),
          };
          const entry = this.entryMap.get(m.id);
          if (entry) entry.mod = updated;
          return updated;
        });
        this.currentModules = nextMods;
        this.callbacks.onUpdateModulesBatch(nextMods, true);
        if (step.sfx !== false) {
          this.callbacks.onSfx(step.sfx ?? 'decor-swap', 1);
        }
      },
      tick: (dt) => {
        if (skipped) return false;
        elapsed += dt;
        return elapsed < duration;
      },
    };
  }

  private makeSetRenderModeRunner(step: ScenarioSetRenderModeStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(200, step.durationMs ?? 900);
    return {
      onEnter: () => {
        this.callbacks.onSetRenderMode(step.mode);
      },
      tick: (dt) => {
        elapsed += dt;
        return elapsed < duration;
      },
    };
  }

  private resolveMoodPatch(mood?: ScenarioLightingMood): Partial<SceneVisualizationSettings> {
    switch (mood) {
      case 'studio':
        return {
          luminaireType: 'studio-softbox',
          lightIntensity: 1.15,
          colorTempK: 4800,
          exposure: 1.06,
          envIntensity: 0.72,
          sunIntensity: 0.9,
          sunColorTempK: 5200,
          rakingIntensity: 0.55,
          rimIntensity: 0.52,
          backlightEnabled: false,
          windowLightEnabled: true,
          windowLightIntensity: 0.85,
        };
      case 'morning':
        return {
          luminaireType: 'track-spots',
          lightIntensity: 0.92,
          colorTempK: 5100,
          exposure: 1.08,
          envIntensity: 0.68,
          sunIntensity: 2.25,
          sunAzimuthDeg: 245,
          sunElevationDeg: 18,
          sunColorTempK: 4100,
          rakingIntensity: 1.25,
          rakingAzimuthDeg: -65,
          rimIntensity: 0.65,
          windowLightEnabled: true,
          windowLightIntensity: 1.65,
          windowLightTempK: 5800,
          shadowSoftness: 2.2,
        };
      case 'golden-hour':
        return {
          luminaireType: 'grazing-raking',
          lightIntensity: 0.78,
          colorTempK: 3400,
          exposure: 1.1,
          envIntensity: 0.5,
          sunIntensity: 2.8,
          sunAzimuthDeg: 258,
          sunElevationDeg: 13,
          sunColorTempK: 2650,
          rakingIntensity: 2.2,
          rakingAzimuthDeg: 62,
          rimIntensity: 0.85,
          windowLightEnabled: true,
          windowLightIntensity: 1.45,
          windowLightTempK: 3100,
          backlightEnabled: true,
          backlightIntensity: 1.2,
          backlightColorTempK: 2900,
          shadowSoftness: 1.8,
        };
      case 'evening':
        return {
          luminaireType: 'evening-gallery',
          lightIntensity: 0.62,
          colorTempK: 3100,
          exposure: 1.12,
          envIntensity: 0.32,
          sunIntensity: 0.12,
          rakingIntensity: 0.75,
          rimIntensity: 0.95,
          backlightEnabled: true,
          backlightIntensity: 1.85,
          backlightColorTempK: 2900,
          windowLightEnabled: false,
        };
      case 'noir':
        return {
          luminaireType: 'grazing-raking',
          lightIntensity: 0.42,
          colorTempK: 3600,
          exposure: 1.02,
          envIntensity: 0.2,
          sunIntensity: 0.35,
          rakingIntensity: 3.1,
          rakingAzimuthDeg: 74,
          rimIntensity: 1.35,
          backlightEnabled: true,
          backlightIntensity: 1.5,
          backlightColorTempK: 3000,
          windowLightEnabled: false,
          shadowSoftness: 1.4,
        };
      default:
        return {};
    }
  }

  private makeSetLightingRunner(step: ScenarioSetLightingStep): StepRunner {
    const duration = Math.max(150, step.durationMs ?? 1200);
    const shouldAnimate = step.animate !== false && duration >= 250;

    const createTrack = (): StepRunner => {
      let elapsed = 0;
      let startSnap: SceneVisualizationSettings | null = null;
      let targetSnap: SceneVisualizationSettings | null = null;

      const emitFrame = (patch: Partial<SceneVisualizationSettings>) => {
        this.currentLighting = { ...this.currentLighting, ...patch };
        if (this.callbacks.onLightingFrame) {
          this.callbacks.onLightingFrame(patch);
        } else {
          this.callbacks.onSetLighting(patch);
        }
      };

      const moodPatch = this.resolveMoodPatch(step.mood);
      const effectiveTargetPatch: Partial<SceneVisualizationSettings> = {
        ...moodPatch,
        ...(step.luminaireType !== undefined ? { luminaireType: step.luminaireType } : {}),
        ...(step.lightIntensity !== undefined ? { lightIntensity: step.lightIntensity } : {}),
        ...(step.colorTempK !== undefined ? { colorTempK: step.colorTempK } : {}),
        ...(step.exposure !== undefined ? { exposure: step.exposure } : {}),
        ...(step.envIntensity !== undefined ? { envIntensity: step.envIntensity } : {}),
        ...(step.sunIntensity !== undefined ? { sunIntensity: step.sunIntensity } : {}),
        ...(step.sunAzimuthDeg !== undefined ? { sunAzimuthDeg: step.sunAzimuthDeg } : {}),
        ...(step.sunElevationDeg !== undefined ? { sunElevationDeg: step.sunElevationDeg } : {}),
        ...(step.sunColorTempK !== undefined ? { sunColorTempK: step.sunColorTempK } : {}),
        ...(step.rakingIntensity !== undefined ? { rakingIntensity: step.rakingIntensity } : {}),
        ...(step.rakingAzimuthDeg !== undefined ? { rakingAzimuthDeg: step.rakingAzimuthDeg } : {}),
        ...(step.rimIntensity !== undefined ? { rimIntensity: step.rimIntensity } : {}),
        ...(step.backlightEnabled !== undefined ? { backlightEnabled: step.backlightEnabled } : {}),
        ...(step.backlightIntensity !== undefined ? { backlightIntensity: step.backlightIntensity } : {}),
        ...(step.backlightColorTempK !== undefined ? { backlightColorTempK: step.backlightColorTempK } : {}),
        ...(step.backlightSpread !== undefined ? { backlightSpread: step.backlightSpread } : {}),
        ...(step.windowLightEnabled !== undefined ? { windowLightEnabled: step.windowLightEnabled } : {}),
        ...(step.windowLightIntensity !== undefined ? { windowLightIntensity: step.windowLightIntensity } : {}),
        ...(step.windowLightTempK !== undefined ? { windowLightTempK: step.windowLightTempK } : {}),
        ...(step.shadowSoftness !== undefined ? { shadowSoftness: step.shadowSoftness } : {}),
        ...(step.shadowsEnabled !== undefined ? { shadowsEnabled: step.shadowsEnabled } : {}),
      };

      return {
        onEnter: () => {
          startSnap = { ...this.currentLighting };
          targetSnap = {
            ...startSnap,
            ...effectiveTargetPatch,
          };

          if (!shouldAnimate) {
            emitFrame(targetSnap);
          } else {
            const discretePatch: Partial<SceneVisualizationSettings> = {};
            if (effectiveTargetPatch.luminaireType !== undefined) {
              discretePatch.luminaireType = effectiveTargetPatch.luminaireType;
            }
            if (effectiveTargetPatch.backlightEnabled !== undefined) {
              discretePatch.backlightEnabled = effectiveTargetPatch.backlightEnabled;
            }
            if (effectiveTargetPatch.windowLightEnabled !== undefined) {
              discretePatch.windowLightEnabled = effectiveTargetPatch.windowLightEnabled;
            }
            if (effectiveTargetPatch.shadowsEnabled !== undefined) {
              discretePatch.shadowsEnabled = effectiveTargetPatch.shadowsEnabled;
            }
            if (Object.keys(discretePatch).length > 0) {
              emitFrame(discretePatch);
            }
          }

          if (step.sfx !== false) {
            this.callbacks.onSfx(step.sfx ?? 'light-switch', 0);
          }
        },
        tick: (dt) => {
          elapsed += dt;
          if (shouldAnimate && startSnap && targetSnap) {
            const u = easeInOutCubic(clamp01(elapsed / duration));
            const patch: Partial<SceneVisualizationSettings> = {};
            if (effectiveTargetPatch.lightIntensity !== undefined) {
              patch.lightIntensity = THREE.MathUtils.lerp(startSnap.lightIntensity, targetSnap.lightIntensity, u);
            }
            if (effectiveTargetPatch.colorTempK !== undefined) {
              patch.colorTempK = Math.round(THREE.MathUtils.lerp(startSnap.colorTempK, targetSnap.colorTempK, u));
            }
            if (effectiveTargetPatch.exposure !== undefined) {
              patch.exposure = THREE.MathUtils.lerp(startSnap.exposure, targetSnap.exposure, u);
            }
            if (effectiveTargetPatch.envIntensity !== undefined) {
              patch.envIntensity = THREE.MathUtils.lerp(startSnap.envIntensity, targetSnap.envIntensity, u);
            }
            if (effectiveTargetPatch.sunIntensity !== undefined) {
              patch.sunIntensity = THREE.MathUtils.lerp(startSnap.sunIntensity, targetSnap.sunIntensity, u);
            }
            if (effectiveTargetPatch.sunAzimuthDeg !== undefined) {
              patch.sunAzimuthDeg = THREE.MathUtils.lerp(startSnap.sunAzimuthDeg, targetSnap.sunAzimuthDeg, u);
            }
            if (effectiveTargetPatch.sunElevationDeg !== undefined) {
              patch.sunElevationDeg = THREE.MathUtils.lerp(startSnap.sunElevationDeg, targetSnap.sunElevationDeg, u);
            }
            if (effectiveTargetPatch.sunColorTempK !== undefined) {
              const sT = startSnap.sunColorTempK ?? startSnap.colorTempK;
              const tT = targetSnap.sunColorTempK ?? targetSnap.colorTempK;
              patch.sunColorTempK = Math.round(THREE.MathUtils.lerp(sT, tT, u));
            }
            if (effectiveTargetPatch.rakingIntensity !== undefined) {
              const sR = startSnap.rakingIntensity ?? 0.55;
              const tR = targetSnap.rakingIntensity ?? 0.55;
              patch.rakingIntensity = THREE.MathUtils.lerp(sR, tR, u);
            }
            if (effectiveTargetPatch.rakingAzimuthDeg !== undefined) {
              const sAz = startSnap.rakingAzimuthDeg ?? 62;
              const tAz = targetSnap.rakingAzimuthDeg ?? 62;
              patch.rakingAzimuthDeg = THREE.MathUtils.lerp(sAz, tAz, u);
            }
            if (effectiveTargetPatch.rimIntensity !== undefined) {
              const sRim = startSnap.rimIntensity ?? 0.45;
              const tRim = targetSnap.rimIntensity ?? 0.45;
              patch.rimIntensity = THREE.MathUtils.lerp(sRim, tRim, u);
            }
            if (effectiveTargetPatch.backlightIntensity !== undefined) {
              patch.backlightIntensity = THREE.MathUtils.lerp(
                startSnap.backlightIntensity,
                targetSnap.backlightIntensity,
                u,
              );
            }
            if (effectiveTargetPatch.backlightColorTempK !== undefined) {
              patch.backlightColorTempK = Math.round(
                THREE.MathUtils.lerp(startSnap.backlightColorTempK, targetSnap.backlightColorTempK, u),
              );
            }
            if (effectiveTargetPatch.backlightSpread !== undefined) {
              patch.backlightSpread = THREE.MathUtils.lerp(
                startSnap.backlightSpread,
                targetSnap.backlightSpread,
                u,
              );
            }
            if (effectiveTargetPatch.windowLightIntensity !== undefined) {
              patch.windowLightIntensity = THREE.MathUtils.lerp(
                startSnap.windowLightIntensity,
                targetSnap.windowLightIntensity,
                u,
              );
            }
            if (effectiveTargetPatch.windowLightTempK !== undefined) {
              patch.windowLightTempK = Math.round(
                THREE.MathUtils.lerp(startSnap.windowLightTempK, targetSnap.windowLightTempK, u),
              );
            }
            if (effectiveTargetPatch.shadowSoftness !== undefined) {
              patch.shadowSoftness = THREE.MathUtils.lerp(startSnap.shadowSoftness, targetSnap.shadowSoftness, u);
            }
            if (Object.keys(patch).length > 0) {
              emitFrame(patch);
            }
          }
          return elapsed < duration;
        },
      };
    };

    if (step.blocking === false) {
      return {
        onEnter: () => {
          const track = createTrack();
          this.activeBgLightingTrack = track;
          track.onEnter();
        },
        tick: () => false,
      };
    }

    const blockingTrack = createTrack();
    return {
      onEnter: () => {
        this.activeBgLightingTrack = null;
        blockingTrack.onEnter();
      },
      tick: (dt) => blockingTrack.tick(dt),
    };
  }

  private makeExplodeRunner(step: ScenarioExplodeStep): StepRunner {
    let elapsed = 0;
    const collapseAtEnd = step.collapseAtEnd !== false;
    const holdMs = Math.max(0, step.holdMs ?? (collapseAtEnd ? 850 : 300));
    const totalDuration = Math.max(600, step.durationMs ?? (collapseAtEnd ? 2600 : 1400));
    const distM = ((step.distanceMm ?? 240) / 1000) * Math.max(0.1, step.factor ?? 1.0);
    let targets: ModuleRuntimeEntry[] = [];
    const uid = ++this.uidCounter;
    let playedOpen = false;
    let playedClose = false;

    const computeOffsetForPart = (p: AssemblyPartRecord): THREE.Vector3 => {
      const st = p.stage;
      if (st === 'side-left') return new THREE.Vector3(-distM, 0, 0);
      if (st === 'side-right') return new THREE.Vector3(distM, 0, 0);
      if (st === 'roof') return new THREE.Vector3(0, distM * 0.9, 0);
      if (st === 'bottom') return new THREE.Vector3(0, -distM * 0.45, 0);
      if (st === 'back') return new THREE.Vector3(0, 0, -distM * 0.85);
      if (st === 'countertop') return new THREE.Vector3(0, distM * 1.15, 0);
      if (st === 'plinth') return new THREE.Vector3(0, -distM * 0.4, distM * 0.75);
      if (st === 'interior') return new THREE.Vector3(0, distM * 0.12, distM * 0.65);
      if (p.obj.userData?.isHandle) return new THREE.Vector3(0, 0, distM * 1.45);
      return new THREE.Vector3(0, 0, distM * 1.05);
    };

    const applyFactor = (k: number) => {
      for (const entry of targets) {
        for (const p of entry.parts) {
          const offset = computeOffsetForPart(p);
          p.obj.position.set(
            p.restPos.x + offset.x * k,
            p.restPos.y + offset.y * k,
            p.restPos.z + offset.z * k,
          );
        }
      }
    };

    return {
      onEnter: () => {
        targets = this.resolveTargetEntries(step.target ?? { role: 'all' });
        if (targets.length === 0) return;
        targets.forEach((e) => {
          e.moduleVisible = true;
          this.applyEntryVisibility(e);
        });
        if (step.sfx !== false && !playedOpen) {
          playedOpen = true;
          this.callbacks.onSfx(step.sfx ?? 'part-slide', uid);
        }
      },
      tick: (dt) => {
        if (targets.length === 0) return false;
        elapsed += dt;
        const t = clamp01(elapsed / totalDuration);

        if (!collapseAtEnd) {
          const expandT = easeOutCubic(clamp01(elapsed / Math.max(300, totalDuration - holdMs)));
          applyFactor(expandT);
          return elapsed < totalDuration;
        }

        const expandFrac = 0.36;
        const holdFrac = Math.min(0.32, holdMs / totalDuration);
        const collapseStart = expandFrac + holdFrac;
        if (t < expandFrac) {
          applyFactor(easeOutCubic(t / expandFrac));
        } else if (t < collapseStart) {
          applyFactor(1);
        } else {
          const cu = easeInOutCubic(clamp01((t - collapseStart) / Math.max(0.15, 1 - collapseStart)));
          applyFactor(1 - cu);
          if (cu > 0.65 && step.sfx !== false && !playedClose) {
            playedClose = true;
            this.callbacks.onSfx('carcass-lock', uid);
          }
        }

        if (elapsed >= totalDuration) {
          applyFactor(0);
          return false;
        }
        return true;
      },
    };
  }

  private emitTransition(
    effect: ScenarioTransitionEffect,
    alpha: number,
    barsRatio = this.transitionState.barsRatio,
  ): void {
    this.transitionState = { effect, alpha, barsRatio };
    this.callbacks.onTransition?.(this.transitionState);
    this.callbacks.onFadeOut(effect === 'fade-black' ? alpha : 0);
  }

  private makeDecorRunner(step: ScenarioDecorStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(50, step.durationMs ?? 250);
    if (step.blocking === false) {
      return {
        onEnter: () => {
          this.propsManager.applyDecor(step);
        },
        tick: () => false,
      };
    }
    return {
      onEnter: () => {
        this.propsManager.applyDecor(step);
      },
      tick: (dt) => {
        elapsed += dt;
        return elapsed < duration;
      },
    };
  }

  private makeTransitionRunner(step: ScenarioTransitionStep): StepRunner {
    const duration = Math.max(120, step.durationMs ?? 900);
    const effect = step.effect;

    const createTrack = (): StepRunner => {
      let elapsed = 0;
      let startVal = 0;
      let endVal = 1;

      return {
        onEnter: () => {
          if (effect === 'cinema-bars') {
            startVal = this.transitionState.barsRatio;
            endVal = clamp01(step.barsRatio ?? step.toAlpha ?? 1);
            this.emitTransition(effect, this.transitionState.alpha, startVal);
          } else {
            startVal = step.fromAlpha ?? (effect === 'flash-glint' ? 0 : this.transitionState.alpha);
            endVal = clamp01(step.toAlpha ?? (effect === 'flash-glint' ? 0 : 1));
            this.emitTransition(effect, startVal, this.transitionState.barsRatio);
          }
        },
        tick: (dt) => {
          elapsed += dt;
          const t = clamp01(elapsed / duration);
          if (effect === 'cinema-bars') {
            const bars = THREE.MathUtils.lerp(startVal, endVal, easeInOutCubic(t));
            this.emitTransition(effect, this.transitionState.alpha, bars);
          } else if (effect === 'flash-glint') {
            // Smooth double-bell flash glint peaking at 32% and decaying gently
            const peak = step.toAlpha ?? 0.88;
            const bell =
              t < 0.32
                ? easeOutCubic(t / 0.32) * peak
                : (1 - easeInOutCubic((t - 0.32) / 0.68)) * peak;
            this.emitTransition(effect, bell, this.transitionState.barsRatio);
          } else {
            const val = THREE.MathUtils.lerp(startVal, endVal, easeInOutCubic(t));
            this.currentFadeAlpha = effect === 'fade-black' ? val : 0;
            this.emitTransition(effect, val, this.transitionState.barsRatio);
          }
          return elapsed < duration;
        },
      };
    };

    if (step.blocking === false) {
      return {
        onEnter: () => {
          const track = createTrack();
          this.activeBgTransitionTrack = track;
          track.onEnter();
        },
        tick: () => false,
      };
    }

    const blockingTrack = createTrack();
    return {
      onEnter: () => {
        this.activeBgTransitionTrack = null;
        blockingTrack.onEnter();
      },
      tick: (dt) => blockingTrack.tick(dt),
    };
  }

  private makeFadeRunner(step: ScenarioFadeStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(100, step.durationMs ?? 1400);
    let fromAlpha = step.fromAlpha ?? this.currentFadeAlpha;
    return {
      onEnter: () => {
        fromAlpha = step.fromAlpha ?? this.currentFadeAlpha;
        this.currentFadeAlpha = fromAlpha;
        this.emitTransition('fade-black', fromAlpha, this.transitionState.barsRatio);
      },
      tick: (dt) => {
        elapsed += dt;
        const u = easeInOutCubic(clamp01(elapsed / duration));
        const val = THREE.MathUtils.lerp(fromAlpha, step.toAlpha, u);
        this.currentFadeAlpha = val;
        this.emitTransition('fade-black', val, this.transitionState.barsRatio);
        return elapsed < duration;
      },
    };
  }

  private makeWaitRunner(step: ScenarioWaitStep): StepRunner {
    let elapsed = 0;
    const duration = Math.max(50, step.durationMs);
    return {
      onEnter: () => {},
      tick: (dt) => {
        elapsed += dt;
        return elapsed < duration;
      },
    };
  }

  private makeParallelRunner(steps: ScenarioStep[]): StepRunner {
    const runners = steps.map((s) => this.createStepRunner(s));
    const alive = runners.map(() => true);
    return {
      onEnter: () => {
        runners.forEach((r) => r.onEnter());
      },
      tick: (dt) => {
        let anyRunning = false;
        runners.forEach((r, idx) => {
          if (!alive[idx]) return;
          const still = r.tick(dt);
          alive[idx] = still;
          if (still) anyRunning = true;
        });
        return anyRunning;
      },
    };
  }

  private finish(completed: boolean): void {
    if (this.done) return;
    this.done = true;
    this.activeBgCameraTrack = null;
    this.activeBgLightingTrack = null;
    this.activeBgTransitionTrack = null;
    this.hideHardwareOverlays();
    this.sharedPlinthMesh.visible = false;
    this.emitTransition('fade-black', 0, 0);
    this.callbacks.onLightingFrame?.(null);
    this.callbacks.onRestoreVisuals();
    for (const db of this.drawerBoxMeshes) db.parent?.remove(db);
    for (const hg of this.hingePropGroups) hg.parent?.remove(hg);
    for (const e of this.entries) {
      restoreModuleAssemblyParts(e.parts);
      e.group.position.set(
        e.mod.x * MM_TO_M,
        e.mod.y * MM_TO_M,
        e.mod.z * MM_TO_M,
      );
      e.group.rotation.set(0, THREE.MathUtils.degToRad(e.mod.rotationY), 0);
      e.group.visible = e.mod.visible;
    }
    this.resolveFn?.(completed);
    this.resolveFn = null;
  }

  public dispose(): void {
    this.activeBgCameraTrack = null;
    this.activeBgLightingTrack = null;
    this.activeBgTransitionTrack = null;
    this.propsManager.dispose();
    for (const db of this.drawerBoxMeshes) db.parent?.remove(db);
    for (const hg of this.hingePropGroups) hg.parent?.remove(hg);
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
  }
}
