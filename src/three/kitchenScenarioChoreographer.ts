import * as THREE from 'three';
import { getFurnitureMaterial } from './proceduralTextures';
import { RenderMode, SceneLuminaireType, SceneModule } from '../types/furniture';
import {
  AssemblySfxKind,
  NarrationDetailStyle,
  RecordedCueCategory,
} from '../types/recording';
import { AssemblyPartStage } from './furnitureBuilder';
import {
  CameraOrbitPose,
  clamp01,
  collectModuleAssemblyParts,
  computeFastenersForModule,
  easeInOutCubic,
  easeOutCubic,
  restoreModuleAssemblyParts,
  AssemblyPartRecord,
  AssemblyBoltSlot,
} from './assemblyChoreographer';

const MM_TO_M = 0.001;
const _tmpV = new THREE.Vector3();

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

type ModuleTier = 'tall' | 'upper' | 'lower';

interface ClassifiedModule {
  mod: SceneModule;
  tier: ModuleTier;
  group: THREE.Group;
  parts: AssemblyPartRecord[];
  bolts: AssemblyBoltSlot[];
  hasLeftAndRight: boolean;
  isWallHung: boolean;
  isLowerKitchen: boolean;
}

interface GlobalFacadeSlot {
  sortX: number;
  modEntry: ClassifiedModule;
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

export interface Scenario2DecorPatch {
  label: string;
  applyToModules: (orig: SceneModule[]) => SceneModule[];
  primaryTopMatId: string;
}

export interface Scenario2Callbacks {
  onCue: (
    title: string,
    phraseDetailed: string,
    phraseConcise: string,
    category: RecordedCueCategory,
    speak: boolean,
  ) => void;
  onSfx: (kind: AssemblySfxKind, variant?: number) => void;
  onProgress?: (current: number, total: number) => void;
  onSetRenderMode: (mode: RenderMode) => void;
  onSetLuminaire: (luminaire: SceneLuminaireType, label: string) => void;
  onApplyDecorPatch: (patch: Scenario2DecorPatch) => void;
  onRestoreVisuals: () => void;
  onFadeOut: (alpha: number) => void;
  onCameraTarget: (pose: CameraOrbitPose) => void;
  shouldAbort: () => boolean;
  isPaused: () => boolean;
  detailStyle: () => NarrationDetailStyle;
}

type Scenario2Step =
  | {
      kind: 'assemble-module';
      entryIdx: number;
      tierLabel: string;
      durationMs: number;
    }
  | {
      kind: 'wall-rail';
      durationMs: number;
    }
  | {
      kind: 'align-lowers';
      durationMs: number;
    }
  | {
      kind: 'countertop-cutouts';
      durationMs: number;
    }
  | {
      kind: 'shelves-cascade';
      durationMs: number;
    }
  | {
      kind: 'facades-hinges';
      durationMs: number;
    }
  | {
      kind: 'shared-plinth';
      durationMs: number;
    }
  | {
      kind: 'handles-all';
      durationMs: number;
    }
  | {
      kind: 'doors-wave';
      durationMs: number;
    }
  | {
      kind: 'showcase-bevels';
      durationMs: number;
    }
  | {
      kind: 'showcase-lighting';
      durationMs: number;
    }
  | {
      kind: 'showcase-decor';
      durationMs: number;
    }
  | {
      kind: 'fade-out';
      durationMs: number;
    };

function classifyModuleTier(mod: SceneModule): ModuleTier {
  if (mod.h >= 1500) return 'tall';
  if (mod.y >= 880 && !mod.hasPlinth) return 'upper';
  return 'lower';
}

function makeDecorShowcaseBatches(): Scenario2DecorPatch[] {
  const randomTops = ['top-marble', 'top-oak-wotan', 'top-concrete'];
  const randomUppers = ['ldsp-egger-halifax', 'mdf-ivory-gloss', 'ldsp-walnut', 'mdf-sage'];
  const randomLowers = ['mdf-fjord', 'ldsp-graphite', 'mdf-sage', 'mdf-fiesta-teal'];
  const pick = <T,>(arr: T[], idxOffset: number): T => arr[(Math.floor(Math.random() * arr.length) + idxOffset) % arr.length];

  const batch1Top = pick(randomTops, 0);
  const batch1Up = pick(randomUppers, 0);
  const batch1Low = pick(randomLowers, 1);

  const batch2Top = pick(randomTops, 1);
  const batch2Up = pick(randomUppers, 2);
  const batch2Low = pick(randomLowers, 2);

  const batch3Top = pick(randomTops, 2);
  const batch3Up = pick(randomUppers, 3);
  const batch3Low = pick(randomLowers, 0);

  const makeApplier =
    (upMat: string, lowMat: string, topMat: string, tallMat: string) =>
    (orig: SceneModule[]): SceneModule[] =>
      orig.map((m) => {
        const tier = classifyModuleTier(m);
        if (tier === 'upper') {
          return { ...m, frontMaterialId: upMat };
        }
        if (tier === 'tall') {
          return { ...m, frontMaterialId: tallMat, bodyMaterialId: tallMat };
        }
        return {
          ...m,
          frontMaterialId: lowMat,
          topMaterialId: topMat,
        };
      });

  return [
    {
      label: 'Дуб Галифакс + Шалфей / Мрамор',
      applyToModules: makeApplier(batch1Up, batch1Low, batch1Top, batch1Up),
      primaryTopMatId: batch1Top,
    },
    {
      label: 'Слоновая кость + Синий фьорд / Вотан',
      applyToModules: makeApplier(batch2Up, batch2Low, batch2Top, batch2Low),
      primaryTopMatId: batch2Top,
    },
    {
      label: 'Орех Селект + Графит / Бетон Лофт',
      applyToModules: makeApplier(batch3Up, batch3Low, batch3Top, batch3Up),
      primaryTopMatId: batch3Top,
    },
  ];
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

export class KitchenScenario2Director {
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
  private readonly alignLaserMesh: THREE.Mesh;
  private readonly sharedCountertopGroup: THREE.Group;
  private readonly sharedCountertopSlab: THREE.Mesh;
  private readonly sharedBackStrip: THREE.Mesh;
  private readonly sinkCutoutOutline: THREE.LineLoop;
  private readonly sinkCutoutRecess: THREE.Mesh;
  private readonly hobCutoutOutline: THREE.LineLoop;
  private readonly hobCutoutRecess: THREE.Mesh;
  private readonly hobGroup: THREE.Group;
  private readonly sharedPlinthMesh: THREE.Mesh;
  private readonly drawerBoxMeshes: THREE.Mesh[] = [];
  private readonly hingePropGroups: THREE.Group[] = [];

  private readonly entries: ClassifiedModule[] = [];
  private readonly facadeSlots: GlobalFacadeSlot[] = [];
  private readonly steps: Scenario2Step[] = [];
  private readonly moduleMeshesMap: Map<string, THREE.Group>;
  private readonly callbacks: Scenario2Callbacks;
  private readonly maxAnisotropy: number;
  private readonly decorBatches: Scenario2DecorPatch[];

  private stepIdx = 0;
  private stepElapsedMs = 0;
  private lastTickMs = 0;
  private done = false;
  private resolveFn: ((completed: boolean) => void) | null = null;
  private firedFlags = new Set<string>();

  private stageXM = 0;
  private stageZM = 0;
  private railInfo: { minX: number; maxX: number; y: number; z: number; rotY: number } | null = null;
  private lowerRowInfo: {
    minX: number;
    maxX: number;
    cx: number;
    cz: number;
    topY: number;
    d: number;
    rotY: number;
    topMatId: string;
    bodyMatId: string;
    sinkMod?: ClassifiedModule;
    hobMod?: ClassifiedModule;
  } | null = null;
  private kitchenBounds = { cx: 1.8, cy: 1.0, cz: 0.4, span: 3.2 };

  constructor(
    modules: SceneModule[],
    roomCenterMm: { x: number; z: number },
    moduleMeshesMap: Map<string, THREE.Group>,
    maxAnisotropy: number,
    callbacks: Scenario2Callbacks,
  ) {
    this.moduleMeshesMap = moduleMeshesMap;
    this.maxAnisotropy = maxAnisotropy;
    this.callbacks = callbacks;
    this.decorBatches = makeDecorShowcaseBatches();
    this.stageXM = roomCenterMm.x * MM_TO_M;
    this.stageZM = roomCenterMm.z * MM_TO_M;

    this.root = new THREE.Group();
    this.root.name = 'scenario2DirectorRoot';

    // Classify & sort modules: 1. Tall (Пенал) -> 2. Upper -> 3. Lower
    const tall: SceneModule[] = [];
    const upper: SceneModule[] = [];
    const lower: SceneModule[] = [];
    for (const m of modules) {
      if (!m.visible) continue;
      const t = classifyModuleTier(m);
      if (t === 'tall') tall.push(m);
      else if (t === 'upper') upper.push(m);
      else lower.push(m);
    }
    const sortL2R = (a: SceneModule, b: SceneModule) => (Math.abs(a.x - b.x) > 30 ? a.x - b.x : a.z - b.z);
    tall.sort(sortL2R);
    upper.sort(sortL2R);
    lower.sort(sortL2R);

    const ordered = [...tall, ...upper, ...lower];
    for (const m of ordered) {
      const grp = moduleMeshesMap.get(m.id);
      if (!grp) continue;
      const parts = collectModuleAssemblyParts(grp);
      const { bolts } = computeFastenersForModule(m);
      const tier = classifyModuleTier(m);
      const isStandalone = m.kind === 'panel' || m.kind === 'shelf-board' || m.kind === 'countertop-board';
      const hasL = parts.some((p) => p.stage === 'side-left');
      const hasR = parts.some((p) => p.stage === 'side-right');
      grp.visible = false;
      this.entries.push({
        mod: m,
        tier,
        group: grp,
        parts,
        bolts,
        hasLeftAndRight: !isStandalone && hasL && hasR,
        isWallHung: tier === 'upper',
        isLowerKitchen: tier === 'lower' && m.hasCountertop && m.kind !== 'corner-cabinet',
      });
    }

    // Compute kitchen bounding metrics for showcase camera
    if (this.entries.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let maxH = 0.85;
      for (const e of this.entries) {
        const hw = e.mod.w * 0.5 * MM_TO_M;
        const hd = e.mod.d * 0.5 * MM_TO_M;
        const mx = e.mod.x * MM_TO_M;
        const mz = e.mod.z * MM_TO_M;
        minX = Math.min(minX, mx - hw);
        maxX = Math.max(maxX, mx + hw);
        minZ = Math.min(minZ, mz - hd);
        maxZ = Math.max(maxZ, mz + hd);
        maxH = Math.max(maxH, (e.mod.y + e.mod.h) * MM_TO_M);
      }
      this.kitchenBounds = {
        cx: (minX + maxX) * 0.5,
        cy: maxH * 0.45,
        cz: (minZ + maxZ) * 0.5,
        span: Math.max(1.8, maxX - minX, maxZ - minZ),
      };
    }

    // Shared Materials
    const zincMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, metalness: 0.88, roughness: 0.22 });
    const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.4 });
    const dowelWoodMat = new THREE.MeshStandardMaterial({ color: 0xd7b17e, metalness: 0.02, roughness: 0.72 });
    const hangerBodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.1, roughness: 0.55 });
    const hobGlassMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, metalness: 0.25, roughness: 0.08 });
    const hobRingMat = new THREE.MeshBasicMaterial({ color: 0x64748b });
    const cutoutDarkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9, metalness: 0.05 });
    const drawerLdsMat = new THREE.MeshStandardMaterial({ color: 0xf1f0eb, roughness: 0.75, metalness: 0.02 });
    const laserMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    this.ownedMats.push(
      zincMat,
      darkSteelMat,
      dowelWoodMat,
      hangerBodyMat,
      hobGlassMat,
      hobRingMat,
      cutoutDarkMat,
      drawerLdsMat,
      laserMat,
    );

    // Stage floor turntable pad
    const discGeo = new THREE.CircleGeometry(0.5, 48);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
    this.stageDisc = new THREE.Mesh(discGeo, discMat);
    this.stageDisc.position.set(this.stageXM, 0.003, this.stageZM);

    const ringGeo = new THREE.RingGeometry(0.49, 0.53, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false });
    this.stageRing = new THREE.Mesh(ringGeo, ringMat);
    this.stageRing.position.set(this.stageXM, 0.004, this.stageZM);
    this.stageDisc.visible = false;
    this.stageRing.visible = false;
    this.root.add(this.stageDisc, this.stageRing);
    this.ownedGeos.push(discGeo, ringGeo);
    this.ownedMats.push(discMat, ringMat);

    // 1. Euro-screws pool (8 screws — left & right tighten simultaneously!)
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
      g.add(new THREE.Mesh(shankGeo, zincMat), new THREE.Mesh(headGeo, zincMat), new THREE.Mesh(hexGeo, darkSteelMat));
      g.visible = false;
      this.boltGroups.push(g);
      this.root.add(g);
    }

    // 2. Wooden fluted dowels pool (8 dowels)
    const dowelGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.036, 10);
    dowelGeo.rotateZ(-Math.PI / 2);
    this.ownedGeos.push(dowelGeo);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(dowelGeo, dowelWoodMat);
      m.visible = false;
      this.dowelMeshes.push(m);
      this.root.add(m);
    }

    // 3. Upper cabinet suspension brackets (навесы: left & right)
    const hBoxGeo = new THREE.BoxGeometry(0.022, 0.056, 0.044);
    const hHookGeo = new THREE.BoxGeometry(0.008, 0.02, 0.024);
    this.ownedGeos.push(hBoxGeo, hHookGeo);
    for (let i = 0; i < 2; i++) {
      const hg = new THREE.Group();
      hg.add(new THREE.Mesh(hBoxGeo, hangerBodyMat));
      const hook = new THREE.Mesh(hHookGeo, zincMat);
      hook.position.set(0, 0.014, -0.026);
      hg.add(hook);
      hg.visible = false;
      this.hangerGroups.push(hg);
      this.root.add(hg);
    }

    // 4. Unified Wall Mounting Rail (шина для навесных шкафов)
    this.wallRailGroup = new THREE.Group();
    this.wallRailGroup.visible = false;
    const railBarGeo = new THREE.BoxGeometry(1, 0.038, 0.007);
    this.wallRailBar = new THREE.Mesh(railBarGeo, zincMat);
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

    const upperEntries = this.entries.filter((e) => e.tier === 'upper');
    if (upperEntries.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let sumY = 0;
      let minZ = Infinity;
      for (const ue of upperEntries) {
        minX = Math.min(minX, (ue.mod.x - ue.mod.w * 0.5) * MM_TO_M);
        maxX = Math.max(maxX, (ue.mod.x + ue.mod.w * 0.5) * MM_TO_M);
        sumY += (ue.mod.y + ue.mod.h - 65) * MM_TO_M;
        minZ = Math.min(minZ, (ue.mod.z - ue.mod.d * 0.5) * MM_TO_M);
      }
      this.railInfo = {
        minX: minX + 0.03,
        maxX: maxX - 0.03,
        y: sumY / upperEntries.length,
        z: minZ + 0.005,
        rotY: upperEntries[0].mod.rotationY,
      };
    }

    // 5. Laser Alignment Line for lower cabinets
    const laserGeo = new THREE.BoxGeometry(1, 0.006, 0.008);
    this.alignLaserMesh = new THREE.Mesh(laserGeo, laserMat);
    this.alignLaserMesh.visible = false;
    this.root.add(this.alignLaserMesh);
    this.ownedGeos.push(laserGeo);

    // 6. Shared Continuous Countertop, Router Cutouts & Induction Hob
    this.sharedCountertopGroup = new THREE.Group();
    this.sharedCountertopGroup.visible = false;
    const cSlabGeo = new THREE.BoxGeometry(1, 0.038, 1);
    const bStripGeo = new THREE.BoxGeometry(1, 0.032, 0.016);
    const defaultTopMat = getFurnitureMaterial('top-marble', maxAnisotropy);
    this.sharedCountertopSlab = new THREE.Mesh(cSlabGeo, defaultTopMat);
    this.sharedBackStrip = new THREE.Mesh(bStripGeo, defaultTopMat);
    this.sharedCountertopSlab.castShadow = true;
    this.sharedCountertopSlab.receiveShadow = true;
    this.sharedCountertopGroup.add(this.sharedCountertopSlab, this.sharedBackStrip);
    this.ownedGeos.push(cSlabGeo, bStripGeo);

    const makeCutOutline = (w: number, d: number) => {
      const hw = w * 0.5;
      const hd = d * 0.5;
      const pts = [
        new THREE.Vector3(-hw, 0, -hd),
        new THREE.Vector3(hw, 0, -hd),
        new THREE.Vector3(hw, 0, hd),
        new THREE.Vector3(-hw, 0, hd),
      ];
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({ color: 0xf97316 });
      this.ownedGeos.push(g);
      this.ownedMats.push(m);
      const loop = new THREE.LineLoop(g, m);
      loop.visible = false;
      return loop;
    };

    this.sinkCutoutOutline = makeCutOutline(0.52, 0.42);
    this.hobCutoutOutline = makeCutOutline(0.56, 0.48);
    const sinkRecGeo = new THREE.BoxGeometry(0.51, 0.012, 0.41);
    this.sinkCutoutRecess = new THREE.Mesh(sinkRecGeo, cutoutDarkMat);
    this.sinkCutoutRecess.visible = false;
    const hobRecGeo = new THREE.BoxGeometry(0.55, 0.012, 0.47);
    this.hobCutoutRecess = new THREE.Mesh(hobRecGeo, cutoutDarkMat);
    this.hobCutoutRecess.visible = false;
    this.ownedGeos.push(sinkRecGeo, hobRecGeo);

    // 4-burner sleek black induction cooktop
    this.hobGroup = new THREE.Group();
    this.hobGroup.visible = false;
    const hobGlassGeo = new THREE.BoxGeometry(0.58, 0.012, 0.5);
    const hobGlass = new THREE.Mesh(hobGlassGeo, hobGlassMat);
    hobGlass.castShadow = true;
    this.hobGroup.add(hobGlass);
    this.ownedGeos.push(hobGlassGeo);
    const burnerGeo = new THREE.RingGeometry(0.055, 0.064, 24);
    burnerGeo.rotateX(-Math.PI / 2);
    this.ownedGeos.push(burnerGeo);
    for (const [bx, bz] of [
      [-0.14, -0.11],
      [0.14, -0.11],
      [-0.14, 0.1],
      [0.14, 0.1],
    ]) {
      const r = new THREE.Mesh(burnerGeo, hobRingMat);
      r.position.set(bx, 0.007, bz);
      this.hobGroup.add(r);
    }

    this.root.add(
      this.sharedCountertopGroup,
      this.sinkCutoutOutline,
      this.sinkCutoutRecess,
      this.hobCutoutOutline,
      this.hobCutoutRecess,
      this.hobGroup,
    );

    const counterLowers = this.entries.filter((e) => e.tier === 'lower' && e.mod.hasCountertop);
    if (counterLowers.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let sumZ = 0;
      let maxD = 0.6;
      let maxTopY = 0.85;
      let sinkMod: ClassifiedModule | undefined;
      let hobMod: ClassifiedModule | undefined;
      for (const le of counterLowers) {
        minX = Math.min(minX, (le.mod.x - le.mod.w * 0.5) * MM_TO_M);
        maxX = Math.max(maxX, (le.mod.x + le.mod.w * 0.5) * MM_TO_M);
        sumZ += le.mod.z * MM_TO_M;
        maxD = Math.max(maxD, le.mod.d * MM_TO_M);
        maxTopY = Math.max(maxTopY, (le.mod.y + le.mod.h) * MM_TO_M);
        if (le.mod.hasSink) sinkMod = le;
        if (le.mod.hasOven) hobMod = le;
      }
      const refMod = counterLowers[0].mod;
      this.lowerRowInfo = {
        minX,
        maxX,
        cx: (minX + maxX) * 0.5,
        cz: sumZ / counterLowers.length,
        topY: maxTopY,
        d: maxD,
        rotY: refMod.rotationY,
        topMatId: refMod.topMaterialId,
        bodyMatId: refMod.bodyMaterialId,
        sinkMod,
        hobMod,
      };
      const slabMat = getFurnitureMaterial(refMod.topMaterialId, maxAnisotropy);
      this.sharedCountertopSlab.material = slabMat;
      this.sharedBackStrip.material = slabMat;
    }

    // 7. Continuous Shared Plinth Kickplate
    const sPlinthGeo = new THREE.BoxGeometry(1, 0.1, 0.018);
    const sPlinthMat = getFurnitureMaterial(
      this.entries.find((e) => e.tier === 'lower')?.mod.bodyMaterialId ?? 'ldsp-white',
      maxAnisotropy,
    );
    this.sharedPlinthMesh = new THREE.Mesh(sPlinthGeo, sPlinthMat);
    this.sharedPlinthMesh.visible = false;
    this.sharedPlinthMesh.castShadow = true;
    this.sharedPlinthMesh.receiveShadow = true;
    this.root.add(this.sharedPlinthMesh);
    this.ownedGeos.push(sPlinthGeo);

    // 8. Build Global Facades Ordering: Upper -> Tall -> Lower (each door / drawer slot)
    const facadeEntriesOrdered = [
      ...this.entries.filter((e) => e.tier === 'upper'),
      ...this.entries.filter((e) => e.tier === 'tall'),
      ...this.entries.filter((e) => e.tier === 'lower'),
    ];

    const hingeCupGeo = new THREE.BoxGeometry(0.036, 0.022, 0.016);
    const hingePlateGeo = new THREE.BoxGeometry(0.012, 0.044, 0.034);
    this.ownedGeos.push(hingeCupGeo, hingePlateGeo);

    for (const modEntry of facadeEntriesOrdered) {
      const fParts = modEntry.parts.filter((p) => p.stage === 'facade' && !p.obj.userData.isHandle);
      const hParts = modEntry.parts.filter((p) => p.stage === 'facade' && p.obj.userData.isHandle);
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
          const bh = Math.max(0.06, ((meta?.hMm ?? 140) * 0.68) * MM_TO_M);
          const bd = Math.max(0.24, Math.min(0.45, (modEntry.mod.d - 85) * MM_TO_M));
          const bGeo = new THREE.BoxGeometry(bw, bh, bd);
          this.ownedGeos.push(bGeo);
          drawerBoxMesh = new THREE.Mesh(bGeo, drawerLdsMat);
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
            const cup = new THREE.Mesh(hingeCupGeo, zincMat);
            const plate = new THREE.Mesh(hingePlateGeo, zincMat);
            plate.position.set(hingeSide === 'left' ? -0.018 : 0.018, 0, -0.014);
            hg.add(cup, plate);
            hg.position.set(hingeXM + (hingeSide === 'left' ? 0.012 : -0.012), cyM + doorHM * yFrac, hingeZM - 0.006);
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

    // 9. Build Linear Scenario 2 Timeline
    const tallEntries = this.entries
      .map((e, i) => ({ e, i }))
      .filter((x) => x.e.tier === 'tall');
    const upperEntriesIdx = this.entries
      .map((e, i) => ({ e, i }))
      .filter((x) => x.e.tier === 'upper');
    const lowerEntriesIdx = this.entries
      .map((e, i) => ({ e, i }))
      .filter((x) => x.e.tier === 'lower');

    for (const te of tallEntries) {
      this.steps.push({ kind: 'assemble-module', entryIdx: te.i, tierLabel: 'Пенал', durationMs: 4200 });
    }
    if (upperEntriesIdx.length > 0 && this.railInfo) {
      this.steps.push({ kind: 'wall-rail', durationMs: 1450 });
    }
    for (const ue of upperEntriesIdx) {
      this.steps.push({ kind: 'assemble-module', entryIdx: ue.i, tierLabel: 'Верхний шкаф', durationMs: 3900 });
    }
    for (const le of lowerEntriesIdx) {
      this.steps.push({ kind: 'assemble-module', entryIdx: le.i, tierLabel: 'Нижняя тумба', durationMs: 3900 });
    }
    if (lowerEntriesIdx.length > 0) {
      this.steps.push({ kind: 'align-lowers', durationMs: 1050 });
    }
    if (this.lowerRowInfo) {
      this.steps.push({ kind: 'countertop-cutouts', durationMs: 3600 });
    }
    this.steps.push({ kind: 'shelves-cascade', durationMs: 1700 });
    if (this.facadeSlots.length > 0) {
      this.steps.push({ kind: 'facades-hinges', durationMs: Math.max(2400, this.facadeSlots.length * 460) });
    }
    if (lowerEntriesIdx.length > 0) {
      this.steps.push({ kind: 'shared-plinth', durationMs: 1300 });
    }
    this.steps.push({ kind: 'handles-all', durationMs: 1150 });
    if (this.facadeSlots.length > 0) {
      this.steps.push({ kind: 'doors-wave', durationMs: 3500 });
    }
    this.steps.push({ kind: 'showcase-bevels', durationMs: 4200 });
    this.steps.push({ kind: 'showcase-lighting', durationMs: 4400 });
    this.steps.push({ kind: 'showcase-decor', durationMs: 4500 });
    this.steps.push({ kind: 'fade-out', durationMs: 1850 });
  }

  public start(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolveFn = resolve;
      this.stepIdx = 0;
      this.stepElapsedMs = 0;
      this.lastTickMs = performance.now();
      this.enterStep(0);
    });
  }

  public isActive(): boolean {
    return !this.done;
  }

  /** Rebinds module group references if React rebuilt mesh groups during decor swaps */
  public rebindModuleGroups(): void {
    for (const entry of this.entries) {
      const latest = this.moduleMeshesMap.get(entry.mod.id);
      if (latest && latest !== entry.group) {
        entry.group = latest;
        entry.parts = collectModuleAssemblyParts(latest);
        for (const p of entry.parts) {
          p.obj.visible = p.restVis;
          p.obj.position.copy(p.restPos);
          p.obj.scale.copy(p.restScale);
        }
        latest.position.set(entry.mod.x * MM_TO_M, entry.mod.y * MM_TO_M, entry.mod.z * MM_TO_M);
        latest.rotation.set(0, THREE.MathUtils.degToRad(entry.mod.rotationY), 0);
        latest.visible = entry.mod.visible;
      }
    }
  }

  private fireOnce(key: string, fn: () => void): void {
    if (this.firedFlags.has(key)) return;
    this.firedFlags.add(key);
    fn();
  }

  private finish(completed: boolean): void {
    if (this.done) return;
    this.done = true;
    this.callbacks.onFadeOut(0);
    this.callbacks.onRestoreVisuals();
    for (const db of this.drawerBoxMeshes) {
      db.parent?.remove(db);
    }
    for (const hg of this.hingePropGroups) {
      hg.parent?.remove(hg);
    }
    for (const e of this.entries) {
      restoreModuleAssemblyParts(e.parts);
      e.group.position.set(e.mod.x * MM_TO_M, e.mod.y * MM_TO_M, e.mod.z * MM_TO_M);
      e.group.rotation.set(0, THREE.MathUtils.degToRad(e.mod.rotationY), 0);
      e.group.visible = e.mod.visible;
    }
    this.resolveFn?.(completed);
    this.resolveFn = null;
  }

  private enterStep(idx: number): void {
    const step = this.steps[idx];
    if (!step) {
      this.finish(true);
      return;
    }
    this.callbacks.onProgress?.(idx + 1, this.steps.length);

    if (step.kind === 'assemble-module') {
      const entry = this.entries[step.entryIdx];
      entry.group.visible = true;
      this.stageDisc.visible = true;
      this.stageRing.visible = true;
      const sc = Math.max(0.75, Math.max(entry.mod.w, entry.mod.d) * MM_TO_M * 1.15);
      this.stageDisc.scale.set(sc, 1, sc);
      this.stageRing.scale.set(sc, 1, sc);
      this.callbacks.onCue(
        `${step.tierLabel} · «${entry.mod.name}»`,
        `Собираем каркас модуля «${entry.mod.name}»: подача деталей, шканты, одновременная стяжка конфирматами и фурнитура.`,
        `Сборка корпуса «${entry.mod.name}».`,
        'module',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: this.stageXM,
        lookY: (entry.mod.h * 0.5) * MM_TO_M,
        lookZ: this.stageZM,
        azimuthRad: -0.46,
        radiusM: Math.max(1.55, entry.mod.h * MM_TO_M * 1.3),
        heightOffsetM: 0.65,
      });
    } else if (step.kind === 'wall-rail' && this.railInfo) {
      this.stageDisc.visible = false;
      this.stageRing.visible = false;
      this.callbacks.onCue(
        'Монтажная шина на стену',
        'Устанавливаем единую металлическую монтажную шину на стену и фиксируем её шурупами по уровню.',
        'Монтируем общую шину для навесных шкафов.',
        'room',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: (this.railInfo.minX + this.railInfo.maxX) * 0.5,
        lookY: this.railInfo.y,
        lookZ: this.railInfo.z,
        azimuthRad: 0.28,
        radiusM: Math.max(1.9, (this.railInfo.maxX - this.railInfo.minX) * 0.95),
        heightOffsetM: 0.25,
      });
    } else if (step.kind === 'align-lowers') {
      this.stageDisc.visible = false;
      this.stageRing.visible = false;
      this.callbacks.onCue(
        'Выравнивание нижнего ряда',
        'Нижние тумбы на кухонных опорах выровнены в одну горизонтальную линию.',
        'Выравниваем нижние модули по уровню.',
        'move',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: this.kitchenBounds.cx,
        lookY: 0.55,
        lookZ: this.kitchenBounds.cz,
        azimuthRad: -0.35,
        radiusM: Math.max(2.3, this.kitchenBounds.span * 1.1),
        heightOffsetM: 0.55,
      });
    } else if (step.kind === 'countertop-cutouts' && this.lowerRowInfo) {
      this.callbacks.onCue(
        'Общая столешница и выпилы',
        'Укладываем единую столешницу 38 мм, выпиливаем проёмы под мойку и варочную панель и монтируем технику.',
        'Устанавливаем общую столешницу с выпилами под мойку и варку.',
        'module',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: this.lowerRowInfo.cx,
        lookY: this.lowerRowInfo.topY,
        lookZ: this.lowerRowInfo.cz,
        azimuthRad: 0.25,
        radiusM: Math.max(2.1, this.kitchenBounds.span * 0.9),
        heightOffsetM: 0.85,
      });
    } else if (step.kind === 'shelves-cascade') {
      this.callbacks.onCue(
        'Установка полок',
        'Полки и внутреннее наполнение каскадно заезжают по своим местам во всех модулях.',
        'Устанавливаем полки по местам.',
        'module',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: this.kitchenBounds.cx,
        lookY: this.kitchenBounds.cy * 1.05,
        lookZ: this.kitchenBounds.cz,
        azimuthRad: -0.22,
        radiusM: Math.max(2.6, this.kitchenBounds.span * 1.12),
        heightOffsetM: 0.52,
      });
    } else if (step.kind === 'facades-hinges') {
      this.callbacks.onCue(
        'Петли, фасады и ящики',
        'Ставим петли и навешиваем фасады в порядке: верхний ярус, пенал, затем нижние тумбы вместе с ящиками.',
        'Ставим петли, ящики и навешиваем фасады.',
        'module',
        true,
      );
    } else if (step.kind === 'shared-plinth') {
      this.callbacks.onCue(
        'Общий цоколь',
        'Крепим общий цоколь к кухонным опорам нижнего ряда и пенала.',
        'Устанавливаем общий цоколь на опоры.',
        'module',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: this.kitchenBounds.cx,
        lookY: 0.16,
        lookZ: this.kitchenBounds.cz + 0.25,
        azimuthRad: 0.18,
        radiusM: Math.max(2.1, this.kitchenBounds.span * 0.9),
        heightOffsetM: 0.25,
      });
    } else if (step.kind === 'handles-all') {
      this.callbacks.onCue(
        'Монтаж ручек',
        'Все ручки одновременно устанавливаются на фасады и ящики.',
        'Устанавливаем ручки разом на все фасады.',
        'module',
        true,
      );
    } else if (step.kind === 'doors-wave') {
      this.callbacks.onCue(
        'Проверка фурнитуры',
        'Плавно открываем фасады и выдвижные ящики слева направо, затем закрываем в обратном порядке.',
        'Открываем и закрываем фасады и ящики.',
        'module',
        true,
      );
      this.callbacks.onCameraTarget({
        lookX: this.kitchenBounds.cx,
        lookY: this.kitchenBounds.cy,
        lookZ: this.kitchenBounds.cz + 0.15,
        azimuthRad: -0.32,
        radiusM: Math.max(2.7, this.kitchenBounds.span * 1.15),
        heightOffsetM: 0.52,
      });
    } else if (step.kind === 'showcase-bevels') {
      this.callbacks.onSetRenderMode('realistic');
      this.callbacks.onCue(
        'Крупный план: зазоры и грани',
        'Переключаемся в Фотореализм — оцениваем ровные зазоры 3 мм и блики света на завалах кромок фасадов.',
        'Крупный план граней и зазоров в Фотореализме.',
        'camera',
        true,
      );
    } else if (step.kind === 'showcase-lighting') {
      this.callbacks.onCue(
        'Сценарии освещения',
        'Демонстрируем фактуру, фрезеровку и блики при переключении установленных пресетов света.',
        'Меняем пресеты студийного и вечернего освещения.',
        'camera',
        true,
      );
    } else if (step.kind === 'showcase-decor') {
      this.callbacks.onCue(
        'Варианты цветов и декоров',
        'Подбираем различные сочетания декоров ДСП, эмали и столешниц для верхнего и нижнего ярусов.',
        'Показываем варианты декоров и цветов кухни.',
        'material',
        true,
      );
    } else if (step.kind === 'fade-out') {
      this.callbacks.onCue(
        'Финал обзора',
        'Проект готов к презентации заказчику и запуску в производство.',
        'Проект готов.',
        'camera',
        false,
      );
    }
  }

  /**
   * Advances Scenario 2 by elapsed time, automatically absorbing browser/GPU freeze spikes (>160ms)
   * so the recording pauses across stutters and never skips frames.
   */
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
    const effectiveDelta = rawDelta > 160 ? 16 : rawDelta;
    this.stepElapsedMs += effectiveDelta;

    const step = this.steps[this.stepIdx];
    if (!step) {
      this.finish(true);
      return false;
    }

    const t = clamp01(this.stepElapsedMs / Math.max(100, step.durationMs));
    this.applyStepFrame(step, t);

    if (t >= 1) {
      this.stepIdx += 1;
      this.stepElapsedMs = 0;
      this.enterStep(this.stepIdx);
    }

    return !this.done;
  }

  private setCarcassStateBeforeShelves(entry: ClassifiedModule): void {
    const tMm = entry.mod.thickness || 16;
    const plinthH = entry.mod.hasPlinth ? 100 : 0;
    const topThick = entry.mod.hasCountertop ? 38 : 0;
    const carcassH = Math.max(120, entry.mod.h - plinthH - topThick);
    const innerW = Math.max(80, entry.mod.w - tMm * 2);

    for (const p of entry.parts) {
      const stage = p.stage;
      if (stage === 'bottom' && entry.isLowerKitchen) {
        p.obj.visible = p.restVis;
        p.obj.position.copy(p.restPos);
        p.obj.scale.set(entry.mod.w / innerW, 1, 1);
      } else if ((stage === 'side-left' || stage === 'side-right') && entry.isLowerKitchen) {
        p.obj.visible = p.restVis;
        p.obj.position.set(p.restPos.x, p.restPos.y + (tMm * 0.5) * MM_TO_M, p.restPos.z);
        p.obj.scale.set(1, (carcassH - tMm) / carcassH, 1);
      } else if (stage === 'bottom' || stage === 'side-left' || stage === 'side-right' || stage === 'roof' || stage === 'back') {
        p.obj.visible = p.restVis;
        p.obj.position.copy(p.restPos);
        p.obj.scale.copy(p.restScale);
      } else if (stage === 'plinth') {
        // Keep legs visible after carcass, hide individual plinth boards until Stage shared-plinth
        p.obj.visible = Boolean(p.obj.userData.isLeg);
        p.obj.position.copy(p.restPos);
      } else {
        p.obj.visible = false;
      }
    }
  }

  private hideHardwareOverlays(): void {
    for (const b of this.boltGroups) b.visible = false;
    for (const d of this.dowelMeshes) d.visible = false;
    for (const h of this.hangerGroups) h.visible = false;
    this.alignLaserMesh.visible = false;
  }

  private applyStepFrame(step: Scenario2Step, t: number): void {
    if (step.kind === 'assemble-module') {
      const entry = this.entries[step.entryIdx];
      const { mod, group, parts, bolts } = entry;
      const tMm = mod.thickness || 16;
      const plinthH = mod.hasPlinth ? 100 : 0;
      const topThick = mod.hasCountertop ? 38 : 0;
      const carcassH = Math.max(120, mod.h - plinthH - topThick);
      const innerW = Math.max(80, mod.w - tMm * 2);

      // Sub-windows:
      // 0.00..0.24: Carcass parts approach center stage
      // 0.24..0.39: Dowels push into horizontals
      // 0.39..0.52: Sides join horizontals + HDF back mounts
      // 0.52..0.68: All left & right Euro-screws tighten SIMULTANEOUSLY
      // 0.68..0.82: Upper hanging brackets OR 4 floor kitchen legs attach
      // 0.82..1.00: Dock module to final room placement

      const fx = mod.x * MM_TO_M;
      const fy = mod.y * MM_TO_M;
      const fz = mod.z * MM_TO_M;
      const stageY = entry.isWallHung ? 0.35 : 0;

      if (t < 0.82) {
        group.position.set(this.stageXM, stageY, this.stageZM);
        group.rotation.set(0, 0, 0);
      } else {
        const dt = easeInOutCubic((t - 0.82) / 0.18);
        const arcY = Math.sin(dt * Math.PI) * 0.08;
        group.position.set(
          THREE.MathUtils.lerp(this.stageXM, fx, dt),
          THREE.MathUtils.lerp(stageY, fy, dt) + arcY,
          THREE.MathUtils.lerp(this.stageZM, fz, dt),
        );
        group.rotation.set(0, THREE.MathUtils.degToRad(THREE.MathUtils.lerp(0, mod.rotationY, dt)), 0);
        if (t >= 0.94) {
          this.fireOnce(`dock_${mod.id}`, () => this.callbacks.onSfx('module-install', step.entryIdx));
        }
      }

      // Camera adjustments mid-assembly
      if (t >= 0.50 && t < 0.54) {
        this.fireOnce(`cam_scr_${mod.id}`, () =>
          this.callbacks.onCameraTarget({
            lookX: this.stageXM,
            lookY: stageY + mod.h * 0.5 * MM_TO_M,
            lookZ: this.stageZM,
            azimuthRad: 0.25,
            radiusM: Math.max(1.5, mod.h * MM_TO_M * 1.25),
            heightOffsetM: 0.55,
          }),
        );
      } else if (t >= 0.82 && t < 0.86) {
        this.fireOnce(`cam_dock_${mod.id}`, () =>
          this.callbacks.onCameraTarget({
            lookX: (this.stageXM + fx) * 0.5,
            lookY: Math.max(stageY + 0.5, fy + 0.5),
            lookZ: (this.stageZM + fz) * 0.5,
            azimuthRad: 0.42,
            radiusM: Math.max(2.4, _tmpV.set(fx - this.stageXM, 0, fz - this.stageZM).length() * 1.15 + 0.9),
            heightOffsetM: 0.95,
          }),
        );
      }

      const hoverX = entry.hasLeftAndRight ? 0.13 : 0;
      const joinT = t >= 0.39 ? clamp01((t - 0.39) / 0.13) : 0;
      const curHoverX = hoverX * (1 - easeInOutCubic(joinT));

      for (const p of parts) {
        const st = p.stage;
        if (st === 'interior' || st === 'facade' || st === 'countertop' || p.obj.userData.isHandle || p.obj.userData.isPlinthBoard) {
          p.obj.visible = false;
          continue;
        }

        if (st === 'bottom') {
          const u = clamp01(t / 0.12);
          p.obj.visible = p.restVis;
          const e = easeOutCubic(u);
          p.obj.position.set(p.restPos.x, p.restPos.y + (1 - e) * 0.05, p.restPos.z + (1 - e) * 0.85);
          if (entry.isLowerKitchen) p.obj.scale.set(mod.w / innerW, 1, 1);
          if (u > 0.12) this.fireOnce(`sl_b_${mod.id}`, () => this.callbacks.onSfx('part-slide', 0));
        } else if (st === 'side-left') {
          const u = clamp01((t - 0.06) / 0.14);
          p.obj.visible = p.restVis && t >= 0.05;
          const e = easeOutCubic(u);
          const yLift = entry.isLowerKitchen ? (tMm * 0.5) * MM_TO_M : 0;
          if (entry.isLowerKitchen) p.obj.scale.set(1, (carcassH - tMm) / carcassH, 1);
          p.obj.position.set(p.restPos.x - curHoverX - (1 - e) * 0.68, p.restPos.y + yLift, p.restPos.z);
          if (u > 0.12) this.fireOnce(`sl_l_${mod.id}`, () => this.callbacks.onSfx('part-slide', 1));
        } else if (st === 'side-right') {
          const u = clamp01((t - 0.1) / 0.14);
          p.obj.visible = p.restVis && t >= 0.09;
          const e = easeOutCubic(u);
          const yLift = entry.isLowerKitchen ? (tMm * 0.5) * MM_TO_M : 0;
          if (entry.isLowerKitchen) p.obj.scale.set(1, (carcassH - tMm) / carcassH, 1);
          p.obj.position.set(p.restPos.x + curHoverX + (1 - e) * 0.68, p.restPos.y + yLift, p.restPos.z);
          if (u > 0.12) this.fireOnce(`sl_r_${mod.id}`, () => this.callbacks.onSfx('part-slide', 2));
        } else if (st === 'roof') {
          const u = clamp01((t - 0.14) / 0.12);
          p.obj.visible = p.restVis && t >= 0.13;
          const e = easeOutCubic(u);
          p.obj.position.set(p.restPos.x, p.restPos.y + (1 - e) * 0.45, p.restPos.z);
          if (u > 0.12) this.fireOnce(`sl_t_${mod.id}`, () => this.callbacks.onSfx('part-slide', 3));
        } else if (st === 'back') {
          const u = clamp01((t - 0.41) / 0.11);
          p.obj.visible = p.restVis && t >= 0.4;
          const e = easeOutCubic(u);
          p.obj.position.set(p.restPos.x, p.restPos.y, p.restPos.z - (1 - e) * 0.55);
        } else if (p.obj.userData.isLeg) {
          if (t < 0.68) {
            p.obj.visible = false;
          } else {
            const u = clamp01((t - 0.68) / 0.13);
            p.obj.visible = true;
            const e = easeOutCubic(u);
            p.obj.position.set(p.restPos.x, p.restPos.y - (1 - e) * 0.16, p.restPos.z);
            p.obj.rotation.set(0, e * Math.PI * 3, 0);
            if (u > 0.25) this.fireOnce(`leg_${mod.id}_${p.subIdx}`, () => this.callbacks.onSfx('leg-attach', p.subIdx));
          }
        }
      }

      if (t >= 0.49) {
        this.fireOnce(`lock_${mod.id}`, () => this.callbacks.onSfx('carcass-lock', 0));
      }

      // Dowels (0.24..0.44): push horizontally into horizon ends
      this.hideHardwareOverlays();
      if (t >= 0.24 && t < 0.48 && entry.hasLeftAndRight) {
        const du = easeOutCubic(clamp01((t - 0.24) / 0.14));
        bolts.forEach((slot, bIdx) => {
          const dMesh = this.dowelMeshes[bIdx];
          if (!dMesh) return;
          const dir = slot.side === 'left' ? 1 : -1;
          const innerEndX = this.stageXM + slot.x + dir * tMm * MM_TO_M;
          dMesh.visible = true;
          dMesh.position.set(
            innerEndX - dir * ((1 - du) * 0.048 + 0.008),
            stageY + slot.y,
            this.stageZM + slot.z,
          );
          if (du > 0.2) this.fireOnce(`dowel_${mod.id}_${bIdx}`, () => this.callbacks.onSfx('dowel-insert', bIdx));
        });
      }

      // Simultaneous Left + Right Euro-screws (0.52..0.68)
      if (t >= 0.52 && t < 0.72 && entry.hasLeftAndRight) {
        const su = clamp01((t - 0.52) / 0.15);
        const se = easeOutCubic(su);
        bolts.forEach((slot, bIdx) => {
          const bGrp = this.boltGroups[bIdx];
          if (!bGrp) return;
          const dir = slot.side === 'left' ? 1 : -1;
          bGrp.visible = true;
          bGrp.position.set(
            this.stageXM + slot.x - dir * ((1 - se) * 0.095 + 0.002),
            stageY + slot.y,
            this.stageZM + slot.z,
          );
          bGrp.rotation.set(su * Math.PI * 10, slot.side === 'left' ? 0 : Math.PI, 0);
        });
        if (su > 0.08) this.fireOnce(`scr_sim1_${mod.id}`, () => this.callbacks.onSfx('euro-screw', 0));
        if (su > 0.45) this.fireOnce(`scr_sim2_${mod.id}`, () => this.callbacks.onSfx('euro-screw', 2));
      }

      // Upper Cabinet Hangers (0.68..0.82)
      if (entry.isWallHung && t >= 0.68 && t < 0.84) {
        const hu = easeOutCubic(clamp01((t - 0.68) / 0.13));
        const hw = (mod.w * 0.5 - tMm - 18) * MM_TO_M;
        const hy = stageY + (mod.h - tMm - 32) * MM_TO_M;
        const hz = this.stageZM - (mod.d * 0.5 - 32) * MM_TO_M;
        this.hangerGroups[0].visible = true;
        this.hangerGroups[0].position.set(this.stageXM - hw, hy, hz + (1 - hu) * 0.14);
        this.hangerGroups[1].visible = true;
        this.hangerGroups[1].position.set(this.stageXM + hw, hy, hz + (1 - hu) * 0.14);
        if (hu > 0.25) this.fireOnce(`hang_${mod.id}`, () => this.callbacks.onSfx('euro-screw', 1));
      }
      return;
    }

    this.hideHardwareOverlays();

    if (step.kind === 'wall-rail' && this.railInfo) {
      const len = Math.max(0.4, this.railInfo.maxX - this.railInfo.minX);
      const cx = (this.railInfo.minX + this.railInfo.maxX) * 0.5;
      const u = easeOutCubic(clamp01(t / 0.42));
      this.wallRailGroup.visible = true;
      this.wallRailGroup.position.set(cx, this.railInfo.y, this.railInfo.z + (1 - u) * 0.25);
      this.wallRailBar.scale.set(len * Math.max(0.1, u), 1, 1);
      if (u > 0.15) this.fireOnce('rail_fly', () => this.callbacks.onSfx('wall-rail', 0));

      const scCount = this.railScrews.length;
      for (let i = 0; i < scCount; i++) {
        const sc = this.railScrews[i];
        const st = 0.42 + (i / scCount) * 0.44;
        if (t < st) {
          sc.visible = false;
        } else {
          const su = clamp01((t - st) / 0.14);
          sc.visible = true;
          const sx = THREE.MathUtils.lerp(-len * 0.45, len * 0.45, i / Math.max(1, scCount - 1));
          sc.position.set(sx, 0, (1 - su) * 0.08 - 0.004);
          sc.rotation.z = su * Math.PI * 8;
          if (su > 0.1) this.fireOnce(`rail_sc_${i}`, () => this.callbacks.onSfx('euro-screw', i));
        }
      }
      return;
    }

    if (step.kind === 'align-lowers') {
      if (this.lowerRowInfo) {
        const span = Math.max(0.8, this.lowerRowInfo.maxX - this.lowerRowInfo.minX);
        this.alignLaserMesh.visible = true;
        this.alignLaserMesh.scale.set(span * easeOutCubic(clamp01(t * 1.4)), 1, 1);
        this.alignLaserMesh.position.set(
          this.lowerRowInfo.cx,
          this.lowerRowInfo.topY - 0.038,
          this.lowerRowInfo.cz + this.lowerRowInfo.d * 0.5 + 0.02,
        );
        if (t > 0.55) {
          this.fireOnce('align_beep', () => this.callbacks.onSfx('module-install', 3));
        }
      }
      return;
    }

    if (step.kind === 'countertop-cutouts' && this.lowerRowInfo) {
      const r = this.lowerRowInfo;
      const slabW = Math.max(0.6, r.maxX - r.minX);
      const slabD = r.d;
      const slabY = r.topY - 0.019;

      // 0.00..0.30: Lower shared countertop onto base cabinets
      const dropT = easeOutCubic(clamp01(t / 0.28));
      this.sharedCountertopGroup.visible = true;
      this.sharedCountertopGroup.position.set(r.cx, slabY + (1 - dropT) * 0.45, r.cz);
      this.sharedCountertopSlab.scale.set(slabW, 1, slabD);
      this.sharedBackStrip.scale.set(slabW, 1, 1);
      this.sharedBackStrip.position.set(0, 0.035, -slabD * 0.5 + 0.008);
      if (t > 0.24) this.fireOnce('ctop_seat', () => this.callbacks.onSfx('carcass-lock', 1));

      // 0.30..0.64: Sink cutout + drop stainless sink & faucet
      if (r.sinkMod) {
        const sx = r.sinkMod.mod.x * MM_TO_M;
        const sz = r.sinkMod.mod.z * MM_TO_M + 0.02;
        if (t >= 0.30 && t < 0.33) {
          this.fireOnce('cam_sink', () =>
            this.callbacks.onCameraTarget({
              lookX: sx,
              lookY: r.topY + 0.05,
              lookZ: sz,
              azimuthRad: -0.35,
              radiusM: 1.45,
              heightOffsetM: 0.72,
            }),
          );
        }
        if (t >= 0.30) {
          const cu = clamp01((t - 0.30) / 0.16);
          this.sinkCutoutOutline.visible = t < 0.52;
          this.sinkCutoutOutline.position.set(sx, r.topY + 0.002, sz);
          this.sinkCutoutOutline.scale.set(cu, 1, cu);
          if (t >= 0.32) this.fireOnce('cut_sink', () => this.callbacks.onSfx('router-cut', 0));
          if (t >= 0.44) {
            this.sinkCutoutRecess.visible = true;
            this.sinkCutoutRecess.position.set(sx, r.topY - 0.003, sz);
            const dropSink = easeOutCubic(clamp01((t - 0.44) / 0.16));
            for (const p of r.sinkMod.parts) {
              if (p.stage === 'countertop' && p.subIdx >= 2) {
                p.obj.visible = p.restVis;
                p.obj.position.set(p.restPos.x, p.restPos.y + (1 - dropSink) * 0.32, p.restPos.z);
              }
            }
          }
        }
      }

      // 0.62..0.98: Hob cutout + drop glass-ceramic induction cooktop over oven
      if (r.hobMod) {
        const hx = r.hobMod.mod.x * MM_TO_M;
        const hz = r.hobMod.mod.z * MM_TO_M + 0.015;
        if (t >= 0.62 && t < 0.65) {
          this.fireOnce('cam_hob', () =>
            this.callbacks.onCameraTarget({
              lookX: hx,
              lookY: r.topY + 0.04,
              lookZ: hz,
              azimuthRad: 0.32,
              radiusM: 1.45,
              heightOffsetM: 0.72,
            }),
          );
        }
        if (t >= 0.62) {
          const hu = clamp01((t - 0.62) / 0.16);
          this.hobCutoutOutline.visible = t < 0.85;
          this.hobCutoutOutline.position.set(hx, r.topY + 0.002, hz);
          this.hobCutoutOutline.scale.set(hu, 1, hu);
          if (t >= 0.64) this.fireOnce('cut_hob', () => this.callbacks.onSfx('router-cut', 1));
          if (t >= 0.76) {
            this.hobCutoutRecess.visible = true;
            this.hobCutoutRecess.position.set(hx, r.topY - 0.003, hz);
            const dropHob = easeOutCubic(clamp01((t - 0.76) / 0.18));
            this.hobGroup.visible = true;
            this.hobGroup.position.set(hx, r.topY + 0.006 + (1 - dropHob) * 0.32, hz);
          }
        }
      }
      return;
    }

    if (step.kind === 'shelves-cascade') {
      const shelfRecords: Array<{ p: AssemblyPartRecord; key: string }> = [];
      for (const e of this.entries) {
        this.setCarcassStateBeforeShelves(e);
        if (e.mod.hasSink) {
          for (const sp of e.parts) {
            if (sp.stage === 'countertop' && sp.subIdx >= 2) {
              sp.obj.visible = sp.restVis;
              sp.obj.position.copy(sp.restPos);
            }
          }
        }
        for (const p of e.parts) {
          if (p.stage === 'interior') {
            shelfRecords.push({ p, key: `${e.mod.id}_${p.subIdx}` });
          }
        }
      }
      const total = Math.max(1, shelfRecords.length);
      shelfRecords.forEach(({ p, key }, i) => {
        const start = (i / total) * 0.62;
        const u = clamp01((t - start) / 0.34);
        if (u <= 0) {
          p.obj.visible = false;
        } else {
          p.obj.visible = p.restVis;
          const e = easeOutCubic(u);
          p.obj.position.set(p.restPos.x, p.restPos.y + (1 - e) * 0.015, p.restPos.z + (1 - e) * 0.45);
          this.fireOnce(`sh_${key}`, () => this.callbacks.onSfx('shelf-slide', i));
        }
      });
      return;
    }

    if (step.kind === 'facades-hinges') {
      // Reveal all interior/shelves settled first
      for (const e of this.entries) {
        this.setCarcassStateBeforeShelves(e);
        for (const p of e.parts) {
          if (p.stage === 'interior' || (e.mod.hasSink && p.stage === 'countertop' && p.subIdx >= 2)) {
            p.obj.visible = p.restVis;
            p.obj.position.copy(p.restPos);
          }
          if (p.stage === 'facade' || p.obj.userData.isHandle) {
            p.obj.visible = false;
          }
        }
      }

      const n = Math.max(1, this.facadeSlots.length);
      this.facadeSlots.forEach((slot, idx) => {
        const start = (idx / n) * 0.78;
        const dur = Math.max(0.18, 1 / n + 0.08);
        const raw = (t - start) / dur;
        if (raw <= 0) {
          for (const hg of slot.hingeMeshes) hg.visible = false;
          if (slot.drawerBoxMesh) slot.drawerBoxMesh.visible = false;
          return;
        }
        const u = clamp01(raw);
        const e = easeOutCubic(u);

        // Camera glides gently toward active facade slot
        if (u < 0.25) {
          this.fireOnce(`cam_fac_${idx}`, () =>
            this.callbacks.onCameraTarget({
              lookX: slot.modEntry.mod.x * MM_TO_M,
              lookY: slot.modEntry.mod.y * MM_TO_M + slot.cyM,
              lookZ: slot.modEntry.mod.z * MM_TO_M + 0.15,
              azimuthRad: slot.sortX < this.kitchenBounds.cx ? -0.35 : 0.35,
              radiusM: 2.1,
              heightOffsetM: 0.42,
            }),
          );
        }

        if (slot.kind === 'door') {
          for (const hg of slot.hingeMeshes) {
            hg.visible = true;
            hg.scale.setScalar(0.5 + 0.5 * e);
          }
        }
        if (slot.drawerBoxMesh) {
          slot.drawerBoxMesh.visible = true;
          const restZ = (slot.drawerBoxMesh.userData.restZ as number) ?? 0;
          slot.drawerBoxMesh.position.z = restZ + (1 - e) * 0.46;
        }
        for (const mp of slot.meshes) {
          mp.obj.visible = mp.restVis;
          mp.obj.position.set(mp.restPos.x, mp.restPos.y, mp.restPos.z + (1 - e) * 0.46);
        }
        if (u > 0.62) {
          this.fireOnce(`fac_in_${idx}`, () =>
            this.callbacks.onSfx(slot.kind === 'drawer' ? 'shelf-slide' : 'facade-hinge', idx),
          );
        }
      });
      return;
    }

    if (step.kind === 'shared-plinth') {
      for (const s of this.facadeSlots) {
        for (const mp of s.meshes) {
          mp.obj.visible = mp.restVis;
          mp.obj.position.copy(mp.restPos);
        }
        for (const hg of s.hingeMeshes) hg.visible = true;
        if (s.drawerBoxMesh) {
          s.drawerBoxMesh.visible = true;
          s.drawerBoxMesh.position.z = (s.drawerBoxMesh.userData.restZ as number) ?? 0;
        }
      }
      if (this.lowerRowInfo) {
        const plinthSpan = this.entries
          .filter((e) => e.mod.hasPlinth && e.mod.y < 100)
          .reduce(
            (acc, e) => ({
              minX: Math.min(acc.minX, (e.mod.x - e.mod.w * 0.5) * MM_TO_M),
              maxX: Math.max(acc.maxX, (e.mod.x + e.mod.w * 0.5) * MM_TO_M),
            }),
            { minX: Infinity, maxX: -Infinity },
          );
        const w = Math.max(0.6, plinthSpan.maxX - plinthSpan.minX - 0.01);
        const cx = (plinthSpan.minX + plinthSpan.maxX) * 0.5;
        const u = easeOutCubic(t);
        this.sharedPlinthMesh.visible = true;
        this.sharedPlinthMesh.scale.set(w, 1, 1);
        this.sharedPlinthMesh.position.set(
          cx,
          0.05,
          this.lowerRowInfo.cz + this.lowerRowInfo.d * 0.5 - 0.08 + (1 - u) * 0.52,
        );
        if (u > 0.72) this.fireOnce('plinth_snap', () => this.callbacks.onSfx('carcass-lock', 2));
      }
      return;
    }

    if (step.kind === 'handles-all') {
      const u = easeOutCubic(t);
      for (const slot of this.facadeSlots) {
        for (const hp of slot.handles) {
          hp.obj.visible = hp.restVis;
          hp.obj.position.set(hp.restPos.x, hp.restPos.y, hp.restPos.z + (1 - u) * 0.38);
        }
      }
      if (u > 0.72) this.fireOnce('handles_snap', () => this.callbacks.onSfx('facade-hinge', 4));
      return;
    }

    if (step.kind === 'doors-wave') {
      // Keep handles visible & seated on restPos if closed
      const sorted = [...this.facadeSlots].sort((a, b) => a.sortX - b.sortX);
      const n = Math.max(1, sorted.length);
      sorted.forEach((slot, idx) => {
        if (slot.kind === 'sliding') return;
        const openStart = (idx / n) * 0.34;
        const closeStart = 0.54 + ((n - 1 - idx) / n) * 0.34;
        let openFactor = 0;
        if (t >= openStart && t < 0.52) {
          openFactor = easeOutCubic(clamp01((t - openStart) / 0.18));
          if (openFactor > 0.12) this.fireOnce(`w_open_${idx}`, () => this.callbacks.onSfx('door-open', idx));
        } else if (t >= 0.52 && t < closeStart) {
          openFactor = 1;
        } else if (t >= closeStart) {
          const cu = easeInOutCubic(clamp01((t - closeStart) / 0.16));
          openFactor = 1 - cu;
          if (cu > 0.7) this.fireOnce(`w_close_${idx}`, () => this.callbacks.onSfx('door-close', idx));
        }

        if (slot.kind === 'door') {
          const maxAng = THREE.MathUtils.degToRad(slot.hingeSide === 'left' ? -64 : 64);
          const ang = maxAng * openFactor;
          for (const mp of slot.meshes) {
            mp.obj.visible = mp.restVis;
            rotateAroundHingeY(mp.obj, mp.restPos, slot.hingeXM, slot.hingeZM, ang);
          }
          for (const hp of slot.handles) {
            hp.obj.visible = hp.restVis;
            rotateAroundHingeY(hp.obj, hp.restPos, slot.hingeXM, slot.hingeZM, ang);
          }
        } else if (slot.kind === 'drawer') {
          const pullM = openFactor * 0.27;
          for (const mp of slot.meshes) {
            mp.obj.visible = mp.restVis;
            mp.obj.position.set(mp.restPos.x, mp.restPos.y, mp.restPos.z + pullM);
          }
          for (const hp of slot.handles) {
            hp.obj.visible = hp.restVis;
            hp.obj.position.set(hp.restPos.x, hp.restPos.y, hp.restPos.z + pullM);
          }
          if (slot.drawerBoxMesh) {
            const rz = (slot.drawerBoxMesh.userData.restZ as number) ?? 0;
            slot.drawerBoxMesh.position.z = rz + pullM;
          }
        }
      });
      return;
    }

    // Ensure all doors & handles are cleanly closed for Stage Showcase
    for (const slot of this.facadeSlots) {
      for (const mp of slot.meshes) {
        mp.obj.visible = mp.restVis;
        mp.obj.position.copy(mp.restPos);
        mp.obj.rotation.set(0, 0, 0);
      }
      for (const hp of slot.handles) {
        hp.obj.visible = hp.restVis;
        hp.obj.position.copy(hp.restPos);
        hp.obj.rotation.set(0, 0, 0);
      }
      if (slot.drawerBoxMesh) {
        slot.drawerBoxMesh.visible = false;
      }
      for (const hg of slot.hingeMeshes) hg.visible = false;
    }

    if (step.kind === 'showcase-bevels') {
      // Macro close-up on bevels & uniform 3mm gaps, then dwell on hero 3/4 view
      if (t < 0.04) {
        this.fireOnce('cam_bev1', () =>
          this.callbacks.onCameraTarget({
            lookX: this.kitchenBounds.cx - 0.18,
            lookY: 0.72,
            lookZ: this.kitchenBounds.cz + 0.28,
            azimuthRad: -0.78,
            radiusM: 1.05,
            heightOffsetM: 0.14,
          }),
        );
      } else if (t >= 0.42 && t < 0.46) {
        this.fireOnce('cam_bev2', () =>
          this.callbacks.onCameraTarget({
            lookX: this.kitchenBounds.cx + 0.25,
            lookY: 1.38,
            lookZ: this.kitchenBounds.cz + 0.1,
            azimuthRad: 0.72,
            radiusM: 1.35,
            heightOffsetM: -0.1,
          }),
        );
      } else if (t >= 0.76 && t < 0.80) {
        this.fireOnce('cam_hero', () =>
          this.callbacks.onCameraTarget({
            lookX: this.kitchenBounds.cx,
            lookY: this.kitchenBounds.cy,
            lookZ: this.kitchenBounds.cz,
            azimuthRad: 0.52,
            radiusM: Math.max(2.6, this.kitchenBounds.span * 1.1),
            heightOffsetM: 0.42,
          }),
        );
      }
      return;
    }

    if (step.kind === 'showcase-lighting') {
      const presets: Array<{ id: SceneLuminaireType; name: string }> = [
        { id: 'grazing-raking', name: 'Скользящий боковой (рельеф и фаски)' },
        { id: 'studio-softbox', name: 'Студийный софтбокс (чистый глянец)' },
        { id: 'evening-gallery', name: 'Вечерняя галерея (LED-подсветка)' },
        { id: 'track-spots', name: 'Трековые софиты' },
      ];
      const slotIdx = Math.min(presets.length - 1, Math.floor(t * presets.length));
      this.fireOnce(`light_${slotIdx}`, () => {
        const pr = presets[slotIdx];
        this.callbacks.onSetLuminaire(pr.id, pr.name);
        this.callbacks.onSfx('light-switch', slotIdx);
        this.callbacks.onCameraTarget({
          lookX: this.kitchenBounds.cx,
          lookY: this.kitchenBounds.cy,
          lookZ: this.kitchenBounds.cz,
          azimuthRad: 0.44 - slotIdx * 0.26,
          radiusM: Math.max(2.45, this.kitchenBounds.span * 1.05),
          heightOffsetM: 0.38,
        });
      });
      return;
    }

    if (step.kind === 'showcase-decor') {
      const batchIdx = Math.min(this.decorBatches.length - 1, Math.floor(t * this.decorBatches.length));
      this.fireOnce(`decor_${batchIdx}`, () => {
        const b = this.decorBatches[batchIdx];
        if (this.lowerRowInfo) {
          const topMat = getFurnitureMaterial(b.primaryTopMatId, this.maxAnisotropy);
          this.sharedCountertopSlab.material = topMat;
          this.sharedBackStrip.material = topMat;
        }
        this.callbacks.onApplyDecorPatch(b);
        this.callbacks.onSfx('decor-swap', batchIdx);
        this.callbacks.onCameraTarget({
          lookX: this.kitchenBounds.cx,
          lookY: this.kitchenBounds.cy,
          lookZ: this.kitchenBounds.cz,
          azimuthRad: -0.35 + batchIdx * 0.34,
          radiusM: Math.max(2.6, this.kitchenBounds.span * 1.1),
          heightOffsetM: 0.46,
        });
      });
      return;
    }

    if (step.kind === 'fade-out') {
      if (t < 0.08) {
        this.fireOnce('cam_out', () =>
          this.callbacks.onCameraTarget({
            lookX: this.kitchenBounds.cx,
            lookY: this.kitchenBounds.cy,
            lookZ: this.kitchenBounds.cz,
            azimuthRad: 0.38,
            radiusM: Math.max(3.1, this.kitchenBounds.span * 1.32),
            heightOffsetM: 0.58,
          }),
        );
      }
      const fade = easeInOutCubic(clamp01((t - 0.18) / 0.82));
      this.callbacks.onFadeOut(fade);
    }
  }

  public dispose(): void {
    for (const db of this.drawerBoxMeshes) db.parent?.remove(db);
    for (const hg of this.hingePropGroups) hg.parent?.remove(hg);
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
  }
}
