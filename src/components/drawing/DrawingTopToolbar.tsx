import React from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileImage,
  FileSpreadsheet,
  Hand,
  Link2,
  Maximize2,
  MessageSquarePlus,
  MousePointer,
  PanelRightClose,
  PanelRightOpen,
  PencilRuler,
  Printer,
  Ruler,
  ScanLine,
  Sliders,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DrawingConfig,
  DrawingDimensionKind,
  DrawingDocType,
} from '../../types/furniture';
import { UNIFIED_DIM_TOOLS } from '../../utils/dimTools';
import { ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import { MathNumberInput } from '../MathNumberInput';
import {
  DOC_TABS,
  DrawingToolMode,
  SnapCandidate,
} from './drawingSheetTypes';

interface DrawingTopToolbarProps {
  docType: DrawingDocType;
  onChangeDocType: (docType: DrawingDocType) => void;
  config: DrawingConfig;
  updateConfig: (next: DrawingConfig) => void;
  scaleLabel: string;
  onOpenSettings: () => void;
  isExportingPdf: boolean;
  printAlbumMode: boolean;
  isSheetDeleted: boolean;
  activeAssemblyOrderCount: number;
  onPrintAllAssembly: () => void;
  onDownloadSvg: () => void;
  onDownloadPng: () => void;
  onDownloadPdf: () => void;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  onClose: () => void;
  activeTool: DrawingToolMode;
  isPickingNodeFocus: boolean;
  classicMenuOpen: boolean;
  onToggleClassicMenu: () => void;
  onCloseClassicMenu: () => void;
  resetActiveToolState: () => void;
  setToolUnified: (tool: DrawingToolMode) => void;
  onAddNote: () => void;
  showDimensions?: boolean;
  onToggleShowDimensions?: () => void;
  moduleInteraction?: boolean;
  onToggleModuleInteraction?: () => void;
  isDimTool: boolean;
  activeDimKind: DrawingDimensionKind;
  dimAxisLock: 'auto' | 'h' | 'v';
  onChangeDimAxisLock: (ax: 'auto' | 'h' | 'v') => void;
  dimOffsetMm: number;
  onChangeDimOffsetMm: (val: number) => void;
  dimPoints: SnapCandidate[];
  reverseRefLocked: boolean;
  onCommitMultiPointDim: () => void;
  viewZoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitToSheet: () => void;
  assemblyModuleId: string;
  onSelectAssemblyModuleId: (id: string) => void;
  onStepAssemblySheet: (delta: number) => void;
  moduleSpecs: ModuleAssemblySpec[];
  currentAssemblyIdx: number;
}

export const DrawingTopToolbar: React.FC<DrawingTopToolbarProps> = ({
  docType,
  onChangeDocType,
  config,
  updateConfig,
  scaleLabel,
  onOpenSettings,
  isExportingPdf,
  printAlbumMode,
  isSheetDeleted,
  activeAssemblyOrderCount,
  onPrintAllAssembly,
  onDownloadSvg,
  onDownloadPng,
  onDownloadPdf,
  rightPanelOpen,
  onToggleRightPanel,
  onClose,
  activeTool,
  isPickingNodeFocus,
  classicMenuOpen,
  onToggleClassicMenu,
  onCloseClassicMenu,
  resetActiveToolState,
  setToolUnified,
  onAddNote,
  showDimensions,
  onToggleShowDimensions,
  moduleInteraction,
  onToggleModuleInteraction,
  isDimTool,
  activeDimKind,
  dimAxisLock,
  onChangeDimAxisLock,
  dimOffsetMm,
  onChangeDimOffsetMm,
  dimPoints,
  reverseRefLocked,
  onCommitMultiPointDim,
  viewZoom,
  onZoomOut,
  onZoomIn,
  onFitToSheet,
  assemblyModuleId,
  onSelectAssemblyModuleId,
  onStepAssemblySheet,
  moduleSpecs,
  currentAssemblyIdx,
}) => {
  void reverseRefLocked;
  const activeClassic = UNIFIED_DIM_TOOLS.find(
    (t) => t.group === 'classic' && t.id === activeTool,
  );

  return (
    <>
      {/* Top Document Tabs & Export Bar (never printed) */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 text-xs print:hidden">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-slate-900">Чертежи (ГОСТ)</span>
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {DOC_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onChangeDocType(t.id);
                  resetActiveToolState();
                }}
                className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                  docType === t.id
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="hidden xl:inline rounded bg-slate-100 px-2 py-0.5 font-mono-num text-[11px] text-slate-600">
            {config.paperFormat} · {config.orientation === 'landscape' ? 'Альбомная' : 'Книжная'} ·{' '}
            {scaleLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
            title="Толщина линий, цвета, параметры текста, размеров и кругового меню"
          >
            <Sliders className="h-3.5 w-3.5 text-blue-600" />
            <span>Настройки чертежа</span>
          </button>

          {docType === 'assembly' && (
            <button
              type="button"
              disabled={isExportingPdf || activeAssemblyOrderCount === 0}
              onClick={onPrintAllAssembly}
              className="flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>
                {isExportingPdf && printAlbumMode
                  ? 'Сборка PDF...'
                  : `Печать альбома (${activeAssemblyOrderCount} л.)`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onDownloadSvg}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={onDownloadPng}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileImage className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            disabled={isExportingPdf || isSheetDeleted}
            onClick={onDownloadPdf}
            className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{isExportingPdf && !printAlbumMode ? 'PDF...' : 'Печать / PDF'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleRightPanel}
            className={`flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-semibold transition-colors ${
              rightPanelOpen
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title="Свернуть/развернуть правую панель листа и библиотеки"
          >
            {rightPanelOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">Панель листа</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Grouped CAD Drafting Tools + Zoom/Fit Strip (never printed) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-xs print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Group 1: Navigation */}
          <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              title="Выбор и перемещение видов/размеров (Esc / ПКМ)"
              onClick={() => {
                resetActiveToolState();
                setToolUnified('select');
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                activeTool === 'select' && !isPickingNodeFocus
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MousePointer className="h-3.5 w-3.5" />
              <span>Выбор</span>
            </button>
            <button
              type="button"
              title="Панорама листа (СКМ или Пробел+ЛКМ)"
              onClick={() => {
                resetActiveToolState();
                setToolUnified('pan');
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                activeTool === 'pan'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              <span>Рука</span>
            </button>
          </div>

          {/* Group 2: Auto Rapid Dimensions */}
          <div className="flex items-center rounded-md border border-orange-200 bg-orange-50/60 p-0.5">
            {UNIFIED_DIM_TOOLS.filter((t) => t.group === 'rapid').map((tool) => {
              const dt = tool.id;
              const active = activeTool === dt && !isPickingNodeFocus;
              return (
                <button
                  key={dt}
                  type="button"
                  title={tool.label}
                  onClick={() => {
                    resetActiveToolState();
                    setToolUnified(dt);
                  }}
                  className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    active
                      ? tool.id === 'rapid-interior'
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'bg-orange-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {tool.id === 'rapid-interior' ? (
                    <ScanLine className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                  <span>{tool.short}</span>
                </button>
              );
            })}
          </div>

          {/* Group 3: Classic GOST Dimensions Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={onToggleClassicMenu}
              title="Классические размеры ГОСТ (Линейный, Наоборот, Цепной, От базы, R, Ø)"
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition-colors ${
                activeClassic
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <PencilRuler className="h-3.5 w-3.5" />
              <span>{activeClassic ? activeClassic.short : 'ГОСТ размеры'}</span>
              <ChevronDown className="h-3 w-3 opacity-80" />
            </button>
            {classicMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={onCloseClassicMenu} />
                <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Классические размеры
                  </div>
                  {UNIFIED_DIM_TOOLS.filter((t) => t.group === 'classic').map((tool) => {
                    const active = activeTool === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => {
                          resetActiveToolState();
                          setToolUnified(tool.id);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? 'bg-blue-50 font-semibold text-blue-700'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Ruler className="h-3.5 w-3.5 opacity-75" />
                          <span>{tool.short}</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="text-[10px] text-slate-400">{tool.sub}</span>
                          {active && <Check className="h-3.5 w-3.5 text-blue-600" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Group 4: Callouts, Notes & Visibility */}
          <button
            type="button"
            title="Выноска на полку (Alt+ЛКМ)"
            onClick={() => {
              resetActiveToolState();
              setToolUnified('callout');
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              activeTool === 'callout'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Выноска</span>
          </button>

          <button
            type="button"
            onClick={onAddNote}
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>+ Заметка</span>
          </button>

          <button
            type="button"
            onClick={() => {
              updateConfig({ ...config, hideAllDims: !config.hideAllDims });
              onToggleShowDimensions?.();
            }}
            title="Показать или скрыть размеры (синхронно с 3D)"
            className={`flex items-center gap-1 rounded-md border px-2 py-1 font-semibold transition-colors ${
              config.hideAllDims || showDimensions === false
                ? 'border-amber-300 bg-amber-100 text-amber-900 shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {config.hideAllDims || showDimensions === false ? (
              <EyeOff className="h-3.5 w-3.5 text-amber-700" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>
              {config.hideAllDims || showDimensions === false ? 'Размеры скрыты' : 'Размеры вкл'}
            </span>
          </button>

          {onToggleModuleInteraction && (
            <button
              type="button"
              onClick={onToggleModuleInteraction}
              title={
                moduleInteraction
                  ? 'Взаимодействие модулей ВКЛ: изменение габаритов корректирует соседние модули'
                  : 'Взаимодействие модулей ВЫКЛ: габариты каждого модуля меняются независимо'
              }
              className={`flex items-center gap-1 rounded-md border px-2 py-1 font-semibold transition-colors ${
                moduleInteraction
                  ? 'border-teal-400 bg-teal-50 text-teal-800 shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Link2
                className={`h-3.5 w-3.5 ${moduleInteraction ? 'text-teal-600' : 'text-slate-500'}`}
              />
              <span>Связь модулей</span>
            </button>
          )}

          {isDimTool && (
            <div className="ml-2 flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-0.5">
              <span className="text-[11px] text-blue-900">Ось:</span>
              {(
                [
                  ['auto', 'Авто'],
                  ['h', 'Гориз.'],
                  ['v', 'Верт.'],
                ] as const
              ).map(([ax, lbl]) => (
                <button
                  key={ax}
                  type="button"
                  onClick={() => onChangeDimAxisLock(ax)}
                  className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                    dimAxisLock === ax
                      ? 'bg-blue-600 text-white'
                      : 'text-blue-800 hover:bg-blue-100'
                  }`}
                >
                  {lbl}
                </button>
              ))}
              {(activeDimKind === 'chain' || activeDimKind === 'baseline') && (
                <label className="ml-1 flex items-center gap-1 text-[11px] text-blue-900">
                  <span>Вынос:</span>
                  <MathNumberInput
                    step={2}
                    min={-30}
                    max={30}
                    value={dimOffsetMm}
                    onCommit={onChangeDimOffsetMm}
                    advanceOnEnter={false}
                    className="w-11 rounded border border-blue-200 bg-white px-1 py-0.5 font-mono-num text-[11px] focus:border-blue-500 focus:outline-none"
                  />
                </label>
              )}
              {(activeDimKind === 'chain' ||
                activeDimKind === 'baseline' ||
                activeDimKind === 'reverse') &&
                dimPoints.length >= 2 && (
                  <button
                    type="button"
                    onClick={onCommitMultiPointDim}
                    className="ml-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    Завершить ({dimPoints.length} т.)
                  </button>
                )}
            </div>
          )}
        </div>

        {/* Zoom + Fit to Sheet + Assembly Sheet Stepper */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={onZoomOut}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Уменьшить (колёсико вниз)"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-11 text-center font-mono-num text-[11px] font-semibold text-slate-700">
              {Math.round(viewZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={onZoomIn}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Приблизить (колёсико вверх)"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onFitToSheet}
              className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              title="Вписать чертёж в лист"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Вписать в лист</span>
            </button>
          </div>

          {docType === 'assembly' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onStepAssemblySheet(-1)}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                title="Предыдущий корпус"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <select
                value={assemblyModuleId}
                onChange={(e) => onSelectAssemblyModuleId(e.target.value)}
                className="max-w-52 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800"
              >
                <option value="__overview__">Общая схема (1..{moduleSpecs.length})</option>
                {moduleSpecs.map((ms) => (
                  <option key={ms.module.id} value={ms.module.id}>
                    Корпус {ms.moduleIndex}: {ms.module.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onStepAssemblySheet(1)}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                title="Следующий корпус"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-num text-[11px] text-slate-500">
                {currentAssemblyIdx === -1
                  ? `Обзор · 1/${moduleSpecs.length + 1}`
                  : `${currentAssemblyIdx + 2}/${moduleSpecs.length + 1}`}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
