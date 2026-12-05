import React, { useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Box, Layers, Pencil, RotateCcw, Sparkles, Sun } from 'lucide-react';
import { buildFurnitureGroup } from '../../three/furnitureBuilder';
import { RenderMode, SceneModule } from '../../types/furniture';
import { ResizeDirections } from '../../utils/mathEval';
import { StructuralBox } from '../../utils/sectionMath';
import { playDimensionRustleSound } from '../../utils/soundFx';
import { getWebGLSupportState } from '../../utils/webglSupport';
import {
  CardStageEngine,
  acquireCardStageEngine,
  clearCardStageGroups,
  invalidateCardStageEngine,
} from './cardStageEngine';
import {
  BoxBoundsMm,
  CardPreviewRenderMode,
  MM,
  ResizeAnimationState,
  computeAnchoredBoxes,
  easeInOutCubic,
  easeOutCubic,
  lerpBox,
} from './moduleCardMath';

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

interface ModuleCardViewport3DProps {
  open: boolean;
  entityKey: string | null;
  activeMod: SceneModule;
  isPlaced: boolean;
  allModules: SceneModule[];
  previewMode: CardPreviewRenderMode;
  onChangePreviewMode: (mode: CardPreviewRenderMode) => void;
  rakingLight: boolean;
  onToggleRakingLight: () => void;
  showNeighborGhosts: boolean;
  onToggleNeighborGhosts: () => void;
  highlightedBoxes: StructuralBox[];
  resizeDirs: ResizeDirections;
  materialRevision: number;
}

