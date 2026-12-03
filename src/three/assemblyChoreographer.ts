import * as THREE from 'three';
import { SceneModule } from '../types/furniture';
import { AssemblySfxKind, AssemblyVisualPhase } from '../types/recording';
import { AssemblyPartStage } from './furnitureBuilder';

const MM_TO_M = 0.001;

// Pre-allocated scratch helpers (zero GC inside animation tick)
const _vA = new THREE.Vector3();

export interface AssemblyPartRecord {
  obj: THREE.Object3D;
  stage: AssemblyPartStage;
  subIdx: number;
  restPos: THREE.Vector3;
  restScale: THREE.Vector3;
  restVis: boolean;
}

export interface AssemblyBoltSlot {
  x: number;
  y: number;
  z: number;
  side: 'left' | 'right';
}

export interface AssemblyNailSlot {
  x: number;
  y: number;
  z: number;
}

export interface CameraOrbitPose {
  lookX: number;
  lookY: number;
  lookZ: number;
  azimuthRad: number; // 0 = +Z front, +PI/2 = +X right, PI = -Z back, -PI/2 = -X left
  radiusM: number;
  heightOffsetM: number;
  fovDeg?: number;
  rollDeg?: number;
  damping?: number;
}

export interface ModuleAssemblyPlan {
  mod: SceneModule;
  group: THREE.Group;
  parts: AssemblyPartRecord[];
  stageXMm: number;
  stageYMm: number;
  stageZMm: number;
  finalXMm: number;
  finalYMm: number;
  finalZMm: number;
  finalRotDeg: number;
  spanM: number;
  hasScrews: boolean;
  hasBack: boolean;
  hasInterior: boolean;
  hasFacades: boolean;
  isStandaloneBoard: boolean;
  bolts: AssemblyBoltSlot[];
  nails: AssemblyNailSlot[];
}

export interface PhaseTimingEntry {
  phase: AssemblyVisualPhase;
  durationMs: number;
}

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function collectModuleAssemblyParts(group: THREE.Group): AssemblyPartRecord[] {
  const records: AssemblyPartRecord[] = [];
  for (const child of group.children) {
    let stage = child.userData.assemblyStage as AssemblyPartStage | undefined;
    if (!stage) {
      const role = child.userData.partRole as string | undefined;
      stage = role === 'top' ? 'countertop' : role === 'front' ? 'facade' : 'interior';
    }
    const subIdx = (child.userData.assemblySubIndex as number | undefined) ?? 0;
    records.push({
      obj: child,
      stage,
      subIdx,
      restPos: child.position.clone(),
      restScale: child.scale.clone(),
      restVis: child.visible,
    });
  }
  return records;
}

export function restoreModuleAssemblyParts(parts: AssemblyPartRecord[]): void {
  for (const p of parts) {
    p.obj.position.copy(p.restPos);
    p.obj.scale.copy(p.restScale);
    p.obj.visible = p.restVis;
  }
}

