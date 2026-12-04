import { MATERIAL_MAP } from '../data/materials';
import { BOMResult, CostCategorySummary, PartRow, PriceConfig, SceneModule } from '../types/furniture';
import { buildProjectAssemblySpecs } from './partSpecBuilder';

/**
 * Смета и ведомость раскроя: читает уже рассчитанный Единый список деталей и фурнитуры,
 * ничего не пересчитывая заново по габаритам шкафов.
 */
export function calculateBOM(modules: SceneModule[], priceConfig: PriceConfig): BOMResult {
  const visibleModules = modules.filter((m) => m.visible);
  const { moduleSpecs, totalHardwareCounts } = buildProjectAssemblySpecs(
    visibleModules,
    priceConfig,
  );

  const parts: PartRow[] = [];
  const materialAreaById: Record<string, number> = {};
  let hdfArea = 0;
  let totalEdge04 = 0;
  let totalEdge20 = 0;

  for (const spec of moduleSpecs) {
    for (const row of spec.allRows) {
      parts.push({
        moduleId: row.moduleId,
        moduleName: spec.module.name,
        partName: row.partName,
        materialId: row.materialId,
        materialName: row.materialName,
        lengthMm: row.lengthMm,
        widthMm: row.widthMm,
        thicknessMm: row.thicknessMm,
        quantity: row.quantity,
        areaSqm: row.areaSqm,
        edge04M: row.edge04M,
        edge20M: row.edge20M,
      });

      if (row.isHdf) {
        hdfArea += row.areaSqm;
      } else {
        materialAreaById[row.materialId] =
          (materialAreaById[row.materialId] ?? 0) + row.areaSqm;
      }
      totalEdge04 += row.edge04M;
      totalEdge20 += row.edge20M;
    }
  }

  // Расчёт стоимости по готовым площадям, кромкам и фурнитуре
  const wasteFactor = 1 + (priceConfig.wastePercent || 0) / 100;
  let sheetMaterialCost = 0;
  let totalAreaSqm = 0;

  for (const [matId, area] of Object.entries(materialAreaById)) {
    totalAreaSqm += area;
    const unitPrice =
      priceConfig.materialPrices[matId] ?? MATERIAL_MAP[matId]?.defaultPricePerSqm ?? 1800;
    sheetMaterialCost += area * wasteFactor * unitPrice;
  }

  const hdfCost = hdfArea * wasteFactor * priceConfig.hdfPricePerSqm;
  totalAreaSqm += hdfArea;
  const materialsCost = sheetMaterialCost + hdfCost;

  const edgeCost = totalEdge04 * priceConfig.edge04PerM + totalEdge20 * priceConfig.edge20PerM;
  const totalEdgeM = totalEdge04 + totalEdge20;

  const { hinges, runners, handles, legs, rods, sinks } = totalHardwareCounts;
  const hardwareCost =
    hinges * priceConfig.hingePrice +
    runners * priceConfig.runnerPrice +
    handles * priceConfig.handlePrice +
    legs * priceConfig.legPrice +
    rods * priceConfig.rodPrice +
    sinks * priceConfig.sinkPrice;

  const cuttingLabor = totalAreaSqm * priceConfig.cuttingPerSqm;
  const edgingLabor = totalEdgeM * priceConfig.edgingPerM;
  const assemblyLabor =
    (materialsCost + hardwareCost) * ((priceConfig.assemblyPercent || 0) / 100);
  const laborCost = cuttingLabor + edgingLabor + assemblyLabor;

  const totalCost = Math.round(materialsCost + edgeCost + hardwareCost + laborCost);

  const summary: CostCategorySummary[] = [
    {
      key: 'materials',
      label: 'Плитные материалы и столешницы',
      quantityLabel: `${totalAreaSqm.toFixed(2)} м² (+${priceConfig.wastePercent}% раскрой)`,
      cost: Math.round(materialsCost),
    },
    {
      key: 'edge',
      label: 'Кромка ПВХ (0.4 и 2.0 мм)',
      quantityLabel: `${totalEdgeM.toFixed(1)} м.п.`,
      cost: Math.round(edgeCost),
    },
    {
      key: 'hardware',
      label: 'Фурнитура и комплектующие',
      quantityLabel: `Петли ${hinges} · Направл. ${runners} · Ручки ${handles}`,
      cost: Math.round(hardwareCost),
    },
    {
      key: 'labor',
      label: 'Распил, кромление и сборка',
      quantityLabel: `Сборка ${priceConfig.assemblyPercent}%`,
      cost: Math.round(laborCost),
    },
  ];

  return {
    parts,
    summary,
    materialsCost: Math.round(materialsCost),
    edgeCost: Math.round(edgeCost),
    hardwareCost: Math.round(hardwareCost),
    laborCost: Math.round(laborCost),
    totalCost,
    totalAreaSqm,
    totalEdgeM,
    hardwareCounts: { hinges, runners, handles, legs, rods, sinks },
  };
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function exportBOMtoCSV(bom: BOMResult, projectName: string): void {
  const headers = [
    'Модуль',
    'Деталь',
    'Материал',
    'Длина (мм)',
    'Ширина (мм)',
    'Толщина (мм)',
    'Кол-во',
    'Площадь (м2)',
    'Кромка 0.4 (м)',
    'Кромка 2.0 (м)',
  ];

  const rows = bom.parts.map((p) => [
    `"${p.moduleName.replace(/"/g, '""')}"`,
    `"${p.partName.replace(/"/g, '""')}"`,
    `"${p.materialName.replace(/"/g, '""')}"`,
    p.lengthMm,
    p.widthMm,
    p.thicknessMm,
    p.quantity,
    p.areaSqm.toFixed(3),
    p.edge04M.toFixed(2),
    p.edge20M.toFixed(2),
  ]);

  const summaryRows = [
    [],
    ['ИТОГОВАЯ СМЕТА', '', '', '', '', '', '', '', '', ''],
    ...bom.summary.map((s) => [`"${s.label}"`, `"${s.quantityLabel}"`, s.cost, 'руб.']),
    ['ИТОГО ПО ПРОЕКТУ', '', bom.totalCost, 'руб.'],
  ];

  const csvContent =
    '\uFEFF' +
    [
      headers.join(';'),
      ...rows.map((r) => r.join(';')),
      ...summaryRows.map((r) => r.join(';')),
    ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = projectName.trim().replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_') || 'pro100_project';
  a.download = `${safeName}_smeta.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
