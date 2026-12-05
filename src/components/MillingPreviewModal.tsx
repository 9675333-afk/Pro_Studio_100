import React, { useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Check, Layers, Sun, X } from 'lucide-react';
import { FACADE_PROFILES, FacadeProfileDef } from '../data/facadeProfiles';
import { applyLongestEdgeBoxUV, getMilledFrontGeometry } from '../three/furnitureBuilder';
import { getFurnitureMaterial } from '../three/proceduralTextures';
import { getWebGLSupportState } from '../utils/webglSupport';

export interface MillingCatalogItem {
  id: string;
  name: string;
  shortName: string;
  thicknessMm: number;
  frameWidthMm: number;
  description: string;
  priceSqmAdd: number;
  profile?: FacadeProfileDef;
}

export const MILLING_CATALOG_ITEMS: MillingCatalogItem[] = [
  ...FACADE_PROFILES.map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    thicknessMm: p.thicknessMm,
    frameWidthMm: p.frameWidthMm,
    description: p.description,
    priceSqmAdd: p.priceSqmAdd,
    profile: p,
  })),
  {
    id: 'flat',
    name: 'Гладкий фасад (без фрезеровки)',
    shortName: 'Гладкий 18мм',
    thicknessMm: 18,
    frameWidthMm: 0,
    description: 'Ровная минималистичная поверхность толщиной 18 мм с кромкой 2 мм без выборки.',
    priceSqmAdd: 0,
  },
];

let cachedThumbnails: Record<string, string> | null = null;

/**
 * Generates crisp 3D studio preview thumbnails for every facade milling profile
 * in a single temporary offscreen WebGLRenderer pass.
 */
export function getMillingThumbnails(): Record<string, string> {
  if (cachedThumbnails) return cachedThumbnails;
  const result: Record<string, string> = {};

  try {
    const w = 180;
    const h = 216;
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

    const camera = new THREE.PerspectiveCamera(28, w / h, 0.1, 10);
    camera.position.set(0.28, 0.14, 1.02);
    camera.lookAt(0, 0, 0);

    const amb = new THREE.AmbientLight(0xffffff, 0.72);
    scene.add(amb);

    // Raking key light from upper-left to cast clear shadows inside V-grooves and inner step
    const key = new THREE.DirectionalLight(0xfffaf0, 1.75);
    key.position.set(-1.8, 1.9, 1.35);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fill.position.set(1.6, -0.5, 1.2);
    scene.add(fill);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xe2d9cc,
      roughness: 0.44,
      metalness: 0.04,
    });
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.34,
    });

    const flatGeo = new THREE.BoxGeometry(0.4, 0.52, 0.018);

    for (const item of MILLING_CATALOG_ITEMS) {
      const geo =
        item.id === 'flat'
          ? flatGeo
          : getMilledFrontGeometry(400, 520, item.thicknessMm, item.id);

      const group = new THREE.Group();
      const mesh = new THREE.Mesh(geo, mat);
      const edges = new THREE.EdgesGeometry(geo, 12);
      const line = new THREE.LineSegments(edges, edgeMat);
      group.add(mesh, line);
      scene.add(group);

      renderer.render(scene, camera);
      result[item.id] = renderer.domElement.toDataURL('image/png');

      scene.remove(group);
      edges.dispose();
    }

    flatGeo.dispose();
    mat.dispose();
    edgeMat.dispose();
    renderer.dispose();
  } catch {
    // Fallback handled gracefully by SVG preview in caller
  }

  cachedThumbnails = result;
  return result;
}

