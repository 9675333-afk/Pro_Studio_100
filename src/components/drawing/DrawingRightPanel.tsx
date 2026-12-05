import React from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  FolderTree,
  Move,
  RotateCcw,
  Sliders,
  Stamp,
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
  onDeleteDrawingCallout: (id: string) => void;
  customDimensions: CustomDimension[];
  onDeleteCustomDimension: (id: string) => void;
  deletedSheetKeys: string[];
  onToggleDeleteSheet: (sheetKey: string) => void;
  onRestoreDeletedSheets: () => void;
  moduleSpecs: ModuleAssemblySpec[];
}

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
  onDeleteDrawingCallout,
  customDimensions,
  onDeleteCustomDimension,
  deletedSheetKeys,
  onToggleDeleteSheet,
  onRestoreDeletedSheets,
  moduleSpecs,
}) => {
  return (
    <aside className="cad-scroll flex w-80 shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white text-xs print:hidden">
      {/* Panel Tab Header */}
      <div className="flex shrink-0 items-center border-b border-slate-200 bg-slate-50 p-1.5 gap-1">
        <button
          type="button"
          onClick={() => onChangeRightTab('sheet')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-colors ${
            rightTab === 'sheet'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Sliders className="h-3.5 w-3.5" />
          <span>Свойства листа</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeRightTab('library')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-colors ${
            rightTab === 'library'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FolderTree className="h-3.5 w-3.5" />
          <span>Библиотека</span>
        </button>
      </div>

      {rightTab === 'sheet' ? (
        <div className="cad-scroll flex flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
          {/* Format, Orientation, Scale */}
          <div>
            <div className="mb-1.5 font-semibold text-slate-800">
              Лист ({DOC_TABS.find((t) => t.id === docType)?.label})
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

          {/* Global Axonometry Display Mode (applies across all sheets automatically) */}
          {docType !== 'specification' && (
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-slate-800">Отображение аксонометрии</span>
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
          )}

          {/* Views & Independent Dragging */}
          {docType !== 'specification' && (
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-slate-800">Компоновка видов</span>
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
                  {(['top', 'front', 'right', 'iso'] as DrawingViewKey[]).map((v) => (
                    <label key={v} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.enabledViews.includes(v)}
                        onChange={() => toggleView(v)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>{VIEW_LABELS[v]}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.enabledViews.includes('iso')}
                      onChange={() => toggleView('iso')}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Аксонометрия корпуса</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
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
                <span>Перетаскивайте любой вид напрямую мышкой</span>
              </p>
            </div>
          )}

          {/* Callout Bounding Rectangle Settings (Assembly) */}
          {docType === 'assembly' && assemblyModuleId !== '__overview__' && (
            <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Область выносок (прямоугольник)</span>
                <span className="font-mono-num text-[11px] text-blue-700">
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

          {/* Node A & 3D Sections */}
          {docType !== 'specification' && (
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

              {/* Available 3D Sections */}
              <div className="mt-1 text-[11px] font-semibold text-slate-600">
                Доступные 3D-разрезы и сечения:
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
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
                <label className="flex items-center gap-2 cursor-pointer rounded bg-sky-50 px-2 py-1 text-sky-900 font-medium">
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
                  <label className="flex min-w-0 flex-1 items-center gap-1.5 cursor-pointer">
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

          {/* Dimensions & Callouts Management */}
          <div className="border-t border-slate-100 pt-3 flex flex-col gap-1.5">
            <div className="font-semibold text-slate-800">Размеры и выноски</div>
            {docType === 'agreement' &&
              (
                [
                  ['showOverallDims', 'Габаритные цепи стен'],
                  ['showModuleDims', 'Размеры модулей'],
                  ['showCustomDims', '3D-размеры со сцены'],
                  ['showPositionNumbers', 'Номера позиций'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer">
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
              <label className="flex items-center gap-2 cursor-pointer">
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

            {currentDocDims.length > 0 && (
              <div className="mt-1 flex flex-col gap-1">
                <span className="text-[11px] font-medium text-blue-700">
                  Размеры ГОСТ ({currentDocDims.length}):
                </span>
                {currentDocDims.map((d, idx) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded bg-blue-50 px-2 py-0.5 text-[11px]"
                  >
                    <span>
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
                      className="text-red-600 hover:underline"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {currentDocCallouts.length > 0 && (
              <div className="mt-1 flex flex-col gap-1">
                <span className="text-[11px] font-medium text-emerald-700">
                  Выноски ({currentDocCallouts.length}):
                </span>
                {currentDocCallouts.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px]"
                  >
                    <span className="truncate">{c.text}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteDrawingCallout(c.id)}
                      className="text-red-600 hover:underline"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {docType === 'agreement' && customDimensions.length > 0 && (
              <div className="mt-1 flex flex-col gap-1">
                <span className="text-[11px] font-medium text-orange-700">
                  3D-размеры ({customDimensions.length}):
                </span>
                {customDimensions.map((d, idx) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded bg-orange-50 px-2 py-0.5 text-[11px] font-mono-num"
                  >
                    <span>
                      #{idx + 1}:{' '}
                      {Math.round(Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z))}{' '}
                      мм
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomDimension(d.id)}
                      className="text-red-600 hover:underline"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Agreement Notes & Stamp */}
          <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
            <div className="font-semibold text-slate-800">Штамп и таблицы</div>
            {docType === 'agreement' && (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-500">Таблица модулей на листе</span>
                  <select
                    value={config.specPosition}
                    onChange={(e) =>
                      updateConfig({
                        ...config,
                        specPosition: e.target.value as DrawingConfig['specPosition'],
                      })
                    }
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
                  >
                    <option value="hidden">Скрыть (чистый лист)</option>
                    <option value="right">Справа колонкой</option>
                    <option value="bottom">Снизу таблицей</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-500">Описание материалов (внизу)</span>
                  <textarea
                    rows={2}
                    value={config.agreementNotes}
                    onChange={(e) =>
                      updateConfig({ ...config, agreementNotes: e.target.value })
                    }
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
                  />
                </label>
              </>
            )}

            {docType !== 'assembly' && (
              <select
                value={config.stampPosition}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    stampPosition: e.target.value as DrawingConfig['stampPosition'],
                  })
                }
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
              >
                <option value="bottom-right">Штамп: в правом нижнем углу</option>
                <option value="bottom-full">Штамп: на всю ширину снизу</option>
                <option value="hidden">Скрыть штамп</option>
              </select>
            )}

            <div className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
              <input
                type="text"
                placeholder="Помещение / объект"
                value={config.stamp.title}
                onChange={(e) =>
                  updateConfig({ ...config, stamp: { ...config.stamp, title: e.target.value } })
                }
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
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
              <input
                type="text"
                placeholder="Подзаголовок документа"
                value={config.stamp.docSubtitle}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    stamp: { ...config.stamp, docSubtitle: e.target.value },
                  })
                }
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
              <div className="grid grid-cols-2 gap-1.5">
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
              </div>
              <div className="grid grid-cols-2 gap-1.5">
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
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Library Tab: Библиотека чертежей */
        <div className="cad-scroll flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-700">Структура пакета листов</span>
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
                        ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                        : 'border-transparent hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onChangeDocType('agreement')}
                    className="min-w-0 flex-1 truncate text-left font-medium"
                  >
                    Лист 1 · Эскиз на согласование
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSheetNodeState(key, { ...node, enabled: !node.enabled })
                    }
                    title={node.enabled ? 'Скрыть узел А' : 'Показать узел А'}
                    className={`rounded p-1 ${
                      node.enabled
                        ? 'text-sky-600 hover:bg-sky-100'
                        : 'text-slate-300 hover:bg-slate-200 hover:text-slate-600'
                    }`}
                  >
                    {node.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleDeleteSheet(key)}
                    title={deleted ? 'Восстановить лист' : 'Удалить лист из пакета'}
                    className={`rounded p-1 ${
                      deleted
                        ? 'text-blue-600 hover:bg-blue-100'
                        : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                    }`}
                  >
                    {deleted ? <RotateCcw className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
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
                          ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                          : 'border-transparent hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangeDocType('assembly');
                        onSelectAssemblyModuleId('__overview__');
                      }}
                      className="min-w-0 flex-1 truncate text-left font-medium"
                    >
                      Общая схема (корпусы 1..{moduleSpecs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleDeleteSheet(key)}
                      title={deleted ? 'Восстановить лист' : 'Удалить лист'}
                      className={`rounded p-1 ${
                        deleted
                          ? 'text-blue-600 hover:bg-blue-100'
                          : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                      }`}
                    >
                      {deleted ? <RotateCcw className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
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
                          ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                          : 'border-transparent hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangeDocType('assembly');
                        onSelectAssemblyModuleId(ms.module.id);
                      }}
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      <span className="font-mono-num font-bold text-blue-700 mr-1">
                        К{ms.moduleIndex}
                      </span>
                      <span>{ms.module.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSheetNodeState(key, { ...node, enabled: !node.enabled })
                      }
                      title={
                        node.enabled
                          ? 'Отключить узел А на этом модуле'
                          : 'Включить узел А на этом модуле'
                      }
                      className={`rounded p-1 ${
                        node.enabled
                          ? 'text-sky-600 hover:bg-sky-100'
                          : 'text-slate-300 hover:bg-slate-200 hover:text-slate-600'
                      }`}
                    >
                      {node.enabled ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleDeleteSheet(key)}
                      title={deleted ? 'Восстановить лист' : 'Удалить лист из пакета'}
                      className={`rounded p-1 ${
                        deleted
                          ? 'text-blue-600 hover:bg-blue-100'
                          : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                      }`}
                    >
                      {deleted ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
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
                        ? 'border-slate-100 bg-slate-50 text-slate-400 line-through'
                        : 'border-transparent hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onChangeDocType('specification')}
                    className="min-w-0 flex-1 truncate text-left font-medium"
                  >
                    Спецификация материалов и раскрой
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleDeleteSheet(key)}
                    title={deleted ? 'Восстановить лист' : 'Удалить лист'}
                    className={`rounded p-1 ${
                      deleted
                        ? 'text-blue-600 hover:bg-blue-100'
                        : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                    }`}
                  >
                    {deleted ? (
                      <RotateCcw className="h-3.5 w-3.5" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </aside>
  );
};
