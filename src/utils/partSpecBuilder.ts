import {
  AUTHOR_CONSTRUCTION_RULES,
  isSingleBoardKind,
  resolveCarcassGeometryMetrics,
} from '../data/constructionRules';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import {
  computeModuleHardwareFromCatalog,
  ModuleHardwareCounts,
} from '../data/hardwareCatalog';
import { MATERIAL_MAP } from '../data/materials';
import { PriceConfig, SceneModule, StructuralBox } from '../types/furniture';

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
  materialId: string;
  materialName: string;
  areaSqm: number;
  edge04M: number;
  edge20M: number;
  isHdf?: boolean;
  isGlass?: boolean;
  grooveOrNote: string;
  localBoxes: StructuralBox[]; // in module-local coords (cx, cy, cz, w, h, d, rotY=0)
}

export interface AssemblyHardwareRow {
  position?: string;
  catalogId?: string;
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
  hardwareCounts: ModuleHardwareCounts;
  allRows: AssemblyPartSpecRow[];
  nextPos: number;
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

function computeRowEdges(
  lengthMm: number,
  widthMm: number,
  qty: number,
  eL1: string,
  eL2: string,
  eW1: string,
  eW2: string,
): { edge04M: number; edge20M: number } {
  let edge04M = 0;
  let edge20M = 0;
  const countEdge = (code: string, edgeLenMm: number) => {
    if (!code || code === '—' || code === 'профиль') return;
    if (code.startsWith('2')) edge20M += (edgeLenMm * qty) / 1000;
    else edge04M += (edgeLenMm * qty) / 1000;
  };
  countEdge(eL1, lengthMm);
  countEdge(eL2, lengthMm);
  countEdge(eW1, widthMm);
  countEdge(eW2, widthMm);
  return { edge04M, edge20M };
}

/**
 * ЕДИНЫЙ ГЕНЕРАТОР ДЕТАЛЕЙ И ФУРНИТУРЫ ДЛЯ ОДНОГО МОДУЛЯ.
 * Все габариты деталей, площади, кромки, 3D-позиции (localBoxes) и фурнитура
 * рассчитываются ровно один раз здесь.
 */
export function buildModuleAssemblySpec(
  mod: SceneModule,
  moduleIndex = 1,
  startPos = 1,
): ModuleAssemblySpec {
  let nextPos = startPos;
  const rules = AUTHOR_CONSTRUCTION_RULES;

  const bodyMat = MATERIAL_MAP[mod.bodyMaterialId];
  const frontMat = MATERIAL_MAP[mod.frontMaterialId];
  const topMat = MATERIAL_MAP[mod.topMaterialId];
  const bodyName = bodyMat?.name ?? 'ЛДСП 16 мм';
  const isMilled = (mod.frontStyle ?? 'profile-classic') === 'profile-classic';
  const prof =
    FACADE_PROFILE_MAP[mod.frontProfileId ?? 'fiesta-classic'] ??
    FACADE_PROFILE_MAP['fiesta-classic'];
  const frontThick = isMilled ? prof.thicknessMm : rules.defaultFlatFacadeThicknessMm;
  const frontNameBase = frontMat?.name ?? 'МДФ 18 мм';
  const frontName = isMilled
    ? frontNameBase.replace(/18\s*мм/i, `${frontThick} мм`)
    : frontNameBase;
  const topName = topMat?.name ?? 'Столешница 38 мм';

  const metrics = resolveCarcassGeometryMetrics(mod);
  const { W, H, D, t, plinthH, topThick, carcassH, carcassD, carcassCenterZ, carcassBaseY, innerW } =
    metrics;

  const carcassRows: AssemblyPartSpecRow[] = [];
  const facadeRows: AssemblyPartSpecRow[] = [];
  const countertopRows: AssemblyPartSpecRow[] = [];

  const pushRow = (
    target: AssemblyPartSpecRow[],
    row: Omit<
      AssemblyPartSpecRow,
      'position' | 'moduleId' | 'moduleIndex' | 'areaSqm' | 'edge04M' | 'edge20M'
    >,
  ) => {
    const pos = nextPos++;
    const lengthMm = Math.max(1, Math.round(row.lengthMm));
    const widthMm = Math.max(1, Math.round(row.widthMm));
    const areaSqm = (lengthMm * widthMm * row.quantity) / 1_000_000;
    const { edge04M, edge20M } = computeRowEdges(
      lengthMm,
      widthMm,
      row.quantity,
      row.edgeL1,
      row.edgeL2,
      row.edgeW1,
      row.edgeW2,
    );
    target.push({
      ...row,
      lengthMm,
      widthMm,
      position: pos,
      moduleId: mod.id,
      moduleIndex,
      areaSqm,
      edge04M,
      edge20M,
    });
  };

  let facadeSubSeq = 0;
  let interiorSubSeq = 0;

  if (isSingleBoardKind(mod.kind)) {
    const isTop = mod.kind === 'countertop-board';
    const rowMatId = isTop ? mod.topMaterialId || mod.bodyMaterialId : mod.bodyMaterialId;
    const rowMatName = isTop ? topName : bodyName;
    const sorted = [W, H, D].sort((a, b) => b - a);
    pushRow(isTop ? countertopRows : carcassRows, {
      partName: mod.name,
      group: isTop ? 'countertop' : 'carcass',
      quantity: 1,
      lengthMm: sorted[0],
      widthMm: sorted[1],
      thicknessMm: sorted[2],
      edgeL1: '2/19',
      edgeL2: '0,5/19',
      edgeW1: '2/19',
      edgeW2: '2/19',
      materialId: rowMatId,
      materialName: rowMatName,
      grooveOrNote: '—',
      localBoxes: [
        {
          cx: 0,
          cy: H / 2,
          cz: 0,
          w: W,
          h: H,
          d: D,
          rotY: 0,
          role: isTop ? 'top' : 'body',
          partRole3d: isTop ? 'top' : 'body',
          assemblyStage: isTop ? 'countertop' : 'bottom',
          assemblySubIndex: 0,
          bevelPreset: 'single',
          materialIdOverride: mod.bodyMaterialId,
          withEdges: true,
        },
      ],
    });
  } else if (mod.kind === 'desk') {
    const deskTopThick = Math.max(22, t);
    const legH = Math.max(80, H - deskTopThick);
    const sideD = Math.max(100, D - 40);

    // Столешница стола
    pushRow(carcassRows, {
      partName: 'Столешница стола',
      group: 'carcass',
      quantity: 1,
      lengthMm: W,
      widthMm: D,
      thicknessMm: deskTopThick,
      edgeL1: '2/22',
      edgeL2: '0,5/22',
      edgeW1: '2/22',
      edgeW2: '2/22',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: '—',
      localBoxes: [
        {
          cx: 0,
          cy: H - deskTopThick / 2,
          cz: 0,
          w: W,
          h: deskTopThick,
          d: D,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'roof',
          assemblySubIndex: 0,
          bevelPreset: 'desk-top',
          withEdges: true,
        },
      ],
    });

    // Левая боковая опора
    pushRow(carcassRows, {
      partName: 'Опора боковая левая',
      group: 'carcass',
      quantity: 1,
      lengthMm: legH,
      widthMm: sideD,
      thicknessMm: t,
      edgeL1: '2/19',
      edgeL2: '0,5/19',
      edgeW1: '0,5/19',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: '—',
      localBoxes: [
        {
          cx: -W / 2 + t / 2 + 10,
          cy: legH / 2,
          cz: -10,
          w: t,
          h: legH,
          d: sideD,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'side-left',
          assemblySubIndex: 0,
          bevelPreset: 'body-side',
          withEdges: true,
        },
      ],
    });

    if (mod.drawerCount > 0) {
      const pedW = Math.min(400, W * 0.35);
      const pedX = W / 2 - pedW / 2 - 10;

      pushRow(carcassRows, {
        partName: 'Стенка тумбы левая',
        group: 'carcass',
        quantity: 1,
        lengthMm: legH,
        widthMm: sideD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '0,5/19',
        edgeW2: '0,5/19',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: pedX - pedW / 2 + t / 2,
            cy: legH / 2,
            cz: -10,
            w: t,
            h: legH,
            d: sideD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'interior',
            assemblySubIndex: interiorSubSeq++,
            bevelPreset: 'body-side',
            withEdges: true,
          },
        ],
      });

      pushRow(carcassRows, {
        partName: 'Опора боковая правая',
        group: 'carcass',
        quantity: 1,
        lengthMm: legH,
        widthMm: sideD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '0,5/19',
        edgeW2: '0,5/19',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: pedX + pedW / 2 - t / 2,
            cy: legH / 2,
            cz: -10,
            w: t,
            h: legH,
            d: sideD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'side-right',
            assemblySubIndex: 0,
            bevelPreset: 'body-side',
            withEdges: true,
          },
        ],
      });

      pushRow(carcassRows, {
        partName: 'Дно тумбы стола',
        group: 'carcass',
        quantity: 1,
        lengthMm: Math.max(80, pedW - t * 2),
        widthMm: sideD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: pedX,
            cy: t / 2 + 40,
            cz: -10,
            w: Math.max(80, pedW - t * 2),
            h: t,
            d: sideD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'bottom',
            assemblySubIndex: 0,
            bevelPreset: 'body-horiz',
            withEdges: true,
          },
        ],
      });

      const stackH = Math.min(legH - 50, mod.drawerCount * 165);
      const eachH = stackH / mod.drawerCount;
      const deskFrontBoxes: StructuralBox[] = [];
      for (let i = 0; i < mod.drawerCount; i++) {
        const dy = legH - eachH / 2 - i * eachH - 4;
        const drW = Math.max(80, pedW - 6);
        const drH = Math.max(60, eachH - 4);
        const drZ = isMilled ? D / 2 - 20 : D / 2 - 22;
        deskFrontBoxes.push({
          cx: pedX,
          cy: dy,
          cz: drZ,
          w: drW,
          h: drH,
          d: isMilled ? frontThick : 18,
          rotY: 0,
          role: 'front',
          partRole3d: 'front',
          frontProfileId: isMilled ? (mod.frontProfileId ?? 'fiesta-classic') : undefined,
          assemblyStage: 'facade',
          assemblySubIndex: facadeSubSeq++,
          bevelPreset: 'front',
          withEdges: true,
          facadeMeta: {
            kind: 'drawer',
            wMm: drW,
            hMm: drH,
            cxMm: pedX,
            cyMm: dy,
            czMm: isMilled ? D / 2 - 22 : drZ,
          },
        });
      }

      pushRow(facadeRows, {
        partName: 'Фасад ящика стола',
        group: 'facade',
        quantity: mod.drawerCount,
        lengthMm: Math.max(60, eachH - 4),
        widthMm: Math.max(80, pedW - 6),
        thicknessMm: isMilled ? frontThick : 18,
        edgeL1: isMilled ? 'профиль' : '2/19',
        edgeL2: isMilled ? 'профиль' : '2/19',
        edgeW1: isMilled ? 'профиль' : '2/19',
        edgeW2: isMilled ? 'профиль' : '2/19',
        materialId: mod.frontMaterialId,
        materialName: frontName,
        grooveOrNote: isMilled ? `фрезеровка ${prof.name} (${frontThick} мм)` : 'ручка',
        localBoxes: deskFrontBoxes,
      });
    } else {
      pushRow(carcassRows, {
        partName: 'Опора боковая правая',
        group: 'carcass',
        quantity: 1,
        lengthMm: legH,
        widthMm: sideD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '0,5/19',
        edgeW2: '0,5/19',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: W / 2 - t / 2 - 10,
            cy: legH / 2,
            cz: -10,
            w: t,
            h: legH,
            d: sideD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'side-right',
            assemblySubIndex: 0,
            bevelPreset: 'body-side',
            withEdges: true,
          },
        ],
      });
    }

    const modestyH = Math.min(340, legH * 0.5);
    pushRow(carcassRows, {
      partName: 'Царга жесткости',
      group: 'carcass',
      quantity: 1,
      lengthMm: Math.max(100, W - 40),
      widthMm: modestyH,
      thicknessMm: t,
      edgeL1: '0,5/19',
      edgeL2: '0,5/19',
      edgeW1: '—',
      edgeW2: '—',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: '—',
      localBoxes: [
        {
          cx: 0,
          cy: H - deskTopThick - 170,
          cz: -D / 2 + 40,
          w: Math.max(100, W - 40),
          h: modestyH,
          d: t,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'back',
          assemblySubIndex: 0,
          bevelPreset: 'body-plinth',
          withEdges: true,
        },
      ],
    });
  } else if (mod.kind === 'corner-cabinet') {
    const wingD = Math.min(580, Math.round(D * 0.64));
    const wingW = Math.min(580, Math.round(W * 0.64));
    const baseY = plinthH;

    if (mod.hasPlinth) {
      pushRow(carcassRows, {
        partName: 'Цоколь угловой (основной)',
        group: 'carcass',
        quantity: 1,
        lengthMm: W - 4,
        widthMm: plinthH,
        thicknessMm: t,
        edgeL1: '0,5/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: 'цокольный короб',
        localBoxes: [
          {
            cx: 0,
            cy: plinthH / 2,
            cz: -D / 2 + (wingD - 45) / 2,
            w: W - 4,
            h: plinthH,
            d: Math.max(80, wingD - 45),
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'plinth',
            assemblySubIndex: 0,
            bevelPreset: 'body-plinth',
            isPlinthBoard: true,
            withEdges: true,
          },
          {
            cx: -W / 2 + (wingW - 45) / 2,
            cy: plinthH / 2,
            cz: D / 2 - (D - wingD + 45) / 2,
            w: Math.max(80, wingW - 45),
            h: plinthH,
            d: Math.max(80, D - wingD + 45),
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'plinth',
            assemblySubIndex: 1,
            bevelPreset: 'body-plinth',
            isPlinthBoard: true,
            withEdges: true,
          },
        ],
      });
    }

    pushRow(carcassRows, {
      partName: 'Стойка левая (глубокая)',
      group: 'carcass',
      quantity: 1,
      lengthMm: carcassH,
      widthMm: D,
      thicknessMm: t,
      edgeL1: '2/19',
      edgeL2: '0,5/19',
      edgeW1: '—',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: 'паз 4 × 7 × 16',
      localBoxes: [
        {
          cx: -W / 2 + t / 2,
          cy: baseY + carcassH / 2,
          cz: 0,
          w: t,
          h: carcassH,
          d: D,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'side-left',
          assemblySubIndex: 0,
          bevelPreset: 'body-side',
          withEdges: true,
        },
      ],
    });

    pushRow(carcassRows, {
      partName: 'Стойка правая',
      group: 'carcass',
      quantity: 1,
      lengthMm: carcassH,
      widthMm: wingD,
      thicknessMm: t,
      edgeL1: '2/19',
      edgeL2: '0,5/19',
      edgeW1: '—',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: 'паз 4 × 7 × 16',
      localBoxes: [
        {
          cx: W / 2 - t / 2,
          cy: baseY + carcassH / 2,
          cz: -D / 2 + wingD / 2,
          w: t,
          h: carcassH,
          d: wingD,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'side-right',
          assemblySubIndex: 0,
          bevelPreset: 'body-side',
          withEdges: true,
        },
      ],
    });

    pushRow(carcassRows, {
      partName: 'Дно угловое',
      group: 'carcass',
      quantity: 2,
      lengthMm: W - t * 2,
      widthMm: wingD,
      thicknessMm: t,
      edgeL1: '2/19',
      edgeL2: '0,5/19',
      edgeW1: '0,5/19',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: 'Г-образное дно',
      localBoxes: [
        {
          cx: 0,
          cy: baseY + t / 2,
          cz: -D / 2 + wingD / 2,
          w: W - t * 2,
          h: t,
          d: wingD,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'bottom',
          assemblySubIndex: 0,
          bevelPreset: 'body-horiz',
          withEdges: true,
        },
        {
          cx: -W / 2 + (wingW + t) / 2,
          cy: baseY + t / 2,
          cz: D / 2 - (D - wingD) / 2,
          w: Math.max(40, wingW - t),
          h: t,
          d: Math.max(40, D - wingD),
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'bottom',
          assemblySubIndex: 1,
          bevelPreset: 'body-horiz',
          withEdges: true,
        },
      ],
    });

    pushRow(carcassRows, {
      partName: 'Фальшпанель передняя угловая',
      group: 'carcass',
      quantity: 1,
      lengthMm: Math.max(40, carcassH - t),
      widthMm: Math.max(40, wingW - t),
      thicknessMm: t,
      edgeL1: '0,5/19',
      edgeL2: '0,5/19',
      edgeW1: '—',
      edgeW2: '—',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: '—',
      localBoxes: [
        {
          cx: -W / 2 + (wingW + t) / 2,
          cy: baseY + t + Math.max(40, carcassH - t) / 2,
          cz: D / 2 - t / 2,
          w: Math.max(40, wingW - t),
          h: Math.max(40, carcassH - t),
          d: t,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'roof',
          assemblySubIndex: 0,
          bevelPreset: 'body-stretcher',
          withEdges: true,
        },
      ],
    });

    pushRow(carcassRows, {
      partName: 'Задняя стенка ХДФ',
      group: 'carcass',
      quantity: 1,
      lengthMm: Math.max(60, carcassH - t - 1),
      widthMm: Math.max(60, W - t * 2),
      thicknessMm: rules.hdfThicknessMm,
      edgeL1: '—',
      edgeL2: '—',
      edgeW1: '—',
      edgeW2: '—',
      materialId: 'hdf',
      materialName: 'ХДФ плита Белый 4 мм',
      isHdf: true,
      grooveOrNote: 'в паз',
      localBoxes: [
        {
          cx: 0,
          cy: baseY + t + Math.max(60, carcassH - t - 1) / 2,
          cz: -D / 2 + 2.6,
          w: Math.max(60, W - t * 2),
          h: Math.max(60, carcassH - t - 1),
          d: rules.hdfThicknessMm,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'back',
          assemblySubIndex: 0,
          bevelPreset: 'none',
          materialIdOverride: 'hdf',
          withEdges: false,
        },
      ],
    });

    if (mod.shelfCount > 0) {
      pushRow(carcassRows, {
        partName: 'Полка угловая',
        group: 'carcass',
        quantity: 1,
        lengthMm: W - t * 2,
        widthMm: Math.max(80, wingD - 24),
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: 0,
            cy: baseY + carcassH * 0.5,
            cz: -D / 2 + wingD / 2,
            w: W - t * 2,
            h: t,
            d: Math.max(80, wingD - 24),
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'interior',
            assemblySubIndex: interiorSubSeq++,
            bevelPreset: 'body-horiz',
            withEdges: true,
          },
        ],
      });
    }

    const doorW1 = Math.max(140, W - wingW - 6);
    const doorZ1 = -D / 2 + wingD + 9;
    const doorW2 = Math.max(140, D - wingD - 6);
    const doorX2 = -W / 2 + wingW + 9;

    pushRow(facadeRows, {
      partName: 'Фасад угловой (2 крыла)',
      group: 'facade',
      quantity: 2,
      lengthMm: carcassH - 4,
      widthMm: Math.round((doorW1 + doorW2) * 0.5),
      thicknessMm: isMilled ? frontThick : 18,
      edgeL1: isMilled ? 'профиль' : '2/19',
      edgeL2: isMilled ? 'профиль' : '2/19',
      edgeW1: isMilled ? 'профиль' : '2/19',
      edgeW2: isMilled ? 'профиль' : '2/19',
      materialId: mod.frontMaterialId,
      materialName: frontName,
      grooveOrNote: isMilled
        ? `фрезеровка ${prof.name} (${frontThick} мм), петли Ø35`
        : 'чашки под петли Ø35',
      localBoxes: [
        {
          cx: W / 2 - doorW1 / 2 - 2,
          cy: baseY + carcassH / 2,
          cz: isMilled ? doorZ1 + 2 : doorZ1,
          w: doorW1,
          h: carcassH - 4,
          d: isMilled ? frontThick : 18,
          rotY: 0,
          role: 'front',
          partRole3d: 'front',
          frontProfileId: isMilled ? (mod.frontProfileId ?? 'fiesta-classic') : undefined,
          assemblyStage: 'facade',
          assemblySubIndex: facadeSubSeq++,
          bevelPreset: 'front',
          withEdges: true,
        },
        {
          cx: isMilled ? doorX2 + 2 : doorX2,
          cy: baseY + carcassH / 2,
          cz: D / 2 - doorW2 / 2 - 2,
          w: doorW2,
          h: carcassH - 4,
          d: isMilled ? frontThick : 18,
          rotY: -90,
          role: 'front',
          partRole3d: 'front',
          frontProfileId: isMilled ? (mod.frontProfileId ?? 'fiesta-classic') : undefined,
          assemblyStage: 'facade',
          assemblySubIndex: facadeSubSeq++,
          bevelPreset: 'front',
          withEdges: true,
        },
      ],
    });

    if (mod.hasCountertop) {
      const topY = H - topThick / 2;
      const topWing = Math.min(600, Math.round(D * 0.66));
      pushRow(countertopRows, {
        partName: 'Столешница угловая',
        group: 'countertop',
        quantity: 2,
        lengthMm: W,
        widthMm: topWing,
        thicknessMm: topThick,
        edgeL1: '2/40',
        edgeL2: '—',
        edgeW1: '0,5/40',
        edgeW2: '0,5/40',
        materialId: mod.topMaterialId,
        materialName: topName,
        grooveOrNote: mod.hasSink ? 'вырез под мойку' : 'Г-стык',
        localBoxes: [
          {
            cx: 0,
            cy: topY,
            cz: -D / 2 + topWing / 2,
            w: W,
            h: topThick,
            d: topWing,
            rotY: 0,
            role: 'top',
            partRole3d: 'top',
            assemblyStage: 'countertop',
            assemblySubIndex: 0,
            bevelPreset: 'top',
            withEdges: true,
          },
          {
            cx: -W / 2 + topWing / 2,
            cy: topY,
            cz: D / 2 - (D - topWing) / 2,
            w: topWing,
            h: topThick,
            d: Math.max(80, D - topWing),
            rotY: 0,
            role: 'top',
            partRole3d: 'top',
            assemblyStage: 'countertop',
            assemblySubIndex: 1,
            bevelPreset: 'top',
            withEdges: true,
          },
        ],
      });
    }
  } else {
    // 3. Стандартные корпуса, пеналы, навесные шкафы, купе, комоды
    // Цокольная планка (если есть)
    if (mod.hasPlinth) {
      const plinthD = Math.max(120, carcassD - rules.plinthDepthOffsetMm);
      pushRow(carcassRows, {
        partName: 'Цоколь',
        group: 'carcass',
        quantity: 1,
        lengthMm: W - 4,
        widthMm: plinthH,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: 'съёмный на клипсах',
        localBoxes: [
          {
            cx: 0,
            cy: plinthH / 2,
            cz: carcassCenterZ + rules.plinthCenterZOffsetMm,
            w: W - 4,
            h: plinthH,
            d: plinthD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'plinth',
            assemblySubIndex: 0,
            bevelPreset: 'body-plinth',
            isPlinthBoard: true,
            withEdges: true,
          },
        ],
      });
    }

    // Стойки левая и правая
    pushRow(carcassRows, {
      partName: 'Стойка левая',
      group: 'carcass',
      quantity: 1,
      lengthMm: metrics.sideH,
      widthMm: carcassD,
      thicknessMm: t,
      edgeL1: '2/19',
      edgeL2: '0,5/19',
      edgeW1: '—',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: 'паз 4 × 7 × 16',
      localBoxes: [
        {
          cx: -W / 2 + t / 2,
          cy: metrics.sideCenterY,
          cz: carcassCenterZ,
          w: t,
          h: metrics.sideH,
          d: carcassD,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'side-left',
          assemblySubIndex: 0,
          bevelPreset: 'body-side',
          withEdges: true,
        },
      ],
    });

    pushRow(carcassRows, {
      partName: 'Стойка правая',
      group: 'carcass',
      quantity: 1,
      lengthMm: metrics.sideH,
      widthMm: carcassD,
      thicknessMm: t,
      edgeL1: '0,5/19',
      edgeL2: '2/19',
      edgeW1: '—',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: 'паз 4 × 7 × 16',
      localBoxes: [
        {
          cx: W / 2 - t / 2,
          cy: metrics.sideCenterY,
          cz: carcassCenterZ,
          w: t,
          h: metrics.sideH,
          d: carcassD,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'side-right',
          assemblySubIndex: 0,
          bevelPreset: 'body-side',
          withEdges: true,
        },
      ],
    });

    // Дно
    pushRow(carcassRows, {
      partName: 'Дно',
      group: 'carcass',
      quantity: 1,
      lengthMm: metrics.bottomW,
      widthMm: metrics.bottomD,
      thicknessMm: t,
      edgeL1: '0,5/19',
      edgeL2: '2/19',
      edgeW1: '0,5/19',
      edgeW2: '0,5/19',
      materialId: mod.bodyMaterialId,
      materialName: bodyName,
      grooveOrNote: 'паз 4 × 7 × 16',
      localBoxes: [
        {
          cx: 0,
          cy: carcassBaseY + t / 2,
          cz: carcassCenterZ,
          w: metrics.bottomW,
          h: t,
          d: carcassD,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'bottom',
          assemblySubIndex: 0,
          bevelPreset: 'body-horiz',
          withEdges: true,
        },
      ],
    });

    // Крыша или 2 монтажные планки под столешницу
    if (mod.hasCountertop && !mod.hasOven) {
      const sw = rules.topStretcherWidthMm;
      pushRow(carcassRows, {
        partName: 'Монтажная планка',
        group: 'carcass',
        quantity: 2,
        lengthMm: innerW,
        widthMm: sw,
        thicknessMm: t,
        edgeL1: '0,5/19',
        edgeL2: '2/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: 0,
            cy: carcassBaseY + carcassH - t / 2,
            cz: carcassCenterZ + carcassD / 2 - sw / 2,
            w: innerW,
            h: t,
            d: sw,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'roof',
            assemblySubIndex: 0,
            bevelPreset: 'body-stretcher',
            withEdges: true,
          },
          {
            cx: 0,
            cy: carcassBaseY + carcassH - t / 2,
            cz: carcassCenterZ - carcassD / 2 + sw / 2,
            w: innerW,
            h: t,
            d: sw,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'roof',
            assemblySubIndex: 1,
            bevelPreset: 'body-stretcher',
            withEdges: true,
          },
        ],
      });
    } else {
      pushRow(carcassRows, {
        partName: 'Крыша',
        group: 'carcass',
        quantity: 1,
        lengthMm: metrics.topW,
        widthMm: metrics.topD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: 'паз 4 × 7 × 16',
        localBoxes: [
          {
            cx: 0,
            cy: carcassBaseY + carcassH - t / 2,
            cz: carcassCenterZ,
            w: metrics.topW,
            h: t,
            d: carcassD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'roof',
            assemblySubIndex: 0,
            bevelPreset: 'body-horiz',
            withEdges: true,
          },
        ],
      });
    }

    // Задняя стенка ХДФ
    pushRow(carcassRows, {
      partName: 'Задняя стенка ХДФ',
      group: 'carcass',
      quantity: 1,
      lengthMm: Math.max(60, carcassH - rules.hdfTrimMm),
      widthMm: Math.max(60, W - rules.hdfTrimMm),
      thicknessMm: rules.hdfThicknessMm,
      edgeL1: '—',
      edgeL2: '—',
      edgeW1: '—',
      edgeW2: '—',
      materialId: 'hdf',
      materialName: 'ХДФ плита Белый 4 мм',
      isHdf: true,
      grooveOrNote: 'в паз',
      localBoxes: [
        {
          cx: 0,
          cy: carcassBaseY + carcassH / 2,
          cz: carcassCenterZ - carcassD / 2 + 2.6,
          w: Math.max(60, innerW),
          h: Math.max(60, carcassH - t * 2),
          d: rules.hdfThicknessMm,
          rotY: 0,
          role: 'body',
          partRole3d: 'body',
          assemblyStage: 'back',
          assemblySubIndex: 0,
          bevelPreset: 'none',
          materialIdOverride: 'hdf',
          withEdges: false,
        },
      ],
    });

    // Вертикальная перегородка
    if (metrics.hasDivider) {
      const divD = Math.max(80, carcassD - 60);
      pushRow(carcassRows, {
        partName: 'Перегородка',
        group: 'carcass',
        quantity: 1,
        lengthMm: carcassH - t * 2,
        widthMm: divD,
        thicknessMm: t,
        edgeL1: '2/19',
        edgeL2: '0,5/19',
        edgeW1: '—',
        edgeW2: '—',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: [
          {
            cx: 0,
            cy: carcassBaseY + carcassH / 2,
            cz: carcassCenterZ - 15,
            w: t,
            h: carcassH - t * 2,
            d: divD,
            rotY: 0,
            role: 'body',
            partRole3d: 'body',
            assemblyStage: 'interior',
            assemblySubIndex: interiorSubSeq++,
            bevelPreset: 'body-side',
            withEdges: true,
          },
        ],
      });
    }

    // Внутренние полки
    if (mod.shelfCount > 0) {
      const shelfW = metrics.hasDivider ? innerW / 2 - t / 2 : innerW;
      const shelfX = metrics.hasDivider ? -innerW / 4 - t / 4 : 0;
      const shelfD = Math.max(100, carcassD - rules.shelfDepthAllowanceMm);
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
          partRole3d: 'body',
          assemblyStage: 'interior',
          assemblySubIndex: interiorSubSeq++,
          bevelPreset: 'body-horiz',
          withEdges: true,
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
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: '—',
        localBoxes: shelfBoxes,
      });
    }

    // Ящики (дно ящика в корпус + фасады ящиков)
    const frontZ = carcassCenterZ + carcassD / 2 + 10;
    if (mod.drawerCount > 0) {
      const drawerAreaH = mod.hasOven ? carcassH - 600 : carcassH;
      const gap = rules.facadeGapMm;
      const eachH = (drawerAreaH - gap * (mod.drawerCount + 1)) / mod.drawerCount;
      const drW = mod.kind === 'wardrobe-sliding' ? innerW / 2 - 20 : W - 4;
      const drX = mod.kind === 'wardrobe-sliding' ? -innerW / 4 - 4 : 0;
      const drZ =
        mod.kind === 'wardrobe-sliding'
          ? carcassCenterZ + carcassD / 2 - 55
          : frontZ;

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
          partRole3d: 'body',
          assemblyStage: 'interior',
          assemblySubIndex: interiorSubSeq++,
          bevelPreset: 'body-horiz',
          withEdges: false,
        });

        const useMilledDrawer = isMilled && mod.kind !== 'wardrobe-sliding';
        frontBoxes.push({
          cx: drX,
          cy,
          cz: useMilledDrawer ? drZ + 2 : drZ,
          w: drW,
          h: eachH,
          d: useMilledDrawer ? frontThick : 18,
          rotY: 0,
          role: 'front',
          partRole3d: 'front',
          frontProfileId: useMilledDrawer
            ? (mod.frontProfileId ?? 'fiesta-classic')
            : undefined,
          assemblyStage: 'facade',
          assemblySubIndex: facadeSubSeq++,
          bevelPreset: 'front',
          withEdges: true,
          facadeMeta: {
            kind: 'drawer',
            wMm: drW,
            hMm: eachH,
            cxMm: drX,
            cyMm: cy,
            czMm: drZ,
          },
        });
      }

      pushRow(carcassRows, {
        partName: 'Дно и короб ящика',
        group: 'carcass',
        quantity: mod.drawerCount,
        lengthMm: dnoD,
        widthMm: dnoW,
        thicknessMm: t,
        edgeL1: '0,5/19',
        edgeL2: '0,5/19',
        edgeW1: '0,5/19',
        edgeW2: '0,5/19',
        materialId: mod.bodyMaterialId,
        materialName: bodyName,
        grooveOrNote: 'в паз направляющих',
        localBoxes: dnoBoxes,
      });

      const useMilledDrawer = isMilled && mod.kind !== 'wardrobe-sliding';
      pushRow(facadeRows, {
        partName: 'Фасад ящика',
        group: 'facade',
        quantity: mod.drawerCount,
        lengthMm: eachH,
        widthMm: drW,
        thicknessMm: useMilledDrawer ? frontThick : 18,
        edgeL1: useMilledDrawer ? 'профиль' : '2/19',
        edgeL2: useMilledDrawer ? 'профиль' : '2/19',
        edgeW1: useMilledDrawer ? 'профиль' : '2/19',
        edgeW2: useMilledDrawer ? 'профиль' : '2/19',
        materialId: mod.frontMaterialId,
        materialName: frontName,
        grooveOrNote: useMilledDrawer
          ? `фрезеровка ${prof.name} (${frontThick} мм)`
          : 'ручка',
        localBoxes: frontBoxes,
      });
    }

    // Двери (распашные, витрина со стеклом или двери-купе)
    if (mod.doorCount > 0 && !mod.hasOven) {
      const gap = rules.facadeGapMm;
      const doorW = (W - gap * (mod.doorCount + 1)) / mod.doorCount;
      const doorH = carcassH - rules.doorHeightAllowanceMm;
      const doorY = carcassBaseY + carcassH / 2;
      const isSliding = mod.kind === 'wardrobe-sliding';
      const isGlass = mod.kind === 'wall-glass';

      if (isGlass) {
        const frame = 54;
        const frameBoxes: StructuralBox[] = [];
        const glassBoxes: StructuralBox[] = [];
        for (let i = 0; i < mod.doorCount; i++) {
          const fIdx = facadeSubSeq++;
          const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
          const hingeSide: 'left' | 'right' =
            mod.doorCount === 1 ? 'left' : i % 2 === 0 ? 'left' : 'right';
          const meta = {
            kind: 'door' as const,
            hingeSide,
            hingeXMm: hingeSide === 'left' ? dx - doorW / 2 + 2 : dx + doorW / 2 - 2,
            hingeZMm: frontZ - 8,
            doorW,
            doorH,
            cyMm: doorY,
          };
          frameBoxes.push(
            {
              cx: dx - doorW / 2 + frame / 2,
              cy: doorY,
              cz: frontZ,
              w: frame,
              h: doorH,
              d: 18,
              rotY: 0,
              role: 'front',
              partRole3d: 'front',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'front',
              withEdges: true,
              facadeMeta: meta,
            },
            {
              cx: dx + doorW / 2 - frame / 2,
              cy: doorY,
              cz: frontZ,
              w: frame,
              h: doorH,
              d: 18,
              rotY: 0,
              role: 'front',
              partRole3d: 'front',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'front',
              withEdges: true,
              facadeMeta: meta,
            },
            {
              cx: dx,
              cy: doorY + doorH / 2 - frame / 2,
              cz: frontZ,
              w: Math.max(20, doorW - frame * 2),
              h: frame,
              d: 18,
              rotY: 0,
              role: 'front',
              partRole3d: 'front',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'body-horiz',
              withEdges: true,
              facadeMeta: meta,
            },
            {
              cx: dx,
              cy: doorY - doorH / 2 + frame / 2,
              cz: frontZ,
              w: Math.max(20, doorW - frame * 2),
              h: frame,
              d: 18,
              rotY: 0,
              role: 'front',
              partRole3d: 'front',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'body-horiz',
              withEdges: true,
              facadeMeta: meta,
            },
          );
          glassBoxes.push({
            cx: dx,
            cy: doorY,
            cz: frontZ,
            w: Math.max(40, doorW - frame * 2),
            h: Math.max(60, doorH - frame * 2),
            d: 4,
            rotY: 0,
            role: 'front',
            partRole3d: 'front',
            assemblyStage: 'facade',
            assemblySubIndex: fIdx,
            bevelPreset: 'none',
            materialIdOverride: 'glass-tinted',
            withEdges: false,
            facadeMeta: meta,
          });
        }

        pushRow(facadeRows, {
          partName: 'Рамка фасада витрины',
          group: 'facade',
          quantity: mod.doorCount,
          lengthMm: doorH,
          widthMm: doorW,
          thicknessMm: 18,
          edgeL1: '2/19',
          edgeL2: '2/19',
          edgeW1: '2/19',
          edgeW2: '2/19',
          materialId: mod.frontMaterialId,
          materialName: frontName,
          grooveOrNote: 'выборка четверти под стекло, петли Ø35',
          localBoxes: frameBoxes,
        });

        pushRow(facadeRows, {
          partName: 'Стекло вставка 4 мм',
          group: 'facade',
          quantity: mod.doorCount,
          lengthMm: Math.max(60, doorH - frame * 2),
          widthMm: Math.max(40, doorW - frame * 2),
          thicknessMm: 4,
          edgeL1: '—',
          edgeL2: '—',
          edgeW1: '—',
          edgeW2: '—',
          materialId: 'glass-tinted',
          materialName: MATERIAL_MAP['glass-tinted']?.name ?? 'Стекло тонированное 4 мм',
          isGlass: true,
          grooveOrNote: 'полировка еврокромки',
          localBoxes: glassBoxes,
        });
      } else if (isSliding) {
        const railW = Math.max(40, doorW - 44);
        const railH = 14;
        const fillH = Math.max(40, doorH - railH * 2);
        const doorBoxes: StructuralBox[] = [];

        for (let i = 0; i < mod.doorCount; i++) {
          const fIdx = facadeSubSeq++;
          const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
          const dz = frontZ + (i % 2 === 0 ? 0 : 24);
          const meta = {
            kind: 'sliding' as const,
            hingeSide: (i % 2 === 0 ? 'left' : 'right') as 'left' | 'right',
            hingeXMm: dx,
            hingeZMm: dz,
            doorW,
            doorH,
            cyMm: doorY,
          };
          doorBoxes.push(
            {
              cx: dx,
              cy: doorY,
              cz: dz,
              w: railW,
              h: fillH,
              d: 12,
              rotY: 0,
              role: 'front',
              partRole3d: 'front',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'front',
              withEdges: true,
              facadeMeta: meta,
            },
            {
              cx: dx - doorW / 2 + 11,
              cy: doorY,
              cz: dz,
              w: 22,
              h: doorH,
              d: 22,
              rotY: 0,
              role: 'front',
              partRole3d: 'hardware',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'none',
              materialIdOverride: 'alu',
              withEdges: false,
              facadeMeta: meta,
            },
            {
              cx: dx + doorW / 2 - 11,
              cy: doorY,
              cz: dz,
              w: 22,
              h: doorH,
              d: 22,
              rotY: 0,
              role: 'front',
              partRole3d: 'hardware',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'none',
              materialIdOverride: 'alu',
              withEdges: false,
              facadeMeta: meta,
            },
            {
              cx: dx,
              cy: doorY + doorH / 2 - railH / 2,
              cz: dz,
              w: railW,
              h: railH,
              d: 20,
              rotY: 0,
              role: 'front',
              partRole3d: 'hardware',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'none',
              materialIdOverride: 'alu',
              withEdges: false,
              facadeMeta: meta,
            },
            {
              cx: dx,
              cy: doorY - doorH / 2 + railH / 2,
              cz: dz,
              w: railW,
              h: railH,
              d: 20,
              rotY: 0,
              role: 'front',
              partRole3d: 'hardware',
              assemblyStage: 'facade',
              assemblySubIndex: fIdx,
              bevelPreset: 'none',
              materialIdOverride: 'alu',
              withEdges: false,
              facadeMeta: meta,
            },
          );
        }

        pushRow(facadeRows, {
          partName: 'Дверь-купе (вставка)',
          group: 'facade',
          quantity: mod.doorCount,
          lengthMm: fillH,
          widthMm: railW,
          thicknessMm: 12,
          edgeL1: 'профиль',
          edgeL2: 'профиль',
          edgeW1: 'профиль',
          edgeW2: 'профиль',
          materialId: mod.frontMaterialId,
          materialName: frontName,
          grooveOrNote: 'в алюминиевом профиле-купе',
          localBoxes: doorBoxes,
        });
      } else {
        const doorBoxes: StructuralBox[] = [];
        for (let i = 0; i < mod.doorCount; i++) {
          const fIdx = facadeSubSeq++;
          const dx = -W / 2 + gap + doorW / 2 + i * (doorW + gap);
          const hingeSide: 'left' | 'right' =
            mod.doorCount === 1 ? 'left' : i % 2 === 0 ? 'left' : 'right';
          const hingeXMm = hingeSide === 'left' ? dx - doorW / 2 + 2 : dx + doorW / 2 - 2;
          const hingeZMm = frontZ - 8;

          doorBoxes.push({
            cx: dx,
            cy: doorY,
            cz: isMilled ? frontZ + 2 : frontZ,
            w: doorW,
            h: doorH,
            d: isMilled ? frontThick : 18,
            rotY: 0,
            role: 'front',
            partRole3d: 'front',
            frontProfileId: isMilled ? (mod.frontProfileId ?? 'fiesta-classic') : undefined,
            assemblyStage: 'facade',
            assemblySubIndex: fIdx,
            bevelPreset: 'front',
            withEdges: true,
            facadeMeta: {
              kind: 'door',
              hingeSide,
              hingeXMm,
              hingeZMm,
              doorW,
              doorH,
              cyMm: doorY,
            },
          });
        }

        pushRow(facadeRows, {
          partName: 'Фасад',
          group: 'facade',
          quantity: mod.doorCount,
          lengthMm: doorH,
          widthMm: doorW,
          thicknessMm: isMilled ? frontThick : 18,
          edgeL1: isMilled ? 'профиль' : '2/19',
          edgeL2: isMilled ? 'профиль' : '2/19',
          edgeW1: isMilled ? 'профиль' : '2/19',
          edgeW2: isMilled ? 'профиль' : '2/19',
          materialId: mod.frontMaterialId,
          materialName: frontName,
          grooveOrNote: isMilled
            ? `фрезеровка ${prof.name} (${frontThick} мм), петли Ø35`
            : 'чашки под петли Ø35',
          localBoxes: doorBoxes,
        });
      }
    }

    // Столешница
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
        materialId: mod.topMaterialId,
        materialName: topName,
        grooveOrNote: mod.hasSink ? 'вырез под мойку' : '—',
        localBoxes: [
          {
            cx: 0,
            cy: H - topThick / 2,
            cz: 0,
            w: W,
            h: topThick,
            d: D,
            rotY: 0,
            role: 'top',
            partRole3d: 'top',
            assemblyStage: 'countertop',
            assemblySubIndex: 0,
            bevelPreset: 'top',
            withEdges: true,
          },
        ],
      });
    }
  }

  // Единый расчёт фурнитуры из справочника
  const doorHForHw = Math.max(100, carcassH - rules.doorHeightAllowanceMm);
  const { items: hwItems, counts: hardwareCounts } = computeModuleHardwareFromCatalog(
    mod,
    carcassD,
    doorHForHw,
  );
  const hardwareRows: AssemblyHardwareRow[] = hwItems.map((it) => ({
    catalogId: it.catalogId,
    code: it.code,
    name: it.name,
    quantity: it.quantity,
    note: it.note,
  }));

  return {
    module: mod,
    moduleIndex,
    carcassRows,
    facadeRows,
    countertopRows,
    hardwareRows,
    hardwareCounts,
    allRows: [...carcassRows, ...facadeRows, ...countertopRows],
    nextPos,
  };
}

