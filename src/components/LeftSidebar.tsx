import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Eye,
  EyeOff,
  FileText,
  FolderTree,
  Lightbulb,
  Lock,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import {
  CustomDimension,
  PriceConfig,
  RoomConfig,
  RoomFeature,
  SceneModule,
} from '../types/furniture';
import { buildProjectAssemblySpecs } from '../utils/partSpecBuilder';
import { getRoomBounds } from '../utils/roomGeometry';
import {
  DEFAULT_RESIZE_DIRECTIONS,
  ResizeDirections,
  computeDirectionalResizePatch,
} from '../utils/mathEval';
import { MathNumberInput } from './MathNumberInput';
import { ResizeDirectionBar } from './ResizeDirectionControl';

interface LeftSidebarProps {
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  room: RoomConfig;
  priceConfig?: PriceConfig;
  collidingIds: Set<string>;
  onSelectEntity: (id: string | null, type: 'module' | 'feature' | null) => void;
  onOpenModuleCard: (moduleId: string) => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onUpdateFeature: (id: string, patch: Partial<RoomFeature>, commitHistory?: boolean) => void;
  onDeleteModule: (id: string) => void;
  onDeleteFeature: (id: string) => void;
  onDeleteCustomDimension: (id: string) => void;
  cleanView?: boolean;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  modules,
  roomFeatures,
  customDimensions,
  selectedId,
  selectedType,
  room,
  priceConfig,
  collidingIds,
  onSelectEntity,
  onOpenModuleCard,
  onUpdateModule,
  onUpdateFeature,
  onDeleteModule,
  onDeleteFeature,
  onDeleteCustomDimension,
  cleanView = false,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedModuleIds, setExpandedModuleIds] = useState<Record<string, boolean>>({});
  const [editingFeatureId, setEditingFeatureId] = useState<string | null>(null);
  const [featureResizeDirs, setFeatureResizeDirs] =
    useState<ResizeDirections>(DEFAULT_RESIZE_DIRECTIONS);

  const bounds = useMemo(() => getRoomBounds(room), [room]);

  const moduleSpecMap = useMemo(() => {
    const { moduleSpecs } = buildProjectAssemblySpecs(modules, priceConfig);
    const map = new Map<string, (typeof moduleSpecs)[number]>();
    for (const s of moduleSpecs) {
      map.set(s.module.id, s);
    }
    return map;
  }, [modules, priceConfig]);

  const toggleModuleExpand = (id: string) => {
    setExpandedModuleIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isExpandedVisible = !collapsed && !cleanView;
  const isCollapsedStripVisible = collapsed && !cleanView;

  const featureNumInput = (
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
          className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono-num text-[11px] text-slate-900 focus:border-emerald-500 focus:outline-none"
        />
      </label>
      {footer}
    </div>
  );

  const totalCount = modules.length + roomFeatures.length;

  return (
    <>
      <div
        inert={!isCollapsedStripVisible}
        aria-hidden={!isCollapsedStripVisible}
        className={`z-20 flex flex-col items-center border-r border-slate-200 bg-white py-2 px-1 transition-[transform,opacity] duration-200 ease-out ${
          isCollapsedStripVisible
            ? 'relative translate-x-0 opacity-100 pointer-events-auto'
            : 'absolute inset-y-0 left-0 -translate-x-full opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Развернуть дерево модели"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Дерево модели"
          className="mt-3 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
        >
          <FolderTree className="h-4 w-4" />
        </button>
      </div>

      <aside
        inert={!isExpandedVisible}
        aria-hidden={!isExpandedVisible}
        className={`z-20 flex w-72 shrink-0 flex-col border-r border-slate-200 bg-white transition-[transform,opacity] duration-200 ease-out ${
          isExpandedVisible
            ? 'relative translate-x-0 opacity-100 pointer-events-auto'
            : 'absolute inset-y-0 left-0 -translate-x-full opacity-0 pointer-events-none'
        }`}
      >
      {/* Header: Model Tree only */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <FolderTree className="h-4 w-4 text-blue-600" />
          <span className="text-xs font-bold text-slate-800">Дерево модели</span>
          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-600">
            {totalCount}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Свернуть дерево модели"
          className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Tree Content */}
      <div className="cad-scroll flex-1 overflow-y-auto p-2.5 flex flex-col gap-3.5">
        {/* Furniture Modules Hierarchy */}
        <div>
          <div className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Модули мебели ({modules.length})
          </div>
          {modules.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">
              Сцена пуста. Перетащите модули из библиотеки справа.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {modules.map((m, modIdx) => {
                const isSel = selectedType === 'module' && m.id === selectedId;
                const isCol = collidingIds.has(m.id);
                const isExpanded = Boolean(expandedModuleIds[m.id]);
                const spec = moduleSpecMap.get(m.id);
                const millingName =
                  m.doorCount > 0 || m.drawerCount > 0
                    ? m.frontStyle === 'flat'
                      ? 'Гладкий'
                      : FACADE_PROFILE_MAP[m.frontProfileId ?? 'fiesta-classic']?.shortName ??
                        'Fiesta'
                    : null;

                return (
                  <div
                    key={m.id}
                    className={`rounded-lg border transition-colors ${
                      isSel
                        ? 'border-blue-500 bg-blue-50/75 text-blue-950'
                        : isCol
                          ? 'border-red-300 bg-red-50/70 text-red-950'
                          : 'border-slate-200/70 bg-white hover:border-slate-300 text-slate-800'
                    }`}
                  >
                    <div
                      onClick={() => onSelectEntity(m.id, 'module')}
                      onDoubleClick={() => onOpenModuleCard(m.id)}
                      title="Клик — выделить · Двойной клик — открыть карточку модуля"
                      className="group flex cursor-pointer items-center gap-1 px-1.5 py-1.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleModuleExpand(m.id);
                        }}
                        title={isExpanded ? 'Свернуть состав' : 'Развернуть состав'}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="font-mono-num text-[10px] font-semibold text-slate-400">
                            {modIdx + 1}.
                          </span>
                          <span className="truncate font-semibold">{m.name}</span>
                          {m.hasBacklight && (
                            <Lightbulb
                              className="h-3 w-3 shrink-0 text-amber-500"
                              aria-label="Подсветка LED"
                            />
                          )}
                          {m.notes?.trim() && (
                            <FileText
                              className="h-3 w-3 shrink-0 text-blue-500"
                              aria-label="Есть примечание"
                            />
                          )}
                        </div>
                        <div className="font-mono-num text-[10px] text-slate-500">
                          {m.w}×{m.h}×{m.d} мм
                          {millingName ? ` · ${millingName}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectEntity(m.id, 'module');
                            onOpenModuleCard(m.id);
                          }}
                          title="Открыть карточку параметров"
                          className="rounded p-1 text-slate-400 hover:bg-white hover:text-blue-600"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateModule(m.id, { visible: !m.visible }, true);
                          }}
                          title={m.visible ? 'Скрыть' : 'Показать'}
                          className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                        >
                          {m.visible ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateModule(m.id, { locked: !m.locked }, true);
                          }}
                          title={m.locked ? 'Разблокировать' : 'Заблокировать'}
                          className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                        >
                          {m.locked ? (
                            <Lock className="h-3.5 w-3.5 text-amber-600" />
                          ) : (
                            <Unlock className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteModule(m.id);
                          }}
                          title="Удалить"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Nested Tree Details */}
                    {isExpanded && spec && (
                      <div className="border-t border-slate-200/70 bg-slate-50/70 px-2.5 py-2 text-[11px] space-y-1.5">
                        {spec.carcassRows.length > 0 && (
                          <div>
                            <div className="text-[10px] font-semibold text-slate-500">Корпус</div>
                            <div className="mt-0.5 space-y-0.5 pl-2 border-l border-slate-200">
                              {spec.carcassRows.map((row) => (
                                <div
                                  key={`c_${row.position}`}
                                  className="flex items-center justify-between gap-1 text-[10px] text-slate-700"
                                >
                                  <span className="truncate">{row.partName}</span>
                                  <span className="shrink-0 font-mono-num text-slate-500">
                                    {row.lengthMm}×{row.widthMm} ({row.quantity})
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {spec.facadeRows.length > 0 && (
                          <div>
                            <div className="text-[10px] font-semibold text-teal-700">Фасады</div>
                            <div className="mt-0.5 space-y-0.5 pl-2 border-l border-teal-200">
                              {spec.facadeRows.map((row) => (
                                <div
                                  key={`f_${row.position}`}
                                  className="flex items-center justify-between gap-1 text-[10px] text-slate-700"
                                >
                                  <span className="truncate">{row.partName}</span>
                                  <span className="shrink-0 font-mono-num text-slate-500">
                                    {row.lengthMm}×{row.widthMm} ({row.quantity})
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {spec.countertopRows.length > 0 && (
                          <div>
                            <div className="text-[10px] font-semibold text-amber-700">Столешница</div>
                            <div className="mt-0.5 space-y-0.5 pl-2 border-l border-amber-200">
                              {spec.countertopRows.map((row) => (
                                <div
                                  key={`t_${row.position}`}
                                  className="flex items-center justify-between gap-1 text-[10px] text-slate-700"
                                >
                                  <span className="truncate">{row.partName}</span>
                                  <span className="shrink-0 font-mono-num text-slate-500">
                                    {row.lengthMm}×{row.widthMm}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {spec.hardwareRows.length > 0 && (
                          <div>
                            <div className="text-[10px] font-semibold text-slate-500">Фурнитура</div>
                            <div className="mt-0.5 space-y-0.5 pl-2 border-l border-slate-200">
                              {spec.hardwareRows.map((hw, hi) => (
                                <div
                                  key={`h_${hi}`}
                                  className="flex items-center justify-between gap-1 text-[10px] text-slate-600"
                                >
                                  <span className="truncate">{hw.name}</span>
                                  <span className="shrink-0 font-mono-num">{hw.quantity} шт</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {m.notes?.trim() && (
                          <div className="rounded border border-blue-200 bg-blue-50/60 px-2 py-1 text-[10px] text-blue-900">
                            <span className="font-semibold">Прим.:</span> {m.notes}
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenModuleCard(m.id)}
                          className="w-full rounded border border-blue-200 bg-white py-1 text-[10px] font-semibold text-blue-700 hover:bg-blue-50 transition-colors"
                        >
                          Открыть карточку модуля
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Room Features (Doors, Windows, Communications) */}
        <div>
          <div className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700 flex items-center gap-1">
            <DoorOpen className="h-3.5 w-3.5" />
            <span>Проёмы и коммуникации ({roomFeatures.length})</span>
          </div>
          {roomFeatures.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-2.5 text-center text-[11px] text-slate-400">
              Окна, двери и трубы добавляются во вкладке «Проёмы» справа.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {roomFeatures.map((f) => {
                const isSel = selectedType === 'feature' && f.id === selectedId;
                const isEditing = editingFeatureId === f.id;
                return (
                  <div
                    key={f.id}
                    className={`rounded-lg border transition-colors ${
                      isSel
                        ? 'border-emerald-500 bg-emerald-50/75 text-emerald-950'
                        : 'border-slate-200/70 bg-white hover:border-slate-300 text-slate-800'
                    }`}
                  >
                    <div
                      onClick={() => onSelectEntity(f.id, 'feature')}
                      onDoubleClick={() =>
                        setEditingFeatureId((prev) => (prev === f.id ? null : f.id))
                      }
                      className="group flex cursor-pointer items-center justify-between gap-1.5 px-2 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{f.name}</div>
                        <div className="font-mono-num text-[10px] text-slate-500">
                          {f.w} × {f.h} × {f.d} мм
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectEntity(f.id, 'feature');
                            setEditingFeatureId((prev) => (prev === f.id ? null : f.id));
                          }}
                          title="Настроить размеры и положение"
                          className={`rounded p-1 transition-colors ${
                            isEditing
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-400 hover:bg-white hover:text-emerald-700'
                          }`}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateFeature(f.id, { visible: !f.visible }, true);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                        >
                          {f.visible ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteFeature(f.id);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="border-t border-emerald-200/80 bg-emerald-50/40 p-2 space-y-2 text-xs">
                        <input
                          type="text"
                          value={f.name}
                          onChange={(e) => onUpdateFeature(f.id, { name: e.target.value }, true)}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-900"
                        />
                        <div className="grid grid-cols-3 gap-1.5">
                          {featureNumInput(
                            'Ш',
                            f.w,
                            40,
                            5000,
                            10,
                            (w) =>
                              onUpdateFeature(
                                f.id,
                                computeDirectionalResizePatch(f, 'w', w, featureResizeDirs),
                                true,
                              ),
                            <ResizeDirectionBar
                              compact
                              axis="w"
                              value={featureResizeDirs.w}
                              onChange={(wDir) =>
                                setFeatureResizeDirs((prev) => ({ ...prev, w: wDir }))
                              }
                            />,
                          )}
                          {featureNumInput(
                            'В',
                            f.h,
                            40,
                            room.height,
                            10,
                            (h) =>
                              onUpdateFeature(
                                f.id,
                                computeDirectionalResizePatch(f, 'h', h, featureResizeDirs),
                                true,
                              ),
                            <ResizeDirectionBar
                              compact
                              axis="h"
                              value={featureResizeDirs.h}
                              onChange={(hDir) =>
                                setFeatureResizeDirs((prev) => ({ ...prev, h: hDir }))
                              }
                            />,
                          )}
                          {featureNumInput(
                            'Г',
                            f.d,
                            10,
                            1500,
                            10,
                            (d) =>
                              onUpdateFeature(
                                f.id,
                                computeDirectionalResizePatch(f, 'd', d, featureResizeDirs),
                                true,
                              ),
                            <ResizeDirectionBar
                              compact
                              axis="d"
                              value={featureResizeDirs.d}
                              onChange={(dDir) =>
                                setFeatureResizeDirs((prev) => ({ ...prev, d: dDir }))
                              }
                            />,
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {featureNumInput('X', f.x, bounds.minX - 500, bounds.maxX + 500, 10, (x) =>
                            onUpdateFeature(f.id, { x }, true),
                          )}
                          {featureNumInput(
                            'Y',
                            f.y,
                            0,
                            Math.max(0, room.height - f.h),
                            10,
                            (y) => onUpdateFeature(f.id, { y }, true),
                          )}
                          {featureNumInput('Z', f.z, bounds.minZ - 500, bounds.maxZ + 500, 10, (z) =>
                            onUpdateFeature(f.id, { z }, true),
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 items-end">
                          {featureNumInput('Поворот°', f.rotationY, -360, 360, 15, (rotationY) =>
                            onUpdateFeature(f.id, { rotationY }, true),
                          )}
                          <label className="flex items-center gap-1.5 pb-1 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={f.wallSnap}
                              onChange={(e) =>
                                onUpdateFeature(f.id, { wallSnap: e.target.checked }, true)
                              }
                              className="rounded border-slate-300 text-emerald-600"
                            />
                            <span>К стене</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Custom Dimensions */}
        {customDimensions.length > 0 && (
          <div>
            <div className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wide text-orange-700 flex items-center gap-1">
              <Ruler className="h-3.5 w-3.5" />
              <span>Размеры ({customDimensions.length})</span>
            </div>
            <div className="flex flex-col gap-1">
              {customDimensions.map((d, idx) => {
                const len = Math.round(
                  Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z),
                );
                return (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded border border-orange-200 bg-orange-50/50 px-2 py-1 text-xs"
                  >
                    <span className="font-mono-num font-medium text-slate-800">
                      #{idx + 1}: {d.customText || `${len} мм`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomDimension(d.id)}
                      title="Удалить размер"
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 bg-slate-50/80 px-3 py-2 text-[10px] leading-snug text-slate-500">
        Двойной клик (2×ЛКМ) по модулю открывает карточку параметров. Перетаскивание мышью — сдвиг.
      </div>
    </aside>
    </>
  );
};
