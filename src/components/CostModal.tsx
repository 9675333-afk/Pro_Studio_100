import React, { useState } from 'react';
import { AlertTriangle, FileSpreadsheet, RotateCcw, X } from 'lucide-react';
import { MATERIALS, createDefaultPriceConfig } from '../data/materials';
import { BOMResult, PriceConfig } from '../types/furniture';
import { exportBOMtoCSV, formatCurrency } from '../utils/costCalculator';
import { MathNumberInput } from './MathNumberInput';

interface CostModalProps {
  open: boolean;
  projectName: string;
  bom: BOMResult;
  priceConfig: PriceConfig;
  onUpdatePriceConfig: (next: PriceConfig) => void;
  onClose: () => void;
}

export const CostModal: React.FC<CostModalProps> = ({
  open,
  projectName,
  bom,
  priceConfig,
  onUpdatePriceConfig,
  onClose,
}) => {
  const [tab, setTab] = useState<'summary' | 'parts' | 'pricelist'>('summary');

  if (!open) return null;

  const updateField = <K extends keyof PriceConfig>(key: K, value: PriceConfig[K]) => {
    onUpdatePriceConfig({ ...priceConfig, [key]: value });
  };

  const updateMaterialPrice = (matId: string, price: number) => {
    onUpdatePriceConfig({
      ...priceConfig,
      materialPrices: {
        ...priceConfig.materialPrices,
        [matId]: Math.max(0, price),
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Расчет стоимости и прайс-лист проекта
            </h2>
            <p className="text-xs text-slate-500">
              {projectName} · Деталей в раскрое: {bom.parts.reduce((acc, p) => acc + p.quantity, 0)} шт.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-[11px] text-slate-500">Итого по смете</div>
              <div className="font-mono-num text-lg font-bold text-blue-700">
                {formatCurrency(bom.totalCost)}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5">
            {(
              [
                ['summary', 'Смета проекта'],
                ['parts', `Деталировка (${bom.parts.length})`],
                ['pricelist', 'Прайс-лист (редактор цен)'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => exportBOMtoCSV(bom, projectName)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            <span>Экспорт в CSV</span>
          </button>
        </div>

        {/* Content */}
        <div className="cad-scroll flex-1 overflow-y-auto p-5">
          {tab === 'summary' && (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Площадь плит</div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                    {bom.totalAreaSqm.toFixed(2)} м²
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Длина кромки</div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                    {bom.totalEdgeM.toFixed(1)} м.п.
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Петли / Направляющие</div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                    {bom.hardwareCounts.hinges} / {bom.hardwareCounts.runners} шт
                  </div>
                </div>
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
                  <div className="text-[11px] text-blue-700">Общая стоимость</div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-blue-800">
                    {formatCurrency(bom.totalCost)}
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Статья затрат</th>
                      <th className="px-4 py-2.5 font-semibold">Объем / Примечание</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Сумма</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bom.summary.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{row.label}</td>
                        <td className="px-4 py-3 font-mono-num text-slate-600">{row.quantityLabel}</td>
                        <td className="px-4 py-3 text-right font-mono-num font-semibold text-slate-900">
                          {formatCurrency(row.cost)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50 font-bold text-slate-900">
                      <td className="px-4 py-3">ИТОГО ПО ПРОЕКТУ</td>
                      <td className="px-4 py-3 text-slate-500 font-normal">
                        Все цены настраиваются во вкладке «Прайс-лист»
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-base text-blue-700">
                        {formatCurrency(bom.totalCost)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {bom.priceGaps && bom.priceGaps.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <div className="font-semibold">
                      Неполные данные прайс-листа ({bom.priceGaps.length})
                    </div>
                    <p className="mt-0.5 text-[11px] text-amber-800">
                      Для позиций ниже не задана цена или указан 0 ₽ — уточните стоимость во вкладке «Прайс-лист»:
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {bom.priceGaps.map((gap) => (
                        <span
                          key={`${gap.kind}-${gap.itemId}`}
                          className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900"
                        >
                          {gap.label} ({gap.reason === 'missing-price' ? 'нет в прайсе' : '0 ₽'})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 p-4">
                <h3 className="text-xs font-semibold text-slate-800 mb-2">
                  Спецификация фурнитуры и комплектующих
                </h3>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                  <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Петли мебельные</span>
                    <span className="font-mono-num font-semibold">{bom.hardwareCounts.hinges} шт</span>
                  </div>
                  <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Направляющие ящиков</span>
                    <span className="font-mono-num font-semibold">{bom.hardwareCounts.runners} пар</span>
                  </div>
                  <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Ручки мебельные</span>
                    <span className="font-mono-num font-semibold">{bom.hardwareCounts.handles} шт</span>
                  </div>
                  <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Опоры регулируемые</span>
                    <span className="font-mono-num font-semibold">{bom.hardwareCounts.legs} шт</span>
                  </div>
                  <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Штанги овальные</span>
                    <span className="font-mono-num font-semibold">{bom.hardwareCounts.rods} шт</span>
                  </div>
                  <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Мойки со смесителем</span>
                    <span className="font-mono-num font-semibold">{bom.hardwareCounts.sinks} шт</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'parts' && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Модуль</th>
                    <th className="px-3 py-2 font-semibold">Деталь</th>
                    <th className="px-3 py-2 font-semibold">Материал</th>
                    <th className="px-3 py-2 text-right font-semibold">Размер (мм)</th>
                    <th className="px-3 py-2 text-right font-semibold">Шт</th>
                    <th className="px-3 py-2 text-right font-semibold">Площадь</th>
                    <th className="px-3 py-2 text-right font-semibold">Кромка</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bom.parts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        В проекте пока нет видимых модулей.
                      </td>
                    </tr>
                  ) : (
                    bom.parts.map((p, idx) => (
                      <tr key={`${p.moduleId}_${p.partName}_${idx}`} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-900">{p.moduleName}</td>
                        <td className="px-3 py-2 text-slate-700">{p.partName}</td>
                        <td className="px-3 py-2 text-slate-600">{p.materialName}</td>
                        <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                          {p.lengthMm} × {p.widthMm} × {p.thicknessMm}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">{p.quantity}</td>
                        <td className="px-3 py-2 text-right font-mono-num">{p.areaSqm.toFixed(3)} м²</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {(p.edge04M + p.edge20M).toFixed(2)} м
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'pricelist' && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  Изменяйте расценки на материалы, фурнитуру и работы — итоговая смета обновляется мгновенно.
                </p>
                <button
                  type="button"
                  onClick={() => onUpdatePriceConfig(createDefaultPriceConfig())}
                  className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Сбросить по умолчанию</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {/* Materials */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <h3 className="mb-3 text-xs font-bold text-slate-800">
                    Плитные материалы и столешницы (₽ / м²)
                  </h3>
                  <div className="flex flex-col gap-2">
                    {MATERIALS.map((mat) => (
                      <div key={mat.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-4 w-4 shrink-0 rounded border border-slate-300"
                            style={{ backgroundColor: mat.color }}
                          />
                          <span className="truncate text-slate-700">{mat.name}</span>
                        </div>
                        <MathNumberInput
                          min={0}
                          step={50}
                          value={priceConfig.materialPrices[mat.id] ?? mat.defaultPricePerSqm}
                          onCommit={(val) => updateMaterialPrice(mat.id, val)}
                          className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                        />
                      </div>
                    ))}
                    <div className="flex items-center justify-between gap-2 text-xs border-t border-slate-100 pt-2">
                      <span className="text-slate-700">ХДФ 4 мм (задние стенки)</span>
                      <MathNumberInput
                        min={0}
                        step={20}
                        value={priceConfig.hdfPricePerSqm}
                        onCommit={(val) => updateField('hdfPricePerSqm', val)}
                        className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Hardware & Labor */}
                <div className="flex flex-col gap-4">
                  <div className="rounded-lg border border-slate-200 p-4">
                    <h3 className="mb-3 text-xs font-bold text-slate-800">
                      Кромка (₽ / м.п.) и фурнитура (₽ / шт)
                    </h3>
                    <div className="grid grid-cols-1 gap-2 text-xs">
                      {(
                        [
                          ['edge04PerM', 'Кромка ПВХ 0.4 мм (м.п.)'],
                          ['edge20PerM', 'Кромка ПВХ 2.0 мм (м.п.)'],
                          ['hingePrice', 'Петля с доводчиком (шт)'],
                          ['runnerPrice', 'Направляющие ящика (пара)'],
                          ['handlePrice', 'Ручка мебельная (шт)'],
                          ['legPrice', 'Опора регулируемая (шт)'],
                          ['rodPrice', 'Штанга для одежды (шт)'],
                          ['sinkPrice', 'Мойка со смесителем (компл.)'],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field} className="flex items-center justify-between gap-2">
                          <span className="text-slate-700">{label}</span>
                          <MathNumberInput
                            min={0}
                            step={10}
                            value={priceConfig[field]}
                            onCommit={(val) => updateField(field, val)}
                            className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 p-4">
                    <h3 className="mb-3 text-xs font-bold text-slate-800">
                      Производство, раскрой и сборка
                    </h3>
                    <div className="grid grid-cols-1 gap-2 text-xs">
                      {(
                        [
                          ['cuttingPerSqm', 'Распил плиты (₽ / м²)'],
                          ['edgingPerM', 'Кромление (₽ / м.п.)'],
                          ['wastePercent', 'Технологический запас на раскрой (%)'],
                          ['assemblyPercent', 'Сборка и монтаж (% от материалов)'],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field} className="flex items-center justify-between gap-2">
                          <span className="text-slate-700">{label}</span>
                          <MathNumberInput
                            min={0}
                            max={field.includes('Percent') ? 100 : 100000}
                            step={1}
                            value={priceConfig[field]}
                            onCommit={(val) => updateField(field, val)}
                            className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
