import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MATERIALS, MATERIAL_MAP } from '../data/materials';
import { TEXTURE_PRESETS, TEXTURE_PRESET_MAP } from '../data/texturePresets';
import {
  MaterialDef,
  MaterialSurfaceOverride,
  TexturePresetFolderId,
  TexturePresetId,
} from '../types/furniture';
import { getWebGLSupportState, markWebGLUnavailable } from '../utils/webglSupport';
import {
  createNeutralPresetPreviewMaterial,
  createPreviewSurfaceMaterial,
} from './proceduralTextures';

const PREVIEW_SIZE = 112;

const presetPreviewCache = new Map<TexturePresetId, string>();
const decorDefaultPreviewCache = new Map<string, string>();
const decorOverridePreviewCache = new Map<string, { key: string; url: string }>();

type PreviewTask =
  | { kind: 'preset'; presetId: TexturePresetId }
  | { kind: 'decor'; materialId: string; override?: MaterialSurfaceOverride };

const pendingQueue: PreviewTask[] = [];
const queuedKeys = new Set<string>();
let idleScheduled = false;
let idleHandle: number | null = null;
let idleViaRafFallback = false;

const listeners = new Set<() => void>();
let liveThrottleTimer: ReturnType<typeof setTimeout> | null = null;
let pendingLiveTask: { def: MaterialDef; override?: MaterialSurfaceOverride } | null = null;

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribePreviewCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function makeDecorOverrideKey(
  materialId: string,
  def: MaterialDef,
  override?: MaterialSurfaceOverride,
): string {
  const presetId = override?.texturePresetId ?? def.texturePresetId;
  const bump = (override?.bumpMultiplier ?? def.bumpMultiplier).toFixed(2);
  const rough = (override?.roughnessMultiplier ?? def.roughnessMultiplier).toFixed(2);
  return `${materialId}:${presetId}:${bump}:${rough}`;
}

function isDefaultOverride(def: MaterialDef, override?: MaterialSurfaceOverride): boolean {
  if (!override) return true;
  const samePreset = !override.texturePresetId || override.texturePresetId === def.texturePresetId;
  const sameBump =
    override.bumpMultiplier === undefined ||
    Math.abs(override.bumpMultiplier - def.bumpMultiplier) < 0.001;
  const sameRough =
    override.roughnessMultiplier === undefined ||
    Math.abs(override.roughnessMultiplier - def.roughnessMultiplier) < 0.001;
  return samePreset && sameBump && sameRough;
}

interface PreviewStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sphere: THREE.Mesh;
  backdropMesh: THREE.Mesh;
  pmremTarget: THREE.WebGLRenderTarget;
}

let stage: PreviewStage | null = null;

function createStudioBackdropTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;
  ctx.fillStyle = '#dde3eb';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#c5ceda';
  ctx.fillRect(0, 0, half, half);
  ctx.fillRect(half, half, half, half);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function ensureStage(): PreviewStage | null {
  const webgl = getWebGLSupportState();
  if (!webgl.supported) return null;
  if (stage) return stage;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !webgl.isSoftwareGl,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
  } catch {
    markWebGLUnavailable();
    return null;
  }

  renderer.setSize(PREVIEW_SIZE, PREVIEW_SIZE);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    markWebGLUnavailable();
    stage = null;
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eef2f6');

  const pmrem = new THREE.PMREMGenerator(renderer);
  const pmremTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = pmremTarget.texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 10);
  camera.position.set(0, 0.14, 2.15);
  camera.lookAt(0, 0, 0);

  // Grazing key light highlights surface bump/pores & specular sheen clearly
  const key = new THREE.DirectionalLight(0xfffaf2, 1.85);
  key.position.set(-2.3, 1.8, 1.4);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xdbeafe, 0.55);
  fill.position.set(2.1, -0.4, 1.8);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffffff, 0.85);
  rim.position.set(1.2, 1.7, -2.0);
  scene.add(rim);

  const sphereGeo = new THREE.SphereGeometry(0.47, 40, 32);
  const sphereMat = new THREE.MeshStandardMaterial({ color: '#A4A8AE' });
  const sphere = new THREE.Mesh(sphereGeo, sphereMat);
  // Subtle tilt so longitudinal wood grain / brushed streaks read naturally across the sphere
  sphere.rotation.set(0.18, -0.35, -0.12);
  scene.add(sphere);

  const backdropGeo = new THREE.PlaneGeometry(3.2, 3.2);
  const backdropMat = new THREE.MeshBasicMaterial({ map: createStudioBackdropTexture() });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.position.set(0, 0, -0.75);
  backdropMesh.visible = false;
  scene.add(backdropMesh);

  stage = {
    renderer,
    scene,
    camera,
    sphere,
    backdropMesh,
    pmremTarget,
  };
  return stage;
}

