import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Lightbulb,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  SlidersHorizontal,
  ZoomIn,
} from 'lucide-react';
import {
  MODULE_TEMPLATES,
  ROOM_FEATURE_TEMPLATES,
} from '../data/catalog';
import { MATERIALS } from '../data/materials';
import { TEXTURE_PRESET_MAP } from '../data/texturePresets';
import {
  MaterialCategory,
  MaterialDef,
  MaterialSurfaceOverride,
  ModuleCategory,
  ModuleTemplate,
  PriceConfig,
  RoomFeatureTemplate,
} from '../types/furniture';
import {
  getCachedDecorPreviewUrl,
  schedulePreviewWarmup,
  subscribePreviewCache,
} from '../three/materialPreviewRenderer';
import { formatCurrency } from '../utils/costCalculator';
import {
  MaterialSurfaceModal,
  MaterialSurfaceModalTarget,
} from './MaterialSurfaceModal';
import {
  MILLING_CATALOG_ITEMS,
  MillingCatalogItem,
  MillingPreviewModal,
  getMillingThumbnails,
} from './MillingPreviewModal';
import { getModuleThumbnails } from '../three/moduleThumbnails';

interface RightSidebarProps {
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  selectedModuleName?: string;
  hasSelectedModuleWithFacades?: boolean;
  priceConfig: PriceConfig;
  onAddModule: (templateId: string) => void;
  onInspectTemplate?: (template: ModuleTemplate) => void;
  onAddFeature: (templateId: string) => void;
  onApplyMaterial: (
    materialId: string,
    slot: 'body' | 'front' | 'top',
    applyToAll: boolean,
  ) => void;
  onApplyMilling: (profileId: string, applyToAll: boolean) => void;
  materialSurfaceOverrides?: Record<string, MaterialSurfaceOverride>;
  onUpdateMaterialSurface?: (materialId: string, patch: MaterialSurfaceOverride) => void;
  onResetMaterialSurface?: (materialId: string) => void;
  onUpdateFolderSurface?: (
    folderTitle: string,
    materialIds: string[],
    patch: MaterialSurfaceOverride,
  ) => void;
  onResetFolderSurface?: (folderTitle: string, materialIds: string[]) => void;
  advancedSurfaceMode?: boolean;
  onToggleAdvancedSurfaceMode?: () => void;
  onOpenShowroom?: () => void;
  cleanView?: boolean;
}

const ROOT_MATERIAL_FOLDER_ORDER: Array<{
  category: MaterialCategory;
  title: string;
}> = [
  { category: 'ldsp', title: 'ЛДСП' },
  { category: 'mdf', title: 'МДФ' },
  { category: 'countertop', title: 'Столешницы' },
  { category: 'glass', title: 'Стекло и зеркало' },
  { category: 'metal', title: 'Металлы' },
];

function hasSurfaceOverride(mat: MaterialDef, ov?: MaterialSurfaceOverride): boolean {
  if (!ov) return false;
  return Boolean(
    (ov.texturePresetId && ov.texturePresetId !== mat.texturePresetId) ||
      (ov.bumpMultiplier !== undefined &&
        Math.abs(ov.bumpMultiplier - mat.bumpMultiplier) > 0.001) ||
      (ov.roughnessMultiplier !== undefined &&
        Math.abs(ov.roughnessMultiplier - mat.roughnessMultiplier) > 0.001),
  );
}

