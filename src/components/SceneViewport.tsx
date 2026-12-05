import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  createSectionHatchTexture,
  disposeCachedTexturesAndMaterials,
  sectionShaderUniforms,
  syncRealisticPhotoSheetsForScene,
} from '../three/proceduralTextures';
import { initPhotoSheetStore, subscribePhotoSheets } from '../utils/photoSheetStore';
import { CameraViewMode, DimToolMode, SceneModule, SnapGuide } from '../types/furniture';
import {
  CameraEffectPreset,
  ScenarioCameraAnchor,
  ScenarioTransitionState,
} from '../types/recording';
import { KitchenScenario2Director } from '../three/kitchenScenarioChoreographer';
import { JsonScenarioDirector } from '../three/jsonScenarioDirector';
import { DEFAULT_VISUALIZATION_SETTINGS } from '../utils/sceneLighting';
import { getRoomBounds } from '../utils/roomGeometry';
import { getWebGLSupportState, markWebGLUnavailable } from '../utils/webglSupport';
import { playToolExitClick } from '../utils/soundFx';
import { findCollisions } from '../utils/snapEngine';
import { RadialPieMenu } from './drawing/RadialPieMenu';
import { SceneContextMenu } from './scene-viewport/SceneContextMenu';
import { SceneOverlaysHUD } from './scene-viewport/SceneOverlaysHUD';
import { ScenePromptsOverlay } from './scene-viewport/ScenePromptsOverlay';
import {
  updateCustomDims3D,
  updateGizmoAndDims3D,
  updateSnapGuides3D,
} from './scene-viewport/dimensionOverlay3D';
import {
  buildRoomAndLuminaires,
  disposeGroupChildren,
  syncSceneEntities,
} from './scene-viewport/roomSceneBuilder';
import { updateSectionVisuals3D } from './scene-viewport/sectionVisualsBuilder';
import {
  ContextMenuState,
  MM_TO_M,
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  PendingSwapPromptState,
  RadialMenuState,
  SCENE_RADIAL_COMMANDS,
  SceneEngineState,
  SceneViewportHandle,
  SceneViewportProps,
} from './scene-viewport/sceneViewportTypes';
import { createAssemblyRunner } from './scene-viewport/viewportAssemblyRunner';
import { createViewportLightingLoop } from './scene-viewport/viewportLightingLoop';
import {
  attachViewportPointerHandlers,
  SceneMenuActions,
} from './scene-viewport/viewportPointerHandlers';
import { useViewportDnD } from './scene-viewport/viewportDnD';

export type { SceneViewportHandle };

