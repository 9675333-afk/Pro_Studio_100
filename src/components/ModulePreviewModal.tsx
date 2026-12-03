import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Box, Eye, Plus, Sun, X } from 'lucide-react';
import { MODULE_CATEGORY_LABELS, MODULE_TEMPLATES } from '../data/catalog';
import { FACADE_PROFILES } from '../data/facadeProfiles';
import { MATERIAL_MAP } from '../data/materials';
import { buildFurnitureGroup } from '../three/furnitureBuilder';
import { FrontStyle, ModuleTemplate, SceneModule } from '../types/furniture';

function templateToPreviewModule(
  tpl: ModuleTemplate,
  frontStyleOverride?: FrontStyle,
  frontProfileIdOverride?: string,
): SceneModule {
  return {
    id: `preview_${tpl.id}`,
    templateId: tpl.id,
    name: tpl.name,
    kind: tpl.kind,
    x: 0,
    y: 0,
    z: 0,
    w: tpl.defaultDims.w,
    h: tpl.defaultDims.h,
    d: tpl.defaultDims.d,
    rotationY: 0,
    thickness: 16,
    frontStyle: frontStyleOverride ?? tpl.defaultFrontStyle ?? 'profile-classic',
    frontProfileId: frontProfileIdOverride ?? 'fiesta-classic',
    bodyMaterialId: tpl.defaultBodyMaterialId,
    frontMaterialId: tpl.defaultFrontMaterialId,
    topMaterialId: tpl.defaultTopMaterialId,
    doorCount: tpl.doorCount,
    drawerCount: tpl.drawerCount,
    shelfCount: tpl.shelfCount,
    hasCountertop: tpl.hasCountertop,
    hasPlinth: tpl.hasPlinth,
    hasRod: tpl.hasRod,
    hasSink: tpl.hasSink,
    hasOven: tpl.hasOven,
    visible: true,
    locked: false,
  };
}

let cachedModuleThumbnails: Record<string, string> | null = null;

/**
 * Generates crisp 3D studio preview thumbnails for every furniture module template
 * in a single temporary offscreen WebGLRenderer pass.
 */
export function getModuleThumbnails(): Record<string, string> {
  if (cachedModuleThumbnails) return cachedModuleThumbnails;
  const result: Record<string, string> = {};

  try {
    const w = 180;
    const h = 180;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(w, h);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f1f5f9');

    const camera = new THREE.PerspectiveCamera(28, w / h, 0.05, 30);

    const amb = new THREE.AmbientLight(0xffffff, 0.82);
    scene.add(amb);

    const key = new THREE.DirectionalLight(0xfffaf0, 1.55);
    key.position.set(-2.2, 3.1, 2.4);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xdbeafe, 0.65);
    fill.position.set(2.4, 1.0, 1.6);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffffff, 0.45);
    rim.position.set(0.5, 2.0, -2.5);
    scene.add(rim);

    const viewDir = new THREE.Vector3(0.68, 0.42, 1.0).normalize();
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();

    for (const tpl of MODULE_TEMPLATES) {
      const mod = templateToPreviewModule(tpl);
      const grp = buildFurnitureGroup(mod, 2, 'textured');
      scene.add(grp);

      box.setFromObject(grp);
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.25);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const dist = (maxDim * 0.68) / Math.tan(fovRad / 2) + maxDim * 0.35;

      camera.position.copy(center).addScaledVector(viewDir, dist);
      camera.lookAt(center);
      camera.updateProjectionMatrix();

      renderer.render(scene, camera);
      result[tpl.id] = renderer.domElement.toDataURL('image/png');

      scene.remove(grp);
      grp.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          if (!obj.userData?.isSharedGeo) {
            (obj as THREE.Mesh).geometry?.dispose();
          }
        }
      });
    }

    renderer.dispose();
  } catch {
    // Fallback handled gracefully by SVG preview in caller
  }

  cachedModuleThumbnails = result;
  return result;
}

interface ModulePreviewModalProps {
  template: ModuleTemplate | null;
  onAddModule: (templateId: string) => void;
  onClose: () => void;
}

