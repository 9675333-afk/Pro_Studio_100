import React, { useRef, useState } from 'react';
import {
  ArrowsUpFromLine,
  Box,
  Calculator,
  Camera,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Grid3x3,
  Layers,
  Lightbulb,
  Link2,
  Magnet,
  Move,
  Palette,
  PencilRuler,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ShieldAlert,
  Sparkles,
  Square,
  SunMedium,
  Trash2,
  Undo2,
  Video,
} from 'lucide-react';
import { PROJECT_PRESETS } from '../data/presets';
import { DimToolMode, GridStepMm, RenderMode } from '../types/furniture';
import { formatCurrency } from '../utils/costCalculator';
import { UNIFIED_DIM_TOOLS, UNIFIED_DIM_TOOL_MAP } from '../utils/dimTools';

interface TopToolbarProps {
  projectName: string;
  orderName?: string;
  roomName?: string;
  onRenameProject: (name: string) => void;
  onSelectPreset: (presetId: string) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  gridStepMm: GridStepMm;
  onChangeGridStep: (step: GridStepMm) => void;
  magneticSnap: boolean;
  onToggleMagneticSnap: () => void;
  collisionDetection: boolean;
  onToggleCollisionDetection: () => void;
  blockCollisions: boolean;
  onToggleBlockCollisions: () => void;
  moduleInteraction: boolean;
  onToggleModuleInteraction: () => void;
  verticalDragMode: boolean;
  onToggleVerticalDragMode: () => void;
  showGrid: boolean;
  onToggleShowGrid: () => void;
  showDimensions: boolean;
  onToggleShowDimensions: () => void;
  dimensionToolActive: boolean;
  dimToolMode: DimToolMode;
  onChangeDimToolMode: (mode: DimToolMode) => void;
  onToggleDimensionTool: (active?: boolean) => void;
  renderMode: RenderMode;
  onChangeRenderMode: (mode: RenderMode) => void;
  visualizationOpen: boolean;
  onToggleVisualization: () => void;
  hasSelection: boolean;
  onRotateSelected: (deltaDeg: number) => void;
  onOpenMoveDialog: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onOpenRoomModal: () => void;
  onOpenDrawingModal: () => void;
  onOpenCostModal: () => void;
  onExportCsv: () => void;
  onCaptureScreenshot: () => void;
  recorderOpen?: boolean;
  recordingStatus?: 'idle' | 'recording' | 'paused' | 'finishing';
  recordingElapsedSec?: number;
  onToggleRecorder?: () => void;
  totalCost: number;
}

const RENDER_MODES: Array<{
  id: RenderMode;
  shortLabel: string;
  label: string;
  title: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'wireframe',
    shortLabel: 'Каркас',
    label: 'Каркас',
    title: 'Режим PRO100: Каркас (только рёбра деталей)',
    icon: <Box className="h-3.5 w-3.5" />,
  },
  {
    id: 'sketch',
    shortLabel: 'Набросок',
    label: 'Набросок',
    title: 'Режим PRO100: Набросок (матовый объём с тенями без текстур)',
    icon: <SunMedium className="h-3.5 w-3.5" />,
  },
  {
    id: 'color',
    shortLabel: 'Цвет',
    label: 'Цвет',
    title: 'Режим PRO100: Цвет (заливка цветом материала без контуров)',
    icon: <Palette className="h-3.5 w-3.5" />,
  },
  {
    id: 'color-contours',
    shortLabel: 'Цвет+К',
    label: 'Цвет + Контуры',
    title: 'Режим PRO100: Цвет + модификатор Контуры',
    icon: <Square className="h-3.5 w-3.5" />,
  },
  {
    id: 'textured',
    shortLabel: 'Текстуры+Л',
    label: 'Текстуры с линиями',
    title: 'Режим PRO100: Текстуры с линиями (контуры деталей)',
    icon: <Grid3x3 className="h-3.5 w-3.5" />,
  },
  {
    id: 'translucent',
    shortLabel: 'Прозр.',
    label: 'Прозрачный',
    title: 'Режим PRO100: Прозрачный (видны внутренние полки и размеры за фасадами)',
    icon: <Layers className="h-3.5 w-3.5" />,
  },
  {
    id: 'realistic',
    shortLabel: 'Фотореал.',
    label: 'Фотореализм',
    title: 'Режим PRO100: Фотореализм (текстуры, освещение и тени)',
    icon: <Sparkles className="h-3.5 w-3.5" />,
  },
];

