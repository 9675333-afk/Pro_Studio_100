import React from 'react';
import { DimToolMode, LocalCutShape, SectionConfig } from '../../types/furniture';
import {
  ContextMenuState,
  DIM_MODE_OPTIONS,
  RadialMenuState,
  SceneViewportProps,
} from './sceneViewportTypes';

interface SceneContextMenuProps {
  contextMenu: ContextMenuState;
  section: SectionConfig;
  dimensionToolActive: boolean;
  dimToolMode?: DimToolMode;
  selectedDimId: string | null;
  savedSectionCount?: number;
  useRadialMenu?: boolean;
  onClose: () => void;
  onSwitchToRadial: (radial: RadialMenuState) => void;
  onDeleteCustomDimension?: SceneViewportProps['onDeleteCustomDimension'];
  onClearSelectedDim: () => void;
  onDuplicateModule?: SceneViewportProps['onDuplicateModule'];
  onRotateModule?: SceneViewportProps['onRotateModule'];
  onDeleteModule?: SceneViewportProps['onDeleteModule'];
  onDeleteFeature?: SceneViewportProps['onDeleteFeature'];
  onUpdateSection: SceneViewportProps['onUpdateSection'];
  onChangeDimToolMode?: SceneViewportProps['onChangeDimToolMode'];
  onToggleDimensionTool?: SceneViewportProps['onToggleDimensionTool'];
  onCaptureSectionSnapshot?: SceneViewportProps['onCaptureSectionSnapshot'];
  onToggleRadialMenu?: SceneViewportProps['onToggleRadialMenu'];
}

