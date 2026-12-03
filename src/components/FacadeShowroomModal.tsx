import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {
  Check,
  Eye,
  LampCeiling,
  Layers,
  Lightbulb,
  RotateCcw,
  RotateCw,
  Ruler,
  Sparkles,
  Sun,
  Thermometer,
  X,
} from 'lucide-react';
import { FACADE_PROFILES, FacadeProfileDef } from '../data/facadeProfiles';
import { MATERIAL_MAP, MATERIALS, getEffectiveMaterialRoughness } from '../data/materials';
import { PriceConfig, SceneModule } from '../types/furniture';
import { getFurnitureMaterial } from '../three/proceduralTextures';
import { getMilledFrontGeometry } from '../three/furnitureBuilder';

export type LuminaireType = 'track-spots' | 'grazing-raking' | 'studio-softbox' | 'evening-gallery';

interface FacadeShowroomModalProps {
  open: boolean;
  currentProfileId: string;
  currentMaterialId?: string;
  priceConfig?: PriceConfig;
  selectedModule?: SceneModule | null;
  materialRevision?: number;
  onSelectProfile: (profileId: string, materialId?: string, applyToAll?: boolean) => void;
  onClose: () => void;
}

const SHOWROOM_MATERIALS = [
  'mdf-fiesta-teal',
  'mdf-sage',
  'mdf-fjord',
  'mdf-ivory-gloss',
  'ldsp-graphite',
  'ldsp-oak-sonoma',
];

const LUMINAIRE_PRESETS: Array<{
  id: LuminaireType;
  name: string;
  subtitle: string;
}> = [
  {
    id: 'track-spots',
    name: 'Трековые софиты',
    subtitle: 'Направленный свет сверху, чёткие тени фрезы',
  },
  {
    id: 'grazing-raking',
    name: 'Скользящий боковой',
    subtitle: 'Подчёркивает V-пазы и фаски под острым углом',
  },
  {
    id: 'studio-softbox',
    name: 'Студийный софтбокс',
    subtitle: 'Широкие софтбоксы, точная оценка цвета и блеска',
  },
  {
    id: 'evening-gallery',
    name: 'Вечерняя галерея',
    subtitle: 'Тёмный зал, драматичный акцент на центр',
  },
];

const KELVIN_QUICK_PRESETS = [
  { k: 2700, label: '2700K' },
  { k: 3500, label: '3500K' },
  { k: 4500, label: '4500K' },
  { k: 6000, label: '6000K' },
];

// Pre-allocated math helpers outside render loop (zero GC)
const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();
const _tmpVec2 = new THREE.Vector2();
const _tmpVec3 = new THREE.Vector3();

/**
 * Converts Kelvin color temperature (1800K - 10000K) to sRGB Three.js Color.
 * Based on Tanner Helland approximation, tuned for realistic luminaire visibility.
 */
function kelvinToColor(kelvin: number, out: THREE.Color): THREE.Color {
  const temp = Math.max(1800, Math.min(10000, kelvin)) / 100;
  let r = 255;
  let g = 255;
  let b = 255;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    if (temp <= 19) {
      b = 0;
    } else {
      b = 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
    }
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  const clamp255 = (v: number) => Math.max(0, Math.min(255, v)) / 255;
  out.setRGB(clamp255(r), clamp255(g), clamp255(b), THREE.SRGBColorSpace);
  return out;
}

function getKelvinBadge(kelvin: number): string {
  if (kelvin <= 2900) return 'Тёплый уют (лампа накаливания)';
  if (kelvin <= 3800) return 'Тёплый белый (галоген / шоурум)';
  if (kelvin <= 5000) return 'Нейтральный дневной';
  return 'Холодный белый / северный свет';
}

function formatRub(val: number): string {
  return Math.round(val).toLocaleString('ru-RU') + ' ₽';
}

/**
 * Clean architectural SVG cross-section drawn directly from profile.rings
 */
const ProfileSectionSvg: React.FC<{ profile: FacadeProfileDef }> = ({ profile }) => {
  const viewW = 280;
  const viewH = 92;
  const padX = 16;
  const maxMmX = Math.max(profile.frameWidthMm + 36, 108);
  const scaleX = (viewW - padX * 2) / maxMmX;
  const scaleY = 2.25;
  const baseY = 74;

  const points: Array<[number, number]> = [[padX, baseY]];
  for (const r of profile.rings) {
    points.push([padX + r.d * scaleX, baseY - r.h * scaleY]);
  }
  const lastD = profile.rings[profile.rings.length - 1]?.d ?? profile.frameWidthMm;
  const lastH = profile.rings[profile.rings.length - 1]?.h ?? 9;
  const endX = padX + maxMmX * scaleX;
  points.push([endX, baseY - lastH * scaleY]);
  points.push([endX, baseY]);

  const polyStr = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const topY = baseY - profile.thicknessMm * scaleY;
  const frameEndX = padX + profile.frameWidthMm * scaleX;

  return (
    <svg viewBox={`0 0 ${viewW} ${viewH}`} className="w-full h-24 rounded-lg bg-slate-900 border border-slate-700/70">
      {/* Subtle architectural grid */}
      <line x1={padX} y1={topY} x2={endX} y2={topY} stroke="#334155" strokeWidth="0.7" strokeDasharray="3 3" />
      <line x1={frameEndX} y1={12} x2={frameEndX} y2={baseY + 8} stroke="#14b8a6" strokeWidth="0.8" strokeDasharray="3 2" />

      {/* Profile polygon */}
      <polygon points={polyStr} fill="#2dd4bf" fillOpacity="0.22" stroke="#5eead4" strokeWidth="1.8" strokeLinejoin="round" />

      {/* Dimension labels */}
      <text x={padX + 2} y={14} fill="#94a3b8" fontSize="9" fontFamily="monospace">
        {profile.thicknessMm} мм
      </text>
      <text x={frameEndX + 4} y={22} fill="#5eead4" fontSize="9" fontFamily="monospace">
        рамка {profile.frameWidthMm} мм
      </text>
      <text x={endX - 48} y={baseY - lastH * scaleY - 5} fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">
        филёнка {lastH} мм
      </text>
    </svg>
  );
};