function render2DFallbackPreview(
  baseColor: string,
  secondaryColor: string,
  roughness: number,
  isMetallic: boolean,
  isGlass: boolean,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = PREVIEW_SIZE;
  canvas.height = PREVIEW_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);

  const cx = PREVIEW_SIZE / 2;
  const cy = PREVIEW_SIZE / 2;
  const r = PREVIEW_SIZE * 0.42;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
  grad.addColorStop(0, isMetallic ? '#ffffff' : baseColor);
  grad.addColorStop(0.55, baseColor);
  grad.addColorStop(1, secondaryColor);
  ctx.fillStyle = grad;
  ctx.globalAlpha = isGlass ? 0.55 : 1;
  ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);

  // Subtle highlight spot matching roughness
  const highlightAlpha = Math.max(0.06, (1 - roughness) * 0.55);
  const spec = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.32, 1, cx - r * 0.32, cy - r * 0.32, r * 0.5);
  spec.addColorStop(0, `rgba(255,255,255,${highlightAlpha})`);
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = spec;
  ctx.globalAlpha = 1;
  ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

function renderSphereToDataUrl(
  mat: THREE.Material,
  showCheckerBackdrop: boolean,
): string {
  const s = ensureStage();
  if (!s) return '';

  const prevMat = s.sphere.material;
  s.sphere.material = mat;
  s.backdropMesh.visible = showCheckerBackdrop;
  s.renderer.render(s.scene, s.camera);
  s.sphere.material = prevMat;
  s.backdropMesh.visible = false;
  return s.renderer.domElement.toDataURL('image/png');
}

export function getPresetPreviewUrl(presetId: TexturePresetId): string {
  const cached = presetPreviewCache.get(presetId);
  if (cached) return cached;

  const preset = TEXTURE_PRESET_MAP[presetId] ?? TEXTURE_PRESET_MAP['plastic-matte'];
  const s = ensureStage();
  if (!s) {
    const fallback = render2DFallbackPreview(
      '#A4A8AE',
      '#787D85',
      preset.baseRoughness,
      preset.generator === 'metal' || preset.id === 'mirror-clear',
      Boolean(preset.isGlass),
    );
    presetPreviewCache.set(presetId, fallback);
    return fallback;
  }

  const maxAniso = getWebGLSupportState().isSoftwareGl ? 1 : 4;
  const { material, transientColorMap } = createNeutralPresetPreviewMaterial(presetId, maxAniso);
  const url = renderSphereToDataUrl(material, Boolean(preset.isGlass));
  material.dispose();
  transientColorMap?.dispose();

  if (url) {
    presetPreviewCache.set(presetId, url);
  }
  return url;
}

export function getDecorPreviewUrl(
  def: MaterialDef,
  override?: MaterialSurfaceOverride,
): string {
  const useDefault = isDefaultOverride(def, override);
  if (useDefault) {
    const defCached = decorDefaultPreviewCache.get(def.id);
    if (defCached) return defCached;
  }

  const key = makeDecorOverrideKey(def.id, def, override);
  if (!useDefault) {
    const ovCached = decorOverridePreviewCache.get(def.id);
    if (ovCached && ovCached.key === key) return ovCached.url;
  }

  const presetId = override?.texturePresetId ?? def.texturePresetId;
  const preset = TEXTURE_PRESET_MAP[presetId] ?? TEXTURE_PRESET_MAP['plastic-matte'];
  const s = ensureStage();
  if (!s) {
    const rough = Math.min(
      0.98,
      preset.baseRoughness * (override?.roughnessMultiplier ?? def.roughnessMultiplier),
    );
    const fallback = render2DFallbackPreview(
      def.color,
      def.secondaryColor,
      rough,
      preset.generator === 'metal' || preset.id === 'mirror-clear',
      Boolean(preset.isGlass),
    );
    if (useDefault) {
      decorDefaultPreviewCache.set(def.id, fallback);
    } else {
      decorOverridePreviewCache.set(def.id, { key, url: fallback });
    }
    return fallback;
  }

  const maxAniso = getWebGLSupportState().isSoftwareGl ? 1 : 4;
  const { material } = createPreviewSurfaceMaterial(def, override, maxAniso);
  const url = renderSphereToDataUrl(material, Boolean(preset.isGlass));
  // Only dispose material itself (shared color/bump/roughness maps remain in textureCache)
  material.dispose();

  if (url) {
    if (useDefault) {
      decorDefaultPreviewCache.set(def.id, url);
    } else {
      decorOverridePreviewCache.set(def.id, { key, url });
    }
  }
  return url;
}

