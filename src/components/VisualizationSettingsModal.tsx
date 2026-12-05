import React, { useMemo, useState } from 'react';
import * as THREE from 'three';
import {
  Check,
  Compass,
  LampCeiling,
  Lightbulb,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import {
  LedBacklightDensity,
  LedBacklightVoltage,
  RenderMode,
  SceneModule,
  SceneVisualizationSettings,
} from '../types/furniture';
import {
  DEFAULT_VISUALIZATION_SETTINGS,
  KELVIN_QUICK_PRESETS,
  LED_DENSITY_OPTIONS,
  LED_VOLTAGE_OPTIONS,
  LUMINAIRE_PRESETS,
  getKelvinBadge,
  getLedFluxMultiplier,
  getSunDirectionLabel,
  kelvinToColor,
} from '../utils/sceneLighting';

const LED_COMPARE_ROWS: Array<{
  density: LedBacklightDensity;
  voltage: LedBacklightVoltage;
  title: string;
  badge: string;
  note: string;
}> = [
  {
    density: 60,
    voltage: 12,
    title: '60 д/м · 12 В',
    badge: 'Точки + спад ~30%',
    note: 'Заметный шаг диодов 17 мм и потеря яркости к концу отрезка',
  },
  {
    density: 120,
    voltage: 12,
    title: '120 д/м · 12 В',
    badge: 'Полулиния · 12 В',
    note: 'Плотный шаг 8 мм, мягкое свечение с плавным затуханием на длине',
  },
  {
    density: 240,
    voltage: 24,
    title: '240 COB · 24 В',
    badge: 'Сплошная · ровно',
    note: 'Непрерывный люминофор без точек и просадки яркости до 5 м',
  },
];

function getLedBarBackground(
  density: LedBacklightDensity,
  voltage: LedBacklightVoltage,
  colorHex: string,
  intensityRatio: number,
): string {
  const alphaBoost = Math.min(1, Math.max(0.28, intensityRatio));
  const voltFade =
    voltage === 12
      ? 'linear-gradient(90deg, rgba(15,23,42,0) 0%, rgba(15,23,42,0.18) 58%, rgba(15,23,42,0.58) 100%)'
      : 'linear-gradient(90deg, rgba(15,23,42,0) 0%, rgba(15,23,42,0.03) 100%)';

  if (density === 240) {
    return `${voltFade}, linear-gradient(180deg, rgba(255,255,255,${(0.35 * alphaBoost).toFixed(2)}) 0%, ${colorHex} 50%, rgba(255,255,255,${(0.2 * alphaBoost).toFixed(2)}) 100%)`;
  }
  const pitchPx = density === 60 ? 14 : 7;
  const dotRadiusPx = density === 60 ? 3.2 : 2.8;
  const gapAlpha = density === 60 ? 0.16 : 0.48;
  const diodeLayer = `repeating-linear-gradient(90deg, ${colorHex} 0px, #ffffff ${(dotRadiusPx * 0.55).toFixed(1)}px, ${colorHex} ${dotRadiusPx}px, rgba(15,23,42,${1 - gapAlpha}) ${(dotRadiusPx + 1.4).toFixed(1)}px, rgba(15,23,42,${1 - gapAlpha}) ${pitchPx}px)`;
  return `${voltFade}, ${diodeLayer}`;
}

type VisTab = 'luminaires' | 'backlight' | 'environment';

interface VisualizationSettingsModalProps {
  open: boolean;
  settings: SceneVisualizationSettings;
  renderMode: RenderMode;
  selectedModule: SceneModule | null;
  backlightCount: number;
  windowCount: number;
  advancedSurfaceMode?: boolean;
  onToggleAdvancedSurfaceMode?: () => void;
  onChange: (patch: Partial<SceneVisualizationSettings>) => void;
  onReset: () => void;
  onSwitchRenderMode?: (mode: RenderMode) => void;
  onToggleSelectedBacklight?: () => void;
  onSetWallBacklights?: (enabled: boolean) => void;
  onQuickAddWindow?: () => void;
  onClose: () => void;
}

export const VisualizationSettingsModal: React.FC<VisualizationSettingsModalProps> = ({
  open,
  settings,
  renderMode,
  selectedModule,
  backlightCount,
  windowCount,
  advancedSurfaceMode = false,
  onToggleAdvancedSurfaceMode,
  onChange,
  onReset,
  onSwitchRenderMode,
  onToggleSelectedBacklight,
  onSetWallBacklights,
  onQuickAddWindow,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<VisTab>('luminaires');

  const kelvinPreviewHex = useMemo(() => {
    const c = kelvinToColor(settings.colorTempK, new THREE.Color());
    return '#' + c.getHexString();
  }, [settings.colorTempK]);

  const backlightPreviewHex = useMemo(() => {
    const c = kelvinToColor(settings.backlightColorTempK, new THREE.Color());
    return '#' + c.getHexString();
  }, [settings.backlightColorTempK]);

  if (!open) return null;

  const activeDensity = settings.backlightDensity ?? 120;
  const activeVoltage = settings.backlightVoltage ?? 24;

  const isDefault =
    settings.luminaireType === DEFAULT_VISUALIZATION_SETTINGS.luminaireType &&
    Math.abs(settings.lightIntensity - DEFAULT_VISUALIZATION_SETTINGS.lightIntensity) < 0.01 &&
    settings.colorTempK === DEFAULT_VISUALIZATION_SETTINGS.colorTempK &&
    Math.abs(settings.envIntensity - DEFAULT_VISUALIZATION_SETTINGS.envIntensity) < 0.01 &&
    Math.abs(settings.exposure - DEFAULT_VISUALIZATION_SETTINGS.exposure) < 0.01 &&
    settings.shadowsEnabled === DEFAULT_VISUALIZATION_SETTINGS.shadowsEnabled &&
    settings.showCeilingFixtures === DEFAULT_VISUALIZATION_SETTINGS.showCeilingFixtures &&
    settings.backlightEnabled === DEFAULT_VISUALIZATION_SETTINGS.backlightEnabled &&
    Math.abs(settings.backlightIntensity - DEFAULT_VISUALIZATION_SETTINGS.backlightIntensity) < 0.01 &&
    settings.backlightColorTempK === DEFAULT_VISUALIZATION_SETTINGS.backlightColorTempK &&
    Math.abs(settings.backlightSpread - DEFAULT_VISUALIZATION_SETTINGS.backlightSpread) < 0.01 &&
    activeDensity === (DEFAULT_VISUALIZATION_SETTINGS.backlightDensity ?? 120) &&
    activeVoltage === (DEFAULT_VISUALIZATION_SETTINGS.backlightVoltage ?? 24) &&
    settings.windowLightEnabled === DEFAULT_VISUALIZATION_SETTINGS.windowLightEnabled &&
    Math.abs(settings.windowLightIntensity - DEFAULT_VISUALIZATION_SETTINGS.windowLightIntensity) < 0.01 &&
    settings.windowLightTempK === DEFAULT_VISUALIZATION_SETTINGS.windowLightTempK &&
    Math.abs(settings.sunIntensity - DEFAULT_VISUALIZATION_SETTINGS.sunIntensity) < 0.01 &&
    settings.sunAzimuthDeg === DEFAULT_VISUALIZATION_SETTINGS.sunAzimuthDeg &&
    settings.sunElevationDeg === DEFAULT_VISUALIZATION_SETTINGS.sunElevationDeg &&
    Math.abs(settings.shadowSoftness - DEFAULT_VISUALIZATION_SETTINGS.shadowSoftness) < 0.05 &&
    settings.antialiasScale === DEFAULT_VISUALIZATION_SETTINGS.antialiasScale;

  const isFlatCadMode = renderMode === 'wireframe';

  return (
    <div
      role="dialog"
      aria-label="Настройка визуализации 3D-сцены"
      className="fixed top-14 right-3 sm:right-5 z-40 flex max-h-[calc(100vh-4.5rem)] w-[calc(100vw-1.5rem)] max-w-[392px] flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-slate-900/95 text-slate-100 shadow-2xl"
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-3.5 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-teal-500/30 bg-teal-500/15 text-teal-400">
            <Lightbulb className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-xs font-bold text-white leading-tight">
              Настройка визуализации
            </h2>
            <p className="truncate text-[10px] text-slate-400">
              Свет, LED-подсветка и окружение 3D-сцены
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onReset}
            disabled={isDefault}
            title="Сбросить все настройки визуализации"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Закрыть панель визуализации (Esc)"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Zero-Scroll Tab Switcher */}
      <div className="grid grid-cols-3 gap-1 border-b border-slate-800 bg-slate-950/70 p-1.5 shrink-0">
        {(
          [
            { id: 'luminaires', label: 'Светильники' },
            { id: 'backlight', label: `Подсветка${backlightCount > 0 ? ` (${backlightCount})` : ''}` },
            { id: 'environment', label: 'Окружение' },
          ] as Array<{ id: VisTab; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg py-1.5 px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="p-3.5 space-y-2.5 overflow-y-auto">
        {isFlatCadMode && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
            <span>В режиме «Каркас» свет не виден на рёбрах</span>
            {onSwitchRenderMode && (
              <button
                type="button"
                onClick={() => onSwitchRenderMode('realistic')}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/25 px-2 py-0.5 font-semibold text-amber-100 hover:bg-amber-500/35 border border-amber-400/40"
              >
                <Sparkles className="h-2.5 w-2.5" />
                Фотореализм
              </button>
            )}
          </div>
        )}

        {/* TAB 1: LUMINAIRES */}
        {activeTab === 'luminaires' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  <LampCeiling className="h-3.5 w-3.5 text-teal-400" />
                  Тип светильников
                </span>
                <span className="font-mono text-[10px] text-amber-300">
                  {settings.colorTempK}K / {Math.round(Math.min(1, settings.lightIntensity) * 100)}%
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {LUMINAIRE_PRESETS.map((preset) => {
                  const active = settings.luminaireType === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onChange({ luminaireType: preset.id })}
                      className={`rounded-xl border px-2.5 py-2 text-left transition-all ${
                        active
                          ? 'border-teal-500 bg-teal-500/15 text-white shadow-sm'
                          : 'border-slate-800 bg-slate-800/50 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold">{preset.name}</span>
                        {active && <Check className="h-3 w-3 shrink-0 text-teal-400" />}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[9px] leading-tight text-slate-400">
                        {preset.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  Яркость светильников
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-300">
                  {Math.round(Math.min(1, settings.lightIntensity) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={Math.min(1, settings.lightIntensity)}
                onChange={(e) => onChange({ lightIntensity: parseFloat(e.target.value) })}
                className="mt-1.5 w-full cursor-pointer accent-teal-400"
              />
            </div>

            <div className="border-t border-slate-800 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <Thermometer className="h-3.5 w-3.5 text-orange-400" />
                  Температура света
                </span>
                <span className="flex items-center gap-1.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  <span
                    className="inline-block h-2 w-2 rounded-full border border-white/40"
                    style={{ backgroundColor: kelvinPreviewHex }}
                  />
                  {settings.colorTempK} K
                </span>
              </div>

              <div
                className="mt-1.5 mb-1 h-1.5 w-full rounded-full opacity-90"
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
                value={settings.colorTempK}
                onChange={(e) => onChange({ colorTempK: parseInt(e.target.value, 10) })}
                className="w-full cursor-pointer accent-amber-400"
              />
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="truncate text-[9px] text-slate-400">
                  {getKelvinBadge(settings.colorTempK)}
                </span>
                <div className="grid grid-cols-4 gap-1 shrink-0">
                  {KELVIN_QUICK_PRESETS.map((p) => (
                    <button
                      key={p.k}
                      type="button"
                      onClick={() => onChange({ colorTempK: p.k })}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition-colors ${
                        Math.abs(settings.colorTempK - p.k) <= 100
                          ? 'border-amber-400/70 bg-amber-500/20 font-bold text-amber-200'
                          : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2.5 items-center">
              <div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">Экспозиция</span>
                  <span className="font-mono text-teal-300">
                    {Math.min(1.15, settings.exposure).toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.65"
                  max="1.15"
                  step="0.02"
                  value={Math.min(1.15, settings.exposure)}
                  onChange={(e) => onChange({ exposure: parseFloat(e.target.value) })}
                  className="mt-1 w-full cursor-pointer accent-teal-400"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[10px] text-slate-200 hover:border-slate-700">
                <span>Плафоны 3D</span>
                <input
                  type="checkbox"
                  checked={settings.showCeilingFixtures}
                  onChange={(e) => onChange({ showCeilingFixtures: e.target.checked })}
                  className="h-3.5 w-3.5 cursor-pointer rounded accent-teal-500"
                />
              </label>
            </div>
          </div>
        )}

        {/* TAB 2: BACKLIGHT (Подсветка) */}
        {activeTab === 'backlight' && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs font-semibold text-white hover:border-slate-700">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span>Подсветка мебели (LED)</span>
              </div>
              <input
                type="checkbox"
                checked={settings.backlightEnabled}
                onChange={(e) => onChange({ backlightEnabled: e.target.checked })}
                className="h-4 w-4 cursor-pointer rounded accent-teal-500"
              />
            </label>

            <div className="rounded-xl border border-slate-800 bg-slate-800/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-300">
                  Установлена в модулях: <strong className="text-teal-300">{backlightCount}</strong>
                </span>
                <span className="text-slate-500">Общие настройки для всей сцены</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {selectedModule && onToggleSelectedBacklight && (
                  <button
                    type="button"
                    onClick={onToggleSelectedBacklight}
                    className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                      selectedModule.hasBacklight
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {selectedModule.hasBacklight ? 'Убрать у выбранного' : '+ Выбранному модулю'}
                  </button>
                )}
                {onSetWallBacklights && (
                  <>
                    <button
                      type="button"
                      onClick={() => onSetWallBacklights(true)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-200 hover:border-teal-500/60 hover:text-white"
                    >
                      Вкл. на верхних
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetWallBacklights(false)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-400 hover:text-white"
                    >
                      Снять везде
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">Яркость подсветки</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-300">
                  {Math.round(Math.min(1, settings.backlightIntensity) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                disabled={!settings.backlightEnabled}
                value={Math.min(1, settings.backlightIntensity)}
                onChange={(e) => onChange({ backlightIntensity: parseFloat(e.target.value) })}
                className="mt-1.5 w-full cursor-pointer accent-teal-400 disabled:opacity-40"
              />
            </div>

            <div className="border-t border-slate-800 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">Цвет ленты (Кельвины)</span>
                <span className="flex items-center gap-1.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  <span
                    className="inline-block h-2 w-2 rounded-full border border-white/40"
                    style={{ backgroundColor: backlightPreviewHex }}
                  />
                  {settings.backlightColorTempK} K
                </span>
              </div>

              <div
                className="mt-1.5 mb-1 h-1.5 w-full rounded-full opacity-90"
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
                disabled={!settings.backlightEnabled}
                value={settings.backlightColorTempK}
                onChange={(e) => onChange({ backlightColorTempK: parseInt(e.target.value, 10) })}
                className="w-full cursor-pointer accent-amber-400 disabled:opacity-40"
              />
              <div className="mt-1 grid grid-cols-4 gap-1">
                {KELVIN_QUICK_PRESETS.map((p) => (
                  <button
                    key={p.k}
                    type="button"
                    disabled={!settings.backlightEnabled}
                    onClick={() => onChange({ backlightColorTempK: p.k })}
                    className={`rounded border py-0.5 font-mono text-[9px] transition-colors disabled:opacity-40 ${
                      Math.abs(settings.backlightColorTempK - p.k) <= 100
                        ? 'border-amber-400/70 bg-amber-500/20 font-bold text-amber-200'
                        : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Density & Voltage Selectors */}
            <div className="grid grid-cols-1 gap-2 border-t border-slate-800 pt-2.5">
              <div>
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="font-semibold text-slate-200">Плотность ленты (диодов/м)</span>
                  <span className="font-mono text-teal-300">
                    {LED_DENSITY_OPTIONS.find((d) => d.value === activeDensity)?.pitchMm}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {LED_DENSITY_OPTIONS.map((opt) => {
                    const selected = activeDensity === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={!settings.backlightEnabled}
                        onClick={() => onChange({ backlightDensity: opt.value })}
                        className={`rounded-lg border px-1.5 py-1 text-center transition-colors disabled:opacity-40 ${
                          selected
                            ? 'border-teal-500 bg-teal-500/20 text-white font-semibold'
                            : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                        }`}
                      >
                        <div className="text-[10px] leading-tight">{opt.label}</div>
                        <div className="text-[8px] text-slate-400">{Math.round(opt.fluxMult * 100)}% отд.</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="font-semibold text-slate-200">Питание ленты</span>
                  <span className="text-[9px] text-slate-400">
                    {LED_VOLTAGE_OPTIONS.find((v) => v.value === activeVoltage)?.dropNote}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {LED_VOLTAGE_OPTIONS.map((vOpt) => {
                    const selected = activeVoltage === vOpt.value;
                    return (
                      <button
                        key={vOpt.value}
                        type="button"
                        disabled={!settings.backlightEnabled}
                        onClick={() => onChange({ backlightVoltage: vOpt.value })}
                        className={`rounded-lg border px-2 py-1 text-left transition-colors disabled:opacity-40 ${
                          selected
                            ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                            : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-semibold">
                          <span>{vOpt.label}</span>
                          <span className="font-mono text-[9px]">
                            {vOpt.value === 24 ? '100%' : '82%'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Visual Strip Comparison (Density & 12V / 24V) */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-200">
                  Визуальное сравнение свечения ({settings.backlightColorTempK}K)
                </span>
                <span className="font-mono text-[9px] text-teal-300">
                  поток ×{getLedFluxMultiplier(activeDensity, activeVoltage).toFixed(2)}
                </span>
              </div>

              {/* Active Profile Live Bar */}
              <div className="rounded-lg border border-teal-500/40 bg-slate-900/90 p-1.5 space-y-1">
                <div className="flex items-center justify-between text-[9px]">
                  <span className="font-semibold text-teal-200">
                    Выбрано: {activeDensity === 240 ? '240 COB' : `${activeDensity} д/м`} · {activeVoltage} В
                  </span>
                  <span className="font-mono text-slate-400">
                    {Math.round(Math.min(1, settings.backlightIntensity) * 100)}%
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded border border-slate-700 bg-slate-950 p-[2px]">
                  <div
                    className="h-full w-full rounded-[2px] transition-all"
                    style={{
                      opacity: settings.backlightEnabled
                        ? Math.max(0.18, Math.min(1, 0.25 + Math.min(1, settings.backlightIntensity) * 0.7))
                        : 0.12,
                      background: getLedBarBackground(
                        activeDensity,
                        activeVoltage,
                        backlightPreviewHex,
                        Math.min(1, settings.backlightIntensity) * getLedFluxMultiplier(activeDensity, activeVoltage),
                      ),
                      boxShadow: settings.backlightEnabled
                        ? `0 0 10px ${backlightPreviewHex}66`
                        : 'none',
                    }}
                  />
                </div>
              </div>

              {/* Reference Comparison Rows (click to apply) */}
              <div className="space-y-1.5">
                {LED_COMPARE_ROWS.map((row) => {
                  const isCurrent = activeDensity === row.density && activeVoltage === row.voltage;
                  const rowFlux = getLedFluxMultiplier(row.density, row.voltage);
                  return (
                    <button
                      key={`${row.density}_${row.voltage}`}
                      type="button"
                      disabled={!settings.backlightEnabled}
                      onClick={() =>
                        onChange({ backlightDensity: row.density, backlightVoltage: row.voltage })
                      }
                      className={`w-full rounded-lg border px-2 py-1.5 text-left transition-colors disabled:opacity-40 ${
                        isCurrent
                          ? 'border-amber-400/70 bg-amber-500/10'
                          : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[9px] mb-1">
                        <span className="font-semibold text-slate-200">{row.title}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[8px] text-slate-300">
                          {row.badge}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded border border-slate-800 bg-slate-950 p-[1.5px]">
                        <div
                          className="h-full w-full rounded-[1px]"
                          style={{
                            opacity: Math.max(0.25, Math.min(1, 0.35 + rowFlux * 0.55)),
                            background: getLedBarBackground(
                              row.density,
                              row.voltage,
                              backlightPreviewHex,
                              rowFlux,
                            ),
                          }}
                        />
                      </div>
                      <div className="mt-1 text-[8.5px] leading-tight text-slate-400">
                        {row.note}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Рассеивание / ширина засветки</span>
                <span className="font-mono text-[10px] text-teal-300">
                  {settings.backlightSpread.toFixed(2)} м
                </span>
              </div>
              <input
                type="range"
                min="0.5"
                max="2.2"
                step="0.05"
                disabled={!settings.backlightEnabled}
                value={settings.backlightSpread}
                onChange={(e) => onChange({ backlightSpread: parseFloat(e.target.value) })}
                className="mt-1 w-full cursor-pointer accent-teal-400 disabled:opacity-40"
              />
            </div>
          </div>
        )}

        {/* TAB 3: ENVIRONMENT (Окружение) */}
        {activeTab === 'environment' && (
          <div className="space-y-2.5">
            {/* Window Daylight */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-white">
                  <input
                    type="checkbox"
                    checked={settings.windowLightEnabled}
                    onChange={(e) => onChange({ windowLightEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 cursor-pointer rounded accent-teal-500"
                  />
                  <Wind className="h-3.5 w-3.5 text-sky-400" />
                  <span>Свет из окон ({windowCount})</span>
                </label>
                {windowCount === 0 && onQuickAddWindow && (
                  <button
                    type="button"
                    onClick={onQuickAddWindow}
                    className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/25"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    Окно
                  </button>
                )}
              </div>

              {windowCount === 0 ? (
                <p className="text-[10px] text-slate-400 leading-snug">
                  Добавьте окно (вкладка «Проёмы» или кнопка справа) — поток дневного света привяжется к его положению.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Сила из окна</span>
                      <span className="font-mono text-sky-300">
                        {Math.round(Math.min(1, settings.windowLightIntensity) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.02"
                      disabled={!settings.windowLightEnabled}
                      value={Math.min(1, settings.windowLightIntensity)}
                      onChange={(e) =>
                        onChange({ windowLightIntensity: parseFloat(e.target.value) })
                      }
                      className="mt-1 w-full cursor-pointer accent-sky-400 disabled:opacity-40"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Оттенок дня</span>
                      <span className="font-mono text-sky-300">{settings.windowLightTempK}K</span>
                    </div>
                    <input
                      type="range"
                      min="3500"
                      max="7500"
                      step="100"
                      disabled={!settings.windowLightEnabled}
                      value={settings.windowLightTempK}
                      onChange={(e) =>
                        onChange({ windowLightTempK: parseInt(e.target.value, 10) })
                      }
                      className="mt-1 w-full cursor-pointer accent-sky-400 disabled:opacity-40"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Sun Position & Intensity */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-white">
                  <Compass className="h-3.5 w-3.5 text-amber-400" />
                  Положение солнца
                </span>
                <span className="font-mono text-[10px] text-amber-300">
                  {settings.sunAzimuthDeg}° ({getSunDirectionLabel(settings.sunAzimuthDeg)})
                </span>
              </div>

              <input
                type="range"
                min="0"
                max="360"
                step="2"
                value={settings.sunAzimuthDeg}
                onChange={(e) => onChange({ sunAzimuthDeg: parseInt(e.target.value, 10) })}
                className="w-full cursor-pointer accent-amber-400"
              />

              <div className="grid grid-cols-4 gap-1">
                {[
                  { label: 'Спереди', deg: 0 },
                  { label: 'Справа', deg: 90 },
                  { label: 'Сзади', deg: 180 },
                  { label: 'Слева', deg: 270 },
                ].map((side) => (
                  <button
                    key={side.deg}
                    type="button"
                    onClick={() => onChange({ sunAzimuthDeg: side.deg })}
                    className={`rounded border py-0.5 text-[9px] font-medium transition-colors ${
                      Math.abs(settings.sunAzimuthDeg - side.deg) <= 15
                        ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                    }`}
                  >
                    {side.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                <div>
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>Высота солнца</span>
                    <span className="font-mono text-amber-300">{settings.sunElevationDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="85"
                    step="1"
                    value={settings.sunElevationDeg}
                    onChange={(e) => onChange({ sunElevationDeg: parseInt(e.target.value, 10) })}
                    className="mt-1 w-full cursor-pointer accent-amber-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>Яркость солнца</span>
                    <span className="font-mono text-amber-300">
                      {Math.round(Math.min(1, settings.sunIntensity) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={Math.min(1, settings.sunIntensity)}
                    onChange={(e) => onChange({ sunIntensity: parseFloat(e.target.value) })}
                    className="mt-1 w-full cursor-pointer accent-amber-400"
                  />
                </div>
              </div>
            </div>

            {/* Shadows, Reflections, Anti-Aliasing */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2.5 items-center">
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[10px] text-slate-200 hover:border-slate-700">
                  <span>Тени 3D</span>
                  <input
                    type="checkbox"
                    checked={settings.shadowsEnabled}
                    onChange={(e) => onChange({ shadowsEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 cursor-pointer rounded accent-teal-500"
                  />
                </label>

                <div>
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>Мягкость теней</span>
                    <span className="font-mono text-teal-300">
                      {settings.shadowSoftness.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="2.2"
                    step="0.1"
                    disabled={!settings.shadowsEnabled}
                    value={Math.min(2.2, Math.max(0.5, settings.shadowSoftness))}
                    onChange={(e) => onChange({ shadowSoftness: parseFloat(e.target.value) })}
                    className="mt-1 w-full cursor-pointer accent-teal-400 disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-center pt-0.5">
                <div>
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>Отражения (IBL)</span>
                    <span className="font-mono text-teal-300">
                      {Math.round(Math.min(1, settings.envIntensity) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={Math.min(1, settings.envIntensity)}
                    onChange={(e) => onChange({ envIntensity: parseFloat(e.target.value) })}
                    className="mt-1 w-full cursor-pointer accent-teal-400"
                  />
                </div>

                <div>
                  <div className="text-[10px] text-slate-300 mb-1">Сглаживание</div>
                  <div className="grid grid-cols-3 gap-1">
                    {([1, 1.5, 2] as Array<1 | 1.5 | 2>).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => onChange({ antialiasScale: sc })}
                        className={`rounded border py-1 font-mono text-[9px] font-semibold transition-colors ${
                          settings.antialiasScale === sc
                            ? 'border-teal-500 bg-teal-500/20 text-teal-200'
                            : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white'
                        }`}
                      >
                        {sc}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {onToggleAdvancedSurfaceMode && (
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[10px] text-slate-200 hover:border-slate-700">
                <div>
                  <div className="font-semibold text-white">Расширенный режим текстур</div>
                  <div className="text-[9px] text-slate-400">
                    Слайдеры рельефа/матовости и массовое назначение пресетов
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={advancedSurfaceMode}
                  onChange={onToggleAdvancedSurfaceMode}
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded accent-teal-500"
                />
              </label>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
