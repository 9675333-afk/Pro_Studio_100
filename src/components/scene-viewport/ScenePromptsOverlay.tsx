import React from 'react';
import { CustomDimension } from '../../types/furniture';
import { InteriorCrossedElement } from '../../utils/sectionMath';
import {
  playDimensionCascadeNote,
  playDimensionCompleteChime,
  playDimensionRustleSound,
  playInteriorCascadeNote,
  playInteriorCompleteChime,
} from '../../utils/soundFx';
import {
  PendingInteriorPromptState,
  PendingRowLevelPromptState,
  PendingSwapPromptState,
  SceneEngineState,
  SceneViewportProps,
} from './sceneViewportTypes';

interface ScenePromptsOverlayProps {
  pendingInteriorPrompt: PendingInteriorPromptState | null;
  setPendingInteriorPrompt: React.Dispatch<React.SetStateAction<PendingInteriorPromptState | null>>;
  interiorIncludeCrossed: boolean;
  setInteriorIncludeCrossed: React.Dispatch<React.SetStateAction<boolean>>;
  pendingRowLevelPrompt: PendingRowLevelPromptState | null;
  setPendingRowLevelPrompt: React.Dispatch<React.SetStateAction<PendingRowLevelPromptState | null>>;
  pendingSwapPrompt: PendingSwapPromptState | null;
  setPendingSwapPrompt: React.Dispatch<React.SetStateAction<PendingSwapPromptState | null>>;
  engineRef: React.MutableRefObject<SceneEngineState | null>;
  propsRef: React.MutableRefObject<SceneViewportProps>;
  preOverlapOriginsRef: React.MutableRefObject<
    Map<string, { x: number; y: number; z: number; rotationY: number }>
  >;
}