export function getCachedPresetPreviewUrl(presetId: TexturePresetId): string | undefined {
  return presetPreviewCache.get(presetId);
}

export function getCachedDecorPreviewUrl(
  def: MaterialDef,
  override?: MaterialSurfaceOverride,
): string | undefined {
  if (isDefaultOverride(def, override)) {
    return decorDefaultPreviewCache.get(def.id);
  }
  const key = makeDecorOverrideKey(def.id, def, override);
  const entry = decorOverridePreviewCache.get(def.id);
  return entry && entry.key === key ? entry.url : undefined;
}

function enqueueTask(task: PreviewTask, taskKey: string): void {
  if (queuedKeys.has(taskKey)) return;
  queuedKeys.add(taskKey);
  pendingQueue.push(task);
}

function cancelScheduledIdle(): void {
  if (!idleScheduled) return;
  idleScheduled = false;
  if (idleHandle !== null) {
    if (idleViaRafFallback || typeof window.cancelIdleCallback !== 'function') {
      clearTimeout(idleHandle);
    } else {
      window.cancelIdleCallback(idleHandle);
    }
    idleHandle = null;
  }
}

function scheduleNextIdleSlice(): void {
  if (idleScheduled || pendingQueue.length === 0) return;
  idleScheduled = true;

  const runSlice = () => {
    idleScheduled = false;
    idleHandle = null;
    const batchSize = 2;
    let processed = 0;

    while (processed < batchSize && pendingQueue.length > 0) {
      const task = pendingQueue.shift()!;
      if (task.kind === 'preset') {
        queuedKeys.delete(`preset:${task.presetId}`);
        if (!presetPreviewCache.has(task.presetId)) {
          getPresetPreviewUrl(task.presetId);
          processed += 1;
        }
      } else {
        const def = MATERIAL_MAP[task.materialId];
        if (!def) continue;
        const key = `decor:${makeDecorOverrideKey(def.id, def, task.override)}`;
        queuedKeys.delete(key);
        if (!getCachedDecorPreviewUrl(def, task.override)) {
          getDecorPreviewUrl(def, task.override);
          processed += 1;
        }
      }
    }

    if (processed > 0) {
      notifyListeners();
    }
    if (pendingQueue.length > 0) {
      scheduleNextIdleSlice();
    }
  };

  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    idleViaRafFallback = false;
    idleHandle = window.requestIdleCallback(() => runSlice(), { timeout: 250 });
  } else {
    idleViaRafFallback = true;
    idleHandle = window.setTimeout(runSlice, 16);
  }
}

/**
 * Warms up active folder + remaining preset previews and catalog decor previews
 * in small idle slices so opening the panel never blocks on 50+ materials.
 */
export function schedulePreviewWarmup(
  activeFolderId?: TexturePresetFolderId,
  overrides: Record<string, MaterialSurfaceOverride> = {},
): void {
  // 1. Prioritize presets in the active folder first
  for (const preset of TEXTURE_PRESETS) {
    if (activeFolderId && preset.folderId === activeFolderId && !presetPreviewCache.has(preset.id)) {
      enqueueTask({ kind: 'preset', presetId: preset.id }, `preset:${preset.id}`);
    }
  }

  // 2. Enqueue catalog decors (safe for 50+ decors via 2-item idle slices)
  for (const mat of MATERIALS) {
    const ov = overrides[mat.id];
    if (!getCachedDecorPreviewUrl(mat, ov)) {
      enqueueTask(
        { kind: 'decor', materialId: mat.id, override: ov },
        `decor:${makeDecorOverrideKey(mat.id, mat, ov)}`,
      );
    }
  }

  // 3. Remaining presets in background
  for (const preset of TEXTURE_PRESETS) {
    if (!presetPreviewCache.has(preset.id)) {
      enqueueTask({ kind: 'preset', presetId: preset.id }, `preset:${preset.id}`);
    }
  }

  scheduleNextIdleSlice();
}

/**
 * Throttled live update for the currently inspected decor while dragging sliders.
 */
export function requestLiveDecorPreview(
  def: MaterialDef,
  override?: MaterialSurfaceOverride,
): void {
  if (getCachedDecorPreviewUrl(def, override)) return;
  pendingLiveTask = { def, override };
  if (liveThrottleTimer !== null) return;

  liveThrottleTimer = setTimeout(() => {
    liveThrottleTimer = null;
    const task = pendingLiveTask;
    pendingLiveTask = null;
    if (!task) return;
    getDecorPreviewUrl(task.def, task.override);
    notifyListeners();
  }, 55);
}

export function resetPreviewWarmupQueue(): void {
  cancelScheduledIdle();
  pendingQueue.length = 0;
  queuedKeys.clear();
}
