import * as THREE from 'three';
import { RoomFeature, SceneModule } from '../types/furniture';
import { ScenarioDecorStep, ScenarioDecorTargetProp } from '../types/recording';

const MM_TO_M = 0.001;

// Scratch helpers (zero GC inside animation tick)
const _sunDir = new THREE.Vector3();

export interface PropAnchorBounds {
  cx: number;
  cy: number;
  cz: number;
  span: number;
  facingAzimuthRad?: number;
}

export interface RoomWorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

function createRadialGlowTexture(size = 64): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 250, 235, 1)');
  grad.addColorStop(0.28, 'rgba(255, 244, 210, 0.72)');
  grad.addColorStop(0.7, 'rgba(255, 236, 185, 0.14)');
  grad.addColorStop(1, 'rgba(255, 236, 185, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSunbeamGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255, 246, 214, 0.28)');
  grad.addColorStop(0.45, 'rgba(255, 242, 200, 0.12)');
  grad.addColorStop(1, 'rgba(255, 240, 190, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWovenRugTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ddd6ca';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 8) {
      const alt = ((x / 8 + y / 4) % 2) === 0;
      ctx.fillStyle = alt ? '#d2c9ba' : '#e6e0d5';
      ctx.fillRect(x, y, 7, 3);
    }
  }
  // Subtle geometric border stripes
  ctx.strokeStyle = '#b4a895';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, size - 24, size - 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createSheerCurtainTexture(baseHex: string, maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const base = new THREE.Color(baseHex);
  const light = base.clone().lerp(new THREE.Color('#ffffff'), 0.25);
  const dark = base.clone().multiplyScalar(0.92);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical pleated tulle weave
  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? `#${light.getHexString()}` : `#${dark.getHexString()}`;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x, 0, 2, size);
  }
  ctx.globalAlpha = 0.14;
  for (let y = 0; y < size; y += 6) {
    ctx.fillStyle = `#${light.getHexString()}`;
    ctx.fillRect(0, y, size, 1);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export class ScenarioPropsManager {
  public readonly root: THREE.Group;

  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTexs: THREE.Texture[] = [];

  private readonly maxAnisotropy: number;
  private readonly isSoftwareGl: boolean;
  private readonly modules: SceneModule[];
  private readonly roomFeatures: RoomFeature[];
  private readonly roomBounds: RoomWorldBounds;

  // 1. Window + Wind Curtain state
  private windowBreezeGroup: THREE.Group | null = null;
  private windowSashPivot: THREE.Group | null = null;
  private curtainUniforms: {
    uTime: { value: number };
    uWind: { value: number };
  } = {
    uTime: { value: 0 },
    uWind: { value: 0.72 },
  };
  private curtainMat: THREE.MeshPhysicalMaterial | null = null;
  private curtainTex: THREE.CanvasTexture | null = null;
  private windowTargetOpenRad = THREE.MathUtils.degToRad(26);
  private windowCurrentOpenRad = THREE.MathUtils.degToRad(26);
  private targetWindStrength = 0.72;
  private windowAnchor: PropAnchorBounds | null = null;

  // 2. Countertop styling props + rising coffee steam
  private countertopGroup: THREE.Group | null = null;
  private countertopAnchor: PropAnchorBounds | null = null;
  private steamSprites: Array<{ sprite: THREE.Sprite; phase: number; baseY: number }> = [];
  private steamEnabled = true;

  // 3. Floor plant & woven area rug & pendant lamps
  private plantGroup: THREE.Group | null = null;
  private plantLeafPivots: Array<{ obj: THREE.Object3D; phase: number; baseRotZ: number }> = [];
  private plantAnchor: PropAnchorBounds | null = null;

  private rugGroup: THREE.Group | null = null;
  private rugAnchor: PropAnchorBounds | null = null;

  private pendantGroup: THREE.Group | null = null;
  private pendantBulbMats: THREE.MeshStandardMaterial[] = [];

  // 4. Sunbeams & Sunlit Dust Motes
  private sunbeamGroup: THREE.Group | null = null;
  private sunbeamMat: THREE.MeshBasicMaterial | null = null;
  private dustPoints: THREE.Points | null = null;
  private dustSeeds: Float32Array | null = null;
  private dustOrigin = new THREE.Vector3();
  private dustSpan = new THREE.Vector3(2.2, 1.8, 1.8);

  private simTimeSec = 0;

  constructor(
    modules: SceneModule[],
    roomFeatures: RoomFeature[],
    roomBounds: RoomWorldBounds,
    maxAnisotropy: number,
    isSoftwareGl: boolean,
  ) {
    this.modules = modules;
    this.roomFeatures = roomFeatures;
    this.roomBounds = roomBounds;
    this.maxAnisotropy = maxAnisotropy;
    this.isSoftwareGl = isSoftwareGl;

    this.root = new THREE.Group();
    this.root.name = 'scenarioDecorPropsRoot';
  }

  private getFurnitureWorldBounds(): {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    cx: number;
    cy: number;
    cz: number;
  } {
    const visible = this.modules.filter((m) => m.visible);
    if (visible.length === 0) {
      const cx = (this.roomBounds.minX + this.roomBounds.maxX) * 0.5;
      const cz = (this.roomBounds.minZ + this.roomBounds.maxZ) * 0.5;
      return {
        minX: cx - 1,
        maxX: cx + 1,
        minY: 0,
        maxY: 1.5,
        minZ: cz - 0.5,
        maxZ: cz + 0.5,
        cx,
        cy: 0.75,
        cz,
      };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const m of visible) {
      const hw = m.w * 0.5 * MM_TO_M;
      const hd = m.d * 0.5 * MM_TO_M;
      const mx = m.x * MM_TO_M;
      const mz = m.z * MM_TO_M;
      minX = Math.min(minX, mx - hw);
      maxX = Math.max(maxX, mx + hw);
      minY = Math.min(minY, m.y * MM_TO_M);
      maxY = Math.max(maxY, (m.y + m.h) * MM_TO_M);
      minZ = Math.min(minZ, mz - hd);
      maxZ = Math.max(maxZ, mz + hd);
    }
    return {
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
      cz: (minZ + maxZ) * 0.5,
    };
  }

  public applyDecor(step: ScenarioDecorStep): void {
    if (step.clearAll) {
      if (this.windowBreezeGroup) this.windowBreezeGroup.visible = false;
      if (this.countertopGroup) this.countertopGroup.visible = false;
      if (this.plantGroup) this.plantGroup.visible = false;
      if (this.rugGroup) this.rugGroup.visible = false;
      if (this.pendantGroup) this.pendantGroup.visible = false;
      if (this.sunbeamGroup) this.sunbeamGroup.visible = false;
      if (this.dustPoints) this.dustPoints.visible = false;
      return;
    }

    if (step.windowBreeze !== undefined) {
      if (step.windowBreeze && !this.windowBreezeGroup) {
        this.buildWindowWithBreezeCurtain(step.curtainColor ?? '#f7f3ea');
      }
      if (this.windowBreezeGroup) {
        this.windowBreezeGroup.visible = step.windowBreeze;
      }
    }

    if (step.windowOpenAngleDeg !== undefined) {
      this.windowTargetOpenRad = THREE.MathUtils.degToRad(
        Math.max(0, Math.min(60, step.windowOpenAngleDeg)),
      );
      if (this.windowBreezeGroup && !this.windowBreezeGroup.visible && step.windowOpenAngleDeg > 0) {
        this.windowBreezeGroup.visible = true;
      }
    }

    if (step.windStrength !== undefined) {
      this.targetWindStrength = Math.max(0, Math.min(2.2, step.windStrength));
    }

    if (step.curtainColor && this.curtainMat) {
      const nextTex = createSheerCurtainTexture(step.curtainColor, this.maxAnisotropy);
      this.ownedTexs.push(nextTex);
      this.curtainTex = nextTex;
      this.curtainMat.map = this.curtainTex;
      this.curtainMat.color.set(step.curtainColor);
      this.curtainMat.needsUpdate = true;
    }

    if (step.countertopProps !== undefined) {
      if (step.countertopProps && !this.countertopGroup) {
        this.buildCountertopStyling();
      }
      if (this.countertopGroup) {
        this.countertopGroup.visible = step.countertopProps;
      }
    }

    if (step.steam !== undefined) {
      this.steamEnabled = step.steam;
      this.steamSprites.forEach((s) => {
        s.sprite.visible = step.steam!;
      });
    }

    if (step.plant !== undefined) {
      if (step.plant && !this.plantGroup) {
        this.buildFloorPlant();
      }
      if (this.plantGroup) {
        this.plantGroup.visible = step.plant;
      }
    }

    if (step.rug !== undefined) {
      if (step.rug && !this.rugGroup) {
        this.buildFloorRug();
      }
      if (this.rugGroup) {
        this.rugGroup.visible = step.rug;
      }
    }

    if (step.pendantLamps !== undefined) {
      if (step.pendantLamps && !this.pendantGroup) {
        this.buildPendantLamps();
      }
      if (this.pendantGroup) {
        this.pendantGroup.visible = step.pendantLamps;
      }
    }

    if (step.sunbeams !== undefined) {
      if (step.sunbeams && !this.sunbeamGroup) {
        this.buildSunbeams();
      }
      if (this.sunbeamGroup) {
        this.sunbeamGroup.visible = step.sunbeams;
      }
    }

    if (step.dustMotes !== undefined) {
      if (step.dustMotes && !this.dustPoints) {
        this.buildDustMotes();
      }
      if (this.dustPoints) {
        this.dustPoints.visible = step.dustMotes;
      }
    }
  }

  public getAnchorBounds(prop: ScenarioDecorTargetProp): PropAnchorBounds | null {
    if (prop === 'window') {
      if (!this.windowBreezeGroup) {
        const winFeat = this.roomFeatures.find((f) => f.kind === 'window' && f.visible);
        if (winFeat) {
          const rotRad = THREE.MathUtils.degToRad(winFeat.rotationY);
          return {
            cx: winFeat.x * MM_TO_M,
            cy: (winFeat.y + winFeat.h * 0.52) * MM_TO_M,
            cz: winFeat.z * MM_TO_M,
            span: Math.max(1.1, winFeat.w * MM_TO_M),
            facingAzimuthRad: rotRad,
          };
        }
      }
      return this.windowAnchor;
    }
    if (prop === 'countertop-props') return this.countertopAnchor;
    if (prop === 'plant') return this.plantAnchor;
    if (prop === 'rug') return this.rugAnchor;
    return null;
  }

  private getWindowPlacement(): {
    xM: number;
    yM: number;
    zM: number;
    wM: number;
    hM: number;
    rotYRad: number;
    hasPhysicalRoomWindow: boolean;
  } {
    const winFeat = this.roomFeatures.find((f) => f.kind === 'window' && f.visible);
    if (winFeat) {
      return {
        xM: winFeat.x * MM_TO_M,
        yM: winFeat.y * MM_TO_M,
        zM: winFeat.z * MM_TO_M,
        wM: Math.max(0.95, winFeat.w * MM_TO_M),
        hM: Math.max(1.1, winFeat.h * MM_TO_M),
        rotYRad: THREE.MathUtils.degToRad(winFeat.rotationY),
        hasPhysicalRoomWindow: true,
      };
    }

    // Place sunlit decorative window cleanly on the left perimeter wall facing inward (+X)
    const fb = this.getFurnitureWorldBounds();
    const xM = this.roomBounds.minX + 0.03;
    const zM = Math.max(
      this.roomBounds.minZ + 0.9,
      Math.min(this.roomBounds.maxZ - 0.9, fb.cz + 0.35),
    );
    return {
      xM,
      yM: 0.88,
      zM,
      wM: 1.32,
      hM: 1.36,
      rotYRad: Math.PI * 0.5, // local +Z normal points +X into room
      hasPhysicalRoomWindow: false,
    };
  }

  private buildWindowWithBreezeCurtain(curtainHex: string): void {
    const wp = this.getWindowPlacement();
    const grp = new THREE.Group();
    grp.position.set(wp.xM, wp.yM, wp.zM);
    grp.rotation.y = wp.rotYRad;

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.42,
      metalness: 0.06,
    });
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.3,
      metalness: 0.82,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.14,
      metalness: 0.94,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.06,
      metalness: 0.05,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      emissive: 0xfff5db,
      emissiveIntensity: 0.28,
    });
    this.ownedMats.push(frameMat, rodMat, chromeMat, glassMat);

    // If no existing RoomFeature window, build clean outer frame + windowsill
    if (!wp.hasPhysicalRoomWindow) {
      const fThick = 0.055;
      const fDepth = 0.06;
      const sideGeo = new THREE.BoxGeometry(fThick, wp.hM, fDepth);
      const topGeo = new THREE.BoxGeometry(wp.wM - fThick * 2, fThick, fDepth);
      const sillGeo = new THREE.BoxGeometry(wp.wM + 0.12, 0.032, 0.16);
      this.ownedGeos.push(sideGeo, topGeo, sillGeo);

      const leftBar = new THREE.Mesh(sideGeo, frameMat);
      leftBar.position.set(-wp.wM * 0.5 + fThick * 0.5, wp.hM * 0.5, 0);
      leftBar.castShadow = true;

      const rightBar = new THREE.Mesh(sideGeo, frameMat);
      rightBar.position.set(wp.wM * 0.5 - fThick * 0.5, wp.hM * 0.5, 0);
      rightBar.castShadow = true;

      const topBar = new THREE.Mesh(topGeo, frameMat);
      topBar.position.set(0, wp.hM - fThick * 0.5, 0);

      const botBar = new THREE.Mesh(topGeo, frameMat);
      botBar.position.set(0, fThick * 0.5, 0);

      const sill = new THREE.Mesh(sillGeo, frameMat);
      sill.position.set(0, 0.016, 0.05);
      sill.receiveShadow = true;
      sill.castShadow = true;

      grp.add(leftBar, rightBar, topBar, botBar, sill);
    }

    // Hinged ajar window sash (pivots at left inner mullion, swings inward along +Z)
    const sashW = wp.wM * 0.46;
    const sashH = wp.hM - 0.11;
    const sashPivot = new THREE.Group();
    sashPivot.position.set(-wp.wM * 0.45, 0.055, 0.03);
    sashPivot.rotation.y = this.windowCurrentOpenRad;
    this.windowSashPivot = sashPivot;

    const st = 0.044;
    const sd = 0.036;
    const sVertGeo = new THREE.BoxGeometry(st, sashH, sd);
    const sHorGeo = new THREE.BoxGeometry(sashW - st * 2, st, sd);
    const sGlassGeo = new THREE.PlaneGeometry(sashW - st * 1.8, sashH - st * 1.8);
    const sHandleGeo = new THREE.BoxGeometry(0.016, 0.11, 0.038);
    this.ownedGeos.push(sVertGeo, sHorGeo, sGlassGeo, sHandleGeo);

    const sLeft = new THREE.Mesh(sVertGeo, frameMat);
    sLeft.position.set(st * 0.5, sashH * 0.5, 0);
    sLeft.castShadow = true;

    const sRight = new THREE.Mesh(sVertGeo, frameMat);
    sRight.position.set(sashW - st * 0.5, sashH * 0.5, 0);
    sRight.castShadow = true;

    const sTop = new THREE.Mesh(sHorGeo, frameMat);
    sTop.position.set(sashW * 0.5, sashH - st * 0.5, 0);

    const sBot = new THREE.Mesh(sHorGeo, frameMat);
    sBot.position.set(sashW * 0.5, st * 0.5, 0);

    const sPane = new THREE.Mesh(sGlassGeo, glassMat);
    sPane.position.set(sashW * 0.5, sashH * 0.5, 0);

    const sHandle = new THREE.Mesh(sHandleGeo, chromeMat);
    sHandle.position.set(sashW - st * 0.5, sashH * 0.48, sd * 0.5 + 0.015);

    sashPivot.add(sLeft, sRight, sTop, sBot, sPane, sHandle);
    grp.add(sashPivot);

    // Cornice Rod & Curtain Rings
    const rodW = wp.wM + 0.42;
    const rodY = wp.hM + 0.16;
    const rodZ = 0.14;
    const rodGeo = new THREE.CylinderGeometry(0.011, 0.011, rodW, 14);
    rodGeo.rotateZ(Math.PI / 2);
    const finialGeo = new THREE.SphereGeometry(0.022, 12, 12);
    const ringGeo = new THREE.TorusGeometry(0.018, 0.0035, 8, 16);
    ringGeo.rotateY(Math.PI / 2);
    this.ownedGeos.push(rodGeo, finialGeo, ringGeo);

    const rodMesh = new THREE.Mesh(rodGeo, rodMat);
    rodMesh.position.set(0, rodY, rodZ);
    rodMesh.castShadow = true;

    const finL = new THREE.Mesh(finialGeo, rodMat);
    finL.position.set(-rodW * 0.5, rodY, rodZ);
    const finR = new THREE.Mesh(finialGeo, rodMat);
    finR.position.set(rodW * 0.5, rodY, rodZ);
    grp.add(rodMesh, finL, finR);

    for (let i = 0; i < 10; i++) {
      const rx = THREE.MathUtils.lerp(-rodW * 0.44, rodW * 0.44, i / 9);
      const ring = new THREE.Mesh(ringGeo, chromeMat);
      ring.position.set(rx, rodY, rodZ);
      grp.add(ring);
    }

    // Flowing Sheer Tulle Curtains (left + right panels) with GPU vertex wind shader
    this.curtainTex = createSheerCurtainTexture(curtainHex, this.maxAnisotropy);
    this.ownedTexs.push(this.curtainTex);

    const curtainMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(curtainHex),
      map: this.curtainTex,
      roughness: 0.78,
      metalness: 0.0,
      sheen: 0.85,
      sheenRoughness: 0.6,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const uniformsRef = this.curtainUniforms;
    curtainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniformsRef.uTime;
      shader.uniforms.uWind = uniformsRef.uWind;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWind;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float hang = clamp(1.0 - uv.y, 0.0, 1.0);
          float pinFactor = smoothstep(0.02, 0.92, hang);
          float pleat = sin(uv.x * 26.0) * 0.018;
          float breezeWave1 = sin(uTime * 1.9 + uv.y * 5.2 + uv.x * 3.8);
          float breezeWave2 = cos(uTime * 3.1 + uv.y * 8.4 - uv.x * 2.5) * 0.45;
          float gust = 0.55 + 0.45 * sin(uTime * 0.85);
          transformed.z += pleat + pinFactor * uWind * (0.14 * gust + (breezeWave1 + breezeWave2) * 0.085);
          transformed.x += pinFactor * uWind * sin(uTime * 1.45 + uv.y * 4.0) * 0.032;`,
        );
    };
    curtainMat.customProgramCacheKey = () => 'breeze_tulle_curtain_v1';
    this.curtainMat = curtainMat;
    this.ownedMats.push(curtainMat);

    const panelW = rodW * 0.48;
    const panelH = Math.min(rodY - 0.05, wp.hM + 0.45);
    const panelGeo = new THREE.PlaneGeometry(panelW, panelH, 24, 34);
    this.ownedGeos.push(panelGeo);

    const leftCurtain = new THREE.Mesh(panelGeo, curtainMat);
    leftCurtain.position.set(-rodW * 0.25, rodY - panelH * 0.5, rodZ + 0.012);
    leftCurtain.castShadow = false;

    const rightCurtain = new THREE.Mesh(panelGeo, curtainMat);
    rightCurtain.position.set(rodW * 0.25, rodY - panelH * 0.5, rodZ + 0.012);
    rightCurtain.castShadow = false;

    grp.add(leftCurtain, rightCurtain);
    this.windowBreezeGroup = grp;
    this.root.add(grp);

    // Save camera focus anchor pointing inward toward window from room interior
    this.windowAnchor = {
      cx: wp.xM + Math.sin(wp.rotYRad) * 0.16,
      cy: wp.yM + wp.hM * 0.54,
      cz: wp.zM + Math.cos(wp.rotYRad) * 0.16,
      span: Math.max(1.15, wp.wM),
      facingAzimuthRad: wp.rotYRad,
    };
  }

  private buildCountertopStyling(): void {
    const lowerTopMods = this.modules
      .filter((m) => m.visible && m.hasCountertop && m.y < 100 && !m.hasSink && !m.hasOven)
      .sort((a, b) => b.w - a.w);
    const fallbackTopMods = this.modules.filter((m) => m.visible && m.hasCountertop && m.y < 100);
    const targetMod = lowerTopMods[0] ?? fallbackTopMods[0];
    if (!targetMod) return;

    const surfaceY = (targetMod.y + targetMod.h) * MM_TO_M;
    const cx = targetMod.x * MM_TO_M + (targetMod.hasSink ? targetMod.w * 0.28 * MM_TO_M : 0);
    const cz = targetMod.z * MM_TO_M + 0.03;

    const grp = new THREE.Group();
    grp.position.set(cx, surfaceY, cz);

    const oakMat = new THREE.MeshStandardMaterial({
      color: 0xb98b58,
      roughness: 0.62,
      metalness: 0.02,
    });
    const ceramicCreamMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4efe6,
      roughness: 0.22,
      metalness: 0.02,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const espressoMat = new THREE.MeshStandardMaterial({
      color: 0x2c1a12,
      roughness: 0.18,
      metalness: 0.05,
    });
    const sageCeramicMat = new THREE.MeshPhysicalMaterial({
      color: 0x7c9082,
      roughness: 0.28,
      metalness: 0.02,
      clearcoat: 0.45,
      clearcoatRoughness: 0.24,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x4b6e48,
      roughness: 0.68,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(oakMat, ceramicCreamMat, espressoMat, sageCeramicMat, foliageMat);

    // 1. Chamfered Serving Tray (bottom at y=0)
    const trayShape = new THREE.Shape();
    const tw = 0.28;
    const td = 0.19;
    const tr = 0.024;
    trayShape.moveTo(-tw * 0.5 + tr, -td * 0.5);
    trayShape.lineTo(tw * 0.5 - tr, -td * 0.5);
    trayShape.quadraticCurveTo(tw * 0.5, -td * 0.5, tw * 0.5, -td * 0.5 + tr);
    trayShape.lineTo(tw * 0.5, td * 0.5 - tr);
    trayShape.quadraticCurveTo(tw * 0.5, td * 0.5, tw * 0.5 - tr, td * 0.5);
    trayShape.lineTo(-tw * 0.5 + tr, td * 0.5);
    trayShape.quadraticCurveTo(-tw * 0.5, td * 0.5, -tw * 0.5, td * 0.5 - tr);
    trayShape.lineTo(-tw * 0.5, -td * 0.5 + tr);
    trayShape.quadraticCurveTo(-tw * 0.5, -td * 0.5, -tw * 0.5 + tr, -td * 0.5);

    const trayGeo = new THREE.ExtrudeGeometry(trayShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.004,
      bevelThickness: 0.004,
    });
    trayGeo.rotateX(-Math.PI / 2);
    this.ownedGeos.push(trayGeo);

    const tray = new THREE.Mesh(trayGeo, oakMat);
    tray.position.set(-0.08, 0.004, 0);
    tray.castShadow = true;
    tray.receiveShadow = true;
    grp.add(tray);

    // 2. Sculpted Lathe Ceramic Teapot + Spout + Handle + Lid
    const potPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.044, 0.0),
      new THREE.Vector2(0.062, 0.045),
      new THREE.Vector2(0.056, 0.105),
      new THREE.Vector2(0.036, 0.135),
      new THREE.Vector2(0.04, 0.145),
      new THREE.Vector2(0.0, 0.148),
    ];
    const potGeo = new THREE.LatheGeometry(potPts, 24);
    const spoutCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.05, 0.055, 0),
      new THREE.Vector3(0.082, 0.085, 0),
      new THREE.Vector3(0.095, 0.125, 0),
    ]);
    const spoutGeo = new THREE.TubeGeometry(spoutCurve, 12, 0.009, 10, false);
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.045, 0.115, 0),
      new THREE.Vector3(-0.086, 0.095, 0),
      new THREE.Vector3(-0.082, 0.05, 0),
      new THREE.Vector3(-0.054, 0.036, 0),
    ]);
    const handleGeo = new THREE.TubeGeometry(handleCurve, 14, 0.007, 10, false);
    const lidKnobGeo = new THREE.SphereGeometry(0.011, 12, 12);
    this.ownedGeos.push(potGeo, spoutGeo, handleGeo, lidKnobGeo);

    const teapotGrp = new THREE.Group();
    teapotGrp.position.set(-0.13, 0.016, -0.02);
    teapotGrp.rotation.y = 0.35;
    const potBody = new THREE.Mesh(potGeo, ceramicCreamMat);
    potBody.castShadow = true;
    potBody.receiveShadow = true;
    const potSpout = new THREE.Mesh(spoutGeo, ceramicCreamMat);
    potSpout.castShadow = true;
    const potHandle = new THREE.Mesh(handleGeo, ceramicCreamMat);
    potHandle.castShadow = true;
    const potKnob = new THREE.Mesh(lidKnobGeo, oakMat);
    potKnob.position.y = 0.156;
    teapotGrp.add(potBody, potSpout, potHandle, potKnob);
    grp.add(teapotGrp);

    // 3. Coffee Mugs + Liquid + Steam Wisps
    const mugPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.03, 0.0),
      new THREE.Vector2(0.034, 0.072),
      new THREE.Vector2(0.03, 0.074),
      new THREE.Vector2(0.027, 0.012),
      new THREE.Vector2(0.0, 0.012),
    ];
    const mugGeo = new THREE.LatheGeometry(mugPts, 20);
    const coffeeDiskGeo = new THREE.CircleGeometry(0.028, 18);
    coffeeDiskGeo.rotateX(-Math.PI / 2);
    const steamTex = createRadialGlowTexture(64);
    const steamMat = new THREE.SpriteMaterial({
      map: steamTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.ownedGeos.push(mugGeo, coffeeDiskGeo);
    this.ownedTexs.push(steamTex);
    this.ownedMats.push(steamMat);

    this.steamSprites = [];
    const mugPositions: Array<[number, number]> = [
      [0.01, 0.032],
      [-0.045, 0.056],
    ];
    mugPositions.forEach(([mx, mz], idx) => {
      const mug = new THREE.Mesh(mugGeo, ceramicCreamMat);
      mug.position.set(mx, 0.016, mz);
      mug.castShadow = true;
      const coffee = new THREE.Mesh(coffeeDiskGeo, espressoMat);
      coffee.position.set(mx, 0.079, mz);
      grp.add(mug, coffee);

      for (let w = 0; w < 2; w++) {
        const sp = new THREE.Sprite(steamMat);
        const baseY = 0.105 + w * 0.035;
        sp.position.set(mx, baseY, mz);
        sp.scale.set(0.045, 0.055, 1);
        sp.visible = this.steamEnabled;
        grp.add(sp);
        this.steamSprites.push({ sprite: sp, phase: idx * 1.9 + w * 2.4, baseY });
      }
    });

    // 4. Fluted Ceramic Vase + Eucalyptus Stems beside tray
    const vasePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.038, 0.0),
      new THREE.Vector2(0.054, 0.065),
      new THREE.Vector2(0.048, 0.145),
      new THREE.Vector2(0.025, 0.195),
      new THREE.Vector2(0.03, 0.215),
      new THREE.Vector2(0.022, 0.215),
    ];
    const vaseGeo = new THREE.LatheGeometry(vasePts, 24);
    const stemGeo = new THREE.CylinderGeometry(0.0025, 0.0035, 0.26, 6);
    const leafGeo = new THREE.CircleGeometry(0.024, 10);
    leafGeo.scale(0.65, 1.35, 1);
    this.ownedGeos.push(vaseGeo, stemGeo, leafGeo);

    const vaseGrp = new THREE.Group();
    vaseGrp.position.set(0.145, 0, -0.05);
    const vaseMesh = new THREE.Mesh(vaseGeo, sageCeramicMat);
    vaseMesh.castShadow = true;
    vaseMesh.receiveShadow = true;
    vaseGrp.add(vaseMesh);

    const branchAngles = [
      { rx: 0.14, rz: 0.18, h: 0.27 },
      { rx: -0.12, rz: -0.2, h: 0.29 },
      { rx: 0.08, rz: -0.06, h: 0.31 },
    ];
    branchAngles.forEach((b, bi) => {
      const bPivot = new THREE.Group();
      bPivot.position.set(0, 0.18, 0);
      bPivot.rotation.set(b.rx, bi * 1.1, b.rz);
      const st = new THREE.Mesh(stemGeo, foliageMat);
      st.position.y = b.h * 0.45;
      bPivot.add(st);
      for (let li = 0; li < 4; li++) {
        const lf = new THREE.Mesh(leafGeo, foliageMat);
        lf.position.set((li % 2 === 0 ? 1 : -1) * 0.018, 0.08 + li * 0.045, 0);
        lf.rotation.set(0.45, li * 1.4, (li % 2 === 0 ? -1 : 1) * 0.65);
        lf.castShadow = true;
        bPivot.add(lf);
      }
      vaseGrp.add(bPivot);
    });
    grp.add(vaseGrp);

    this.countertopGroup = grp;
    this.root.add(grp);
    this.countertopAnchor = {
      cx: cx + 0.02,
      cy: surfaceY + 0.11,
      cz,
      span: 0.68,
    };
  }

  private buildFloorPlant(): void {
    const fb = this.getFurnitureWorldBounds();
    const px = Math.min(this.roomBounds.maxX - 0.35, fb.maxX + 0.36);
    const pz = Math.min(this.roomBounds.maxZ - 0.35, fb.maxZ - 0.15);

    const grp = new THREE.Group();
    grp.position.set(px, 0, pz);

    const potMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6e0d5,
      roughness: 0.58,
      metalness: 0.02,
      clearcoat: 0.15,
    });
    const woodLegMat = new THREE.MeshStandardMaterial({
      color: 0x7c5434,
      roughness: 0.65,
      metalness: 0.03,
    });
    const soilMat = new THREE.MeshStandardMaterial({
      color: 0x2f241c,
      roughness: 0.95,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x355e3b,
      roughness: 0.52,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(potMat, woodLegMat, soilMat, leafMat);

    // 1. Ceramic Pot (Lathe) raised on wooden stand
    const potPts = [
      new THREE.Vector2(0.0, 0.12),
      new THREE.Vector2(0.11, 0.12),
      new THREE.Vector2(0.145, 0.24),
      new THREE.Vector2(0.135, 0.42),
      new THREE.Vector2(0.122, 0.42),
      new THREE.Vector2(0.118, 0.39),
      new THREE.Vector2(0.0, 0.39),
    ];
    const potGeo = new THREE.LatheGeometry(potPts, 24);
    const legGeo = new THREE.CylinderGeometry(0.013, 0.01, 0.24, 10);
    const soilGeo = new THREE.CircleGeometry(0.118, 18);
    soilGeo.rotateX(-Math.PI / 2);
    this.ownedGeos.push(potGeo, legGeo, soilGeo);

    const pot = new THREE.Mesh(potGeo, potMat);
    pot.castShadow = true;
    pot.receiveShadow = true;
    grp.add(pot);

    const soil = new THREE.Mesh(soilGeo, soilMat);
    soil.position.y = 0.395;
    grp.add(soil);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI * 0.25;
      const leg = new THREE.Mesh(legGeo, woodLegMat);
      leg.position.set(Math.cos(a) * 0.11, 0.12, Math.sin(a) * 0.11);
      leg.rotation.z = Math.cos(a) * -0.14;
      leg.rotation.x = Math.sin(a) * 0.14;
      leg.castShadow = true;
      grp.add(leg);
    }

    // 2. Curved Main Stem + Broad Sculpted Leaves
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.39, 0),
      new THREE.Vector3(0.025, 0.68, 0.015),
      new THREE.Vector3(-0.01, 0.98, 0.025),
      new THREE.Vector3(0.015, 1.24, 0),
    ]);
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 14, 0.012, 8, false);
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.085, 0.06, 0.075, 0.18);
    leafShape.quadraticCurveTo(0.04, 0.27, 0, 0.3);
    leafShape.quadraticCurveTo(-0.04, 0.27, -0.075, 0.18);
    leafShape.quadraticCurveTo(-0.085, 0.06, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 8);
    this.ownedGeos.push(trunkGeo, leafGeo);

    const trunk = new THREE.Mesh(trunkGeo, woodLegMat);
    trunk.castShadow = true;
    grp.add(trunk);

    this.plantLeafPivots = [];
    for (let i = 0; i < 8; i++) {
      const frac = 0.28 + (i / 7) * 0.72;
      const pt = trunkCurve.getPoint(frac);
      const pivot = new THREE.Group();
      pivot.position.copy(pt);
      pivot.rotation.y = i * 2.39996; // golden angle
      const pitch = 0.68 + (1 - frac) * 0.45;
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.rotation.x = pitch;
      const scale = 0.72 + (1 - Math.abs(frac - 0.6)) * 0.38;
      leaf.scale.setScalar(scale);
      leaf.castShadow = true;
      pivot.add(leaf);
      grp.add(pivot);
      this.plantLeafPivots.push({ obj: leaf, phase: i * 1.1, baseRotZ: 0 });
    }

    this.plantGroup = grp;
    this.root.add(grp);
    this.plantAnchor = {
      cx: px,
      cy: 0.72,
      cz: pz,
      span: 1.1,
    };
  }

  private buildFloorRug(): void {
    const fb = this.getFurnitureWorldBounds();
    const rw = Math.max(1.5, Math.min(3.4, (fb.maxX - fb.minX) * 0.85));
    const rd = 1.15;
    const cx = fb.cx;
    const cz = fb.maxZ + rd * 0.5 + 0.24;

    const rugShape = new THREE.Shape();
    const r = 0.04;
    rugShape.moveTo(-rw * 0.5 + r, -rd * 0.5);
    rugShape.lineTo(rw * 0.5 - r, -rd * 0.5);
    rugShape.quadraticCurveTo(rw * 0.5, -rd * 0.5, rw * 0.5, -rd * 0.5 + r);
    rugShape.lineTo(rw * 0.5, rd * 0.5 - r);
    rugShape.quadraticCurveTo(rw * 0.5, rd * 0.5, rw * 0.5 - r, rd * 0.5);
    rugShape.lineTo(-rw * 0.5 + r, rd * 0.5);
    rugShape.quadraticCurveTo(-rw * 0.5, rd * 0.5, -rw * 0.5, rd * 0.5 - r);
    rugShape.lineTo(-rw * 0.5, -rd * 0.5 + r);
    rugShape.quadraticCurveTo(-rw * 0.5, -rd * 0.5, -rw * 0.5 + r, -rd * 0.5);

    const rugGeo = new THREE.ExtrudeGeometry(rugShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.005,
      bevelThickness: 0.003,
    });
    rugGeo.rotateX(-Math.PI / 2);

    const tex = createWovenRugTexture(this.maxAnisotropy);
    const rugMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.ownedGeos.push(rugGeo);
    this.ownedTexs.push(tex);
    this.ownedMats.push(rugMat);

    const grp = new THREE.Group();
    grp.position.set(cx, 0.004, cz);
    const mesh = new THREE.Mesh(rugGeo, rugMat);
    mesh.receiveShadow = true;
    grp.add(mesh);

    this.rugGroup = grp;
    this.root.add(grp);
    this.rugAnchor = {
      cx,
      cy: 0.05,
      cz,
      span: rw * 0.78,
    };
  }

  private buildPendantLamps(): void {
    const fb = this.getFurnitureWorldBounds();
    const ceilY = Math.max(2.35, this.roomBounds.height);
    const dropY = Math.max(1.72, Math.min(ceilY - 0.35, 1.92));

    const grp = new THREE.Group();
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.2 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a95e, roughness: 0.22, metalness: 0.88 });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.32,
      metalness: 0.68,
      side: THREE.DoubleSide,
    });

    const shadePts = [
      new THREE.Vector2(0.018, 0.14),
      new THREE.Vector2(0.025, 0.1),
      new THREE.Vector2(0.095, 0.03),
      new THREE.Vector2(0.115, 0.0),
    ];
    const shadeGeo = new THREE.LatheGeometry(shadePts, 24);
    const cordLen = Math.max(0.25, ceilY - (dropY + 0.14));
    const cordGeo = new THREE.CylinderGeometry(0.004, 0.004, cordLen, 8);
    const canopyGeo = new THREE.CylinderGeometry(0.038, 0.044, 0.024, 16);
    const bulbGeo = new THREE.SphereGeometry(0.032, 14, 14);

    this.ownedGeos.push(shadeGeo, cordGeo, canopyGeo, bulbGeo);
    this.ownedMats.push(cordMat, brassMat, shadeMat);
    this.pendantBulbMats = [];

    const count = fb.maxX - fb.minX > 1.8 ? 2 : 1;
    const xOffsets = count === 2 ? [-0.46, 0.46] : [0];
    xOffsets.forEach((ox) => {
      const lamp = new THREE.Group();
      lamp.position.set(fb.cx + ox, dropY, fb.cz + 0.22);

      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.y = 0.14 + cordLen * 0.5;
      const canopy = new THREE.Mesh(canopyGeo, brassMat);
      canopy.position.y = 0.14 + cordLen - 0.012;
      const neck = new THREE.Mesh(canopyGeo, brassMat);
      neck.scale.set(0.55, 1.3, 0.55);
      neck.position.y = 0.145;
      const shade = new THREE.Mesh(shadeGeo, shadeMat);
      shade.castShadow = true;

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfff5dc,
        emissive: 0xffd28a,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      this.ownedMats.push(bulbMat);
      this.pendantBulbMats.push(bulbMat);
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.y = 0.032;

      lamp.add(cord, canopy, neck, shade, bulb);
      grp.add(lamp);
    });

    this.pendantGroup = grp;
    this.root.add(grp);
  }

  private buildSunbeams(): void {
    const wp = this.getWindowPlacement();
    const beamTex = createSunbeamGradientTexture();
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xffefc8,
      transparent: true,
      opacity: this.isSoftwareGl ? 0.16 : 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.CylinderGeometry(wp.wM * 0.34, wp.wM * 0.85, 3.2, 20, 1, true);
    beamGeo.translate(0, -1.6, 0);
    beamGeo.rotateX(Math.PI * 0.5);

    this.ownedTexs.push(beamTex);
    this.ownedMats.push(beamMat);
    this.ownedGeos.push(beamGeo);
    this.sunbeamMat = beamMat;

    const grp = new THREE.Group();
    grp.position.set(wp.xM, wp.yM + wp.hM * 0.58, wp.zM);
    const shaft = new THREE.Mesh(beamGeo, beamMat);
    shaft.raycast = () => {};
    grp.add(shaft);

    // Secondary crisp upper shaft for depth
    const innerShaft = new THREE.Mesh(beamGeo, beamMat);
    innerShaft.scale.set(0.62, 0.62, 1.05);
    innerShaft.raycast = () => {};
    grp.add(innerShaft);

    this.sunbeamGroup = grp;
    this.root.add(grp);
  }

  private buildDustMotes(): void {
    const fb = this.getFurnitureWorldBounds();
    const count = this.isSoftwareGl ? 48 : 110;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    this.dustOrigin.set(fb.cx, fb.cy + 0.1, fb.cz + 0.25);
    this.dustSpan.set(Math.max(1.8, fb.maxX - fb.minX + 0.8), 1.6, 1.6);

    for (let i = 0; i < count; i++) {
      const sx = (i * 0.6180339887) % 1;
      const sy = (i * 0.381966 + 0.27) % 1;
      const sz = (i * 0.754877 + 0.13) % 1;
      seeds[i * 3] = sx;
      seeds[i * 3 + 1] = sy;
      seeds[i * 3 + 2] = sz;
      positions[i * 3] = this.dustOrigin.x + (sx - 0.5) * this.dustSpan.x;
      positions[i * 3 + 1] = Math.max(0.18, this.dustOrigin.y + (sy - 0.5) * this.dustSpan.y);
      positions[i * 3 + 2] = this.dustOrigin.z + (sz - 0.5) * this.dustSpan.z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const moteTex = createRadialGlowTexture(32);
    const mat = new THREE.PointsMaterial({
      map: moteTex,
      color: 0xfff3cd,
      size: 0.024,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeos.push(geo);
    this.ownedTexs.push(moteTex);
    this.ownedMats.push(mat);

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.raycast = () => {};
    this.dustPoints = pts;
    this.dustSeeds = seeds;
    this.root.add(pts);
  }

  public tick(
    dtMs: number,
    sunAzimuthDeg: number,
    sunElevationDeg: number,
    sunIntensity: number,
  ): void {
    const dt = Math.min(0.05, Math.max(0.001, dtMs * 0.001));
    this.simTimeSec += dt;

    // 1. Update curtain wind shader & smooth ajar window sash
    this.curtainUniforms.uTime.value = this.simTimeSec;
    this.curtainUniforms.uWind.value = THREE.MathUtils.damp(
      this.curtainUniforms.uWind.value,
      this.targetWindStrength,
      4.5,
      dt,
    );
    if (this.windowSashPivot) {
      this.windowCurrentOpenRad = THREE.MathUtils.damp(
        this.windowCurrentOpenRad,
        this.windowTargetOpenRad,
        4.2,
        dt,
      );
      this.windowSashPivot.rotation.y = this.windowCurrentOpenRad;
    }

    // 2. Subtle leaf breeze on floor plant
    if (this.plantGroup && this.plantGroup.visible && this.plantLeafPivots.length > 0) {
      const amp = 0.028 * Math.max(0.25, this.targetWindStrength);
      for (const lp of this.plantLeafPivots) {
        lp.obj.rotation.z =
          lp.baseRotZ + Math.sin(this.simTimeSec * 1.85 + lp.phase) * amp;
      }
    }

    // 3. Rising coffee steam wisps
    if (this.countertopGroup && this.countertopGroup.visible && this.steamEnabled) {
      for (const st of this.steamSprites) {
        const cycle = (this.simTimeSec * 0.42 + st.phase * 0.25) % 1;
        st.sprite.position.y = st.baseY + cycle * 0.095;
        st.sprite.position.x += Math.sin(this.simTimeSec * 2.1 + st.phase) * 0.00025;
        const s = 0.036 + cycle * 0.034;
        st.sprite.scale.set(s, s * 1.25, 1);
      }
    }

    // 4. Align translucent sunbeam shaft opposite incoming sun vector toward room interior
    if (this.sunbeamGroup && this.sunbeamGroup.visible) {
      const az = THREE.MathUtils.degToRad(sunAzimuthDeg);
      const el = THREE.MathUtils.degToRad(Math.max(8, Math.min(72, sunElevationDeg)));
      _sunDir.set(
        -Math.sin(az) * Math.cos(el),
        -Math.sin(el),
        -Math.cos(az) * Math.cos(el),
      );
      const wp = this.getWindowPlacement();
      const targetPtX = this.sunbeamGroup.position.x + _sunDir.x * 2.5 + Math.sin(wp.rotYRad) * 0.6;
      const targetPtY = Math.max(0.1, this.sunbeamGroup.position.y + _sunDir.y * 2.5);
      const targetPtZ = this.sunbeamGroup.position.z + _sunDir.z * 2.5 + Math.cos(wp.rotYRad) * 0.6;
      this.sunbeamGroup.lookAt(targetPtX, targetPtY, targetPtZ);

      if (this.sunbeamMat) {
        this.sunbeamMat.opacity = Math.min(0.32, Math.max(0.05, sunIntensity * 0.14));
      }
    }

    // 5. Gently drifting dust motes in sunlight
    if (this.dustPoints && this.dustPoints.visible && this.dustSeeds) {
      const posAttr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const n = this.dustSeeds.length / 3;
      const t = this.simTimeSec;
      const driftBias = Math.max(0.2, this.targetWindStrength);
      for (let i = 0; i < n; i++) {
        const sx = this.dustSeeds[i * 3];
        const sy = this.dustSeeds[i * 3 + 1];
        const sz = this.dustSeeds[i * 3 + 2];
        const x =
          this.dustOrigin.x +
          (sx - 0.5) * this.dustSpan.x +
          Math.sin(t * 0.55 + sx * 12.0) * 0.14 * driftBias;
        const y = Math.max(
          0.16,
          this.dustOrigin.y +
            (sy - 0.5) * this.dustSpan.y +
            Math.cos(t * 0.42 + sy * 10.0) * 0.11,
        );
        const z =
          this.dustOrigin.z +
          (sz - 0.5) * this.dustSpan.z +
          Math.sin(t * 0.48 + sz * 14.0) * 0.14;
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      posAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.steamSprites = [];
    this.plantLeafPivots = [];
    this.pendantBulbMats = [];
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
    this.ownedTexs.forEach((t) => t.dispose());
  }
}