export function computeFastenersForModule(mod: SceneModule): {
  bolts: AssemblyBoltSlot[];
  nails: AssemblyNailSlot[];
} {
  const W = mod.w;
  const H = mod.h;
  const D = mod.d;
  const t = mod.thickness || 16;

  if (mod.kind === 'desk') {
    const topThick = Math.max(22, t);
    const legH = H - topThick;
    const pedW = mod.drawerCount > 0 ? Math.min(400, W * 0.35) : 0;
    const pedX = pedW > 0 ? W / 2 - pedW / 2 - 10 : W / 2 - t / 2 - 10;
    const leftX = (-W / 2 + 10) * MM_TO_M;
    const rightX = (pedW > 0 ? pedX + pedW / 2 : W / 2 - 10) * MM_TO_M;
    const topScrewY = (H - topThick / 2) * MM_TO_M;
    const botScrewY = (t / 2 + 40) * MM_TO_M;
    const zF = (D * 0.28) * MM_TO_M;
    const zB = (-D * 0.28) * MM_TO_M;
    const bolts: AssemblyBoltSlot[] = [
      { x: leftX, y: topScrewY, z: zF, side: 'left' },
      { x: leftX, y: topScrewY, z: zB, side: 'left' },
      ...(pedW > 0
        ? [
            { x: rightX, y: botScrewY, z: zF, side: 'right' as const },
            { x: rightX, y: botScrewY, z: zB, side: 'right' as const },
          ]
        : []),
      { x: rightX, y: topScrewY, z: zF, side: 'right' },
      { x: rightX, y: topScrewY, z: zB, side: 'right' },
    ];
    const backZ = (-D / 2 + 40 - t / 2) * MM_TO_M;
    const apronY = (H - topThick - 170) * MM_TO_M;
    const nails: AssemblyNailSlot[] = [
      { x: (-W * 0.36) * MM_TO_M, y: apronY + 0.06, z: backZ },
      { x: (W * 0.36) * MM_TO_M, y: apronY + 0.06, z: backZ },
      { x: (-W * 0.36) * MM_TO_M, y: apronY - 0.06, z: backZ },
      { x: (W * 0.36) * MM_TO_M, y: apronY - 0.06, z: backZ },
    ];
    void legH;
    return { bolts, nails };
  }

  const plinthH = mod.hasPlinth ? 100 : 0;
  const topThick = mod.hasCountertop ? 38 : 0;
  const carcassH = Math.max(120, H - plinthH - topThick);
  const carcassD = mod.hasCountertop
    ? Math.max(200, D - 35)
    : D - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
  const carcassCenterZ = mod.hasCountertop ? -12 : -9;
  const carcassBaseY = plinthH;

  const leftWallX = (-W / 2) * MM_TO_M;
  const rightWallX = (W / 2) * MM_TO_M;
  const botScrewY = (carcassBaseY + t / 2) * MM_TO_M;
  const topScrewY = (carcassBaseY + carcassH - t / 2) * MM_TO_M;
  const zFront = mod.hasCountertop
    ? (carcassCenterZ + carcassD / 2 - 45) * MM_TO_M
    : (carcassCenterZ + carcassD * 0.34) * MM_TO_M;
  const zBack = mod.hasCountertop
    ? (carcassCenterZ - carcassD / 2 + 45) * MM_TO_M
    : (carcassCenterZ - carcassD * 0.34) * MM_TO_M;

  const bolts: AssemblyBoltSlot[] = [
    { x: leftWallX, y: botScrewY, z: zFront, side: 'left' },
    { x: leftWallX, y: botScrewY, z: zBack, side: 'left' },
    { x: leftWallX, y: topScrewY, z: zFront, side: 'left' },
    { x: leftWallX, y: topScrewY, z: zBack, side: 'left' },
    { x: rightWallX, y: botScrewY, z: zFront, side: 'right' },
    { x: rightWallX, y: botScrewY, z: zBack, side: 'right' },
    { x: rightWallX, y: topScrewY, z: zFront, side: 'right' },
    { x: rightWallX, y: topScrewY, z: zBack, side: 'right' },
  ];

  const backFaceZ = (carcassCenterZ - carcassD / 2) * MM_TO_M;
  const xSpan = Math.max(60, W - t * 2) * 0.42 * MM_TO_M;
  const yLow = (carcassBaseY + t * 0.7) * MM_TO_M;
  const yMid = (carcassBaseY + carcassH * 0.5) * MM_TO_M;
  const yHigh = (carcassBaseY + carcassH - t * 0.7) * MM_TO_M;

  const nails: AssemblyNailSlot[] = [
    { x: -xSpan, y: yHigh, z: backFaceZ },
    { x: 0, y: yHigh, z: backFaceZ },
    { x: xSpan, y: yHigh, z: backFaceZ },
    { x: xSpan, y: yMid, z: backFaceZ },
    { x: xSpan, y: yLow, z: backFaceZ },
    { x: 0, y: yLow, z: backFaceZ },
    { x: -xSpan, y: yLow, z: backFaceZ },
    { x: -xSpan, y: yMid, z: backFaceZ },
  ];

  return { bolts, nails };
}

