// @ts-nocheck
/**
 * Архив неиспользуемых экспортов, вынесенных из активного src/ в ходе очистки проекта.
 * Файл исключён из сборки TypeScript через tsconfig.json ("exclude": [..., "archive"]).
 */

// --- Из src/components/drawing/RadialPieMenu.tsx ---
export const UNIFIED_RADIAL_COMMANDS = [
  { id: 'dim:linear', label: 'Линейный', sub: '3 шага' },
  { id: 'dim:reverse', label: 'Наоборот', sub: 'от линии' },
  { id: 'dim:chain', label: 'Цепной', sub: 'ряд' },
  { id: 'dim:baseline', label: 'От базы', sub: 'ГОСТ' },
  { id: 'dim:radial', label: 'Радиус R', sub: 'дуга' },
  { id: 'dim:diameter', label: 'Диаметр Ø', sub: 'сечение' },
  { id: 'dim:rapid-overall', label: 'Габарит', sub: 'быстро' },
  { id: 'dim:rapid-interior', label: 'Наполн.', sub: 'внутри' },
  { id: 'sec:local', label: 'Сечение', sub: 'местное' },
  { id: 'sec:plane', label: 'Разрез', sub: 'плоскость' },
  { id: 'sec:settings', label: 'Меню', sub: 'настройки' },
];

// --- Из src/three/materialPreviewRenderer.ts ---
export function resetPreviewWarmupQueue(): void {
  // cancelScheduledIdle();
  // pendingQueue.length = 0;
  // queuedKeys.clear();
}

// --- Из src/three/proceduralTextures.ts ---
export interface ProceduralTextureCacheStats {
  total: number;
  colorCount: number;
  bumpCount: number;
  roughnessCount: number;
  utilityCount: number;
  keys: string[];
}

export function getProceduralTextureCacheStats(): ProceduralTextureCacheStats {
  const keys: string[] = [];
  return {
    total: 0,
    colorCount: 0,
    bumpCount: 0,
    roughnessCount: 0,
    utilityCount: 0,
    keys,
  };
}

// --- Из src/utils/narrationScript.ts ---
export function describeTimelapseStep(
  mod: any,
  stepIndex: number,
  totalSteps: number,
  detail: 'detailed' | 'concise',
  materialMap: Record<string, { name?: string }> = {},
) {
  const matFront = materialMap[mod.frontMaterialId]?.name ?? '';
  const hasFaces = mod.doorCount > 0 || mod.drawerCount > 0;
  return {
    title: `Модуль №${stepIndex} из ${totalSteps}`,
    category: 'module',
    phrase:
      detail === 'detailed'
        ? `Собираем изделие №${stepIndex}: «${mod.name}» размером ${Math.round(mod.w)} на ${Math.round(mod.h)} миллиметров${hasFaces && matFront ? `, фасады «${matFront}»` : ''}.`
        : `Модуль №${stepIndex}: собираем «${mod.name}».`,
  };
}

export function describeScenario2Cue(
  title: string,
  phraseDetailed: string,
  phraseConcise: string,
  category: string,
  detail: 'detailed' | 'concise',
) {
  return {
    title,
    category,
    phrase: detail === 'detailed' ? phraseDetailed : phraseConcise,
  };
}

// --- Из src/utils/photoSheetStore.ts ---
export function getAllPhotoSheetMetas(metasCache: Record<string, unknown> = {}) {
  return metasCache;
}

// --- Из src/utils/roomGeometry.ts ---
export function isPointInPolygon(
  x: number,
  z: number,
  poly: Array<{ x: number; z: number }>,
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// --- Из src/utils/soundFx.ts ---
export function playInteriorLiveTick(
  segmentIndex: number,
  ctx: AudioContext | null,
  interiorFreqs: number[],
): void {
  if (!ctx || interiorFreqs.length === 0) return;
  try {
    const now = ctx.currentTime;
    const freq = interiorFreqs[Math.max(0, segmentIndex) % interiorFreqs.length];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.25, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  } catch {
    // Ignore
  }
}