export const SceneContextMenu: React.FC<SceneContextMenuProps> = ({
  contextMenu,
  section,
  dimensionToolActive,
  dimToolMode,
  selectedDimId,
  savedSectionCount,
  useRadialMenu,
  onClose,
  onSwitchToRadial,
  onDeleteCustomDimension,
  onClearSelectedDim,
  onDuplicateModule,
  onRotateModule,
  onDeleteModule,
  onDeleteFeature,
  onUpdateSection,
  onChangeDimToolMode,
  onToggleDimensionTool,
  onCaptureSectionSnapshot,
  onToggleRadialMenu,
}) => {
  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="cad-scroll fixed max-h-[85vh] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-800 shadow-2xl"
        style={{
          left: Math.min(window.innerWidth - 296, Math.max(8, contextMenu.x)),
          top: Math.min(window.innerHeight - 420, Math.max(8, contextMenu.y)),
        }}
      >
        {/* Header + Radial Switch */}
        <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5">
          <span className="font-bold text-slate-900">
            {contextMenu.targetType === 'dim'
              ? 'Выбранный размер'
              : contextMenu.targetType === 'module'
                ? 'Действия с модулем'
                : contextMenu.targetType === 'feature'
                  ? 'Элемент помещения'
                  : '3D-сцена'}
          </span>
          <button
            type="button"
            onClick={() => {
              const { x, y, targetType, targetId, worldPt, hitNormal } = contextMenu;
              onClose();
              onSwitchToRadial({ x, y, targetType, targetId, worldPt, hitNormal });
            }}
            className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
          >
            Круговое меню
          </button>
        </div>

        {/* Target-Specific Selective Deletion & Actions */}
        {contextMenu.targetType === 'dim' && contextMenu.targetId && (
          <div className="mb-2 flex flex-col gap-1 border-b border-slate-100 pb-2">
            <button
              type="button"
              onClick={() => {
                onDeleteCustomDimension?.(contextMenu.targetId!);
                if (selectedDimId === contextMenu.targetId) onClearSelectedDim();
                onClose();
              }}
              className="rounded-md bg-red-50 px-2.5 py-1.5 text-left font-semibold text-red-700 hover:bg-red-100"
            >
              Удалить этот размер
            </button>
          </div>
        )}

        {contextMenu.targetType === 'module' && contextMenu.targetId && (
          <div className="mb-2 flex flex-col gap-1 border-b border-slate-100 pb-2">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  onDuplicateModule?.(contextMenu.targetId!);
                  onClose();
                }}
                className="rounded border border-slate-200 px-2 py-1 text-left hover:bg-slate-50"
              >
                Дублировать
              </button>
              <button
                type="button"
                onClick={() => {
                  onRotateModule?.(contextMenu.targetId!, 90);
                  onClose();
                }}
                className="rounded border border-slate-200 px-2 py-1 text-left hover:bg-slate-50"
              >
                Повернуть +90°
              </button>
            </div>
            {contextMenu.worldPt && (
              <button
                type="button"
                onClick={() => {
                  onUpdateSection({
                    enabled: true,
                    mode: 'local',
                    localCenter: contextMenu.worldPt!,
                    pickCenterActive: false,
                  });
                  onClose();
                }}
                className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-left font-medium text-sky-800 hover:bg-sky-100"
              >
                Поставить местное сечение здесь
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDeleteModule?.(contextMenu.targetId!);
                onClose();
              }}
              className="rounded-md bg-red-50 px-2.5 py-1.5 text-left font-semibold text-red-700 hover:bg-red-100"
            >
              Удалить модуль
            </button>
          </div>
        )}

        {contextMenu.targetType === 'feature' && contextMenu.targetId && (
          <div className="mb-2 flex flex-col gap-1 border-b border-slate-100 pb-2">
            <button
              type="button"
              onClick={() => {
                onDeleteFeature?.(contextMenu.targetId!);
                onClose();
              }}
              className="rounded-md bg-red-50 px-2.5 py-1.5 text-left font-semibold text-red-700 hover:bg-red-100"
            >
              Удалить элемент помещения
            </button>
          </div>
        )}

        {/* Dimension Tools inside Context Menu */}
        <div className="mb-2 border-b border-slate-100 pb-2">
          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>Размеры в 3D</span>
            {dimensionToolActive && (
              <button
                type="button"
                onClick={() => {
                  onToggleDimensionTool?.(false);
                  onClose();
                }}
                className="text-[10px] font-semibold text-red-600 hover:underline"
              >
                Отключить
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {DIM_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeDimToolMode?.(opt.id);
                  onToggleDimensionTool?.(true);
                  onClose();
                }}
                className={`rounded border px-2 py-1 text-left text-[11px] transition-colors ${
                  dimensionToolActive && (dimToolMode ?? 'linear') === opt.id
                    ? 'border-orange-400 bg-orange-50 font-semibold text-orange-800'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.short}
              </button>
            ))}
          </div>
        </div>

        {/* Embedded Local Section / Plane Section Settings */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-800">Настройки разреза и сечения</span>
            <label className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-sky-700">
              <input
                type="checkbox"
                checked={section.enabled}
                onChange={(e) =>
                  onUpdateSection({
                    enabled: e.target.checked,
                    localCenter:
                      e.target.checked && contextMenu.worldPt
                        ? contextMenu.worldPt
                        : section.localCenter,
                  })
                }
              />
              <span>Вкл</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() =>
                onUpdateSection({
                  enabled: true,
                  mode: 'plane',
                  pickCenterActive: false,
                })
              }
              className={`rounded py-1 text-[11px] font-medium ${
                section.mode === 'plane'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              Плоскость
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSection({
                  enabled: true,
                  mode: 'local',
                  localCenter: contextMenu.worldPt ?? section.localCenter,
                  pickPlaneActive: false,
                })
              }
              className={`rounded py-1 text-[11px] font-medium ${
                section.mode === 'local'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              Местное сечение
            </button>
          </div>

          {section.mode === 'local' ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-sky-100 bg-sky-50/70 p-2">
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['sphere', 'Сфера'],
                    ['box', 'Куб'],
                    ['cylinder', 'Цилиндр'],
                  ] as Array<[LocalCutShape, string]>
                ).map(([sh, lbl]) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => onUpdateSection({ enabled: true, mode: 'local', localShape: sh })}
                    className={`rounded py-0.5 text-[11px] font-medium ${
                      section.localShape === sh
                        ? 'bg-sky-600 text-white'
                        : 'bg-white text-slate-700 hover:bg-sky-100'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span>Диаметр / размер:</span>
                <span className="font-mono-num font-bold text-sky-800">
                  {section.localDiameterMm} мм
                </span>
              </div>
              <input
                type="range"
                min={200}
                max={3000}
                step={20}
                value={section.localDiameterMm}
                onChange={(e) =>
                  onUpdateSection({
                    enabled: true,
                    mode: 'local',
                    localDiameterMm: Number(e.target.value),
                  })
                }
                className="w-full accent-sky-600"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-1 text-[11px]">
                  <input
                    type="checkbox"
                    checked={section.showContours}
                    onChange={(e) => onUpdateSection({ showContours: e.target.checked })}
                  />
                  <span>Лёгкие контуры</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSection({
                      enabled: true,
                      mode: 'local',
                      pickCenterActive: true,
                    });
                    onClose();
                  }}
                  className="rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-800 hover:bg-sky-100"
                >
                  Указать центр
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 rounded-lg border border-sky-100 bg-sky-50/70 p-2">
              <div className="flex items-center justify-between text-[11px]">
                <span>Смещение плоскости:</span>
                <span className="font-mono-num font-bold text-sky-800">
                  {section.planeOffsetMm} мм
                </span>
              </div>
              <input
                type="range"
                min={-2500}
                max={2500}
                step={10}
                value={section.planeOffsetMm}
                onChange={(e) =>
                  onUpdateSection({
                    enabled: true,
                    mode: 'plane',
                    planeOffsetMm: Number(e.target.value),
                  })
                }
                className="w-full accent-sky-600"
              />
              <button
                type="button"
                onClick={() => {
                  onUpdateSection({
                    enabled: true,
                    mode: 'plane',
                    pickPlaneActive: true,
                  });
                  onClose();
                }}
                className="rounded border border-sky-300 bg-white px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
              >
                Указать по грани / стене
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-1 pt-1">
            <button
              type="button"
              onClick={() => {
                onCaptureSectionSnapshot?.();
                onClose();
              }}
              className="flex-1 rounded bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
            >
              В чертежи {savedSectionCount ? `(${savedSectionCount})` : ''}
            </button>
            <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[10px] text-slate-600">
              <input
                type="checkbox"
                checked={Boolean(useRadialMenu)}
                onChange={() => onToggleRadialMenu?.()}
              />
              <span>По умолчанию круг</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
