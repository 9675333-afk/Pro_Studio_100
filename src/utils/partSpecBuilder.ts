import { MATERIAL_MAP } from '../data/materials';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { PriceConfig, SceneModule } from '../types/furniture';
import { StructuralBox } from './sectionMath';

export interface AssemblyPartSpecRow {
  position: number;
  moduleId: string;
  moduleIndex: number;
  partName: string;
  group: 'carcass' | 'facade' | 'countertop';
  quantity: number;
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  edgeL1: string;
  edgeL2: string;
  edgeW1: string;
  edgeW2: string;
  materialName: string;
  grooveOrNote: string;
  localBoxes: StructuralBox[]; // in module-local coords (cx, cy, cz, w, h, d, rotY=0)
}

export interface AssemblyHardwareRow {
  position?: string;
  code: string;
  name: string;
  quantity: number;
  note: string;
}

export interface ModuleAssemblySpec {
  module: SceneModule;
  moduleIndex: number; // 1-based ("корпус 1", "корпус 2"...)
  carcassRows: AssemblyPartSpecRow[];
  facadeRows: AssemblyPartSpecRow[];
  countertopRows: AssemblyPartSpecRow[];
  hardwareRows: AssemblyHardwareRow[];
  allRows: AssemblyPartSpecRow[];
}

export interface MaterialSummaryRow {
  materialId: string;
  materialName: string;
  categoryLabel: string;
  thicknessMm: number;
  totalAreaSqm: number;
  totalParts: number;
  edge20M: number;
  edge04M: number;
  estimatedCost: number;
}