function ModuleThumbnail({ tpl }: { tpl: ModuleTemplate }) {
  return (
    <svg viewBox="0 0 48 48" className="h-10 w-10 shrink-0 rounded border border-slate-200 bg-slate-50 p-1">
      {tpl.kind === 'panel' || tpl.kind === 'shelf-board' || tpl.kind === 'countertop-board' ? (
        <rect x="8" y="18" width="32" height="10" rx="1" fill="#cbd5e1" stroke="#475569" strokeWidth="1.5" />
      ) : (
        <>
          <rect x="8" y="8" width="32" height="32" rx="1" fill="#ffffff" stroke="#475569" strokeWidth="1.5" />
          {tpl.hasCountertop && (
            <rect x="7" y="6" width="34" height="4" fill="#94a3b8" stroke="#334155" strokeWidth="1" />
          )}
          {tpl.drawerCount > 0 &&
            Array.from({ length: Math.min(3, tpl.drawerCount) }).map((_, i) => (
              <line
                key={i}
                x1="10"
                y1={16 + i * 8}
                x2="38"
                y2={16 + i * 8}
                stroke="#64748b"
                strokeWidth="1.2"
              />
            ))}
          {tpl.doorCount === 2 && (
            <line x1="24" y1="10" x2="24" y2="38" stroke="#64748b" strokeWidth="1.2" />
          )}
          {tpl.hasSink && (
            <circle cx="24" cy="14" r="3.5" fill="none" stroke="#2563eb" strokeWidth="1.4" />
          )}
          {tpl.hasOven && (
            <rect x="13" y="14" width="22" height="16" rx="1" fill="#334155" />
          )}
        </>
      )}
    </svg>
  );
}

function MillingFallbackSvg({ item }: { item: MillingCatalogItem }) {
  return (
    <svg viewBox="0 0 48 56" className="h-full w-full bg-slate-100 p-1">
      <rect x="4" y="4" width="40" height="48" rx="1.5" fill="#e7dfd5" stroke="#0f766e" strokeWidth="1.4" />
      {item.id !== 'flat' && (
        <>
          <rect x="11" y="11" width="26" height="34" rx="1" fill="#dcd2c5" stroke="#0f766e" strokeWidth="1" />
          {item.id === 'neo-classic' && (
            <rect x="14" y="14" width="20" height="28" fill="none" stroke="#0f766e" strokeWidth="0.8" />
          )}
          {item.id === 'modern-line' && (
            <>
              <line x1="15" y1="4" x2="15" y2="52" stroke="#0f766e" strokeWidth="0.9" />
              <line x1="24" y1="4" x2="24" y2="52" stroke="#0f766e" strokeWidth="0.9" />
              <line x1="33" y1="4" x2="33" y2="52" stroke="#0f766e" strokeWidth="0.9" />
            </>
          )}
        </>
      )}
    </svg>
  );
}

function FeatureThumbnail({ tpl }: { tpl: RoomFeatureTemplate }) {
  return (
    <svg viewBox="0 0 48 48" className="h-10 w-10 shrink-0 rounded border border-emerald-200 bg-emerald-50/50 p-1">
      {tpl.kind === 'window' && (
        <>
          <rect x="8" y="10" width="32" height="26" fill="#bae6fd" stroke="#0369a1" strokeWidth="1.5" />
          <line x1="24" y1="10" x2="24" y2="36" stroke="#0369a1" strokeWidth="1.5" />
          <line x1="6" y1="38" x2="42" y2="38" stroke="#475569" strokeWidth="2.2" />
        </>
      )}
      {tpl.kind === 'door' && (
        <>
          <rect x="12" y="6" width="24" height="36" fill="#fef3c7" stroke="#92400e" strokeWidth="1.5" />
          <circle cx="31" cy="24" r="1.8" fill="#475569" />
        </>
      )}
      {tpl.kind === 'radiator' && (
        <>
          <rect x="8" y="16" width="32" height="18" rx="2" fill="#ffffff" stroke="#475569" strokeWidth="1.4" />
          {[13, 18, 23, 28, 33].map((x) => (
            <line key={x} x1={x} y1="17" x2={x} y2="33" stroke="#64748b" strokeWidth="1.2" />
          ))}
        </>
      )}
      {tpl.kind === 'pipe' && (
        <>
          <line x1="18" y1="6" x2="18" y2="42" stroke="#64748b" strokeWidth="3.5" />
          <line x1="28" y1="6" x2="28" y2="42" stroke="#eab308" strokeWidth="2.2" />
        </>
      )}
      {tpl.kind === 'vent' && (
        <>
          <rect x="12" y="6" width="24" height="36" fill="#e2e8f0" stroke="#475569" strokeWidth="1.5" />
          <rect x="17" y="11" width="14" height="8" fill="#94a3b8" />
        </>
      )}
      {tpl.kind === 'outlet' && (
        <>
          <rect x="8" y="18" width="32" height="12" rx="2" fill="#ffffff" stroke="#334155" strokeWidth="1.4" />
          <circle cx="15" cy="24" r="2.2" fill="#475569" />
          <circle cx="24" cy="24" r="2.2" fill="#475569" />
          <circle cx="33" cy="24" r="2.2" fill="#475569" />
        </>
      )}
      {tpl.kind === 'column' && (
        <rect x="14" y="6" width="20" height="36" fill="#cbd5e1" stroke="#334155" strokeWidth="1.5" />
      )}
    </svg>
  );
}

