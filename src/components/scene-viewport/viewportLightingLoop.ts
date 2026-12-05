import React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BacklightStripMeta } from '../../three/furnitureBuilder';
import { getLedStripTexture } from '../../three/proceduralTextures';
import {
  DEFAULT_VISUALIZATION_SETTINGS,
  getLedFluxMultiplier,
  kelvinToColor,
} from '../../utils/sceneLighting';
import { RoomLightingRigState } from './roomSceneBuilder';
import { MM_TO_M, SceneEngineState, SceneViewportProps } from './sceneViewportTypes';

export interface ViewportLightingLoopParams {
  container: HTMLDivElement;
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  perspCam: THREE.PerspectiveCamera;
  controls: OrbitControls;
  isSoftwareGl: boolean;
  hemiLight: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  centerSpot: THREE.SpotLight;
  rakingLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  rectLeft: THREE.RectAreaLight | null;
  rectRight: THREE.RectAreaLight | null;
  pooledBacklightRects: THREE.RectAreaLight[];
  pooledBacklightSpots: THREE.SpotLight[];
  pooledWindowSpots: THREE.SpotLight[];
  pooledWindowFills: THREE.PointLight[];
  luminairesGroup: THREE.Group;
  modulesGroup: THREE.Group;
  featuresGroup: THREE.Group;
  moduleMeshes: Map<string, THREE.Group>;
  camAnim: SceneEngineState['camAnim'];
  recordingFx: SceneEngineState['recordingFx'];
  camOrbit: SceneEngineState['camOrbit'];
  stepAssemblyTick: (dt: number, nowMs: number) => boolean;
  engineRef: React.MutableRefObject<SceneEngineState | null>;
  propsRef: React.MutableRefObject<SceneViewportProps>;
}

