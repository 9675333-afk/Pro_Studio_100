import React from 'react';
import { CustomDimension, DrawingLineSettings } from '../../types/furniture';
import { UNIFIED_DIM_TOOLS } from '../../utils/dimTools';
import { DrawingToolMode } from './drawingSheetTypes';

interface DrawingContextMenu2DProps {
  pos: { x: number; y: number } | null;
  activeTool: DrawingToolMode;
  selectedDimId: string | null;
  selectedCalloutId: string | null;
  customDimensions: CustomDimension[];
  lineSettings: DrawingLineSettings;
  onClose: () => void;
  onResetActiveToolState: () => void;
  onSetToolUnified: (tool: DrawingToolMode) => void;
  onDeleteCustomDimension: (id: string) => void;
  onDeleteDrawingDimension: (id: string) => void;
  onClearSelectedDimId: () => void;
  onEditSelectedCallout: (id: string, x: number, y: number) => void;
  onDeleteSelectedCallout: (id: string) => void;
  onFitToSheet: () => void;
  onResetViewPositions: () => void;
  onOpenSettings: () => void;
  onChangeLineSettings: (next: DrawingLineSettings) => void;
}

export const DrawingContextMenu2D: React.FC<DrawingContextMenu2DProps> = ({
  pos,
  activeTool,
  selectedDimId,
  selectedCalloutId,
  customDimensions,
  lineSettings,
  onClose,
  onResetActiveToolState,
  onSetToolUnified,
  onDeleteCustomDimension,
  onDeleteDrawingDimension,
  onClearSelectedDimId,
  onEditSelectedCallout,
  onDeleteSelectedCallout,
  onFitToSheet,
  onResetViewPositions,
  onOpenSettings,
  onChangeLineSettings,
}) => {
  if (!pos) return null;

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
        className="absolute w-64 rounded-lg border border-slate-200 bg-white p-1.5 text-xs shadow-2xl"
        style={{
          left: Math.max(8, Math.min(window.innerWidth - 268, pos.x)),
          top: Math.max(8, Math.min(window.innerHeight - 360, pos.y)),
        }}
      >
        <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Инструменты чертежа (Q — круг)
        </div>
        <div className="grid grid-cols-3 gap-1 px-1 pb-1.5">
          {(
            [
              { id: 'select', label: 'Выбор' },
              { id: 'pan', label: 'Рука' },
              { id: 'callout', label: 'Выноска' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onResetActiveToolState();
                onSetToolUnified(item.id);
                onClose();
              }}
              className={`rounded px-2 py-1 text-[11px] font-medium ${
                activeTool === item.id
                  ? 'bg-slate-800 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="border-t border-slate-100 px-2 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Размеры (2D и 3D)
        </div>
        <div className="grid grid-cols-2 gap-1 px-1 pb-1.5">
          {UNIFIED_DIM_TOOLS.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                onResetActiveToolState();
                onSetToolUnified(tool.id);
                onClose();
              }}
              className={`rounded px-2 py-1 text-left text-[11px] font-medium ${
                activeTool === tool.id
                  ? 'bg-orange-600 text-white'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tool.short}
            </button>
          ))}
        </div>

        {selectedDimId && (
          <div className="border-t border-slate-100 px-1 py-1">
            <button
              type="button"
              onClick={() => {
                if (customDimensions.some((cd) => cd.id === selectedDimId)) {
                  onDeleteCustomDimension(selectedDimId);
                } else {
                  onDeleteDrawingDimension(selectedDimId);
                }
                onClearSelectedDimId();
                onClose();
              }}
              className="w-full rounded bg-red-50 px-2 py-1 text-left font-semibold text-red-700 hover:bg-red-100"
            >
              Удалить выбранный размер (Del)
            </button>
          </div>
        )}

        {selectedCalloutId && (
          <div className="flex flex-col gap-1 border-t border-slate-100 px-1 py-1">
            <button
              type="button"
              onClick={() => {
                onEditSelectedCallout(selectedCalloutId, pos.x, pos.y);
                onClose();
              }}
              className="w-full rounded bg-orange-50 px-2 py-1 text-left font-semibold text-orange-800 hover:bg-orange-100"
            >
              Редактировать выноску
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteSelectedCallout(selectedCalloutId);
                onClose();
              }}
              className="w-full rounded bg-red-50 px-2 py-1 text-left font-semibold text-red-700 hover:bg-red-100"
            >
              Удалить выноску (Del)
            </button>
          </div>
        )}

        <div className="border-t border-slate-100 px-1 pt-1.5 pb-1 flex flex-col gap-1">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                onFitToSheet();
                onClose();
              }}
              className="flex-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
            >
              Вписать в экран
            </button>
            <button
              type="button"
              onClick={() => {
                onResetViewPositions();
                onClose();
              }}
              className="flex-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
            >
              Сброс видов
            </button>
          </div>
          <div className="flex items-center justify-between gap-1 pt-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="flex-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              Настройки...
            </button>
            <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[10px] text-slate-600">
              <input
                type="checkbox"
                checked={Boolean(lineSettings.useRadialMenu)}
                onChange={(e) =>
                  onChangeLineSettings({ ...lineSettings, useRadialMenu: e.target.checked })
                }
              />
              <span>По умолчанию круг</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
