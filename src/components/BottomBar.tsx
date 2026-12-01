import React from 'react';
import {
  Camera,
  Crosshair,
  Eye,
  EyeOff,
  LocateFixed,
  MousePointerClick,
  RotateCcw,
  Scissors,
} from 'lucide-react';
import {
  CameraViewMode,
  GridStepMm,
  LocalCutShape,
  RenderMode,
  RoomConfig,
  SectionConfig,
} from '../types/furniture';
import { getRoomPolygon } from '../utils/roomGeometry';

interface BottomBarProps {
  cameraMode: CameraViewMode;
  onChangeCameraMode: (mode: CameraViewMode) => void;
  onResetCamera: () => void;
  room: RoomConfig;
  orderName?: string;
  moduleCount: number;
  featureCount: number;
  gridStepMm: GridStepMm;
  renderMode: RenderMode;
  selectedEntity: { w: number; h: number; d: number; x: number; y: number; z: number } | null;
  collidingCount: number;
  section: SectionConfig;
  savedSectionCount: number;
  showDimensions: boolean;
  onToggleShowDimensions: () => void;
  onToggleSectionEnabled: (enabled: boolean) => void;
  onUpdateSection: (patch: Partial<SectionConfig>) => void;
  onAlignSectionToCamera: () => void;
  onSetSectionPlaneAxis: (axis: 'front' | 'profile' | 'plan') => void;
  onCaptureSectionSnapshot: () => void;
}

const CAMERA_TABS: Array<{ id: CameraViewMode; label: string }> = [
  { id: 'perspective', label: 'Перспектива' },
  { id: 'axonometry', label: 'Аксонометрия' },
  { id: 'top', label: 'Вид сверху' },
  { id: 'front', label: 'Вид спереди' },
  { id: 'right', label: 'Вид справа' },
  { id: 'back', label: 'Вид сзади' },
  { id: 'left', label: 'Вид слева' },
];

const RENDER_MODE_LABELS: Record<RenderMode, string> = {
  wireframe: 'Каркас',
  sketch: 'Набросок',
  'hidden-line': 'Набросок',
  color: 'Цвет',
  'color-contours': 'Цвет + Контуры',
  textured: 'Текстура + Контуры',
  translucent: 'Полупрозрачность',
  realistic: 'Фотореализм',
};

const LOCAL_SHAPES: Array<{ id: LocalCutShape; label: string }> = [
  { id: 'sphere', label: 'Сфера' },
  { id: 'box', label: 'Куб' },
  { id: 'cylinder', label: 'Цилиндр' },
];