export function createViewportLightingLoop({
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
}: ViewportLightingLoopParams) {
  let frameId = 0;
  let renderBusy = false;
  let renderDirty = false;
  let disposed = false;
  const clock = new THREE.Clock();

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
  const _tmpVecB = new THREE.Vector3();
  const _tmpVecUp = new THREE.Vector3();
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
    hemiIntensity: 0.22,
    keyIntensity: 2.15,
    centerSpotIntensity: 14,
    rakingIntensity: 0.28,
    rimIntensity: 0.18,
    rectIntensity: 0,
    softboxEmissive: 0,
    lensEmissive: 1.15,
    backlightIntensity:
      propsRef.current.visualizationSettings?.backlightIntensity ??
      DEFAULT_VISUALIZATION_SETTINGS.backlightIntensity,
    windowIntensity:
      propsRef.current.visualizationSettings?.windowLightIntensity ??
      DEFAULT_VISUALIZATION_SETTINGS.windowLightIntensity,
  };

  const requestRender = () => {
    if (disposed) return;
    if (renderBusy) {
      renderDirty = true;
      return;
    }
    renderBusy = true;
    frameId = requestAnimationFrame(() => {
      renderDirty = false;
      const eng = engineRef.current;
      if (disposed || !eng) {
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
      let targetHemi = 0.22 * (0.65 + mult * 0.35);
      let targetKey = 2.15 * sunMult * (0.55 + mult * 0.45);
      let targetCenterSpot = 14 * mult * rigState.roomLightingScale;
      let targetRaking = 0.28 * mult;
      let targetRim = 0.18 * mult;
      let targetRect = 0;
      let targetEnv = vis.envIntensity * Math.min(1.2, 0.55 + mult * 0.45);
      let targetSoftboxEmissive = 0;
      let targetLensEmissive = Math.max(0.4, mult * 1.15);

      if (vis.luminaireType === 'grazing-raking') {
        targetBgHex = 0xd6dde8;
        targetHemi = 0.14;
        targetKey = 0.95 * sunMult;
        targetCenterSpot = 5.5 * mult * rigState.roomLightingScale;
        targetRaking = 1.95 * mult;
        targetRim = 0.18 * mult;
        targetEnv = vis.envIntensity * 0.38;
        targetLensEmissive = 0.28 * mult;
      } else if (vis.luminaireType === 'studio-softbox') {
        targetBgHex = 0xf4f7fb;
        targetHemi = 0.3 * Math.min(1.2, 0.65 + mult * 0.35);
        targetKey = 1.65 * sunMult * (0.6 + mult * 0.4);
        targetCenterSpot = 5 * mult * rigState.roomLightingScale;
        targetRaking = isSoftwareGl ? 0.9 * mult : 0.35 * mult;
        targetRim = 0.24 * mult;
        targetRect = isSoftwareGl ? 0 : 3.6 * mult;
        targetEnv = vis.envIntensity * 0.95 * Math.min(1.2, 0.65 + mult * 0.35);
        targetSoftboxEmissive = 0.95 * mult;
        targetLensEmissive = 0.22 * mult;
      } else if (vis.luminaireType === 'evening-gallery') {
        targetBgHex = curRenderMode === 'wireframe' ? 0xeef1f6 : 0x131823;
        targetHemi = 0.06;
        targetKey = 0.65 * sunMult;
        targetCenterSpot = 24 * mult * rigState.roomLightingScale;
        targetRaking = 0.24 * mult;
        targetRim = 0.42 * mult;
        targetEnv = vis.envIntensity * 0.16;
        targetLensEmissive = Math.max(0.45, mult * 1.35);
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
        vis.windowLightEnabled && curRenderMode !== 'wireframe'
          ? Math.min(1.0, Math.max(0, vis.windowLightIntensity))
          : 0;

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

      // Keep PCF Vogel-disk radius within 0.55..1.45 texels to avoid stippled shadow noise
      const shadowRadius = Math.max(
        0.55,
        Math.min(1.45, 0.35 + (vis.shadowSoftness ?? 1.2) * 0.48),
      );
      if (Math.abs(keyLight.shadow.radius - shadowRadius) > 0.03) {
        keyLight.shadow.radius = shadowRadius;
        centerSpot.shadow.radius = shadowRadius;
        rakingLight.shadow.radius = shadowRadius;
        if (pooledWindowSpots[0]) {
          pooledWindowSpots[0].shadow.radius = Math.min(1.05, shadowRadius * 0.78);
        }
      }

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
        visState.centerSpotIntensity = THREE.MathUtils.damp(
          visState.centerSpotIntensity,
          targetCenterSpot,
          lambdaLight,
          dt,
        );
        visState.rakingIntensity = THREE.MathUtils.damp(visState.rakingIntensity, targetRaking, lambdaLight, dt);
        visState.rimIntensity = THREE.MathUtils.damp(visState.rimIntensity, targetRim, lambdaLight, dt);
        visState.rectIntensity = THREE.MathUtils.damp(visState.rectIntensity, targetRect, lambdaLight, dt);
        visState.softboxEmissive = THREE.MathUtils.damp(
          visState.softboxEmissive,
          targetSoftboxEmissive,
          lambdaLight,
          dt,
        );
        visState.lensEmissive = THREE.MathUtils.damp(visState.lensEmissive, targetLensEmissive, lambdaLight, dt);
        visState.backlightIntensity = THREE.MathUtils.damp(
          visState.backlightIntensity,
          targetBacklight,
          lambdaLight,
          dt,
        );
        visState.windowIntensity = THREE.MathUtils.damp(visState.windowIntensity, targetWindowLight, lambdaLight, dt);
      }

      (scene.background as THREE.Color).copy(visState.bg);
      if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(visState.bg);
      scene.environmentIntensity = visState.envIntensity;
      renderer.toneMappingExposure = visState.exposure;

      hemiLight.intensity = visState.hemiIntensity;
      hemiLight.color.setHex(0xdbeafe).lerp(kelvinColor, 0.28);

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

      // Furniture LED Backlight linear RectAreaLights (GPU) / downward SpotLights (software GL)
      const litModules = propsRef.current.modules.filter((m) => m.visible && m.hasBacklight);
      const blActive = visState.backlightIntensity > 0.01 && curRenderMode !== 'wireframe';
      const ledDensity = vis.backlightDensity ?? 120;
      const ledVoltage = vis.backlightVoltage ?? 24;
      const fluxMult = getLedFluxMultiplier(ledDensity, ledVoltage);
      const spreadVal = vis.backlightSpread ?? 1.1;
      const rectIntensity = blActive
        ? Math.pow(Math.max(0, visState.backlightIntensity), 1.2) * 2.1 * fluxMult
        : 0;
      const spotIntensity = blActive
        ? Math.pow(Math.max(0, visState.backlightIntensity), 1.2) * 1.15 * fluxMult
        : 0;

      for (let i = 0; i < pooledBacklightRects.length; i++) {
        const rl = pooledBacklightRects[i];
        const mod = blActive ? litModules[i] : undefined;
        const grp = mod ? moduleMeshes.get(mod.id) : undefined;
        const meta = grp?.userData.backlightStripMeta as BacklightStripMeta | undefined;
        const hiddenInsideClosedDoors = Boolean(
          meta?.enclosedByDoor && curRenderMode !== 'translucent',
        );
        if (mod && grp && meta && !hiddenInsideClosedDoors) {
          grp.updateMatrixWorld(true);
          _tmpVecA.set(meta.xM, meta.yM, meta.zM);
          grp.localToWorld(_tmpVecA);
          _tmpVecB.set(meta.xM, meta.yM - 1.0, meta.zM + meta.aimOffsetZM);
          grp.localToWorld(_tmpVecB);
          _tmpVecUp.set(0, 0, 1).transformDirection(grp.matrixWorld);

          rl.position.copy(_tmpVecA);
          rl.up.copy(_tmpVecUp);
          rl.lookAt(_tmpVecB);
          rl.width = meta.widthM;
          rl.height = 0.026 + Math.max(0, spreadVal - 0.5) * 0.014;
          rl.color.copy(backlightColor);
          rl.intensity = rectIntensity;
          rl.visible = true;
        } else {
          rl.intensity = 0;
          rl.visible = false;
        }
      }

      for (let i = 0; i < pooledBacklightSpots.length; i++) {
        const sp = pooledBacklightSpots[i];
        const mod = blActive ? litModules[i] : undefined;
        const grp = mod ? moduleMeshes.get(mod.id) : undefined;
        const meta = grp?.userData.backlightStripMeta as BacklightStripMeta | undefined;
        const hiddenInsideClosedDoors = Boolean(
          meta?.enclosedByDoor && curRenderMode !== 'translucent',
        );
        if (mod && grp && meta && !hiddenInsideClosedDoors) {
          grp.updateMatrixWorld(true);
          _tmpVecA.set(meta.xM, meta.yM, meta.zM);
          grp.localToWorld(_tmpVecA);
          _tmpVecB.set(meta.xM, meta.yM - 1.0, meta.zM + meta.aimOffsetZM);
          grp.localToWorld(_tmpVecB);

          sp.position.copy(_tmpVecA);
          sp.target.position.copy(_tmpVecB);
          sp.target.updateMatrixWorld();
          sp.color.copy(backlightColor);
          sp.intensity = spotIntensity;
          sp.distance = 0.7 + spreadVal * 0.85;
          sp.angle = Math.min(Math.PI / 2.2, Math.PI / 3.4 + spreadVal * 0.16);
          sp.visible = true;
        } else {
          sp.intensity = 0;
          sp.visible = false;
        }
      }

      const desiredLedKey = `${ledDensity}_${ledVoltage}`;
      modulesGroup.traverse((obj) => {
        if (obj.userData?.isBacklightStrip && (obj as THREE.Mesh).isMesh) {
          const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (obj.userData.ledDensityKey !== desiredLedKey) {
            const nextTex = getLedStripTexture(ledDensity, ledVoltage);
            mat.map = nextTex;
            mat.emissiveMap = nextTex;
            mat.needsUpdate = true;
            obj.userData.ledDensityKey = desiredLedKey;
          }
          mat.emissive.copy(backlightColor);
          mat.emissiveIntensity = blActive
            ? 0.18 + Math.pow(Math.max(0, visState.backlightIntensity), 0.9) * 0.72 * (0.7 + 0.3 * fluxMult)
            : 0.02;
        }
      });

      // Window Daylight Influence based on installed window positions, openings & inward normals
      const activeWindows = propsRef.current.roomFeatures.filter(
        (f) => f.kind === 'window' && f.visible,
      );
      const winActive = visState.windowIntensity > 0.01 && curRenderMode !== 'wireframe';
      const clampedWinIntensity = Math.min(1.0, Math.max(0, visState.windowIntensity));
      for (let i = 0; i < pooledWindowSpots.length; i++) {
        const sp = pooledWindowSpots[i];
        const fill = pooledWindowFills[i];
        const winFeat = winActive ? activeWindows[i] : undefined;
        if (winFeat) {
          const rotRad = THREE.MathUtils.degToRad(winFeat.rotationY);
          const nx = Math.sin(rotRad);
          const nz = Math.cos(rotRad);
          const wx = winFeat.x * MM_TO_M;
          const wy = (winFeat.y + winFeat.h * 0.55) * MM_TO_M;
          const wz = winFeat.z * MM_TO_M;
          sp.position.set(wx - nx * 0.72, wy + 0.36, wz - nz * 0.72);
          sp.target.position.set(wx + nx * 2.6, Math.max(0.12, wy - 0.92), wz + nz * 2.6);
          sp.target.updateMatrixWorld();
          sp.distance = Math.max(8.5, roomCenterState.maxSpan * 1.65);
          sp.angle = Math.min(Math.PI * 0.34, 0.54 + winFeat.w * MM_TO_M * 0.12);
          sp.penumbra = 0.72;
          sp.decay = 0.9;
          sp.color.copy(windowColor);
          sp.intensity = clampedWinIntensity * 26;
          sp.castShadow = i === 0 && wantShadows;
          if (i === 0) {
            sp.shadow.camera.near = 0.6;
            sp.shadow.camera.far = sp.distance;
            sp.shadow.camera.updateProjectionMatrix();
          }
          sp.visible = true;

          if (fill) {
            fill.position.set(wx + nx * 0.34, wy, wz + nz * 0.34);
            fill.color.copy(windowColor);
            fill.distance = Math.max(4.5, roomCenterState.maxSpan * 1.15);
            fill.decay = 1.15;
            fill.intensity = clampedWinIntensity * 1.15;
            fill.visible = true;
          }
        } else {
          sp.intensity = 0;
          sp.castShadow = false;
          sp.visible = false;
          if (fill) {
            fill.intensity = 0;
            fill.visible = false;
          }
        }
      }
      featuresGroup.traverse((obj) => {
        if (obj.userData?.isWindowGlass && (obj as THREE.Mesh).isMesh) {
          const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
          mat.emissive.copy(windowColor);
          mat.emissiveIntensity = winActive
            ? Math.min(1.65, 0.24 + visState.windowIntensity * 0.56)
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

  function activeCamRefGet(): THREE.Camera {
    return engineRef.current?.activeCam ?? perspCam;
  }

  const onControlsStart = () => {
    camAnim.active = false;
    recordingFx.userInteracting = true;
  };
  const onControlsEnd = () => {
    recordingFx.userInteracting = false;
    recordingFx.resumeAt = performance.now() + 950;
    recordingFx.pendulumBaseOffset.copy(activeCamRefGet().position).sub(controls.target);
    recordingFx.pendulumElapsed = 0;
  };

  controls.addEventListener('change', requestRender);
  controls.addEventListener('start', onControlsStart);
  controls.addEventListener('end', onControlsEnd);

  const disposeLoop = () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    controls.removeEventListener('change', requestRender);
    controls.removeEventListener('start', onControlsStart);
    controls.removeEventListener('end', onControlsEnd);
  };

  return {
    rigState,
    requestRender,
    disposeLoop,
  };
}