/**
 * ЕДИНЫЙ СПИСОК ДЕТАЛЕЙ И ФУРНИТУРЫ ПРОЕКТА.
 * Смета, карта раскроя, чертежи, разрезы и 3D-сцена читают эти готовые данные.
 */
export function buildProjectAssemblySpecs(
  modules: SceneModule[],
  priceConfig?: PriceConfig,
): {
  moduleSpecs: ModuleAssemblySpec[];
  materialSummaries: MaterialSummaryRow[];
  totalHardware: AssemblyHardwareRow[];
  totalHardwareCounts: ModuleHardwareCounts;
} {
  let nextPos = 1;
  const moduleSpecs: ModuleAssemblySpec[] = [];
  const matAgg = new Map<string, MaterialSummaryRow>();
  const hwAgg = new Map<string, AssemblyHardwareRow>();
  const totalHardwareCounts: ModuleHardwareCounts = {
    hinges: 0,
    runners: 0,
    handles: 0,
    legs: 0,
    rods: 0,
    sinks: 0,
  };

  modules.forEach((mod, idx) => {
    const spec = buildModuleAssemblySpec(mod, idx + 1, nextPos);
    nextPos = spec.nextPos;
    moduleSpecs.push(spec);

    for (const row of spec.allRows) {
      const catLabel = row.isHdf
        ? 'ХДФ 4 мм'
        : row.isGlass
          ? 'Стекло 4 мм'
          : row.group === 'facade'
            ? MATERIAL_MAP[mod.frontMaterialId]?.categoryLabel ?? 'Фасад'
            : row.group === 'countertop'
              ? MATERIAL_MAP[mod.topMaterialId]?.categoryLabel ?? 'Столешница'
              : MATERIAL_MAP[mod.bodyMaterialId]?.categoryLabel ?? 'Корпус';

      const key = `${row.materialId}_${row.thicknessMm}`;
      const existing = matAgg.get(key);
      const unitPrice = row.isHdf
        ? priceConfig?.hdfPricePerSqm ?? 420
        : priceConfig?.materialPrices[row.materialId] ??
          MATERIAL_MAP[row.materialId]?.defaultPricePerSqm ??
          1800;

      if (existing) {
        existing.totalAreaSqm += row.areaSqm;
        existing.totalParts += row.quantity;
        existing.edge20M += row.edge20M;
        existing.edge04M += row.edge04M;
        existing.estimatedCost += row.areaSqm * unitPrice;
      } else {
        matAgg.set(key, {
          materialId: row.materialId,
          materialName: row.materialName,
          categoryLabel: catLabel,
          thicknessMm: row.thicknessMm,
          totalAreaSqm: row.areaSqm,
          totalParts: row.quantity,
          edge20M: row.edge20M,
          edge04M: row.edge04M,
          estimatedCost: row.areaSqm * unitPrice,
        });
      }
    }

    for (const hw of spec.hardwareRows) {
      const prev = hwAgg.get(hw.name);
      if (prev) prev.quantity += hw.quantity;
      else hwAgg.set(hw.name, { ...hw });
    }

    totalHardwareCounts.hinges += spec.hardwareCounts.hinges;
    totalHardwareCounts.runners += spec.hardwareCounts.runners;
    totalHardwareCounts.handles += spec.hardwareCounts.handles;
    totalHardwareCounts.legs += spec.hardwareCounts.legs;
    totalHardwareCounts.rods += spec.hardwareCounts.rods;
    totalHardwareCounts.sinks += spec.hardwareCounts.sinks;
  });

  return {
    moduleSpecs,
    materialSummaries: Array.from(matAgg.values()),
    totalHardware: Array.from(hwAgg.values()),
    totalHardwareCounts,
  };
}