export const BottomBar: React.FC<BottomBarProps> = ({
  cameraMode,
  onChangeCameraMode,
  onResetCamera,
  room,
  orderName,
  moduleCount,
  featureCount,
  gridStepMm,
  renderMode,
  selectedEntity,
  collidingCount,
  section,
  savedSectionCount,
  showDimensions,
  onToggleShowDimensions,
  onToggleSectionEnabled,
  onUpdateSection,
  onAlignSectionToCamera,
  onSetSectionPlaneAxis,
  onCaptureSectionSnapshot,
}) => {
  const wallCount = getRoomPolygon(room).length;
  const isPerspectiveOrAxon = cameraMode === 'perspective' || cameraMode === 'axonometry';

  return (
    <footer className="relative z-30 flex shrink-0 flex-col border-t border-slate-200 bg-slate-100 text-[11px] text-slate-600">
      {/* Section Controls Strip (visible when Разрез видов is checked) */}
      {section.enabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 bg-sky-50/90 px-3 py-1.5 text-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switch */}
            <div className="flex items-center rounded border border-sky-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateSection({
                    mode: 'plane',
                    pickCenterActive: false,
                    pickPlaneActive: isPerspectiveOrAxon,
                  })
                }
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  section.mode === 'plane'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Плоскость (штриховка)
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSection({
                    mode: 'local',
                    pickPlaneActive: false,
                    pickCenterActive: true,
                  })
                }
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  section.mode === 'local'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Местное сечение
              </button>
            </div>

            {section.mode === 'plane' ? (
              <>
                <div className="flex items-center gap-2 rounded border border-sky-200 bg-white px-2.5 py-0.5">
                  <span className="text-slate-500 whitespace-nowrap">Ближе</span>
                  <input
                    type="range"
                    min={-2500}
                    max={2500}
                    step={10}
                    value={section.planeOffsetMm}
                    onChange={(e) =>
                      onUpdateSection({ planeOffsetMm: Number(e.target.value) })
                    }
                    className="h-1.5 w-36 sm:w-44 cursor-pointer accent-sky-600"
                    title="Положение секущей плоскости перпендикулярно нормали"
                  />
                  <span className="text-slate-500 whitespace-nowrap">Дальше</span>
                  <span className="w-16 text-right font-mono-num font-semibold text-sky-700">
                    {section.planeOffsetMm > 0 ? `+${section.planeOffsetMm}` : section.planeOffsetMm} мм
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateSection({ planeOffsetMm: 0 })}
                    title="Сбросить смещение плоскости в 0"
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>

                <div className="flex items-center rounded border border-sky-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => onSetSectionPlaneAxis('front')}
                    title="Секущая плоскость по виду спереди (ось Z)"
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                      Math.abs(section.planeNormal.z) > 0.9
                        ? 'bg-sky-100 text-sky-800 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Фронт
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetSectionPlaneAxis('profile')}
                    title="Секущая плоскость по виду справа/слева (ось X)"
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                      Math.abs(section.planeNormal.x) > 0.9
                        ? 'bg-sky-100 text-sky-800 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Профиль
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetSectionPlaneAxis('plan')}
                    title="Секущая плоскость по виду сверху (ось Y)"
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                      Math.abs(section.planeNormal.y) > 0.9
                        ? 'bg-sky-100 text-sky-800 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    План
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSection({ pickPlaneActive: !section.pickPlaneActive })
                  }
                  title="Задать плоскость кликом по стене или грани любого модуля"
                  className={`flex items-center gap-1 rounded border px-2 py-1 font-medium transition-colors ${
                    section.pickPlaneActive
                      ? 'border-sky-700 bg-sky-600 text-white'
                      : 'border-sky-200 bg-white text-slate-700 hover:bg-sky-100'
                  }`}
                >
                  <MousePointerClick className="h-3.5 w-3.5" />
                  <span>
                    {section.pickPlaneActive ? 'Кликните стену или грань...' : 'По стене / грани'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onAlignSectionToCamera}
                  title="Выровнять секущую плоскость строго по текущей плоскости вида"
                  className="flex items-center gap-1 rounded border border-sky-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-sky-100"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>По виду</span>
                </button>
              </>
            ) : (
              <>
                {/* Local Cutaway Shape Selector */}
                <div className="flex items-center rounded border border-sky-200 bg-white p-0.5">
                  {LOCAL_SHAPES.map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => onUpdateSection({ localShape: sh.id })}
                      className={`rounded px-2 py-0.5 font-medium transition-colors ${
                        section.localShape === sh.id
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSection({ pickCenterActive: !section.pickCenterActive })
                  }
                  title="Указать центр местного сечения кликом в 3D-сцене"
                  className={`flex items-center gap-1 rounded border px-2 py-1 font-medium transition-colors ${
                    section.pickCenterActive
                      ? 'border-sky-700 bg-sky-600 text-white'
                      : 'border-sky-200 bg-white text-slate-700 hover:bg-sky-100'
                  }`}
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  <span>
                    {section.pickCenterActive ? 'Кликните центр в 3D...' : 'Указать центр'}
                  </span>
                </button>

                <div className="flex items-center gap-2 rounded border border-sky-200 bg-white px-2.5 py-0.5">
                  <span className="text-slate-500 whitespace-nowrap">
                    {section.localShape === 'box' ? 'Размер:' : 'Диаметр:'}
                  </span>
                  <input
                    type="range"
                    min={200}
                    max={3000}
                    step={20}
                    value={section.localDiameterMm}
                    onChange={(e) =>
                      onUpdateSection({ localDiameterMm: Number(e.target.value) })
                    }
                    className="h-1.5 w-32 sm:w-40 cursor-pointer accent-sky-600"
                  />
                  <span className="w-16 text-right font-mono-num font-semibold text-sky-700">
                    {section.localDiameterMm} мм
                  </span>
                </div>

                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-sky-200 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-sky-100">
                  <input
                    type="checkbox"
                    checked={section.showContours}
                    onChange={(e) => onUpdateSection({ showContours: e.target.checked })}
                    className="rounded border-slate-300 text-sky-600"
                  />
                  <span>Лёгкие контуры</span>
                </label>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCaptureSectionSnapshot}
              title="Сохранить текущее состояние разреза — автоматически подтянется в Чертежи"
              className="flex items-center gap-1.5 rounded bg-sky-600 px-2.5 py-1 font-semibold text-white shadow-sm hover:bg-sky-700"
            >
              <Scissors className="h-3.5 w-3.5" />
              <span>Сделать разрез для чертежей</span>
              {savedSectionCount > 0 && (
                <span className="rounded bg-white/20 px-1.5 py-0.2 font-mono-num text-[10px]">
                  {savedSectionCount}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Main View Tabs & Status Row */}
      <div className="flex h-9 items-center justify-between gap-4 px-3">
        {/* PRO100 Camera View Tabs + Разрез видов Checkbox */}
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {CAMERA_TABS.map((tab) => {
            const active = cameraMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeCameraMode(tab.id)}
                className={`rounded-t border px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-slate-300 border-b-white bg-white text-blue-700'
                    : 'border-transparent text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onResetCamera}
            title="Центрировать камеру (R)"
            className="ml-1 flex items-center gap-1 rounded px-2 py-1 text-slate-600 hover:bg-slate-200 hover:text-slate-900 whitespace-nowrap"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Центр</span>
          </button>

          <div className="mx-1.5 h-4 w-px bg-slate-300 shrink-0" />

          <label
            className={`flex cursor-pointer items-center gap-1.5 rounded border px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
              section.enabled
                ? 'border-sky-300 bg-sky-100 text-sky-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-200/70'
            }`}
            title="Включить разрез или местное сечение для текущих видов"
          >
            <input
              type="checkbox"
              checked={section.enabled}
              onChange={(e) => onToggleSectionEnabled(e.target.checked)}
              className="rounded border-slate-300 text-sky-600"
            />
            <span>Разрез видов</span>
          </label>

          <button
            type="button"
            onClick={onToggleShowDimensions}
            title={
              showDimensions
                ? 'Скрыть все размеры в 3D и проекциях'
                : 'Показать размеры в 3D и проекциях'
            }
            className={`ml-1 flex items-center gap-1 rounded border px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
              showDimensions
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-200/70'
                : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            {showDimensions ? (
              <EyeOff className="h-3.5 w-3.5 text-slate-500" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-amber-600" />
            )}
            <span>{showDimensions ? 'Скрыть размеры' : 'Показать размеры'}</span>
          </button>
        </div>

        {/* Status Readout */}
        <div className="hidden md:flex items-center gap-3 font-mono-num whitespace-nowrap">
          {collidingCount > 0 && (
            <span className="font-semibold text-red-600">Коллизия ({collidingCount})</span>
          )}
          <span>
            Модулей: {moduleCount}
            {featureCount > 0 ? ` · Проёмов: ${featureCount}` : ''}
          </span>
          <span aria-hidden="true">·</span>
          {orderName && (
            <>
              <span className="font-sans font-medium text-slate-700 truncate max-w-36" title={orderName}>
                Заказ: {orderName}
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>
            {room.name ? `${room.name}: ` : 'Комната: '}
            {room.width}×{room.depth}×{room.height}
            {wallCount > 4 ? ` (${wallCount} стен)` : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>{RENDER_MODE_LABELS[renderMode]}</span>
          <span aria-hidden="true">·</span>
          <span>Сетка: {gridStepMm === 0 ? 'выкл' : `${gridStepMm}мм`}</span>
          {selectedEntity && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-900 font-medium">
                {selectedEntity.w}×{selectedEntity.h}×{selectedEntity.d} мм (X:{selectedEntity.x} Y:{selectedEntity.y} Z:{selectedEntity.z})
              </span>
            </>
          )}
        </div>
      </div>
    </footer>
  );
};
