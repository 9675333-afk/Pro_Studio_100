import React from 'react';
import * as THREE from 'three';
import { sharedSectionClipPlanes } from '../../three/proceduralTextures';
import { CustomDimension, DimToolMode, SceneModule, SectionConfig } from '../../types/furniture';
import { getRoomPolygon, snapToNearestWall } from '../../utils/roomGeometry';
import {
  computeInteriorFillChain,
  computeNeighborInteriorFillDims,
  computeRapidModuleOverallDim,
  computeRowLevelOverallDims,
} from '../../utils/sectionMath';
import {
  findCollisions,
  findSnapSwapCandidate,
  getModuleBounds,
  resolveBlockedDragPosition,
  snapPosition,
} from '../../utils/snapEngine';
import {
  playDimensionCascadeNote,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
  playToolExitClick,
} from '../../utils/soundFx';
import {
  ContextMenuState,
  M_TO_MM,
  MM_TO_M,
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  PendingSwapPromptState,
  RadialMenuState,
  SceneEngineState,
  SceneViewportProps,
} from './sceneViewportTypes';

export interface SceneMenuActions {
  openRadialAt: (clientX: number, clientY: number) => void;
  cancelActiveDraft: () => boolean;
  commitChainIfReady: () => boolean;
}

export interface ViewportPointerHandlersParams {
  domElement: HTMLCanvasElement;
  engineRef: React.MutableRefObject<SceneEngineState | null>;
  propsRef: React.MutableRefObject<SceneViewportProps>;
  lastPointerPosRef: React.MutableRefObject<{ x: number; y: number } | null>;
  preOverlapOriginsRef: React.MutableRefObject<
    Map<string, { x: number; y: number; z: number; rotationY: number }>
  >;
  sceneMenuActionsRef: React.MutableRefObject<SceneMenuActions | null>;
  setSelectedDimId: React.Dispatch<React.SetStateAction<string | null>>;
  setHoverState: React.Dispatch<React.SetStateAction<'none' | 'grab' | 'crosshair'>>;
  setDimDraftInfo: React.Dispatch<
    React.SetStateAction<{ step: 1 | 2 | 3; distMm?: number; count?: number } | null>
  >;
  setContextMenu: React.Dispatch<React.SetStateAction<ContextMenuState | null>>;
  setRadialMenu: React.Dispatch<React.SetStateAction<RadialMenuState | null>>;
  setPendingInteriorPrompt: React.Dispatch<
    React.SetStateAction<PendingInteriorPromptState | null>
  >;
  setInteriorIncludeCrossed: React.Dispatch<React.SetStateAction<boolean>>;
  setPendingRowLevelPrompt: React.Dispatch<
    React.SetStateAction<PendingRowLevelPromptState | null>
  >;
  setPendingSwapPrompt: React.Dispatch<React.SetStateAction<PendingSwapPromptState | null>>;
}

