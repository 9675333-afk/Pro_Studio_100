import React, { useRef } from 'react';
import * as THREE from 'three';
import { ROOM_FEATURE_MAP, TEMPLATE_MAP } from '../../data/catalog';
import { MATERIAL_MAP } from '../../data/materials';
import { SnapGuide } from '../../types/furniture';
import { getRoomBounds, snapToNearestWall } from '../../utils/roomGeometry';
import { snapPosition } from '../../utils/snapEngine';
import { M_TO_MM, MM_TO_M, SceneEngineState, SceneViewportProps } from './sceneViewportTypes';

export interface UseViewportDnDParams {
  engineRef: React.MutableRefObject<SceneEngineState | null>;
  props: SceneViewportProps;
  setMaterialDropHint: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useViewportDnD({
  engineRef,
  props,
  setMaterialDropHint,
}: UseViewportDnDParams) {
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

  return {
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
