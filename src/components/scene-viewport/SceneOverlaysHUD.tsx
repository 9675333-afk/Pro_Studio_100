import React from 'react';
import { SectionConfig } from '../../types/furniture';
import { ScenarioTransitionState } from '../../types/recording';
import { UNIFIED_DIM_TOOLS, UNIFIED_DIM_TOOL_MAP } from '../../utils/dimTools';
import { playToolExitClick } from '../../utils/soundFx';
import { SceneViewportProps } from './sceneViewportTypes';

interface SceneOverlaysHUDProps {
  materialDropHint: string | null;
  dimensionToolActive: boolean;
  dimToolMode?: SceneViewportProps['dimToolMode'];
  dimDraftInfo: { step: 1 | 2 | 3; distMm?: number; count?: number } | null;
  onToggleDimensionTool?: SceneViewportProps['onToggleDimensionTool'];
  selectedDimId: string | null;
  onDeleteCustomDimension?: SceneViewportProps['onDeleteCustomDimension'];
  onClearSelectedDim: () => void;
  section: SectionConfig;
  webglError: string | null;
  scenarioTransition: ScenarioTransitionState;
}

export const SceneOverlaysHUD: React.FC<SceneOverlaysHUDProps> = ({
  materialDropHint,
  dimensionToolActive,
  dimToolMode,
  dimDraftInfo,
  onToggleDimensionTool,
  selectedDimId,
  onDeleteCustomDimension,
  onClearSelectedDim,
  section,
  webglError,
  scenarioTransition,
}) => {
  return (
    <>
      {materialDropHint && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-blue-300 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-md">
          Назначить текстуру: {materialDropHint}
        </div>
      )}

      {dimensionToolActive && (() => {
        const mode = dimToolMode ?? 'linear';
        const def = UNIFIED_DIM_TOOL_MAP[mode] ?? UNIFIED_DIM_TOOLS[0];
        const hint =
          mode === 'rapid-overall' || mode === 'rapid-interior'
            ? def.hint3D
            : dimDraftInfo?.step === 3
              ? 'Клик 3 — вынос размера (ПКМ — отмена)'
              : dimDraftInfo?.step === 2
                ? `Длина: ${dimDraftInfo.distMm ?? 0} мм (ПКМ — сброс)`
                : def.hint3D;
        return (
          <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 shadow-lg">
            <span className="rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
              {def.short}
            </span>
            <span className="text-slate-600 whitespace-nowrap">{hint}</span>
            <button
              type="button"
              onClick={() => {
                onToggleDimensionTool?.(false);
                playToolExitClick();
              }}
              title="Выйти в режим выбора (или ПКМ / 2×ЛКМ)"
              className="ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              Выход
            </button>
          </div>
        );
      })()}

      {selectedDimId && !dimensionToolActive && (
        <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 shadow-md">
          <span>Размер выбран — потяните его за линию или</span>
          <button
            type="button"
            onClick={() => {
              onDeleteCustomDimension?.(selectedDimId);
              onClearSelectedDim();
            }}
            className="rounded bg-red-50 px-2 py-0.5 font-semibold text-red-700 hover:bg-red-100"
          >
            Удалить
          </button>
          <button
            type="button"
            onClick={onClearSelectedDim}
            className="text-slate-400 hover:text-slate-700"
          >
            ×
          </button>
        </div>
      )}

      {section.enabled && section.mode === 'plane' && section.pickPlaneActive && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-sky-400 bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
          Кликните в 3D по стене или грани модуля, чтобы задать плоскость (также Shift+клик в 3D)
        </div>
      )}

      {section.enabled && section.mode === 'local' && section.pickCenterActive && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-sky-400 bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
          Кликните в 3D-сцене, чтобы задать центр местного сечения (также Shift+клик в 3D)
        </div>
      )}

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6">
          <div className="max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow-sm">
            <p className="text-base font-semibold text-slate-900">Ошибка 3D-рендеринга</p>
            <p className="mt-2 text-sm text-slate-600">{webglError}</p>
          </div>
        </div>
      )}

      {scenarioTransition.barsRatio > 0.005 && (
        <div className="pointer-events-none fixed inset-0 z-40">
          <div
            className="absolute top-0 left-0 right-0 bg-black"
            style={{ height: `${(scenarioTransition.barsRatio * 11.5).toFixed(2)}%` }}
          />
          <div
            className="absolute bottom-0 left-0 right-0 bg-black"
            style={{ height: `${(scenarioTransition.barsRatio * 11.5).toFixed(2)}%` }}
          />
        </div>
      )}

      {scenarioTransition.alpha > 0.005 && (
        <div className="pointer-events-none fixed inset-0 z-40">
          {scenarioTransition.effect === 'fade-black' && (
            <div
              className="absolute inset-0 bg-slate-950"
              style={{ opacity: scenarioTransition.alpha }}
            />
          )}
          {scenarioTransition.effect === 'fade-white' && (
            <div
              className="absolute inset-0 bg-amber-50"
              style={{ opacity: scenarioTransition.alpha }}
            />
          )}
          {scenarioTransition.effect === 'flash-glint' && (
            <div
              className="absolute inset-0"
              style={{
                opacity: scenarioTransition.alpha,
                background:
                  'radial-gradient(circle at 52% 45%, rgba(255,252,235,0.96) 0%, rgba(255,241,196,0.58) 42%, rgba(255,235,180,0) 82%)',
              }}
            />
          )}
          {scenarioTransition.effect === 'iris' && (
            <div
              className="absolute inset-0"
              style={{
                background: `radial-gradient(circle at center, rgba(2,6,23,0) ${Math.max(
                  0,
                  (1 - scenarioTransition.alpha) * 76,
                ).toFixed(1)}%, rgba(2,6,23,${Math.min(
                  1,
                  scenarioTransition.alpha * 1.15,
                ).toFixed(3)}) ${Math.max(
                  1,
                  (1 - scenarioTransition.alpha) * 95,
                ).toFixed(1)}%)`,
              }}
            />
          )}
          {scenarioTransition.effect === 'curtain-wipe' && (
            <>
              <div
                className="absolute top-0 bottom-0 left-0 bg-slate-950"
                style={{ width: `${(scenarioTransition.alpha * 50.5).toFixed(2)}%` }}
              />
              <div
                className="absolute top-0 bottom-0 right-0 bg-slate-950"
                style={{ width: `${(scenarioTransition.alpha * 50.5).toFixed(2)}%` }}
              />
            </>
          )}
        </div>
      )}
    </>
  );
};