export class AssemblyHardwareVisuals {
  public readonly root: THREE.Group;
  private readonly boltGroups: THREE.Group[] = [];
  private readonly nailGroups: THREE.Group[] = [];
  private readonly stageRing: THREE.Mesh;
  private readonly stageDisc: THREE.Mesh;
  private readonly stageCross: THREE.LineSegments;
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'assemblyChoreographerRoot';
    this.root.visible = false;

    // 1. CAD floor assembly turntable pad at center of room
    const ringGeo = new THREE.RingGeometry(0.46, 0.5, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stageRing = new THREE.Mesh(ringGeo, ringMat);
    this.stageRing.position.y = 0.004;

    const discGeo = new THREE.CircleGeometry(0.46, 48);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.07,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stageDisc = new THREE.Mesh(discGeo, discMat);
    this.stageDisc.position.y = 0.003;

    const crossGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.56, 0.005, 0),
      new THREE.Vector3(0.56, 0.005, 0),
      new THREE.Vector3(0, 0.005, -0.56),
      new THREE.Vector3(0, 0.005, 0.56),
    ]);
    const crossMat = new THREE.LineBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.35,
    });
    this.stageCross = new THREE.LineSegments(crossGeo, crossMat);
    this.root.add(this.stageDisc, this.stageRing, this.stageCross);
    this.sharedGeos.push(ringGeo, discGeo, crossGeo);
    this.sharedMats.push(ringMat, discMat, crossMat);

    // 2. Shared metallic zinc/steel materials for Euro-screws (Конфирматы) & Nails
    const zincMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.88,
      roughness: 0.22,
    });
    const darkHexMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.55,
      roughness: 0.45,
    });
    const brassNailMat = new THREE.MeshStandardMaterial({
      color: 0xd9a441,
      metalness: 0.85,
      roughness: 0.26,
    });
    this.sharedMats.push(zincMat, darkHexMat, brassNailMat);

    // Build Euro-Screw geometries oriented along +X axis (head on -X, tip on +X)
    const shankGeo = new THREE.CylinderGeometry(0.0042, 0.0038, 0.048, 12);
    shankGeo.rotateZ(-Math.PI / 2);
    shankGeo.translate(0.024, 0, 0);

    const headGeo = new THREE.CylinderGeometry(0.0086, 0.0048, 0.007, 14);
    headGeo.rotateZ(-Math.PI / 2);
    headGeo.translate(0.001, 0, 0);

    const hexGeo = new THREE.CylinderGeometry(0.0044, 0.0044, 0.003, 6);
    hexGeo.rotateZ(-Math.PI / 2);
    hexGeo.translate(-0.0028, 0, 0);

    const threadGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 0.0022, 12);
    threadGeo.rotateZ(-Math.PI / 2);

    this.sharedGeos.push(shankGeo, headGeo, hexGeo, threadGeo);

    for (let i = 0; i < 8; i++) {
      const screwGrp = new THREE.Group();
      const shank = new THREE.Mesh(shankGeo, zincMat);
      const head = new THREE.Mesh(headGeo, zincMat);
      const hex = new THREE.Mesh(hexGeo, darkHexMat);
      screwGrp.add(shank, head, hex);
      for (let tIdx = 0; tIdx < 4; tIdx++) {
        const ring = new THREE.Mesh(threadGeo, zincMat);
        ring.position.x = 0.015 + tIdx * 0.0085;
        screwGrp.add(ring);
      }
      screwGrp.visible = false;
      this.boltGroups.push(screwGrp);
      this.root.add(screwGrp);
    }

    // Build Nail geometries oriented along +Z (head on -Z, tip on +Z)
    const nailShaftGeo = new THREE.CylinderGeometry(0.0018, 0.0012, 0.026, 8);
    nailShaftGeo.rotateX(Math.PI / 2);
    nailShaftGeo.translate(0, 0, 0.013);

    const nailHeadGeo = new THREE.CylinderGeometry(0.0056, 0.0056, 0.0025, 12);
    nailHeadGeo.rotateX(Math.PI / 2);
    nailHeadGeo.translate(0, 0, -0.0012);

    this.sharedGeos.push(nailShaftGeo, nailHeadGeo);

    for (let i = 0; i < 8; i++) {
      const nailGrp = new THREE.Group();
      const shaft = new THREE.Mesh(nailShaftGeo, zincMat);
      const nHead = new THREE.Mesh(nailHeadGeo, brassNailMat);
      nailGrp.add(shaft, nHead);
      nailGrp.visible = false;
      this.nailGroups.push(nailGrp);
      this.root.add(nailGrp);
    }
  }

  public positionStagePad(stageXM: number, stageZM: number, modW: number, modD: number): void {
    const scale = Math.max(0.75, Math.min(2.2, Math.max(modW, modD) * MM_TO_M * 1.15));
    this.stageRing.position.set(stageXM, 0.004, stageZM);
    this.stageDisc.position.set(stageXM, 0.003, stageZM);
    this.stageCross.position.set(stageXM, 0.004, stageZM);
    this.stageRing.scale.set(scale, 1, scale);
    this.stageDisc.scale.set(scale, 1, scale);
    this.stageCross.scale.set(scale, 1, scale);
  }

  public hideAllFasteners(): void {
    for (const b of this.boltGroups) b.visible = false;
    for (const n of this.nailGroups) n.visible = false;
  }

  public updateScrews(
    plan: ModuleAssemblyPlan,
    side: 'left' | 'right',
    phaseT: number,
    keepPrevLeftSeated: boolean,
    firedBolts: Set<number>,
    onSfx?: (sfx: AssemblySfxKind, variant?: number) => void,
  ): void {
    const stX = plan.stageXMm * MM_TO_M;
    const stY = plan.stageYMm * MM_TO_M;
    const stZ = plan.stageZMm * MM_TO_M;

    const sideIndices: number[] = [];
    plan.bolts.forEach((slot, idx) => {
      if (slot.side === side) sideIndices.push(idx);
    });

    plan.bolts.forEach((slot, idx) => {
      const grp = this.boltGroups[idx];
      if (!grp) return;
      const dir = slot.side === 'left' ? 1 : -1;

      if (slot.side !== side) {
        if (keepPrevLeftSeated && slot.side === 'left') {
          grp.visible = true;
          grp.position.set(stX + slot.x - dir * 0.0018, stY + slot.y, stZ + slot.z);
          grp.rotation.set(0, slot.side === 'left' ? 0 : Math.PI, 0);
        } else {
          grp.visible = false;
        }
        return;
      }

      const localIdx = sideIndices.indexOf(idx);
      const count = Math.max(1, sideIndices.length);
      const stepWindow = 0.52 / count;
      const startT = localIdx * stepWindow;
      const durT = 0.42;
      const rawU = (phaseT - startT) / durT;

      if (rawU < 0) {
        grp.visible = false;
        return;
      }
      const u = clamp01(rawU);
      if (rawU >= 0.02 && !firedBolts.has(idx)) {
        firedBolts.add(idx);
        onSfx?.('euro-screw', idx);
      }

      grp.visible = true;
      const travelM = (1 - easeOutCubic(u)) * 0.095;
      grp.position.set(stX + slot.x - dir * (travelM + 0.0018), stY + slot.y, stZ + slot.z);
      // Spin around X axis while screwing in
      const spin = u * Math.PI * 10;
      grp.rotation.set(spin, slot.side === 'left' ? 0 : Math.PI, 0);
    });
  }

  public updateNails(
    plan: ModuleAssemblyPlan,
    phaseT: number,
    firedNails: Set<number>,
    onSfx?: (sfx: AssemblySfxKind, variant?: number) => void,
  ): void {
    const stX = plan.stageXMm * MM_TO_M;
    const stY = plan.stageYMm * MM_TO_M;
    const stZ = plan.stageZMm * MM_TO_M;

    // Nails drive in during phaseT = 0.38..0.95 after HDF back arrives
    const count = Math.max(1, plan.nails.length);
    plan.nails.forEach((slot, idx) => {
      const grp = this.nailGroups[idx];
      if (!grp) return;
      const startT = 0.36 + (idx / count) * 0.46;
      const durT = 0.14;
      const rawU = (phaseT - startT) / durT;
      if (rawU < 0) {
        grp.visible = false;
        return;
      }
      const u = clamp01(rawU);
      if (rawU >= 0.08 && !firedNails.has(idx)) {
        firedNails.add(idx);
        onSfx?.('hammer-nail', idx);
      }
      grp.visible = true;
      // Quick two-tap hammer step drive along +Z into the back panel (-Z offset shrinking to 0)
      const stepTravel =
        u < 0.45
          ? 0.032 - (u / 0.45) * 0.017
          : 0.015 - ((u - 0.45) / 0.55) * 0.015;
      grp.position.set(stX + slot.x, stY + slot.y, stZ + slot.z - stepTravel - 0.002);
      grp.rotation.set(0, 0, 0);
    });
  }

  public dispose(): void {
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
  }
}