export const SceneViewport = forwardRef<SceneViewportHandle, SceneViewportProps>(
  function SceneViewport(props, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);
    const [hoverState, setHoverState] = useState<'none' | 'grab' | 'crosshair'>('none');
    const [materialDropHint, setMaterialDropHint] = useState<string | null>(null);
    const [scenarioTransition, setScenarioTransition] = useState<ScenarioTransitionState>({
      effect: 'fade-black',
      alpha: 0,
      barsRatio: 0,
    });
    const [dimDraftInfo, setDimDraftInfo] = useState<{
      step: 1 | 2 | 3;
      distMm?: number;
      count?: number;
    } | null>(null);
    const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
    const [photoSheetRev, setPhotoSheetRev] = useState(0);
    const selectedDimIdRef = useRef<string | null>(null);
    selectedDimIdRef.current = selectedDimId;

    useEffect(() => {
      let mounted = true;
      void initPhotoSheetStore().then(() => {
        if (mounted) setPhotoSheetRev((r) => r + 1);
      });
      const unsub = subscribePhotoSheets(() => {
        if (mounted) setPhotoSheetRev((r) => r + 1);
      });
      return () => {
        mounted = false;
        unsub();
      };
    }, []);

    const [pendingInteriorPrompt, setPendingInteriorPrompt] =
      useState<PendingInteriorPromptState | null>(null);
    const [interiorIncludeCrossed, setInteriorIncludeCrossed] = useState<boolean>(true);

    const [pendingRowLevelPrompt, setPendingRowLevelPrompt] =
      useState<PendingRowLevelPromptState | null>(null);

    const [pendingSwapPrompt, setPendingSwapPrompt] =
      useState<PendingSwapPromptState | null>(null);

    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [radialMenu, setRadialMenu] = useState<RadialMenuState | null>(null);
    const contextMenuRef = useRef<ContextMenuState | null>(null);
    contextMenuRef.current = contextMenu;
    const radialMenuRef = useRef<RadialMenuState | null>(null);
    radialMenuRef.current = radialMenu;
    const hasPromptOpenRef = useRef(false);
    hasPromptOpenRef.current = Boolean(
      pendingInteriorPrompt || pendingRowLevelPrompt || pendingSwapPrompt,
    );

    const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
    const sceneMenuActionsRef = useRef<SceneMenuActions | null>(null);

    const propsRef = useRef(props);
    propsRef.current = props;

    // Remembers each module's last non-colliding position before an overlapping Shift+drag drop
    const preOverlapOriginsRef = useRef<
      Map<string, { x: number; y: number; z: number; rotationY: number }>
    >(new Map());

    const engineRef = useRef<SceneEngineState | null>(null);

    useImperativeHandle(ref, () => ({
      captureScreenshot(filename = 'pro100_project_3d.png') {
        const eng = engineRef.current;
        if (!eng) return;
        const prevGizmoVis = eng.gizmoGroup.visible;
        const prevGuidesVis = eng.guidesGroup.visible;
        const prevHelperVis = eng.sectionHelperGroup.visible;
        eng.gizmoGroup.visible = false;
        eng.guidesGroup.visible = false;
        eng.sectionHelperGroup.visible = false;
        eng.dimCursorMesh.visible = false;
        eng.renderer.render(eng.scene, eng.activeCam);
        const dataUrl = eng.renderer.domElement.toDataURL('image/png');
        eng.gizmoGroup.visible = prevGizmoVis;
        eng.guidesGroup.visible = prevGuidesVis;
        eng.sectionHelperGroup.visible = prevHelperVis;
        eng.requestRender();

        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      },
      resetCamera() {
        const eng = engineRef.current;
        if (!eng) return;
        eng.applyCameraPreset(propsRef.current.cameraMode, false);
      },
      getCardinalViewNormal() {
        const eng = engineRef.current;
        if (!eng) return { x: 0, y: 0, z: -1 };
        const dir = new THREE.Vector3();
        eng.activeCam.getWorldDirection(dir);
        const ax = Math.abs(dir.x);
        const ay = Math.abs(dir.y);
        const az = Math.abs(dir.z);
        if (ay > ax * 1.4 && ay > az * 1.4) {
          return { x: 0, y: dir.y < 0 ? -1 : 1, z: 0 };
        }
        if (ax > az) {
          return { x: dir.x >= 0 ? 1 : -1, y: 0, z: 0 };
        }
        return { x: 0, y: 0, z: dir.z >= 0 ? 1 : -1 };
      },
      renderFrameNow() {
        const eng = engineRef.current;
        if (!eng) return;
        const now = performance.now();
        eng.jsonScenarioDirector?.tick(now);
        eng.stepAssemblyTick(0.033, now);
        eng.controls.update();
        if (eng.camOrbit.active && Math.abs(eng.camOrbit.curRollDeg) > 0.05) {
          eng.activeCam.rotateZ(THREE.MathUtils.degToRad(eng.camOrbit.curRollDeg));
        }
        eng.renderer.render(eng.scene, eng.activeCam);
      },
      toggleRadialMenuAtCursor() {
        if (radialMenuRef.current) {
          setRadialMenu(null);
          return;
        }
        setContextMenu(null);
        const container = mountRef.current;
        const rect = container?.getBoundingClientRect();
        const fallbackX = rect ? Math.round(rect.left + rect.width * 0.5) : 520;
        const fallbackY = rect ? Math.round(rect.top + rect.height * 0.5) : 380;
        const pos = lastPointerPosRef.current;
        const inside =
          pos &&
          rect &&
          pos.x >= rect.left &&
          pos.x <= rect.right &&
          pos.y >= rect.top &&
          pos.y <= rect.bottom;
        const tx = inside && pos ? pos.x : fallbackX;
        const ty = inside && pos ? pos.y : fallbackY;
        sceneMenuActionsRef.current?.openRadialAt(tx, ty);
      },
      handleEscape() {
        if (radialMenuRef.current || contextMenuRef.current || hasPromptOpenRef.current) {
          setRadialMenu(null);
          setContextMenu(null);
          setPendingInteriorPrompt(null);
          setPendingRowLevelPrompt(null);
          setPendingSwapPrompt(null);
          return true;
        }
        if (sceneMenuActionsRef.current?.cancelActiveDraft()) {
          playToolExitClick();
          return true;
        }
        if (selectedDimIdRef.current) {
          setSelectedDimId(null);
          engineRef.current?.updateCustomDims(null);
          return true;
        }
        return false;
      },
      deleteSelectedDimension() {
        const dimId = selectedDimIdRef.current;
        if (!dimId) return false;
        propsRef.current.onDeleteCustomDimension?.(dimId);
        setSelectedDimId(null);
        engineRef.current?.updateCustomDims(null);
        return true;
      },
      commitPendingDimensionOnEnter() {
        return Boolean(sceneMenuActionsRef.current?.commitChainIfReady());
      },
      setRecordingCameraEffect(effect: CameraEffectPreset, active: boolean) {
        const eng = engineRef.current;
        if (!eng) return;
        eng.recordingFx.effect = effect;
        eng.recordingFx.active = active;
        eng.recordingFx.userInteracting = false;
        eng.recordingFx.resumeAt = 0;
        eng.recordingFx.pendulumElapsed = 0;
        eng.recordingFx.pendulumBaseOffset.copy(eng.activeCam.position).sub(eng.controls.target);
        if (active && effect !== 'none') {
          eng.requestRender();
        }
      },
      focusModuleForVideo(moduleId: string) {
        const eng = engineRef.current;
        if (!eng) return;
        const mod = propsRef.current.modules.find((m) => m.id === moduleId);
        if (!mod) return;
        const look = new THREE.Vector3(
          mod.x * MM_TO_M,
          (mod.y + mod.h * 0.55) * MM_TO_M,
          mod.z * MM_TO_M,
        );
        const span = Math.max(mod.w, mod.h, mod.d, 600) * MM_TO_M;
        const dist = Math.max(1.65, span * 2.15);
        const rad = THREE.MathUtils.degToRad(mod.rotationY);
        const fwdX = Math.sin(rad);
        const fwdZ = Math.cos(rad);
        const sideX = Math.cos(rad);
        const sideZ = -Math.sin(rad);
        const pos = new THREE.Vector3(
          look.x + fwdX * dist * 0.88 + sideX * dist * 0.48,
          look.y + dist * 0.42,
          look.z + fwdZ * dist * 0.88 + sideZ * dist * 0.48,
        );
        if (eng.activeCam !== eng.perspCam) {
          eng.perspCam.position.copy(eng.activeCam.position);
          eng.activeCam = eng.perspCam;
          eng.controls.object = eng.perspCam;
          eng.controls.enableRotate = true;
        }
        eng.camAnim.targetLook.copy(look);
        eng.camAnim.targetPos.copy(pos);
        eng.camAnim.active = true;
        eng.recordingFx.pendulumBaseOffset.copy(pos).sub(look);
        eng.recordingFx.pendulumElapsed = 0;
        eng.requestRender();
      },
      prepareAssemblyModuleId(moduleId: string | null) {
        const eng = engineRef.current;
        if (!eng) return;
        eng.pendingAssemblyModuleId = moduleId;
      },
      assembleModuleStepByStep(mod, options) {
        const eng = engineRef.current;
        if (!eng) return Promise.resolve(false);
        return eng.startAssemblyForModule(mod, options);
      },
      clearAssemblyState() {
        const eng = engineRef.current;
        if (eng?.kitchenScenario2Director) {
          eng.scene.remove(eng.kitchenScenario2Director.root);
          eng.kitchenScenario2Director.dispose();
          eng.kitchenScenario2Director = null;
        }
        if (eng?.jsonScenarioDirector) {
          eng.scene.remove(eng.jsonScenarioDirector.root);
          eng.jsonScenarioDirector.dispose();
          eng.jsonScenarioDirector = null;
        }
        if (eng) {
          eng.scenarioLightingOverride = null;
        }
        setScenarioTransition({ effect: 'fade-black', alpha: 0, barsRatio: 0 });
        eng?.clearAssembly();
      },
      captureCurrentCameraPose() {
        const eng = engineRef.current;
        if (!eng) return null;
        const cam = eng.activeCam;
        const tgt = eng.controls.target;
        const dx = cam.position.x - tgt.x;
        const dy = cam.position.y - tgt.y;
        const dz = cam.position.z - tgt.z;
        const radiusM = Math.max(0.22, Math.hypot(dx, dz));
        const azimuthDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dx, dz)) * 10) / 10;
        const fovDeg = Math.round((eng.activeCam === eng.perspCam ? eng.perspCam.fov : 42) * 10) / 10;
        return {
          lookX: Math.round(tgt.x * 1000) / 1000,
          lookY: Math.round(tgt.y * 1000) / 1000,
          lookZ: Math.round(tgt.z * 1000) / 1000,
          azimuthDeg,
          elevationM: Math.round(dy * 1000) / 1000,
          radiusM: Math.round(radiusM * 1000) / 1000,
          fovDeg,
          rollDeg: 0,
        };
      },
      previewCameraAnchor(anchor: ScenarioCameraAnchor) {
        const eng = engineRef.current;
        if (!eng) return;
        const azRad = THREE.MathUtils.degToRad(anchor.azimuthDeg);
        const look = new THREE.Vector3(anchor.lookX, anchor.lookY, anchor.lookZ);
        const pos = new THREE.Vector3(
          anchor.lookX + Math.sin(azRad) * anchor.radiusM,
          Math.max(0.08, anchor.lookY + anchor.elevationM),
          anchor.lookZ + Math.cos(azRad) * anchor.radiusM,
        );
        if (eng.activeCam !== eng.perspCam) {
          eng.perspCam.position.copy(eng.activeCam.position);
          eng.activeCam = eng.perspCam;
          eng.controls.object = eng.perspCam;
          eng.controls.enableRotate = true;
        }
        if (Math.abs(eng.perspCam.fov - anchor.fovDeg) > 0.1) {
          eng.perspCam.fov = anchor.fovDeg;
          eng.perspCam.updateProjectionMatrix();
        }
        eng.camAnim.targetLook.copy(look);
        eng.camAnim.targetPos.copy(pos);
        eng.camAnim.active = true;
        eng.recordingFx.pendulumBaseOffset.copy(pos).sub(look);
        eng.recordingFx.pendulumElapsed = 0;
        eng.requestRender();
      },
      runKitchenScenario2(modules, callbacks) {
        const eng = engineRef.current;
        if (!eng) return Promise.resolve(false);
        if (eng.kitchenScenario2Director) {
          eng.scene.remove(eng.kitchenScenario2Director.root);
          eng.kitchenScenario2Director.dispose();
          eng.kitchenScenario2Director = null;
        }
        const bounds = getRoomBounds(propsRef.current.room);
        const roomCenter = {
          x: (bounds.minX + bounds.maxX) * 0.5,
          z: (bounds.minZ + bounds.maxZ) * 0.5,
        };
        const director = new KitchenScenario2Director(
          modules,
          roomCenter,
          eng.moduleMeshes,
          eng.maxAnisotropy,
          {
            onCue: callbacks.onCue,
            onSfx: callbacks.onSfx,
            onProgress: callbacks.onProgress,
            onSetRenderMode: callbacks.onSetRenderMode,
            onSetLuminaire: callbacks.onSetLuminaire,
            onApplyDecorPatch: (patch) => {
              callbacks.onApplyDecorPatch(patch);
              window.setTimeout(() => director.rebindModuleGroups(), 90);
            },
            onRestoreVisuals: callbacks.onRestoreVisuals,
            onFadeOut: (alpha) => {
              setScenarioTransition({ effect: 'fade-black', alpha, barsRatio: 0 });
              callbacks.onFadeOut(alpha);
            },
            onCameraTarget: (pose) => {
              eng.setCamOrbitTarget(pose);
            },
            shouldAbort: callbacks.shouldAbort,
            isPaused: callbacks.isPaused,
            detailStyle: callbacks.detailStyle,
          },
        );
        eng.scene.add(director.root);
        eng.kitchenScenario2Director = director;
        eng.requestRender();

        return director.start().then((completed) => {
          eng.scene.remove(director.root);
          director.dispose();
          if (eng.kitchenScenario2Director === director) {
            eng.kitchenScenario2Director = null;
          }
          setScenarioTransition({ effect: 'fade-black', alpha: 0, barsRatio: 0 });
          eng.requestRender();
          return completed;
        });
      },
      runJsonScenario(script, modules, selectedId, callbacks, cameraAnchors) {
        const eng = engineRef.current;
        if (!eng) return Promise.resolve(false);
        if (eng.kitchenScenario2Director) {
          eng.scene.remove(eng.kitchenScenario2Director.root);
          eng.kitchenScenario2Director.dispose();
          eng.kitchenScenario2Director = null;
        }
        if (eng.jsonScenarioDirector) {
          eng.scene.remove(eng.jsonScenarioDirector.root);
          eng.jsonScenarioDirector.dispose();
          eng.jsonScenarioDirector = null;
        }
        const bounds = getRoomBounds(propsRef.current.room);
        const roomCenter = {
          x: (bounds.minX + bounds.maxX) * 0.5,
          z: (bounds.minZ + bounds.maxZ) * 0.5,
        };
        const director = new JsonScenarioDirector(
          script,
          modules,
          selectedId,
          roomCenter,
          eng.moduleMeshes,
          eng.maxAnisotropy,
          {
            onCue: callbacks.onCue,
            onSfx: callbacks.onSfx,
            onProgress: callbacks.onProgress,
            onSetRenderMode: callbacks.onSetRenderMode,
            onSetLighting: callbacks.onSetLighting,
            initialLighting: propsRef.current.visualizationSettings ?? DEFAULT_VISUALIZATION_SETTINGS,
            onLightingFrame: (patch) => {
              if (!patch) {
                eng.scenarioLightingOverride = null;
              } else {
                eng.scenarioLightingOverride = {
                  ...(eng.scenarioLightingOverride ?? {}),
                  ...patch,
                };
              }
              eng.requestRender();
            },
            onUpdateModulesBatch: (nextMods, stallRender) => {
              callbacks.onUpdateModulesBatch(nextMods, stallRender);
              window.setTimeout(() => director.rebindModuleGroups(), 75);
            },
            onRestoreVisuals: () => {
              eng.scenarioLightingOverride = null;
              callbacks.onRestoreVisuals();
            },
            onFadeOut: (alpha) => {
              callbacks.onFadeOut(alpha);
            },
            onTransition: (st) => {
              setScenarioTransition(st);
              callbacks.onTransition?.(st);
            },
            onCameraTarget: (pose) => {
              eng.setCamOrbitTarget(pose);
            },
            onWaitForSpeechIdle: callbacks.onWaitForSpeechIdle,
            shouldAbort: callbacks.shouldAbort,
            isPaused: callbacks.isPaused,
            detailStyle: callbacks.detailStyle,
          },
          {
            roomFeatures: propsRef.current.roomFeatures,
            roomBounds: {
              minX: bounds.minX * MM_TO_M,
              maxX: bounds.maxX * MM_TO_M,
              minZ: bounds.minZ * MM_TO_M,
              maxZ: bounds.maxZ * MM_TO_M,
              height: propsRef.current.room.height * MM_TO_M,
            },
            isSoftwareGl: eng.isSoftwareGl,
            cameraAnchors,
          },
        );
        eng.scene.add(director.root);
        eng.jsonScenarioDirector = director;
        eng.requestRender();

        return director.start().then((completed) => {
          eng.scene.remove(director.root);
          director.dispose();
          if (eng.jsonScenarioDirector === director) {
            eng.jsonScenarioDirector = null;
          }
          eng.scenarioLightingOverride = null;
          setScenarioTransition({ effect: 'fade-black', alpha: 0, barsRatio: 0 });
          eng.clearAssembly();
          eng.requestRender();
          return completed;
        });
      },
    }));

    // Initialize WebGL Scene once
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const webglSupport = getWebGLSupportState();
      if (!webglSupport.supported) {
        setWebglError('Не удалось инициализировать WebGL 3D-сцену в текущем браузере.');
        return;
      }
      const isSoftwareGl = webglSupport.isSoftwareGl;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        markWebGLUnavailable();
        setWebglError('Не удалось инициализировать WebGL 3D-сцену в текущем браузере.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure =
        propsRef.current.visualizationSettings?.exposure ??
        DEFAULT_VISUALIZATION_SETTINGS.exposure;
      renderer.localClippingEnabled = true;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.dataset.recorderSource = '3d';

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      container.appendChild(renderer.domElement);

      const maxAnisotropy = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());

      if (!isSoftwareGl) {
        RectAreaLightUniformsLib.init();
      }

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef1f6');
      scene.fog = new THREE.Fog('#eef1f6', 16, 40);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmremGenerator.dispose();
      scene.environmentIntensity =
        propsRef.current.visualizationSettings?.envIntensity ??
        DEFAULT_VISUALIZATION_SETTINGS.envIntensity;

      const hemiLight = new THREE.HemisphereLight(0xf1f5ff, 0xded6cc, 0.22);
      hemiLight.position.set(2, 8, 2);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff5e8, 2.15);
      keyLight.position.set(5.5, 6.5, 6.0);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.00055;
      keyLight.shadow.normalBias = 0.03;
      scene.add(keyLight, keyLight.target);

      const centerSpot = new THREE.SpotLight(0xfff1e0, 14, 14, Math.PI / 3.2, 0.55, 1.15);
      centerSpot.position.set(0.4, 2.55, 1.5);
      centerSpot.target.position.set(0, 0.9, 0.5);
      centerSpot.castShadow = !isSoftwareGl;
      centerSpot.shadow.mapSize.set(2048, 2048);
      centerSpot.shadow.camera.near = 0.5;
      centerSpot.shadow.camera.far = 14;
      centerSpot.shadow.bias = -0.0005;
      centerSpot.shadow.normalBias = 0.025;
      scene.add(centerSpot, centerSpot.target);

      const rakingLight = new THREE.DirectionalLight(0xfff1e0, 0.28);
      rakingLight.position.set(4.5, 1.5, 0.8);
      rakingLight.castShadow = !isSoftwareGl;
      rakingLight.shadow.mapSize.set(2048, 2048);
      rakingLight.shadow.camera.near = 0.5;
      rakingLight.shadow.camera.far = 24;
      rakingLight.shadow.bias = -0.0006;
      rakingLight.shadow.normalBias = 0.032;
      scene.add(rakingLight, rakingLight.target);

      const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.18);
      rimLight.position.set(-4, 4, -3);
      scene.add(rimLight, rimLight.target);

      const backlightLightsGroup = new THREE.Group();
      const pooledBacklightRects: THREE.RectAreaLight[] = !isSoftwareGl
        ? Array.from({ length: 8 }, () => {
            const rl = new THREE.RectAreaLight(0xffe7c2, 0, 0.6, 0.026);
            rl.visible = false;
            backlightLightsGroup.add(rl);
            return rl;
          })
        : [];
      const pooledBacklightSpots: THREE.SpotLight[] = isSoftwareGl
        ? Array.from({ length: 8 }, () => {
            const sp = new THREE.SpotLight(0xffe7c2, 0, 1.5, Math.PI / 2.6, 0.85, 2.0);
            sp.castShadow = false;
            sp.visible = false;
            backlightLightsGroup.add(sp, sp.target);
            return sp;
          })
        : [];
      scene.add(backlightLightsGroup);

      const windowLightsGroup = new THREE.Group();
      const pooledWindowSpots: THREE.SpotLight[] = Array.from({ length: 4 }, (_, idx) => {
        const sp = new THREE.SpotLight(0xeef6ff, 0, 11, Math.PI / 3.4, 0.72, 0.9);
        if (idx === 0 && !isSoftwareGl) {
          sp.castShadow = true;
          sp.shadow.mapSize.set(2048, 2048);
          sp.shadow.camera.near = 0.6;
          sp.shadow.camera.far = 14;
          sp.shadow.bias = -0.00065;
          sp.shadow.normalBias = 0.035;
        } else {
          sp.castShadow = false;
        }
        sp.visible = false;
        windowLightsGroup.add(sp, sp.target);
        return sp;
      });
      const pooledWindowFills: THREE.PointLight[] = Array.from({ length: 4 }, () => {
        const pt = new THREE.PointLight(0xeef6ff, 0, 6.5, 1.15);
        pt.castShadow = false;
        pt.visible = false;
        windowLightsGroup.add(pt);
        return pt;
      });
      scene.add(windowLightsGroup);

      let rectLeft: THREE.RectAreaLight | null = null;
      let rectRight: THREE.RectAreaLight | null = null;
      if (!isSoftwareGl) {
        rectLeft = new THREE.RectAreaLight(0xffffff, 0, 1.35, 0.75);
        rectLeft.position.set(-1.1, 2.45, 1.4);
        scene.add(rectLeft);

        rectRight = new THREE.RectAreaLight(0xffffff, 0, 1.35, 0.75);
        rectRight.position.set(1.1, 2.45, 1.4);
        scene.add(rectRight);
      }

      const aspect = width / Math.max(1, height);
      const perspCam = new THREE.PerspectiveCamera(42, aspect, 0.12, 42);
      const frustumHalfH = 2.4;
      const orthoCam = new THREE.OrthographicCamera(
        -frustumHalfH * aspect,
        frustumHalfH * aspect,
        frustumHalfH,
        -frustumHalfH,
        -18,
        28,
      );

      const controls = new OrbitControls(perspCam as THREE.Camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.09;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.minDistance = 0.25;
      controls.maxDistance = 20;

      const roomGroup = new THREE.Group();
      const luminairesGroup = new THREE.Group();
      const modulesGroup = new THREE.Group();
      const featuresGroup = new THREE.Group();
      const gizmoGroup = new THREE.Group();
      const guidesGroup = new THREE.Group();
      const dimsGroup = new THREE.Group();
      const customDimsGroup = new THREE.Group();
      const sectionCapGroup = new THREE.Group();
      const sectionContoursGroup = new THREE.Group();
      const sectionHelperGroup = new THREE.Group();
      scene.add(
        roomGroup,
        luminairesGroup,
        modulesGroup,
        featuresGroup,
        sectionCapGroup,
        sectionContoursGroup,
        sectionHelperGroup,
        gizmoGroup,
        guidesGroup,
        dimsGroup,
        customDimsGroup,
      );

      const hatchTex = createSectionHatchTexture(maxAnisotropy);
      const hatchCapMat = new THREE.MeshBasicMaterial({
        map: hatchTex,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const hatchOutlineMat = new THREE.LineBasicMaterial({
        color: 0x0f172a,
      });
      const localContourMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uLocalCutShape: sectionShaderUniforms.uLocalCutShape,
          uLocalCutCenter: sectionShaderUniforms.uLocalCutCenter,
          uLocalCutRadius: sectionShaderUniforms.uLocalCutRadius,
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uLocalCutShape;
          uniform vec3 uLocalCutCenter;
          uniform float uLocalCutRadius;
          varying vec3 vWorldPos;
          void main() {
            vec3 d = vWorldPos - uLocalCutCenter;
            bool inside = false;
            if (uLocalCutShape < 0.5) {
              inside = length(d) <= uLocalCutRadius;
            } else if (uLocalCutShape < 1.5) {
              inside = max(max(abs(d.x), abs(d.y)), abs(d.z)) <= uLocalCutRadius;
            } else {
              inside = (length(d.xz) <= uLocalCutRadius) && (abs(d.y) <= uLocalCutRadius);
            }
            if (!inside) discard;
            gl_FragColor = vec4(0.18, 0.28, 0.45, 0.22);
          }
        `,
      });

      // Drag-from-catalog Ghost Mesh
      const ghostGeo = new THREE.BoxGeometry(1, 1, 1);
      const ghostMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const ghostMesh = new THREE.Mesh(ghostGeo, ghostMat);
      ghostMesh.visible = false;
      const ghostEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghostGeo),
        new THREE.LineBasicMaterial({ color: 0x1d4ed8 }),
      );
      ghostMesh.add(ghostEdges);
      scene.add(ghostMesh);

      // Dimension tool snap cursor sphere
      const dimCursorGeo = new THREE.SphereGeometry(0.032, 14, 14);
      const dimCursorMat = new THREE.MeshBasicMaterial({ color: 0xea580c, depthTest: false });
      const dimCursorMesh = new THREE.Mesh(dimCursorGeo, dimCursorMat);
      dimCursorMesh.visible = false;
      dimCursorMesh.renderOrder = 25;
      scene.add(dimCursorMesh);

      const moduleMeshes = new Map<string, THREE.Group>();
      const featureMeshes = new Map<string, THREE.Group>();

      const camAnim = {
        active: false,
        targetPos: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
        targetOrthoZoom: 1,
      };

      const recordingFx = {
        effect: 'none' as CameraEffectPreset,
        active: false,
        userInteracting: false,
        resumeAt: 0,
        pendulumElapsed: 0,
        pendulumBaseOffset: new THREE.Vector3(),
      };

      let requestRenderRef = () => {};
      const assemblyRunner = createAssemblyRunner({
        scene,
        perspCam,
        controls,
        moduleMeshes,
        engineRef,
        propsRef,
        onRequestRender: () => requestRenderRef(),
      });
      const {
        assemblyHw,
        camOrbit,
        setCamOrbitTarget,
        clearAssembly,
        stepAssemblyTick,
        startAssemblyForModule,
        getActiveAssemblyModuleId,
        isAssemblingModule,
      } = assemblyRunner;

      const lightingLoop = createViewportLightingLoop({
        container,
        scene,
        renderer,
        perspCam,
        controls,
        isSoftwareGl,
        hemiLight,
        keyLight,
        centerSpot,
        rakingLight,
        rimLight,
        rectLeft,
        rectRight,
        pooledBacklightRects,
        pooledBacklightSpots,
        pooledWindowSpots,
        pooledWindowFills,
        luminairesGroup,
        modulesGroup,
        featuresGroup,
        moduleMeshes,
        camAnim,
        recordingFx,
        camOrbit,
        stepAssemblyTick,
        engineRef,
        propsRef,
      });
      const { rigState, requestRender, disposeLoop } = lightingLoop;
      requestRenderRef = requestRender;

      const rebuildRoom = () => {
        const { room, roomFeatures, showGrid } = propsRef.current;
        buildRoomAndLuminaires({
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
        });
      };

      const syncEntities = () => {
        const { modules, roomFeatures, renderMode } = propsRef.current;
        syncSceneEntities({
          modules,
          roomFeatures,
          renderMode,
          maxAnisotropy,
          modulesGroup,
          featuresGroup,
          moduleMeshes,
          featureMeshes,
          engine: engineRef.current,
          activeAssemblyModuleId: getActiveAssemblyModuleId(),
          requestRender,
        });
      };

      const updateGizmoAndDims = () => {
        const {
          modules,
          roomFeatures,
          selectedId,
          selectedType,
          collisionDetection,
          showDimensions,
        } = propsRef.current;
        updateGizmoAndDims3D({
          modules,
          roomFeatures,
          selectedId,
          selectedType,
          collisionDetection,
          showDimensions,
          gizmoGroup,
          dimsGroup,
          requestRender,
        });
      };

      const updateCustomDims = (previewEnd: { x: number; y: number; z: number } | null = null) => {
        const { customDimensions, showDimensions, renderMode, section, modules, dimToolMode } =
          propsRef.current;
        updateCustomDims3D({
          customDimensions,
          showDimensions,
          renderMode,
          section,
          modules,
          dimToolMode,
          selectedDimId: selectedDimIdRef.current,
          customDimsGroup,
          engine: engineRef.current,
          previewEnd,
          requestRender,
        });
      };

      const updateSnapGuides = (guides: SnapGuide[]) => {
        updateSnapGuides3D({
          guides,
          guidesGroup,
          requestRender,
        });
      };

      const updateSectionVisuals = () => {
        const { section, renderMode, room } = propsRef.current;
        updateSectionVisuals3D({
          section,
          renderMode,
          room,
          scene,
          modulesGroup,
          featuresGroup,
          sectionCapGroup,
          sectionContoursGroup,
          sectionHelperGroup,
          hatchCapMat,
          hatchOutlineMat,
          localContourMat,
          requestRender,
        });
      };

      const applyCameraPreset = (mode: CameraViewMode, immediate = false) => {
        const { room } = propsRef.current;
        const bounds = getRoomBounds(room);
        const cx = ((bounds.minX + bounds.maxX) * 0.5) * MM_TO_M;
        const cy = (room.height * MM_TO_M) * 0.42;
        const cz = ((bounds.minZ + bounds.maxZ) * 0.5) * MM_TO_M;
        const maxSpan = Math.max(bounds.width, bounds.depth, room.height) * MM_TO_M;

        const look = new THREE.Vector3(cx, cy, cz);
        const pos = new THREE.Vector3();
        let useOrtho = true;
        let orthoZoom = 1.0;
        const baseScale = Math.max(0.55, Math.min(1.4, 4.2 / Math.max(2.0, maxSpan)));

        switch (mode) {
          case 'perspective':
            useOrtho = false;
            pos.set(cx + maxSpan * 0.62, cy + maxSpan * 0.48, cz + maxSpan * 1.12);
            controls.enableRotate = true;
            controls.maxPolarAngle = Math.PI * 0.495;
            break;
          case 'axonometry':
            pos.set(cx + 6.5, cy + 5.2, cz + 6.5);
            orthoZoom = 0.88 * baseScale;
            controls.enableRotate = true;
            controls.maxPolarAngle = Math.PI * 0.495;
            break;
          case 'top':
            look.set(cx, 0, cz);
            pos.set(cx, 8.0, cz + 0.001);
            orthoZoom = 0.92 * baseScale;
            controls.enableRotate = false;
            break;
          case 'front':
            pos.set(cx, cy, cz + 8.0);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'back':
            pos.set(cx, cy, cz - 8.0);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'right':
            pos.set(cx + 8.0, cy, cz);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'left':
            pos.set(cx - 8.0, cy, cz);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
        }

        const eng = engineRef.current;
        if (!eng) return;

        const nextCam = useOrtho ? orthoCam : perspCam;
        if (eng.activeCam !== nextCam) {
          nextCam.position.copy(pos);
          eng.activeCam = nextCam;
          controls.object = nextCam;
        }

        if (immediate || isSoftwareGl) {
          eng.activeCam.position.copy(pos);
          controls.target.copy(look);
          if (useOrtho) {
            orthoCam.zoom = orthoZoom;
            orthoCam.updateProjectionMatrix();
          }
          camAnim.active = false;
          controls.update();
          requestRender();
        } else {
          camAnim.targetPos.copy(pos);
          camAnim.targetLook.copy(look);
          camAnim.targetOrthoZoom = orthoZoom;
          camAnim.active = true;
          requestRender();
        }
      };

      engineRef.current = {
        scene,
        renderer,
        perspCam,
        orthoCam,
        activeCam: perspCam,
        controls,
        roomGroup,
        modulesGroup,
        featuresGroup,
        gizmoGroup,
        guidesGroup,
        dimsGroup,
        customDimsGroup,
        sectionCapGroup,
        sectionContoursGroup,
        sectionHelperGroup,
        ghostMesh,
        dimCursorMesh,
        dimStartPoint: null,
        dimEndPoint: null,
        dimOffsetVec: null,
        dimOffsetMm: 0,
        dimOffsetLocked: false,
        dimChainPts: [],
        rapidOverallPreview: null,
        rapidInteriorPreview: null,
        cascadeAnims: [],
        cascadeRafId: 0,
        rapidDrag: null,
        dimSlideDrag: null,
        moduleMeshes,
        featureMeshes,
        isSoftwareGl,
        maxAnisotropy,
        requestRender,
        applyCameraPreset,
        rebuildRoom,
        syncEntities,
        updateGizmoAndDims,
        updateCustomDims,
        updateSnapGuides,
        updateSectionVisuals,
        dragState: null,
        swapAnim: null,
        camAnim,
        recordingFx,
        pendingAssemblyModuleId: null,
        assemblyHw,
        camOrbit,
        setCamOrbitTarget,
        kitchenScenario2Director: null,
        jsonScenarioDirector: null,
        scenarioLightingOverride: null,
        stepAssemblyTick,
        startAssemblyForModule,
        clearAssembly,
        isAssemblingModule,
      };

      rebuildRoom();
      syncEntities();
      updateGizmoAndDims();
      updateCustomDims(null);
      updateSectionVisuals();
      applyCameraPreset(propsRef.current.cameraMode, true);

      if (!isSoftwareGl) {
        renderer.compile(scene, perspCam);
      }

      const detachPointerHandlers = attachViewportPointerHandlers({
        domElement: renderer.domElement,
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
      });

      const resizeObserver = new ResizeObserver(() => {
        const eng = engineRef.current;
        if (!eng || !container) return;
        const cw = container.clientWidth || 1;
        const ch = container.clientHeight || 1;
        const asp = cw / ch;
        eng.perspCam.aspect = asp;
        eng.perspCam.updateProjectionMatrix();

        eng.orthoCam.left = -frustumHalfH * asp;
        eng.orthoCam.right = frustumHalfH * asp;
        eng.orthoCam.top = frustumHalfH;
        eng.orthoCam.bottom = -frustumHalfH;
        eng.orthoCam.updateProjectionMatrix();

        eng.renderer.setSize(cw, ch, false);
        eng.requestRender();
      });
      resizeObserver.observe(container);

      const handleContextLost = (ev: Event) => {
        ev.preventDefault();
        setWebglError('Контекст 3D-рендеринга временно приостановлен. Перезагрузите страницу.');
      };
      const handleContextRestored = () => {
        setWebglError(null);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      return () => {
        disposeLoop();
        if (engineRef.current?.cascadeRafId) {
          cancelAnimationFrame(engineRef.current.cascadeRafId);
        }
        resizeObserver.disconnect();
        detachPointerHandlers();
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        controls.dispose();
        disposeGroupChildren(roomGroup);
        disposeGroupChildren(luminairesGroup);
        disposeGroupChildren(modulesGroup);
        disposeGroupChildren(featuresGroup);
        disposeGroupChildren(gizmoGroup);
        disposeGroupChildren(guidesGroup);
        disposeGroupChildren(dimsGroup);
        disposeGroupChildren(customDimsGroup);
        disposeGroupChildren(sectionCapGroup);
        disposeGroupChildren(sectionContoursGroup);
        disposeGroupChildren(sectionHelperGroup);
        hatchCapMat.dispose();
        hatchOutlineMat.dispose();
        localContourMat.dispose();
        ghostGeo.dispose();
        ghostMat.dispose();
        dimCursorGeo.dispose();
        dimCursorMat.dispose();
        clearAssembly();
        assemblyHw.dispose();
        scene.remove(assemblyHw.root);
        syncRealisticPhotoSheetsForScene(false, [], 1);
        disposeCachedTexturesAndMaterials();
        renderer.dispose();
        if (renderer.domElement.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
        engineRef.current = null;
      };
    }, []);

    const featureCutoutKey = props.roomFeatures
      .filter((f) => f.kind === 'window' || f.kind === 'door')
      .map(
        (f) =>
          `${f.id}:${f.visible ? 1 : 0}:${Math.round(f.x)}:${Math.round(f.y)}:${Math.round(f.z)}:${Math.round(f.w)}:${Math.round(f.h)}:${Math.round(f.d)}:${Math.round(f.rotationY)}`,
      )
      .join('|');

    useEffect(() => {
      engineRef.current?.rebuildRoom();
    }, [props.room, props.showGrid, featureCutoutKey]);

    useEffect(() => {
      engineRef.current?.requestRender();
    }, [
      props.visualizationSettings,
      props.modules,
      props.roomFeatures,
      props.renderMode,
      props.cameraMode,
      props.materialRevision,
    ]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.syncEntities();
      eng.updateGizmoAndDims();
      eng.updateSectionVisuals();
    }, [
      props.modules,
      props.roomFeatures,
      props.selectedId,
      props.selectedType,
      props.collisionDetection,
      props.showDimensions,
      props.renderMode,
      props.materialRevision,
      photoSheetRev,
    ]);

    useEffect(() => {
      if (engineRef.current?.dragState) return;
      for (const id of Array.from(preOverlapOriginsRef.current.keys())) {
        const mod = props.modules.find((m) => m.id === id);
        if (!mod || findCollisions(mod, props.modules).length === 0) {
          preOverlapOriginsRef.current.delete(id);
        }
      }
    }, [props.modules]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const isRealistic = props.renderMode === 'realistic';
      const activeIds = new Set<string>();
      if (isRealistic) {
        for (const mod of props.modules) {
          if (!mod.visible) continue;
          activeIds.add(mod.bodyMaterialId);
          activeIds.add(mod.frontMaterialId);
          if (mod.hasCountertop) {
            activeIds.add(mod.topMaterialId);
          }
        }
      }
      syncRealisticPhotoSheetsForScene(
        isRealistic,
        Array.from(activeIds),
        eng.maxAnisotropy,
        () => {
          const currentEng = engineRef.current;
          if (!currentEng) return;
          currentEng.syncEntities();
          currentEng.requestRender();
        },
      );
    }, [props.renderMode, props.modules, props.materialRevision, photoSheetRev]);

    useEffect(() => {
      engineRef.current?.updateSectionVisuals();
    }, [props.section, props.room]);

    useEffect(() => {
      engineRef.current?.updateCustomDims(null);
    }, [
      props.customDimensions,
      selectedDimId,
      props.showDimensions,
      props.renderMode,
      props.section.enabled,
      props.modules,
    ]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.dimStartPoint = null;
      eng.dimEndPoint = null;
      eng.dimOffsetVec = null;
      eng.dimOffsetMm = 0;
      eng.dimOffsetLocked = false;
      eng.dimChainPts = [];
      eng.rapidOverallPreview = null;
      eng.rapidInteriorPreview = null;
      if (!props.dimensionToolActive) {
        eng.dimCursorMesh.visible = false;
        setDimDraftInfo(null);
        setHoverState('none');
      } else {
        setDimDraftInfo({ step: 1 });
        setHoverState('crosshair');
      }
      eng.updateCustomDims(null);
    }, [props.dimensionToolActive, props.dimToolMode]);

    useEffect(() => {
      engineRef.current?.applyCameraPreset(props.cameraMode, false);
    }, [props.cameraMode]);

    const { handleDragOver, handleDragLeave, handleDrop } = useViewportDnD({
      engineRef,
      props,
      setMaterialDropHint,
    });

    return (
      <div
        className="absolute inset-0 overflow-hidden bg-[#eef1f6]"
        style={{
          cursor:
            hoverState === 'crosshair' ||
            (props.section.enabled &&
              ((props.section.mode === 'plane' && props.section.pickPlaneActive) ||
                (props.section.mode === 'local' && props.section.pickCenterActive)))
              ? 'crosshair'
              : hoverState === 'grab'
                ? 'grab'
                : 'default',
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div ref={mountRef} className="absolute inset-0" />

        <SceneOverlaysHUD
          materialDropHint={materialDropHint}
          dimensionToolActive={props.dimensionToolActive}
          dimToolMode={props.dimToolMode}
          dimDraftInfo={dimDraftInfo}
          onToggleDimensionTool={props.onToggleDimensionTool}
          selectedDimId={selectedDimId}
          onDeleteCustomDimension={props.onDeleteCustomDimension}
          onClearSelectedDim={() => setSelectedDimId(null)}
          section={props.section}
          webglError={webglError}
          scenarioTransition={scenarioTransition}
        />

        {contextMenu && (
          <SceneContextMenu
            contextMenu={contextMenu}
            section={props.section}
            dimensionToolActive={props.dimensionToolActive}
            dimToolMode={props.dimToolMode}
            selectedDimId={selectedDimId}
            savedSectionCount={props.savedSectionCount}
            useRadialMenu={props.useRadialMenu}
            onClose={() => setContextMenu(null)}
            onSwitchToRadial={setRadialMenu}
            onDeleteCustomDimension={props.onDeleteCustomDimension}
            onClearSelectedDim={() => setSelectedDimId(null)}
            onDuplicateModule={props.onDuplicateModule}
            onRotateModule={props.onRotateModule}
            onDeleteModule={props.onDeleteModule}
            onDeleteFeature={props.onDeleteFeature}
            onUpdateSection={props.onUpdateSection}
            onChangeDimToolMode={props.onChangeDimToolMode}
            onToggleDimensionTool={props.onToggleDimensionTool}
            onCaptureSectionSnapshot={props.onCaptureSectionSnapshot}
            onToggleRadialMenu={props.onToggleRadialMenu}
          />
        )}

        {/* Radial Pie Menu in 3D Scene */}
        {radialMenu && (
          <RadialPieMenu
            x={radialMenu.x}
            y={radialMenu.y}
            items={SCENE_RADIAL_COMMANDS}
            activeId={
              props.dimensionToolActive ? `dim:${props.dimToolMode ?? 'linear'}` : 'select'
            }
            onSelect={(id) => {
              const { x, y, targetType, targetId, worldPt, hitNormal } = radialMenu;
              setRadialMenu(null);
              if (id === 'select') {
                props.onToggleDimensionTool?.(false);
                return;
              }
              if (id === 'sec:settings') {
                setContextMenu({
                  x,
                  y,
                  targetType: targetType ?? 'empty',
                  targetId,
                  worldPt,
                  hitNormal,
                });
                return;
              }
              if (id === 'sec:local') {
                props.onToggleDimensionTool?.(false);
                props.onUpdateSection({
                  enabled: true,
                  mode: 'local',
                  localCenter: worldPt ?? props.section.localCenter,
                  pickCenterActive: !worldPt,
                });
                return;
              }
              if (id === 'sec:plane') {
                props.onToggleDimensionTool?.(false);
                props.onUpdateSection({
                  enabled: true,
                  mode: 'plane',
                  pickPlaneActive: true,
                });
                return;
              }
              if (id.startsWith('dim:')) {
                const mode = id.slice(4) as DimToolMode;
                props.onChangeDimToolMode?.(mode);
                props.onToggleDimensionTool?.(true);
              }
            }}
            onClose={() => setRadialMenu(null)}
          />
        )}

        <ScenePromptsOverlay
          pendingInteriorPrompt={pendingInteriorPrompt}
          setPendingInteriorPrompt={setPendingInteriorPrompt}
          interiorIncludeCrossed={interiorIncludeCrossed}
          setInteriorIncludeCrossed={setInteriorIncludeCrossed}
          pendingRowLevelPrompt={pendingRowLevelPrompt}
          setPendingRowLevelPrompt={setPendingRowLevelPrompt}
          pendingSwapPrompt={pendingSwapPrompt}
          setPendingSwapPrompt={setPendingSwapPrompt}
          engineRef={engineRef}
          propsRef={propsRef}
          preOverlapOriginsRef={preOverlapOriginsRef}
        />
      </div>
    );
  },
);
