import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  Layers,
  MessageSquarePlus,
  Move,
  RotateCcw,
  Sliders,
  Stamp,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  AxonDisplayMode,
  CustomDimension,
  DrawingCallout,
  DrawingConfig,
  DrawingDimension,
  DrawingDocType,
  SavedSection,
  SectionConfig,
  SheetNodeState,
} from '../../types/furniture';
import { ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import { MathNumberInput } from '../MathNumberInput';
import {
  AXON_MODES,
  DOC_TABS,
  DrawingViewKey,
  VIEW_LABELS,
} from './drawingSheetTypes';

interface DrawingRightPanelProps {
  rightTab: 'sheet' | 'annotations' | 'stamp' | 'library';
  onChangeRightTab: (tab: 'sheet' | 'annotations' | 'stamp' | 'library') => void;
  docType: DrawingDocType;
  onChangeDocType: (docType: DrawingDocType) => void;
  config: DrawingConfig;
  updateConfig: (next: DrawingConfig) => void;
  scaleLabel: string;
  axonMode: AxonDisplayMode;
  syncAxonDisplayMode: (mode: AxonDisplayMode) => void;
  handleResetViewPositions: () => void;
  toggleView: (view: DrawingViewKey) => void;
  hasAssemblyOffsets: boolean;
  assemblyModuleId: string;
  onSelectAssemblyModuleId: (id: string) => void;
  activeSheetKey: string;
  activeNodeState: SheetNodeState;
  getNodeStateForSheet: (sheetKey: string) => SheetNodeState;
  onUpdateSheetNodeState: (sheetKey: string, next: SheetNodeState) => void;
  isPickingNodeFocus: boolean;
  onTogglePickingNodeFocus: () => void;
  activeSection: SectionConfig;
  savedSections: SavedSection[];
  selectedSectionId: string | null;
  onSelectSectionId: (id: string | null) => void;
  onDeleteSavedSection: (id: string) => void;
  currentDocDims: DrawingDimension[];
  onDeleteDrawingDimension: (id: string) => void;
  currentDocCallouts: DrawingCallout[];
  selectedCalloutId?: string | null;
  onSelectCalloutId?: (id: string | null) => void;
  onUpdateDrawingCallout?: (id: string, patch: Partial<DrawingCallout>) => void;
  onDeleteDrawingCallout: (id: string) => void;
  customDimensions: CustomDimension[];
  onDeleteCustomDimension: (id: string) => void;
  deletedSheetKeys: string[];
  onToggleDeleteSheet: (sheetKey: string) => void;
  onRestoreDeletedSheets: () => void;
  moduleSpecs: ModuleAssemblySpec[];
}

const ALL_AGREEMENT_VIEWS: DrawingViewKey[] = ['top', 'front', 'right', 'iso'];

export const DrawingRightPanel: React.FC<DrawingRightPanelProps> = ({
  rightTab,
  onChangeRightTab,
  docType,
  onChangeDocType,
  config,
  updateConfig,
  scaleLabel,
  axonMode,
  syncAxonDisplayMode,
  handleResetViewPositions,
  toggleView,
  hasAssemblyOffsets,
  assemblyModuleId,
  onSelectAssemblyModuleId,
  activeSheetKey,
  activeNodeState,
  getNodeStateForSheet,
  onUpdateSheetNodeState,
  isPickingNodeFocus,
  onTogglePickingNodeFocus,
  activeSection,
  savedSections,
  selectedSectionId,
  onSelectSectionId,
  onDeleteSavedSection,
  currentDocDims,
  onDeleteDrawingDimension,
  currentDocCallouts,
  selectedCalloutId,
  onSelectCalloutId,
  onUpdateDrawingCallout,
  onDeleteDrawingCallout,
  customDimensions,
  onDeleteCustomDimension,
  deletedSheetKeys,
  onToggleDeleteSheet,
  onRestoreDeletedSheets,
  moduleSpecs,
}) => {
  const [openAccordions, setOpenAccordions] = useState<{
    dims: boolean;
    callouts: boolean;
    notes: boolean;
  }>({
    dims: false,
    callouts: false,
    notes: false,
  });

  const toggleAccordion = (key: 'dims' | 'callouts' | 'notes') => {
    setOpenAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const moveAgreementView = (view: DrawingViewKey, delta: -1 | 1) => {
    const idx = config.enabledViews.indexOf(view);
    if (idx === -1) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= config.enabledViews.length) return;
    const next = [...config.enabledViews];
    const tmp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = tmp;
    updateConfig({
      ...config,
      enabledViews: next,
      viewOffsets: {
        ...config.viewOffsets,
        [next[idx]]: { dx: 0, dy: 0 },
        [next[targetIdx]]: { dx: 0, dy: 0 },
      },
    });
  };

  const orderedAgreementViews: DrawingViewKey[] = [
    ...config.enabledViews,
    ...ALL_AGREEMENT_VIEWS.filter((v) => !config.enabledViews.includes(v)),
  ];

  const visibleCustomDims = docType === 'agreement' ? customDimensions : [];
  const totalDimsCount = currentDocDims.length + visibleCustomDims.length;

  return (
    <aside className="cad-scroll flex w-80 shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white text-xs print:hidden">
      {/* Option A: 4 compact top tabs («Лист» | «Аннотации» | «Штамп» | «Листы») */}
      <div className="grid shrink-0 grid-cols-4 gap-1 border-b border-slate-200 bg-slate-50 p-1.5">
        <button
          type="button"
          onClick={() => onChangeRightTab('sheet')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            rightTab === 'sheet'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Sliders className="h-3.5 w-3.5" />
          <span>Лист</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeRightTab('annotations')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            rightTab === 'annotations'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
          <span>Аннотации</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeRightTab('stamp')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            rightTab === 'stamp'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Stamp className="h-3.5 w-3.5" />
          <span>Штамп</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeRightTab('library')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            rightTab === 'library'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Листы</span>
        </button>
      </div>

      {/* TAB 1: «Лист» — только геометрия и компоновка */}
      {rightTab === 'sheet' && (
        <div className="cad-scroll flex flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
          <div>
            <div className="mb-1.5 font-semibold text-slate-800">
              Формат и масштаб ({DOC_TABS.find((t) => t.id === docType)?.label})
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={config.paperFormat}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    paperFormat: e.target.value as 'A4' | 'A3',
                    viewOffsets: {
                      top: { dx: 0, dy: 0 },
                      front: { dx: 0, dy: 0 },
                      right: { dx: 0, dy: 0 },
                      iso: { dx: 0, dy: 0 },
                    },
                  })
                }
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
              >
                <option value="A4">Формат A4</option>
                <option value="A3">Формат A3</option>
              </select>
              <select
                value={config.orientation}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    orientation: e.target.value as 'landscape' | 'portrait',
                    viewOffsets: {
                      top: { dx: 0, dy: 0 },
                      front: { dx: 0, dy: 0 },
                      right: { dx: 0, dy: 0 },
                      iso: { dx: 0, dy: 0 },
                    },
                  })
                }
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
              >
                <option value="landscape">Альбомная</option>
                <option value="portrait">Книжная</option>
              </select>
            </div>
            {docType === 'agreement' && (
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">Масштаб видов:</span>
                <select
                  value={config.scaleMode}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      scaleMode: e.target.value as DrawingConfig['scaleMode'],
                    })
                  }
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num text-xs"
                >
                  <option value="auto">Авто ({scaleLabel})</option>
                  <option value="1:10">1:10</option>
                  <option value="1:20">1:20</option>
                  <option value="1:25">1:25</option>
                  <option value="1:50">1:50</option>
                </select>
              </div>
            )}
          </div>

          {docType === 'specification' ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
              Таблицы спецификации и раскроя автоматически масштабируются под выбранный формат листа. Настройки текста и рамки штампа находятся во вкладке{' '}
              <button
                type="button"
                onClick={() => onChangeRightTab('stamp')}
                className="font-semibold text-blue-600 hover:underline"
              >
                «Штамп»
              </button>
              .
            </div>
          ) : (
            <>
              {/* Выбор и порядок видов */}
              <div className="border-t border-slate-100 pt-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Выбор и порядок видов</span>
                  <button
                    type="button"
                    onClick={handleResetViewPositions}
                    className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Сброс поз.</span>
                  </button>
                </div>
                {docType === 'agreement' ? (
                  <div className="flex flex-col gap-1">
                    {orderedAgreementViews.map((v) => {
                      const enabledIdx = config.enabledViews.indexOf(v);
                      const isEnabled = enabledIdx !== -1;
                      return (
                        <div
                          key={v}
                          className={`flex items-center justify-between gap-1 rounded border px-2 py-1 ${
                            isEnabled
                              ? 'border-slate-200 bg-white text-slate-800'
                              : 'border-slate-100 bg-slate-50 text-slate-400'
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              onChange={() => toggleView(v)}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span className="truncate">{VIEW_LABELS[v]}</span>
                          </label>
                          {isEnabled && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={enabledIdx === 0}
                                onClick={() => moveAgreementView(v, -1)}
                                title="Выше в сетке видов"
                                className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={enabledIdx === config.enabledViews.length - 1}
                                onClick={() => moveAgreementView(v, 1)}
                                title="Ниже в сетке видов"
                                className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label className="flex cursor-pointer items-center gap-2 rounded border border-slate-200 bg-white px-2 py-1">
                      <input
                        type="checkbox"
                        checked={config.enabledViews.includes('iso')}
                        onChange={() => toggleView('iso')}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Аксонометрия корпуса</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 rounded border border-slate-200 bg-white px-2 py-1">
                      <input
                        type="checkbox"
                        checked={config.enabledViews.includes('front')}
                        onChange={() => toggleView('front')}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Аксонометрия фасадов (если есть)</span>
                    </label>
                    {hasAssemblyOffsets && (
                      <div className="mt-1 text-[10px] text-emerald-700">
                        Позиции видов скорректированы вручную
                      </div>
                    )}
                  </div>
                )}
                <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                  <Move className="h-3 w-3 shrink-0" />
                  <span>
                    {docType === 'agreement'
                      ? 'Перетащите вид на другой слот для обмена'
                      : 'Перетаскивайте любой вид напрямую мышкой'}
                  </span>
                </p>
              </div>

              {/* Позиция мини-таблицы (Согласование) */}
              {docType === 'agreement' && (
                <div className="border-t border-slate-100 pt-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-800">Позиция мини-таблицы</span>
                    <select
                      value={config.specPosition}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          specPosition: e.target.value as DrawingConfig['specPosition'],
                        })
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                    >
                      <option value="hidden">Скрыть (чистый лист)</option>
                      <option value="right">Справа колонкой</option>
                      <option value="bottom">Снизу таблицей</option>
                    </select>
                  </label>
                </div>
              )}

              {/* Стиль аксонометрии */}
              <div className="border-t border-slate-100 pt-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Стиль аксонометрии</span>
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                    На все листы
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  {AXON_MODES.map((m) => (
                    <label
                      key={m.id}
                      className={`flex cursor-pointer items-center gap-2 rounded border px-2 py-1 text-[11px] transition-colors ${
                        axonMode === m.id
                          ? 'border-blue-300 bg-blue-50 font-semibold text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="axon-display-mode"
                        checked={axonMode === m.id}
                        onChange={() => syncAxonDisplayMode(m.id)}
                        className="text-blue-600"
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Узел А (подробные настройки показываются только если включён) */}
              <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Узел разреза А (лист)</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSheetNodeState(activeSheetKey, {
                        ...activeNodeState,
                        enabled: !activeNodeState.enabled,
                      })
                    }
                    className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                      activeNodeState.enabled
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {activeNodeState.enabled ? (
                      <>
                        <Eye className="h-3 w-3" />
                        <span>Вкл</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3 w-3" />
                        <span>Выкл</span>
                      </>
                    )}
                  </button>
                </div>

                {activeNodeState.enabled && (
                  <div className="flex flex-col gap-2 rounded-lg border border-sky-200 bg-sky-50/60 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-700">Диаметр узла:</span>
                      <div className="flex items-center gap-1">
                        <MathNumberInput
                          min={60}
                          max={800}
                          step={10}
                          value={activeNodeState.diameterMm}
                          onCommit={(val) =>
                            onUpdateSheetNodeState(activeSheetKey, {
                              ...activeNodeState,
                              diameterMm: val,
                            })
                          }
                          advanceOnEnter={false}
                          className="w-16 rounded border border-sky-200 bg-white px-1.5 py-0.5 font-mono-num text-xs focus:border-blue-500 focus:outline-none"
                        />
                        <span className="text-[10px] text-slate-500">мм</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={600}
                      step={10}
                      value={Math.min(600, Math.max(60, activeNodeState.diameterMm))}
                      onChange={(e) =>
                        onUpdateSheetNodeState(activeSheetKey, {
                          ...activeNodeState,
                          diameterMm: Number(e.target.value),
                        })
                      }
                      className="w-full accent-sky-600"
                    />

                    {docType === 'assembly' && assemblyModuleId !== '__overview__' && (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-600">Масштаб узла А:</span>
                          <select
                            value={config.detailScaleMode}
                            onChange={(e) =>
                              updateConfig({
                                ...config,
                                detailScaleMode: e.target.value as DrawingConfig['detailScaleMode'],
                              })
                            }
                            className="rounded border border-sky-200 bg-white px-2 py-0.5 font-mono-num text-[11px]"
                          >
                            <option value="auto">Авто</option>
                            <option value="2:1">2:1</option>
                            <option value="5:1">5:1</option>
                            <option value="10:1">10:1</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={onTogglePickingNodeFocus}
                          className={`flex items-center justify-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                            isPickingNodeFocus
                              ? 'bg-orange-600 text-white'
                              : 'border border-sky-300 bg-white text-sky-800 hover:bg-sky-100'
                          }`}
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                          <span>
                            {isPickingNodeFocus
                              ? 'Кликните точку на модуле...'
                              : 'Привязать узел к точке модуля'}
                          </span>
                        </button>
                      </>
                    )}

                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>Перетащите круг А мышкой</span>
                      {(activeNodeState.insetPos || activeNodeState.focusLocal) && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSheetNodeState(activeSheetKey, {
                              ...activeNodeState,
                              insetPos: undefined,
                              focusLocal: undefined,
                            })
                          }
                          className="text-blue-600 hover:underline"
                        >
                          Сброс поз.
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: «Аннотации» — видимость, 3D-разрез, отступ выносок и сворачиваемые списки */}
      {rightTab === 'annotations' && (
        <div className="cad-scroll flex flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
          {/* Видимость размеров и позиций */}
          <div className="flex flex-col gap-1.5">
            <div className="font-semibold text-slate-800">Видимость размеров и позиций</div>
            {docType === 'agreement' &&
              (
                [
                  ['showOverallDims', 'Габаритные цепи стен'],
                  ['showModuleDims', 'Размеры модулей'],
                  ['showCustomDims', '3D-размеры со сцены'],
                  ['showPositionNumbers', 'Номера позиций'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config[key]}
                    onChange={(e) => updateConfig({ ...config, [key]: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>{label}</span>
                </label>
              ))}

            {docType === 'assembly' && (
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showPositionNumbers}
                  onChange={(e) =>
                    updateConfig({ ...config, showPositionNumbers: e.target.checked })
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Автовыноски позиций деталей</span>
              </label>
            )}

            {docType === 'specification' && (
              <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">
                На листе спецификации доступны заметки и ручные выноски/размеры.
              </div>
            )}
          </div>

          {/* Выбор 3D-разреза */}
          {docType !== 'specification' && (
            <div className="border-t border-slate-100 pt-3 flex flex-col gap-1.5">
              <div className="font-semibold text-slate-800">Выбор 3D-разреза</div>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="drawing-section"
                  checked={selectedSectionId === null}
                  onChange={() => onSelectSectionId(null)}
                  className="text-sky-600"
                />
                <span>Без 3D-сечения сцены</span>
              </label>
              {activeSection.enabled && (
                <label className="flex cursor-pointer items-center gap-2 rounded bg-sky-50 px-2 py-1 font-medium text-sky-900">
                  <input
                    type="radio"
                    name="drawing-section"
                    checked={selectedSectionId === '__active__'}
                    onChange={() => onSelectSectionId('__active__')}
                    className="text-sky-600"
                  />
                  <span>
                    Текущий 3D-разрез ({activeSection.mode === 'plane' ? 'Плоскость' : 'Местный'})
                  </span>
                </label>
              )}
              {savedSections.map((sec) => (
                <div
                  key={sec.id}
                  className="flex items-center justify-between gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1"
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="drawing-section"
                      checked={selectedSectionId === sec.id}
                      onChange={() => onSelectSectionId(sec.id)}
                      className="text-sky-600"
                    />
                    <span className="truncate font-medium text-slate-700">{sec.name}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onDeleteSavedSection(sec.id)}
                    className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Отступ выносок (Сборочные) */}
          {docType === 'assembly' && assemblyModuleId !== '__overview__' && (
            <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Отступ выносок</span>
                <span className="font-mono-num text-[11px] font-semibold text-blue-700">
                  {Math.round(config.calloutBoxPadMm ?? 11)} мм
                </span>
              </div>
              <input
                type="range"
                min={4}
                max={34}
                step={1}
                value={config.calloutBoxPadMm ?? 11}
                onChange={(e) =>
                  updateConfig({ ...config, calloutBoxPadMm: Number(e.target.value) })
                }
                className="w-full accent-blue-600"
              />
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(config.showCalloutBounds)}
                  onChange={(e) =>
                    updateConfig({ ...config, showCalloutBounds: e.target.checked })
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Показать контур прямоугольника выносок</span>
              </label>
            </div>
          )}

          {/* Компактные сворачиваемые аккордеоны со счётчиками */}
          <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
            {/* Аккордеон: Размеры (N) */}
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => toggleAccordion('dims')}
                className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-2 text-left font-semibold text-slate-800 hover:bg-slate-100"
              >
                <span className="flex items-center gap-1.5">
                  {openAccordions.dims ? (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  <span>Размеры</span>
                </span>
                <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-blue-800">
                  {totalDimsCount}
                </span>
              </button>
              {openAccordions.dims && (
                <div className="flex max-h-48 flex-col gap-1 overflow-y-auto border-t border-slate-100 p-2">
                  {totalDimsCount === 0 ? (
                    <span className="text-[11px] text-slate-400">Размеров на листе пока нет</span>
                  ) : (
                    <>
                      {currentDocDims.map((d, idx) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between rounded bg-blue-50 px-2 py-1 text-[11px]"
                        >
                          <span className="truncate">
                            #{idx + 1}{' '}
                            {d.kind === 'linear'
                              ? 'Линейный'
                              : d.kind === 'reverse'
                                ? `Наоборот (${d.points.length})`
                                : d.kind === 'chain'
                                  ? `Цепь (${d.points.length})`
                                  : d.kind === 'baseline'
                                    ? `От базы (${d.points.length})`
                                    : d.kind === 'radial'
                                      ? 'Радиус R'
                                      : 'Диаметр Ø'}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteDrawingDimension(d.id)}
                            className="ml-1 shrink-0 rounded px-1 text-red-600 hover:bg-red-100"
                            title="Удалить размер"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      {visibleCustomDims.map((d, idx) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between rounded bg-orange-50 px-2 py-1 font-mono-num text-[11px]"
                        >
                          <span className="truncate">
                            3D #{idx + 1}:{' '}
                            {Math.round(
                              Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z),
                            )}{' '}
                            мм
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteCustomDimension(d.id)}
                            className="ml-1 shrink-0 rounded px-1 text-red-600 hover:bg-red-100"
                            title="Удалить 3D-размер"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Аккордеон: Выноски (N) */}
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => toggleAccordion('callouts')}
                className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-2 text-left font-semibold text-slate-800 hover:bg-slate-100"
              >
                <span className="flex items-center gap-1.5">
                  {openAccordions.callouts ? (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  <span>Выноски</span>
                </span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-emerald-800">
                  {currentDocCallouts.length}
                </span>
              </button>
              {openAccordions.callouts && (
                <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto border-t border-slate-100 p-2">
                  {currentDocCallouts.length === 0 ? (
                    <span className="text-[11px] text-slate-400">Выносок на листе пока нет</span>
                  ) : (
                    currentDocCallouts.map((c) => {
                      const isSelected = selectedCalloutId === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => onSelectCalloutId?.(c.id)}
                          className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] transition-colors ${
                            isSelected
                              ? 'border-orange-300 bg-orange-50'
                              : 'border-emerald-200 bg-emerald-50/70'
                          }`}
                        >
                          <input
                            type="text"
                            value={c.text}
                            onFocus={() => onSelectCalloutId?.(c.id)}
                            onChange={(e) =>
                              onUpdateDrawingCallout?.(c.id, {
                                text: e.target.value,
                                sourceKind: 'custom',
                              })
                            }
                            placeholder="Текст выноски..."
                            className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-800 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateDrawingCallout?.(c.id, {
                                isCircleBadge: !c.isCircleBadge,
                              });
                            }}
                            title="Позиция в кружке"
                            className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-bold ${
                              c.isCircleBadge
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white/80 text-slate-500 hover:bg-slate-200'
                            }`}
                          >
                            (○)
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateDrawingCallout?.(c.id, {
                                shelfDir: c.shelfDir === 'right' ? 'left' : 'right',
                              });
                            }}
                            title="Поменять сторону полки"
                            className="shrink-0 rounded bg-white/80 px-1 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200"
                          >
                            {c.shelfDir === 'right' ? '→' : '←'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteDrawingCallout(c.id);
                              if (isSelected) onSelectCalloutId?.(null);
                            }}
                            className="shrink-0 rounded px-1 text-red-600 hover:bg-red-100"
                            title="Удалить выноску"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Аккордеон: Заметки (N) */}
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => toggleAccordion('notes')}
                className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-2 text-left font-semibold text-slate-800 hover:bg-slate-100"
              >
                <span className="flex items-center gap-1.5">
                  {openAccordions.notes ? (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  <span>Заметки</span>
                </span>
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-amber-800">
                  {config.annotations.length}
                </span>
              </button>
              {openAccordions.notes && (
                <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto border-t border-slate-100 p-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateConfig({
                        ...config,
                        annotations: [
                          ...config.annotations,
                          {
                            id: `note_${Date.now()}`,
                            xPct: 30,
                            yPct: 22,
                            text: 'Примечание: кромка 2 мм по фасаду',
                          },
                        ],
                      })
                    }
                    className="flex items-center justify-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <MessageSquarePlus className="h-3 w-3" />
                    <span>Добавить заметку</span>
                  </button>
                  {config.annotations.length === 0 ? (
                    <span className="text-[11px] text-slate-400">Заметок нет</span>
                  ) : (
                    config.annotations.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center gap-1 rounded border border-amber-200 bg-amber-50/60 px-1.5 py-1"
                      >
                        <input
                          type="text"
                          value={n.text}
                          onChange={(e) =>
                            updateConfig({
                              ...config,
                              annotations: config.annotations.map((item) =>
                                item.id === n.id ? { ...item, text: e.target.value } : item,
                              ),
                            })
                          }
                          className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-800 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateConfig({
                              ...config,
                              annotations: config.annotations.filter((item) => item.id !== n.id),
                            })
                          }
                          className="shrink-0 rounded px-1 text-red-600 hover:bg-red-100"
                          title="Удалить заметку"
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: «Штамп» — всё оформление основной надписи и примечаний */}
      {rightTab === 'stamp' && (
        <div className="cad-scroll flex flex-1 flex-col gap-3 overflow-y-auto p-3.5">
          {docType !== 'assembly' && (
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-slate-800">Позиция штампа</span>
              <select
                value={config.stampPosition}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    stampPosition: e.target.value as DrawingConfig['stampPosition'],
                  })
                }
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
              >
                <option value="bottom-right">В правом нижнем углу</option>
                <option value="bottom-full">На всю ширину снизу</option>
                <option value="hidden">Скрыть штамп</option>
              </select>
            </label>
          )}

          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="font-semibold text-slate-800">Поля основной надписи</div>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium text-slate-500">Объект</span>
              <input
                type="text"
                placeholder="Помещение / объект"
                value={config.stamp.title}
                onChange={(e) =>
                  updateConfig({ ...config, stamp: { ...config.stamp, title: e.target.value } })
                }
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium text-slate-500">Договор / код</span>
              <input
                type="text"
                placeholder="Договор / заказ №"
                value={config.stamp.orderNumber}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    stamp: { ...config.stamp, orderNumber: e.target.value },
                  })
                }
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium text-slate-500">Обозначение</span>
              <input
                type="text"
                placeholder="Обозначение / подзаголовок документа"
                value={config.stamp.docSubtitle}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    stamp: { ...config.stamp, docSubtitle: e.target.value },
                  })
                }
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium text-slate-500">Разработал</span>
                <input
                  type="text"
                  placeholder="Разработал"
                  value={config.stamp.author}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      stamp: { ...config.stamp, author: e.target.value },
                    })
                  }
                  className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium text-slate-500">Проверил</span>
                <input
                  type="text"
                  placeholder="Проверил"
                  value={config.stamp.checker}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      stamp: { ...config.stamp, checker: e.target.value },
                    })
                  }
                  className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium text-slate-500">Лист</span>
                <input
                  type="text"
                  placeholder="Лист"
                  value={config.stamp.sheetNumber}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      stamp: { ...config.stamp, sheetNumber: e.target.value },
                    })
                  }
                  className="rounded border border-slate-200 bg-white px-2 py-1 font-mono-num text-xs"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium text-slate-500">Листов</span>
                <input
                  type="text"
                  placeholder="Листов"
                  value={config.stamp.sheetsTotal}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      stamp: { ...config.stamp, sheetsTotal: e.target.value },
                    })
                  }
                  className="rounded border border-slate-200 bg-white px-2 py-1 font-mono-num text-xs"
                />
              </label>
            </div>
          </div>

          {docType === 'agreement' && (
            <label className="flex flex-col gap-1 border-t border-slate-100 pt-3">
              <span className="font-semibold text-slate-800">Примечания на чертеже</span>
              <textarea
                rows={3}
                value={config.agreementNotes}
                onChange={(e) =>
                  updateConfig({ ...config, agreementNotes: e.target.value })
                }
                placeholder="Описание материалов и кромки внизу листа..."
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px]"
              />
            </label>
          )}
        </div>
      )}

      {/* TAB 4: «Листы» — список всех листов проекта с быстрыми бейджами */}
      {rightTab === 'library' && (
        <div className="cad-scroll flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold text-slate-700">
              <FileText className="h-3.5 w-3.5 text-slate-500" />
              <span>Листы проекта</span>
            </span>
            {deletedSheetKeys.length > 0 && (
              <button
                type="button"
                onClick={onRestoreDeletedSheets}
                className="text-[11px] font-medium text-blue-600 hover:underline"
              >
                Восст. ({deletedSheetKeys.length})
              </button>
            )}
          </div>

          {/* Group 1: Agreement */}
          <div>
            <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              1. Согласование
            </div>
            {(() => {
              const key = 'agreement:main';
              const active = docType === 'agreement';
              const deleted = deletedSheetKeys.includes(key);
              const node = getNodeStateForSheet(key);
              return (
                <div
                  className={`group flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                    active
                      ? 'border-blue-300 bg-blue-50 text-blue-900'
                      : deleted
                        ? 'border-slate-100 bg-slate-50 text-slate-400'
                        : 'border-transparent text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onChangeDocType('agreement')}
                    className={`min-w-0 flex-1 truncate text-left font-medium ${
                      deleted ? 'line-through' : ''
                    }`}
                  >
                    Лист 1 · Эскиз на согласование
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {deleted && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                        Скрыт
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSheetNodeState(key, { ...node, enabled: !node.enabled })
                      }
                      title={node.enabled ? 'Отключить Узел А' : 'Включить Узел А'}
                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
                        node.enabled
                          ? 'bg-sky-100 text-sky-800 hover:bg-sky-200'
                          : 'bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600'
                      }`}
                    >
                      Узел А
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleDeleteSheet(key)}
                      title={deleted ? 'Восстановить лист' : 'Скрыть лист из пакета'}
                      className={`rounded p-1 ${
                        deleted
                          ? 'text-blue-600 hover:bg-blue-100'
                          : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                      }`}
                    >
                      {deleted ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Group 2: Assembly Sheets */}
          <div>
            <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              2. Сборочные чертежи ({moduleSpecs.length + 1})
            </div>
            <div className="flex flex-col gap-0.5">
              {(() => {
                const key = 'assembly:__overview__';
                const active = docType === 'assembly' && assemblyModuleId === '__overview__';
                const deleted = deletedSheetKeys.includes(key);
                return (
                  <div
                    className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                      active
                        ? 'border-blue-300 bg-blue-50 text-blue-900'
                        : deleted
                          ? 'border-slate-100 bg-slate-50 text-slate-400'
                          : 'border-transparent text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangeDocType('assembly');
                        onSelectAssemblyModuleId('__overview__');
                      }}
                      className={`min-w-0 flex-1 truncate text-left font-medium ${
                        deleted ? 'line-through' : ''
                      }`}
                    >
                      Общая схема (корпусы 1..{moduleSpecs.length})
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {deleted && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                          Скрыт
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleDeleteSheet(key)}
                        title={deleted ? 'Восстановить лист' : 'Скрыть лист'}
                        className={`rounded p-1 ${
                          deleted
                            ? 'text-blue-600 hover:bg-blue-100'
                            : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                        }`}
                      >
                        {deleted ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {moduleSpecs.map((ms) => {
                const key = `assembly:${ms.module.id}`;
                const active = docType === 'assembly' && assemblyModuleId === ms.module.id;
                const deleted = deletedSheetKeys.includes(key);
                const node = getNodeStateForSheet(key);
                return (
                  <div
                    key={key}
                    className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                      active
                        ? 'border-blue-300 bg-blue-50 text-blue-900'
                        : deleted
                          ? 'border-slate-100 bg-slate-50 text-slate-400'
                          : 'border-transparent text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangeDocType('assembly');
                        onSelectAssemblyModuleId(ms.module.id);
                      }}
                      className={`min-w-0 flex-1 truncate text-left ${
                        deleted ? 'line-through' : ''
                      }`}
                    >
                      <span className="mr-1 font-mono-num font-bold text-blue-700">
                        К{ms.moduleIndex}
                      </span>
                      <span>{ms.module.name}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {deleted && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                          Скрыт
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSheetNodeState(key, { ...node, enabled: !node.enabled })
                        }
                        title={
                          node.enabled
                            ? 'Отключить Узел А на этом модуле'
                            : 'Включить Узел А на этом модуле'
                        }
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
                          node.enabled
                            ? 'bg-sky-100 text-sky-800 hover:bg-sky-200'
                            : 'bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600'
                        }`}
                      >
                        Узел А
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleDeleteSheet(key)}
                        title={deleted ? 'Восстановить лист' : 'Скрыть лист из пакета'}
                        className={`rounded p-1 ${
                          deleted
                            ? 'text-blue-600 hover:bg-blue-100'
                            : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                        }`}
                      >
                        {deleted ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Group 3: Specification */}
          <div>
            <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              3. Спецификация
            </div>
            {(() => {
              const key = 'specification:main';
              const active = docType === 'specification';
              const deleted = deletedSheetKeys.includes(key);
              return (
                <div
                  className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                    active
                      ? 'border-blue-300 bg-blue-50 text-blue-900'
                      : deleted
                        ? 'border-slate-100 bg-slate-50 text-slate-400'
                        : 'border-transparent text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onChangeDocType('specification')}
                    className={`min-w-0 flex-1 truncate text-left font-medium ${
                      deleted ? 'line-through' : ''
                    }`}
                  >
                    Спецификация материалов и раскрой
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {deleted && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                        Скрыт
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleDeleteSheet(key)}
                      title={deleted ? 'Восстановить лист' : 'Скрыть лист'}
                      className={`rounded p-1 ${
                        deleted
                          ? 'text-blue-600 hover:bg-blue-100'
                          : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                      }`}
                    >
                      {deleted ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </aside>
  );
};
