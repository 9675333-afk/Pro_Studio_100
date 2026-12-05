import * as THREE from 'three';
import {
  LedBacklightDensity,
  LedBacklightVoltage,
  SceneLuminaireType,
  SceneVisualizationSettings,
} from '../types/furniture';

export const LUMINAIRE_PRESETS: Array<{
  id: SceneLuminaireType;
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

export const KELVIN_QUICK_PRESETS = [
  { k: 2700, label: '2700K' },
  { k: 3500, label: '3500K' },
  { k: 4500, label: '4500K' },
  { k: 6000, label: '6000K' },
];

export const LED_DENSITY_OPTIONS: Array<{
  value: LedBacklightDensity;
  label: string;
  shortLabel: string;
  pitchMm: string;
  fluxMult: number;
  desc: string;
}> = [
  {
    value: 60,
    label: '60 д/м',
    shortLabel: '60 д/м',
    pitchMm: 'шаг 16.7 мм',
    fluxMult: 0.68,
    desc: 'Отчётливые диодные точки в профиле, базовая яркость (~7 Вт/м)',
  },
  {
    value: 120,
    label: '120 д/м',
    shortLabel: '120 д/м',
    pitchMm: 'шаг 8.3 мм',
    fluxMult: 1.0,
    desc: 'Плотная ровная полоса с мягким переходом (~11 Вт/м)',
  },
  {
    value: 240,
    label: '240 COB',
    shortLabel: '240 COB',
    pitchMm: 'сплошная',
    fluxMult: 1.32,
    desc: 'Непрерывная линия люминофора без видимых точек (~15 Вт/м)',
  },
];

export const LED_VOLTAGE_OPTIONS: Array<{
  value: LedBacklightVoltage;
  label: string;
  fluxMult: number;
  dropNote: string;
}> = [
  {
    value: 12,
    label: '12 В',
    fluxMult: 0.82,
    dropNote: 'Плавный спад ~30% к дальнему краю',
  },
  {
    value: 24,
    label: '24 В',
    fluxMult: 1.0,
    dropNote: 'Равномерно до 5 м без просадки',
  },
];

export function getLedFluxMultiplier(
  density: LedBacklightDensity = 120,
  voltage: LedBacklightVoltage = 24,
): number {
  const d = LED_DENSITY_OPTIONS.find((o) => o.value === density)?.fluxMult ?? 1.0;
  const v = LED_VOLTAGE_OPTIONS.find((o) => o.value === voltage)?.fluxMult ?? 1.0;
  return d * v;
}

export const DEFAULT_VISUALIZATION_SETTINGS: SceneVisualizationSettings = {
  luminaireType: 'track-spots',
  lightIntensity: 0.78,
  colorTempK: 4200,
  envIntensity: 0.28,
  exposure: 0.9,
  shadowsEnabled: true,
  showCeilingFixtures: true,
  backlightEnabled: true,
  backlightIntensity: 0.75,
  backlightColorTempK: 3500,
  backlightSpread: 1.1,
  backlightDensity: 120,
  backlightVoltage: 24,
  windowLightEnabled: true,
  windowLightIntensity: 0.75,
  windowLightTempK: 5600,
  sunIntensity: 0.7,
  sunAzimuthDeg: 38,
  sunElevationDeg: 44,
  shadowSoftness: 1.2,
  antialiasScale: 1.5,
};

const VALID_LUMINAIRES: SceneLuminaireType[] = [
  'track-spots',
  'grazing-raking',
  'studio-softbox',
  'evening-gallery',
];

export function mergeVisualizationSettings(
  saved?: Partial<SceneVisualizationSettings> | null,
): SceneVisualizationSettings {
  if (!saved || typeof saved !== 'object') {
    return { ...DEFAULT_VISUALIZATION_SETTINGS };
  }
  const luminaireType = VALID_LUMINAIRES.includes(saved.luminaireType as SceneLuminaireType)
    ? (saved.luminaireType as SceneLuminaireType)
    : DEFAULT_VISUALIZATION_SETTINGS.luminaireType;
  const clamp = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : fallback;
  const bool = (val: unknown, fallback: boolean) =>
    typeof val === 'boolean' ? val : fallback;
  const density: LedBacklightDensity =
    saved.backlightDensity === 60 || saved.backlightDensity === 120 || saved.backlightDensity === 240
      ? saved.backlightDensity
      : (DEFAULT_VISUALIZATION_SETTINGS.backlightDensity ?? 120);
  const voltage: LedBacklightVoltage =
    saved.backlightVoltage === 12 || saved.backlightVoltage === 24
      ? saved.backlightVoltage
      : (DEFAULT_VISUALIZATION_SETTINGS.backlightVoltage ?? 24);

  return {
    luminaireType,
    lightIntensity: clamp(saved.lightIntensity, DEFAULT_VISUALIZATION_SETTINGS.lightIntensity, 0.1, 1.0),
    colorTempK: Math.round(clamp(saved.colorTempK, DEFAULT_VISUALIZATION_SETTINGS.colorTempK, 2200, 7500)),
    envIntensity: clamp(saved.envIntensity, DEFAULT_VISUALIZATION_SETTINGS.envIntensity, 0, 1.0),
    exposure: clamp(saved.exposure, DEFAULT_VISUALIZATION_SETTINGS.exposure, 0.65, 1.15),
    shadowsEnabled: bool(saved.shadowsEnabled, DEFAULT_VISUALIZATION_SETTINGS.shadowsEnabled),
    showCeilingFixtures: bool(saved.showCeilingFixtures, DEFAULT_VISUALIZATION_SETTINGS.showCeilingFixtures),
    backlightEnabled: bool(saved.backlightEnabled, DEFAULT_VISUALIZATION_SETTINGS.backlightEnabled),
    backlightIntensity: clamp(saved.backlightIntensity, DEFAULT_VISUALIZATION_SETTINGS.backlightIntensity, 0, 1.0),
    backlightColorTempK: Math.round(
      clamp(saved.backlightColorTempK, DEFAULT_VISUALIZATION_SETTINGS.backlightColorTempK, 2200, 7500),
    ),
    backlightSpread: clamp(saved.backlightSpread, DEFAULT_VISUALIZATION_SETTINGS.backlightSpread, 0.5, 2.2),
    backlightDensity: density,
    backlightVoltage: voltage,
    windowLightEnabled: bool(saved.windowLightEnabled, DEFAULT_VISUALIZATION_SETTINGS.windowLightEnabled),
    windowLightIntensity: clamp(
      saved.windowLightIntensity,
      DEFAULT_VISUALIZATION_SETTINGS.windowLightIntensity,
      0,
      1.0,
    ),
    windowLightTempK: Math.round(
      clamp(saved.windowLightTempK, DEFAULT_VISUALIZATION_SETTINGS.windowLightTempK, 2700, 7500),
    ),
    sunIntensity: clamp(saved.sunIntensity, DEFAULT_VISUALIZATION_SETTINGS.sunIntensity, 0, 1.0),
    sunAzimuthDeg: Math.round(clamp(saved.sunAzimuthDeg, DEFAULT_VISUALIZATION_SETTINGS.sunAzimuthDeg, 0, 360)),
    sunElevationDeg: Math.round(
      clamp(saved.sunElevationDeg, DEFAULT_VISUALIZATION_SETTINGS.sunElevationDeg, 5, 85),
    ),
    ...(typeof saved.sunColorTempK === 'number'
      ? { sunColorTempK: Math.round(clamp(saved.sunColorTempK, 4500, 1800, 7500)) }
      : {}),
    ...(typeof saved.rakingIntensity === 'number'
      ? { rakingIntensity: clamp(saved.rakingIntensity, 0.38, 0, 4.5) }
      : {}),
    ...(typeof saved.rakingAzimuthDeg === 'number'
      ? { rakingAzimuthDeg: clamp(saved.rakingAzimuthDeg, 72, -180, 180) }
      : {}),
    ...(typeof saved.rimIntensity === 'number'
      ? { rimIntensity: clamp(saved.rimIntensity, 0.44, 0, 2.5) }
      : {}),
    shadowSoftness: clamp(saved.shadowSoftness, DEFAULT_VISUALIZATION_SETTINGS.shadowSoftness, 0.5, 2.2),
    antialiasScale: clamp(saved.antialiasScale, DEFAULT_VISUALIZATION_SETTINGS.antialiasScale, 1, 2),
  };
}

/**
 * Converts Kelvin color temperature (1800K - 10000K) to sRGB Three.js Color.
 * Based on Tanner Helland approximation, tuned for realistic luminaire visibility.
 */
export function kelvinToColor(kelvin: number, out: THREE.Color): THREE.Color {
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

export function getKelvinBadge(kelvin: number): string {
  if (kelvin <= 2900) return 'Тёплый уют (лампа накаливания)';
  if (kelvin <= 3800) return 'Тёплый белый (галоген / шоурум)';
  if (kelvin <= 5000) return 'Нейтральный дневной';
  return 'Холодный белый / северный свет';
}

export function getSunDirectionLabel(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  if (d >= 337.5 || d < 22.5) return 'Спереди';
  if (d < 67.5) return 'Спереди-справа';
  if (d < 112.5) return 'Справа';
  if (d < 157.5) return 'Сзади-справа';
  if (d < 202.5) return 'Сзади (от стены)';
  if (d < 247.5) return 'Сзади-слева';
  if (d < 292.5) return 'Слева';
  return 'Спереди-слева';
}
