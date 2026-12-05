import React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
} from '../../three/assemblyChoreographer';
import { SceneModule } from '../../types/furniture';
import { AssemblySfxKind, AssemblyVisualPhase } from '../../types/recording';
import { getRoomBounds } from '../../utils/roomGeometry';
import { MM_TO_M, SceneEngineState, SceneViewportProps } from './sceneViewportTypes';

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

export interface AssemblyRunnerParams {
  scene: THREE.Scene;
  perspCam: THREE.PerspectiveCamera;
  controls: OrbitControls;
  moduleMeshes: Map<string, THREE.Group>;
  engineRef: React.MutableRefObject<SceneEngineState | null>;
  propsRef: React.MutableRefObject<SceneViewportProps>;
  onRequestRender: () => void;
}

export function createAssemblyRunner({
  scene,
  perspCam,
  controls,
  moduleMeshes,
  engineRef,
  propsRef,
  onRequestRender,
}: AssemblyRunnerParams) {
  const assemblyHw = new AssemblyHardwareVisuals();
  scene.add(assemblyHw.root);

  const camOrbit: SceneEngineState['camOrbit'] = {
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

  let assemblySession: ActiveAssemblySession | null = null;
  let lastAssemblyStepAt = 0;

  const setCamOrbitTarget: SceneEngineState['setCamOrbitTarget'] = (pose) => {
    if (!camOrbit.active) {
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
    onRequestRender();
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
            restoreModuleAssemblyParts(s.plan.parts);
            s.plan.group.position.set(
              s.plan.finalXMm * MM_TO_M,
              s.plan.finalYMm * MM_TO_M,
              s.plan.finalZMm * MM_TO_M,
            );
            s.plan.group.rotation.set(0, THREE.MathUtils.degToRad(s.plan.finalRotDeg), 0);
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
        onRequestRender();
      };
      tryBindGroup();
    });
  };

  return {
    assemblyHw,
    camOrbit,
    setCamOrbitTarget,
    clearAssembly,
    stepAssemblyTick,
    startAssemblyForModule,
    getActiveAssemblyModuleId: () => assemblySession?.moduleId ?? null,
    isAssemblingModule: (id: string) => assemblySession?.moduleId === id,
  };
}
