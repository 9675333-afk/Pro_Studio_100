import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import { MATERIALS } from '../data/materials';
import { FACADE_PROFILES } from '../data/facadeProfiles';
import {
  CustomDimension,
  FrontStyle,
  RoomConfig,
  RoomFeature,
  SceneModule,
} from '../types/furniture';
import { getRoomBounds } from '../utils/roomGeometry';

interface LeftSidebarProps {
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  room: RoomConfig;
  collidingIds: Set<string>;
  onSelectEntity: (id: string | null, type: 'module' | 'feature' | null) => void;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onUpdateFeature: (id: string, patch: Partial<RoomFeature>, commitHistory?: boolean) => void;
  onApplyMaterialAll: (slot: 'body' | 'front' | 'top', materialId: string) => void;
  onApplyFrontStyleAll?: (style: FrontStyle) => void;
  onOpenShowroom?: () => void;
  onDeleteModule: (id: string) => void;
  onDeleteFeature: (id: string) => void;
  onDeleteCustomDimension: (id: string) => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  modules,
  roomFeatures,
  customDimensions,
  selectedId,
  selectedType,
  room,
  collidingIds,
  onSelectEntity,
  onUpdateModule,
  onUpdateFeature,
  onApplyMaterialAll,
  onApplyFrontStyleAll,
  onOpenShowroom,
  onDeleteModule,
  onDeleteFeature,
  onDeleteCustomDimension,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'tree' | 'props'>('props');

  const selectedMod =
    selectedType === 'module' ? modules.find((m) => m.id === selectedId) ?? null : null;
  const selectedFeat =
    selectedType === 'feature' ? roomFeatures.find((f) => f.id === selectedId) ?? null : null;

  const bounds = getRoomBounds(room);