export function buildPhaseSchedule(plan: ModuleAssemblyPlan): PhaseTimingEntry[] {
  if (plan.isStandaloneBoard) {
    const out: PhaseTimingEntry[] = [{ phase: 'approach-carcass', durationMs: 1100 }];
    if (plan.hasInterior) out.push({ phase: 'interior', durationMs: 850 });
    out.push({ phase: 'dock-module', durationMs: 900 });
    return out;
  }

  const schedule: PhaseTimingEntry[] = [
    { phase: 'approach-carcass', durationMs: 1500 },
    { phase: 'lock-carcass', durationMs: 560 },
  ];
  if (plan.hasScrews) {
    schedule.push({ phase: 'screw-left', durationMs: 1120 });
    schedule.push({ phase: 'screw-right', durationMs: 1120 });
  }
  if (plan.hasBack) {
    schedule.push({ phase: 'back-panel', durationMs: 1450 });
  }
  if (plan.hasInterior) {
    schedule.push({ phase: 'interior', durationMs: 1100 });
  }
  if (plan.hasFacades) {
    schedule.push({ phase: 'facades', durationMs: 1120 });
  }
  schedule.push({ phase: 'dock-module', durationMs: 950 });
  return schedule;
}

export function getIdealCameraPoseForPhase(
  plan: ModuleAssemblyPlan,
  phase: AssemblyVisualPhase,
): CameraOrbitPose {
  const stX = plan.stageXMm * MM_TO_M;
  const stY = (plan.stageYMm + plan.mod.h * 0.5) * MM_TO_M;
  const stZ = plan.stageZMm * MM_TO_M;
  const baseDist = Math.max(1.45, plan.spanM * 2.1);

  switch (phase) {
    case 'approach-carcass':
      return {
        lookX: stX,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: -0.52,
        radiusM: baseDist * 1.15,
        heightOffsetM: baseDist * 0.44,
      };
    case 'lock-carcass':
      return {
        lookX: stX,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: -0.45,
        radiusM: baseDist * 1.02,
        heightOffsetM: baseDist * 0.36,
      };
    case 'screw-left':
      return {
        lookX: stX - plan.mod.w * 0.25 * MM_TO_M,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: -1.04,
        radiusM: baseDist * 0.88,
        heightOffsetM: baseDist * 0.28,
      };
    case 'screw-right':
      return {
        lookX: stX + plan.mod.w * 0.25 * MM_TO_M,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: 1.04,
        radiusM: baseDist * 0.88,
        heightOffsetM: baseDist * 0.28,
      };
    case 'back-panel':
      return {
        lookX: stX,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: Math.PI - 0.34,
        radiusM: baseDist * 1.04,
        heightOffsetM: baseDist * 0.38,
      };
    case 'interior':
      return {
        lookX: stX,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: 0.38,
        radiusM: baseDist * 1.0,
        heightOffsetM: baseDist * 0.32,
      };
    case 'facades':
      return {
        lookX: stX,
        lookY: stY,
        lookZ: stZ,
        azimuthRad: 0.56,
        radiusM: baseDist * 1.05,
        heightOffsetM: baseDist * 0.34,
      };
    case 'dock-module': {
      const fx = plan.finalXMm * MM_TO_M;
      const fy = (plan.finalYMm + plan.mod.h * 0.5) * MM_TO_M;
      const fz = plan.finalZMm * MM_TO_M;
      const midDist = Math.max(baseDist * 1.38, _vA.set(fx - stX, fy - stY, fz - stZ).length() * 0.95 + 1.15);
      return {
        lookX: (stX + fx) * 0.5,
        lookY: Math.max(stY, fy) * 0.88,
        lookZ: (stZ + fz) * 0.5,
        azimuthRad: 0.48,
        radiusM: Math.min(4.6, midDist),
        heightOffsetM: Math.min(2.1, midDist * 0.46),
      };
    }
  }
}

