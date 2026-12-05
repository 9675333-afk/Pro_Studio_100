import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Calculator,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Link2,
  Lock,
  Minus,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { MODULE_CATEGORY_LABELS } from '../data/catalog';
import { FACADE_PROFILES } from '../data/facadeProfiles';
import { MATERIAL_MAP, MATERIALS } from '../data/materials';
import {
  EdgeThicknessMm,
  ModuleEdgeConfig,
  ModuleTemplate,
  PriceConfig,
  RoomConfig,
  SceneModule,
} from '../types/furniture';
import { calculateBOMFromSpecs, formatCurrency } from '../utils/costCalculator';
import { buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { getRoomBounds } from '../utils/roomGeometry';
import { StructuralBox } from '../utils/sectionMath';
import {
  DEFAULT_RESIZE_DIRECTIONS,
  ResizeDirections,
  computeDirectionalResizePatch,
} from '../utils/mathEval';
import {
  ALL_COMPLECTATION_OPTIONS,
  COMPLECTATION_OPTION_LABELS,
  ComplectationOptionKey,
  DEFAULT_RELEVANT_OPTIONS_BY_KIND,
  RelevantOptionsMap,
  buildDynamicModuleName,
  loadRelevantOptionsByKind,
  saveRelevantOptionsByKind,
} from '../utils/moduleNamingAndOptions';
import { validateModuleConfig } from '../utils/moduleValidator';
import { MathNumberInput } from './MathNumberInput';
import { ResizeDirectionBar, ResizeDirectionSummary } from './ResizeDirectionControl';
import { ModuleCardViewport3D } from './module-card/ModuleCardViewport3D';
import { ModuleStructureTree } from './module-card/ModuleStructureTree';
import {
  CardPreviewRenderMode,
  createDraftModuleFromTemplate,
} from './module-card/moduleCardMath';

export type { CardPreviewRenderMode };

interface ModuleCardModalProps {
  open: boolean;
  module: SceneModule | null;
  allModules?: SceneModule[];
  template: ModuleTemplate | null;
  room: RoomConfig;
  priceConfig: PriceConfig;
  moduleInteraction?: boolean;
  onToggleModuleInteraction?: () => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onApplyMaterialAll: (slot: 'body' | 'front' | 'top', materialId: string) => void;
  onApplyMillingAll?: (profileId: string) => void;
  onApplyEdgeConfigAll?: (edgeConfig: ModuleEdgeConfig) => void;
  onDuplicateModule?: (id: string) => void;
  onDeleteModule?: (id: string) => void;
  onOpenShowroom?: () => void;
  onAddCustomizedTemplate?: (
    templateId: string,
    overrides: Partial<Omit<SceneModule, 'id' | 'templateId'>>,
  ) => void;
  materialRevision?: number;
  onClose: () => void;
}

export const ModuleCardModal: React.FC<ModuleCardModalProps> = ({
  open,
  module,
  allModules = [],
  template,
  room,
  priceConfig,
  moduleInteraction,
  onToggleModuleInteraction,
  onUpdateModule,
  onApplyMaterialAll,
  onApplyMillingAll,
  onApplyEdgeConfigAll,
  onDuplicateModule,
  onDeleteModule,
  onOpenShowroom,
  onAddCustomizedTemplate,
  materialRevision = 0,
  onClose,
}) => {
  const isPlaced = Boolean(module);
  const [draftState, setDraftState] = useState<{ templateId: string; mod: SceneModule } | null>(
    () =>
      template && !module
        ? { templateId: template.id, mod: createDraftModuleFromTemplate(template) }
        : null,
  );

  useEffect(() => {
    if (!open) {
      setDraftState(null);
    }
  }, [open]);

  const templateDraft: SceneModule | null = useMemo(() => {
    if (!template || module) return null;
    if (draftState && draftState.templateId === template.id) {
      return draftState.mod;
    }
    return createDraftModuleFromTemplate(template);
  }, [template, module, draftState]);

  const activeMod: SceneModule | null = module ?? templateDraft;

  const [previewMode, setPreviewMode] = useState<CardPreviewRenderMode>('textured');
  const [rakingLight, setRakingLight] = useState(true);
  const [showNeighborGhosts, setShowNeighborGhosts] = useState(true);
  const [selectedPartKey, setSelectedPartKey] = useState<string | null>(null);
  const [highlightedBoxes, setHighlightedBoxes] = useState<StructuralBox[]>([]);
  const [showCostDetails, setShowCostDetails] = useState(false);
  const [resizeDirs, setResizeDirs] = useState<ResizeDirections>(DEFAULT_RESIZE_DIRECTIONS);

  const [autoNameEnabled, setAutoNameEnabled] = useState(true);
  const [showUnusedOptions, setShowUnusedOptions] = useState(false);
  const [relevantByKind, setRelevantByKind] = useState<RelevantOptionsMap>(() =>
    loadRelevantOptionsByKind(),
  );

  const entityKey = module ? `mod_${module.id}` : template ? `tpl_${template.id}` : null;

  useEffect(() => {
    setSelectedPartKey(null);
    setHighlightedBoxes([]);
    setAutoNameEnabled(true);
    setShowUnusedOptions(false);
  }, [entityKey]);

  const bounds = useMemo(() => getRoomBounds(room), [room]);

  const moduleSpec = useMemo(() => {
    if (!activeMod) return null;
    const res = buildProjectAssemblySpecs([{ ...activeMod, visible: true }], priceConfig);
    return res.moduleSpecs[0] ?? null;
  }, [activeMod, priceConfig]);

  const moduleBom = useMemo(() => {
    if (!moduleSpec) return null;
    return calculateBOMFromSpecs([moduleSpec], priceConfig);
  }, [moduleSpec, priceConfig]);

  const moduleValidation = useMemo(() => {
    if (!activeMod) return null;
    return validateModuleConfig(activeMod);
  }, [activeMod]);

  const supportsFacades = Boolean(
    activeMod &&
      activeMod.kind !== 'panel' &&
      activeMod.kind !== 'shelf-board' &&
      activeMod.kind !== 'countertop-board' &&
      (activeMod.doorCount > 0 || activeMod.drawerCount > 0),
  );

  const supportsMilling = Boolean(
    supportsFacades &&
      activeMod &&
      activeMod.kind !== 'wardrobe-sliding' &&
      activeMod.kind !== 'wall-glass',
  );

  const patchActive = (patch: Partial<SceneModule>) => {
    if (!activeMod) return;
    if (module) {
      onUpdateModule(module.id, patch, true);
    } else if (template) {
      setDraftState((prev) => {
        const base = prev && prev.templateId === template.id ? prev.mod : activeMod;
        return { templateId: template.id, mod: { ...base, ...patch } };
      });
    }
  };

  const patchComplectation = (patch: Partial<SceneModule>) => {
    if (!activeMod) return;
    const merged = { ...activeMod, ...patch };
    const nextPatch = autoNameEnabled
      ? { ...patch, name: buildDynamicModuleName(merged) }
      : patch;
    patchActive(nextPatch);
  };

  const relevantOptionsForKind: ComplectationOptionKey[] = useMemo(() => {
    if (!activeMod) return [];
    return relevantByKind[activeMod.kind] ?? DEFAULT_RELEVANT_OPTIONS_BY_KIND[activeMod.kind] ?? [];
  }, [activeMod, relevantByKind]);

  const toggleRelevantOption = (optKey: ComplectationOptionKey) => {
    if (!activeMod) return;
    const kind = activeMod.kind;
    setRelevantByKind((prev) => {
      const current = prev[kind] ?? DEFAULT_RELEVANT_OPTIONS_BY_KIND[kind] ?? [];
      const exists = current.includes(optKey);
      const nextList = exists
        ? current.filter((k) => k !== optKey)
        : ALL_COMPLECTATION_OPTIONS.filter((k) => k === optKey || current.includes(k));
      const updated = { ...prev, [kind]: nextList };
      saveRelevantOptionsByKind(updated);
      return updated;
    });
  };

  const resetRelevantOptionsForKind = () => {
    if (!activeMod) return;
    const kind = activeMod.kind;
    setRelevantByKind((prev) => {
      const updated = { ...prev, [kind]: [...DEFAULT_RELEVANT_OPTIONS_BY_KIND[kind]] };
      saveRelevantOptionsByKind(updated);
      return updated;
    });
  };

  if (!open || !activeMod) return null;

  const numInput = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (val: number) => void,
    footer?: React.ReactNode,
  ) => (
    <div className="flex flex-col gap-0.5">
      <label className="flex flex-col gap-0.5">
        <span className="text-[10px] font-medium text-slate-500">{label}</span>
        <MathNumberInput
          value={value}
          min={min}
          max={max}
          step={step}
          onCommit={onChange}
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono-num text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
        />
      </label>
      {footer}
    </div>
  );

  const renderStepperOption = (
    optKey: ComplectationOptionKey,
    label: string,
    value: number,
    min: number,
    max: number,
    onChange: (nextVal: number) => void,
  ) => {
    const isRel = relevantOptionsForKind.includes(optKey);
    return (
      <div
        key={optKey}
        className={`flex flex-col gap-1 rounded-lg border px-2 py-1.5 transition-colors ${
          isRel
            ? 'border-slate-200 bg-white'
            : 'border-dashed border-slate-300 bg-slate-100/75 text-slate-600'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-medium text-slate-700 truncate">{label}</span>
          {showUnusedOptions && (
            <button
              type="button"
              onClick={() => toggleRelevantOption(optKey)}
              title={
                isRel
                  ? 'Убрать из списка релевантных для этого типа модуля'
                  : 'Принудительно включить в список релевантных для этого типа модуля'
              }
              className={`shrink-0 rounded p-0.5 transition-colors ${
                isRel
                  ? 'text-blue-600 hover:bg-blue-50'
                  : 'text-slate-400 hover:bg-white hover:text-emerald-600'
              }`}
            >
              {isRel ? <Pin className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            </button>
          )}
        </div>
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            disabled={value <= min}
            onClick={() => onChange(Math.max(min, value - 1))}
            className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-200 disabled:opacity-35"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="w-5 text-center font-mono-num text-xs font-bold text-slate-900">
            {value}
          </span>
          <button
            type="button"
            disabled={value >= max}
            onClick={() => onChange(Math.min(max, value + 1))}
            className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-200 disabled:opacity-35"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  const renderToggleOption = (
    optKey: ComplectationOptionKey,
    label: string,
    active: boolean,
    onClick: () => void,
    accent: 'blue' | 'amber' | 'teal' = 'blue',
  ) => {
    const isRel = relevantOptionsForKind.includes(optKey);
    const activeCls =
      accent === 'amber'
        ? 'border-amber-400 bg-amber-50 text-amber-900 font-semibold'
        : accent === 'teal'
          ? 'border-teal-500 bg-teal-50 text-teal-900 font-semibold'
          : 'border-blue-500 bg-blue-50 text-blue-900 font-semibold';
    return (
      <div
        key={optKey}
        className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] transition-colors ${
          active
            ? activeCls
            : isRel
              ? 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              : 'border-dashed border-slate-300 bg-slate-100/75 text-slate-500 hover:bg-slate-100'
        }`}
      >
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center justify-between gap-1.5 text-left"
        >
          <span className="truncate">{label}</span>
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              active
                ? accent === 'amber'
                  ? 'bg-amber-500'
                  : accent === 'teal'
                    ? 'bg-teal-600'
                    : 'bg-blue-600'
                : 'bg-slate-300'
            }`}
          />
        </button>
        {showUnusedOptions && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleRelevantOption(optKey);
            }}
            title={
              isRel
                ? 'Убрать из списка релевантных для этого типа'
                : 'Принудительно включить в список для этого типа'
            }
            className={`ml-0.5 shrink-0 rounded p-0.5 transition-colors ${
              isRel
                ? 'text-blue-600 hover:bg-white/80'
                : 'text-slate-400 hover:bg-white hover:text-emerald-600'
            }`}
          >
            {isRel ? <Pin className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          </button>
        )}
      </div>
    );
  };

  const handleTogglePartRow = (key: string, boxes: StructuralBox[]) => {
    if (selectedPartKey === key) {
      setSelectedPartKey(null);
      setHighlightedBoxes([]);
    } else {
      setSelectedPartKey(key);
      setHighlightedBoxes(boxes);
    }
  };

  const activeProfileId =
    activeMod.frontStyle === 'flat' ? 'flat' : (activeMod.frontProfileId ?? 'fiesta-classic');

  const bodyMat = MATERIAL_MAP[activeMod.bodyMaterialId];
  const frontMat = MATERIAL_MAP[activeMod.frontMaterialId];
  const topMat = MATERIAL_MAP[activeMod.topMaterialId];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex h-[90vh] max-h-[860px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-3 text-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold flex items-center gap-2 truncate">
              <Box className="h-4 w-4 shrink-0 text-blue-400" />
              <span className="truncate">{activeMod.name}</span>
              <span className="font-mono-num text-xs font-normal text-slate-400 shrink-0">
                {activeMod.w}×{activeMod.h}×{activeMod.d} мм
              </span>
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5 truncate">
              {isPlaced
                ? 'Карточка модуля сцены · Все изменения сразу применяются к 3D-сцене, смете и чертежам'
                : `${template ? MODULE_CATEGORY_LABELS[template.category] : 'Каталог'} · Настройте параметры и добавьте модуль в комнату`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {module && (
              <>
                <button
                  type="button"
                  onClick={() => onUpdateModule(module.id, { visible: !module.visible }, true)}
                  title={module.visible ? 'Скрыть модуль в сцене' : 'Показать модуль в сцене'}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                  {module.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateModule(module.id, { locked: !module.locked }, true)}
                  title={module.locked ? 'Разблокировать модуль' : 'Заблокировать положение'}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                  {module.locked ? (
                    <Lock className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Unlock className="h-4 w-4" />
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 3-Column Studio Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          <ModuleStructureTree
            moduleSpec={moduleSpec}
            hasBacklight={Boolean(activeMod.hasBacklight)}
            selectedPartKey={selectedPartKey}
            onTogglePartRow={handleTogglePartRow}
            onClearSelection={() => {
              setSelectedPartKey(null);
              setHighlightedBoxes([]);
            }}
          />

          <ModuleCardViewport3D
            open={open}
            entityKey={entityKey}
            activeMod={activeMod}
            isPlaced={isPlaced}
            allModules={allModules}
            previewMode={previewMode}
            onChangePreviewMode={setPreviewMode}
            rakingLight={rakingLight}
            onToggleRakingLight={() => setRakingLight((v) => !v)}
            showNeighborGhosts={showNeighborGhosts}
            onToggleNeighborGhosts={() => setShowNeighborGhosts((v) => !v)}
            highlightedBoxes={highlightedBoxes}
            resizeDirs={resizeDirs}
            materialRevision={materialRevision}
          />

          {/* Right Column: All Editable Parameters + Notes + Live Price */}
          <div className="flex min-h-0 lg:col-span-4 flex-col border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50">
            <div className="cad-scroll flex-1 overflow-y-auto p-4 space-y-4">
              {/* Dynamic Template Name */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Наименование модуля
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!autoNameEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setAutoNameEnabled(true);
                          patchActive({ name: buildDynamicModuleName(activeMod) });
                        }}
                        title="Собрать название автоматически из выбранного наполнения"
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-600 hover:bg-blue-50"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        <span>По составу</span>
                      </button>
                    )}
                    <label className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-500">
                      <input
                        type="checkbox"
                        checked={autoNameEnabled}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setAutoNameEnabled(on);
                          if (on) {
                            patchActive({ name: buildDynamicModuleName(activeMod) });
                          }
                        }}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Автошаблон</span>
                    </label>
                  </div>
                </div>
                <input
                  type="text"
                  value={activeMod.name}
                  onChange={(e) => {
                    setAutoNameEnabled(false);
                    patchActive({ name: e.target.value });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                {template?.description && (
                  <p className="mt-1 text-[11px] leading-snug text-slate-500">
                    {template.description}
                  </p>
                )}
              </div>

              {/* Dimensions & Thickness */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Габариты (мм)
                  </span>
                  <div className="flex items-center gap-2">
                    {module && onToggleModuleInteraction && (
                      <button
                        type="button"
                        onClick={onToggleModuleInteraction}
                        title={
                          moduleInteraction
                            ? 'Взаимодействие модулей ВКЛ: изменение габаритов корректирует соседние модули'
                            : 'Взаимодействие модулей ВЫКЛ: габариты меняются независимо'
                        }
                        className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                          moduleInteraction
                            ? 'border-teal-400 bg-teal-50 text-teal-800 shadow-xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Link2 className="h-3 w-3" />
                        <span>Связь</span>
                      </button>
                    )}
                    <span className="text-[10px] font-medium text-slate-500">
                      ЛДСП:
                      <select
                        value={activeMod.thickness}
                        onChange={(e) => patchActive({ thickness: Number(e.target.value) })}
                        className="ml-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono-num text-[11px] font-semibold text-slate-900"
                      >
                        <option value={16}>16 мм</option>
                        <option value={18}>18 мм</option>
                        <option value={22}>22 мм</option>
                      </select>
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {numInput(
                    'Ширина',
                    activeMod.w,
                    100,
                    bounds.width,
                    10,
                    (w) =>
                      module
                        ? patchActive(computeDirectionalResizePatch(module, 'w', w, resizeDirs))
                        : patchActive({ w }),
                    <ResizeDirectionBar
                      axis="w"
                      value={resizeDirs.w}
                      onChange={(wDir) => setResizeDirs((prev) => ({ ...prev, w: wDir }))}
                    />,
                  )}
                  {numInput(
                    'Высота',
                    activeMod.h,
                    16,
                    room.height,
                    10,
                    (h) =>
                      module
                        ? patchActive(computeDirectionalResizePatch(module, 'h', h, resizeDirs))
                        : patchActive({ h }),
                    <ResizeDirectionBar
                      axis="h"
                      value={resizeDirs.h}
                      onChange={(hDir) => setResizeDirs((prev) => ({ ...prev, h: hDir }))}
                    />,
                  )}
                  {numInput(
                    'Глубина',
                    activeMod.d,
                    16,
                    bounds.depth,
                    10,
                    (d) =>
                      module
                        ? patchActive(computeDirectionalResizePatch(module, 'd', d, resizeDirs))
                        : patchActive({ d }),
                    <ResizeDirectionBar
                      axis="d"
                      value={resizeDirs.d}
                      onChange={(dDir) => setResizeDirs((prev) => ({ ...prev, d: dDir }))}
                    />,
                  )}
                </div>
                <ResizeDirectionSummary dirs={resizeDirs} />
              </div>

              {/* Position & Rotation in Room (when editing placed module) */}
              {module && (
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Позиция в комнате (мм)
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {numInput('X', module.x, bounds.minX, bounds.maxX, 10, (x) =>
                      patchActive({ x }),
                    )}
                    {numInput(
                      'Y (низ)',
                      module.y,
                      0,
                      Math.max(0, room.height - module.h),
                      10,
                      (y) => patchActive({ y }),
                    )}
                    {numInput('Z', module.z, bounds.minZ, bounds.maxZ, 10, (z) =>
                      patchActive({ z }),
                    )}
                    {numInput('Поворот°', module.rotationY, -360, 360, 15, (rotationY) =>
                      patchActive({ rotationY }),
                    )}
                  </div>
                </div>
              )}

              {/* Context-aware Complectation Controls with per-kind memory */}
              {(() => {
                const stepperDefs: Array<{
                  key: ComplectationOptionKey;
                  label: string;
                  value: number;
                  min: number;
                  max: number;
                  onChange: (v: number) => void;
                }> = [
                  {
                    key: 'doors',
                    label: COMPLECTATION_OPTION_LABELS.doors,
                    value: activeMod.doorCount,
                    min: 0,
                    max: 4,
                    onChange: (doorCount) => patchComplectation({ doorCount }),
                  },
                  {
                    key: 'drawers',
                    label: COMPLECTATION_OPTION_LABELS.drawers,
                    value: activeMod.drawerCount,
                    min: 0,
                    max: 6,
                    onChange: (drawerCount) => patchComplectation({ drawerCount }),
                  },
                  {
                    key: 'shelves',
                    label: COMPLECTATION_OPTION_LABELS.shelves,
                    value: activeMod.shelfCount,
                    min: 0,
                    max: 8,
                    onChange: (shelfCount) => patchComplectation({ shelfCount }),
                  },
                ];

                const toggleDefs: Array<{
                  key: ComplectationOptionKey;
                  label: string;
                  active: boolean;
                  accent?: 'blue' | 'amber' | 'teal';
                  onClick: () => void;
                }> = [
                  {
                    key: 'countertop',
                    label: COMPLECTATION_OPTION_LABELS.countertop,
                    active: activeMod.hasCountertop,
                    onClick: () => patchComplectation({ hasCountertop: !activeMod.hasCountertop }),
                  },
                  {
                    key: 'plinth',
                    label: COMPLECTATION_OPTION_LABELS.plinth,
                    active: activeMod.hasPlinth,
                    onClick: () => patchComplectation({ hasPlinth: !activeMod.hasPlinth }),
                  },
                  {
                    key: 'backlight',
                    label: COMPLECTATION_OPTION_LABELS.backlight,
                    active: Boolean(activeMod.hasBacklight),
                    accent: 'amber',
                    onClick: () => patchComplectation({ hasBacklight: !activeMod.hasBacklight }),
                  },
                  {
                    key: 'rod',
                    label: COMPLECTATION_OPTION_LABELS.rod,
                    active: activeMod.hasRod,
                    onClick: () => patchComplectation({ hasRod: !activeMod.hasRod }),
                  },
                  {
                    key: 'sink',
                    label: COMPLECTATION_OPTION_LABELS.sink,
                    active: activeMod.hasSink,
                    onClick: () => patchComplectation({ hasSink: !activeMod.hasSink }),
                  },
                  {
                    key: 'oven',
                    label: COMPLECTATION_OPTION_LABELS.oven,
                    active: activeMod.hasOven,
                    onClick: () => patchComplectation({ hasOven: !activeMod.hasOven }),
                  },
                ];

                const visibleSteppers = showUnusedOptions
                  ? stepperDefs
                  : stepperDefs.filter((s) => relevantOptionsForKind.includes(s.key));
                const visibleToggles = showUnusedOptions
                  ? toggleDefs
                  : toggleDefs.filter((t) => relevantOptionsForKind.includes(t.key));
                const hiddenCount =
                  ALL_COMPLECTATION_OPTIONS.length - relevantOptionsForKind.length;

                return (
                  <div className="border-t border-slate-200 pt-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Комплектация
                      </span>
                      <div className="flex items-center gap-2">
                        {showUnusedOptions && (
                          <button
                            type="button"
                            onClick={resetRelevantOptionsForKind}
                            title="Вернуть стандартный набор релевантных опций для этого типа"
                            className="text-[10px] font-medium text-slate-500 hover:text-blue-600 hover:underline"
                          >
                            Сбросить список
                          </button>
                        )}
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 select-none">
                          <input
                            type="checkbox"
                            checked={showUnusedOptions}
                            onChange={(e) => setShowUnusedOptions(e.target.checked)}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span>Показать неиспользуемые</span>
                          {!showUnusedOptions && hiddenCount > 0 && (
                            <span className="rounded bg-slate-200/80 px-1 font-mono-num text-[10px] text-slate-600">
                              +{hiddenCount}
                            </span>
                          )}
                        </label>
                      </div>
                    </div>

                    {visibleSteppers.length === 0 && visibleToggles.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-500">
                        Для этого типа модуля все дополнительные опции скрыты. Включите «Показать неиспользуемые», чтобы добавить нужные.
                      </div>
                    ) : (
                      <>
                        {visibleSteppers.length > 0 && (
                          <div className="grid grid-cols-3 gap-1.5">
                            {visibleSteppers.map((s) =>
                              renderStepperOption(s.key, s.label, s.value, s.min, s.max, s.onChange),
                            )}
                          </div>
                        )}
                        {visibleToggles.length > 0 && (
                          <div className="grid grid-cols-2 gap-1.5">
                            {visibleToggles.map((t) =>
                              renderToggleOption(t.key, t.label, t.active, t.onClick, t.accent),
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {showUnusedOptions && (
                      <div className="flex items-center gap-1 text-[10px] text-slate-500">
                        <Plus className="h-3 w-3 shrink-0 text-emerald-600" />
                        <span>
                          Нажмите <span className="font-semibold">+</span> на неактивной опции, чтобы закрепить её в списке для этого типа модуля.
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Materials */}
              <div className="border-t border-slate-200 pt-3 space-y-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Материалы
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded border border-slate-300"
                        style={{ backgroundColor: bodyMat?.color ?? '#e2e8f0' }}
                      />
                      Корпус
                    </span>
                    {module && (
                      <button
                        type="button"
                        onClick={() => onApplyMaterialAll('body', activeMod.bodyMaterialId)}
                        className="text-[10px] font-medium text-blue-600 hover:underline"
                      >
                        Ко всем модулям
                      </button>
                    )}
                  </div>
                  <select
                    value={activeMod.bodyMaterialId}
                    onChange={(e) => patchActive({ bodyMaterialId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                  >
                    {MATERIALS.filter((m) => m.category !== 'glass').map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                {supportsFacades && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="h-3 w-3 rounded border border-slate-300"
                          style={{ backgroundColor: frontMat?.color ?? '#cbd5e1' }}
                        />
                        Фасады
                      </span>
                      {module && (
                        <button
                          type="button"
                          onClick={() => onApplyMaterialAll('front', activeMod.frontMaterialId)}
                          className="text-[10px] font-medium text-blue-600 hover:underline"
                        >
                          Ко всем модулям
                        </button>
                      )}
                    </div>
                    <select
                      value={activeMod.frontMaterialId}
                      onChange={(e) => patchActive({ frontMaterialId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                    >
                      {MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {activeMod.hasCountertop && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="h-3 w-3 rounded border border-slate-300"
                          style={{ backgroundColor: topMat?.color ?? '#e2e8f0' }}
                        />
                        Столешница
                      </span>
                      {module && (
                        <button
                          type="button"
                          onClick={() => onApplyMaterialAll('top', activeMod.topMaterialId)}
                          className="text-[10px] font-medium text-blue-600 hover:underline"
                        >
                          Ко всем модулям
                        </button>
                      )}
                    </div>
                    <select
                      value={activeMod.topMaterialId}
                      onChange={(e) => patchActive({ topMaterialId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                    >
                      {MATERIALS.filter(
                        (m) => m.category === 'countertop' || m.category === 'ldsp',
                      ).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Facade Milling */}
              {supportsMilling && (
                <div className="border-t border-slate-200 pt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Фрезеровка фасада
                    </span>
                    <div className="flex items-center gap-2">
                      {module && onApplyMillingAll && (
                        <button
                          type="button"
                          onClick={() => onApplyMillingAll(activeProfileId)}
                          className="text-[10px] font-medium text-teal-700 hover:underline"
                        >
                          Ко всем
                        </button>
                      )}
                      {module && onOpenShowroom && (
                        <button
                          type="button"
                          onClick={onOpenShowroom}
                          title="Открыть 3D выставочный зал фасадов и освещения"
                          className="text-[10px] font-semibold text-blue-600 hover:underline"
                        >
                          Шоурум фасадов
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {FACADE_PROFILES.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          patchActive({
                            frontStyle: 'profile-classic',
                            frontProfileId: p.id,
                          })
                        }
                        className={`rounded-md px-2 py-1 text-[10px] font-medium border transition-colors ${
                          activeProfileId === p.id
                            ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {p.shortName}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => patchActive({ frontStyle: 'flat' })}
                      className={`rounded-md px-2 py-1 text-[10px] font-medium border transition-colors ${
                        activeProfileId === 'flat'
                          ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Гладкий
                    </button>
                  </div>
                </div>
              )}

              {/* Edge Banding / Bevel Radius */}
              {(() => {
                const isSingleBoard =
                  activeMod.kind === 'panel' ||
                  activeMod.kind === 'shelf-board' ||
                  activeMod.kind === 'countertop-board';
                const currentEdges: Required<ModuleEdgeConfig> = {
                  frontEdgeMm: activeMod.edgeConfig?.frontEdgeMm ?? 2,
                  bodyVisibleEdgeMm: activeMod.edgeConfig?.bodyVisibleEdgeMm ?? 1,
                  bodyHiddenEdgeMm: activeMod.edgeConfig?.bodyHiddenEdgeMm ?? 0.5,
                  topEdgeMm: activeMod.edgeConfig?.topEdgeMm ?? 2,
                };
                const rawEdgeRows: Array<{
                  key: keyof ModuleEdgeConfig;
                  label: string;
                  value: EdgeThicknessMm;
                  show: boolean;
                }> = [
                  {
                    key: 'frontEdgeMm',
                    label: isSingleBoard ? 'Кромка панели' : 'Фасады',
                    value: currentEdges.frontEdgeMm,
                    show: supportsFacades || activeMod.kind === 'panel' || activeMod.kind === 'shelf-board',
                  },
                  {
                    key: 'bodyVisibleEdgeMm',
                    label: 'Корпус (лицо)',
                    value: currentEdges.bodyVisibleEdgeMm,
                    show: !isSingleBoard,
                  },
                  {
                    key: 'bodyHiddenEdgeMm',
                    label: 'Корпус (скрытые)',
                    value: currentEdges.bodyHiddenEdgeMm,
                    show: !isSingleBoard,
                  },
                  {
                    key: 'topEdgeMm',
                    label: 'Столешница',
                    value: currentEdges.topEdgeMm,
                    show: activeMod.hasCountertop || activeMod.kind === 'countertop-board',
                  },
                ];
                const edgeRows = rawEdgeRows.filter((r) => r.show);

                if (edgeRows.length === 0) return null;
                const EDGE_STEPS: EdgeThicknessMm[] = [0, 0.5, 1, 2];

                return (
                  <div className="border-t border-slate-200 pt-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Кромка (завал в 3D)
                      </span>
                      {module && onApplyEdgeConfigAll && (
                        <button
                          type="button"
                          onClick={() => onApplyEdgeConfigAll(currentEdges)}
                          className="text-[10px] font-medium text-blue-600 hover:underline"
                        >
                          Ко всем
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {edgeRows.map((row) => (
                        <div key={row.key} className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-600 truncate">{row.label}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {EDGE_STEPS.map((stepVal) => {
                              const active = row.value === stepVal;
                              return (
                                <button
                                  key={stepVal}
                                  type="button"
                                  onClick={() =>
                                    patchActive({
                                      edgeConfig: {
                                        ...activeMod.edgeConfig,
                                        [row.key]: stepVal,
                                      },
                                    })
                                  }
                                  className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] border transition-colors ${
                                    active
                                      ? 'border-blue-600 bg-blue-50 text-blue-900 font-semibold'
                                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  {stepVal === 0 ? '0' : `${stepVal} мм`}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Notes (Printed on Assembly Drawings) */}
              <div className="border-t border-slate-200 pt-3">
                <div className="mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <FileText className="h-3 w-3 text-slate-400" />
                    Примечание к модулю
                  </span>
                  <span className="text-[10px] text-slate-400">Выводится на сборочный чертёж</span>
                </div>
                <textarea
                  rows={2}
                  value={activeMod.notes ?? ''}
                  onChange={(e) => patchActive({ notes: e.target.value })}
                  placeholder="Например: Вырез под коммуникации слева, петли с доводчиком 110°, усиленная кромка..."
                  className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Live Price Calculation */}
              {moduleBom && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/75 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-blue-800">
                        <Calculator className="h-3 w-3" />
                        <span>Стоимость модуля</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-blue-700">
                        Плита {moduleBom.totalAreaSqm.toFixed(2)} м² · Кромка{' '}
                        {moduleBom.totalEdgeM.toFixed(1)} м
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono-num text-base font-extrabold text-blue-900">
                        {formatCurrency(moduleBom.totalCost)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCostDetails((v) => !v)}
                        className="text-[10px] font-medium text-blue-700 hover:underline"
                      >
                        {showCostDetails ? 'Скрыть детали' : 'Разбивка'}
                      </button>
                    </div>
                  </div>
                  {showCostDetails && (
                    <div className="mt-2.5 space-y-1 border-t border-blue-200/80 pt-2 text-[11px] text-slate-700">
                      <div className="flex justify-between">
                        <span>Материалы (с запасом раскроя)</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.materialsCost)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Кромка ПВХ</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.edgeCost)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Фурнитура</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.hardwareCost)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Распил, кромление и сборка</span>
                        <span className="font-mono-num font-semibold">
                          {formatCurrency(moduleBom.laborCost)}
                        </span>
                      </div>
                    </div>
                  )}
                  {moduleBom.priceGaps && moduleBom.priceGaps.length > 0 && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800">
                      Нет цены в прайсе: {moduleBom.priceGaps.map((g) => g.label).join(', ')}
                    </div>
                  )}
                </div>
              )}

              {moduleValidation && moduleValidation.issues.length > 0 && (
                <div
                  className={`rounded-xl border p-2.5 text-[11px] ${
                    moduleValidation.valid
                      ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                      : 'border-red-200 bg-red-50/85 text-red-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold mb-1">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {moduleValidation.valid
                        ? 'Предупреждения конструкции'
                        : 'Ошибки параметров модуля'}
                    </span>
                  </div>
                  <ul className="space-y-0.5 pl-4 list-disc text-[10px]">
                    {moduleValidation.issues.map((issue, idx) => (
                      <li key={`${issue.field}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Footer Action Bar */}
            <div className="border-t border-slate-200 bg-white px-4 py-3 shrink-0">
              {module ? (
                <div className="flex items-center gap-2">
                  {onDuplicateModule && (
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateModule(module.id);
                        onClose();
                      }}
                      className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Дубль</span>
                    </button>
                  )}
                  {onDeleteModule && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteModule(module.id);
                        onClose();
                      }}
                      className="flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="ml-auto flex-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-xs"
                  >
                    Готово
                  </button>
                </div>
              ) : (
                template &&
                onAddCustomizedTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddCustomizedTemplate(template.id, {
                        name: activeMod.name,
                        w: activeMod.w,
                        h: activeMod.h,
                        d: activeMod.d,
                        thickness: activeMod.thickness,
                        frontStyle: activeMod.frontStyle,
                        frontProfileId: activeMod.frontProfileId,
                        edgeConfig: activeMod.edgeConfig,
                        bodyMaterialId: activeMod.bodyMaterialId,
                        frontMaterialId: activeMod.frontMaterialId,
                        topMaterialId: activeMod.topMaterialId,
                        doorCount: activeMod.doorCount,
                        drawerCount: activeMod.drawerCount,
                        shelfCount: activeMod.shelfCount,
                        hasCountertop: activeMod.hasCountertop,
                        hasPlinth: activeMod.hasPlinth,
                        hasRod: activeMod.hasRod,
                        hasSink: activeMod.hasSink,
                        hasOven: activeMod.hasOven,
                        hasBacklight: activeMod.hasBacklight,
                        notes: activeMod.notes,
                      });
                      onClose();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-xs"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Добавить модуль в комнату</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
