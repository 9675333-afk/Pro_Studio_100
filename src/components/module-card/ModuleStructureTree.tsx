import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Wrench } from 'lucide-react';
import { AssemblyPartSpecRow, ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import { StructuralBox } from '../../utils/sectionMath';

interface ModuleStructureTreeProps {
  moduleSpec: ModuleAssemblySpec | null;
  hasBacklight: boolean;
  selectedPartKey: string | null;
  onTogglePartRow: (key: string, boxes: StructuralBox[]) => void;
  onClearSelection: () => void;
}

export const ModuleStructureTree: React.FC<ModuleStructureTreeProps> = ({
  moduleSpec,
  hasBacklight,
  selectedPartKey,
  onTogglePartRow,
  onClearSelection,
}) => {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    carcass: true,
    facade: true,
    countertop: true,
    hardware: true,
  });

  const renderPartGroup = (
    groupKey: string,
    title: string,
    rows: AssemblyPartSpecRow[],
    accentClass: string,
  ) => {
    if (rows.length === 0) return null;
    const isExpanded = expandedGroups[groupKey] ?? true;
    return (
      <div key={groupKey} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setExpandedGroups((prev) => ({ ...prev, [groupKey]: !isExpanded }))}
          className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
        >
          <span className="flex items-center gap-1.5">
            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span className={accentClass}>{title}</span>
          </span>
          <span className="font-mono-num text-[10px] text-slate-500">{rows.length}</span>
        </button>
        {isExpanded && (
          <div className="divide-y divide-slate-100">
            {rows.map((r) => {
              const rowKey = `${groupKey}_${r.position}_${r.partName}`;
              const isSel = selectedPartKey === rowKey;
              return (
                <button
                  key={rowKey}
                  type="button"
                  onClick={() => onTogglePartRow(rowKey, r.localBoxes)}
                  title="Клик — подсветить деталь на 3D-модели"
                  className={`flex w-full flex-col gap-0.5 px-2.5 py-1.5 text-left transition-colors ${
                    isSel ? 'bg-blue-50 text-blue-950' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-medium">
                      <span className="mr-1 font-mono-num text-[10px] text-slate-400">
                        {r.position}.
                      </span>
                      {r.partName}
                    </span>
                    <span className="shrink-0 font-mono-num text-[10px] font-semibold text-slate-600">
                      ×{r.quantity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="font-mono-num">
                      {r.lengthMm}×{r.widthMm}×{r.thicknessMm} мм
                    </span>
                    <span className="truncate max-w-[115px]">{r.materialName}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="cad-scroll hidden lg:flex lg:col-span-3 flex-col gap-2.5 overflow-y-auto border-r border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Структура модуля
        </span>
        {selectedPartKey && (
          <button
            type="button"
            onClick={onClearSelection}
            className="text-[10px] font-medium text-blue-600 hover:underline"
          >
            Снять выделение
          </button>
        )}
      </div>

      {moduleSpec && (
        <div className="flex flex-col gap-2">
          {renderPartGroup('carcass', 'Корпус', moduleSpec.carcassRows, 'text-slate-800')}
          {renderPartGroup('facade', 'Фасады', moduleSpec.facadeRows, 'text-teal-800')}
          {renderPartGroup('countertop', 'Столешница', moduleSpec.countertopRows, 'text-amber-800')}

          {(moduleSpec.hardwareRows.length > 0 || hasBacklight) && (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setExpandedGroups((prev) => ({ ...prev, hardware: !prev.hardware }))
                }
                className="flex w-full items-center justify-between bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                <span className="flex items-center gap-1.5">
                  {expandedGroups.hardware ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <Wrench className="h-3 w-3 text-slate-500" />
                  <span>Фурнитура и свет</span>
                </span>
                <span className="font-mono-num text-[10px] text-slate-500">
                  {moduleSpec.hardwareRows.length + (hasBacklight ? 1 : 0)}
                </span>
              </button>
              {expandedGroups.hardware && (
                <div className="divide-y divide-slate-100 px-2.5 py-1 text-[11px]">
                  {moduleSpec.hardwareRows.map((hw, idx) => (
                    <div key={`${hw.code}_${idx}`} className="flex items-center justify-between gap-2 py-1">
                      <span className="truncate text-slate-700">{hw.name}</span>
                      <span className="shrink-0 font-mono-num text-[10px] font-semibold text-slate-600">
                        {hw.quantity} шт
                      </span>
                    </div>
                  ))}
                  {hasBacklight && (
                    <div className="flex items-center justify-between gap-2 py-1 text-amber-800">
                      <span className="truncate">Профиль LED с рассеивателем</span>
                      <span className="shrink-0 font-mono-num text-[10px] font-semibold">
                        1 компл.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
