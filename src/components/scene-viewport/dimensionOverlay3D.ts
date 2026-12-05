import * as THREE from 'three';
import { buildSelectionGizmo } from '../../three/furnitureBuilder';
import {
  CustomDimension,
  DimToolMode,
  RenderMode,
  RoomFeature,
  SceneModule,
  SectionConfig,
  SnapGuide,
} from '../../types/furniture';
import { findAllCollidingIds } from '../../utils/snapEngine';
import { disposeGroupChildren } from './roomSceneBuilder';
import { MM_TO_M, SceneEngineState, makeGostDimTextSprite } from './sceneViewportTypes';

export interface UpdateGizmoAndDimsContext {
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  collisionDetection: boolean;
  showDimensions: boolean;
  gizmoGroup: THREE.Group;
  dimsGroup: THREE.Group;
  requestRender: () => void;
}

export interface UpdateCustomDimsContext {
  customDimensions: CustomDimension[];
  showDimensions: boolean;
  renderMode: RenderMode;
  section: SectionConfig;
  modules: SceneModule[];
  dimToolMode?: DimToolMode;
  selectedDimId: string | null;
  customDimsGroup: THREE.Group;
  engine: SceneEngineState | null;
  previewEnd: { x: number; y: number; z: number } | null;
  requestRender: () => void;
}

export interface UpdateSnapGuidesContext {
  guides: SnapGuide[];
  guidesGroup: THREE.Group;
  requestRender: () => void;
}

export function updateGizmoAndDims3D(ctx: UpdateGizmoAndDimsContext): void {
  const {
    modules,
    roomFeatures,
    selectedId,
    selectedType,
    collisionDetection,
    showDimensions,
    gizmoGroup,
    dimsGroup,
    requestRender,
  } = ctx;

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
}

export function updateCustomDims3D(ctx: UpdateCustomDimsContext): void {
  const {
    customDimensions,
    showDimensions,
    renderMode,
    section,
    modules,
    dimToolMode,
    selectedDimId,
    customDimsGroup,
    engine: eng,
    previewEnd,
    requestRender,
  } = ctx;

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
    const mid = v1
      .clone()
      .add(v2)
      .multiplyScalar(0.5)
      .add(outsideText ? lift.clone().multiplyScalar(1.15) : lift);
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
      refVec.lengthSq() > 1e-6 ? refVec.clone().normalize() : new THREE.Vector3(1, 0, 0);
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
      refVec.lengthSq() > 1e-6 ? refVec.clone().normalize() : new THREE.Vector3(1, 0, 0);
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
        Math.hypot(pp.pt.x - first.pt.x, pp.pt.y - first.pt.y, pp.pt.z - first.pt.z),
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
      const isSel = selectedDimId === d.id;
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
    const activeMode = dimToolMode ?? 'linear';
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
}

export function updateSnapGuides3D(ctx: UpdateSnapGuidesContext): void {
  const { guides, guidesGroup, requestRender } = ctx;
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
}
