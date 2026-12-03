import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FolderCog,
  FolderOpen,
  ImagePlus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { MATERIAL_MAP } from '../data/materials';
import {
  TEXTURE_PRESETS,
  TEXTURE_PRESET_FOLDERS,
  TEXTURE_PRESET_MAP,
} from '../data/texturePresets';
import {
  MaterialDef,
  MaterialSurfaceOverride,
  PriceConfig,
  TexturePresetFolderId,
  TexturePresetId,
} from '../types/furniture';
import {
  getCachedDecorPreviewUrl,
  getCachedPresetPreviewUrl,
  getDecorPreviewUrl,
  requestLiveDecorPreview,
  schedulePreviewWarmup,
  subscribePreviewCache,
} from '../three/materialPreviewRenderer';
import { getLoadedRealisticVramStats } from '../three/proceduralTextures';
import { formatCurrency } from '../utils/costCalculator';
import {
  deletePhotoSheet,
  getEffectivePhotoSheetMeta,
  getPhotoSheetMeta,
  initPhotoSheetStore,
  savePhotoSheet,
  subscribePhotoSheets,
  updatePhotoSheetDimensions,
} from '../utils/photoSheetStore';

export type MaterialSurfaceModalTarget =
  | { kind: 'decor'; materialId: string }
  | {
      kind: 'folder';
      title: string;
      parentTitle?: string;
      materialIds: string[];
    };

interface MaterialSurfaceModalProps {
  target: MaterialSurfaceModalTarget | null;
  materialSlot: 'front' | 'body' | 'top';
  onChangeMaterialSlot: (slot: 'front' | 'body' | 'top') => void;
  hasSelectedModule: boolean;
  selectedModuleName?: string;
  priceConfig: PriceConfig;
  materialSurfaceOverrides: Record<string, MaterialSurfaceOverride>;
  advancedSurfaceMode: boolean;
  onToggleAdvancedSurfaceMode?: () => void;
  onUpdateMaterialSurface: (materialId: string, patch: MaterialSurfaceOverride) => void;
  onResetMaterialSurface: (materialId: string) => void;
  onUpdateFolderSurface: (
    folderTitle: string,
    materialIds: string[],
    patch: MaterialSurfaceOverride,
  ) => void;
  onResetFolderSurface: (folderTitle: string, materialIds: string[]) => void;
  onApplyMaterial: (
    materialId: string,
    slot: 'front' | 'body' | 'top',
    applyToAll: boolean,
  ) => void;
  onSelectTarget: (next: MaterialSurfaceModalTarget) => void;
  onClose: () => void;
}

function isMaterialOverridden(
  mat: MaterialDef,
  override?: MaterialSurfaceOverride,
): boolean {
  if (!override) return false;
  return Boolean(
    (override.texturePresetId && override.texturePresetId !== mat.texturePresetId) ||
      (override.bumpMultiplier !== undefined &&
        Math.abs(override.bumpMultiplier - mat.bumpMultiplier) > 0.001) ||
      (override.roughnessMultiplier !== undefined &&
        Math.abs(override.roughnessMultiplier - mat.roughnessMultiplier) > 0.001),
  );
}

