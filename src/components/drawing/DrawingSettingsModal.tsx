import React, { useEffect, useState } from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import { DrawingLineSettings } from '../../types/furniture';
import {
  DEFAULT_DRAWING_LINE_SETTINGS,
  GOST_LINE_TYPES,
  GostLineTypeDef,
} from '../../utils/drawingDefaults';
import { MathNumberInput } from '../MathNumberInput';

interface DrawingSettingsModalProps {
  open: boolean;
  initialSubPanel?: 'none' | 'text' | 'dims';
  settings: DrawingLineSettings;
  onChange: (next: DrawingLineSettings) => void;
  onClose: () => void;
}

const LinePreviewSvg: React.FC<{ def: GostLineTypeDef; color: string }> = ({ def, color }) => {
  const sw =
    def.strokeWidthKind === 'main'
      ? 2.2
      : def.strokeWidthKind === 'thick'
        ? 2.0
        : def.strokeWidthKind === 'custom'
          ? 2.8
          : 1.1;

  if (def.wavy) {
    return (
      <svg viewBox="0 0 72 14" className="h-3.5 w-16 shrink-0">
        <path
          d="M 2 7 Q 8 2 14 7 T 26 7 T 38 7 T 50 7 T 62 7 T 70 7"
          fill="none"
          stroke={color}
          strokeWidth={1.1}
        />
      </svg>
    );
  }
  if (def.zigzag) {
    return (
      <svg viewBox="0 0 72 14" className="h-3.5 w-16 shrink-0">
        <polyline
          points="2,7 28,7 32,2 37,12 41,7 70,7"
          fill="none"
          stroke={color}
          strokeWidth={1.1}
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 72 14" className="h-3.5 w-16 shrink-0">
      <line
        x1={2}
        y1={7}
        x2={70}
        y2={7}
        stroke={color}
        strokeWidth={sw}
        strokeDasharray={def.dashArray ? def.dashArray.replace(/([\d.]+)/g, (m) => `${Number(m) * 2.8}`) : undefined}
      />
    </svg>
  );
};

export const DrawingSettingsModal: React.FC<DrawingSettingsModalProps> = ({
  open,
  initialSubPanel = 'none',
  settings,
  onChange,
  onClose,
}) => {
  const [subPanel, setSubPanel] = useState<'none' | 'text' | 'dims'>(initialSubPanel);

  useEffect(() => {
    if (open) {
      setSubPanel(initialSubPanel);
    }
  }, [open, initialSubPanel]);

  if (!open) return null;

  const activeDef =
    GOST_LINE_TYPES.find((t) => t.id === settings.activeLineType) ?? GOST_LINE_TYPES[0];
  const activeColor = settings.lineColors[activeDef.id] ?? activeDef.defaultColor;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/45 p-4">
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white text-xs shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <Sliders className="h-4 w-4 text-blue-600" />
            <span>Настройки линий, текста и размеров чертежа</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-4">
          {/* Толщина рисования линий (exact layout per screenshot 1) */}
          <fieldset className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <legend className="px-1.5 text-[11px] font-bold text-slate-700">
              Толщина рисования линий
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <span className="text-slate-700">Тонкой линии</span>
                <div className="flex items-center gap-1">
                  <select
                    value={settings.thinLinePx}
                    onChange={(e) =>
                      onChange({ ...settings, thinLinePx: Number(e.target.value) })
                    }
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono-num text-xs"
                  >
                    <option value={0.5}>0.5</option>
                    <option value={1}>1</option>
                    <option value={1.5}>1.5</option>
                    <option value={2}>2</option>
                  </select>
                  <span className="text-[11px] text-slate-500">пикс.</span>
                </div>
              </label>

              <label className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <span className="text-slate-700">Основной линии</span>
                <div className="flex items-center gap-1">
                  <select
                    value={settings.mainLinePx}
                    onChange={(e) =>
                      onChange({ ...settings, mainLinePx: Number(e.target.value) })
                    }
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono-num text-xs"
                  >
                    <option value={1}>1</option>
                    <option value={1.5}>1.5</option>
                    <option value={2}>2</option>
                    <option value={2.5}>2.5</option>
                    <option value={3}>3</option>
                  </select>
                  <span className="text-[11px] text-slate-500">пикс.</span>
                </div>
              </label>

              <label className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <span className="text-slate-700">Заданной толщины</span>
                <div className="flex items-center gap-1">
                  <select
                    value={settings.customLineMm}
                    onChange={(e) =>
                      onChange({ ...settings, customLineMm: Number(e.target.value) })
                    }
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono-num text-xs"
                  >
                    <option value={0.5}>0,5</option>
                    <option value={1}>1,0</option>
                    <option value={1.5}>1,5</option>
                    <option value={2}>2,0</option>
                    <option value={2.5}>2,5</option>
                  </select>
                  <span className="text-[11px] text-slate-500">мм</span>
                </div>
              </label>
            </div>
          </fieldset>

          {/* Тип линии (all 10 GOST line types per screenshot 2) */}
          <fieldset className="rounded-lg border border-slate-200 bg-white p-3">
            <legend className="px-1.5 text-[11px] font-bold text-slate-700">Тип линии</legend>
            <div className="max-h-56 overflow-y-auto rounded border border-slate-200 divide-y divide-slate-100">
              {GOST_LINE_TYPES.map((lt) => {
                const selected = settings.activeLineType === lt.id;
                const col = settings.lineColors[lt.id] ?? lt.defaultColor;
                return (
                  <button
                    key={lt.id}
                    type="button"
                    onClick={() => onChange({ ...settings, activeLineType: lt.id })}
                    className={`flex w-full items-center gap-3 px-2.5 py-1.5 text-left transition-colors ${
                      selected
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`rounded px-1 py-0.5 ${
                        selected ? 'bg-white' : 'bg-transparent'
                      }`}
                    >
                      <LinePreviewSvg def={lt} color={col} />
                    </span>
                    <span className="font-medium">{lt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubPanel((p) => (p === 'text' ? 'none' : 'text'))}
                  className={`rounded border px-3 py-1 font-medium ${
                    subPanel === 'text'
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Параметры текста
                </button>
                <button
                  type="button"
                  onClick={() => setSubPanel((p) => (p === 'dims' ? 'none' : 'dims'))}
                  className={`rounded border px-3 py-1 font-medium ${
                    subPanel === 'dims'
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Параметры размеров
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2.5 py-1 hover:bg-slate-100">
                  <span>Выбрать цвет</span>
                  <input
                    type="color"
                    value={activeColor}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        lineColors: {
                          ...settings.lineColors,
                          [activeDef.id]: e.target.value,
                        },
                      })
                    }
                    className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2.5 py-1 hover:bg-slate-100">
                  <span>Цвет неактивного вида</span>
                  <input
                    type="color"
                    value={settings.inactiveViewColor}
                    onChange={(e) =>
                      onChange({ ...settings, inactiveViewColor: e.target.value })
                    }
                    className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </div>
            </div>
          </fieldset>

          {/* Sub-panel: Параметры текста */}
          {subPanel === 'text' && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-3 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Шрифт размеров (мм):</span>
                <MathNumberInput
                  step={0.1}
                  precision={2}
                  min={1.6}
                  max={5.0}
                  value={settings.textFontSizeMm}
                  onCommit={(val) =>
                    onChange({
                      ...settings,
                      textFontSizeMm: val,
                    })
                  }
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num focus:border-blue-500 focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Шрифт выносок полок (мм):</span>
                <MathNumberInput
                  step={0.1}
                  precision={2}
                  min={2.0}
                  max={8.0}
                  value={settings.calloutFontSizeMm ?? 4.3}
                  onCommit={(val) =>
                    onChange({
                      ...settings,
                      calloutFontSizeMm: val,
                    })
                  }
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num focus:border-blue-500 focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Коэфф. увеличения при отдалении:</span>
                <MathNumberInput
                  step={0.05}
                  precision={2}
                  min={0}
                  max={1.5}
                  value={settings.calloutZoomCoeff ?? 0.35}
                  onCommit={(val) =>
                    onChange({
                      ...settings,
                      calloutZoomCoeff: val,
                    })
                  }
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num focus:border-blue-500 focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Шрифт спецификации (мм):</span>
                <MathNumberInput
                  step={0.1}
                  precision={2}
                  min={2.0}
                  max={5.5}
                  value={settings.specFontSizeMm ?? 3.0}
                  onCommit={(val) =>
                    onChange({
                      ...settings,
                      specFontSizeMm: val,
                    })
                  }
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num focus:border-blue-500 focus:outline-none"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={settings.textItalic}
                  onChange={(e) => onChange({ ...settings, textItalic: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span className="font-medium text-slate-700">Курсив по ГОСТ 2.304</span>
              </label>
            </div>
          )}

          {/* Sub-panel: Параметры размеров */}
          {subPanel === 'dims' && (
            <div className="flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Окончания размеров (3D и 2D):</span>
                <div className="flex items-center rounded-md border border-slate-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => onChange({ ...settings, dimEndStyle: 'arrow' })}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      (settings.dimEndStyle ?? 'arrow') === 'arrow'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Стрелки (ГОСТ)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ ...settings, dimEndStyle: 'tick' })}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      settings.dimEndStyle === 'tick'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Засечки (45°)
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">
                    {settings.dimEndStyle === 'tick' ? 'Размер засечки (мм):' : 'Длина стрелки (мм):'}
                  </span>
                  <MathNumberInput
                    step={0.2}
                    precision={2}
                    min={1.2}
                    max={4.5}
                    value={settings.arrowLenMm}
                    onCommit={(val) =>
                      onChange({
                        ...settings,
                        arrowLenMm: val,
                      })
                    }
                    className="w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">Цвет размерных линий:</span>
                  <input
                    type="color"
                    value={settings.dimColor}
                    onChange={(e) => onChange({ ...settings, dimColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Interaction / Radial Menu Toggle */}
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div>
              <div className="font-semibold text-slate-800">
                Круговое меню команд по правой кнопке мыши (или Q)
              </div>
              <div className="text-[11px] text-slate-500">
                Быстрый выбор размеров, выносок и «Вписать в лист» без нажатия кнопок на панели
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.useRadialMenu}
              onChange={(e) => onChange({ ...settings, useRadialMenu: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_DRAWING_LINE_SETTINGS)}
            className="flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Сбросить по умолчанию</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            Применить
          </button>
        </div>
      </div>
    </div>
  );
};