  if (collapsed) {
    return (
      <div className="relative z-20 flex flex-col items-center border-r border-slate-200 bg-white py-2 px-1">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Развернуть панель структуры и свойств"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <div className="mt-4 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('tree');
              setCollapsed(false);
            }}
            title="Структура проекта"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <Layers className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('props');
              setCollapsed(false);
            }}
            title="Свойства элемента"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  const numInput = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (val: number) => void,
  ) => (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      <input
        type="number"
        value={Math.round(value)}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (!Number.isNaN(parsed)) {
            onChange(Math.max(min, Math.min(max, parsed)));
          }
        }}
        className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
      />
    </label>
  );

  const totalCount = modules.length + roomFeatures.length;

  return (
    <aside className="relative z-20 flex w-72 shrink-0 flex-col border-r border-slate-200 bg-white">
      {/* Header tabs */}
      <div className="flex items-center justify-between border-b border-slate-200 px-2 py-1.5">
        <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('props')}
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'props' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Свойства
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tree')}
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'tree' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Структура ({totalCount})
          </button>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Свернуть панель"
          className="rounded p-1 text-slate-500 hover:bg-slate-100"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="cad-scroll flex-1 overflow-y-auto p-3">
        {activeTab === 'tree' ? (
          <div className="flex flex-col gap-3">
            {/* Furniture Modules */}
            <div>
              <div className="mb-1 text-[11px] font-semibold text-slate-500">
                Модули мебели ({modules.length})
              </div>
              {modules.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">
                  Сцена пуста. Перетащите модули из библиотеки справа.
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  {modules.map((m) => {
                    const isSel = selectedType === 'module' && m.id === selectedId;
                    const isCol = collidingIds.has(m.id);
                    return (
                      <div
                        key={m.id}
                        onClick={() => onSelectEntity(m.id, 'module')}
                        className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                          isSel
                            ? 'border-blue-500 bg-blue-50 text-blue-950'
                            : isCol
                              ? 'border-red-300 bg-red-50 text-red-900'
                              : 'border-transparent hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{m.name}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {m.w} × {m.h} × {m.d} мм
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateModule(m.id, { visible: !m.visible }, true);
                            }}
                            title={m.visible ? 'Скрыть' : 'Показать'}
                            className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                          >
                            {m.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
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
                    );
                  })}
                </div>
              )}
            </div>

            {/* Room Features (Doors, Windows, Communications) */}
            <div>
              <div className="mb-1 text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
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
                    return (
                      <div
                        key={f.id}
                        onClick={() => onSelectEntity(f.id, 'feature')}
                        className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                          isSel
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : 'border-transparent hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{f.name}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {f.w} × {f.h} × {f.d} мм
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateFeature(f.id, { visible: !f.visible }, true);
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                          >
                            {f.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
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
                    );
                  })}
                </div>
              )}
            </div>

            {/* Custom 2D/3D Dimensions */}
            {customDimensions.length > 0 && (
              <div>
                <div className="mb-1 text-[11px] font-semibold text-orange-700 flex items-center gap-1">
                  <Ruler className="h-3.5 w-3.5" />
                  <span>Пользовательские размеры ({customDimensions.length})</span>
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
                          #{idx + 1}: {len} мм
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
        ) : selectedFeat ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-900">
              Элемент помещения (в смету мебели не входит)
            </div>

            <div>
              <span className="text-[11px] font-medium text-slate-500">Наименование</span>
              <input
                type="text"
                value={selectedFeat.name}
                onChange={(e) => onUpdateFeature(selectedFeat.id, { name: e.target.value }, true)}
                className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-slate-700">Габариты (мм)</div>
              <div className="grid grid-cols-3 gap-2">
                {numInput('Ширина', selectedFeat.w, 40, 5000, 10, (w) =>
                  onUpdateFeature(selectedFeat.id, { w }, true),
                )}
                {numInput('Высота', selectedFeat.h, 40, room.height, 10, (h) =>
                  onUpdateFeature(selectedFeat.id, { h }, true),
                )}
                {numInput('Глубина', selectedFeat.d, 10, 1500, 10, (d) =>
                  onUpdateFeature(selectedFeat.id, { d }, true),
                )}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-slate-700">Положение (мм)</div>
              <div className="grid grid-cols-3 gap-2">
                {numInput('X', selectedFeat.x, bounds.minX - 500, bounds.maxX + 500, 10, (x) =>
                  onUpdateFeature(selectedFeat.id, { x }, true),
                )}
                {numInput(
                  'Y (от пола)',
                  selectedFeat.y,
                  0,
                  Math.max(0, room.height - selectedFeat.h),
                  10,
                  (y) => onUpdateFeature(selectedFeat.id, { y }, true),
                )}
                {numInput('Z', selectedFeat.z, bounds.minZ - 500, bounds.maxZ + 500, 10, (z) =>
                  onUpdateFeature(selectedFeat.id, { z }, true),
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 items-end">
                {numInput('Поворот (°)', selectedFeat.rotationY, -360, 360, 15, (rotationY) =>
                  onUpdateFeature(selectedFeat.id, { rotationY }, true),
                )}
                <label className="flex items-center gap-1.5 pb-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedFeat.wallSnap}
                    onChange={(e) =>
                      onUpdateFeature(selectedFeat.id, { wallSnap: e.target.checked }, true)
                    }
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>К стене</span>
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onDeleteFeature(selectedFeat.id)}
              className="mt-2 flex items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Удалить элемент</span>
            </button>
          </div>
        ) : !selectedMod ? (
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500">
            <p className="font-medium text-slate-700">Объект не выбран</p>
            <p>
              Нажмите на любой 3D-модуль, окно или коммуникацию на сцене, чтобы изменить размеры и положение.
            </p>
            <div className="border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-500">
              <p>ЛКМ + перетаскивание — по полу с привязкой</p>
              <p>Ctrl + перетаскивание — по высоте (Y)</p>
              <p>Стрелки — сдвиг 1 мм (Shift — 10 мм)</p>
              <p>Кнопка «Размер» — замер между точками в 2D/3D</p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <span className="text-[11px] font-medium text-slate-500">Наименование</span>
              <input
                type="text"
                value={selectedMod.name}
                onChange={(e) => onUpdateModule(selectedMod.id, { name: e.target.value }, true)}
                className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-slate-700">Габариты (мм)</div>
              <div className="grid grid-cols-3 gap-2">
                {numInput('Ширина', selectedMod.w, 100, bounds.width, 10, (w) =>
                  onUpdateModule(selectedMod.id, { w }, true),
                )}
                {numInput('Высота', selectedMod.h, 16, room.height, 10, (h) =>
                  onUpdateModule(selectedMod.id, { h }, true),
                )}
                {numInput('Глубина', selectedMod.d, 16, bounds.depth, 10, (d) =>
                  onUpdateModule(selectedMod.id, { d }, true),
                )}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-slate-700">Позиция в комнате (мм)</div>
              <div className="grid grid-cols-3 gap-2">
                {numInput('X (центр)', selectedMod.x, bounds.minX, bounds.maxX, 10, (x) =>
                  onUpdateModule(selectedMod.id, { x }, true),
                )}
                {numInput(
                  'Y (низ)',
                  selectedMod.y,
                  0,
                  Math.max(0, room.height - selectedMod.h),
                  10,
                  (y) => onUpdateModule(selectedMod.id, { y }, true),
                )}
                {numInput('Z (центр)', selectedMod.z, bounds.minZ, bounds.maxZ, 10, (z) =>
                  onUpdateModule(selectedMod.id, { z }, true),
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {numInput('Поворот (°)', selectedMod.rotationY, -360, 360, 15, (rotationY) =>
                  onUpdateModule(selectedMod.id, { rotationY }, true),
                )}
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-slate-500">Толщина ЛДСП</span>
                  <select
                    value={selectedMod.thickness}
                    onChange={(e) =>
                      onUpdateModule(selectedMod.id, { thickness: Number(e.target.value) }, true)
                    }
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num text-xs text-slate-900"
                  >
                    <option value={16}>16 мм</option>
                    <option value={18}>18 мм</option>
                    <option value={22}>22 мм</option>
                  </select>
                </label>
              </div>
            </div>

            {selectedMod.kind !== 'panel' &&
              selectedMod.kind !== 'shelf-board' &&
              selectedMod.kind !== 'countertop-board' && (
                <div className="border-t border-slate-100 pt-3">
                  <div className="mb-1.5 text-[11px] font-semibold text-slate-700">Конструкция</div>
                  <div className="grid grid-cols-3 gap-2">
                    {numInput('Двери', selectedMod.doorCount, 0, 4, 1, (doorCount) =>
                      onUpdateModule(selectedMod.id, { doorCount }, true),
                    )}
                    {numInput('Ящики', selectedMod.drawerCount, 0, 6, 1, (drawerCount) =>
                      onUpdateModule(selectedMod.id, { drawerCount }, true),
                    )}
                    {numInput('Полки', selectedMod.shelfCount, 0, 8, 1, (shelfCount) =>
                      onUpdateModule(selectedMod.id, { shelfCount }, true),
                    )}
                  </div>
                  <div className="mt-2.5 flex items-center gap-4 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedMod.hasCountertop}
                        onChange={(e) =>
                          onUpdateModule(selectedMod.id, { hasCountertop: e.target.checked }, true)
                        }
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Столешница</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedMod.hasPlinth}
                        onChange={(e) =>
                          onUpdateModule(selectedMod.id, { hasPlinth: e.target.checked }, true)
                        }
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Цоколь</span>
                    </label>
                  </div>
                </div>
              )}

            <div className="border-t border-slate-100 pt-3 flex flex-col gap-2.5">
              <div className="text-[11px] font-semibold text-slate-700">Материалы модуля</div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Корпус</span>
                  <button
                    type="button"
                    onClick={() => onApplyMaterialAll('body', selectedMod.bodyMaterialId)}
                    className="text-blue-600 hover:underline"
                  >
                    Ко всем
                  </button>
                </div>
                <select
                  value={selectedMod.bodyMaterialId}
                  onChange={(e) =>
                    onUpdateModule(selectedMod.id, { bodyMaterialId: e.target.value }, true)
                  }
                  className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900"
                >
                  {MATERIALS.filter((m) => m.category !== 'glass').map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              {(selectedMod.doorCount > 0 || selectedMod.drawerCount > 0) && (
                <div className="space-y-2">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Материал фасада</span>
                      <button
                        type="button"
                        onClick={() => onApplyMaterialAll('front', selectedMod.frontMaterialId)}
                        className="text-blue-600 hover:underline"
                      >
                        Ко всем
                      </button>
                    </div>
                    <select
                      value={selectedMod.frontMaterialId}
                      onChange={(e) =>
                        onUpdateModule(selectedMod.id, { frontMaterialId: e.target.value }, true)
                      }
                      className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900"
                    >
                      {MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Стиль фасада</span>
                      {onApplyFrontStyleAll && (
                        <button
                          type="button"
                          onClick={() =>
                            onApplyFrontStyleAll(selectedMod.frontStyle ?? 'profile-classic')
                          }
                          className="text-blue-600 hover:underline"
                        >
                          Ко всем
                        </button>
                      )}
                    </div>
                    <select
                      value={selectedMod.frontStyle ?? 'profile-classic'}
                      onChange={(e) =>
                        onUpdateModule(
                          selectedMod.id,
                          { frontStyle: e.target.value as FrontStyle },
                          true,
                        )
                      }
                      className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-900"
                    >
                      <option value="profile-classic">
                        Фрезеровка (каталог профилей)
                      </option>
                      <option value="flat">Гладкий 18 мм</option>
                    </select>

                    {(selectedMod.frontStyle ?? 'profile-classic') === 'profile-classic' && (
                      <div className="mt-2 space-y-1.5">
                        <div className="text-[10px] font-medium text-slate-600">Каталог фрезеровок:</div>
                        <select
                          value={selectedMod.frontProfileId ?? 'fiesta-classic'}
                          onChange={(e) =>
                            onUpdateModule(
                              selectedMod.id,
                              { frontProfileId: e.target.value },
                              true,
                            )
                          }
                          className="w-full rounded border border-teal-300 bg-teal-50/50 px-2 py-1 text-xs font-medium text-teal-900"
                        >
                          {FACADE_PROFILES.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.thicknessMm} мм)
                            </option>
                          ))}
                        </select>
                        <div className="rounded bg-teal-50/90 p-1.5 text-[10px] leading-tight text-teal-800 border border-teal-200/80">
                          <div className="font-semibold text-teal-900">
                            {FACADE_PROFILES.find((p) => p.id === (selectedMod.frontProfileId ?? 'fiesta-classic'))?.name ?? 'Профиль'}
                          </div>
                          <div className="mt-0.5">
                            {FACADE_PROFILES.find((p) => p.id === (selectedMod.frontProfileId ?? 'fiesta-classic'))?.description}
                          </div>
                        </div>

                        {onOpenShowroom && (
                          <button
                            type="button"
                            onClick={onOpenShowroom}
                            className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-600 transition-colors"
                          >
                            🛋 Открыть шоурум и свет
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {selectedMod.hasCountertop && (
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Столешница</span>
                    <button
                      type="button"
                      onClick={() => onApplyMaterialAll('top', selectedMod.topMaterialId)}
                      className="text-blue-600 hover:underline"
                    >
                      Ко всем
                    </button>
                  </div>
                  <select
                    value={selectedMod.topMaterialId}
                    onChange={(e) =>
                      onUpdateModule(selectedMod.id, { topMaterialId: e.target.value }, true)
                    }
                    className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900"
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
          </div>
        )}
      </div>
    </aside>
  );
};
