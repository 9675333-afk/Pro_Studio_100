import React from 'react';
import {
  Copy,
  Link2,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  CustomDimension,
  DrawingCallout,
  DrawingCalloutSource,
  DrawingDimension,
  DrawingDocType,
  RoomConfig,
  SceneModule,
} from '../../types/furniture';
import { ResizeDirections, computeDirectionalResizePatch } from '../../utils/mathEval';
import {
  playDimensionCascadeNote,
  playDimensionCompleteChime,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
} from '../../utils/soundFx';
import { MathNumberInput } from '../MathNumberInput';
import { ResizeDirectionBar, ResizeDirectionSummary } from '../ResizeDirectionControl';
import {
  EditingCalloutState,
  LoupeTargetState,
  PendingCalloutState,
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  RoomBoundsMm,
} from './drawingSheetTypes';

interface DrawingOverlaysProps {
  showLoupe: boolean;
  loupeTarget: LoupeTargetState | null;
  pointerRelWrap: { x: number; y: number } | null;
  loupeHalfMm: number;
  pendingCallout: PendingCalloutState | null;
  calloutCustomText: string;
  calloutCircleBadge: boolean;
  onClosePendingCallout: () => void;
  onChangeCalloutCustomText: (text: string) => void;
  onChangeCalloutCircleBadge: (checked: boolean) => void;
  onCommitCalloutChoice: (source: DrawingCalloutSource, textValue: string) => void;
  editingCallout: DrawingCallout | null;
  editingCalloutPos: EditingCalloutState | null;
  onCloseEditingCallout: () => void;
  onUpdateDrawingCallout?: (id: string, patch: Partial<DrawingCallout>) => void;
  onDeleteDrawingCallout: (id: string) => void;
  pendingInteriorPrompt: PendingInteriorPromptState | null;
  interiorIncludeCrossed: boolean;
  onChangeInteriorIncludeCrossed: (checked: boolean) => void;
  onSetPendingInteriorPrompt: (state: PendingInteriorPromptState | null) => void;
  pendingRowLevelPrompt: PendingRowLevelPromptState | null;
  onSetPendingRowLevelPrompt: (state: PendingRowLevelPromptState | null) => void;
  cascadeRafRef: React.MutableRefObject<number>;
  onSetRapidCascadeDims: React.Dispatch<React.SetStateAction<DrawingDimension[]>>;
  scaleFactor: number;
  onAddDrawingCallout: (callout: DrawingCallout) => void;
  onAddCustomDimension: (
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
    extra?: Partial<Omit<CustomDimension, 'id' | 'p1' | 'p2'>>,
  ) => void;
  onAddCustomDimensionsBatch?: (dims: Array<Omit<CustomDimension, 'id'>>) => string[] | void;
  onAddDrawingDimensionsBatch?: (dims: DrawingDimension[]) => void;
  onAddDrawingDimension: (dim: DrawingDimension) => void;
  selectedMod: SceneModule | null;
  docType: DrawingDocType;
  room: RoomConfig;
  bounds: RoomBoundsMm;
  moduleInteraction?: boolean;
  onToggleModuleInteraction?: () => void;
  resizeDirs: ResizeDirections;
  onChangeResizeDirs: React.Dispatch<React.SetStateAction<ResizeDirections>>;
  onSelectModId: (id: string | null) => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onDuplicateModule?: (id: string) => void;
  onDeleteModule?: (id: string) => void;
}