export const ModulePreviewModal: React.FC<ModulePreviewModalProps> = ({
  template,
  onAddModule,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [previewProfile, setPreviewProfile] = useState<string>('fiesta-classic');
  const [showEdges, setShowEdges] = useState(true);
  const [rakingLight, setRakingLight] = useState(true);

  useEffect(() => {
    if (template) {
      setPreviewProfile(template.defaultFrontStyle === 'flat' ? 'flat' : 'fiesta-classic');
    }
  }, [template]);

  const supportsMilling = useMemo(() => {
    if (!template) return false;
    return (
      (template.doorCount > 0 || template.drawerCount > 0) &&
      template.kind !== 'wardrobe-sliding' &&
      template.kind !== 'wall-glass'
    );
  }, [template]);

  useEffect(() => {
    if (!template || !mountRef.current) return;
    const container = mountRef.current;
    const width = container.clientWidth || 560;
    const height = container.clientHeight || 420;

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
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2f6');

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 30);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    const amb = new THREE.AmbientLight(0xffffff, rakingLight ? 0.52 : 0.78);
    scene.add(amb);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, rakingLight ? 1.75 : 1.25);
    keyLight.position.set(rakingLight ? -2.4 : 1.4, 3.2, rakingLight ? 1.8 : 2.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0003;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, rakingLight ? 0.45 : 0.72);
    fillLight.position.set(2.5, 1.2, 1.8);
    scene.add(fillLight);

    const isFlat = previewProfile === 'flat';
    const previewMod = templateToPreviewModule(
      template,
      isFlat ? 'flat' : 'profile-classic',
      isFlat ? 'fiesta-classic' : previewProfile,
    );
    const grp = buildFurnitureGroup(previewMod, 4, showEdges ? 'textured' : 'realistic');
    grp.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).castShadow = !isSoftwareGl;
        (obj as THREE.Mesh).receiveShadow = true;
      }
    });
    scene.add(grp);

    const box = new THREE.Box3().setFromObject(grp);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.3);

    // Subtle floor studio plate under the module
    const floorGeo = new THREE.CircleGeometry(Math.max(0.8, maxDim * 1.15), 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.9,
      metalness: 0.0,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = box.min.y - 0.002;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const grid = new THREE.GridHelper(Math.max(1.4, Math.ceil(maxDim * 2)), 14, 0xcbd5e1, 0xdbe2ec);
    grid.position.y = box.min.y - 0.001;
    scene.add(grid);

    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const fitDist = (maxDim * 0.75) / Math.tan(fovRad / 2) + maxDim * 0.45;
    const viewDir = new THREE.Vector3(0.7, 0.42, 1.0).normalize();
    camera.position.copy(center).addScaledVector(viewDir, fitDist);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = maxDim * 0.65;
    controls.maxDistance = maxDim * 5.0;
    controls.target.copy(center);
    controls.update();

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let contextLost = false;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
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
        const controlsMoving = controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (!disposed && !contextLost && (renderDirty || controlsMoving)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('change', requestRender);
    requestRender();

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

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      grp.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          if (!obj.userData?.isSharedGeo) {
            (obj as THREE.Mesh).geometry?.dispose();
          }
        }
      });
      floorGeo.dispose();
      floorMat.dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      envTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [template, previewProfile, showEdges, rakingLight]);

  if (!template) return null;

  const bodyMatName = MATERIAL_MAP[template.defaultBodyMaterialId]?.name ?? template.defaultBodyMaterialId;
  const frontMatName = MATERIAL_MAP[template.defaultFrontMaterialId]?.name ?? template.defaultFrontMaterialId;

  const features: string[] = [];
  if (template.doorCount > 0) features.push(`Двери: ${template.doorCount} шт.`);
  if (template.drawerCount > 0) features.push(`Ящики: ${template.drawerCount} шт.`);
  if (template.shelfCount > 0) features.push(`Полки: ${template.shelfCount} шт.`);
  if (template.hasCountertop) features.push('Столешница 38 мм');
  if (template.hasSink) features.push('Мойка и смеситель');
  if (template.hasOven) features.push('Ниша под духовку');
  if (template.hasRod) features.push('Штанга для одежды');
  if (template.hasPlinth) features.push('Цоколь 100 мм');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-3.5 text-white">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Box className="h-4 w-4 text-blue-400" />
              {template.name}
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              {MODULE_CATEGORY_LABELS[template.category]} · Вращайте и приближайте модель колесиком мыши
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main Content */}
        <div className="grid grid-cols-1 md:grid-cols-3 min-h-[430px]">
          {/* 3D Interactive Zoom Preview */}
          <div className="relative md:col-span-2 bg-slate-100 min-h-[340px]" ref={mountRef}>
            <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] text-white">
              ЛКМ — вращение · ПКМ — сдвиг · Колесико — масштаб
            </div>
          </div>

          {/* Info + Controls */}
          <div className="flex flex-col justify-between gap-4 border-t md:border-t-0 md:border-l border-slate-200 bg-slate-50 p-4">
            <div className="space-y-3.5">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Описание модуля
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">{template.description}</p>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-xs">
                <div className="rounded-lg border border-slate-200 bg-white p-2">
                  <div className="text-[10px] text-slate-500">Ширина</div>
                  <div className="font-mono-num font-bold text-slate-900">{template.defaultDims.w} мм</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2">
                  <div className="text-[10px] text-slate-500">Высота</div>
                  <div className="font-mono-num font-bold text-slate-900">{template.defaultDims.h} мм</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2">
                  <div className="text-[10px] text-slate-500">Глубина</div>
                  <div className="font-mono-num font-bold text-slate-900">{template.defaultDims.d} мм</div>
                </div>
              </div>

              {features.length > 0 && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Комплектация
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {features.map((f) => (
                      <span
                        key={f}
                        className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700"
                      >
                        {f}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Корпус:</span>
                  <span className="font-medium text-slate-800 truncate">{bodyMatName}</span>
                </div>
                {(template.doorCount > 0 || template.drawerCount > 0) && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Фасады:</span>
                    <span className="font-medium text-slate-800 truncate">{frontMatName}</span>
                  </div>
                )}
              </div>

              {supportsMilling && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Просмотр фрезеровки
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {FACADE_PROFILES.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPreviewProfile(p.id)}
                        className={`rounded px-2 py-1 text-[10px] font-medium border transition-colors ${
                          previewProfile === p.id
                            ? 'border-teal-600 bg-teal-50 text-teal-800 font-semibold'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {p.shortName}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPreviewProfile('flat')}
                      className={`rounded px-2 py-1 text-[10px] font-medium border transition-colors ${
                        previewProfile === 'flat'
                          ? 'border-teal-600 bg-teal-50 text-teal-800 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Гладкий
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setRakingLight((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    rakingLight
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Рельеф</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowEdges((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    showEdges
                      ? 'border-blue-300 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Контуры</span>
                </button>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => {
                  onAddModule(template.id);
                  onClose();
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-xs"
              >
                <Plus className="h-4 w-4" />
                <span>Добавить модуль в комнату</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
