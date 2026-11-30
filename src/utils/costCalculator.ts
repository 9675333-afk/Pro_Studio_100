import { MATERIAL_MAP } from '../data/materials';
import { BOMResult, CostCategorySummary, PartRow, PriceConfig, SceneModule } from '../types/furniture';

function sqMmToSqM(lengthMm: number, widthMm: number): number {
  return (Math.max(1, lengthMm) * Math.max(1, widthMm)) / 1_000_000;
}

function getMatName(id: string): string {
  return MATERIAL_MAP[id]?.name ?? id;
}

export function calculateBOM(modules: SceneModule[], priceConfig: PriceConfig): BOMResult {
  const parts: PartRow[] = [];
  const materialAreaById: Record<string, number> = {};
  let hdfArea = 0;
  let totalEdge04 = 0;
  let totalEdge20 = 0;

  let hinges = 0;
  let runners = 0;
  let handles = 0;
  let legs = 0;
  let rods = 0;
  let sinks = 0;

  const addPart = (
    mod: SceneModule,
    partName: string,
    materialId: string,
    lengthMm: number,
    widthMm: number,
    thicknessMm: number,
    quantity: number,
    edge04PerPieceM: number,
    edge20PerPieceM: number,
    isHdf = false,
  ) => {
    const areaSqm = sqMmToSqM(lengthMm, widthMm) * quantity;
    const edge04M = edge04PerPieceM * quantity;
    const edge20M = edge20PerPieceM * quantity;

    parts.push({
      moduleId: mod.id,
      moduleName: mod.name,
      partName,
      materialId,
      materialName: isHdf ? 'ХДФ 4 мм Белый' : getMatName(materialId),
      lengthMm: Math.round(lengthMm),
      widthMm: Math.round(widthMm),
      thicknessMm,
      quantity,
      areaSqm,
      edge04M,
      edge20M,
    });

    if (isHdf) {
      hdfArea += areaSqm;
    } else {
      materialAreaById[materialId] = (materialAreaById[materialId] ?? 0) + areaSqm;
    }
    totalEdge04 += edge04M;
    totalEdge20 += edge20M;
  };

  for (const mod of modules) {
    if (!mod.visible) continue;

    const t = mod.thickness || 16;
    const plinthH = mod.hasPlinth ? 100 : 0;
    const topThick = mod.hasCountertop ? 38 : 0;
    const carcassH = Math.max(120, mod.h - plinthH - topThick);
    const carcassD = mod.hasCountertop ? Math.max(200, mod.d - 20) : mod.d;

    if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
      const lengthMm = Math.max(mod.w, mod.d, mod.h);
      const sorted = [mod.w, mod.h, mod.d].sort((a, b) => b - a);
      const edge20 = ((sorted[0] + sorted[1]) * 2) / 1000;
      addPart(
        mod,
        mod.kind === 'countertop-board' ? 'Столешница' : mod.kind === 'shelf-board' ? 'Полка' : 'Панель',
        mod.bodyMaterialId,
        sorted[0],
        sorted[1],
        sorted[2],
        1,
        0,
        edge20,
      );
      continue;
    }

    if (mod.kind === 'desk') {
      // Desk top + 2 side legs + modesty panel + drawers
      addPart(mod, 'Столешница стола', mod.bodyMaterialId, mod.w, mod.d, t, 1, 0, ((mod.w + mod.d) * 2) / 1000);
      addPart(mod, 'Опора боковая', mod.bodyMaterialId, mod.h - t, mod.d - 40, t, 2, ((mod.h - t) * 2 + (mod.d - 40)) / 1000, (mod.h - t) / 1000);
      addPart(mod, 'Царга жесткости', mod.bodyMaterialId, mod.w - t * 2, 320, t, 1, ((mod.w - t * 2) * 2) / 1000, 0);
      if (mod.drawerCount > 0) {
        const dw = 360;
        const dh = 150;
        addPart(mod, 'Фасад ящика', mod.frontMaterialId, dw, dh, t, mod.drawerCount, 0, ((dw + dh) * 2) / 1000);
        addPart(mod, 'Короб ящика (комплект)', mod.bodyMaterialId, 450, 120, t, mod.drawerCount * 3, 1.2, 0);
        runners += mod.drawerCount;
        handles += mod.drawerCount;
      }
      continue;
    }

    // Standard cabinet carcass: 2 sides + bottom + top (or 2 stretchers for countertop cabinets)
    addPart(
      mod,
      'Боковина корпуса',
      mod.bodyMaterialId,
      carcassH,
      carcassD,
      t,
      2,
      ((carcassH + carcassD * 2) / 1000),
      carcassH / 1000,
    );

    const innerW = Math.max(100, mod.w - t * 2);
    addPart(mod, 'Дно корпуса', mod.bodyMaterialId, innerW, carcassD, t, 1, innerW / 1000, innerW / 1000);

    if (mod.hasCountertop) {
      // 2 top stretchers + countertop
      addPart(mod, 'Царга верхняя', mod.bodyMaterialId, innerW, 100, t, 2, (innerW * 2) / 1000, 0);
      addPart(
        mod,
        'Столешница 38 мм',
        mod.topMaterialId,
        mod.w,
        mod.d,
        38,
        1,
        0,
        (mod.w + mod.d * 2) / 1000,
      );
    } else {
      addPart(mod, 'Крышка корпуса', mod.bodyMaterialId, innerW, carcassD, t, 1, innerW / 1000, innerW / 1000);
    }

    // Back HDF
    addPart(mod, 'Задняя стенка ХДФ', 'hdf', carcassH - 6, mod.w - 6, 4, 1, 0, 0, true);

    // Plinth & adjustable legs
    if (mod.hasPlinth) {
      addPart(mod, 'Цоколь', mod.bodyMaterialId, mod.w, plinthH, t, 1, (mod.w * 2) / 1000, 0);
      legs += mod.w > 1100 ? 6 : 4;
    }

    // Center divider for wide wardrobes
    if (mod.kind === 'wardrobe-sliding' || mod.w >= 1200) {
      addPart(mod, 'Перегородка вертикальная', mod.bodyMaterialId, carcassH - t * 2, carcassD - 60, t, 1, (carcassH - t * 2) / 1000, 0);
    }

    // Internal shelves
    if (mod.shelfCount > 0) {
      const shelfW = mod.kind === 'wardrobe-sliding' ? (innerW - t) / 2 : innerW;
      const shelfD = Math.max(120, carcassD - 30);
      addPart(mod, 'Полка вкладная', mod.bodyMaterialId, shelfW, shelfD, t, mod.shelfCount, 0, shelfW / 1000);
    }

    // Doors
    if (mod.doorCount > 0) {
      const doorW = Math.max(120, (mod.w - 4) / mod.doorCount);
      const doorH = mod.hasOven ? Math.max(150, carcassH - 600) : carcassH - 4;
      const isGlass = mod.kind === 'wall-glass';
      if (isGlass) {
        // Frame + glass
        addPart(mod, 'Рамка фасада витрины', mod.frontMaterialId, doorW, doorH, 18, mod.doorCount, 0, ((doorW + doorH) * 2) / 1000);
        addPart(mod, 'Стекло вставка', 'glass-tinted', Math.max(60, doorW - 90), Math.max(80, doorH - 90), 4, mod.doorCount, 0, 0);
      } else {
        addPart(mod, 'Фасад двери', mod.frontMaterialId, doorW, doorH, 18, mod.doorCount, 0, ((doorW + doorH) * 2) / 1000);
      }

      if (mod.kind !== 'wardrobe-sliding') {
        const hingesPerDoor = doorH > 1600 ? 4 : doorH > 1000 ? 3 : 2;
        hinges += mod.doorCount * hingesPerDoor;
      }
      handles += mod.doorCount;
    }

    // Drawers
    if (mod.drawerCount > 0) {
      const drW = mod.kind === 'wardrobe-sliding' ? Math.max(300, (innerW - t) / 2 - 4) : mod.w - 4;
      const drH = mod.hasOven ? 140 : Math.max(130, (carcassH - 8) / mod.drawerCount);
      addPart(mod, 'Фасад ящика', mod.frontMaterialId, drW, drH, 18, mod.drawerCount, 0, ((drW + drH) * 2) / 1000);
      const boxD = Math.max(250, carcassD - 70);
      addPart(mod, 'Боковины и задник ящика', mod.bodyMaterialId, boxD, Math.max(90, drH - 45), t, mod.drawerCount * 3, 1.1, 0);
      runners += mod.drawerCount;
      handles += mod.drawerCount;
    }

    if (mod.hasRod) {
      rods += 1;
    }
    if (mod.hasSink) {
      sinks += 1;
    }
  }

  // Cost calculation
  const wasteFactor = 1 + (priceConfig.wastePercent || 0) / 100;
  let sheetMaterialCost = 0;
  let totalAreaSqm = 0;

  for (const [matId, area] of Object.entries(materialAreaById)) {
    totalAreaSqm += area;
    const unitPrice = priceConfig.materialPrices[matId] ?? MATERIAL_MAP[matId]?.defaultPricePerSqm ?? 1800;
    sheetMaterialCost += area * wasteFactor * unitPrice;
  }

  const hdfCost = hdfArea * wasteFactor * priceConfig.hdfPricePerSqm;
  totalAreaSqm += hdfArea;
  const materialsCost = sheetMaterialCost + hdfCost;

  const edgeCost = totalEdge04 * priceConfig.edge04PerM + totalEdge20 * priceConfig.edge20PerM;
  const totalEdgeM = totalEdge04 + totalEdge20;

  const hardwareCost =
    hinges * priceConfig.hingePrice +
    runners * priceConfig.runnerPrice +
    handles * priceConfig.handlePrice +
    legs * priceConfig.legPrice +
    rods * priceConfig.rodPrice +
    sinks * priceConfig.sinkPrice;

  const cuttingLabor = totalAreaSqm * priceConfig.cuttingPerSqm;
  const edgingLabor = totalEdgeM * priceConfig.edgingPerM;
  const assemblyLabor = (materialsCost + hardwareCost) * ((priceConfig.assemblyPercent || 0) / 100);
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
    [headers.join(';'), ...rows.map((r) => r.join(';')), ...summaryRows.map((r) => r.join(';'))].join('\n');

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