export const MillingCrossSectionSvg: React.FC<{
  item: MillingCatalogItem;
  className?: string;
}> = ({ item, className = '' }) => {
  const w = 220;
  const h = 64;
  const maxD = Math.max(84, item.frameWidthMm + 16);
  const scaleX = (w - 24) / maxD;
  const baseLineY = 52;
  const scaleY = 1.65;

  let pathD = '';
  if (!item.profile) {
    const topY = baseLineY - item.thicknessMm * scaleY;
    pathD = `M 12 ${baseLineY} L 12 ${topY} L ${w - 12} ${topY} L ${w - 12} ${baseLineY} Z`;
  } else {
    const pts: string[] = [`M 12 ${baseLineY}`];
    for (const r of item.profile.rings) {
      const x = 12 + r.d * scaleX;
      const y = baseLineY - r.h * scaleY;
      pts.push(`L ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    const lastRing = item.profile.rings[item.profile.rings.length - 1];
    const centerPanelY = baseLineY - lastRing.h * scaleY;
    pts.push(`L ${w - 12} ${centerPanelY.toFixed(1)}`);
    pts.push(`L ${w - 12} ${baseLineY}`);
    pts.push('Z');
    pathD = pts.join(' ');
  }

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={className}>
      <rect x="0" y="0" width={w} height={h} rx="6" fill="#f8fafc" stroke="#cbd5e1" />
      <path d={pathD} fill="#cbd5e1" fillOpacity="0.55" stroke="#0f766e" strokeWidth="1.6" strokeLinejoin="round" />
      <text x="14" y="13" fontSize="8.5" fill="#475569" fontFamily="monospace">
        Сечение профиля · {item.thicknessMm} мм
      </text>
      {item.frameWidthMm > 0 && (
        <text x={w - 14} y="13" textAnchor="end" fontSize="8.5" fill="#0f766e" fontFamily="monospace">
          рамка {item.frameWidthMm} мм
        </text>
      )}
    </svg>
  );
};

interface MillingPreviewModalProps {
  item: MillingCatalogItem | null;
  hasSelectedModuleWithFacades: boolean;
  selectedModuleName?: string;
  onApplySelected: (profileId: string) => void;
  onApplyAll: (profileId: string) => void;
  onClose: () => void;
}

export const MillingPreviewModal: React.FC<MillingPreviewModalProps> = ({
  item,
  hasSelectedModuleWithFacades,
  selectedModuleName,
  onApplySelected,
  onApplyAll,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [finishId, setFinishId] = useState('mdf-white');
  const [rakingLight, setRakingLight] = useState(true);

  useLayoutEffect(() => {
    if (!item || !mountRef.current) return;
    const container = mountRef.current;

    const { supported, isSoftwareGl } = getWebGLSupportState();
    if (!supported) return;

    let disposed = false;
    let envTimerId = 0;

    const width = container.clientWidth || 560;
    const height = container.clientHeight || 420;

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
      renderer.toneMappingExposure = 1.15;
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef2f6');

      const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 20);
      camera.position.set(0.38, 0.16, 1.05);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.minDistance = 0.45;
      controls.maxDistance = 2.4;
      controls.target.set(0, 0, 0);

      let envTex: THREE.Texture | null = null;

      const amb = new THREE.AmbientLight(0xffffff, rakingLight ? 0.45 : 0.72);
      scene.add(amb);

      const keyLight = new THREE.DirectionalLight(0xfffaf0, rakingLight ? 1.9 : 1.35);
      keyLight.position.set(rakingLight ? -2.2 : 1.2, 1.8, rakingLight ? 0.9 : 2.2);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xdbeafe, rakingLight ? 0.35 : 0.7);
      fillLight.position.set(2.0, -0.8, 1.4);
      scene.add(fillLight);

      const mat = getFurnitureMaterial(finishId, 4);
      const geo =
        item.id === 'flat'
          ? applyLongestEdgeBoxUV(new THREE.BoxGeometry(0.45, 0.72, 0.018), 450, 720, 18)
          : getMilledFrontGeometry(450, 720, item.thicknessMm, item.id);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSoftwareGl;
      mesh.receiveShadow = true;
      scene.add(mesh);

      const edges = new THREE.EdgesGeometry(geo, 12);
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x1e293b,
        transparent: true,
        opacity: 0.38,
      });
      const line = new THREE.LineSegments(edges, edgeMat);
      mesh.add(line);

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let contextLost = false;

      function afterDraw(cb: () => void) {
        if (disposed) return;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || !gl.fenceSync) {
          frameId = window.setTimeout(cb, 16);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 4);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 16);
          }
        };
        frameId = window.setTimeout(poll, 4);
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
      controls.update();
      renderer.render(scene, camera);

      envTimerId = window.setTimeout(() => {
        if (disposed) return;
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environment = envTex;
        pmremGenerator.dispose();
        requestRender();
      }, 60);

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
        renderer.render(scene, camera);
      };
      window.addEventListener('resize', handleResize);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        clearTimeout(envTimerId);
        window.removeEventListener('resize', handleResize);
        controls.removeEventListener('change', requestRender);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        controls.dispose();
        edges.dispose();
        edgeMat.dispose();
        if (item.id === 'flat') geo.dispose();
        envTex?.dispose();
        renderer.dispose();
        if (container.contains(renderer.domElement)) {
          container.removeChild(renderer.domElement);
        }
      };
  }, [item, finishId, rakingLight]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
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
              <Layers className="h-4 w-4 text-teal-400" />
              {item.name}
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Вращайте и приближайте фасад колесиком мыши, чтобы рассмотреть фаски и глубину выборки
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
        <div className="grid grid-cols-1 md:grid-cols-3 min-h-[420px]">
          {/* 3D Interactive Zoom Preview */}
          <div className="relative md:col-span-2 bg-slate-100 min-h-[340px]" ref={mountRef}>
            <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] text-white">
              ЛКМ — вращение · Колесико — масштаб
            </div>
          </div>

          {/* Technical Info + Controls */}
          <div className="flex flex-col justify-between gap-4 border-t md:border-t-0 md:border-l border-slate-200 bg-slate-50 p-4">
            <div className="space-y-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Описание профиля
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">{item.description}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-slate-200 bg-white p-2">
                  <div className="text-[10px] text-slate-500">Толщина МДФ</div>
                  <div className="font-mono-num font-bold text-slate-900">{item.thicknessMm} мм</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2">
                  <div className="text-[10px] text-slate-500">Ширина рамки</div>
                  <div className="font-mono-num font-bold text-teal-700">
                    {item.frameWidthMm > 0 ? `${item.frameWidthMm} мм` : 'Без рамки'}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Сечение фрезы
                </div>
                <MillingCrossSectionSvg item={item} className="w-full" />
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Пробный цвет для осмотра
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    ['mdf-white', 'Белый матовый', '#f5f5f4'],
                    ['mdf-fiesta-teal', 'Тиловый', '#3D6C70'],
                    ['mdf-sage', 'Шалфей', '#93A392'],
                    ['ldsp-oak', 'Дуб Сонома', '#c8a97e'],
                    ['ldsp-graphite', 'Графит', '#464A52'],
                  ].map(([id, label, hex]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFinishId(id)}
                      title={label}
                      className={`h-7 w-7 rounded-full border-2 transition-transform ${
                        finishId === id
                          ? 'scale-110 border-slate-900 ring-2 ring-teal-600'
                          : 'border-white shadow-sm'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRakingLight((v) => !v)}
                className={`flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  rakingLight
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>{rakingLight ? 'Боковой рельефный свет (вкл)' : 'Мягкий студийный свет'}</span>
              </button>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              {hasSelectedModuleWithFacades && (
                <button
                  type="button"
                  onClick={() => {
                    onApplySelected(item.id);
                    onClose();
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-600 transition-colors"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Применить к «{selectedModuleName || 'модулю'}»</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onApplyAll(item.id);
                  onClose();
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-600 bg-white px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50 transition-colors"
              >
                <span>Применить ко всем фасадам проекта</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