export const FacadeShowroomModal: React.FC<FacadeShowroomModalProps> = ({
  open,
  currentProfileId,
  currentMaterialId = 'mdf-fiesta-teal',
  priceConfig,
  selectedModule,
  materialRevision = 0,
  onSelectProfile,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);

  const [selectedId, setSelectedId] = useState(currentProfileId || 'fiesta-classic');
  const [luminaireType, setLuminaireType] = useState<LuminaireType>('track-spots');
  const [lightIntensity, setLightIntensity] = useState(1.25);
  const [colorTempK, setColorTempK] = useState(3600);
  const [materialId, setMaterialId] = useState(
    SHOWROOM_MATERIALS.includes(currentMaterialId) ? currentMaterialId : 'mdf-fiesta-teal',
  );
  const [autoRotate, setAutoRotate] = useState(false);
  const [showEdges, setShowEdges] = useState(false);
  const [applyMaterialToo, setApplyMaterialToo] = useState(false);

  // Refs synced to Three.js animation loop (never remounting WebGL on UI changes)
  const selectedIdRef = useRef(selectedId);
  const luminaireRef = useRef<LuminaireType>(luminaireType);
  const intensityRef = useRef(lightIntensity);
  const kelvinRef = useRef(colorTempK);
  const materialIdRef = useRef(materialId);
  const autoRotateRef = useRef(autoRotate);
  const showEdgesRef = useRef(showEdges);
  const inspectRotTargetRef = useRef({ x: 0, y: 0 });
  const requestRenderRef = useRef<() => void>(() => {});
  const applyMaterialRef = useRef<(matId: string) => void>(() => {});
  const resetCameraTriggerRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (open) {
      setSelectedId(currentProfileId || 'fiesta-classic');
      if (currentMaterialId && MATERIAL_MAP[currentMaterialId]) {
        setMaterialId(currentMaterialId);
      }
      setApplyMaterialToo(false);
      inspectRotTargetRef.current = { x: 0, y: 0 };
    }
  }, [open, currentProfileId, currentMaterialId]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    // Reset inspection angle smoothly whenever a new facade glides out to center
    inspectRotTargetRef.current = { x: 0, y: 0 };
    requestRenderRef.current();
  }, [selectedId]);

  useEffect(() => {
    luminaireRef.current = luminaireType;
    requestRenderRef.current();
  }, [luminaireType]);

  useEffect(() => {
    intensityRef.current = lightIntensity;
    requestRenderRef.current();
  }, [lightIntensity]);

  useEffect(() => {
    kelvinRef.current = colorTempK;
    requestRenderRef.current();
  }, [colorTempK]);

  useEffect(() => {
    materialIdRef.current = materialId;
    applyMaterialRef.current(materialId);
    requestRenderRef.current();
  }, [materialId, materialRevision]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    requestRenderRef.current();
  }, [autoRotate]);

  useEffect(() => {
    showEdgesRef.current = showEdges;
    requestRenderRef.current();
  }, [showEdges]);

  const handleResetInspect = useCallback(() => {
    inspectRotTargetRef.current = { x: 0, y: 0 };
    resetCameraTriggerRef.current();
    requestRenderRef.current();
  }, []);

  // Single-mount Three.js scene lifecycle when modal opens
  useEffect(() => {
    if (!open || !mountRef.current) return;
    const container = mountRef.current;
    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 320);

    // Detect software WebGL (SwiftShader / llvmpipe / WARP)
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      return;
    }
    renderer.setSize(initW, initH);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1b212c);
    scene.fog = new THREE.Fog(0x1b212c, 6.5, 15);
    scene.environmentIntensity = 0.25;

    const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.08, 40);
    const defaultCamPos = new THREE.Vector3(0, 1.38, 3.05);
    const defaultCamTarget = new THREE.Vector3(0, 1.22, 0.35);
    camera.position.copy(defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 + 0.06;
    controls.minPolarAngle = 0.22;
    controls.minDistance = 1.05;
    controls.maxDistance = 5.4;
    controls.target.copy(defaultCamTarget);
    controls.update();

    // Mandatory studio environment map via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    // Initialize RectAreaLight uniforms when GPU-capable
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
    }

    // Track disposable resources locally
    const localGeos: THREE.BufferGeometry[] = [];
    const localMats: THREE.Material[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      localGeos.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      localMats.push(m);
      return m;
    };

    // --- Architectural Showroom Room ---
    // Matte architectural floor with subtle sheen
    const floorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262d3a,
        roughness: 0.48,
        metalness: 0.12,
      }),
    );
    const floor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(14, 14)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Center-stage architectural floor ring & soft contact shadow disc
    const ringMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x14b8a6,
        roughness: 0.35,
        metalness: 0.65,
        emissive: 0x0d9488,
        emissiveIntensity: 0.12,
      }),
    );
    const stageRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.46, 0.485, 64)), ringMat);
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.set(0, 0.008, 0.72);
    scene.add(stageRing);

    const stageBaseMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161b24,
        roughness: 0.35,
        metalness: 0.45,
      }),
    );
    const stageBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.49, 0.014, 48)), stageBaseMat);
    stageBase.position.set(0, 0.007, 0.72);
    stageBase.receiveShadow = true;
    scene.add(stageBase);

    // Radial soft shadow under floating center facade
    const shadowTexCanvas = document.createElement('canvas');
    shadowTexCanvas.width = 128;
    shadowTexCanvas.height = 128;
    const sCtx = shadowTexCanvas.getContext('2d')!;
    const grad = sCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 128, 128);
    const contactShadowTex = new THREE.CanvasTexture(shadowTexCanvas);
    const contactShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.7,
      }),
    );
    const contactShadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.15, 0.7)), contactShadowMat);
    contactShadowPlane.rotation.x = -Math.PI / 2;
    contactShadowPlane.position.set(0, 0.018, 0.72);
    scene.add(contactShadowPlane);

    // Back exhibition wall + side wings + baseboard
    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8dee6,
        roughness: 0.88,
        metalness: 0.02,
      }),
    );
    const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.6, 3.6, 0.12)), wallMat);
    backWall.position.set(0, 1.8, -1.52);
    backWall.receiveShadow = true;
    scene.add(backWall);

    // Left & right return walls for true room enclosure feel
    const leftWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 3.6, 8.0)), wallMat);
    leftWall.position.set(-4.8, 1.8, 2.4);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 3.6, 8.0)), wallMat);
    rightWall.position.set(4.8, 1.8, 2.4);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Plinth & ceiling cornice
    const trimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.5,
        metalness: 0.3,
      }),
    );
    const baseboard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.5, 0.11, 0.03)), trimMat);
    baseboard.position.set(0, 0.055, -1.445);
    scene.add(baseboard);

    const ceiling = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(9.6, 8.0)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.9 })),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 3.4, 2.4);
    scene.add(ceiling);

    // Ceiling Track Rail + 3D Luminaire Fixtures (composite 3-part fixtures)
    const railMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.35, metalness: 0.75 }));
    const trackRailWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.035, 0.045)), railMat);
    trackRailWall.position.set(0, 2.72, -0.35);
    scene.add(trackRailWall);

    const trackRailCenter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.035, 0.045)), railMat);
    trackRailCenter.position.set(0, 2.72, 1.15);
    scene.add(trackRailCenter);

    const lampLensMats: THREE.MeshStandardMaterial[] = [];
    const buildTrackSpotFixture = (x: number, y: number, z: number, aimTarget: THREE.Vector3) => {
      const fixtureGroup = new THREE.Group();
      fixtureGroup.position.set(x, y, z);

      // Adapter stem
      const stem = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.03, 0.08, 0.03)), railMat);
      stem.position.y = -0.04;
      fixtureGroup.add(stem);

      // Aimed barrel + glowing lens
      const head = new THREE.Group();
      head.position.set(0, -0.09, 0);
      head.lookAt(aimTarget);

      const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 0.13, 18)), railMat);
      barrel.rotation.x = Math.PI / 2;
      head.add(barrel);

      const lensMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffeedd,
        emissiveIntensity: 1.5,
        roughness: 0.15,
        metalness: 0.1,
      });
      trackMat(lensMat);
      lampLensMats.push(lensMat);

      const lens = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.034, 18)), lensMat);
      lens.position.z = 0.066;
      head.add(lens);

      fixtureGroup.add(head);
      scene.add(fixtureGroup);
    };

    // Studio Softbox visual panels on ceiling (emissive when in studio-softbox mode)
    const softboxFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 }));
    const softboxDiffuserMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.0,
        roughness: 0.25,
      }),
    );
    const softboxGroup = new THREE.Group();
    [-1.15, 1.15].forEach((sx) => {
      const panelGroup = new THREE.Group();
      panelGroup.position.set(sx, 2.55, 1.45);
      panelGroup.lookAt(0, 1.24, 0.72);
      const casing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.55, 0.04)), softboxFrameMat);
      const diff = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.88, 0.48)), softboxDiffuserMat);
      diff.position.z = 0.022;
      panelGroup.add(casing, diff);
      softboxGroup.add(panelGroup);
    });
    scene.add(softboxGroup);

    // --- Real Multi-Mode Lighting Rig ---
    const hemiLight = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.24);
    scene.add(hemiLight);

    // 1. Center Stage Hero SpotLight (casts crisp shadows from the floating facade & frame)
    const centerSpot = new THREE.SpotLight(0xfff1e0, 18, 9, Math.PI / 4.2, 0.45, 1.5);
    centerSpot.position.set(0.45, 2.6, 1.55);
    centerSpot.target.position.set(0, 1.24, 0.72);
    centerSpot.castShadow = !isSoftwareGl;
    centerSpot.shadow.mapSize.set(2048, 2048);
    centerSpot.shadow.camera.near = 0.3;
    centerSpot.shadow.camera.far = 7;
    centerSpot.shadow.bias = -0.0002;
    centerSpot.shadow.normalBias = 0.015;
    scene.add(centerSpot, centerSpot.target);

    // 2. Wall Gallery Wash SpotLights (illuminates wall samples + physical fixtures)
    const wallSpotLeft = new THREE.SpotLight(0xfff1e0, 12, 8, Math.PI / 3.8, 0.55, 1.4);
    wallSpotLeft.position.set(-0.95, 2.6, -0.35);
    wallSpotLeft.target.position.set(-0.75, 1.28, -1.36);
    scene.add(wallSpotLeft, wallSpotLeft.target);

    const wallSpotRight = new THREE.SpotLight(0xfff1e0, 12, 8, Math.PI / 3.8, 0.55, 1.4);
    wallSpotRight.position.set(0.95, 2.6, -0.35);
    wallSpotRight.target.position.set(0.75, 1.28, -1.36);
    scene.add(wallSpotRight, wallSpotRight.target);

    // 3. Grazing / Raking Side Key Light (for dramatic V-groove & bevel relief)
    const rakingLight = new THREE.DirectionalLight(0xfff1e0, 0.2);
    rakingLight.position.set(3.2, 1.55, 0.95);
    rakingLight.target.position.set(0, 1.24, 0.72);
    rakingLight.castShadow = !isSoftwareGl;
    rakingLight.shadow.mapSize.set(2048, 2048);
    rakingLight.shadow.camera.left = -2.2;
    rakingLight.shadow.camera.right = 2.2;
    rakingLight.shadow.camera.top = 2.2;
    rakingLight.shadow.camera.bottom = -2.2;
    rakingLight.shadow.camera.near = 0.5;
    rakingLight.shadow.camera.far = 9;
    rakingLight.shadow.bias = -0.00025;
    rakingLight.shadow.normalBias = 0.015;
    scene.add(rakingLight, rakingLight.target);

    // 4. Subtle Cool Rim Backlight (separates silhouette from wall/darkness)
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    rimLight.position.set(-1.8, 2.2, -0.5);
    rimLight.target.position.set(0, 1.24, 0.72);
    scene.add(rimLight, rimLight.target);

    // 5. Studio RectAreaLights (GPU only)
    let rectLeft: THREE.RectAreaLight | null = null;
    let rectRight: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      rectLeft = new THREE.RectAreaLight(0xffffff, 0, 1.2, 0.7);
      rectLeft.position.set(-1.15, 2.45, 1.5);
      rectLeft.lookAt(0, 1.24, 0.72);
      scene.add(rectLeft);

      rectRight = new THREE.RectAreaLight(0xffffff, 0, 1.2, 0.7);
      rectRight.position.set(1.15, 2.45, 1.5);
      rectRight.lookAt(0, 1.24, 0.72);
      scene.add(rectRight);
    }

    // Physical track fixture meshes matching our spotlight locations
    buildTrackSpotFixture(-0.95, 2.71, -0.35, wallSpotLeft.target.position);
    buildTrackSpotFixture(0.95, 2.71, -0.35, wallSpotRight.target.position);
    buildTrackSpotFixture(-0.45, 2.71, 1.15, centerSpot.target.position);
    buildTrackSpotFixture(0.45, 2.71, 1.15, centerSpot.target.position);

    // --- Showroom Material for Facades (Cloned cleanly so main scene material isn't mutated) ---
    const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const facadeMaterial = trackMat(new THREE.MeshPhysicalMaterial({
      color: 0x3d6c70,
      roughness: 0.44,
      metalness: 0.04,
      clearcoat: 0.18,
      clearcoatRoughness: 0.35,
      envMapIntensity: 1.0,
    }));

    const applyShowroomMaterial = (matId: string) => {
      const def = MATERIAL_MAP[matId] ?? MATERIAL_MAP['mdf-fiesta-teal'];
      const baseMat = getFurnitureMaterial(def.id, maxAniso) as THREE.MeshStandardMaterial;
      facadeMaterial.color.set(def.color);
      facadeMaterial.map = baseMat.map ?? null;
      facadeMaterial.normalMap = baseMat.normalMap ?? null;
      if (baseMat.normalMap && baseMat.normalScale) {
        facadeMaterial.normalScale.copy(baseMat.normalScale);
      } else {
        facadeMaterial.normalScale.set(1, 1);
      }
      facadeMaterial.bumpMap = baseMat.bumpMap ?? null;
      facadeMaterial.bumpScale = baseMat.bumpScale ?? 0;
      facadeMaterial.roughnessMap = baseMat.roughnessMap ?? null;
      facadeMaterial.roughness = baseMat.roughnessMap
        ? baseMat.roughness
        : getEffectiveMaterialRoughness(def);
      facadeMaterial.metalness = baseMat.metalness ?? def.metalness;
      // Satin clearcoat for MDF enamel / gloss finishes so bevels gleam realistically
      if (def.id === 'mdf-ivory-gloss') {
        facadeMaterial.clearcoat = 0.75;
        facadeMaterial.clearcoatRoughness = 0.12;
      } else if (def.category === 'mdf') {
        facadeMaterial.clearcoat = 0.24;
        facadeMaterial.clearcoatRoughness = 0.34;
      } else {
        facadeMaterial.clearcoat = 0.06;
        facadeMaterial.clearcoatRoughness = 0.55;
      }
      facadeMaterial.needsUpdate = true;
    };
    applyMaterialRef.current = applyShowroomMaterial;
    applyShowroomMaterial(materialIdRef.current);

    // --- Build Facade Panels + Stationary Wall Slots ---
    const panelW = 500;
    const panelH = 1040;
    const spacingMm = 740;
    const totalW = FACADE_PROFILES.length * spacingMm;
    const startX = -totalW / 2 + spacingMm / 2;

    interface PanelEntry {
      id: string;
      group: THREE.Group;
      mesh: THREE.Mesh;
      edgeLines: THREE.LineSegments;
      wallPos: THREE.Vector3;
      centerPos: THREE.Vector3;
      slotGlowMat: THREE.MeshStandardMaterial;
    }

    const panelEntries: PanelEntry[] = [];
    const clickableMeshes: THREE.Object3D[] = [];

    const edgeMat = trackMat(
      new THREE.LineBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.42,
      }),
    );

    const mountBracketMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.45,
        metalness: 0.55,
      }),
    );

    FACADE_PROFILES.forEach((prof, idx) => {
      const wallX = (startX + idx * spacingMm) * 0.001;
      const wallPos = new THREE.Vector3(wallX, 1.32, -1.37);
      const centerPos = new THREE.Vector3(0, 1.24, 0.72);

      // Stationary wall cleat + recessed glowing outline frame left behind when facade floats out
      const wallSlot = new THREE.Group();
      wallSlot.position.set(wallX, 1.32, -1.455);

      const cleat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.05, 0.03)), mountBracketMat);
      cleat.position.set(0, 0.25, 0.015);
      wallSlot.add(cleat);

      const bottomRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.025, 0.09)), mountBracketMat);
      bottomRail.position.set(0, -0.54, 0.045);
      bottomRail.castShadow = true;
      bottomRail.receiveShadow = true;
      wallSlot.add(bottomRail);

      const slotGlowMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x334155,
          emissive: 0x14b8a6,
          emissiveIntensity: 0,
          roughness: 0.6,
        }),
      );
      const slotBackplate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.51, 1.05, 0.012)), slotGlowMat);
      slotBackplate.position.set(0, 0, 0.006);
      wallSlot.add(slotBackplate);

      scene.add(wallSlot);

      // Movable 3D Milled Facade Group
      const group = new THREE.Group();
      const isInitialSelected = prof.id === selectedIdRef.current;
      group.position.copy(isInitialSelected ? centerPos : wallPos);
      group.scale.setScalar(isInitialSelected ? 1.12 : 1.0);

      const geo = getMilledFrontGeometry(panelW, panelH, 22, prof.id);
      const mesh = new THREE.Mesh(geo, facadeMaterial);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.profileId = prof.id;
      group.add(mesh);
      clickableMeshes.push(mesh);

      const edgesGeo = trackGeo(new THREE.EdgesGeometry(geo, 13));
      const edgeLines = new THREE.LineSegments(edgesGeo, edgeMat);
      edgeLines.visible = showEdgesRef.current;
      group.add(edgeLines);

      scene.add(group);
      panelEntries.push({
        id: prof.id,
        group,
        mesh,
        edgeLines,
        wallPos,
        centerPos,
        slotGlowMat,
      });
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // --- Interactive Raycasting + Direct Drag-to-Rotate on Center Facade ---
    const raycaster = new THREE.Raycaster();
    let pointerDownPos = { x: 0, y: 0 };
    let isDraggingCenterFacade = false;
    let pointerMoved = false;
    let lastHoverCheck = 0;

    const updateMouseNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _tmpVec2.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _tmpVec2.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      pointerMoved = false;

      updateMouseNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_tmpVec2, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);

      if (hits.length > 0 && hits[0].object.userData.profileId === selectedIdRef.current) {
        isDraggingCenterFacade = true;
        controls.enabled = false;
        renderer.domElement.style.cursor = 'grabbing';
        renderer.domElement.setPointerCapture(e.pointerId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDraggingCenterFacade) {
        const dx = e.clientX - pointerDownPos.x;
        const dy = e.clientY - pointerDownPos.y;
        if (Math.hypot(dx, dy) > 3) pointerMoved = true;

        inspectRotTargetRef.current.y += e.movementX * 0.011;
        inspectRotTargetRef.current.x = THREE.MathUtils.clamp(
          inspectRotTargetRef.current.x + e.movementY * 0.0085,
          -1.15,
          1.15,
        );
        requestRender();
        return;
      }

      // Throttled hover cursor feedback
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;

      updateMouseNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_tmpVec2, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.profileId;
        renderer.domElement.style.cursor = hitId === selectedIdRef.current ? 'grab' : 'pointer';
      } else {
        renderer.domElement.style.cursor = 'default';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (isDraggingCenterFacade) {
        isDraggingCenterFacade = false;
        controls.enabled = true;
        renderer.domElement.style.cursor = 'grab';
        try {
          renderer.domElement.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }

      // Clean click (< 6px drag) picks wall facade & floats it to center
      if (!pointerMoved && dist < 6 && e.button === 0) {
        updateMouseNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(_tmpVec2, camera);
        const hits = raycaster.intersectObjects(clickableMeshes, false);
        if (hits.length > 0) {
          const hitId = hits[0].object.userData.profileId as string;
          if (hitId && hitId !== selectedIdRef.current) {
            setSelectedId(hitId);
          }
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Camera reset trigger
    let resettingCamera = false;
    resetCameraTriggerRef.current = () => {
      resettingCamera = true;
      requestRender();
    };
    const onControlsStart = () => {
      resettingCamera = false;
    };
    controls.addEventListener('start', onControlsStart);
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('change', onControlsChange);

    // --- Coalesced On-Demand Render Loop with Software WebGL Pacing & Smooth Damping ---
    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let prevTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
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

    // Current interpolated light/room state for smooth transitions
    const roomState = {
      bg: new THREE.Color(0x1b212c),
      wall: new THREE.Color(0xd8dee6),
      floor: new THREE.Color(0x262d3a),
      envIntensity: 0.25,
      hemiIntensity: 0.24,
      centerSpotIntensity: 18,
      wallSpotIntensity: 12,
      rakingIntensity: 0.2,
      rectIntensity: 0,
      rimIntensity: 0.45,
      softboxEmissive: 0,
    };

    function stepAndRender() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      let needsMoreFrames = false;

      // 1. Update target lighting parameters based on Luminaire Type + Intensity + Kelvin
      const mode = luminaireRef.current;
      const mult = intensityRef.current;
      const kelvinColor = kelvinToColor(kelvinRef.current, _tmpColorA);

      let targetBgHex = 0x1a202c;
      let targetWallHex = 0xcbd5e1;
      let targetFloorHex = 0x242b38;
      let targetEnv = 0.24;
      let targetHemi = 0.24;
      let targetCenterSpot = 20 * mult;
      let targetWallSpot = 12 * mult;
      let targetRaking = 0.35 * mult;
      let targetRect = 0;
      let targetRim = 0.45 * mult;
      let targetSoftboxEmissive = 0;

      if (mode === 'track-spots') {
        targetBgHex = 0x1b212c;
        targetWallHex = 0xd2dae4;
        targetFloorHex = 0x262e3b;
        targetEnv = 0.22 * Math.min(1.3, 0.6 + mult * 0.4);
        targetHemi = 0.22;
        targetCenterSpot = 24 * mult;
        targetWallSpot = 14 * mult;
        targetRaking = 0.45 * mult;
        targetRim = 0.5 * mult;
      } else if (mode === 'grazing-raking') {
        targetBgHex = 0x141922;
        targetWallHex = 0xbec7d4;
        targetFloorHex = 0x1f2631;
        targetEnv = 0.14;
        targetHemi = 0.14;
        targetCenterSpot = 6 * mult;
        targetWallSpot = 4.5 * mult;
        targetRaking = 2.8 * mult;
        targetRim = 0.35 * mult;
      } else if (mode === 'studio-softbox') {
        targetBgHex = 0x333c4b;
        targetWallHex = 0xe6ecf3;
        targetFloorHex = 0x374151;
        targetEnv = 0.56 * Math.min(1.4, 0.65 + mult * 0.35);
        targetHemi = 0.48 * Math.min(1.3, 0.7 + mult * 0.3);
        targetCenterSpot = 8 * mult;
        targetWallSpot = 10 * mult;
        targetRaking = isSoftwareGl ? 1.55 * mult : 0.75 * mult;
        targetRect = isSoftwareGl ? 0 : 7.5 * mult;
        targetRim = 0.65 * mult;
        targetSoftboxEmissive = 1.4 * mult;
      } else if (mode === 'evening-gallery') {
        targetBgHex = 0x090c12;
        targetWallHex = 0x4b5563;
        targetFloorHex = 0x11151d;
        targetEnv = 0.08;
        targetHemi = 0.09;
        targetCenterSpot = 32 * mult;
        targetWallSpot = 4.2 * mult;
        targetRaking = 0.3 * mult;
        targetRim = 0.85 * mult;
      }

      const lambdaLight = 9;
      roomState.bg.lerp(_tmpColorB.setHex(targetBgHex), 1 - Math.exp(-lambdaLight * dt));
      (scene.background as THREE.Color).copy(roomState.bg);
      if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(roomState.bg);

      roomState.wall.lerp(_tmpColorB.setHex(targetWallHex), 1 - Math.exp(-lambdaLight * dt));
      wallMat.color.copy(roomState.wall);

      roomState.floor.lerp(_tmpColorB.setHex(targetFloorHex), 1 - Math.exp(-lambdaLight * dt));
      floorMat.color.copy(roomState.floor);

      roomState.envIntensity = THREE.MathUtils.damp(roomState.envIntensity, targetEnv, lambdaLight, dt);
      roomState.hemiIntensity = THREE.MathUtils.damp(roomState.hemiIntensity, targetHemi, lambdaLight, dt);
      roomState.centerSpotIntensity = THREE.MathUtils.damp(roomState.centerSpotIntensity, targetCenterSpot, lambdaLight, dt);
      roomState.wallSpotIntensity = THREE.MathUtils.damp(roomState.wallSpotIntensity, targetWallSpot, lambdaLight, dt);
      roomState.rakingIntensity = THREE.MathUtils.damp(roomState.rakingIntensity, targetRaking, lambdaLight, dt);
      roomState.rectIntensity = THREE.MathUtils.damp(roomState.rectIntensity, targetRect, lambdaLight, dt);
      roomState.rimIntensity = THREE.MathUtils.damp(roomState.rimIntensity, targetRim, lambdaLight, dt);
      roomState.softboxEmissive = THREE.MathUtils.damp(roomState.softboxEmissive, targetSoftboxEmissive, lambdaLight, dt);

      scene.environmentIntensity = roomState.envIntensity;
      hemiLight.intensity = roomState.hemiIntensity;
      // Subtle counter-temperature fill so warm/cold key light contrast stays crisp
      hemiLight.color.setHex(0xdbeafe).lerp(kelvinColor, 0.25);

      centerSpot.intensity = roomState.centerSpotIntensity;
      centerSpot.color.copy(kelvinColor);

      wallSpotLeft.intensity = roomState.wallSpotIntensity;
      wallSpotLeft.color.copy(kelvinColor);
      wallSpotRight.intensity = roomState.wallSpotIntensity;
      wallSpotRight.color.copy(kelvinColor);

      rakingLight.intensity = roomState.rakingIntensity;
      rakingLight.color.copy(kelvinColor);

      rimLight.intensity = roomState.rimIntensity;
      rimLight.color.setHex(0x93c5fd).lerp(kelvinColor, 0.2);

      if (rectLeft && rectRight) {
        rectLeft.intensity = roomState.rectIntensity;
        rectLeft.color.copy(kelvinColor);
        rectRight.intensity = roomState.rectIntensity;
        rectRight.color.copy(kelvinColor);
      }

      softboxDiffuserMat.emissive.copy(kelvinColor);
      softboxDiffuserMat.emissiveIntensity = roomState.softboxEmissive;

      // Update glowing lenses on ceiling track spots
      const lensGlow = mode === 'studio-softbox' ? 0.3 * mult : Math.max(0.4, mult * 1.45);
      for (const lMat of lampLensMats) {
        lMat.emissive.copy(kelvinColor);
        lMat.emissiveIntensity = lensGlow;
      }

      // Check if lighting is still transitioning
      if (
        Math.abs(roomState.centerSpotIntensity - targetCenterSpot) > 0.08 ||
        Math.abs(roomState.rakingIntensity - targetRaking) > 0.02 ||
        Math.abs(roomState.envIntensity - targetEnv) > 0.005
      ) {
        needsMoreFrames = true;
      }

      // 2. Auto-rotation on center inspection facade
      if (autoRotateRef.current) {
        inspectRotTargetRef.current.y += dt * 0.55;
        needsMoreFrames = true;
      }

      // 3. Smooth float-out / float-back kinematics for all facade panels
      const activeId = selectedIdRef.current;
      const showEdgesFlag = showEdgesRef.current;

      for (const entry of panelEntries) {
        const isActive = entry.id === activeId;
        entry.edgeLines.visible = showEdgesFlag;

        const targetPos = isActive ? entry.centerPos : entry.wallPos;
        const targetScale = isActive ? 1.12 : 1.0;
        const targetRotX = isActive ? inspectRotTargetRef.current.x : 0;
        const targetRotY = isActive ? inspectRotTargetRef.current.y : 0;

        entry.group.position.x = THREE.MathUtils.damp(entry.group.position.x, targetPos.x, 6.8, dt);
        entry.group.position.y = THREE.MathUtils.damp(entry.group.position.y, targetPos.y, 6.8, dt);
        entry.group.position.z = THREE.MathUtils.damp(entry.group.position.z, targetPos.z, 6.8, dt);

        const nextScale = THREE.MathUtils.damp(entry.group.scale.x, targetScale, 7.2, dt);
        entry.group.scale.setScalar(nextScale);

        entry.group.rotation.x = THREE.MathUtils.damp(entry.group.rotation.x, targetRotX, 10, dt);
        entry.group.rotation.y = THREE.MathUtils.damp(entry.group.rotation.y, targetRotY, 10, dt);

        // Glow outline on empty wall slot when that sample is floating at center stage
        const targetSlotGlow = isActive ? 0.38 : 0.0;
        entry.slotGlowMat.emissiveIntensity = THREE.MathUtils.damp(
          entry.slotGlowMat.emissiveIntensity,
          targetSlotGlow,
          6.5,
          dt,
        );

        const posDelta =
          Math.abs(entry.group.position.x - targetPos.x) +
          Math.abs(entry.group.position.y - targetPos.y) +
          Math.abs(entry.group.position.z - targetPos.z);
        const rotDelta =
          Math.abs(entry.group.rotation.x - targetRotX) +
          Math.abs(entry.group.rotation.y - targetRotY);
        if (posDelta > 0.0015 || rotDelta > 0.0015 || Math.abs(nextScale - targetScale) > 0.001) {
          needsMoreFrames = true;
        }
      }

      // 4. Optional smooth camera reset
      if (resettingCamera) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, defaultCamPos.x, 7.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, defaultCamPos.y, 7.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, defaultCamPos.z, 7.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, defaultCamTarget.x, 7.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, defaultCamTarget.y, 7.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, defaultCamTarget.z, 7.5, dt);

        if (
          _tmpVec3.copy(camera.position).distanceTo(defaultCamPos) < 0.005 &&
          controls.target.distanceTo(defaultCamTarget) < 0.005
        ) {
          camera.position.copy(defaultCamPos);
          controls.target.copy(defaultCamTarget);
          resettingCamera = false;
        } else {
          needsMoreFrames = true;
        }
      }

      const controlsMoving = controls.update();
      if (controlsMoving) {
        needsMoreFrames = true;
      }

      renderer.render(scene, camera);

      const done = () => {
        renderBusy = false;
        if (disposed) return;
        if (renderDirty || needsMoreFrames) {
          requestRender();
        }
      };

      if (isSoftwareGl) afterDraw(done);
      else done();
    }

    let contextLost = false;

    function requestRender() {
      if (disposed || contextLost) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        if (disposed || contextLost) {
          renderBusy = false;
          return;
        }
        stepAndRender();
      });
    }

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLost = true;
      renderBusy = false;
    };
    const handleContextRestored = () => {
      contextLost = false;
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    requestRenderRef.current = requestRender;
    requestRender();

    // ResizeObserver for crisp responsive viewport
    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(container.clientWidth, 100);
      const h = Math.max(container.clientHeight, 100);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (!contextLost) requestRender();
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();

      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();

      envRT.dispose();
      contactShadowTex.dispose();
      for (const g of localGeos) g.dispose();
      for (const m of localMats) m.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [open]);

  const activeProfile = useMemo(
    () => FACADE_PROFILES.find((p) => p.id === selectedId) ?? FACADE_PROFILES[0],
    [selectedId],
  );

  const activeMaterial = useMemo(
    () => MATERIAL_MAP[materialId] ?? MATERIAL_MAP['mdf-fiesta-teal'],
    [materialId],
  );

  const pricing = useMemo(() => {
    const basePriceSqm =
      priceConfig?.materialPrices?.[activeMaterial.id] ?? activeMaterial.defaultPricePerSqm;
    const millingAddSqm = activeProfile.priceSqmAdd;
    const totalSqmPrice = basePriceSqm + millingAddSqm;

    // Standard showcase sample 716 x 396 mm
    const sampleArea = 0.716 * 0.396;
    const samplePrice = sampleArea * totalSqmPrice;

    // Selected module front area (if any)
    let moduleArea = 0;
    let moduleFrontPrice = 0;
    if (selectedModule) {
      moduleArea = (selectedModule.w * 0.001) * (selectedModule.h * 0.001);
      moduleFrontPrice = moduleArea * totalSqmPrice;
    }

    return {
      basePriceSqm,
      millingAddSqm,
      totalSqmPrice,
      sampleArea,
      samplePrice,
      moduleArea,
      moduleFrontPrice,
    };
  }, [activeMaterial, activeProfile, priceConfig, selectedModule]);

  const kelvinPreviewHex = useMemo(() => {
    const c = kelvinToColor(colorTempK, new THREE.Color());
    return '#' + c.getHexString();
  }, [colorTempK]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-3 sm:p-5">
      <div className="flex h-[92vh] w-full max-w-[1440px] flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden text-slate-100">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3 bg-slate-950">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-400">
              <Lightbulb className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white leading-tight">
                Выставочный зал фрезеровок и освещения
              </h2>
              <p className="text-[11px] text-slate-400">
                Кликните на фасад на стене, чтобы выдвинуть его в центр и изучить профиль под разным светом
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            title="Закрыть шоурум"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main 3-Column Showroom */}
        <div className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Left Panel: Lighting Fixtures, Intensity, Color Temperature & Finish */}
          <aside className="w-full lg:w-76 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-900 p-4 space-y-4 overflow-y-auto">
            {/* Luminaire Type */}
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                <LampCeiling className="h-3.5 w-3.5 text-teal-400" />
                Тип светильников
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1.5">
                {LUMINAIRE_PRESETS.map((preset) => {
                  const active = luminaireType === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setLuminaireType(preset.id)}
                      className={`text-left rounded-xl px-3 py-2 border transition-all ${
                        active
                          ? 'border-teal-500 bg-teal-500/15 text-white shadow-sm'
                          : 'border-slate-800 bg-slate-800/50 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">{preset.name}</span>
                        {active && <Check className="h-3.5 w-3.5 text-teal-400" />}
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">{preset.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Brightness / Intensity Slider */}
            <div className="border-t border-slate-800 pt-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  Яркость светильников
                </span>
                <span className="font-mono text-[11px] font-bold text-teal-300 bg-slate-800 px-2 py-0.5 rounded">
                  {Math.round(lightIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.2"
                max="2.5"
                step="0.05"
                value={lightIntensity}
                onChange={(e) => setLightIntensity(parseFloat(e.target.value))}
                className="mt-2 w-full accent-teal-400 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5 font-mono">
                <span>20%</span>
                <span>125%</span>
                <span>250%</span>
              </div>
            </div>

            {/* Color Temperature Slider (Kelvin) */}
            <div className="border-t border-slate-800 pt-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <Thermometer className="h-3.5 w-3.5 text-orange-400" />
                  Температура света
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-white bg-slate-800 px-2 py-0.5 rounded">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full border border-white/40"
                    style={{ backgroundColor: kelvinPreviewHex }}
                  />
                  {colorTempK} K
                </span>
              </div>

              <div className="mt-2 relative">
                <div
                  className="h-2 w-full rounded-full mb-1.5 opacity-90"
                  style={{
                    background:
                      'linear-gradient(90deg, #ff932c 0%, #ffd2a1 30%, #fff4e8 55%, #e5efff 80%, #b5d4ff 100%)',
                  }}
                />
                <input
                  type="range"
                  min="2200"
                  max="7500"
                  step="100"
                  value={colorTempK}
                  onChange={(e) => setColorTempK(parseInt(e.target.value, 10))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">{getKelvinBadge(colorTempK)}</div>

              <div className="mt-2 grid grid-cols-4 gap-1">
                {KELVIN_QUICK_PRESETS.map((p) => (
                  <button
                    key={p.k}
                    type="button"
                    onClick={() => setColorTempK(p.k)}
                    className={`rounded-md py-1 text-[10px] font-mono border transition-colors ${
                      Math.abs(colorTempK - p.k) <= 100
                        ? 'border-amber-400/70 bg-amber-500/20 text-amber-200 font-bold'
                        : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Finish Material Swatches */}
            <div className="border-t border-slate-800 pt-3.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <Sparkles className="h-3.5 w-3.5 text-teal-400" />
                  Покрытие / Декор
                </span>
              </div>
              <div className="mt-2 grid grid-cols-6 gap-1.5">
                {SHOWROOM_MATERIALS.map((id) => {
                  const mat = MATERIAL_MAP[id];
                  if (!mat) return null;
                  const active = materialId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMaterialId(id)}
                      title={mat.name}
                      className={`h-8 w-full rounded-lg border-2 transition-transform ${
                        active
                          ? 'scale-105 border-teal-400 ring-2 ring-teal-500/40'
                          : 'border-slate-700 hover:border-slate-500'
                      }`}
                      style={{ backgroundColor: mat.color }}
                    />
                  );
                })}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-300 truncate">{activeMaterial.name}</div>
            </div>

            {/* Inspection Helpers */}
            <div className="border-t border-slate-800 pt-3.5 space-y-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-medium border transition-colors ${
                    autoRotate
                      ? 'border-teal-500 bg-teal-500/20 text-teal-200'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-750'
                  }`}
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Авто-вращение
                </button>
                <button
                  type="button"
                  onClick={handleResetInspect}
                  className="flex items-center justify-center gap-1 rounded-lg px-2.5 py-2 text-[11px] font-medium border border-slate-700 bg-slate-800 text-slate-300 hover:text-white transition-colors"
                  title="Сбросить угол образца и камеру"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Сброс
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowEdges((v) => !v)}
                className={`w-full flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium border transition-colors ${
                  showEdges
                    ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-800/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {showEdges ? 'Скрыть линии рёбер фрезеровки' : 'Показать линии рёбер (CAD)'}
              </button>
            </div>
          </aside>

          {/* Center: Interactive 3D Exhibition Room Viewport (No backdrop-blur over WebGL) */}
          <div ref={mountRef} className="relative flex-1 bg-slate-950 min-h-[340px] lg:min-h-0">
            <div className="pointer-events-none absolute top-3.5 left-3.5 z-10 max-w-md rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2 shadow-lg">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-teal-300">
                <span>Образец в центре: {activeProfile.shortName}</span>
                <span className="text-slate-500">•</span>
                <span className="text-amber-300 font-mono">{colorTempK}K / {Math.round(lightIntensity * 100)}%</span>
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Тяните выдвинутый фасад мышкой для осмотра фасок и тыльной стороны • Клик по фасаду на стене — сменить образец
              </div>
            </div>
          </div>

          {/* Right Panel: Facade Catalog Picker + Technical Details + Live Cost Breakdown */}
          <aside className="w-full lg:w-84 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900 p-4 flex flex-col justify-between overflow-y-auto space-y-4">
            <div className="space-y-4">
              {/* Wall Sample Switcher */}
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <Layers className="h-3.5 w-3.5 text-teal-400" />
                  Образцы на стене ({FACADE_PROFILES.length})
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {FACADE_PROFILES.map((prof) => {
                    const isSelected = prof.id === selectedId;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => setSelectedId(prof.id)}
                        className={`text-left rounded-xl px-2.5 py-2 border transition-all ${
                          isSelected
                            ? 'border-teal-500 bg-teal-500/15 text-white shadow-sm'
                            : 'border-slate-800 bg-slate-800/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        <div className="text-[11px] font-bold truncate">{prof.shortName}</div>
                        <div className="text-[10px] text-teal-300/90 font-mono mt-0.5">
                          {prof.priceSqmAdd > 0 ? `+${prof.priceSqmAdd} ₽/м²` : 'Базовая'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Facade Info & Profile Cross-Section */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-teal-400">
                    Выбранный фасад
                  </div>
                  <h3 className="text-sm font-bold text-white mt-0.5">{activeProfile.name}</h3>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    {activeProfile.description}
                  </p>
                </div>

                {/* Procedural Cross-Section Diagram */}
                <div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                    <span className="flex items-center gap-1">
                      <Ruler className="h-3 w-3 text-teal-400" />
                      Сечение профиля
                    </span>
                    <span className="font-mono">запил 45°</span>
                  </div>
                  <ProfileSectionSvg profile={activeProfile} />
                </div>

                {/* Key Specs Grid */}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-[10px] text-slate-500">Толщина плиты</div>
                    <div className="font-bold text-slate-100 font-mono">{activeProfile.thicknessMm} мм</div>
                  </div>
                  <div className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-[10px] text-slate-500">Ширина рамки</div>
                    <div className="font-bold text-slate-100 font-mono">{activeProfile.frameWidthMm} мм</div>
                  </div>
                  <div className="col-span-2 rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-[10px] text-slate-500">Материал отделки</div>
                    <div className="font-semibold text-slate-100 truncate">
                      {activeMaterial.name} ({activeMaterial.categoryLabel})
                    </div>
                  </div>
                </div>
              </div>

              {/* Cost Breakdown Card */}
              <div className="rounded-xl border border-teal-500/30 bg-teal-950/25 p-3.5 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-300">
                  Стоимость фасада
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Основа и покрытие:</span>
                    <span className="font-mono font-semibold">{formatRub(pricing.basePriceSqm)} / м²</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Фрезеровка ({activeProfile.shortName}):</span>
                    <span className="font-mono font-semibold text-teal-300">
                      {pricing.millingAddSqm > 0 ? `+${formatRub(pricing.millingAddSqm)} / м²` : 'Включена'}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-teal-500/20 pt-1.5 text-sm font-bold text-white">
                    <span>Итого за 1 м²:</span>
                    <span className="font-mono text-teal-300">{formatRub(pricing.totalSqmPrice)}</span>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5 space-y-1 text-[11px]">
                  <div className="flex justify-between text-slate-400">
                    <span>Типовой фасад 716×396 мм:</span>
                    <span className="font-mono font-semibold text-slate-200">{formatRub(pricing.samplePrice)}</span>
                  </div>
                  {selectedModule && (
                    <div className="flex justify-between text-amber-300 pt-1 border-t border-slate-800/80">
                      <span className="truncate pr-2">
                        Модуль ({selectedModule.w}×{selectedModule.h} мм):
                      </span>
                      <span className="font-mono font-bold shrink-0">{formatRub(pricing.moduleFrontPrice)}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Apply Actions */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800">
              <label className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px] text-slate-300 cursor-pointer hover:border-slate-700">
                <input
                  type="checkbox"
                  checked={applyMaterialToo}
                  onChange={(e) => setApplyMaterialToo(e.target.checked)}
                  className="mt-0.5 accent-teal-500 rounded cursor-pointer"
                />
                <span className="leading-snug">
                  Также заменить текстуру фасада на «{activeMaterial.name}»
                  <span className="block text-[10px] text-slate-500">
                    Если выключено — меняется только геометрия фрезеровки
                  </span>
                </span>
              </label>

              {selectedModule ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProfile(
                        selectedId,
                        applyMaterialToo ? materialId : undefined,
                        false,
                      );
                      onClose();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-teal-500 transition-colors"
                  >
                    <Check className="h-4 w-4" />
                    Заменить геометрию на «{selectedModule.name}»
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProfile(
                        selectedId,
                        applyMaterialToo ? materialId : undefined,
                        true,
                      );
                      onClose();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-750 hover:text-white transition-colors"
                  >
                    Применить ко всем модулям проекта
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onSelectProfile(
                      selectedId,
                      applyMaterialToo ? materialId : undefined,
                      true,
                    );
                    onClose();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-teal-500 transition-colors"
                >
                  <Check className="h-4 w-4" />
                  Применить геометрию ко всем модулям
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