export const RightSidebar: React.FC<RightSidebarProps> = ({
  selectedId,
  selectedType,
  selectedModuleName,
  hasSelectedModuleWithFacades = false,
  priceConfig,
  onAddModule,
  onInspectTemplate,
  onAddFeature,
  onApplyMaterial,
  onApplyMilling,
  materialSurfaceOverrides = {},
  onUpdateMaterialSurface,
  onResetMaterialSurface,
  onUpdateFolderSurface,
  onResetFolderSurface,
  advancedSurfaceMode = false,
  onToggleAdvancedSurfaceMode,
  onOpenShowroom,
  cleanView = false,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'furniture' | 'parts' | 'room' | 'millings' | 'materials'>('furniture');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ModuleCategory>('all');
  const [search, setSearch] = useState('');
  const [materialSlot, setMaterialSlot] = useState<'front' | 'body' | 'top'>('front');
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>('ldsp-oak-sonoma');
  const [expandedRoots, setExpandedRoots] = useState<Record<string, boolean>>({});
  const [expandedSubfolders, setExpandedSubfolders] = useState<Record<string, boolean>>({});
  const [surfaceModalTarget, setSurfaceModalTarget] = useState<MaterialSurfaceModalTarget | null>(
    null,
  );
  const [inspectedMilling, setInspectedMilling] = useState<MillingCatalogItem | null>(null);
  const [, setPreviewTick] = useState(0);
  const overridesRef = useRef(materialSurfaceOverrides);
  overridesRef.current = materialSurfaceOverrides;

  const millingThumbnails = useMemo(() => getMillingThumbnails(), []);
  const moduleThumbnails = useMemo(() => getModuleThumbnails(), []);

  useEffect(() => {
    const unsubscribe = subscribePreviewCache(() => {
      setPreviewTick((t) => t + 1);
    });
    // Pre-warm catalog & preset sphere previews in idle slices after initial mount
    const warmTimer = setTimeout(() => {
      schedulePreviewWarmup('wood', overridesRef.current);
    }, 450);
    return () => {
      unsubscribe();
      clearTimeout(warmTimer);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'materials') return;
    schedulePreviewWarmup('wood', overridesRef.current);
  }, [activeTab]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MODULE_TEMPLATES.filter((t) => {
      if (activeTab === 'parts' && t.category !== 'parts') return false;
      if (activeTab === 'furniture' && t.category === 'parts') return false;
      if (activeTab === 'furniture' && categoryFilter !== 'all' && t.category !== categoryFilter) {
        return false;
      }
      if (q && !t.name.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeTab, categoryFilter, search]);

  const filteredFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ROOM_FEATURE_TEMPLATES.filter(
      (f) => !q || f.name.toLowerCase().includes(q) || f.description.toLowerCase().includes(q),
    );
  }, [search]);

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MATERIALS.filter(
      (m) => !q || m.name.toLowerCase().includes(q) || m.categoryLabel.toLowerCase().includes(q),
    );
  }, [search]);

  const materialTree = useMemo(() => {
    return ROOT_MATERIAL_FOLDER_ORDER.map((root) => {
      const rootItems = filteredMaterials.filter((m) => m.category === root.category);
      const subfolders: Array<{ title: string; items: MaterialDef[] }> = [];
      const bySub = new Map<string, MaterialDef[]>();
      for (const mat of rootItems) {
        let arr = bySub.get(mat.categoryLabel);
        if (!arr) {
          arr = [];
          bySub.set(mat.categoryLabel, arr);
          subfolders.push({ title: mat.categoryLabel, items: arr });
        }
        arr.push(mat);
      }
      return {
        category: root.category,
        title: root.title,
        items: rootItems,
        subfolders,
      };
    }).filter((root) => root.items.length > 0);
  }, [filteredMaterials]);

  const filteredMillings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MILLING_CATALOG_ITEMS.filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );
  }, [search]);

  const clearDragGlobals = () => {
    const win = window as unknown as {
      __pro100DragTpl?: string;
      __pro100DragFeat?: string;
      __pro100DragMat?: string;
      __pro100DragMilling?: string;
    };
    win.__pro100DragTpl = undefined;
    win.__pro100DragFeat = undefined;
    win.__pro100DragMat = undefined;
    win.__pro100DragMilling = undefined;
  };

  const isExpandedVisible = !collapsed && !cleanView;
  const isCollapsedStripVisible = collapsed && !cleanView;

  return (
    <>
      <div
        inert={!isCollapsedStripVisible}
        aria-hidden={!isCollapsedStripVisible}
        className={`z-20 flex flex-col items-center border-l border-slate-200 bg-white py-2 px-1 transition-[transform,opacity] duration-200 ease-out ${
          isCollapsedStripVisible
            ? 'relative translate-x-0 opacity-100 pointer-events-auto'
            : 'absolute inset-y-0 right-0 translate-x-full opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Развернуть панель библиотеки"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
        >
          <PanelRightOpen className="h-4 w-4" />
        </button>
      </div>

      <aside
        inert={!isExpandedVisible}
        aria-hidden={!isExpandedVisible}
        className={`z-20 flex w-[336px] shrink-0 flex-col border-l border-slate-200 bg-white transition-[transform,opacity] duration-200 ease-out ${
          isExpandedVisible
            ? 'relative translate-x-0 opacity-100 pointer-events-auto'
            : 'absolute inset-y-0 right-0 translate-x-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Panel Title & Dedicated Collapse Control */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3 py-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Библиотека
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Свернуть панель библиотеки"
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 transition-colors"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
            <span>Свернуть</span>
          </button>
        </div>

        {/* Full-Width Section Tabs (no overflow, no confusing arrows) */}
        <div className="border-b border-slate-200 px-2 py-1.5">
          <div className="flex items-center justify-between gap-0.5 rounded-md bg-slate-100 p-0.5">
            {(
              [
                ['furniture', 'Мебель'],
                ['parts', 'Детали'],
                ['room', 'Проёмы'],
                ['millings', 'Фрезеровки'],
                ['materials', 'Текстуры'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap text-center ${
                  activeTab === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Search & Filter */}
        <div className="border-b border-slate-100 p-2.5 flex flex-col gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'materials'
                  ? 'Поиск декора или ЛДСП...'
                  : activeTab === 'millings'
                    ? 'Поиск фрезеровки фасада...'
                    : activeTab === 'room'
                      ? 'Окна, двери, коммуникации...'
                      : 'Поиск модуля в каталоге...'
              }
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>

          {activeTab === 'furniture' && (
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', 'Все'],
                  ['kitchen-base', 'Низ'],
                  ['kitchen-wall', 'Верх'],
                  ['tall-wardrobe', 'Шкафы'],
                  ['living-cabinet', 'Корпус'],
                ] as Array<['all' | ModuleCategory, string]>
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'materials' && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Клик назначит на:</span>
              <div className="flex rounded bg-slate-100 p-0.5">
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
                    onClick={() => setMaterialSlot(slot)}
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
            </div>
          )}
        </div>

        {/* Catalog List */}
        <div className="cad-scroll flex-1 overflow-y-auto p-2.5">
          {activeTab === 'millings' ? (
            <div className="flex flex-col gap-2">
              {onOpenShowroom && (
                <button
                  type="button"
                  onClick={onOpenShowroom}
                  title="Открыть 3D выставочный зал фрезеровок и освещения"
                  className="flex items-center justify-between gap-2.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left text-white shadow-xs hover:bg-slate-800 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-500/20 text-teal-300 border border-teal-400/30">
                      <Lightbulb className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">
                        Шоурум фасадов и света
                      </div>
                      <div className="truncate text-[10px] text-slate-300">
                        3D-зал сравнения профилей под разным освещением
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-teal-300" />
                </button>
              )}

              <p className="text-[11px] text-slate-500 px-0.5 leading-snug">
                Перетащите фрезеровку на фасад модуля или нажмите ✓ для замены геометрии (Shift — на все). Клик по карточке — 3D-осмотр.
              </p>
              <div className="grid grid-cols-1 gap-2">
                {filteredMillings.map((item) => {
                  const thumbUrl = millingThumbnails[item.id];
                  return (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={(e) => {
                        clearDragGlobals();
                        e.dataTransfer.setData('application/x-pro100-milling', item.id);
                        e.dataTransfer.effectAllowed = 'copy';
                        (window as unknown as { __pro100DragMilling?: string }).__pro100DragMilling = item.id;
                      }}
                      onDragEnd={clearDragGlobals}
                      onClick={() => setInspectedMilling(item)}
                      title="Нажмите для увеличения · Перетащите на модуль для замены геометрии фасада"
                      className="group flex cursor-grab active:cursor-grabbing items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 hover:border-teal-500 hover:bg-teal-50/40 transition-colors"
                    >
                      <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={item.name}
                            draggable={false}
                            className="h-full w-full object-cover pointer-events-none"
                          />
                        ) : (
                          <MillingFallbackSvg item={item} />
                        )}
                        <span className="pointer-events-none absolute right-1 bottom-1 flex h-4 w-4 items-center justify-center rounded bg-slate-900/70 text-white opacity-80 group-hover:bg-teal-700 group-hover:opacity-100 transition-colors">
                          <ZoomIn className="h-2.5 w-2.5" />
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {item.name}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">
                          {item.description}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px]">
                          <span className="font-mono-num font-medium text-teal-700">
                            {item.thicknessMm} мм{item.frameWidthMm > 0 ? ` · рамка ${item.frameWidthMm} мм` : ''}
                          </span>
                          <span className="text-[10px] font-medium text-slate-400 group-hover:text-teal-700">
                            Увеличить
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyMilling(item.id, e.shiftKey || !hasSelectedModuleWithFacades);
                        }}
                        title={
                          hasSelectedModuleWithFacades
                            ? `Заменить геометрию фасада у «${selectedModuleName || 'модуля'}» (Shift — у всех)`
                            : 'Применить геометрию ко всем фасадам проекта'
                        }
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-teal-700 hover:border-teal-600 hover:bg-teal-600 hover:text-white transition-colors"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeTab === 'materials' ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2 px-0.5">
                <p className="text-[11px] text-slate-500 leading-snug">
                  Клик или перетаскивание — применить декор (Shift — ко всем). Клик по сфере превью — точечная настройка.
                </p>
                {onToggleAdvancedSurfaceMode && (
                  <button
                    type="button"
                    onClick={onToggleAdvancedSurfaceMode}
                    title={
                      advancedSurfaceMode
                        ? 'Расширенный режим текстур включён (слайдеры рельефа и матовости доступны в настройках)'
                        : 'Включить расширенный режим текстур (слайдеры рельефа и матовости)'
                    }
                    className={`shrink-0 rounded-md border p-1 transition-colors ${
                      advancedSurfaceMode
                        ? 'border-blue-500 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Folder -> Subfolder -> Texture Catalog Tree (folders start collapsed) */}
              <div className="space-y-1.5">
                {(() => {
                  const renderDecorCard = (mat: MaterialDef) => {
                    const price =
                      priceConfig.materialPrices[mat.id] ?? mat.defaultPricePerSqm;
                    const isSelected = mat.id === selectedMaterialId;
                    const matOverride = materialSurfaceOverrides[mat.id];
                    const matOverridden = hasSurfaceOverride(mat, matOverride);
                    const thumbUrl = getCachedDecorPreviewUrl(mat, matOverride);
                    const presetId = matOverride?.texturePresetId ?? mat.texturePresetId;
                    const presetName =
                      TEXTURE_PRESET_MAP[presetId]?.name ?? mat.categoryLabel;

                    return (
                      <div
                        key={mat.id}
                        draggable
                        onDragStart={(e) => {
                          clearDragGlobals();
                          setSelectedMaterialId(mat.id);
                          e.dataTransfer.setData('application/x-pro100-material', mat.id);
                          e.dataTransfer.effectAllowed = 'copy';
                          (
                            window as unknown as { __pro100DragMat?: string }
                          ).__pro100DragMat = mat.id;
                        }}
                        onDragEnd={clearDragGlobals}
                        onClick={(e) => {
                          setSelectedMaterialId(mat.id);
                          onApplyMaterial(mat.id, materialSlot, e.shiftKey);
                        }}
                        title="Клик — применить к модулю (Shift — ко всем) · Перетащите на 3D-модель"
                        className={`flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-lg border p-1.5 transition-colors ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/35'
                        }`}
                      >
                        <button
                          type="button"
                          draggable={false}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMaterialId(mat.id);
                            setSurfaceModalTarget({
                              kind: 'decor',
                              materialId: mat.id,
                            });
                          }}
                          title="Нажмите на превью для настройки поверхности текстуры"
                          className="group/thumb relative h-10 w-10 shrink-0 overflow-hidden rounded-md border border-slate-300 bg-slate-100 hover:border-blue-500 transition-colors cursor-pointer"
                        >
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={mat.name}
                              draggable={false}
                              className="h-full w-full object-cover pointer-events-none"
                            />
                          ) : (
                            <div
                              className="h-full w-full animate-pulse"
                              style={{ backgroundColor: mat.color }}
                            />
                          )}
                          <span className="pointer-events-none absolute right-0.5 bottom-0.5 flex h-3.5 w-3.5 items-center justify-center rounded bg-slate-900/70 text-white opacity-75 group-hover/thumb:bg-blue-600 group-hover/thumb:opacity-100 transition-colors">
                            <SlidersHorizontal className="h-2 w-2" />
                          </span>
                          {matOverridden && (
                            <span className="pointer-events-none absolute left-0.5 top-0.5 h-2 w-2 rounded-full bg-blue-600 ring-1 ring-white" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-slate-900">
                            {mat.name}
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-500 mt-0.5 gap-1">
                            <span className="truncate">{presetName}</span>
                            <span className="font-mono-num shrink-0 font-medium text-slate-700">
                              {formatCurrency(price)}/м²
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  };

                  return materialTree.map((root) => {
                    const isSearching = search.trim().length > 0;
                    const rootExpanded = isSearching || Boolean(expandedRoots[root.category]);
                    const rootMaterialIds = root.items.map((m) => m.id);
                    const rootHasOverrides = root.items.some((m) =>
                      hasSurfaceOverride(m, materialSurfaceOverrides[m.id]),
                    );
                    const hasMultipleSubfolders = root.subfolders.length > 1;

                    return (
                      <div
                        key={root.category}
                        className="rounded-lg border border-slate-200 bg-slate-50/60 overflow-hidden"
                      >
                        {/* Root Folder Header */}
                        <div className="flex items-center justify-between gap-1 bg-slate-100/80 px-2.5 py-2 hover:bg-slate-100 transition-colors">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRoots((prev) => ({
                                ...prev,
                                [root.category]: !prev[root.category],
                              }))
                            }
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            {rootExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                            )}
                            {rootExpanded ? (
                              <FolderOpen className="h-4 w-4 shrink-0 text-amber-600" />
                            ) : (
                              <Folder className="h-4 w-4 shrink-0 text-amber-600" />
                            )}
                            <span className="truncate text-xs font-bold text-slate-800">
                              {root.title}
                            </span>
                            <span className="ml-auto rounded bg-white/80 px-1.5 py-0.2 font-mono-num text-[10px] font-medium text-slate-500 border border-slate-200/70">
                              {root.items.length}
                            </span>
                            {rootHasOverrides && (
                              <span
                                title="Есть изменённые настройки текстур"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600"
                              />
                            )}
                          </button>

                          {advancedSurfaceMode && (
                            <button
                              type="button"
                              onClick={() =>
                                setSurfaceModalTarget({
                                  kind: 'folder',
                                  title: root.title,
                                  materialIds: rootMaterialIds,
                                })
                              }
                              title={`Настроить физику поверхности для папки «${root.title}»`}
                              className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 transition-colors shrink-0"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        {/* Folder contents: Subfolders (if multiple) OR direct Decor cards */}
                        {rootExpanded && (
                          <div className="p-1.5 space-y-1.5 bg-white">
                            {!hasMultipleSubfolders ? (
                              <div className="grid grid-cols-1 gap-1.5">
                                {root.items.map(renderDecorCard)}
                              </div>
                            ) : (
                              root.subfolders.map((sub) => {
                                const subKey = `${root.category}:${sub.title}`;
                                const subExpanded =
                                  isSearching || Boolean(expandedSubfolders[subKey]);
                                const subIds = sub.items.map((m) => m.id);
                                const subHasOverrides = sub.items.some((m) =>
                                  hasSurfaceOverride(m, materialSurfaceOverrides[m.id]),
                                );

                                return (
                                  <div
                                    key={subKey}
                                    className="ml-1.5 border-l-2 border-slate-200 pl-2 space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-slate-50 transition-colors">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedSubfolders((prev) => ({
                                            ...prev,
                                            [subKey]: !prev[subKey],
                                          }))
                                        }
                                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                      >
                                        {subExpanded ? (
                                          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                                        ) : (
                                          <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                                        )}
                                        {subExpanded ? (
                                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                                        ) : (
                                          <Folder className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                                        )}
                                        <span className="truncate text-[11px] font-semibold text-slate-700">
                                          {sub.title}
                                        </span>
                                        <span className="ml-auto font-mono-num text-[10px] text-slate-400">
                                          {sub.items.length}
                                        </span>
                                        {subHasOverrides && (
                                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                                        )}
                                      </button>

                                      {advancedSurfaceMode && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setSurfaceModalTarget({
                                              kind: 'folder',
                                              title: sub.title,
                                              parentTitle: root.title,
                                              materialIds: subIds,
                                            })
                                          }
                                          title={`Настроить физику поверхности подпапки «${sub.title}»`}
                                          className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600 transition-colors shrink-0"
                                        >
                                          <SlidersHorizontal className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>

                                    {subExpanded && (
                                      <div className="grid grid-cols-1 gap-1.5 pl-1">
                                        {sub.items.map(renderDecorCard)}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>

              {(!selectedId || selectedType !== 'module') && (
                <p className="mt-1 text-[11px] text-amber-700">
                  Перетащите карточку декора мышкой прямо на нужный 3D-модуль на сцене.
                </p>
              )}
            </div>
          ) : activeTab === 'room' ? (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-slate-500 px-0.5">
                Перетащите окна, двери и коммуникации к стене — они прилипнут и повернутся автоматически (включая косые стены).
              </p>
              {filteredFeatures.map((feat) => (
                <div
                  key={feat.id}
                  draggable
                  onDragStart={(e) => {
                    clearDragGlobals();
                    e.dataTransfer.setData('application/x-pro100-feature', feat.id);
                    e.dataTransfer.effectAllowed = 'copy';
                    (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat = feat.id;
                  }}
                  onDragEnd={clearDragGlobals}
                  className="group flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 hover:border-emerald-500 hover:bg-emerald-50/30 transition-colors cursor-grab active:cursor-grabbing"
                >
                  <FeatureThumbnail tpl={feat} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-slate-900">{feat.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{feat.description}</div>
                    <div className="font-mono-num text-[11px] text-emerald-700 mt-0.5">
                      {feat.defaultDims.w} × {feat.defaultDims.h} × {feat.defaultDims.d} мм
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddFeature(feat.id)}
                    title="Добавить в комнату"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-600 hover:bg-emerald-600 hover:text-white transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-slate-500 px-0.5 leading-snug">
                Перетащите модуль на 3D-сетку или нажмите «+». Нажмите на превью, чтобы увеличить и осмотреть модель в 3D.
              </p>
              {filteredTemplates.map((tpl) => {
                const thumbUrl = moduleThumbnails[tpl.id];
                return (
                  <div
                    key={tpl.id}
                    draggable
                    onDragStart={(e) => {
                      clearDragGlobals();
                      e.dataTransfer.setData('application/x-pro100-template', tpl.id);
                      e.dataTransfer.effectAllowed = 'copy';
                      (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl = tpl.id;
                    }}
                    onDragEnd={clearDragGlobals}
                    onClick={() => onInspectTemplate?.(tpl)}
                    title="Нажмите для карточки модуля в 3D · Перетащите на сцену или нажмите «+»"
                    className="group flex cursor-grab active:cursor-grabbing items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 hover:border-blue-400 hover:bg-blue-50/30 transition-colors"
                  >
                    <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={tpl.name}
                          draggable={false}
                          className="h-full w-full object-cover pointer-events-none"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center p-1">
                          <ModuleThumbnail tpl={tpl} />
                        </div>
                      )}
                      <span className="pointer-events-none absolute right-1 bottom-1 flex h-4 w-4 items-center justify-center rounded bg-slate-900/70 text-white opacity-80 group-hover:bg-blue-600 group-hover:opacity-100 transition-colors">
                        <ZoomIn className="h-2.5 w-2.5" />
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-slate-900">{tpl.name}</div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">
                        {tpl.description}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px]">
                        <span className="font-mono-num font-medium text-blue-700">
                          {tpl.defaultDims.w}×{tpl.defaultDims.h}×{tpl.defaultDims.d}
                        </span>
                        <span className="text-[10px] font-medium text-slate-400 group-hover:text-blue-600">
                          Увеличить
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddModule(tpl.id);
                      }}
                      title="Добавить в сцену"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-600 hover:bg-blue-600 hover:text-white transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <MillingPreviewModal
        item={inspectedMilling}
        hasSelectedModuleWithFacades={hasSelectedModuleWithFacades}
        selectedModuleName={selectedModuleName}
        onApplySelected={(profileId) => onApplyMilling(profileId, false)}
        onApplyAll={(profileId) => onApplyMilling(profileId, true)}
        onClose={() => setInspectedMilling(null)}
      />

      <MaterialSurfaceModal
        target={surfaceModalTarget}
        materialSlot={materialSlot}
        onChangeMaterialSlot={setMaterialSlot}
        hasSelectedModule={Boolean(selectedId && selectedType === 'module')}
        selectedModuleName={selectedModuleName}
        priceConfig={priceConfig}
        materialSurfaceOverrides={materialSurfaceOverrides}
        advancedSurfaceMode={advancedSurfaceMode}
        onToggleAdvancedSurfaceMode={onToggleAdvancedSurfaceMode}
        onUpdateMaterialSurface={(materialId, patch) =>
          onUpdateMaterialSurface?.(materialId, patch)
        }
        onResetMaterialSurface={(materialId) => onResetMaterialSurface?.(materialId)}
        onUpdateFolderSurface={(title, materialIds, patch) =>
          onUpdateFolderSurface?.(title, materialIds, patch)
        }
        onResetFolderSurface={(title, materialIds) =>
          onResetFolderSurface?.(title, materialIds)
        }
        onApplyMaterial={onApplyMaterial}
        onSelectTarget={setSurfaceModalTarget}
        onClose={() => setSurfaceModalTarget(null)}
      />
    </>
  );
};
