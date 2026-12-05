import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { ROOM_FEATURE_MAP, TEMPLATE_MAP } from '../data/catalog';
import { MATERIAL_MAP } from '../data/materials';
import {
  createSectionHatchTexture,
  disposeCachedTexturesAndMaterials,
  sectionShaderUniforms,
  syncRealisticPhotoSheetsForScene,
} from '../three/proceduralTextures';
import { initPhotoSheetStore, subscribePhotoSheets } from '../utils/photoSheetStore';
import {
  CameraViewMode,
  CustomDimension,
  DimToolMode,
  GridStepMm,
  RenderMode,
  RoomConfig,
  RoomFeature,
  SceneLuminaireType,
  SceneModule,
  SceneVisualizationSettings,
  SectionConfig,
  SnapGuide,
} from '../types/furniture';
import {
  AssemblySfxKind,
  AssemblyVisualPhase,
  CameraEffectPreset,
  NarrationDetailStyle,
  RecordedCueCategory,
  ScenarioCameraAnchor,
  ScenarioPlaybackProgress,
  ScenarioScriptV1,
  ScenarioTransitionState,
} from '../types/recording';
import {
  KitchenScenario2Director,
  Scenario2DecorPatch,
} from '../three/kitchenScenarioChoreographer';
import { JsonScenarioDirector } from '../three/jsonScenarioDirector';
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
} from '../three/assemblyChoreographer';
import { DEFAULT_VISUALIZATION_SETTINGS, kelvinToColor } from '../utils/sceneLighting';
import { getRoomBounds, getRoomPolygon, snapToNearestWall } from '../utils/roomGeometry';
import {
  computeInteriorFillChain,
  computeNeighborInteriorFillDims,
  computeRapidModuleOverallDim,
  computeRowLevelOverallDims,
} from '../utils/sectionMath';
import { getWebGLSupportState, markWebGLUnavailable } from '../utils/webglSupport';
import {
  playDimensionCascadeNote,
  playDimensionRustleSound,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
  playToolExitClick,
} from '../utils/soundFx';
import {
  findCollisions,
  findSnapSwapCandidate,
  getModuleBounds,
  resolveBlockedDragPosition,
  snapPosition,
} from '../utils/snapEngine';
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
  RoomLightingRigState,
  buildRoomAndLuminaires,
  disposeGroupChildren,
  syncSceneEntities,
} from './scene-viewport/roomSceneBuilder';
import { updateSectionVisuals3D } from './scene-viewport/sectionVisualsBuilder';
import {
  ContextMenuState,
  DimSlideDragState,
  DragState,
  M_TO_MM,
  MM_TO_M,
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  PendingSwapPromptState,
  RadialMenuState,
  RapidDragState,
  SCENE_RADIAL_COMMANDS,
  SceneEngineState,
  SceneViewportHandle,
  SceneViewportProps,
} from './scene-viewport/sceneViewportTypes';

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
    const sceneMenuActionsRef = useRef<{
      openRadialAt: (clientX: number, clientY: number) => void;
      cancelActiveDraft: () => boolean;
      commitChainIfReady: () => boolean;
    } | null>(null);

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
      renderer.toneMappingExposure = 1.06;
      renderer.localClippingEnabled = true;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

      const hemiLight = new THREE.HemisphereLight(0xf1f5ff, 0xded6cc, 0.55);
      hemiLight.position.set(2, 8, 2);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.05);
      keyLight.position.set(5.5, 6.5, 6.0);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight, keyLight.target);

      const centerSpot = new THREE.SpotLight(0xfff1e0, 24, 14, Math.PI / 3.2, 0.55, 1.15);
      centerSpot.position.set(0.4, 2.55, 1.5);
      centerSpot.target.position.set(0, 0.9, 0.5);
      centerSpot.castShadow = !isSoftwareGl;
      centerSpot.shadow.mapSize.set(2048, 2048);
      centerSpot.shadow.camera.near = 0.3;
      centerSpot.shadow.camera.far = 14;
      centerSpot.shadow.bias = -0.00025;
      centerSpot.shadow.normalBias = 0.015;
      scene.add(centerSpot, centerSpot.target);

      const rakingLight = new THREE.DirectionalLight(0xfff1e0, 0.38);
      rakingLight.position.set(4.5, 1.5, 0.8);
      rakingLight.castShadow = !isSoftwareGl;
      rakingLight.shadow.mapSize.set(2048, 2048);
      rakingLight.shadow.camera.near = 0.5;
      rakingLight.shadow.camera.far = 24;
      rakingLight.shadow.bias = -0.0003;
      rakingLight.shadow.normalBias = 0.018;
      scene.add(rakingLight, rakingLight.target);

      const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.42);
      rimLight.position.set(-4, 4, -3);
      scene.add(rimLight, rimLight.target);

      const backlightLightsGroup = new THREE.Group();
      const pooledBacklights: THREE.PointLight[] = Array.from({ length: 8 }, () => {
        const pt = new THREE.PointLight(0xffe7c2, 0, 2.4, 1.65);
        pt.castShadow = false;
        pt.visible = false;
        backlightLightsGroup.add(pt);
        return pt;
      });
      scene.add(backlightLightsGroup);

      const windowLightsGroup = new THREE.Group();
      const pooledWindowSpots: THREE.SpotLight[] = Array.from({ length: 4 }, (_, idx) => {
        const sp = new THREE.SpotLight(0xeef6ff, 0, 9, Math.PI / 3.4, 0.72, 1.05);
        if (idx === 0 && !isSoftwareGl) {
          sp.castShadow = true;
          sp.shadow.mapSize.set(1024, 1024);
          sp.shadow.camera.near = 0.25;
          sp.shadow.camera.far = 12;
          sp.shadow.bias = -0.0004;
          sp.shadow.normalBias = 0.02;
        } else {
          sp.castShadow = false;
        }
        sp.visible = false;
        windowLightsGroup.add(sp, sp.target);
        return sp;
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

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      const clock = new THREE.Clock();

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

      const assemblyHw = new AssemblyHardwareVisuals();
      scene.add(assemblyHw.root);

      const camOrbit = {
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
      let assemblySession: ActiveAssemblySession | null = null;
      let lastAssemblyStepAt = 0;

      const setCamOrbitTarget = (pose: {
        lookX: number;
        lookY: number;
        lookZ: number;
        azimuthRad: number;
        radiusM: number;
        heightOffsetM: number;
        fovDeg?: number;
        rollDeg?: number;
        damping?: number;
      }) => {
        if (!camOrbit.active) {
          // Initialize smoothly from current perspective camera relative to target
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
        requestRender();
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
                // Finished full per-part assembly of this module!
                restoreModuleAssemblyParts(s.plan.parts);
                s.plan.group.position.set(
                  s.plan.finalXMm * MM_TO_M,
                  s.plan.finalYMm * MM_TO_M,
                  s.plan.finalZMm * MM_TO_M,
                );
                s.plan.group.rotation.set(
                  0,
                  THREE.MathUtils.degToRad(s.plan.finalRotDeg),
                  0,
                );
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
            requestRender();
          };
          tryBindGroup();
        });
      };

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || !gl.fenceSync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const _visColorA = new THREE.Color();
      const _visColorB = new THREE.Color();
      const _visSunColor = new THREE.Color();
      const _visBacklightColor = new THREE.Color();
      const _visWindowColor = new THREE.Color();
      const _tmpVecA = new THREE.Vector3();
      const roomCenterState = { cx: 2.0, cz: 1.5, rh: 2.7, maxSpan: 5.0 };
      let rakingCustomActive = false;
      const rigState: RoomLightingRigState = {
        roomCenterState,
        roomLightingScale: 1.0,
        lampLensMats: [],
        softboxDiffuserMat: null,
        trackFixturesGroup: null,
        softboxFixturesGroup: null,
      };

      const visState = {
        bg: new THREE.Color('#eef1f6'),
        envIntensity:
          propsRef.current.visualizationSettings?.envIntensity ??
          DEFAULT_VISUALIZATION_SETTINGS.envIntensity,
        exposure:
          propsRef.current.visualizationSettings?.exposure ??
          DEFAULT_VISUALIZATION_SETTINGS.exposure,
        hemiIntensity: 0.55,
        keyIntensity: 1.05,
        centerSpotIntensity: 24,
        rakingIntensity: 0.38,
        rimIntensity: 0.42,
        rectIntensity: 0,
        softboxEmissive: 0,
        lensEmissive: 1.35,
        backlightIntensity:
          propsRef.current.visualizationSettings?.backlightIntensity ??
          DEFAULT_VISUALIZATION_SETTINGS.backlightIntensity,
        windowIntensity:
          propsRef.current.visualizationSettings?.windowLightIntensity ??
          DEFAULT_VISUALIZATION_SETTINGS.windowLightIntensity,
      };

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          const eng = engineRef.current;
          if (!eng) {
            renderBusy = false;
            return;
          }

          const dt = Math.min(0.05, clock.getDelta() || 0.016);

          // Step Showroom-derived 3D scene lighting rig + Backlight + Environment smoothly
          const baseVis = propsRef.current.visualizationSettings ?? DEFAULT_VISUALIZATION_SETTINGS;
          const visOverride = eng.scenarioLightingOverride;
          const vis = visOverride ? { ...baseVis, ...visOverride } : baseVis;
          const curRenderMode = propsRef.current.renderMode;
          const curCamMode = propsRef.current.cameraMode;
          const mult = vis.lightIntensity;
          const sunMult = vis.sunIntensity ?? 1.0;
          const kelvinColor = kelvinToColor(vis.colorTempK, _visColorA);
          const sunColor = kelvinToColor(vis.sunColorTempK ?? vis.colorTempK, _visSunColor);
          const backlightColor = kelvinToColor(vis.backlightColorTempK, _visBacklightColor);
          const windowColor = kelvinToColor(vis.windowLightTempK, _visWindowColor);

          let targetBgHex = 0xeef1f6;
          let targetHemi = 0.52 * (0.65 + mult * 0.35);
          let targetKey = 1.02 * mult * sunMult;
          let targetCenterSpot = 24 * mult * rigState.roomLightingScale;
          let targetRaking = 0.38 * mult;
          let targetRim = 0.44 * mult;
          let targetRect = 0;
          let targetEnv = vis.envIntensity * Math.min(1.35, 0.65 + mult * 0.35);
          let targetSoftboxEmissive = 0;
          let targetLensEmissive = Math.max(0.45, mult * 1.4);

          if (vis.luminaireType === 'grazing-raking') {
            targetBgHex = 0xd6dde8;
            targetHemi = 0.24;
            targetKey = 0.42 * mult * sunMult;
            targetCenterSpot = 8 * mult * rigState.roomLightingScale;
            targetRaking = 2.55 * mult;
            targetRim = 0.36 * mult;
            targetEnv = vis.envIntensity * 0.42;
            targetLensEmissive = 0.3 * mult;
          } else if (vis.luminaireType === 'studio-softbox') {
            targetBgHex = 0xf4f7fb;
            targetHemi = 0.68 * Math.min(1.3, 0.7 + mult * 0.3);
            targetKey = 0.88 * mult * sunMult;
            targetCenterSpot = 8 * mult * rigState.roomLightingScale;
            targetRaking = isSoftwareGl ? 1.28 * mult : 0.56 * mult;
            targetRim = 0.58 * mult;
            targetRect = isSoftwareGl ? 0 : 7.2 * mult;
            targetEnv = vis.envIntensity * 1.25 * Math.min(1.35, 0.7 + mult * 0.3);
            targetSoftboxEmissive = 1.35 * mult;
            targetLensEmissive = 0.25 * mult;
          } else if (vis.luminaireType === 'evening-gallery') {
            targetBgHex = curRenderMode === 'wireframe' ? 0xeef1f6 : 0x131823;
            targetHemi = 0.11;
            targetKey = 0.2 * mult * sunMult;
            targetCenterSpot = 42 * mult * rigState.roomLightingScale;
            targetRaking = 0.36 * mult;
            targetRim = 0.85 * mult;
            targetEnv = vis.envIntensity * 0.2;
            targetLensEmissive = Math.max(0.55, mult * 1.65);
          }

          if (vis.rakingIntensity !== undefined) {
            targetRaking = vis.rakingIntensity;
          }
          if (vis.rimIntensity !== undefined) {
            targetRim = vis.rimIntensity;
          }

          if (curRenderMode === 'wireframe') {
            targetBgHex = 0xeef1f6;
          }

          const targetBacklight =
            vis.backlightEnabled && curRenderMode !== 'wireframe' ? vis.backlightIntensity : 0;
          const targetWindowLight =
            vis.windowLightEnabled && curRenderMode !== 'wireframe' ? vis.windowLightIntensity : 0;

          const targetExposure = vis.exposure;
          const wantShadows = !isSoftwareGl && vis.shadowsEnabled;
          if (renderer.shadowMap.enabled !== wantShadows) {
            renderer.shadowMap.enabled = wantShadows;
            keyLight.castShadow = wantShadows;
            centerSpot.castShadow = wantShadows;
            rakingLight.castShadow = wantShadows;
            if (pooledWindowSpots[0]) pooledWindowSpots[0].castShadow = wantShadows;
            renderer.shadowMap.needsUpdate = true;
          }

          // Shadow softness (PCFSoftShadowMap radius)
          const shadowRadius = vis.shadowSoftness ?? 2.2;
          if (Math.abs(keyLight.shadow.radius - shadowRadius) > 0.05) {
            keyLight.shadow.radius = shadowRadius;
            centerSpot.shadow.radius = shadowRadius;
            rakingLight.shadow.radius = shadowRadius;
            if (pooledWindowSpots[0]) pooledWindowSpots[0].shadow.radius = shadowRadius;
          }

          // Edge smoothing / HiDPI supersampling scale
          const baseDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
          const targetPr = isSoftwareGl
            ? 1
            : Math.min(2.5, Math.max(1, baseDpr * ((vis.antialiasScale ?? 1.5) / 1.5)));
          if (Math.abs(renderer.getPixelRatio() - targetPr) > 0.02) {
            renderer.setPixelRatio(targetPr);
            const cw = container.clientWidth || 1;
            const ch = container.clientHeight || 1;
            renderer.setSize(cw, ch, false);
          }

          const lambdaLight = visOverride ? 22 : 10;
          if (isSoftwareGl) {
            visState.bg.setHex(targetBgHex);
            visState.envIntensity = targetEnv;
            visState.exposure = targetExposure;
            visState.hemiIntensity = targetHemi;
            visState.keyIntensity = targetKey;
            visState.centerSpotIntensity = targetCenterSpot;
            visState.rakingIntensity = targetRaking;
            visState.rimIntensity = targetRim;
            visState.rectIntensity = targetRect;
            visState.softboxEmissive = targetSoftboxEmissive;
            visState.lensEmissive = targetLensEmissive;
            visState.backlightIntensity = targetBacklight;
            visState.windowIntensity = targetWindowLight;
          } else {
            const cAlpha = 1 - Math.exp(-lambdaLight * dt);
            visState.bg.lerp(_visColorB.setHex(targetBgHex), cAlpha);
            visState.envIntensity = THREE.MathUtils.damp(visState.envIntensity, targetEnv, lambdaLight, dt);
            visState.exposure = THREE.MathUtils.damp(visState.exposure, targetExposure, lambdaLight, dt);
            visState.hemiIntensity = THREE.MathUtils.damp(visState.hemiIntensity, targetHemi, lambdaLight, dt);
            visState.keyIntensity = THREE.MathUtils.damp(visState.keyIntensity, targetKey, lambdaLight, dt);
            visState.centerSpotIntensity = THREE.MathUtils.damp(visState.centerSpotIntensity, targetCenterSpot, lambdaLight, dt);
            visState.rakingIntensity = THREE.MathUtils.damp(visState.rakingIntensity, targetRaking, lambdaLight, dt);
            visState.rimIntensity = THREE.MathUtils.damp(visState.rimIntensity, targetRim, lambdaLight, dt);
            visState.rectIntensity = THREE.MathUtils.damp(visState.rectIntensity, targetRect, lambdaLight, dt);
            visState.softboxEmissive = THREE.MathUtils.damp(visState.softboxEmissive, targetSoftboxEmissive, lambdaLight, dt);
            visState.lensEmissive = THREE.MathUtils.damp(visState.lensEmissive, targetLensEmissive, lambdaLight, dt);
            visState.backlightIntensity = THREE.MathUtils.damp(visState.backlightIntensity, targetBacklight, lambdaLight, dt);
            visState.windowIntensity = THREE.MathUtils.damp(visState.windowIntensity, targetWindowLight, lambdaLight, dt);
          }

          (scene.background as THREE.Color).copy(visState.bg);
          if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(visState.bg);
          scene.environmentIntensity = visState.envIntensity;
          renderer.toneMappingExposure = visState.exposure;

          hemiLight.intensity = visState.hemiIntensity;
          hemiLight.color.setHex(0xdbeafe).lerp(kelvinColor, 0.28);

          // Spherical Sun / KeyLight placement
          const sunAzRad = THREE.MathUtils.degToRad(vis.sunAzimuthDeg ?? 38);
          const sunElRad = THREE.MathUtils.degToRad(vis.sunElevationDeg ?? 48);
          const sunDist = Math.max(6.5, roomCenterState.maxSpan * 1.45);
          keyLight.target.position.set(roomCenterState.cx, 0.8, roomCenterState.cz);
          keyLight.target.updateMatrixWorld();
          keyLight.position.set(
            roomCenterState.cx + Math.sin(sunAzRad) * Math.cos(sunElRad) * sunDist,
            0.8 + Math.sin(sunElRad) * sunDist,
            roomCenterState.cz + Math.cos(sunAzRad) * Math.cos(sunElRad) * sunDist,
          );
          keyLight.intensity = visState.keyIntensity;
          keyLight.color.copy(sunColor);

          centerSpot.intensity = visState.centerSpotIntensity;
          centerSpot.color.copy(kelvinColor);

          if (vis.rakingAzimuthDeg !== undefined) {
            rakingCustomActive = true;
            const rakeAzRad = THREE.MathUtils.degToRad(vis.rakingAzimuthDeg);
            const rakeDist = Math.max(3.6, roomCenterState.maxSpan * 0.88);
            const aimY = Math.min(0.95, roomCenterState.rh * 0.36);
            rakingLight.target.position.set(roomCenterState.cx, aimY, roomCenterState.cz);
            rakingLight.target.updateMatrixWorld();
            rakingLight.position.set(
              roomCenterState.cx + Math.sin(rakeAzRad) * rakeDist,
              Math.max(1.08, roomCenterState.rh * 0.48),
              roomCenterState.cz + Math.cos(rakeAzRad) * rakeDist,
            );
          } else if (rakingCustomActive) {
            rakingCustomActive = false;
            rakingLight.position.set(
              roomCenterState.cx + roomCenterState.maxSpan * 0.85 + 1.5,
              Math.max(1.25, roomCenterState.rh * 0.52),
              roomCenterState.cz + 0.55,
            );
          }
          rakingLight.intensity = visState.rakingIntensity;
          rakingLight.color.copy(kelvinColor);

          rimLight.intensity = visState.rimIntensity;
          rimLight.color.setHex(0x93c5fd).lerp(kelvinColor, 0.22);

          if (rectLeft && rectRight) {
            rectLeft.intensity = visState.rectIntensity;
            rectLeft.color.copy(kelvinColor);
            rectRight.intensity = visState.rectIntensity;
            rectRight.color.copy(kelvinColor);
          }

          // Furniture LED Backlight pooled PointLights + LED strips
          const litModules = propsRef.current.modules.filter((m) => m.visible && m.hasBacklight);
          const blActive = visState.backlightIntensity > 0.01 && curRenderMode !== 'wireframe';
          for (let i = 0; i < pooledBacklights.length; i++) {
            const pt = pooledBacklights[i];
            const mod = blActive ? litModules[i] : undefined;
            const grp = mod ? moduleMeshes.get(mod.id) : undefined;
            if (mod && grp) {
              grp.updateMatrixWorld(true);
              const loc = grp.userData.backlightAnchorLocal as
                | { x: number; y: number; z: number }
                | undefined;
              _tmpVecA.set(loc?.x ?? 0, loc?.y ?? -0.05, loc?.z ?? 0);
              grp.localToWorld(_tmpVecA);
              pt.position.copy(_tmpVecA);
              pt.color.copy(backlightColor);
              pt.intensity = visState.backlightIntensity * 1.55;
              pt.distance = 0.8 + (vis.backlightSpread ?? 1.15) * 1.35;
              pt.visible = true;
            } else {
              pt.intensity = 0;
              pt.visible = false;
            }
          }
          modulesGroup.traverse((obj) => {
            if (obj.userData?.isBacklightStrip && (obj as THREE.Mesh).isMesh) {
              const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
              mat.emissive.copy(backlightColor);
              mat.emissiveIntensity = blActive
                ? 0.55 + visState.backlightIntensity * 0.95
                : 0.02;
            }
          });

          // Window Daylight Influence based on installed window positions & inward normals
          const activeWindows = propsRef.current.roomFeatures.filter(
            (f) => f.kind === 'window' && f.visible,
          );
          const winActive = visState.windowIntensity > 0.01 && curRenderMode !== 'wireframe';
          for (let i = 0; i < pooledWindowSpots.length; i++) {
            const sp = pooledWindowSpots[i];
            const winFeat = winActive ? activeWindows[i] : undefined;
            if (winFeat) {
              const rotRad = THREE.MathUtils.degToRad(winFeat.rotationY);
              const nx = Math.sin(rotRad);
              const nz = Math.cos(rotRad);
              const wx = winFeat.x * MM_TO_M;
              const wy = (winFeat.y + winFeat.h * 0.55) * MM_TO_M;
              const wz = winFeat.z * MM_TO_M;
              sp.position.set(wx - nx * 0.48, wy + 0.22, wz - nz * 0.48);
              sp.target.position.set(wx + nx * 2.4, Math.max(0.2, wy - 0.85), wz + nz * 2.4);
              sp.target.updateMatrixWorld();
              sp.distance = Math.max(6.5, roomCenterState.maxSpan * 1.5);
              sp.angle = Math.min(Math.PI * 0.44, 0.62 + winFeat.w * MM_TO_M * 0.16);
              sp.color.copy(windowColor);
              sp.intensity = visState.windowIntensity * 26;
              sp.castShadow = i === 0 && wantShadows;
              if (i === 0) {
                sp.shadow.camera.far = sp.distance;
                sp.shadow.camera.updateProjectionMatrix();
              }
              sp.visible = true;
            } else {
              sp.intensity = 0;
              sp.castShadow = false;
              sp.visible = false;
            }
          }
          featuresGroup.traverse((obj) => {
            if (obj.userData?.isWindowGlass && (obj as THREE.Mesh).isMesh) {
              const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
              mat.emissive.copy(windowColor);
              mat.emissiveIntensity = winActive
                ? Math.min(1.45, 0.18 + visState.windowIntensity * 0.48)
                : 0.04;
            }
          });

          // Toggle physical ceiling fixtures cleanly (hidden in wireframe and top-down CAD plan)
          const showFixtures =
            vis.showCeilingFixtures && curRenderMode !== 'wireframe' && curCamMode !== 'top';
          luminairesGroup.visible = showFixtures;
          if (rigState.trackFixturesGroup) {
            rigState.trackFixturesGroup.visible = vis.luminaireType !== 'studio-softbox';
          }
          if (rigState.softboxFixturesGroup) {
            rigState.softboxFixturesGroup.visible = vis.luminaireType === 'studio-softbox';
          }
          if (rigState.softboxDiffuserMat) {
            rigState.softboxDiffuserMat.emissive.copy(kelvinColor);
            rigState.softboxDiffuserMat.emissiveIntensity = visState.softboxEmissive;
          }
          for (const lMat of rigState.lampLensMats) {
            lMat.emissive.copy(kelvinColor);
            lMat.emissiveIntensity = visState.lensEmissive;
          }

          _visColorB.setHex(targetBgHex);
          if (
            !isSoftwareGl &&
            (Math.abs(visState.centerSpotIntensity - targetCenterSpot) > 0.08 ||
              Math.abs(visState.rakingIntensity - targetRaking) > 0.02 ||
              Math.abs(visState.backlightIntensity - targetBacklight) > 0.01 ||
              Math.abs(visState.windowIntensity - targetWindowLight) > 0.01 ||
              Math.abs(visState.envIntensity - targetEnv) > 0.004 ||
              Math.abs(visState.exposure - targetExposure) > 0.003 ||
              Math.abs(_visColorB.r - visState.bg.r) +
                Math.abs(_visColorB.g - visState.bg.g) +
                Math.abs(_visColorB.b - visState.bg.b) >
                0.01)
          ) {
            renderDirty = true;
          }

          if (camAnim.active) {
            if (eng.isSoftwareGl) {
              eng.activeCam.position.copy(camAnim.targetPos);
              eng.controls.target.copy(camAnim.targetLook);
              if (eng.activeCam === eng.orthoCam) {
                eng.orthoCam.zoom = camAnim.targetOrthoZoom;
                eng.orthoCam.updateProjectionMatrix();
              }
              camAnim.active = false;
            } else {
              const alpha = 1 - Math.exp(-10 * dt);
              eng.activeCam.position.lerp(camAnim.targetPos, alpha);
              eng.controls.target.lerp(camAnim.targetLook, alpha);
              if (eng.activeCam === eng.orthoCam) {
                eng.orthoCam.zoom = THREE.MathUtils.lerp(
                  eng.orthoCam.zoom,
                  camAnim.targetOrthoZoom,
                  alpha,
                );
                eng.orthoCam.updateProjectionMatrix();
              }
              if (
                eng.activeCam.position.distanceTo(camAnim.targetPos) < 0.01 &&
                eng.controls.target.distanceTo(camAnim.targetLook) < 0.01
              ) {
                eng.activeCam.position.copy(camAnim.targetPos);
                eng.controls.target.copy(camAnim.targetLook);
                camAnim.active = false;
              } else {
                renderDirty = true;
              }
            }
          }

          if (eng.swapAnim) {
            const sa = eng.swapAnim;
            const elapsed = performance.now() - sa.startTime;
            const rawT = Math.min(1, Math.max(0, elapsed / sa.duration));
            const ease =
              rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
            const arc = Math.sin(rawT * Math.PI);
            const lerpAngle = (a: number, b: number, t: number) => {
              const diff = ((b - a + 540) % 360) - 180;
              return a + diff * t;
            };
            const grpA = moduleMeshes.get(sa.idA);
            const grpB = moduleMeshes.get(sa.idB);
            if (grpA) {
              grpA.position.set(
                (THREE.MathUtils.lerp(sa.fromA.x, sa.toA.x, ease) + sa.arcPerpX * arc) * MM_TO_M,
                THREE.MathUtils.lerp(sa.fromA.y, sa.toA.y, ease) * MM_TO_M,
                (THREE.MathUtils.lerp(sa.fromA.z, sa.toA.z, ease) + sa.arcPerpZ * arc) * MM_TO_M,
              );
              grpA.rotation.set(
                0,
                THREE.MathUtils.degToRad(lerpAngle(sa.fromA.rotY, sa.toA.rotY, ease)),
                0,
              );
            }
            if (grpB) {
              grpB.position.set(
                (THREE.MathUtils.lerp(sa.fromB.x, sa.toB.x, ease) - sa.arcPerpX * 0.45 * arc) * MM_TO_M,
                THREE.MathUtils.lerp(sa.fromB.y, sa.toB.y, ease) * MM_TO_M,
                (THREE.MathUtils.lerp(sa.fromB.z, sa.toB.z, ease) - sa.arcPerpZ * 0.45 * arc) * MM_TO_M,
              );
              grpB.rotation.set(
                0,
                THREE.MathUtils.degToRad(lerpAngle(sa.fromB.rotY, sa.toB.rotY, ease)),
                0,
              );
            }
            if (sa.extraAnims) {
              for (const ea of sa.extraAnims) {
                const grpE = moduleMeshes.get(ea.id);
                if (!grpE) continue;
                grpE.position.set(
                  (THREE.MathUtils.lerp(ea.from.x, ea.to.x, ease) +
                    sa.arcPerpX * ea.arcSign * arc) *
                    MM_TO_M,
                  THREE.MathUtils.lerp(ea.from.y, ea.to.y, ease) * MM_TO_M,
                  (THREE.MathUtils.lerp(ea.from.z, ea.to.z, ease) +
                    sa.arcPerpZ * ea.arcSign * arc) *
                    MM_TO_M,
                );
                grpE.rotation.set(
                  0,
                  THREE.MathUtils.degToRad(lerpAngle(ea.from.rotY, ea.to.rotY, ease)),
                  0,
                );
              }
            }
            if (rawT < 1) {
              renderDirty = true;
            } else {
              eng.swapAnim = null;
            }
          }

          if (
            recordingFx.active &&
            recordingFx.effect !== 'none' &&
            !recordingFx.userInteracting &&
            performance.now() > recordingFx.resumeAt &&
            !eng.dragState &&
            !eng.dimSlideDrag &&
            !eng.rapidDrag &&
            !camAnim.active &&
            eng.controls.enableRotate &&
            !eng.isSoftwareGl
          ) {
            if (recordingFx.effect === 'orbit-slow' || recordingFx.effect === 'mode-reveal') {
              const offset = eng.activeCam.position.clone().sub(eng.controls.target);
              offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.24 * dt);
              eng.activeCam.position.copy(eng.controls.target).add(offset);
              renderDirty = true;
            } else if (recordingFx.effect === 'follow-active') {
              const offset = eng.activeCam.position.clone().sub(eng.controls.target);
              offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.12 * dt);
              eng.activeCam.position.copy(eng.controls.target).add(offset);
              renderDirty = true;
            } else if (recordingFx.effect === 'pendulum') {
              recordingFx.pendulumElapsed += dt;
              const angle = Math.sin(recordingFx.pendulumElapsed * 0.48) * 0.44;
              const bobY = Math.sin(recordingFx.pendulumElapsed * 0.34) * 0.14;
              const offset = recordingFx.pendulumBaseOffset
                .clone()
                .applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
              offset.y = Math.max(0.25, offset.y + bobY);
              eng.activeCam.position.copy(eng.controls.target).add(offset);
              renderDirty = true;
            }
          }

          const nowPerf = performance.now();
          const isScenario2Running = eng.kitchenScenario2Director?.tick(nowPerf) ?? false;
          const isJsonScenarioRunning = eng.jsonScenarioDirector?.tick(nowPerf) ?? false;
          if (stepAssemblyTick(dt, nowPerf) || isScenario2Running || isJsonScenarioRunning) {
            renderDirty = true;
          }

          eng.controls.update();
          if (camOrbit.active && Math.abs(camOrbit.curRollDeg) > 0.05) {
            eng.activeCam.rotateZ(THREE.MathUtils.degToRad(camOrbit.curRollDeg));
          }
          renderer.render(scene, eng.activeCam);

          const done = () => {
            renderBusy = false;
            if (renderDirty) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      controls.addEventListener('change', requestRender);
      controls.addEventListener('start', () => {
        camAnim.active = false;
        recordingFx.userInteracting = true;
      });
      controls.addEventListener('end', () => {
        recordingFx.userInteracting = false;
        recordingFx.resumeAt = performance.now() + 950;
        recordingFx.pendulumBaseOffset.copy(activeCamRefGet().position).sub(controls.target);
        recordingFx.pendulumElapsed = 0;
      });

      function activeCamRefGet(): THREE.Camera {
        return engineRef.current?.activeCam ?? perspCam;
      }

      const rebuildRoom = () => {
        const { room, showGrid } = propsRef.current;
        buildRoomAndLuminaires({
          room,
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
          activeAssemblyModuleId: assemblySession?.moduleId ?? null,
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
        isAssemblingModule: (id: string) => assemblySession?.moduleId === id,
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

      // Precision Raycasting (Mesh-only, zero 1m LineSegments false-grabs!)
      const raycaster = new THREE.Raycaster();
      raycaster.params.Line.threshold = 0.008;
      const pointerNdc = new THREE.Vector2();
      const hitPoint = new THREE.Vector3();
      const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

      const updatePointerNdc = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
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

      const findHitEntity = (clientX: number, clientY: number) => {
        const eng = engineRef.current;
        if (!eng) return null;
        updatePointerNdc(clientX, clientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);

        const hits = raycaster
          .intersectObjects([...eng.modulesGroup.children, ...eng.featuresGroup.children], true)
          .filter((h) => (h.object as THREE.Mesh).isMesh);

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

        // First check mesh hits for 3D surface snapping, else intersect floor/view plane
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

        // Collect candidate 3D snap vertices (room corners + module corners & edge midpoints)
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

        let bestDist = 110; // 110mm vertex snap radius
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
        // Project out component parallel to edge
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
        // Snap offsetVec cleanly toward nearest cardinal axis if within ~18 deg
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

      const startDimSlide = (dim: CustomDimension, clientX: number, clientY: number, pointerId: number) => {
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
        renderer.domElement.setPointerCapture(pointerId);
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

        // Section Plane picking by clicking a module face OR room wall
        const sec = propsRef.current.section;
        if (
          sec.enabled &&
          sec.mode === 'plane' &&
          (sec.pickPlaneActive ||
            (e.shiftKey &&
              !propsRef.current.dimensionToolActive &&
              (propsRef.current.cameraMode === 'perspective' ||
                propsRef.current.cameraMode === 'axonometry')))
        ) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          const hits = raycaster
            .intersectObjects([...eng.modulesGroup.children, ...eng.roomGroup.children], true)
            .filter((h) => (h.object as THREE.Mesh).isMesh);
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
              planeOffsetMm: 0,
              pickPlaneActive: false,
            });
            return;
          }
        }

        // Local Cutaway Center picking by clicking anywhere in 3D scene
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
            .filter((h) => (h.object as THREE.Mesh).isMesh);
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
            renderer.domElement.setPointerCapture(e.pointerId);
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
        renderer.domElement.setPointerCapture(e.pointerId);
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
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (moved) propsRef.current.onCommitHistory();
          return;
        }

        if (eng.rapidDrag) {
          const rDrag = eng.rapidDrag;
          eng.rapidDrag = null;
          eng.controls.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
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
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
          renderer.domElement.releasePointerCapture(e.pointerId);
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

      const cancelActiveDimDraft = (eng: NonNullable<typeof engineRef.current>) => {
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

      const commitChainDraftIfReady = (eng: NonNullable<typeof engineRef.current>): boolean => {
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

        // Hit-test for context target: dim first, then module/feature, else room/empty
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

        // Ignore if RMB was dragged to pan OrbitControls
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

        // Smart Zero-Reach Dimension Workflow on Quick RMB:
        // 1) If finishing a chain/baseline/reverse with >= 2 pts -> commit it
        // 2) Else if mid-draft -> cancel current draft step back to step 1
        // 3) Else (idle) -> exit dimension mode cleanly (Hold RMB >240ms or Shift+RMB opens menu)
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

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);
      renderer.domElement.addEventListener('contextmenu', onContextMenu);
      renderer.domElement.addEventListener('dblclick', onDblClick);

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
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        if (engineRef.current?.cascadeRafId) {
          cancelAnimationFrame(engineRef.current.cascadeRafId);
        }
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
        renderer.domElement.removeEventListener('contextmenu', onContextMenu);
        renderer.domElement.removeEventListener('dblclick', onDblClick);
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

    useEffect(() => {
      engineRef.current?.rebuildRoom();
    }, [props.room, props.showGrid]);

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

    // Drag & Drop from Library Panel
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