export const ScenePromptsOverlay: React.FC<ScenePromptsOverlayProps> = ({
  pendingInteriorPrompt,
  setPendingInteriorPrompt,
  interiorIncludeCrossed,
  setInteriorIncludeCrossed,
  pendingRowLevelPrompt,
  setPendingRowLevelPrompt,
  pendingSwapPrompt,
  setPendingSwapPrompt,
  engineRef,
  propsRef,
  preOverlapOriginsRef,
}) => {
  const props = propsRef.current;

  return (
    <>
      {pendingInteriorPrompt && (
        <div
          className="fixed z-50 w-80 rounded-xl border border-teal-200 bg-white p-3 text-xs text-slate-800 shadow-2xl"
          style={{
            left: Math.min(window.innerWidth - 332, Math.max(10, pendingInteriorPrompt.clientX + 12)),
            top: Math.min(window.innerHeight - 200, Math.max(10, pendingInteriorPrompt.clientY - 12)),
          }}
        >
          {pendingInteriorPrompt.neighbors.length > 0 ? (
            <>
              <div className="font-bold text-slate-900">
                Проставить внутренние размеры в соседних модулях?
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                Найдено соседних модулей в ряду:{' '}
                <span className="font-semibold text-teal-700">
                  {pendingInteriorPrompt.neighbors.length}
                </span>
                . Построить каскадно по их полкам и перегородкам?
              </p>
              {pendingInteriorPrompt.occludedByFront && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                  <span>Размеры за фасадами (включите «Прозрачный»)</span>
                  {props.onChangeRenderMode && (
                    <button
                      type="button"
                      onClick={() => props.onChangeRenderMode?.('translucent')}
                      className="shrink-0 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-700"
                    >
                      Прозрачный
                    </button>
                  )}
                </div>
              )}
              {pendingInteriorPrompt.crossedElements.length > 0 && (
                <label className="mt-2 flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={interiorIncludeCrossed}
                    onChange={(e) => setInteriorIncludeCrossed(e.target.checked)}
                  />
                  <span>
                    Вынести толщину пересечённых полок/стоек (
                    {pendingInteriorPrompt.crossedElements.length})
                  </span>
                </label>
              )}
              <div className="mt-2.5 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingInteriorPrompt(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const promptData = pendingInteriorPrompt;
                    const includeCrossed = interiorIncludeCrossed;
                    setPendingInteriorPrompt(null);
                    const eng = engineRef.current;
                    if (!eng) return;

                    const calloutBatch: Array<Omit<CustomDimension, 'id'>> = [];
                    if (includeCrossed) {
                      const addCalloutsFor = (
                        modId: string,
                        elems: InteriorCrossedElement[],
                      ) => {
                        elems.forEach((el, idx) => {
                          const ox = el.oppositeDirWorld.x;
                          const oy = el.oppositeDirWorld.y + (idx % 2 === 0 ? 0.14 : 0.28);
                          const oz = el.oppositeDirWorld.z;
                          const len = Math.hypot(ox, oy, oz) || 1;
                          calloutBatch.push({
                            p1: el.mid,
                            p2: el.p2,
                            kind: 'callout',
                            offsetVec: {
                              x: Number((ox / len).toFixed(4)),
                              y: Number((oy / len).toFixed(4)),
                              z: Number((oz / len).toFixed(4)),
                            },
                            offsetMm: 26 + (idx % 2) * 14,
                            customText: `${el.thicknessMm}`,
                            moduleId: modId,
                            isInterior: true,
                          });
                        });
                      };
                      addCalloutsFor(promptData.moduleId, promptData.crossedElements);
                      promptData.neighbors.forEach((n) =>
                        addCalloutsFor(n.moduleId, n.crossedElements),
                      );
                    }

                    const animItems: SceneEngineState['cascadeAnims'] = [];
                    const finalBatch: Array<Omit<CustomDimension, 'id'>> = [];
                    const nowStart = performance.now();
                    let segStep = 0;

                    promptData.neighbors.forEach((n) => {
                      n.segments.forEach((seg) => {
                        animItems.push({
                          moduleId: n.moduleId,
                          p1: seg.p1,
                          p2: seg.p2,
                          offsetVec: n.offsetVec,
                          targetOffsetMm: 0,
                          startTime: nowStart + segStep * 65,
                          duration: 150,
                          playedSound: false,
                        });
                        finalBatch.push({
                          p1: seg.p1,
                          p2: seg.p2,
                          kind: 'linear',
                          offsetVec: n.offsetVec,
                          offsetMm: 0,
                          moduleId: n.moduleId,
                          isInterior: true,
                        });
                        segStep += 1;
                      });
                    });

                    if (animItems.length === 0) {
                      if (calloutBatch.length > 0) {
                        propsRef.current.onAddCustomDimensionsBatch?.(calloutBatch);
                      }
                      return;
                    }

                    if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);
                    eng.cascadeAnims = animItems;

                    const tickInteriorCascade = () => {
                      const currentEng = engineRef.current;
                      if (!currentEng) return;
                      const now = performance.now();
                      let allDone = true;

                      currentEng.cascadeAnims.forEach((anim, idx) => {
                        if (now >= anim.startTime && !anim.playedSound) {
                          anim.playedSound = true;
                          playInteriorCascadeNote(idx, currentEng.cascadeAnims.length);
                        }
                        if (now < anim.startTime + anim.duration) {
                          allDone = false;
                        }
                      });

                      currentEng.updateCustomDims(null);

                      if (!allDone) {
                        currentEng.cascadeRafId = requestAnimationFrame(tickInteriorCascade);
                      } else {
                        currentEng.cascadeAnims = [];
                        currentEng.cascadeRafId = 0;
                        playInteriorCompleteChime();
                        const combined = [...finalBatch, ...calloutBatch];
                        if (propsRef.current.onAddCustomDimensionsBatch) {
                          propsRef.current.onAddCustomDimensionsBatch(combined);
                        } else {
                          combined.forEach((b) =>
                            propsRef.current.onAddCustomDimension(b.p1, b.p2, {
                              kind: b.kind,
                              offsetVec: b.offsetVec,
                              offsetMm: b.offsetMm,
                              customText: b.customText,
                              moduleId: b.moduleId,
                              isInterior: true,
                            }),
                          );
                        }
                        currentEng.updateCustomDims(null);
                      }
                    };

                    eng.cascadeRafId = requestAnimationFrame(tickInteriorCascade);
                  }}
                  className="rounded-md bg-teal-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                >
                  Да, каскадом
                </button>
              </div>
            </>
          ) : pendingInteriorPrompt.crossedElements.length > 0 ? (
            <>
              <div className="font-bold text-slate-900">
                Проставить размеры пересечённых элементов?
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Пересечено полок / стоек: {pendingInteriorPrompt.crossedElements.length}. Вынести их
                толщину рядом с размерной линией?
              </p>
              {pendingInteriorPrompt.occludedByFront && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                  <span>Размеры за фасадами (нужен «Прозрачный» режим)</span>
                  {props.onChangeRenderMode && (
                    <button
                      type="button"
                      onClick={() => props.onChangeRenderMode?.('translucent')}
                      className="shrink-0 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-700"
                    >
                      Прозрачный
                    </button>
                  )}
                </div>
              )}
              <div className="mt-2.5 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingInteriorPrompt(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  Нет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { crossedElements, moduleId } = pendingInteriorPrompt;
                    const batch = crossedElements.map((el, idx) => {
                      const ox = el.oppositeDirWorld.x;
                      const oy = el.oppositeDirWorld.y + (idx % 2 === 0 ? 0.14 : 0.28);
                      const oz = el.oppositeDirWorld.z;
                      const len = Math.hypot(ox, oy, oz) || 1;
                      return {
                        p1: el.mid,
                        p2: el.p2,
                        kind: 'callout' as const,
                        offsetVec: {
                          x: Number((ox / len).toFixed(4)),
                          y: Number((oy / len).toFixed(4)),
                          z: Number((oz / len).toFixed(4)),
                        },
                        offsetMm: 26 + (idx % 2) * 14,
                        customText: `${el.thicknessMm}`,
                        moduleId,
                        isInterior: true,
                      };
                    });
                    if (props.onAddCustomDimensionsBatch) {
                      props.onAddCustomDimensionsBatch(batch);
                    } else {
                      batch.forEach((b) =>
                        props.onAddCustomDimension(b.p1, b.p2, {
                          kind: b.kind,
                          offsetVec: b.offsetVec,
                          offsetMm: b.offsetMm,
                          customText: b.customText,
                          moduleId: b.moduleId,
                          isInterior: true,
                        }),
                      );
                    }
                    playInteriorCompleteChime();
                    setPendingInteriorPrompt(null);
                  }}
                  className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  Да, вынести ({pendingInteriorPrompt.crossedElements.length})
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="font-bold text-slate-900">Внутренние размеры за фасадами</div>
              <p className="mt-1 text-[11px] text-slate-600">
                Размеры проставлены на границе полок внутри модуля. В обычном режиме они скрыты
                фасадами — переключить на «Прозрачный»?
              </p>
              <div className="mt-2.5 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingInteriorPrompt(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  Оставить как есть
                </button>
                {props.onChangeRenderMode && (
                  <button
                    type="button"
                    onClick={() => {
                      props.onChangeRenderMode?.('translucent');
                      setPendingInteriorPrompt(null);
                    }}
                    className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    Включить «Прозрачный»
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {pendingRowLevelPrompt && (
        <div
          className="fixed z-50 w-72 rounded-xl border border-blue-200 bg-white p-3 text-xs shadow-2xl"
          style={{
            left: Math.min(window.innerWidth - 300, Math.max(10, pendingRowLevelPrompt.clientX + 12)),
            top: Math.min(window.innerHeight - 160, Math.max(10, pendingRowLevelPrompt.clientY - 12)),
          }}
        >
          <div className="font-bold text-slate-900">Расставить все на уровне?</div>
          <p className="mt-1 text-[11px] text-slate-500">
            Найдено модулей в ряду на этом уровне: {pendingRowLevelPrompt.items.length}. Проставить
            цепным размером на том же вылете?
          </p>
          <div className="mt-2.5 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setPendingRowLevelPrompt(null)}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Нет
            </button>
            <button
              type="button"
              onClick={() => {
                const items = pendingRowLevelPrompt.items;
                setPendingRowLevelPrompt(null);
                const eng = engineRef.current;
                if (!eng || items.length === 0) return;
                if (eng.cascadeRafId) cancelAnimationFrame(eng.cascadeRafId);

                const nowStart = performance.now();
                eng.cascadeAnims = items.map((it, idx) => ({
                  moduleId: it.moduleId,
                  p1: it.p1,
                  p2: it.p2,
                  offsetVec: it.offsetVec,
                  targetOffsetMm: it.offsetMm,
                  startTime: nowStart + idx * 125,
                  duration: 280,
                  playedSound: false,
                }));

                const tickCascade = () => {
                  const currentEng = engineRef.current;
                  if (!currentEng) return;
                  const now = performance.now();
                  let allDone = true;

                  currentEng.cascadeAnims.forEach((anim, idx) => {
                    if (now >= anim.startTime && !anim.playedSound) {
                      anim.playedSound = true;
                      playDimensionCascadeNote(idx + 1, currentEng.cascadeAnims.length + 1);
                    }
                    if (now < anim.startTime + anim.duration) {
                      allDone = false;
                    }
                  });

                  currentEng.updateCustomDims(null);

                  if (!allDone) {
                    currentEng.cascadeRafId = requestAnimationFrame(tickCascade);
                  } else {
                    currentEng.cascadeAnims = [];
                    currentEng.cascadeRafId = 0;
                    playDimensionCompleteChime();
                    const batch = items.map((it) => ({
                      p1: it.p1,
                      p2: it.p2,
                      kind: 'linear' as const,
                      offsetVec: it.offsetVec,
                      offsetMm: it.offsetMm,
                      moduleId: it.moduleId,
                    }));
                    if (propsRef.current.onAddCustomDimensionsBatch) {
                      propsRef.current.onAddCustomDimensionsBatch(batch);
                    } else {
                      batch.forEach((b) =>
                        propsRef.current.onAddCustomDimension(b.p1, b.p2, {
                          kind: b.kind,
                          offsetVec: b.offsetVec,
                          offsetMm: b.offsetMm,
                          moduleId: b.moduleId,
                        }),
                      );
                    }
                    currentEng.updateCustomDims(null);
                  }
                };

                eng.cascadeRafId = requestAnimationFrame(tickCascade);
              }}
              className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              Да
            </button>
          </div>
        </div>
      )}

      {pendingSwapPrompt && (
        <div
          className="fixed z-50 w-80 rounded-xl border border-indigo-200 bg-white p-3 text-xs text-slate-800 shadow-2xl"
          style={{
            left: Math.min(window.innerWidth - 332, Math.max(12, pendingSwapPrompt.clientX + 12)),
            top: Math.min(window.innerHeight - 170, Math.max(12, pendingSwapPrompt.clientY - 12)),
          }}
        >
          <div className="font-bold text-slate-900">Поменять модули местами?</div>
          <p className="mt-1 text-[11px] leading-snug text-slate-600">
            Сторона «{pendingSwapPrompt.candidate.draggedName}» совпала с «
            {pendingSwapPrompt.candidate.neighborName}». Поменять их местами?
            {pendingSwapPrompt.candidate.extraMoves &&
              pendingSwapPrompt.candidate.extraMoves.length > 0 && (
                <span className="mt-1 block text-indigo-700 font-medium">
                  Верхний модуль (
                  {pendingSwapPrompt.candidate.extraMoves.map((m) => `«${m.name}»`).join(', ')})
                  также перенесётся с нижним модулем.
                </span>
              )}
          </p>
          <div className="mt-2.5 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setPendingSwapPrompt(null)}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Нет
            </button>
            <button
              type="button"
              onClick={() => {
                const p = pendingSwapPrompt;
                setPendingSwapPrompt(null);
                const { candidate, fromDragged, fromNeighbor, extraFroms } = p;
                const extraMovesPayload = candidate.extraMoves?.map((em) => ({
                  id: em.id,
                  patch: em.target,
                }));
                const eng = engineRef.current;
                if (eng) {
                  const vx = candidate.targetNeighbor.x - fromNeighbor.x;
                  const vz = candidate.targetNeighbor.z - fromNeighbor.z;
                  const len = Math.hypot(vx, vz) || 1;
                  let perpX = -vz / len;
                  let perpZ = vx / len;
                  if (perpZ < 0 || (Math.abs(perpZ) < 0.05 && perpX < 0)) {
                    perpX = -perpX;
                    perpZ = -perpZ;
                  }
                  const arcMag = Math.min(340, Math.max(140, len * 0.28));
                  const extraAnims = candidate.extraMoves
                    ?.map((em) => {
                      const fromInfo = extraFroms?.find((f) => f.id === em.id);
                      if (!fromInfo) return null;
                      return {
                        id: em.id,
                        from: fromInfo.from,
                        to: {
                          x: em.target.x,
                          y: em.target.y,
                          z: em.target.z,
                          rotY: em.target.rotationY,
                        },
                        arcSign: fromInfo.arcSign,
                      };
                    })
                    .filter((item): item is NonNullable<typeof item> => item !== null);
                  eng.swapAnim = {
                    idA: candidate.draggedId,
                    fromA: fromDragged,
                    toA: {
                      x: candidate.targetDragged.x,
                      y: candidate.targetDragged.y,
                      z: candidate.targetDragged.z,
                      rotY: candidate.targetDragged.rotationY,
                    },
                    idB: candidate.neighborId,
                    fromB: fromNeighbor,
                    toB: {
                      x: candidate.targetNeighbor.x,
                      y: candidate.targetNeighbor.y,
                      z: candidate.targetNeighbor.z,
                      rotY: candidate.targetNeighbor.rotationY,
                    },
                    extraAnims: extraAnims && extraAnims.length > 0 ? extraAnims : undefined,
                    arcPerpX: perpX * arcMag,
                    arcPerpZ: perpZ * arcMag,
                    startTime: performance.now(),
                    duration: 450,
                  };
                  playDimensionRustleSound(true);
                  eng.requestRender();
                }
                preOverlapOriginsRef.current.delete(candidate.draggedId);
                preOverlapOriginsRef.current.delete(candidate.neighborId);
                candidate.extraMoves?.forEach((em) => preOverlapOriginsRef.current.delete(em.id));
                propsRef.current.onSwapModules?.(
                  candidate.draggedId,
                  candidate.targetDragged,
                  candidate.neighborId,
                  candidate.targetNeighbor,
                  extraMovesPayload,
                );
              }}
              className="rounded-md bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
            >
              Да
            </button>
          </div>
        </div>
      )}
    </>
  );
};