export const ModuleCardViewport3D: React.FC<ModuleCardViewport3DProps> = ({
  open,
  entityKey,
  activeMod,
  isPlaced,
  allModules,
  previewMode,
  onChangePreviewMode,
  rakingLight,
  onToggleRakingLight,
  showNeighborGhosts,
  onToggleNeighborGhosts,
  highlightedBoxes,
  resizeDirs,
  materialRevision,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneEngineRef = useRef<CardStageEngine | null>(null);
  const prevDimsRef = useRef<{ entityKey: string | null; w: number; h: number; d: number } | null>(
    null,
  );
  const resizeAnimRef = useRef<ResizeAnimationState | null>(null);
  const resizeDirsRef = useRef<ResizeDirections>(resizeDirs);
  resizeDirsRef.current = resizeDirs;

  useEffect(() => {
    if (!open) {
      resizeAnimRef.current = null;
      prevDimsRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    resizeAnimRef.current = null;
    prevDimsRef.current = null;
  }, [entityKey]);

  // Attach persistent WebGL stage synchronously before paint so the 3D module renders with zero blank gap
  useLayoutEffect(() => {
    if (!open || !mountRef.current) return;
    const container = mountRef.current;

    const { supported, isSoftwareGl } = getWebGLSupportState();
    if (!supported) return;

    const stage = acquireCardStageEngine(isSoftwareGl);
    if (!stage) return;

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 440;
    stage.camera.aspect = width / height;
    stage.camera.updateProjectionMatrix();
    stage.renderer.setSize(width, height);
    stage.lastEntityId = null;
    stage.ghostGroup.visible = false;

    if (stage.renderer.domElement.parentElement !== container) {
      container.appendChild(stage.renderer.domElement);
    }

    let disposed = false;
    let rafId = 0;
    let syncTimerId = 0;
    let envTimerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let contextLost = false;

    const T_PHASE1 = 380;
    const T_PHASE2 = 340;
    const T_FADE = 280;
    const T_TOTAL = T_PHASE1 + T_PHASE2 + T_FADE;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      const gl = stage.renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        syncTimerId = window.setTimeout(cb, 16);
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
          syncTimerId = window.setTimeout(poll, 4);
        } else {
          if (sync) gl.deleteSync(sync);
          syncTimerId = window.setTimeout(cb, 16);
        }
      };
      syncTimerId = window.setTimeout(poll, 4);
    };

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
            ghostBox = lerpBox(anim.oldBox, anim.newBox, p);
            modBox = anim.oldBox;
          } else {
            modBox = lerpBox(anim.oldBox, anim.newBox, p);
            ghostBox = anim.oldBox;
          }
          ghostAlpha = 1;
          animActive = true;
        } else if (elapsed < T_PHASE1 + T_PHASE2) {
          const p = easeInOutCubic((elapsed - T_PHASE1) / T_PHASE2);
          if (anim.isGrowing) {
            ghostBox = anim.newBox;
            modBox = lerpBox(anim.oldBox, anim.newBox, p);
          } else {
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
          anim.active = false;
          const finishCx = (anim.newBox.minX + anim.newBox.maxX) * 0.5 * MM;
          const finishMinY = anim.newBox.minY * MM;
          const finishCz = (anim.newBox.minZ + anim.newBox.maxZ) * 0.5 * MM;
          stage.rootGroup.scale.set(1, 1, 1);
          stage.rootGroup.position.set(0, 0, 0);
          stage.neighborGhostGroup.position.set(0, 0, 0);
          stage.updateNeighborClipPlanes({
            minX: -anim.newW * 0.5,
            maxX: anim.newW * 0.5,
            minY: 0,
            maxY: anim.newH,
            minZ: -anim.newD * 0.5,
            maxZ: anim.newD * 0.5,
          });
          stage.camera.position.x -= finishCx;
          stage.camera.position.y -= finishMinY;
          stage.camera.position.z -= finishCz;
          stage.controls.target.x -= finishCx;
          stage.controls.target.y -= finishMinY;
          stage.controls.target.z -= finishCz;
          stage.floorMesh.position.y = -0.002;
          stage.grid.position.y = -0.001;
          stage.ghostGroup.visible = false;
          resizeAnimRef.current = null;
        }

        if (animActive && modBox && ghostBox) {
          anim.currentModBox = modBox;
          const mw = Math.max(10, modBox.maxX - modBox.minX);
          const mh = Math.max(10, modBox.maxY - modBox.minY);
          const md = Math.max(10, modBox.maxZ - modBox.minZ);
          const mcx = (modBox.minX + modBox.maxX) * 0.5;
          const mcz = (modBox.minZ + modBox.maxZ) * 0.5;

          stage.rootGroup.scale.set(mw / anim.newW, mh / anim.newH, md / anim.newD);
          stage.rootGroup.position.set(mcx * MM, modBox.minY * MM, mcz * MM);

          const gw = Math.max(10, ghostBox.maxX - ghostBox.minX) * MM;
          const gh = Math.max(10, ghostBox.maxY - ghostBox.minY) * MM;
          const gd = Math.max(10, ghostBox.maxZ - ghostBox.minZ) * MM;
          stage.ghostGroup.visible = ghostAlpha > 0.01;
          stage.ghostGroup.position.set(
            (ghostBox.minX + ghostBox.maxX) * 0.5 * MM,
            (ghostBox.minY + ghostBox.maxY) * 0.5 * MM,
            (ghostBox.minZ + ghostBox.maxZ) * 0.5 * MM,
          );
          stage.ghostGroup.scale.set(gw, gh, gd);
          stage.ghostFillMat.opacity = 0.09 * ghostAlpha;
          stage.ghostWireMat.opacity = 0.9 * ghostAlpha;

          const lowestY = Math.min(modBox.minY, ghostBox.minY) * MM;
          stage.floorMesh.position.y = lowestY - 0.002;
          stage.grid.position.y = lowestY - 0.001;
        }
      }

      const controlsMoving = stage.controls.update();
      stage.renderer.render(stage.scene, stage.camera);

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

    const renderNow = () => {
      if (disposed || contextLost) return;
      stage.controls.update();
      stage.renderer.render(stage.scene, stage.camera);
    };

    const resetView = () => {
      stage.rootGroup.scale.set(1, 1, 1);
      stage.rootGroup.position.set(0, 0, 0);
      const box = new THREE.Box3().setFromObject(stage.rootGroup);
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.3);
      const fovRad = THREE.MathUtils.degToRad(stage.camera.fov);
      const fitDist = (maxDim * 0.78) / Math.tan(fovRad / 2) + maxDim * 0.45;
      const viewDir = new THREE.Vector3(0.68, 0.42, 1.0).normalize();
      stage.camera.position.copy(center).addScaledVector(viewDir, fitDist);
      stage.controls.minDistance = maxDim * 0.55;
      stage.controls.maxDistance = maxDim * 5.2;
      stage.controls.target.copy(center);
      stage.controls.update();
    };

    stage.resetView = resetView;
    stage.requestRender = requestRender;
    stage.renderNow = renderNow;
    sceneEngineRef.current = stage;

    stage.controls.addEventListener('change', requestRender);

    // Bake studio RoomEnvironment ONCE after the first 3D frame has already painted
    if (!stage.envTex) {
      envTimerId = window.setTimeout(() => {
        if (disposed || stage.envTex) return;
        const pmremGenerator = new THREE.PMREMGenerator(stage.renderer);
        stage.envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
        stage.scene.environment = stage.envTex;
        pmremGenerator.dispose();
        requestRender();
      }, 60);
    }

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLost = true;
      renderBusy = false;
      invalidateCardStageEngine();
    };
    const handleContextRestored = () => {
      contextLost = false;
      requestRender();
    };
    stage.renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    stage.renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const ro = new ResizeObserver(() => {
      if (disposed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      stage.camera.aspect = w / h;
      stage.camera.updateProjectionMatrix();
      stage.renderer.setSize(w, h);
      renderNow();
    });
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(syncTimerId);
      clearTimeout(envTimerId);
      ro.disconnect();
      stage.controls.removeEventListener('change', requestRender);
      stage.renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      stage.renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      clearCardStageGroups(stage);
      stage.lastEntityId = null;
      stage.ghostGroup.visible = false;
      sceneEngineRef.current = null;
      resizeAnimRef.current = null;
      if (container.contains(stage.renderer.domElement)) {
        container.removeChild(stage.renderer.domElement);
      }
    };
  }, [open]);

  // Rebuild 3D geometry synchronously before paint whenever active module, mode, or lighting changes
  useLayoutEffect(() => {
    const eng = sceneEngineRef.current;
    if (!open || !eng) return;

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

    if (isPlaced && showNeighborGhosts && allModules.length > 1) {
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
    const { isSoftwareGl } = getWebGLSupportState();
    const grp = buildFurnitureGroup({ ...activeMod, visible: true }, isSoftwareGl ? 1 : 4, mappedMode);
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
      eng.renderNow();
    } else if (resizeAnimRef.current?.active) {
      eng.requestRender();
    } else {
      eng.renderNow();
    }
  }, [
    open,
    entityKey,
    isPlaced,
    activeMod.kind,
    activeMod.w,
    activeMod.h,
    activeMod.d,
    activeMod.x,
    activeMod.y,
    activeMod.z,
    activeMod.rotationY,
    activeMod.thickness,
    activeMod.frontStyle,
    activeMod.frontProfileId,
    activeMod.edgeConfig,
    activeMod.bodyMaterialId,
    activeMod.frontMaterialId,
    activeMod.topMaterialId,
    activeMod.doorCount,
    activeMod.drawerCount,
    activeMod.shelfCount,
    activeMod.hasCountertop,
    activeMod.hasPlinth,
    activeMod.hasRod,
    activeMod.hasSink,
    activeMod.hasOven,
    activeMod.hasBacklight,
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

  return (
    <div className="relative flex min-h-[300px] lg:col-span-5 flex-col bg-slate-100">
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-xs">
          {PREVIEW_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangePreviewMode(opt.id)}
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
          {isPlaced && allModules.length > 1 && (
            <button
              type="button"
              onClick={onToggleNeighborGhosts}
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
            onClick={onToggleRakingLight}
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
  );
};