export function buildProjectAssemblySpecs(
  modules: SceneModule[],
  priceConfig?: PriceConfig,
): {
  moduleSpecs: ModuleAssemblySpec[];
  materialSummaries: MaterialSummaryRow[];
  totalHardware: AssemblyHardwareRow[];
} {
  let nextPos = 1;
  const moduleSpecs: ModuleAssemblySpec[] = [];
  const matAgg = new Map<string, MaterialSummaryRow>();
  const hwAgg = new Map<string, AssemblyHardwareRow>();

  const addMatUsage = (
    materialId: string,
    materialName: string,
    categoryLabel: string,
    thicknessMm: number,
    lengthMm: number,
    widthMm: number,
    qty: number,
    eL1: string,
    eL2: string,
    eW1: string,
    eW2: string,
  ) => {
    const area = (lengthMm * widthMm * qty) / 1_000_000;
    let e20 = 0;
    let e04 = 0;
    const countEdge = (code: string, edgeLenMm: number) => {
      if (!code || code === '—') return;
      if (code.startsWith('2')) e20 += (edgeLenMm * qty) / 1000;
      else e04 += (edgeLenMm * qty) / 1000;
    };
    countEdge(eL1, lengthMm);
    countEdge(eL2, lengthMm);
    countEdge(eW1, widthMm);
    countEdge(eW2, widthMm);

    const key = `${materialId}_${thicknessMm}`;
    const existing = matAgg.get(key);
    const unitPrice =
      thicknessMm <= 4
        ? priceConfig?.hdfPricePerSqm ?? 420
        : priceConfig?.materialPrices[materialId] ?? MATERIAL_MAP[materialId]?.defaultPricePerSqm ?? 1800;

    if (existing) {
      existing.totalAreaSqm += area;
      existing.totalParts += qty;
      existing.edge20M += e20;
      existing.edge04M += e04;
      existing.estimatedCost += area * unitPrice;
    } else {
      matAgg.set(key, {
        materialId,
        materialName,
        categoryLabel,
        thicknessMm,
        totalAreaSqm: area,
        totalParts: qty,
        edge20M: e20,
        edge04M: e04,
        estimatedCost: area * unitPrice,
      });
    }
  };

  const addHardware = (list: AssemblyHardwareRow[], name: string, qty: number, note = '', code = '') => {
    if (qty <= 0) return;
    list.push({ code, name, quantity: qty, note });
    const prev = hwAgg.get(name);
    if (prev) prev.quantity += qty;
    else hwAgg.set(name, { code, name, quantity: qty, note });
  };

  modules.forEach((mod, idx) => {
    const moduleIndex = idx + 1;
    const bodyMat = MATERIAL_MAP[mod.bodyMaterialId];
    const frontMat = MATERIAL_MAP[mod.frontMaterialId];
    const topMat = MATERIAL_MAP[mod.topMaterialId];
    const bodyName = bodyMat?.name ?? 'ЛДСП 16 мм';
    const isMilled = (mod.frontStyle ?? 'profile-classic') === 'profile-classic';
    const prof = FACADE_PROFILE_MAP[mod.frontProfileId ?? 'fiesta-classic'] ?? FACADE_PROFILE_MAP['fiesta-classic'];
    const frontThick = isMilled ? prof.thicknessMm : 18;
    const frontNameBase = frontMat?.name ?? 'МДФ 18 мм';
    const frontName = isMilled ? frontNameBase.replace(/18\s*мм/i, `${frontThick} мм`) : frontNameBase;
    const topName = topMat?.name ?? 'Столешница 38 мм';

    const t = mod.thickness || 16;
    const W = mod.w;
    const H = mod.h;
    const D = mod.d;
    const plinthH = mod.hasPlinth ? 100 : 0;
    const topThick = mod.hasCountertop ? 38 : 0;
    const carcassH = Math.max(120, H - plinthH - topThick);
    const carcassD = mod.hasCountertop
      ? Math.max(200, D - 35)
      : D - (mod.doorCount > 0 || mod.drawerCount > 0 ? 18 : 0);
    const carcassCenterZ = mod.hasCountertop ? -12 : -9;
    const carcassBaseY = plinthH;
    const innerW = Math.max(40, W - t * 2);

    const carcassRows: AssemblyPartSpecRow[] = [];
    const facadeRows: AssemblyPartSpecRow[] = [];
    const countertopRows: AssemblyPartSpecRow[] = [];
    const hardwareRows: AssemblyHardwareRow[] = [];

    const pushRow = (
      target: AssemblyPartSpecRow[],
      row: Omit<AssemblyPartSpecRow, 'position' | 'moduleId' | 'moduleIndex'>,
    ) => {
      const pos = nextPos++;
      target.push({
        ...row,
        position: pos,
        moduleId: mod.id,
        moduleIndex,
      });
      const matId =
        row.group === 'facade'
          ? mod.frontMaterialId
          : row.group === 'countertop'
            ? mod.topMaterialId
            : row.thicknessMm <= 4
              ? 'hdf'
              : mod.bodyMaterialId;
      const catLabel =
        row.thicknessMm <= 4
          ? 'ХДФ 4 мм'
          : row.group === 'facade'
            ? frontMat?.categoryLabel ?? 'Фасад'
            : row.group === 'countertop'
              ? topMat?.categoryLabel ?? 'Столешница'
              : bodyMat?.categoryLabel ?? 'Корпус';
      addMatUsage(
        matId,
        row.materialName,
        catLabel,
        row.thicknessMm,
        row.lengthMm,
        row.widthMm,
        row.quantity,
        row.edgeL1,
        row.edgeL2,
        row.edgeW1,
        row.edgeW2,
      );
    };

    if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
      const isTop = mod.kind === 'countertop-board';
      const rowMat = isTop ? topName : bodyName;
      pushRow(isTop ? countertopRows : carcassRows, {
        partName: mod.name,
        group: isTop ? 'countertop' : 'carcass',
        quantity: 1,
        lengthMm: Math.max(W, D),
        widthMm: Math.min(W, D),
        thicknessMm: H,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '2/19',
        edgeW2: '2/19',
        materialName: rowMat,
        grooveOrNote: '—',
        localBoxes: [{ cx: 0, cy: H / 2, cz: 0, w: W, h: H, d: D, rotY: 0, role: isTop ? 'top' : 'body' }],
      });
    } else {
      // Left & Right side uprights (стойки)
      pushRow(carcassRows, {
        partName: 'Стойка левая',
        group: 'carcass',
        quantity: 1,
        lengthMm: carcassH,
        widthMm: carcassD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '0,5/19',
        materialName: bodyName,
        grooveOrNote: 'паз 4 × 7 × 16',
        localBoxes: [
          {
            cx: -W / 2 + t / 2,
            cy: carcassBaseY + carcassH / 2,
            cz: carcassCenterZ,
            w: t,
            h: carcassH,
            d: carcassD,
            rotY: 0,
            role: 'body',
          },
        ],
      });
      pushRow(carcassRows, {
        partName: 'Стойка правая',
        group: 'carcass',
        quantity: 1,
        lengthMm: carcassH,
        widthMm: carcassD,
        thicknessMm: t,
        edgeL1: '0,5/19',
        edgeL2: '2/19',
        edgeW1: '—',
        edgeW2: '0,5/19',
        materialName: bodyName,
        grooveOrNote: 'паз 4 × 7 × 16',
        localBoxes: [
          {
            cx: W / 2 - t / 2,
            cy: carcassBaseY + carcassH / 2,
            cz: carcassCenterZ,
            w: t,
            h: carcassH,
            d: carcassD,
            rotY: 0,
            role: 'body',
          },
        ],
      });

      // Bottom (дно)
      pushRow(carcassRows, {
        partName: 'Дно',
        group: 'carcass',
        quantity: 1,
        lengthMm: innerW,
        widthMm: carcassD,
        thicknessMm: t,
        edgeL1: '0,5/19',
        edgeL2: '2/19',
        edgeW1: '0,5/19',
        edgeW2: '0,5/19',
        materialName: bodyName,
        grooveOrNote: 'паз 4 × 7 × 16',
        localBoxes: [
          {
            cx: 0,
            cy: carcassBaseY + t / 2,
            cz: carcassCenterZ,
            w: innerW,
            h: t,
            d: carcassD,
            rotY: 0,
            role: 'body',
          },
        ],
      });

      // Top / Stretchers (крыша или монтажные планки)
      if (mod.hasCountertop && !mod.hasOven) {
        pushRow(carcassRows, {
          partName: 'Монтажная планка',
          group: 'carcass',
          quantity: 2,
          lengthMm: innerW,
          widthMm: 80,
          thicknessMm: t,
          edgeL1: '0,5/19',
          edgeL2: '2/19',
          edgeW1: '—',
          edgeW2: '—',
          materialName: bodyName,
          grooveOrNote: '—',
          localBoxes: [
            {
              cx: 0,
              cy: carcassBaseY + carcassH - t / 2,
              cz: carcassCenterZ + carcassD / 2 - 40,
              w: innerW,
              h: t,
              d: 80,
              rotY: 0,
              role: 'body',
            },
            {
              cx: 0,
              cy: carcassBaseY + carcassH - t / 2,
              cz: carcassCenterZ - carcassD / 2 + 40,
              w: innerW,
              h: t,
              d: 80,
              rotY: 0,
              role: 'body',
            },
          ],
        });
      } else {
        pushRow(carcassRows, {
          partName: 'Крыша',
          group: 'carcass',
          quantity: 1,
          lengthMm: innerW,
          widthMm: carcassD,
          thicknessMm: t,
          edgeL1: '2/19',
          edgeL2: '0,5/19',
          edgeW1: '—',
          edgeW2: '—',
          materialName: bodyName,
          grooveOrNote: 'паз 4 × 7 × 16',
          localBoxes: [
            {
              cx: 0,
              cy: carcassBaseY + carcassH - t / 2,
              cz: carcassCenterZ,
              w: innerW,
              h: t,
              d: carcassD,
              rotY: 0,
              role: 'body',
            },
          ],
        });
      }

      // Vertical divider
      const hasDivider = mod.kind === 'wardrobe-sliding' || (W >= 900 && mod.kind !== 'desk');
      if (hasDivider) {
        pushRow(carcassRows, {
          partName: 'Перегородка',
          group: 'carcass',
          quantity: 1,
          lengthMm: carcassH - t * 2,
          widthMm: Math.max(120, carcassD - 20),
          thicknessMm: t,
          edgeL1: '2/19',
          edgeL2: '0,5/19',
          edgeW1: '—',
          edgeW2: '—',
          materialName: bodyName,
          grooveOrNote: '—',
          localBoxes: [
            {
              cx: 0,
              cy: carcassBaseY + carcassH / 2,
              cz: carcassCenterZ - 10,
              w: t,
              h: carcassH - t * 2,
              d: Math.max(120, carcassD - 20),
              rotY: 0,
              role: 'body',
            },
          ],
        });
      }

      // Shelves
      if (mod.shelfCount > 0) {
        const shelfW = hasDivider ? Math.round(innerW / 2 - t / 2) : innerW;
        const shelfX = hasDivider ? -innerW / 4 - t / 4 : 0;
        const shelfD = Math.max(100, carcassD - 36);
        const usableH = carcassH - t * 2;
        const shelfBoxes: StructuralBox[] = [];
        for (let s = 1; s <= mod.shelfCount; s++) {
          shelfBoxes.push({
            cx: shelfX,
            cy: carcassBaseY + t + (usableH / (mod.shelfCount + 1)) * s,
            cz: carcassCenterZ - 8,
            w: shelfW,
            h: t,
            d: shelfD,
            rotY: 0,
            role: 'body',
          });
        }
        pushRow(carcassRows, {
          partName: 'Полка',
          group: 'carcass',
          quantity: mod.shelfCount,
          lengthMm: shelfW,
          widthMm: shelfD,
          thicknessMm: t,
          edgeL1: '2/19',
          edgeL2: '0,5/19',
          edgeW1: '—',
          edgeW2: '—',
          materialName: bodyName,
          grooveOrNote: '—',
          localBoxes: shelfBoxes,
        });
      }

      // Back HDF wall
      if (mod.kind !== 'desk') {
        pushRow(carcassRows, {
          partName: 'Задняя стенка ХДФ',
          group: 'carcass',
          quantity: 1,
          lengthMm: Math.max(100, carcassH - 6),
          widthMm: Math.max(100, W - 6),
          thicknessMm: 4,
          edgeL1: '—',
          edgeL2: '—',
          edgeW1: '—',
          edgeW2: '—',
          materialName: 'ХДФ плита Белый 4 мм',
          grooveOrNote: 'в паз',
          localBoxes: [
            {
              cx: 0,
              cy: carcassBaseY + carcassH / 2,
              cz: carcassCenterZ - carcassD / 2 + 2,
              w: W - 6,
              h: carcassH - 6,
              d: 4,
              rotY: 0,
              role: 'body',
            },
          ],
        });
      }

      // Drawers (boxes + fronts)
      const frontZ = carcassCenterZ + carcassD / 2 + 10;
      if (mod.drawerCount > 0) {
        const drawerAreaH = mod.hasOven ? carcassH - 600 : carcassH;
        const gap = 3;
        const eachH = Math.round((drawerAreaH - gap * (mod.drawerCount + 1)) / mod.drawerCount);
        const drW = mod.kind === 'wardrobe-sliding' ? Math.round(innerW / 2 - 12) : W - 4;
        const drX = mod.kind === 'wardrobe-sliding' ? -innerW / 4 : 0;
        const drZ = mod.kind === 'wardrobe-sliding' ? carcassCenterZ + carcassD / 2 - 55 : (isMilled ? frontZ + 2 : frontZ);

        const dnoW = Math.max(100, drW - 32);
        const dnoD = Math.max(150, carcassD - 70);
        const dnoBoxes: StructuralBox[] = [];
        const frontBoxes: StructuralBox[] = [];
        for (let i = 0; i < mod.drawerCount; i++) {
          const cy = carcassBaseY + gap + eachH / 2 + i * (eachH + gap);
          dnoBoxes.push({
            cx: drX,
            cy: cy - eachH * 0.25,
            cz: carcassCenterZ,
            w: dnoW,
            h: t,
            d: dnoD,
            rotY: 0,
            role: 'body',
          });
          frontBoxes.push({
            cx: drX,
            cy,
            cz: drZ,
            w: drW,
            h: eachH,
            d: isMilled && mod.kind !== 'wardrobe-sliding' ? frontThick : 18,
            rotY: 0,
            role: 'front',
            frontProfileId:
              isMilled && mod.kind !== 'wardrobe-sliding'
                ? mod.frontProfileId ?? 'fiesta-classic'
                : undefined,
          });
        }

        pushRow(facadeRows, {
          partName: 'Дно выдв. ящика',
          group: 'carcass',
          quantity: mod.drawerCount,
          lengthMm: dnoD,
          widthMm: dnoW,
          thicknessMm: t,
          edgeL1: '0,5/19',
          edgeL2: '0,5/19',
          edgeW1: '0,5/19',
          edgeW2: '0,5/19',
          materialName: bodyName,
          grooveOrNote: '—',
          localBoxes: dnoBoxes,
        });

        pushRow(facadeRows, {
          partName: 'Фасад ящика',
          group: 'facade',
          quantity: mod.drawerCount,
          lengthMm: eachH,
          widthMm: drW,
          thicknessMm: isMilled && mod.kind !== 'wardrobe-sliding' ? frontThick : 18,
          edgeL1: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          edgeL2: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          edgeW1: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          edgeW2: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          materialName: frontName,
          grooveOrNote: isMilled && mod.kind !== 'wardrobe-sliding' ? `фрезеровка ${prof.name} (${frontThick} мм)` : 'ручка',
          localBoxes: frontBoxes,
        });

        addHardware(
          hardwareRows,
          `Комплект направляющих ящика NL-${Math.min(500, Math.max(300, Math.floor((carcassD - 50) / 50) * 50))}`,
          mod.drawerCount,
          'полн. выдвиж., с доводчиком',
        );
        addHardware(hardwareRows, 'Ручка мебельная скоба (хром)', mod.drawerCount);
      }

      // Doors
      if (mod.doorCount > 0 && !mod.hasOven) {
        const gap = 3;
        const doorW = Math.round((W - gap * (mod.doorCount + 1)) / mod.doorCount);
        const doorH = carcassH - 4;
        const doorY = carcassBaseY + carcassH / 2;
        const doorBoxes: StructuralBox[] = [];
        for (let i = 0; i < mod.doorCount; i++) {
          const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
          const isSliding = mod.kind === 'wardrobe-sliding';
          const dz = isSliding ? frontZ + (i % 2 === 0 ? 0 : 18) : (isMilled ? frontZ + 2 : frontZ);
          doorBoxes.push({
            cx: dx,
            cy: doorY,
            cz: dz,
            w: doorW,
            h: doorH,
            d: isMilled && !isSliding ? frontThick : 18,
            rotY: 0,
            role: 'front',
            frontProfileId:
              isMilled && !isSliding && mod.kind !== 'wall-glass'
                ? mod.frontProfileId ?? 'fiesta-classic'
                : undefined,
          });
        }

        pushRow(facadeRows, {
          partName: mod.kind === 'wardrobe-sliding' ? 'Дверь-купе' : 'Фасад',
          group: 'facade',
          quantity: mod.doorCount,
          lengthMm: doorH,
          widthMm: doorW,
          thicknessMm: isMilled && mod.kind !== 'wardrobe-sliding' ? frontThick : 18,
          edgeL1: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          edgeL2: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          edgeW1: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          edgeW2: isMilled && mod.kind !== 'wardrobe-sliding' ? 'профиль' : '2/19',
          materialName: frontName,
          grooveOrNote: mod.kind === 'wardrobe-sliding'
            ? 'профиль-купе'
            : isMilled
              ? `фрезеровка ${prof.name} (${frontThick} мм), петли Ø35`
              : 'чашки под петли Ø35',
          localBoxes: doorBoxes,
        });

        if (mod.kind === 'wardrobe-sliding') {
          addHardware(hardwareRows, 'Система раздвижных дверей (профиль+ролики)', 1);
        } else {
          const perDoor = doorH > 1500 ? 4 : doorH > 950 ? 3 : 2;
          addHardware(
            hardwareRows,
            'Петля накладная 110° с доводчиком',
            mod.doorCount * perDoor,
          );
          addHardware(hardwareRows, 'Ручка мебельная скоба (хром)', mod.doorCount);
        }
      }

      // Countertop
      if (mod.hasCountertop) {
        pushRow(countertopRows, {
          partName: 'Столешница',
          group: 'countertop',
          quantity: 1,
          lengthMm: W,
          widthMm: D,
          thicknessMm: topThick,
          edgeL1: '2/40',
          edgeL2: '—',
          edgeW1: '0,5/40',
          edgeW2: '0,5/40',
          materialName: topName,
          grooveOrNote: mod.hasSink ? 'вырез под мойку' : '—',
          localBoxes: [{ cx: 0, cy: H - topThick / 2, cz: 0, w: W, h: topThick, d: D, rotY: 0, role: 'top' }],
        });
      }

      // Hardware: legs, rod, sink
      if (mod.hasPlinth) {
        addHardware(hardwareRows, 'Опора кухонная регулируемая H=100 мм', W >= 900 ? 6 : 4);
      }
      if (mod.hasRod) {
        addHardware(hardwareRows, 'Штанга овальная хромированная с фланцами', 1);
      }
      if (mod.hasSink) {
        addHardware(hardwareRows, 'Мойка врезная с сифоном и смесителем', 1);
      }
    }

    moduleSpecs.push({
      module: mod,
      moduleIndex,
      carcassRows,
      facadeRows,
      countertopRows,
      hardwareRows,
      allRows: [...carcassRows, ...facadeRows, ...countertopRows],
    });
  });

  return {
    moduleSpecs,
    materialSummaries: Array.from(matAgg.values()),
    totalHardware: Array.from(hwAgg.values()),
  };
}
