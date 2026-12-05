import * as THREE from 'three';
import { buildFurnitureGroup, buildRoomFeatureGroup } from '../../three/furnitureBuilder';
import { createPro100GridTexture } from '../../three/proceduralTextures';
import { RenderMode, RoomConfig, RoomFeature, SceneModule } from '../../types/furniture';
import { getEffectivePhotoSheetMeta } from '../../utils/photoSheetStore';
import { getRoomBounds, getRoomPolygon, getRoomWalls } from '../../utils/roomGeometry';
import { MM_TO_M, SceneEngineState } from './sceneViewportTypes';

export interface RoomCenterState {
  cx: number;
  cz: number;
  rh: number;
  maxSpan: number;
}

export interface RoomLightingRigState {
  roomCenterState: RoomCenterState;
  roomLightingScale: number;
  lampLensMats: THREE.MeshStandardMaterial[];
  softboxDiffuserMat: THREE.MeshStandardMaterial | null;
  trackFixturesGroup: THREE.Group | null;
  softboxFixturesGroup: THREE.Group | null;
}

export interface RebuildRoomContext {
  room: RoomConfig;
  roomFeatures: RoomFeature[];
  showGrid: boolean;
  maxAnisotropy: number;
  roomGroup: THREE.Group;
  luminairesGroup: THREE.Group;
  keyLight: THREE.DirectionalLight;
  centerSpot: THREE.SpotLight;
  rakingLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  rectLeft: THREE.RectAreaLight | null;
  rectRight: THREE.RectAreaLight | null;
  rigState: RoomLightingRigState;
  requestRender: () => void;
}

export interface SyncEntitiesContext {
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  renderMode: RenderMode;
  maxAnisotropy: number;
  modulesGroup: THREE.Group;
  featuresGroup: THREE.Group;
  moduleMeshes: Map<string, THREE.Group>;
  featureMeshes: Map<string, THREE.Group>;
  engine: SceneEngineState | null;
  activeAssemblyModuleId: string | null;
  requestRender: () => void;
}