export function attachViewportPointerHandlers({
  domElement,
  engineRef,
  propsRef,
  lastPointerPosRef,
  preOverlapOriginsRef,
  sceneMenuActionsRef,
  setSelectedDimId,
  setHoverState,
  setDimDraftInfo,
  setContextMenu,
  setRadialMenu,
  setPendingInteriorPrompt,
  setInteriorIncludeCrossed,
  setPendingRowLevelPrompt,
  setPendingSwapPrompt,
}: ViewportPointerHandlersParams): () => void {
  // Precision Raycasting (Mesh-only, zero 1m LineSegments false-grabs!)
  const raycaster = new THREE.Raycaster();
  raycaster.params.Line.threshold = 0.008;
  const pointerNdc = new THREE.Vector2();
  const hitPoint = new THREE.Vector3();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  const updatePointerNdc = (clientX: number, clientY: number) => {
    const rect = domElement.getBoundingClientRect();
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

  const isPointVisibleUnderSection = (ptM: THREE.Vector3, sec: SectionConfig): boolean => {
    if (!sec.enabled) return true;
    if (sec.mode === 'plane') {
      return sharedSectionClipPlanes[0].distanceToPoint(ptM) >= -0.002;
    }
    const cx = sec.localCenter.x * MM_TO_M;
    const cy = sec.localCenter.y * MM_TO_M;
    const cz = sec.localCenter.z * MM_TO_M;
    const r = sec.localDiameterMm * 0.5 * MM_TO_M;
    const dx = ptM.x - cx;
    const dy = ptM.y - cy;
    const dz = ptM.z - cz;
    if (sec.localShape === 'sphere') {
      return Math.hypot(dx, dy, dz) >= r - 0.002;
    }
    if (sec.localShape === 'box') {
      return Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) >= r - 0.002;
    }
    return !(Math.hypot(dx, dz) < r - 0.002 && Math.abs(dy) < r - 0.002);
  };

  const findHitEntity = (clientX: number, clientY: number) => {
    const eng = engineRef.current;
    if (!eng) return null;
    updatePointerNdc(clientX, clientY);
    raycaster.setFromCamera(pointerNdc, eng.activeCam);

    const sec = propsRef.current.section;
    const hits = raycaster
      .intersectObjects([...eng.modulesGroup.children, ...eng.featuresGroup.children], true)
      .filter((h) => (h.object as THREE.Mesh).isMesh && isPointVisibleUnderSection(h.point, sec));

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

    let bestDist = 110;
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

  const startDimSlide = (
    dim: CustomDimension,
    clientX: number,
    clientY: number,
    pointerId: number,
  ) => {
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
    domElement.setPointerCapture(pointerId);
    eng.updateCustomDims(null);
  };

  let rmbDownPos: { x: number; y: number } | null = null;
  let rmbDownTime = 0;

  const onPointerDown = (e: PointerEvent) => {
    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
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

    // Section Plane picking by clicking a module face OR room wall (or Shift+Click in 3D)
    const sec = propsRef.current.section;
    if (
      sec.enabled &&
      sec.mode === 'plane' &&
      (sec.pickPlaneActive || (e.shiftKey && !propsRef.current.dimensionToolActive))
    ) {
      updatePointerNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, eng.activeCam);
      const hits = raycaster
        .intersectObjects([...eng.modulesGroup.children, ...eng.roomGroup.children], true)
        .filter((h) => (h.object as THREE.Mesh).isMesh && isPointVisibleUnderSection(h.point, sec));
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

        // Guard against clicking a back room wall and accidentally clipping every module out of view
        const visibleMods = propsRef.current.modules.filter((m) => m.visible);
        if (visibleMods.length > 0) {
          const hitPtMm = {
            x: firstHit.point.x * M_TO_MM,
            y: firstHit.point.y * M_TO_MM,
            z: firstHit.point.z * M_TO_MM,
          };
          const keptCount = visibleMods.filter((m) => {
            const d =
              (m.x - hitPtMm.x) * wn.x +
              (m.y + m.h * 0.5 - hitPtMm.y) * wn.y +
              (m.z - hitPtMm.z) * wn.z;
            return d >= -Math.max(m.w, m.d) * 0.45;
          }).length;
          if (keptCount === 0) {
            wn.negate();
          }
        }

        let isModuleHit = false;
        let objWalk: THREE.Object3D | null = firstHit.object;
        while (objWalk) {
          if (objWalk.userData?.moduleId) {
            isModuleHit = true;
            break;
          }
          objWalk = objWalk.parent;
        }
        const offsetInwardMm = isModuleHit && Math.abs(wn.dot(camDir)) > 0.65 ? 80 : 0;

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
          planeOffsetMm: offsetInwardMm,
          pickPlaneActive: false,
        });
        return;
      }
    }

    // Local Cutaway Center picking by clicking anywhere in 3D scene (or Shift+Click)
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
        .filter((h) => (h.object as THREE.Mesh).isMesh && isPointVisibleUnderSection(h.point, sec));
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
        domElement.setPointerCapture(e.pointerId);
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
    domElement.setPointerCapture(e.pointerId);
  };

  let lastHoverCheck = 0;
  const onPointerMove = (e: PointerEvent) => {
    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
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
      if (domElement.hasPointerCapture(e.pointerId)) {
        domElement.releasePointerCapture(e.pointerId);
      }
      if (moved) propsRef.current.onCommitHistory();
      return;
    }

    if (eng.rapidDrag) {
      const rDrag = eng.rapidDrag;
      eng.rapidDrag = null;
      eng.controls.enabled = true;
      if (domElement.hasPointerCapture(e.pointerId)) {
        domElement.releasePointerCapture(e.pointerId);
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
    if (domElement.hasPointerCapture(e.pointerId)) {
      domElement.releasePointerCapture(e.pointerId);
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

  const cancelActiveDimDraft = (eng: SceneEngineState) => {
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

  const commitChainDraftIfReady = (eng: SceneEngineState): boolean => {
    if (eng.dimChainPts.length < 2) return false;
    const pts = [...eng.dimChainPts];
    const mode = propsRef.current.dimToolMode ?? 'chain';
    propsRef.current.onAddCustomDimension(pts[0], pts[pts.length - 1], {
      kind: mode as 'chain' | 'baseline' | 'reverse',
      points: pts,
      offsetVec: eng.dimOffsetVec ?? { x: 0, y: 1, z: 0 },
      offsetMm: eng.dimOffsetMm || 100,
    });
    cancelActiveDimDraft(eng);
    return true;
  };

  const openContextMenuAt = (
    clientX: number,
    clientY: number,
    mode: 'auto' | 'radial' | 'classic' = 'auto',
  ) => {
    const eng = engineRef.current;
    if (!eng) return;
    const useRadial =
      mode === 'radial' ? true : mode === 'classic' ? false : Boolean(propsRef.current.useRadialMenu);

    const hitDimId = findHitDimId(clientX, clientY);
    if (hitDimId) {
      setSelectedDimId(hitDimId);
      eng.updateCustomDims(null);
      if (useRadial) {
        setContextMenu(null);
        setRadialMenu({ x: clientX, y: clientY, targetType: 'dim', targetId: hitDimId });
      } else {
        setRadialMenu(null);
        setContextMenu({ x: clientX, y: clientY, targetType: 'dim', targetId: hitDimId });
      }
      return;
    }

    const hit = findHitEntity(clientX, clientY);
    if (hit) {
      propsRef.current.onSelectEntity(hit.entityId, hit.entityType);
      const worldPt = {
        x: Math.round(hit.point.x * M_TO_MM),
        y: Math.round(Math.max(0, hit.point.y * M_TO_MM)),
        z: Math.round(hit.point.z * M_TO_MM),
      };
      const hitNormal = { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z };
      if (useRadial) {
        setContextMenu(null);
        setRadialMenu({
          x: clientX,
          y: clientY,
          targetType: hit.entityType,
          targetId: hit.entityId,
          worldPt,
          hitNormal,
        });
      } else {
        setRadialMenu(null);
        setContextMenu({
          x: clientX,
          y: clientY,
          targetType: hit.entityType,
          targetId: hit.entityId,
          worldPt,
          hitNormal,
        });
      }
      return;
    }

    const snapPt = computeSnappedDimPoint(clientX, clientY);
    const worldPt = snapPt ? { x: snapPt.x, y: snapPt.y, z: snapPt.z } : undefined;
    if (useRadial) {
      setContextMenu(null);
      setRadialMenu({ x: clientX, y: clientY, targetType: 'empty', worldPt });
    } else {
      setRadialMenu(null);
      setContextMenu({ x: clientX, y: clientY, targetType: 'empty', worldPt });
    }
  };

  sceneMenuActionsRef.current = {
    openRadialAt: (clientX, clientY) => openContextMenuAt(clientX, clientY, 'radial'),
    cancelActiveDraft: () => {
      const eng = engineRef.current;
      if (!eng) return false;
      const hasDraft = Boolean(
        eng.dimStartPoint ||
          eng.dimEndPoint ||
          eng.dimChainPts.length > 0 ||
          eng.rapidDrag ||
          eng.rapidOverallPreview ||
          eng.rapidInteriorPreview,
      );
      if (!hasDraft) return false;
      cancelActiveDimDraft(eng);
      return true;
    },
    commitChainIfReady: () => {
      const eng = engineRef.current;
      if (!eng || !propsRef.current.dimensionToolActive) return false;
      return commitChainDraftIfReady(eng);
    },
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    const eng = engineRef.current;
    if (!eng) return;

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

    if (propsRef.current.dimensionToolActive) {
      if (commitChainDraftIfReady(eng)) {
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

    openContextMenuAt(e.clientX, e.clientY, 'auto');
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

  let suppressedControlsForSectionPick = false;
  const onPointerDownCapture = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const eng = engineRef.current;
    if (!eng) return;
    const sec = propsRef.current.section;
    const isSectionPick =
      sec.enabled &&
      ((sec.mode === 'plane' &&
        (sec.pickPlaneActive || (e.shiftKey && !propsRef.current.dimensionToolActive))) ||
        (sec.mode === 'local' &&
          (sec.pickCenterActive || (e.shiftKey && !propsRef.current.dimensionToolActive))));
    if (isSectionPick) {
      suppressedControlsForSectionPick = true;
      eng.controls.enabled = false;
    }
  };

  const restoreControlsOnPointerUp = (e: PointerEvent) => {
    if (suppressedControlsForSectionPick) {
      suppressedControlsForSectionPick = false;
      const eng = engineRef.current;
      if (eng) eng.controls.enabled = true;
    }
    onPointerUp(e);
  };

  domElement.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', restoreControlsOnPointerUp);
  domElement.addEventListener('pointercancel', restoreControlsOnPointerUp);
  domElement.addEventListener('contextmenu', onContextMenu);
  domElement.addEventListener('dblclick', onDblClick);

  return () => {
    domElement.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', restoreControlsOnPointerUp);
    domElement.removeEventListener('pointercancel', restoreControlsOnPointerUp);
    domElement.removeEventListener('contextmenu', onContextMenu);
    domElement.removeEventListener('dblclick', onDblClick);
  };
}
