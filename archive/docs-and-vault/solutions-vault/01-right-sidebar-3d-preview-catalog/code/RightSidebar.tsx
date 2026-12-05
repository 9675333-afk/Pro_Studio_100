import React, { useMemo, useState } from 'react';
import { Check, PanelRightClose, PanelRightOpen, Plus, Search, ZoomIn } from 'lucide-react';
import {
  MODULE_TEMPLATES,
  ROOM_FEATURE_TEMPLATES,
} from '../data/catalog';
import { MATERIALS } from '../data/materials';
import {
  ModuleCategory,
  ModuleTemplate,
  PriceConfig,
  RoomFeatureTemplate,
} from '../types/furniture';
import { formatCurrency } from '../utils/costCalculator';
import {
  MILLING_CATALOG_ITEMS,
  MillingCatalogItem,
  MillingPreviewModal,
  getMillingThumbnails,
} from './MillingPreviewModal';
import { ModulePreviewModal, getModuleThumbnails } from './ModulePreviewModal';

interface RightSidebarProps {
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  selectedModuleName?: string;
  hasSelectedModuleWithFacades?: boolean;
  priceConfig: PriceConfig;
  onAddModule: (templateId: string) => void;
  onAddFeature: (templateId: string) => void;
  onApplyMaterial: (
    materialId: string,
    slot: 'body' | 'front' | 'top',
    applyToAll: boolean,
  ) => void;
  onApplyMilling: (profileId: string, applyToAll: boolean) => void;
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
  onAddFeature,
  onApplyMaterial,
  onApplyMilling,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'furniture' | 'parts' | 'room' | 'millings' | 'materials'>('furniture');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ModuleCategory>('all');
  const [search, setSearch] = useState('');
  const [materialSlot, setMaterialSlot] = useState<'front' | 'body' | 'top'>('front');
  const [inspectedMilling, setInspectedMilling] = useState<MillingCatalogItem | null>(null);
  const [inspectedModule, setInspectedModule] = useState<ModuleTemplate | null>(null);

  const millingThumbnails = useMemo(() => getMillingThumbnails(), []);
  const moduleThumbnails = useMemo(() => getModuleThumbnails(), []);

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

  if (collapsed) {
    return (
      <div className="relative z-20 flex flex-col items-center border-l border-slate-200 bg-white py-2 px-1">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Развернуть панель библиотеки"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
        >
          <PanelRightOpen className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <>
      <aside className="relative z-20 flex w-[336px] shrink-0 flex-col border-l border-slate-200 bg-white">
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
              <p className="text-[11px] text-slate-500 px-0.5">
                Перетащите текстуру прямо на фасад, корпус или столешницу нужного 3D-модуля (Shift — на весь проект).
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {filteredMaterials.map((mat) => {
                  const price = priceConfig.materialPrices[mat.id] ?? mat.defaultPricePerSqm;
                  return (
                    <div
                      key={mat.id}
                      draggable
                      onDragStart={(e) => {
                        clearDragGlobals();
                        e.dataTransfer.setData('application/x-pro100-material', mat.id);
                        e.dataTransfer.effectAllowed = 'copy';
                        (window as unknown as { __pro100DragMat?: string }).__pro100DragMat = mat.id;
                      }}
                      onDragEnd={clearDragGlobals}
                      onClick={(e) => {
                        onApplyMaterial(mat.id, materialSlot, e.shiftKey);
                      }}
                      className="flex cursor-grab active:cursor-grabbing items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
                    >
                      <div
                        className="h-9 w-9 shrink-0 rounded border border-slate-300"
                        style={{
                          background:
                            mat.pattern === 'wood'
                              ? `repeating-linear-gradient(90deg, ${mat.color}, ${mat.color} 4px, ${mat.secondaryColor} 5px)`
                              : mat.pattern === 'stone'
                                ? `linear-gradient(135deg, ${mat.color} 0%, ${mat.secondaryColor} 100%)`
                                : mat.color,
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-900">{mat.name}</div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 mt-0.5">
                          <span>{mat.categoryLabel}</span>
                          <span className="font-mono-num font-medium text-slate-700">
                            {formatCurrency(price)}/м²
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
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
                    onClick={() => setInspectedModule(tpl)}
                    title="Нажмите для 3D-увеличения · Перетащите на сцену или нажмите «+»"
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

      <ModulePreviewModal
        template={inspectedModule}
        onAddModule={onAddModule}
        onClose={() => setInspectedModule(null)}
      />
    </>
  );
};