export const TopToolbar: React.FC<TopToolbarProps> = ({
  projectName,
  orderName,
  roomName,
  onRenameProject,
  onSelectPreset,
  onExportJson,
  onImportJson,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  gridStepMm,
  onChangeGridStep,
  magneticSnap,
  onToggleMagneticSnap,
  collisionDetection,
  onToggleCollisionDetection,
  blockCollisions,
  onToggleBlockCollisions,
  moduleInteraction,
  onToggleModuleInteraction,
  verticalDragMode,
  onToggleVerticalDragMode,
  showGrid,
  onToggleShowGrid,
  showDimensions,
  onToggleShowDimensions,
  dimensionToolActive,
  dimToolMode,
  onChangeDimToolMode,
  onToggleDimensionTool,
  renderMode,
  onChangeRenderMode,
  visualizationOpen,
  onToggleVisualization,
  hasSelection,
  onRotateSelected,
  onOpenMoveDialog,
  onDuplicateSelected,
  onDeleteSelected,
  onOpenRoomModal,
  onOpenDrawingModal,
  onOpenCostModal,
  onExportCsv,
  onCaptureScreenshot,
  recorderOpen = false,
  recordingStatus = 'idle',
  recordingElapsedSec = 0,
  onToggleRecorder,
  totalCost,
}) => {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [dimMenuOpen, setDimMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const normalizedMode: RenderMode = renderMode === 'hidden-line' ? 'sketch' : renderMode;
  const activeDimDef = UNIFIED_DIM_TOOL_MAP[dimToolMode] ?? UNIFIED_DIM_TOOLS[0];

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 text-xs text-slate-700">
      {/* Left: Brand & Project Actions */}
      <div className="flex items-center gap-1.5 min-w-0 shrink-0">
        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-200 shrink-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white font-bold text-xs">
            P1
          </div>
          <span className="font-bold text-sm tracking-tight text-slate-900 whitespace-nowrap hidden sm:inline">
            ПРО100 Веб
          </span>
        </div>

        <input
          type="text"
          value={projectName}
          onChange={(e) => onRenameProject(e.target.value)}
          aria-label="Название проекта"
          className="w-28 xl:w-36 truncate rounded border border-transparent px-1.5 py-1 text-xs font-medium text-slate-800 hover:border-slate-200 focus:border-blue-500 focus:bg-slate-50 focus:outline-none"
        />

        {/* Presets dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setPresetsOpen((v) => !v)}
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <span>Шаблоны</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
          </button>
          {presetsOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setPresetsOpen(false)} />
              <div className="absolute left-0 top-full z-50 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg">
                <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                  Готовые сцены
                </div>
                {PROJECT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectPreset(p.id);
                      setPresetsOpen(false);
                    }}
                    className="flex w-full flex-col rounded-md px-2.5 py-1.5 text-left hover:bg-blue-50"
                  >
                    <span className="font-medium text-slate-900">{p.name}</span>
                    <span className="text-[11px] text-slate-500">{p.description}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Открыть проект (.json)"
          className="rounded-md p-1.5 hover:bg-slate-100"
        >
          <FolderOpen className="h-4 w-4 text-slate-600" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportJson(file);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={onExportJson}
          title="Сохранить проект (.json)"
          className="rounded-md p-1.5 hover:bg-slate-100"
        >
          <Save className="h-4 w-4 text-slate-600" />
        </button>

        <div className="h-5 w-px bg-slate-200 mx-0.5" />

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Отменить (Ctrl+Z)"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="Повторить (Ctrl+Y)"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
        >
          <Redo2 className="h-4 w-4" />
        </button>
      </div>

      {/* Center: PRO100 Display Modes, Snap, Dimension Tool & Selection Transform */}
      <div className="flex items-center gap-1 overflow-x-auto py-0.5">
        {/* PRO100 One-Click Display Mode Strip */}
        <div
          className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 shrink-0"
          role="group"
          aria-label="Режим отображения PRO100"
        >
          {RENDER_MODES.map((m) => {
            const active = normalizedMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeRenderMode(m.id)}
                title={m.title}
                className={`flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-blue-700 shadow-xs border border-blue-200 font-semibold'
                    : 'text-slate-600 hover:bg-white/70 hover:text-slate-900 border border-transparent'
                }`}
              >
                <span className={active ? 'text-blue-600' : 'text-slate-500'}>{m.icon}</span>
                <span className={active ? 'inline' : 'hidden 2xl:inline'}>{m.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleVisualization}
          title="Настройка визуализации 3D-сцены (типы светильников, яркость, Кельвины, тени)"
          className={`flex items-center gap-1 rounded-md border px-2 py-1.5 font-medium whitespace-nowrap transition-colors shrink-0 ${
            visualizationOpen
              ? 'border-slate-700 bg-slate-900 text-teal-300 shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Lightbulb className={`h-3.5 w-3.5 ${visualizationOpen ? 'text-teal-400' : 'text-amber-500'}`} />
          <span className="hidden xl:inline">Визуализация</span>
        </button>

        {/* Grid step selector */}
        <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 shrink-0">
          {([10, 50, 100, 0] as GridStepMm[]).map((step) => (
            <button
              key={step}
              type="button"
              onClick={() => onChangeGridStep(step)}
              title={step === 0 ? 'Отключить привязку к сетке' : `Шаг сетки ${step} мм`}
              className={`rounded px-1.5 py-0.5 font-mono-num text-[11px] font-medium transition-colors whitespace-nowrap ${
                gridStepMm === step
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {step === 0 ? 'Выкл' : `${step}`}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleMagneticSnap}
          title="Магнитная привязка к стенам и модулям (Alt)"
          className={`flex items-center gap-1 rounded-md px-1.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
            magneticSnap
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'text-slate-600 hover:bg-slate-100 border border-transparent'
          }`}
        >
          <Magnet className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleVerticalDragMode}
          title="Перемещение по высоте Y (или удерживайте Ctrl)"
          className={`flex items-center gap-1 rounded-md px-1.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
            verticalDragMode
              ? 'bg-amber-50 text-amber-800 border border-amber-200'
              : 'text-slate-600 hover:bg-slate-100 border border-transparent'
          }`}
        >
          <ArrowsUpFromLine className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (!collisionDetection) {
              onToggleCollisionDetection();
            } else {
              onToggleBlockCollisions();
            }
          }}
          title={
            blockCollisions
              ? 'Коллизии заблокированы (проход сквозь соседа: ЛКМ + Shift)'
              : collisionDetection
                ? 'Подсветка коллизий включена (нажмите чтобы блокировать наложение)'
                : 'Детекция коллизий выключена'
          }
          className={`flex items-center gap-1 rounded-md px-1.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
            blockCollisions
              ? 'bg-red-50 text-red-700 border border-red-200'
              : collisionDetection
                ? 'bg-slate-100 text-slate-800 border border-slate-200'
                : 'text-slate-400 hover:bg-slate-100 border border-transparent'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleModuleInteraction}
          title={
            moduleInteraction
              ? 'Взаимодействие модулей ВКЛ: изменение габаритов корректирует соседние модули'
              : 'Взаимодействие модулей ВЫКЛ: габариты каждого модуля меняются независимо'
          }
          className={`flex items-center gap-1 rounded-md px-1.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
            moduleInteraction
              ? 'bg-teal-50 text-teal-700 border border-teal-300 shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 border border-transparent'
          }`}
        >
          <Link2 className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">Связь</span>
        </button>

        <button
          type="button"
          onClick={onToggleShowGrid}
          title="Показать / скрыть сетку комнаты"
          className={`rounded-md p-1.5 transition-colors ${
            showGrid ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:bg-slate-100'
          }`}
        >
          <Grid3x3 className="h-4 w-4" />
        </button>

        {/* Grouped Split Dimension Picker (synced with 2D Drawing Studio & 3D Scene) */}
        <div className="relative flex items-center shrink-0">
          <div
            className={`flex items-center rounded-md border transition-colors ${
              dimensionToolActive
                ? 'border-orange-600 bg-orange-600 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() => onToggleDimensionTool()}
              title={`${activeDimDef.label} (ПКМ или 2×ЛКМ на пустом месте — выход)`}
              className={`flex items-center gap-1 rounded-l-md px-2 py-1.5 font-medium whitespace-nowrap transition-colors ${
                dimensionToolActive ? 'hover:bg-orange-700' : 'hover:bg-slate-50'
              }`}
            >
              <PencilRuler className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">
                {dimensionToolActive ? activeDimDef.short : 'Размеры'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDimMenuOpen((v) => !v);
                setPresetsOpen(false);
              }}
              title="Выбрать тип размера (авто / ГОСТ)"
              className={`rounded-r-md border-l px-1 py-1.5 transition-colors ${
                dimensionToolActive
                  ? 'border-orange-500 hover:bg-orange-700'
                  : 'border-slate-200 hover:bg-slate-100'
              }`}
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {dimMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setDimMenuOpen(false)} />
              <div className="absolute left-0 top-full z-50 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-orange-600">
                  Авто (быстро)
                </div>
                {UNIFIED_DIM_TOOLS.filter((t) => t.group === 'rapid').map((tool) => {
                  const active = dimToolMode === tool.id && dimensionToolActive;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        onChangeDimToolMode(tool.id);
                        onToggleDimensionTool(true);
                        setDimMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? 'bg-orange-50 font-semibold text-orange-700'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{tool.short}</span>
                      <span className="text-[10px] text-slate-400">{tool.sub}</span>
                    </button>
                  );
                })}
                <div className="mt-1 border-t border-slate-100 px-2 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Классические ГОСТ
                </div>
                {UNIFIED_DIM_TOOLS.filter((t) => t.group === 'classic').map((tool) => {
                  const active = dimToolMode === tool.id && dimensionToolActive;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        onChangeDimToolMode(tool.id);
                        onToggleDimensionTool(true);
                        setDimMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? 'bg-orange-50 font-semibold text-orange-700'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{tool.short}</span>
                      <span className="text-[10px] text-slate-400">{tool.sub}</span>
                    </button>
                  );
                })}
                {dimensionToolActive && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleDimensionTool(false);
                      setDimMenuOpen(false);
                    }}
                    className="mt-1 flex w-full items-center justify-center rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                  >
                    Выключить режим (или ПКМ / 2×ЛКМ)
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleShowDimensions}
          title={
            showDimensions
              ? 'Скрыть размеры на 3D-сцене и чертежах'
              : 'Показать размеры на 3D-сцене и чертежах'
          }
          className={`flex items-center gap-1 rounded-md px-2 py-1.5 font-medium whitespace-nowrap transition-colors ${
            showDimensions
              ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              : 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
          }`}
        >
          {showDimensions ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          <span className="hidden xl:inline">
            {showDimensions ? 'Размеры вкл' : 'Размеры скрыты'}
          </span>
        </button>

        <div className="h-5 w-px bg-slate-200 mx-0.5" />

        {/* Selected entity actions */}
        <button
          type="button"
          disabled={!hasSelection}
          onClick={() => onRotateSelected(90)}
          title="Повернуть на 90° влево"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!hasSelection}
          onClick={() => onRotateSelected(-90)}
          title="Повернуть на 90° вправо"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!hasSelection}
          onClick={onOpenMoveDialog}
          title="Точное перемещение (Ctrl+M)"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
        >
          <Move className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!hasSelection}
          onClick={onDuplicateSelected}
          title="Дублировать (Ctrl+D)"
          className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
        >
          <Copy className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!hasSelection}
          onClick={onDeleteSelected}
          title="Удалить (Del)"
          className="rounded-md p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-35 disabled:pointer-events-none"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Right: Room Builder, Drawings Studio, Export & Live Total Cost */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenRoomModal}
          title={
            orderName || roomName
              ? `Заказ: ${orderName || '—'} · Помещение: ${roomName || 'Без названия'}`
              : 'Построение комнаты (название, заказ, углы, стены, высота)'
          }
          className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap max-w-44"
        >
          <Box className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="hidden lg:inline truncate">
            {roomName ? roomName : 'Комната'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenDrawingModal}
          title="Режим чертежей, компоновки листа, штампа и спецификации"
          className="flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap"
        >
          <FileText className="h-3.5 w-3.5" />
          <span>Чертежи</span>
        </button>

        <button
          type="button"
          onClick={onCaptureScreenshot}
          title="Скриншот 3D-сцены (PNG)"
          className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
        >
          <Camera className="h-3.5 w-3.5 text-slate-500" />
        </button>

        {onToggleRecorder && (
          <button
            type="button"
            onClick={onToggleRecorder}
            title="Видеозапись 3D / 2D сцены: обучение, облёт камеры, озвучка и титры"
            className={`flex items-center gap-1 rounded-md border px-2 py-1.5 font-medium whitespace-nowrap transition-colors ${
              recordingStatus === 'recording'
                ? 'border-red-600 bg-red-600 text-white'
                : recordingStatus === 'paused'
                  ? 'border-amber-500 bg-amber-50 text-amber-800'
                  : recorderOpen
                    ? 'border-slate-800 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Video className="h-3.5 w-3.5 shrink-0" />
            {recordingStatus === 'recording' || recordingStatus === 'paused' ? (
              <span className="font-mono-num text-[11px] font-semibold">
                {`${String(Math.floor(recordingElapsedSec / 60)).padStart(2, '0')}:${String(
                  Math.floor(recordingElapsedSec % 60),
                ).padStart(2, '0')}`}
              </span>
            ) : (
              <span className="hidden xl:inline">Видео</span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onExportCsv}
          title="Экспорт сметы и раскроя в CSV"
          className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-slate-500" />
        </button>

        <button
          type="button"
          onClick={onOpenCostModal}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
        >
          <Calculator className="h-3.5 w-3.5" />
          <span className="font-mono-num">Σ {formatCurrency(totalCost)}</span>
        </button>
      </div>
    </header>
  );
};
