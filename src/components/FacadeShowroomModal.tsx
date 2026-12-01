import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Check, Lightbulb, RotateCcw, Sliders, X } from 'lucide-react';
import { FACADE_PROFILES, FacadeProfileDef } from '../data/facadeProfiles';
import { getFurnitureMaterial } from '../three/proceduralTextures';
import { getMilledFrontGeometry } from '../three/furnitureBuilder';

interface FacadeShowroomModalProps {
  open: boolean;
  currentProfileId: string;
  onSelectProfile: (profileId: string) => void;
  onClose: () => void;
}

export const FacadeShowroomModal: React.FC<FacadeShowroomModalProps> = ({
  open,
  currentProfileId,
  onSelectProfile,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState(currentProfileId);
  const [lightingPreset, setLightingPreset] = useState<'neutral' | 'warm' | 'cold' | 'dramatic'>('neutral');
  const [lightIntensity, setLightIntensity] = useState(1.2);
  const [materialId, setMaterialId] = useState('mdf-fiesta-teal');

  useEffect(() => {
    setSelectedId(currentProfileId);
  }, [currentProfileId]);

  useEffect(() => {
    if (!open || !mountRef.current) return;
    const container = mountRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = lightIntensity;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Scene & Camera
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f1f5f9');

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 50);
    camera.position.set(0, 1.4, 3.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 + 0.05;
    controls.minDistance = 1.5;
    controls.maxDistance = 7;
    controls.target.set(0, 1.2, 0);

    // PMREM & Studio Environment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Lighting setup based on preset
    const ambientLight = new THREE.AmbientLight(0xffffff, lightingPreset === 'warm' ? 0.6 : lightingPreset === 'cold' ? 0.8 : 0.7);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(
      lightingPreset === 'warm' ? 0xffeedd : lightingPreset === 'cold' ? 0xddf0ff : 0xffffff,
      lightingPreset === 'dramatic' ? 2.5 : 1.4,
    );
    keyLight.position.set(2, 3.5, 3);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xddeeff, lightingPreset === 'dramatic' ? 0.3 : 0.8);
    fillLight.position.set(-3, 2.5, 2);
    scene.add(fillLight);

    // Gallery Room: Floor and Back Wall
    const floorGeo = new THREE.PlaneGeometry(10, 10);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.4,
      metalness: 0.1,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(10, 4);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.85,
    });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 2, -1.5);
    wall.receiveShadow = true;
    scene.add(wall);

    // Build showroom panels for all profiles
    const panelMaterial = getFurnitureMaterial(materialId, 1);
    const panelW = 500;
    const panelH = 1200;
    const spacing = 720;
    const totalWidth = FACADE_PROFILES.length * spacing;
    const startX = -totalWidth / 2 + spacing / 2;

    const panelMeshes: { id: string; group: THREE.Group }[] = [];

    FACADE_PROFILES.forEach((prof, idx) => {
      const xPos = startX + idx * spacing;
      const group = new THREE.Group();
      group.position.set(xPos * 0.001, 1.2, -1.48);

      const geo = getMilledFrontGeometry(panelW, panelH, 22, prof.id);
      const mesh = new THREE.Mesh(geo, panelMaterial);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Edges outline
      const edges = new THREE.EdgesGeometry(geo, 12);
      const edgeMat = new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.7 });
      const line = new THREE.LineSegments(edges, edgeMat);
      group.add(line);

      // Pedestal / bracket base under panel
      const shelfGeo = new THREE.BoxGeometry(0.52, 0.04, 0.2);
      const shelfMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.6 });
      const shelf = new THREE.Mesh(shelfGeo, shelfMat);
      shelf.position.set(0, -0.62, 0.05);
      shelf.castShadow = true;
      group.add(shelf);

      scene.add(group);
      panelMeshes.push({ id: prof.id, group });
    });

    // Animation Loop
    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();

      // Gentle highlight on selected panel
      panelMeshes.forEach((item) => {
        const isSelected = item.id === selectedId;
        const targetScale = isSelected ? 1.04 : 1.0;
        item.group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.1);
      });

      renderer.render(scene, camera);
    };
    animate();

    // Resize handler
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [open, lightingPreset, lightIntensity, materialId, selectedId]);

  if (!open) return null;

  const activeProfile = FACADE_PROFILES.find((p) => p.id === selectedId) ?? FACADE_PROFILES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-900 text-white">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Lightbulb className="h-5 w-5 text-amber-400" />
              Выставочный зал (Шоурум фрезеровок и света)
            </h2>
            <p className="text-xs text-slate-300">
              Тестируйте геометрию фасадных профилей под различными световыми сценариями
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                onSelectProfile(selectedId);
                onClose();
              }}
              className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-md hover:bg-teal-500 transition-colors"
            >
              <Check className="h-4 w-4" />
              Применить профиль к проекту
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body: Controls + 3D Viewport */}
        <div className="flex flex-1 flex-col lg:flex-row min-h-0">
          {/* Sidebar Controls */}
          <div className="w-full lg:w-80 flex flex-col border-r border-slate-200 bg-slate-50 p-5 space-y-5 overflow-y-auto">
            {/* Profile Selection */}
            <div>
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                Выберите профиль фрезеровки
              </label>
              <div className="mt-2 space-y-2">
                {FACADE_PROFILES.map((prof) => {
                  const isSelected = prof.id === selectedId;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => setSelectedId(prof.id)}
                      className={`w-full text-left rounded-xl p-3 border transition-all ${
                        isSelected
                          ? 'border-teal-600 bg-teal-50 shadow-sm ring-1 ring-teal-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{prof.name}</span>
                        {isSelected && <Check className="h-4 w-4 text-teal-600" />}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 leading-tight">
                        {prof.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lighting Scenarios */}
            <div className="border-t border-slate-200 pt-4">
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-teal-600" />
                Световые сценарии
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ['neutral', 'Студийный свет'],
                    ['warm', 'Теплый вечер (3000K)'],
                    ['cold', 'Холодный (5500K)'],
                    ['dramatic', 'Акцентный софит'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLightingPreset(id)}
                    className={`rounded-lg px-3 py-2 text-xs font-medium border transition-colors ${
                      lightingPreset === id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Light Intensity Slider */}
            <div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Яркость освещения</span>
                <span className="font-mono font-medium">{Math.round(lightIntensity * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.6"
                max="2.0"
                step="0.1"
                value={lightIntensity}
                onChange={(e) => setLightIntensity(parseFloat(e.target.value))}
                className="mt-1.5 w-full accent-teal-600 cursor-pointer"
              />
            </div>

            {/* Finish Color Swatch */}
            <div className="border-t border-slate-200 pt-4">
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                Отделка (эмаль / декор)
              </label>
              <div className="mt-2 flex gap-2">
                {[
                  ['mdf-fiesta-teal', 'Тиловый', '#3D6C70'],
                  ['mdf-sage', 'Шалфей', '#93A392'],
                  ['mdf-fjord', 'Фьорд', '#3B5368'],
                  ['ldsp-graphite', 'Графит', '#464A52'],
                ].map(([id, label, hex]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMaterialId(id)}
                    title={label}
                    className={`h-7 w-7 rounded-full border-2 transition-transform ${
                      materialId === id ? 'scale-110 border-slate-900 ring-2 ring-teal-600' : 'border-white shadow-sm'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* 3D Showroom Viewport */}
          <div ref={mountRef} className="relative flex-1 bg-slate-100 min-h-[380px] lg:min-h-0">
            <div className="absolute top-4 left-4 z-10 rounded-xl bg-white/95 px-3.5 py-2 shadow-md border border-slate-200 backdrop-blur-xs">
              <div className="text-[11px] font-bold text-slate-500 uppercase">Выбранный образец</div>
              <div className="text-sm font-bold text-slate-900">{activeProfile.name}</div>
              <div className="text-[11px] text-teal-700 font-medium mt-0.5">
                Толщина: {activeProfile.thicknessMm} мм · Рамка: {activeProfile.frameWidthMm} мм
              </div>
            </div>

            <div className="absolute bottom-4 right-4 z-10 rounded-lg bg-slate-900/80 px-3 py-1.5 text-[11px] text-white shadow backdrop-blur-xs">
              Вращайте мышкой для осмотра фасок и теней
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