export interface PhaseFrameTracker {
  firedPartSlides: Set<string>;
  firedCarcassLock: boolean;
  firedBolts: Set<number>;
  firedNails: Set<number>;
  firedInterior: Set<number>;
  firedFacades: Set<number>;
  firedDock: boolean;
}

export function applyAssemblyPhaseFrame(
  plan: ModuleAssemblyPlan,
  hw: AssemblyHardwareVisuals,
  phase: AssemblyVisualPhase,
  phaseT: number,
  tracker: PhaseFrameTracker,
  onSfx?: (sfx: AssemblySfxKind, variant?: number) => void,
): void {
  const { mod, group, parts } = plan;
  const stX = plan.stageXMm * MM_TO_M;
  const stY = plan.stageYMm * MM_TO_M;
  const stZ = plan.stageZMm * MM_TO_M;

  // Determine which stages are already settled prior to current phase
  const stageDoneOrder: Record<AssemblyVisualPhase, number> = {
    'approach-carcass': 0,
    'lock-carcass': 1,
    'screw-left': 2,
    'screw-right': 3,
    'back-panel': 4,
    interior: 5,
    facades: 6,
    'dock-module': 7,
  };
  const orderIdx = stageDoneOrder[phase];

  // Set group root transform (centered in room until dock-module)
  if (phase !== 'dock-module') {
    group.position.set(stX, stY, stZ);
    group.rotation.set(0, 0, 0);
  } else {
    const e = easeInOutCubic(phaseT);
    const fx = plan.finalXMm * MM_TO_M;
    const fy = plan.finalYMm * MM_TO_M;
    const fz = plan.finalZMm * MM_TO_M;
    const lift = Math.sin(e * Math.PI) * 0.08;
    group.position.set(
      THREE.MathUtils.lerp(stX, fx, e),
      THREE.MathUtils.lerp(stY, fy, e) + lift,
      THREE.MathUtils.lerp(stZ, fz, e),
    );
    group.rotation.set(0, THREE.MathUtils.degToRad(THREE.MathUtils.lerp(0, plan.finalRotDeg, e)), 0);
    if (e >= 0.86 && !tracker.firedDock) {
      tracker.firedDock = true;
      onSfx?.('module-install', 0);
    }
  }

  // Max sub-index per interior & facade for stagger timing
  let maxIntIdx = 0;
  let maxFacIdx = 0;
  for (const p of parts) {
    if (p.stage === 'interior' && p.subIdx > maxIntIdx) maxIntIdx = p.subIdx;
    if (p.stage === 'facade' && p.subIdx > maxFacIdx) maxFacIdx = p.subIdx;
  }

  // Apply per-part positions & visibility
  for (const p of parts) {
    const { obj, stage, subIdx, restPos, restScale, restVis } = p;
    obj.scale.copy(restScale);

    if (phase === 'dock-module') {
      obj.position.copy(restPos);
      obj.visible = restVis;
      continue;
    }

    if (stage === 'plinth' || stage === 'bottom' || stage === 'side-left' || stage === 'side-right' || stage === 'roof') {
      if (phase === 'approach-carcass') {
        if (stage === 'plinth') {
          const u = clamp01(phaseT / 0.35);
          obj.visible = restVis && phaseT > 0.01;
          obj.position.set(restPos.x, restPos.y, restPos.z + (1 - easeOutCubic(u)) * 0.7);
          if (u > 0.15 && !tracker.firedPartSlides.has('plinth')) {
            tracker.firedPartSlides.add('plinth');
            onSfx?.('part-slide', 0);
          }
        } else if (stage === 'bottom') {
          const u = clamp01(phaseT / 0.42);
          obj.visible = restVis;
          const e = easeOutCubic(u);
          obj.position.set(
            restPos.x,
            restPos.y + (1 - e) * 0.06,
            restPos.z + (1 - e) * 0.95,
          );
          if (u > 0.18 && !tracker.firedPartSlides.has('bottom')) {
            tracker.firedPartSlides.add('bottom');
            onSfx?.('part-slide', 1);
          }
        } else if (stage === 'side-left') {
          const u = clamp01((phaseT - 0.24) / 0.42);
          obj.visible = restVis && phaseT >= 0.22;
          const e = easeOutCubic(u);
          const hoverOut = plan.isStandaloneBoard ? 0 : 0.12;
          obj.position.set(restPos.x - hoverOut - (1 - e) * 0.72, restPos.y, restPos.z);
          if (u > 0.12 && !tracker.firedPartSlides.has('side-left')) {
            tracker.firedPartSlides.add('side-left');
            onSfx?.('part-slide', 2);
          }
        } else if (stage === 'side-right') {
          const u = clamp01((phaseT - 0.34) / 0.42);
          obj.visible = restVis && phaseT >= 0.32;
          const e = easeOutCubic(u);
          const hoverOut = plan.isStandaloneBoard ? 0 : 0.12;
          obj.position.set(restPos.x + hoverOut + (1 - e) * 0.72, restPos.y, restPos.z);
          if (u > 0.12 && !tracker.firedPartSlides.has('side-right')) {
            tracker.firedPartSlides.add('side-right');
            onSfx?.('part-slide', 3);
          }
        } else {
          // roof / top
          const u = clamp01((phaseT - 0.54) / 0.42);
          obj.visible = restVis && phaseT >= 0.52;
          const e = easeOutCubic(u);
          const hoverUp = plan.isStandaloneBoard ? 0 : 0.12;
          obj.position.set(restPos.x, restPos.y + hoverUp + (1 - e) * 0.48, restPos.z);
          if (u > 0.12 && !tracker.firedPartSlides.has('roof')) {
            tracker.firedPartSlides.add('roof');
            onSfx?.('part-slide', 4);
          }
        }
      } else if (phase === 'lock-carcass') {
        obj.visible = restVis;
        const e = easeInOutCubic(phaseT);
        if (stage === 'side-left') {
          obj.position.set(restPos.x - (1 - e) * 0.12, restPos.y, restPos.z);
        } else if (stage === 'side-right') {
          obj.position.set(restPos.x + (1 - e) * 0.12, restPos.y, restPos.z);
        } else if (stage === 'roof') {
          obj.position.set(restPos.x, restPos.y + (1 - e) * 0.12, restPos.z);
        } else {
          obj.position.copy(restPos);
        }
        if (phaseT >= 0.78 && !tracker.firedCarcassLock) {
          tracker.firedCarcassLock = true;
          onSfx?.('carcass-lock', 0);
        }
      } else {
        obj.visible = restVis;
        obj.position.copy(restPos);
      }
      continue;
    }

    if (stage === 'back') {
      if (orderIdx < 4) {
        obj.visible = false;
      } else if (phase === 'back-panel') {
        const u = clamp01(phaseT / 0.38);
        obj.visible = restVis && phaseT >= 0.04;
        const e = easeOutCubic(u);
        obj.position.set(restPos.x, restPos.y, restPos.z - (1 - e) * 0.65);
        if (u > 0.15 && !tracker.firedPartSlides.has('back')) {
          tracker.firedPartSlides.add('back');
          onSfx?.('part-slide', 2);
        }
        if (u >= 0.96 && !tracker.firedPartSlides.has('back-seat')) {
          tracker.firedPartSlides.add('back-seat');
          onSfx?.('carcass-lock', 1);
        }
      } else {
        obj.visible = restVis;
        obj.position.copy(restPos);
      }
      continue;
    }

    if (stage === 'interior') {
      if (orderIdx < 5) {
        obj.visible = false;
      } else if (phase === 'interior') {
        const spanCount = Math.max(1, maxIntIdx + 1);
        const startT = Math.min(0.6, (subIdx / spanCount) * 0.56);
        const rawU = (phaseT - startT) / 0.42;
        if (rawU < 0) {
          obj.visible = false;
        } else {
          obj.visible = restVis;
          const e = easeOutCubic(clamp01(rawU));
          obj.position.set(restPos.x, restPos.y + (1 - e) * 0.015, restPos.z + (1 - e) * 0.55);
          if (rawU > 0.12 && !tracker.firedInterior.has(subIdx)) {
            tracker.firedInterior.add(subIdx);
            onSfx?.('shelf-slide', subIdx);
          }
        }
      } else {
        obj.visible = restVis;
        obj.position.copy(restPos);
      }
      continue;
    }

    if (stage === 'facade') {
      if (orderIdx < 6) {
        obj.visible = false;
      } else if (phase === 'facades') {
        const spanCount = Math.max(1, maxFacIdx + 1);
        const startT = Math.min(0.45, (subIdx / spanCount) * 0.42);
        const rawU = (phaseT - startT) / 0.48;
        if (rawU < 0) {
          obj.visible = false;
        } else {
          obj.visible = restVis;
          const e = easeOutCubic(clamp01(rawU));
          obj.position.set(restPos.x, restPos.y, restPos.z + (1 - e) * 0.48);
          if (rawU > 0.72 && !tracker.firedFacades.has(subIdx)) {
            tracker.firedFacades.add(subIdx);
            onSfx?.('facade-hinge', subIdx);
          }
        }
      } else {
        obj.visible = restVis;
        obj.position.copy(restPos);
      }
      continue;
    }

    if (stage === 'countertop') {
      if (plan.isStandaloneBoard) {
        if (phase === 'approach-carcass') {
          const u = clamp01(phaseT / 0.65);
          obj.visible = restVis;
          const e = easeOutCubic(u);
          obj.position.set(restPos.x, restPos.y + (1 - e) * 0.12, restPos.z + (1 - e) * 0.9);
          if (u > 0.2 && !tracker.firedPartSlides.has('top-board')) {
            tracker.firedPartSlides.add('top-board');
            onSfx?.('part-slide', 1);
          }
        } else {
          obj.visible = restVis;
          obj.position.copy(restPos);
        }
      } else if (orderIdx < 6) {
        obj.visible = false;
      } else if (phase === 'facades') {
        const startT = 0.44;
        const rawU = (phaseT - startT) / 0.52;
        if (rawU < 0) {
          obj.visible = false;
        } else {
          obj.visible = restVis;
          const e = easeOutCubic(clamp01(rawU));
          obj.position.set(restPos.x, restPos.y + (1 - e) * 0.36, restPos.z);
          if (rawU > 0.82 && !tracker.firedPartSlides.has('countertop-lock')) {
            tracker.firedPartSlides.add('countertop-lock');
            onSfx?.('carcass-lock', 2);
          }
        }
      } else {
        obj.visible = restVis;
        obj.position.copy(restPos);
      }
    }
  }

  // Update 3D Fasteners (Euro-Screws & Nails)
  hw.positionStagePad(stX, stZ, mod.w, mod.d);
  if (phase === 'screw-left') {
    hw.updateScrews(plan, 'left', phaseT, false, tracker.firedBolts, onSfx);
  } else if (phase === 'screw-right') {
    hw.updateScrews(plan, 'right', phaseT, true, tracker.firedBolts, onSfx);
  } else if (phase === 'back-panel') {
    hw.hideAllFasteners();
    hw.updateNails(plan, phaseT, tracker.firedNails, onSfx);
  } else {
    hw.hideAllFasteners();
  }
}