export const DrawingOverlays: React.FC<DrawingOverlaysProps> = ({
  showLoupe,
  loupeTarget,
  pointerRelWrap,
  loupeHalfMm,
  pendingCallout,
  calloutCustomText,
  calloutCircleBadge,
  onClosePendingCallout,
  onChangeCalloutCustomText,
  onChangeCalloutCircleBadge,
  onCommitCalloutChoice,
  editingCallout,
  editingCalloutPos,
  onCloseEditingCallout,
  onUpdateDrawingCallout,
  onDeleteDrawingCallout,
  pendingInteriorPrompt,
  interiorIncludeCrossed,
  onChangeInteriorIncludeCrossed,
  onSetPendingInteriorPrompt,
  pendingRowLevelPrompt,
  onSetPendingRowLevelPrompt,
  cascadeRafRef,
  onSetRapidCascadeDims,
  scaleFactor,
  onAddDrawingCallout,
  onAddCustomDimension,
  onAddCustomDimensionsBatch,
  onAddDrawingDimensionsBatch,
  onAddDrawingDimension,
  selectedMod,
  docType,
  room,
  bounds,
  moduleInteraction,
  onToggleModuleInteraction,
  resizeDirs,
  onChangeResizeDirs,
  onSelectModId,
  onUpdateModule,
  onDuplicateModule,
  onDeleteModule,
}) => {
  return (
    <>
      {/* Centered 4x CAD Snap Magnifier Loupe right under cursor (translucent glass lens) */}
      {showLoupe && loupeTarget && pointerRelWrap && (
        <div
          className="pointer-events-none absolute z-30 flex flex-col items-center print:hidden"
          style={{
            left: pointerRelWrap.x,
            top: pointerRelWrap.y,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <div className="h-28 w-28 overflow-hidden rounded-full border-2 border-blue-600/75 bg-white/35 backdrop-blur-[0.5px] shadow-xl ring-1 ring-white/75">
            <svg
              viewBox={`${loupeTarget.sx - loupeHalfMm} ${loupeTarget.sy - loupeHalfMm} ${loupeHalfMm * 2} ${loupeHalfMm * 2}`}
              className="h-full w-full"
            >
              <use href="#drawing-sheet-scene" opacity={0.78} />
              <line
                x1={loupeTarget.sx - loupeHalfMm}
                y1={loupeTarget.sy}
                x2={loupeTarget.sx + loupeHalfMm}
                y2={loupeTarget.sy}
                stroke="#ef4444"
                strokeWidth={0.14}
                strokeDasharray="0.8 0.5"
                opacity={0.9}
              />
              <line
                x1={loupeTarget.sx}
                y1={loupeTarget.sy - loupeHalfMm}
                x2={loupeTarget.sx}
                y2={loupeTarget.sy + loupeHalfMm}
                stroke="#ef4444"
                strokeWidth={0.14}
                strokeDasharray="0.8 0.5"
                opacity={0.9}
              />
              <circle
                cx={loupeTarget.sx}
                cy={loupeTarget.sy}
                r={loupeTarget.snapped ? 1.0 : 0.6}
                fill={loupeTarget.snapped ? 'rgba(234, 88, 12, 0.28)' : 'none'}
                stroke={loupeTarget.snapped ? '#ea580c' : '#2563eb'}
                strokeWidth={0.24}
              />
            </svg>
          </div>
          <div
            className={`mt-1 rounded px-2 py-0.5 text-[10px] font-semibold shadow ${
              loupeTarget.snapped
                ? 'bg-orange-600/90 text-white'
                : 'bg-slate-800/85 text-white'
            }`}
          >
            {loupeTarget.label}
          </div>
        </div>
      )}

      {/* Interactive Callout Shelf Popover */}
      {pendingCallout && (
        <div
          className="fixed z-50 w-64 rounded-xl border border-emerald-200 bg-white p-2.5 text-xs shadow-2xl print:hidden"
          style={{
            left: Math.min(window.innerWidth - 270, Math.max(12, pendingCallout.clientX + 8)),
            top: Math.min(window.innerHeight - 250, Math.max(12, pendingCallout.clientY - 12)),
          }}
        >
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
            <span className="font-bold text-slate-900">Выноска на полку</span>
            <button
              type="button"
              onClick={onClosePendingCallout}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() =>
                onCommitCalloutChoice(
                  'partName',
                  pendingCallout.partName || 'Панель корпуса',
                )
              }
              className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50"
            >
              <span className="font-medium text-slate-700">Наименование панели</span>
              <span className="max-w-28 truncate font-mono-num text-[11px] text-blue-700">
                {pendingCallout.partName || 'Панель'}
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onCommitCalloutChoice('position', pendingCallout.partPosition || '1')
                }
                className="flex flex-1 items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50"
              >
                <span className="font-medium text-slate-700">Номер (позиция)</span>
                <span className="font-mono-num font-bold text-blue-700">
                  №{pendingCallout.partPosition || '1'}
                </span>
              </button>
              <label
                className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-1.5 py-1.5 text-[10px] text-slate-600"
                title="Отобразить номер в кружке"
              >
                <input
                  type="checkbox"
                  checked={calloutCircleBadge}
                  onChange={(e) => onChangeCalloutCircleBadge(e.target.checked)}
                />
                <span>(○)</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() =>
                onCommitCalloutChoice(
                  'material',
                  pendingCallout.materialName || 'ЛДСП 16 мм',
                )
              }
              className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50"
            >
              <span className="font-medium text-slate-700">Материал</span>
              <span className="max-w-28 truncate text-[11px] text-blue-700">
                {pendingCallout.materialName || 'ЛДСП 16 мм'}
              </span>
            </button>

            <div className="mt-1 border-t border-slate-100 pt-1.5">
              <div className="mb-1 text-[11px] font-medium text-slate-500">Вписать своё:</div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={calloutCustomText}
                  onChange={(e) => onChangeCalloutCustomText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onCommitCalloutChoice('custom', calloutCustomText);
                  }}
                  placeholder="Свой текст выноски..."
                  className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => onCommitCalloutChoice('custom', calloutCustomText)}
                  className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                >
                  ОК
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Callout Inline Editor Popover */}
      {editingCallout && editingCalloutPos && (
        <div
          className="fixed z-50 w-68 rounded-xl border border-orange-200 bg-white p-2.5 text-xs shadow-2xl print:hidden"
          style={{
            left: Math.min(window.innerWidth - 284, Math.max(12, editingCalloutPos.clientX + 8)),
            top: Math.min(window.innerHeight - 250, Math.max(12, editingCalloutPos.clientY - 12)),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
            <span className="font-bold text-slate-900">Редактировать выноску</span>
            <button
              type="button"
              onClick={onCloseEditingCallout}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-col gap-2">
            <input
              type="text"
              value={editingCallout.text}
              onChange={(e) =>
                onUpdateDrawingCallout?.(editingCallout.id, {
                  text: e.target.value,
                  sourceKind: 'custom',
                })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault();
                  onCloseEditingCallout();
                }
              }}
              placeholder="Текст выноски..."
              className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-orange-400 focus:bg-white focus:outline-none"
              autoFocus
            />

            {(editingCallout.partName || editingCallout.partPosition || editingCallout.materialName) && (
              <div className="flex flex-wrap gap-1">
                {editingCallout.partName && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDrawingCallout?.(editingCallout.id, {
                        text: editingCallout.partName!,
                        sourceKind: 'partName',
                        isCircleBadge: false,
                      })
                    }
                    className="max-w-full truncate rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                  >
                    {editingCallout.partName}
                  </button>
                )}
                {editingCallout.partPosition && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDrawingCallout?.(editingCallout.id, {
                        text: editingCallout.partPosition!,
                        sourceKind: 'position',
                      })
                    }
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-num text-[10px] font-bold text-blue-700 hover:border-blue-300 hover:bg-blue-50"
                  >
                    №{editingCallout.partPosition}
                  </button>
                )}
                {editingCallout.materialName && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDrawingCallout?.(editingCallout.id, {
                        text: editingCallout.materialName!,
                        sourceKind: 'material',
                        isCircleBadge: false,
                      })
                    }
                    className="max-w-full truncate rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                  >
                    {editingCallout.materialName}
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 pt-1.5">
              <label
                className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[10px] text-slate-700 hover:bg-slate-50"
                title="Отобразить в кружке"
              >
                <input
                  type="checkbox"
                  checked={Boolean(editingCallout.isCircleBadge)}
                  onChange={(e) =>
                    onUpdateDrawingCallout?.(editingCallout.id, {
                      isCircleBadge: e.target.checked,
                    })
                  }
                />
                <span>(○)</span>
              </label>

              <button
                type="button"
                onClick={() =>
                  onUpdateDrawingCallout?.(editingCallout.id, {
                    shelfDir: editingCallout.shelfDir === 'right' ? 'left' : 'right',
                  })
                }
                className="rounded border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                title="Переключить направление полки"
              >
                Полка {editingCallout.shelfDir === 'right' ? '→' : '←'}
              </button>

              <button
                type="button"
                onClick={() => {
                  onDeleteDrawingCallout(editingCallout.id);
                  onCloseEditingCallout();
                }}
                className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700 hover:bg-red-100"
                title="Удалить выноску"
              >
                Удалить
              </button>

              <button
                type="button"
                onClick={onCloseEditingCallout}
                className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                Готово
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rapid Interior Fill Crossed-Element Thickness Callouts & Neighbor Cascade Prompt */}
      {pendingInteriorPrompt && (
        <div
          className="fixed z-40 w-80 rounded-xl border border-teal-200 bg-white p-3 text-xs shadow-2xl print:hidden"
          style={{
            left: Math.min(window.innerWidth - 332, Math.max(12, pendingInteriorPrompt.clientX + 12)),
            top: Math.min(window.innerHeight - 200, Math.max(12, pendingInteriorPrompt.clientY + 12)),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">
              {pendingInteriorPrompt.neighbors.length > 0
                ? 'Проставить внутренние размеры в соседних модулях?'
                : 'Проставить размеры пересечённых элементов?'}
            </span>
            <button
              type="button"
              onClick={() => onSetPendingInteriorPrompt(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {pendingInteriorPrompt.neighbors.length > 0 ? (
            <>
              <p className="mb-2 text-[11px] text-slate-600">
                Найдено соседних модулей в ряду: <span className="font-semibold text-teal-700">{pendingInteriorPrompt.neighbors.length}</span>. Построить каскадно по их полкам и перегородкам?
              </p>
              {pendingInteriorPrompt.crossedElements.length > 0 && (
                <label className="mb-2.5 flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={interiorIncludeCrossed}
                    onChange={(e) => onChangeInteriorIncludeCrossed(e.target.checked)}
                  />
                  <span>
                    Вынести толщину пересечённых полок/стоек ({pendingInteriorPrompt.crossedElements.length})
                  </span>
                </label>
              )}
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetPendingInteriorPrompt(null)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const promptData = pendingInteriorPrompt;
                    const includeCrossed = interiorIncludeCrossed;
                    onSetPendingInteriorPrompt(null);

                    if (includeCrossed) {
                      promptData.crossedElements.forEach((el, idx) => {
                        onAddDrawingCallout({
                          id: `call_int_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
                          docType: promptData.docType,
                          moduleId: promptData.docType === 'assembly' ? promptData.moduleId : undefined,
                          view: promptData.view,
                          viewPart: promptData.viewPart,
                          anchorOffsetDx: promptData.anchorOffsetDx,
                          anchorOffsetDy: promptData.anchorOffsetDy,
                          anchorX: el.anchorX,
                          anchorY: el.anchorY,
                          shelfX: el.shelfX,
                          shelfY: el.shelfY,
                          shelfDir: el.shelfDir,
                          text: el.text,
                          sourceKind: 'custom',
                          partName: el.partName,
                        });
                      });
                    }

                    const projFn = promptData.projectFn;
                    const effScale = promptData.scale || scaleFactor;
                    const viewKey = promptData.view || 'front';
                    if (!projFn || promptData.neighbors.length === 0) return;

                    const previewDims: DrawingDimension[] = [];
                    const customBatch: Array<Omit<CustomDimension, 'id'>> = [];

                    promptData.neighbors.forEach((n, nIdx) => {
                      n.segments.forEach((seg, sIdx) => {
                        const s1 = projFn(seg.p1);
                        const s2 = projFn(seg.p2);
                        const lenReal = Math.round(
                          Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y, seg.p2.z - seg.p1.z),
                        );
                        if (lenReal < 6) return;
                        previewDims.push({
                          id: `gdim_int_cas_${nIdx}_${sIdx}`,
                          docType: promptData.docType,
                          kind: 'linear',
                          view: viewKey,
                          points: [
                            { sx: s1.sx, sy: s1.sy, p3: seg.p1 },
                            { sx: s2.sx, sy: s2.sy, p3: seg.p2 },
                          ],
                          offsetMm: 0,
                          axisLock: 'auto',
                          paperPerRealMm: effScale,
                          customText: `${lenReal}`,
                        });
                        customBatch.push({
                          p1: seg.p1,
                          p2: seg.p2,
                          kind: 'linear',
                          offsetVec: n.offsetVec,
                          offsetMm: 0,
                          moduleId: n.moduleId,
                          isInterior: true,
                        });
                      });
                    });

                    if (previewDims.length === 0) return;
                    if (cascadeRafRef.current) cancelAnimationFrame(cascadeRafRef.current);

                    const startBase = performance.now();
                    const staggerMs = 65;
                    const durationMs = 150;
                    const played = new Array<boolean>(previewDims.length).fill(false);

                    const tick = () => {
                      const now = performance.now();
                      let allDone = true;
                      const visibleAnimated: DrawingDimension[] = [];

                      previewDims.forEach((td, idx) => {
                        const st = startBase + idx * staggerMs;
                        if (now >= st) {
                          if (!played[idx]) {
                            played[idx] = true;
                            playInteriorCascadeNote(idx, previewDims.length);
                          }
                          const t = Math.min(1, (now - st) / durationMs);
                          if (t < 1) allDone = false;
                          visibleAnimated.push(td);
                        } else {
                          allDone = false;
                        }
                      });

                      onSetRapidCascadeDims(visibleAnimated);

                      if (!allDone) {
                        cascadeRafRef.current = requestAnimationFrame(tick);
                      } else {
                        cascadeRafRef.current = 0;
                        onSetRapidCascadeDims([]);
                        playInteriorCompleteChime();
                        if (onAddCustomDimensionsBatch) {
                          onAddCustomDimensionsBatch(customBatch);
                        } else {
                          customBatch.forEach((b) =>
                            onAddCustomDimension(b.p1, b.p2, {
                              kind: b.kind,
                              offsetVec: b.offsetVec,
                              offsetMm: b.offsetMm,
                              moduleId: b.moduleId,
                              isInterior: true,
                            }),
                          );
                        }
                      }
                    };

                    cascadeRafRef.current = requestAnimationFrame(tick);
                  }}
                  className="rounded-md bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                >
                  Да, каскадом
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mb-2.5 text-[11px] text-slate-600">
                Пересечено полок/стоек: {pendingInteriorPrompt.crossedElements.length} (толщина{' '}
                {Array.from(
                  new Set(pendingInteriorPrompt.crossedElements.map((c) => `${c.text} мм`)),
                ).join(', ')}
                ). Выноски будут размещены с противоположной стороны от размеров.
              </p>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetPendingInteriorPrompt(null)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pendingInteriorPrompt.crossedElements.forEach((el, idx) => {
                      onAddDrawingCallout({
                        id: `call_int_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
                        docType: pendingInteriorPrompt.docType,
                        moduleId:
                          pendingInteriorPrompt.docType === 'assembly'
                            ? pendingInteriorPrompt.moduleId
                            : undefined,
                        view: pendingInteriorPrompt.view,
                        viewPart: pendingInteriorPrompt.viewPart,
                        anchorOffsetDx: pendingInteriorPrompt.anchorOffsetDx,
                        anchorOffsetDy: pendingInteriorPrompt.anchorOffsetDy,
                        anchorX: el.anchorX,
                        anchorY: el.anchorY,
                        shelfX: el.shelfX,
                        shelfY: el.shelfY,
                        shelfDir: el.shelfDir,
                        text: el.text,
                        sourceKind: 'custom',
                        partName: el.partName,
                      });
                    });
                    playInteriorCompleteChime();
                    onSetPendingInteriorPrompt(null);
                  }}
                  className="rounded-md bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
                >
                  Да, вынести
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Rapid Overall Module Prompt: "Расставить все на уровне?" with Cascade Animation + Sound */}
      {pendingRowLevelPrompt && (
        <div
          className="fixed z-40 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-2xl print:hidden"
          style={{
            left: Math.min(window.innerWidth - 300, Math.max(12, pendingRowLevelPrompt.clientX + 12)),
            top: Math.min(window.innerHeight - 160, Math.max(12, pendingRowLevelPrompt.clientY + 12)),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">
              Расставить все на уровне?
            </span>
            <button
              type="button"
              onClick={() => onSetPendingRowLevelPrompt(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mb-2.5 text-[11px] text-slate-600">
            Найдено модулей в ряду на этом уровне: {pendingRowLevelPrompt.dims.length}. Проставить цепным размером на том же вылете?
          </p>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => onSetPendingRowLevelPrompt(null)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Нет
            </button>
            <button
              type="button"
              onClick={() => {
                const targetDims = pendingRowLevelPrompt.dims;
                const targetCustomDims = pendingRowLevelPrompt.customDims;
                onSetPendingRowLevelPrompt(null);
                if (targetDims.length === 0) return;
                if (cascadeRafRef.current) cancelAnimationFrame(cascadeRafRef.current);

                const startBase = performance.now();
                const staggerMs = 125;
                const durationMs = 280;
                const played = new Array<boolean>(targetDims.length).fill(false);

                const tick = () => {
                  const now = performance.now();
                  let allDone = true;
                  const visibleAnimated: DrawingDimension[] = [];

                  targetDims.forEach((td, idx) => {
                    const st = startBase + idx * staggerMs;
                    if (now >= st) {
                      if (!played[idx]) {
                        played[idx] = true;
                        playDimensionCascadeNote(idx + 1, targetDims.length + 1);
                      }
                      const t = Math.min(1, (now - st) / durationMs);
                      if (t < 1) allDone = false;
                      const eased = 1 - Math.pow(1 - t, 3);
                      visibleAnimated.push({
                        ...td,
                        offsetMm: Number(Math.max(1.2, td.offsetMm * eased).toFixed(2)),
                      });
                    } else {
                      allDone = false;
                    }
                  });

                  onSetRapidCascadeDims(visibleAnimated);

                  if (!allDone) {
                    cascadeRafRef.current = requestAnimationFrame(tick);
                  } else {
                    cascadeRafRef.current = 0;
                    onSetRapidCascadeDims([]);
                    playDimensionCompleteChime();
                    if (targetCustomDims && targetCustomDims.length > 0 && onAddCustomDimensionsBatch) {
                      onAddCustomDimensionsBatch(targetCustomDims);
                    } else if (onAddDrawingDimensionsBatch) {
                      onAddDrawingDimensionsBatch(targetDims);
                    } else {
                      targetDims.forEach((d) => onAddDrawingDimension(d));
                    }
                  }
                };

                cascadeRafRef.current = requestAnimationFrame(tick);
              }}
              className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              Да
            </button>
          </div>
        </div>
      )}

      {/* Floating Inline Module Editor (synced with 3D model) */}
      {selectedMod && docType === 'agreement' && (
        <div className="absolute bottom-4 left-4 z-20 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-xl print:hidden">
          <div className="mb-2 flex items-center justify-between gap-1 border-b border-slate-100 pb-2">
            <span className="truncate font-bold text-slate-900">Редактирование на чертеже</span>
            <div className="flex items-center gap-1 shrink-0">
              {onToggleModuleInteraction && (
                <button
                  type="button"
                  onClick={onToggleModuleInteraction}
                  title={
                    moduleInteraction
                      ? 'Взаимодействие модулей ВКЛ'
                      : 'Взаимодействие модулей ВЫКЛ'
                  }
                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold border transition-colors ${
                    moduleInteraction
                      ? 'border-teal-300 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  <Link2 className="h-2.5 w-2.5" />
                  <span>Связь</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectModId(null)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <input
            type="text"
            value={selectedMod.name}
            onChange={(e) => onUpdateModule(selectedMod.id, { name: e.target.value }, true)}
            className="mb-2 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium"
          />
          <div className="grid grid-cols-3 gap-1.5">
            <div className="flex flex-col gap-0.5">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-slate-500">Ширина</span>
                <MathNumberInput
                  step={10}
                  min={100}
                  max={bounds.width}
                  value={selectedMod.w}
                  onCommit={(w) =>
                    onUpdateModule(
                      selectedMod.id,
                      computeDirectionalResizePatch(selectedMod, 'w', w, resizeDirs),
                      true,
                    )
                  }
                  className="rounded border border-slate-200 px-1.5 py-1 font-mono-num text-xs focus:border-blue-500 focus:outline-none"
                />
              </label>
              <ResizeDirectionBar
                compact
                axis="w"
                value={resizeDirs.w}
                onChange={(wDir) => onChangeResizeDirs((prev) => ({ ...prev, w: wDir }))}
              />
            </div>
            <div className="flex flex-col gap-0.5">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-slate-500">Высота</span>
                <MathNumberInput
                  step={10}
                  min={16}
                  max={room.height}
                  value={selectedMod.h}
                  onCommit={(h) =>
                    onUpdateModule(
                      selectedMod.id,
                      computeDirectionalResizePatch(selectedMod, 'h', h, resizeDirs),
                      true,
                    )
                  }
                  className="rounded border border-slate-200 px-1.5 py-1 font-mono-num text-xs focus:border-blue-500 focus:outline-none"
                />
              </label>
              <ResizeDirectionBar
                compact
                axis="h"
                value={resizeDirs.h}
                onChange={(hDir) => onChangeResizeDirs((prev) => ({ ...prev, h: hDir }))}
              />
            </div>
            <div className="flex flex-col gap-0.5">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-slate-500">Глубина</span>
                <MathNumberInput
                  step={10}
                  min={16}
                  max={bounds.depth}
                  value={selectedMod.d}
                  onCommit={(d) =>
                    onUpdateModule(
                      selectedMod.id,
                      computeDirectionalResizePatch(selectedMod, 'd', d, resizeDirs),
                      true,
                    )
                  }
                  className="rounded border border-slate-200 px-1.5 py-1 font-mono-num text-xs focus:border-blue-500 focus:outline-none"
                />
              </label>
              <ResizeDirectionBar
                compact
                axis="d"
                value={resizeDirs.d}
                onChange={(dDir) => onChangeResizeDirs((prev) => ({ ...prev, d: dDir }))}
              />
            </div>
          </div>
          <ResizeDirectionSummary dirs={resizeDirs} />
          <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-slate-100 pt-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Повернуть влево 90°"
                onClick={() =>
                  onUpdateModule(
                    selectedMod.id,
                    { rotationY: (((selectedMod.rotationY + 90) % 360) + 360) % 360 },
                    true,
                  )
                }
                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Повернуть вправо 90°"
                onClick={() =>
                  onUpdateModule(
                    selectedMod.id,
                    { rotationY: (((selectedMod.rotationY - 90) % 360) + 360) % 360 },
                    true,
                  )
                }
                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              {onDuplicateModule && (
                <button
                  type="button"
                  title="Дублировать модуль"
                  onClick={() => onDuplicateModule(selectedMod.id)}
                  className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {onDeleteModule && (
              <button
                type="button"
                title="Удалить модуль"
                onClick={() => {
                  onDeleteModule(selectedMod.id);
                  onSelectModId(null);
                }}
                className="flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3 w-3" />
                <span>Удалить</span>
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