export const MaterialSurfaceModal: React.FC<MaterialSurfaceModalProps> = ({
  target,
  materialSlot,
  onChangeMaterialSlot,
  hasSelectedModule,
  selectedModuleName,
  priceConfig,
  materialSurfaceOverrides,
  advancedSurfaceMode,
  onToggleAdvancedSurfaceMode,
  onUpdateMaterialSurface,
  onResetMaterialSurface,
  onUpdateFolderSurface,
  onResetFolderSurface,
  onApplyMaterial,
  onSelectTarget,
  onClose,
}) => {
  const [activePresetFolderId, setActivePresetFolderId] = useState<TexturePresetFolderId>('wood');
  const [, setPreviewTick] = useState(0);
  const [, setPhotoTick] = useState(0);
  const [sheetLengthInput, setSheetLengthInput] = useState('2800');
  const [sheetWidthInput, setSheetWidthInput] = useState('2070');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const lastLiveUrlRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const unsub = subscribePreviewCache(() => setPreviewTick((t) => t + 1));
    return unsub;
  }, []);

  useEffect(() => {
    let mounted = true;
    void initPhotoSheetStore().then(() => {
      if (mounted) setPhotoTick((t) => t + 1);
    });
    const unsub = subscribePhotoSheets(() => {
      if (mounted) setPhotoTick((t) => t + 1);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!target) return;
    if (target.kind === 'decor') {
      const mat = MATERIAL_MAP[target.materialId];
      if (!mat) return;
      const presetId =
        materialSurfaceOverrides[mat.id]?.texturePresetId ?? mat.texturePresetId;
      const preset = TEXTURE_PRESET_MAP[presetId];
      if (preset) {
        setActivePresetFolderId(preset.folderId);
        schedulePreviewWarmup(preset.folderId, materialSurfaceOverrides);
      }
      const ov = materialSurfaceOverrides[mat.id];
      if (!getCachedDecorPreviewUrl(mat, ov)) {
        const url = getDecorPreviewUrl(mat, ov);
        if (url) {
          lastLiveUrlRef.current[mat.id] = url;
          setPreviewTick((t) => t + 1);
        }
      }
    } else {
      const firstMat = MATERIAL_MAP[target.materialIds[0]];
      if (firstMat) {
        const presetId =
          materialSurfaceOverrides[firstMat.id]?.texturePresetId ?? firstMat.texturePresetId;
        const preset = TEXTURE_PRESET_MAP[presetId];
        if (preset) {
          setActivePresetFolderId(preset.folderId);
          schedulePreviewWarmup(preset.folderId, materialSurfaceOverrides);
        }
      }
    }
    // Sync active preset folder when opening a different target
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const targetDecorId = target?.kind === 'decor' ? target.materialId : null;
  const currentDecorPhotoMeta = targetDecorId
    ? getEffectivePhotoSheetMeta(targetDecorId)
    : undefined;

  useEffect(() => {
    if (!targetDecorId) return;
    const mat = MATERIAL_MAP[targetDecorId];
    const defaultLen = mat?.category === 'countertop' ? 4100 : 2800;
    const defaultWid = mat?.category === 'countertop' ? 600 : 2070;
    setSheetLengthInput(String(currentDecorPhotoMeta?.sheetLengthMm ?? defaultLen));
    setSheetWidthInput(String(currentDecorPhotoMeta?.sheetWidthMm ?? defaultWid));
    setPhotoError(null);
  }, [
    targetDecorId,
    currentDecorPhotoMeta?.sheetLengthMm,
    currentDecorPhotoMeta?.sheetWidthMm,
  ]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  const presetsInFolder = useMemo(
    () => TEXTURE_PRESETS.filter((p) => p.folderId === activePresetFolderId),
    [activePresetFolderId],
  );

  if (!target) return null;

  const isDecorMode = target.kind === 'decor';
  const decorMat = target.kind === 'decor' ? MATERIAL_MAP[target.materialId] : undefined;
  if (isDecorMode && !decorMat) return null;

  const folderTarget = target.kind === 'folder' ? target : null;
  const folderMaterials = folderTarget
    ? folderTarget.materialIds
        .map((id) => MATERIAL_MAP[id])
        .filter((m): m is MaterialDef => Boolean(m))
    : [];

  // Derived surface state for single decor
  const decorOverride = decorMat ? materialSurfaceOverrides[decorMat.id] : undefined;
  const decorPresetId = decorMat
    ? decorOverride?.texturePresetId ?? decorMat.texturePresetId
    : 'plastic-matte';
  const decorPreset =
    TEXTURE_PRESET_MAP[decorPresetId] ?? TEXTURE_PRESET_MAP['plastic-matte'];
  const decorBumpMult = decorMat
    ? decorOverride?.bumpMultiplier ?? decorMat.bumpMultiplier
    : 1;
  const decorRoughMult = decorMat
    ? decorOverride?.roughnessMultiplier ?? decorMat.roughnessMultiplier
    : 1;
  const decorOverridden = decorMat ? isMaterialOverridden(decorMat, decorOverride) : false;

  let decorLiveUrl: string | undefined;
  if (decorMat) {
    const exact = getCachedDecorPreviewUrl(decorMat, decorOverride);
    if (exact) {
      lastLiveUrlRef.current[decorMat.id] = exact;
    }
    decorLiveUrl =
      exact ?? lastLiveUrlRef.current[decorMat.id] ?? getCachedDecorPreviewUrl(decorMat);
  }

  // Derived surface state for folder
  const folderPresetIds = new Set(
    folderMaterials.map(
      (m) => materialSurfaceOverrides[m.id]?.texturePresetId ?? m.texturePresetId,
    ),
  );
  const sharedFolderPresetId: TexturePresetId | null =
    folderPresetIds.size === 1 ? Array.from(folderPresetIds)[0] : null;
  const sharedFolderPreset = sharedFolderPresetId
    ? TEXTURE_PRESET_MAP[sharedFolderPresetId]
    : undefined;
  const folderHasOverrides = folderMaterials.some((m) =>
    isMaterialOverridden(m, materialSurfaceOverrides[m.id]),
  );

  const avgBumpMult =
    folderMaterials.length > 0
      ? folderMaterials.reduce(
          (sum, m) =>
            sum + (materialSurfaceOverrides[m.id]?.bumpMultiplier ?? m.bumpMultiplier),
          0,
        ) / folderMaterials.length
      : 1;
  const avgRoughMult =
    folderMaterials.length > 0
      ? folderMaterials.reduce(
          (sum, m) =>
            sum +
            (materialSurfaceOverrides[m.id]?.roughnessMultiplier ?? m.roughnessMultiplier),
          0,
        ) / folderMaterials.length
      : 1;

  const activePresetFolderIdHighlight = isDecorMode
    ? decorPreset.folderId
    : sharedFolderPreset?.folderId;

  const effectivePreviewPreset = isDecorMode
    ? decorPreset
    : sharedFolderPreset ?? TEXTURE_PRESET_MAP['plastic-matte'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 border border-blue-200 text-blue-600">
              {isDecorMode ? (
                <SlidersHorizontal className="h-4 w-4" />
              ) : (
                <FolderCog className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-bold text-slate-900">
                  {isDecorMode
                    ? decorMat!.name
                    : `Настройка папки: ${folderTarget?.title ?? ''}`}
                </h3>
                {(isDecorMode ? decorOverridden : folderHasOverrides) && (
                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                    Изменено
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-slate-500">
                {isDecorMode
                  ? `${decorMat!.categoryLabel} · ${decorPreset.name}`
                  : `${folderTarget?.parentTitle ? `${folderTarget.parentTitle} · ` : ''}${folderMaterials.length} декоров · ${
                      sharedFolderPreset
                        ? `единый пресет: ${sharedFolderPreset.name}`
                        : 'индивидуальные пресеты по декорам'
                    }`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Закрыть"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="cad-scroll flex-1 overflow-y-auto p-5 space-y-5">
          {/* Top summary card: Decor live sphere OR Folder decors strip */}
          {isDecorMode && decorMat ? (
            <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-inner">
                {decorLiveUrl ? (
                  <img
                    src={decorLiveUrl}
                    alt={decorMat.name}
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div
                    className="h-full w-full"
                    style={{ backgroundColor: decorMat.color }}
                  />
                )}
              </div>

              <div className="flex-1 w-full space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {decorPreset.name}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Базовый рельеф: {(decorPreset.baseBumpScale * decorBumpMult).toFixed(3)} ·
                      Матовость: {Math.min(0.98, decorPreset.baseRoughness * decorRoughMult).toFixed(2)}
                    </div>
                  </div>
                  <span className="font-mono-num shrink-0 rounded-md bg-white border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                    {formatCurrency(
                      priceConfig.materialPrices[decorMat.id] ?? decorMat.defaultPricePerSqm,
                    )}
                    /м²
                  </span>
                </div>

                {/* Quick Apply Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
                  <div className="flex items-center rounded-md bg-slate-200/70 p-0.5 text-[11px]">
                    {(
                      [
                        ['front', 'Фасад'],
                        ['body', 'Корпус'],
                        ['top', 'Столеш.'],
                      ] as const
                    ).map(([slot, label]) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => onChangeMaterialSlot(slot)}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          materialSlot === slot
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasSelectedModule && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyMaterial(decorMat.id, materialSlot, false);
                        }}
                        title={`Применить к модулю «${selectedModuleName || 'выбранный'}»`}
                        className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 transition-colors"
                      >
                        Применить к модулю
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onApplyMaterial(decorMat.id, materialSlot, true);
                      }}
                      className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 transition-colors"
                    >
                      Ко всем модулям
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Декоры в папке ({folderMaterials.length})
                </span>
                <span className="text-[11px] text-slate-500">
                  Клик по сфере — перейти к точечной настройке декора
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {folderMaterials.map((mat) => {
                  const ov = materialSurfaceOverrides[mat.id];
                  const url = getCachedDecorPreviewUrl(mat, ov) ?? getDecorPreviewUrl(mat, ov);
                  const matPresetId = ov?.texturePresetId ?? mat.texturePresetId;
                  const matPresetName = TEXTURE_PRESET_MAP[matPresetId]?.name ?? '';
                  return (
                    <button
                      key={mat.id}
                      type="button"
                      onClick={() => onSelectTarget({ kind: 'decor', materialId: mat.id })}
                      title={`${mat.name} (${matPresetName}) — открыть точечную настройку`}
                      className="group flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-left hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
                    >
                      <div className="h-8 w-8 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100">
                        {url ? (
                          <img
                            src={url}
                            alt={mat.name}
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="h-full w-full" style={{ backgroundColor: mat.color }} />
                        )}
                      </div>
                      <div className="min-w-0 max-w-[140px]">
                        <div className="truncate text-[11px] font-medium text-slate-900">
                          {mat.name}
                        </div>
                        <div className="truncate text-[10px] text-slate-500">
                          {matPresetName}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Photorealism Full-Sheet Photo Upload & 1:1 Board Cutting */}
          {isDecorMode && decorMat && (() => {
            const userPhotoMeta = getPhotoSheetMeta(decorMat.id);
            const photoMeta = getEffectivePhotoSheetMeta(decorMat.id);
            const isCustomUploaded = Boolean(userPhotoMeta);
            const vramStats = getLoadedRealisticVramStats();
            const parsedLen = Math.max(200, Math.min(6000, Number(sheetLengthInput) || 2800));
            const parsedWid = Math.max(200, Math.min(6000, Number(sheetWidthInput) || 2070));

            const applyCustomDimensions = () => {
              if (!userPhotoMeta) return;
              if (
                parsedLen !== userPhotoMeta.sheetLengthMm ||
                parsedWid !== userPhotoMeta.sheetWidthMm
              ) {
                void updatePhotoSheetDimensions(decorMat.id, parsedLen, parsedWid);
              }
            };

            const applyFormatPreset = (lenMm: number, widMm: number) => {
              setSheetLengthInput(String(lenMm));
              setSheetWidthInput(String(widMm));
              if (userPhotoMeta) {
                void updatePhotoSheetDimensions(decorMat.id, lenMm, widMm);
              }
            };

            return (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-800">
                      Фотолист для «Фотореализма» (раскрой 1:1 + PBR Normal/Roughness)
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Загрузите скан или фото целого листа (JPG/PNG/WebP). В «Фотореализме»
                      детали кроятся 1:1 без растягивания, а из фото автоматически строятся
                      синхронные карты нормалей и шероховатости по порам и трещинам.
                    </p>
                  </div>
                  {vramStats.loadedCount > 0 && (
                    <span className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600">
                      В сцене активно: {vramStats.loadedCount} лист. (~{vramStats.totalMb} МБ)
                    </span>
                  )}
                </div>

                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setPhotoError(null);
                    setPhotoUploading(true);
                    try {
                      await savePhotoSheet(decorMat.id, file, parsedLen, parsedWid);
                    } catch (err) {
                      setPhotoError(
                        err instanceof Error ? err.message : 'Не удалось загрузить фотолист',
                      );
                    } finally {
                      setPhotoUploading(false);
                    }
                  }}
                />

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  {photoMeta ? (
                    <div className="flex items-center gap-3 flex-1 min-w-0 rounded-lg border border-slate-200 bg-white p-2">
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100">
                        <img
                          src={photoMeta.thumbnailUrl}
                          alt={photoMeta.fileName}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-xs font-semibold text-slate-800">
                            {photoMeta.fileName}
                          </span>
                          {photoMeta.isBuiltin && (
                            <span className="shrink-0 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
                              Встроенный
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Лист {photoMeta.sheetLengthMm} × {photoMeta.sheetWidthMm} мм ·{' '}
                          {photoMeta.imageWidth}×{photoMeta.imageHeight} px · Color+Normal+Rough ~
                          {photoMeta.approxVramMb} МБ
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 rounded-lg border border-dashed border-slate-300 bg-white/70 px-3 py-2.5 text-[11px] text-slate-500">
                      Фотолист не загружен — в «Фотореализме» используется процедурная PBR-текстура
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={photoUploading}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>
                        {photoUploading
                          ? 'Обработка…'
                          : isCustomUploaded
                            ? 'Заменить лист'
                            : photoMeta?.isBuiltin
                              ? 'Свой фотолист'
                              : 'Загрузить лист'}
                      </span>
                    </button>

                    {isCustomUploaded && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoError(null);
                          void deletePhotoSheet(decorMat.id);
                        }}
                        title="Удалить загруженный фотолист"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{decorMat.builtinPhotoUrl ? 'Сброс' : 'Удалить'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Sheet format presets & physical dimensions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-600">Формат листа:</span>
                    <button
                      type="button"
                      onClick={() => applyFormatPreset(2800, 2070)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        parsedLen === 2800 && parsedWid === 2070
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      2800×2070 EGGER
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatPreset(4100, 600)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        parsedLen === 4100 && parsedWid === 600
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      4100×600 Столешница
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="flex items-center gap-1 text-slate-600">
                      <span>Длина (вдоль), мм</span>
                      <input
                        type="number"
                        min={200}
                        max={6000}
                        step={10}
                        value={sheetLengthInput}
                        onChange={(e) => setSheetLengthInput(e.target.value)}
                        onBlur={applyCustomDimensions}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') applyCustomDimensions();
                        }}
                        className="font-mono-num w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-slate-600">
                      <span>Ширина, мм</span>
                      <input
                        type="number"
                        min={200}
                        max={6000}
                        step={10}
                        value={sheetWidthInput}
                        onChange={(e) => setSheetWidthInput(e.target.value)}
                        onBlur={applyCustomDimensions}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') applyCustomDimensions();
                        }}
                        className="font-mono-num w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
                      />
                    </label>
                  </div>
                </div>

                {photoError && (
                  <p className="text-[11px] font-medium text-rose-600">{photoError}</p>
                )}
              </div>
            );
          })()}

          {/* Neutral Surface Preset Folders Picker (neutral mid-tone, no IDs) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-800">
                  {isDecorMode
                    ? 'Физика поверхности (тип материала)'
                    : 'Единая физика поверхности для всей папки'}
                </div>
                <div className="text-[11px] text-slate-500">
                  Задаёт рельеф, блики и шероховатость (цвет остаётся из выбранного декора)
                </div>
              </div>
            </div>

            {/* Surface type tabs */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {TEXTURE_PRESET_FOLDERS.map((folder) => {
                const isFolderActive = folder.id === activePresetFolderId;
                const hasSelectedPreset = activePresetFolderIdHighlight === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      setActivePresetFolderId(folder.id);
                      schedulePreviewWarmup(folder.id, materialSurfaceOverrides);
                    }}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors truncate ${
                      isFolderActive
                        ? 'border-blue-500 bg-blue-600 text-white shadow-xs'
                        : hasSelectedPreset
                          ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100/70'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <FolderOpen className="h-3 w-3 shrink-0" />
                    <span className="truncate">{folder.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Preset cards in active surface folder */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {presetsInFolder.map((preset) => {
                const isSelected = isDecorMode
                  ? preset.id === decorPresetId
                  : preset.id === sharedFolderPresetId;
                const presetUrl = getCachedPresetPreviewUrl(preset.id);

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      if (isDecorMode && decorMat) {
                        const nextOv: MaterialSurfaceOverride = {
                          ...decorOverride,
                          texturePresetId: preset.id,
                        };
                        onUpdateMaterialSurface(decorMat.id, {
                          texturePresetId: preset.id,
                        });
                        requestLiveDecorPreview(decorMat, nextOv);
                      } else if (folderTarget) {
                        onUpdateFolderSurface(folderTarget.title, folderTarget.materialIds, {
                          texturePresetId: preset.id,
                        });
                      }
                    }}
                    className={`relative flex items-center gap-2 rounded-lg border p-2 text-left transition-colors ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/80 ring-1 ring-blue-500/30'
                        : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                      {presetUrl ? (
                        <img
                          src={presetUrl}
                          alt={preset.name}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full animate-pulse bg-slate-200" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="line-clamp-2 text-[11px] leading-tight font-semibold text-slate-800">
                        {preset.name}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-blue-600" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fine-tuning Sliders (behind Расширенный режим текстур, with quick toggle) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                <span className="text-xs font-semibold text-slate-800">
                  {isDecorMode
                    ? 'Тонкая настройка рельефа и матовости'
                    : 'Общие множители для всей папки'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isDecorMode ? !decorOverridden : !folderHasOverrides}
                  onClick={() => {
                    if (isDecorMode && decorMat) {
                      onResetMaterialSurface(decorMat.id);
                    } else if (folderTarget) {
                      onResetFolderSurface(folderTarget.title, folderTarget.materialIds);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-blue-600 hover:border-blue-300 hover:bg-blue-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{isDecorMode ? 'Сбросить' : 'Сбросить папку'}</span>
                </button>

                {onToggleAdvancedSurfaceMode && (
                  <button
                    type="button"
                    onClick={onToggleAdvancedSurfaceMode}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      advancedSurfaceMode
                        ? 'border-blue-500 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {advancedSurfaceMode ? 'Расширенный: вкл' : 'Расширенный режим'}
                  </button>
                )}
              </div>
            </div>

            {advancedSurfaceMode ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-700">
                    <span className="font-medium">Интенсивность рельефа</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      ×{(isDecorMode ? decorBumpMult : avgBumpMult).toFixed(2)} (
                      {(
                        effectivePreviewPreset.baseBumpScale *
                        (isDecorMode ? decorBumpMult : avgBumpMult)
                      ).toFixed(3)}
                      )
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={isDecorMode ? decorBumpMult : avgBumpMult}
                    onChange={(e) => {
                      const nextBump = Number(e.target.value);
                      if (isDecorMode && decorMat) {
                        onUpdateMaterialSurface(decorMat.id, { bumpMultiplier: nextBump });
                        requestLiveDecorPreview(decorMat, {
                          ...decorOverride,
                          bumpMultiplier: nextBump,
                        });
                      } else if (folderTarget) {
                        onUpdateFolderSurface(folderTarget.title, folderTarget.materialIds, {
                          bumpMultiplier: nextBump,
                        });
                      }
                    }}
                    className="w-full accent-blue-600"
                  />
                </label>

                <label className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-700">
                    <span className="font-medium">Матовость</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      ×{(isDecorMode ? decorRoughMult : avgRoughMult).toFixed(2)} (
                      {Math.min(
                        0.98,
                        effectivePreviewPreset.baseRoughness *
                          (isDecorMode ? decorRoughMult : avgRoughMult),
                      ).toFixed(2)}
                      )
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2}
                    step={0.05}
                    value={isDecorMode ? decorRoughMult : avgRoughMult}
                    onChange={(e) => {
                      const nextRough = Number(e.target.value);
                      if (isDecorMode && decorMat) {
                        onUpdateMaterialSurface(decorMat.id, {
                          roughnessMultiplier: nextRough,
                        });
                        requestLiveDecorPreview(decorMat, {
                          ...decorOverride,
                          roughnessMultiplier: nextRough,
                        });
                      } else if (folderTarget) {
                        onUpdateFolderSurface(folderTarget.title, folderTarget.materialIds, {
                          roughnessMultiplier: nextRough,
                        });
                      }
                    }}
                    className="w-full accent-blue-600"
                  />
                </label>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Слайдеры множителей рельефа и матовости скрыты в стандартном режиме (включаются кнопкой «Расширенный режим» или в Настройках визуализации).
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-[11px] text-slate-500">
            Изменения автоматически применяются к 3D-сцене и сохраняются локально
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
          >
            Готово
          </button>
        </div>
      </div>
    </div>
  );
};