export const disposeGroupChildren = (grp: THREE.Group) => {
  while (grp.children.length > 0) {
    const child = grp.children[0];
    grp.remove(child);
    child.traverse((obj) => {
      if (
        (obj as THREE.Mesh).isMesh ||
        (obj as THREE.LineSegments).isLineSegments ||
        (obj as THREE.Line).isLine
      ) {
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

export function buildRoomAndLuminaires(ctx: RebuildRoomContext): void {
  const {
    room,
    roomFeatures,
    showGrid,
    maxAnisotropy,
    roomGroup,
    luminairesGroup,
    keyLight,
    centerSpot,
    rakingLight,
    rimLight,
    rectLeft,
    rectRight,
    rigState,
    requestRender,
  } = ctx;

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

  // Build each wall segment with real punched openings for wall-mounted windows and doors
  const revealDepthM = 0.13;
  const revealMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  for (const w of walls) {
    const lenM = w.lengthMm * MM_TO_M;
    const midXMm = (w.x1 + w.x2) * 0.5;
    const midZMm = (w.z1 + w.z2) * 0.5;
    const midX = midXMm * MM_TO_M;
    const midZ = midZMm * MM_TO_M;
    const rotY = Math.atan2(w.nx, w.nz);
    const ux = Math.cos(rotY);
    const uz = -Math.sin(rotY);

    // Collect visible windows and doors snapped to this wall segment
    const rawHoles: Array<{ u0: number; u1: number; v0: number; v1: number }> = [];
    for (const feat of roomFeatures) {
      if (!feat.visible || (feat.kind !== 'window' && feat.kind !== 'door')) continue;
      const fRotRad = THREE.MathUtils.degToRad(feat.rotationY);
      const fnx = Math.sin(fRotRad);
      const fnz = Math.cos(fRotRad);
      if (fnx * w.nx + fnz * w.nz < 0.82) continue;

      const distNormMm = (feat.x - midXMm) * w.nx + (feat.z - midZMm) * w.nz;
      if (Math.abs(distNormMm) > Math.max(190, feat.d * 0.75 + 90)) continue;

      const uCenterM = ((feat.x - midXMm) * ux + (feat.z - midZMm) * uz) * MM_TO_M;
      const trimInsetM = (feat.kind === 'window' ? 28 : 34) * MM_TO_M;
      const halfCutW = Math.max(0.06, feat.w * 0.5 * MM_TO_M - trimInsetM);
      const u0 = Math.max(-lenM * 0.5 + 0.015, uCenterM - halfCutW);
      const u1 = Math.min(lenM * 0.5 - 0.015, uCenterM + halfCutW);

      const botMarginM = (feat.kind === 'window' ? 22 : 4) * MM_TO_M;
      const topMarginM = (feat.kind === 'window' ? 22 : 28) * MM_TO_M;
      const minBotM = feat.y <= 5 ? 0.004 : 0.015;
      const v0 = Math.max(minBotM, feat.y * MM_TO_M + botMarginM) - rh * 0.5;
      const v1 = Math.min(rh - 0.015, (feat.y + feat.h) * MM_TO_M - topMarginM) - rh * 0.5;

      if (u1 - u0 > 0.08 && v1 - v0 > 0.08) {
        rawHoles.push({ u0, u1, v0, v1 });
      }
    }

    // Prevent touching/overlapping holes from breaking earcut triangulation
    rawHoles.sort((a, b) => a.u0 - b.u0);
    const holes: typeof rawHoles = [];
    for (const h of rawHoles) {
      const prev = holes[holes.length - 1];
      if (prev && h.u0 < prev.u1 + 0.012) {
        const clampedU0 = prev.u1 + 0.012;
        if (h.u1 - clampedU0 > 0.08) {
          holes.push({ ...h, u0: clampedU0 });
        }
      } else {
        holes.push(h);
      }
    }

    const wallShape = new THREE.Shape();
    wallShape.moveTo(-lenM * 0.5, -rh * 0.5);
    wallShape.lineTo(lenM * 0.5, -rh * 0.5);
    wallShape.lineTo(lenM * 0.5, rh * 0.5);
    wallShape.lineTo(-lenM * 0.5, rh * 0.5);
    wallShape.closePath();

    for (const h of holes) {
      const holePath = new THREE.Path();
      holePath.moveTo(h.u0, h.v0);
      holePath.lineTo(h.u0, h.v1);
      holePath.lineTo(h.u1, h.v1);
      holePath.lineTo(h.u1, h.v0);
      holePath.closePath();
      wallShape.holes.push(holePath);
    }

    const wallGeo = new THREE.ShapeGeometry(wallShape);
    const wPos = wallGeo.attributes.position;
    const wUv = wallGeo.attributes.uv;
    for (let i = 0; i < wPos.count; i++) {
      const px = wPos.getX(i);
      const py = wPos.getY(i);
      wUv.setXY(i, (px + lenM * 0.5) / 0.5, (py + rh * 0.5) / 0.5);
    }
    wUv.needsUpdate = true;

    let wallMat: THREE.MeshStandardMaterial;
    if (wallTex) {
      const wt = wallTex.clone();
      wt.needsUpdate = true;
      wallMat = new THREE.MeshStandardMaterial({
        map: wt,
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.FrontSide,
        shadowSide: THREE.DoubleSide,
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
        shadowSide: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      });
    }

    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.position.set(midX, rh / 2, midZ);
    wallMesh.rotation.y = rotY;
    wallMesh.receiveShadow = true;
    wallMesh.userData.disposeMaterial = true;
    roomGroup.add(wallMesh);

    // Architectural wall-thickness jambs/reveals (откосы) around each window/door opening
    if (holes.length > 0) {
      const wallRevealGroup = new THREE.Group();
      wallRevealGroup.position.set(midX, rh / 2, midZ);
      wallRevealGroup.rotation.y = rotY;
      for (const h of holes) {
        const hw = h.u1 - h.u0;
        const hh = h.v1 - h.v0;
        const uc = (h.u0 + h.u1) * 0.5;
        const vc = (h.v0 + h.v1) * 0.5;
        const addReveal = (wR: number, hR: number, dR: number, px: number, py: number) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(wR, hR, dR), revealMat);
          m.position.set(px, py, -revealDepthM * 0.5 + 0.004);
          m.castShadow = true;
          m.receiveShadow = true;
          wallRevealGroup.add(m);
        };
        addReveal(0.012, hh, revealDepthM, h.u0 - 0.006, vc);
        addReveal(0.012, hh, revealDepthM, h.u1 + 0.006, vc);
        addReveal(hw + 0.024, 0.012, revealDepthM, uc, h.v1 + 0.006);
        addReveal(hw + 0.024, 0.012, revealDepthM, uc, h.v0 - 0.006);
      }
      roomGroup.add(wallRevealGroup);
    }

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
  rigState.roomLightingScale = Math.max(1.0, Math.min(2.2, (rw * rd) / 8.5));
  rigState.roomCenterState.cx = cx;
  rigState.roomCenterState.cz = cz;
  rigState.roomCenterState.rh = rh;
  rigState.roomCenterState.maxSpan = Math.max(rw, rd, rh);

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
  rigState.lampLensMats.length = 0;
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
    rigState.lampLensMats.push(lensMat);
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
  rigState.trackFixturesGroup = trackGrp;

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
  rigState.softboxDiffuserMat = sbDiffMat;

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
  rigState.softboxFixturesGroup = sbGrp;

  requestRender();
}

export function syncSceneEntities(ctx: SyncEntitiesContext): void {
  const {
    modules,
    roomFeatures,
    renderMode,
    maxAnisotropy,
    modulesGroup,
    featuresGroup,
    moduleMeshes,
    featureMeshes,
    engine,
    activeAssemblyModuleId,
    requestRender,
  } = ctx;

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

    const activeSwap = engine?.swapAnim;
    const isSwapAnimating =
      activeSwap !== null &&
      activeSwap !== undefined &&
      (mod.id === activeSwap.idA ||
        mod.id === activeSwap.idB ||
        Boolean(activeSwap.extraAnims?.some((ea) => ea.id === mod.id)));
    const isAssemblingThis =
      engine?.isAssemblingModule(mod.id) || engine?.pendingAssemblyModuleId === mod.id;
    if (isAssemblingThis) {
      grp.visible = Boolean(activeAssemblyModuleId && activeAssemblyModuleId === mod.id) && mod.visible;
    } else {
      grp.visible = mod.visible;
      if (!isSwapAnimating) {
        grp.position.set(mod.x * MM_TO_M, mod.y * MM_TO_M, mod.z * MM_TO_M);
        grp.rotation.set(0, THREE.MathUtils.degToRad(mod.rotationY), 0);
      }
    }
  }
  if (engine?.jsonScenarioDirector?.isActive()) {
    engine.jsonScenarioDirector.rebindModuleGroups();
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
}
