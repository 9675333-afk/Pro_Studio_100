import { SceneModule } from '../types/furniture';

export type HardwareCategory =
  | 'hinge'
  | 'runner'
  | 'handle'
  | 'leg'
  | 'rod'
  | 'sink'
  | 'sliding-system'
  | 'fastener';

export interface HardwareCatalogEntry {
  id: string;
  code: string;
  vendor: string;
  category: HardwareCategory;
  name: string;
  defaultNote: string;
  /** Правило расчёта / применимости из таблицы производителя */
  spec?: {
    nominalLengthMm?: number;
    openingAngleDeg?: number;
    overlayType?: 'full-overlay' | 'half-overlay' | 'inset';
    baseSpacingMm?: number;
  };
}

/**
 * Справочник фурнитуры (данные производителей отдельно от формул подбора).
 * Добавление новой марки петли/направляющей выполняется добавлением строки в таблицу.
 */
export const HARDWARE_CATALOG: HardwareCatalogEntry[] = [
  {
    id: 'hinge-clip-110-full',
    code: 'BL-71B3550',
    vendor: 'Blum / Стандарт',
    category: 'hinge',
    name: 'Петля накладная 110° с доводчиком',
    defaultNote: 'ответная планка 0 мм, присадка чашки Ø35',
    spec: { openingAngleDeg: 110, overlayType: 'full-overlay', baseSpacingMm: 32 },
  },
  {
    id: 'hinge-clip-110-glass',
    code: 'BL-71B9550',
    vendor: 'Blum / Стандарт',
    category: 'hinge',
    name: 'Петля для узкой рамки/витрины 110° с доводчиком',
    defaultNote: 'под рамку фасада',
    spec: { openingAngleDeg: 110, overlayType: 'full-overlay', baseSpacingMm: 32 },
  },
  {
    id: 'runner-300',
    code: 'NL-300',
    vendor: 'Hettich / Стандарт',
    category: 'runner',
    name: 'Комплект направляющих ящика NL-300',
    defaultNote: 'полн. выдвиж., с доводчиком',
    spec: { nominalLengthMm: 300 },
  },
  {
    id: 'runner-350',
    code: 'NL-350',
    vendor: 'Hettich / Стандарт',
    category: 'runner',
    name: 'Комплект направляющих ящика NL-350',
    defaultNote: 'полн. выдвиж., с доводчиком',
    spec: { nominalLengthMm: 350 },
  },
  {
    id: 'runner-400',
    code: 'NL-400',
    vendor: 'Hettich / Стандарт',
    category: 'runner',
    name: 'Комплект направляющих ящика NL-400',
    defaultNote: 'полн. выдвиж., с доводчиком',
    spec: { nominalLengthMm: 400 },
  },
  {
    id: 'runner-450',
    code: 'NL-450',
    vendor: 'Hettich / Стандарт',
    category: 'runner',
    name: 'Комплект направляющих ящика NL-450',
    defaultNote: 'полн. выдвиж., с доводчиком',
    spec: { nominalLengthMm: 450 },
  },
  {
    id: 'runner-500',
    code: 'NL-500',
    vendor: 'Hettich / Стандарт',
    category: 'runner',
    name: 'Комплект направляющих ящика NL-500',
    defaultNote: 'полн. выдвиж., с доводчиком',
    spec: { nominalLengthMm: 500 },
  },
  {
    id: 'handle-bar-chrome',
    code: 'HD-160-CR',
    vendor: 'Стандарт',
    category: 'handle',
    name: 'Ручка мебельная скоба (хром)',
    defaultNote: 'межосевое 128/160 мм',
  },
  {
    id: 'leg-adj-100',
    code: 'LG-100',
    vendor: 'Стандарт',
    category: 'leg',
    name: 'Опора кухонная регулируемая H=100 мм',
    defaultNote: 'с клипсой цоколя',
  },
  {
    id: 'sliding-system-alu',
    code: 'SL-2D-ALU',
    vendor: 'Стандарт',
    category: 'sliding-system',
    name: 'Система раздвижных дверей (профиль+ролики)',
    defaultNote: 'верхняя/нижняя направляющая + ролики',
  },
  {
    id: 'rod-oval-chrome',
    code: 'RD-OVAL-CR',
    vendor: 'Стандарт',
    category: 'rod',
    name: 'Штанга овальная хромированная с фланцами',
    defaultNote: '2 фланца в комплекте',
  },
  {
    id: 'sink-inset-steel',
    code: 'SNK-INOX',
    vendor: 'Стандарт',
    category: 'sink',
    name: 'Мойка врезная с сифоном и смесителем',
    defaultNote: 'нержавеющая сталь',
  },
  {
    id: 'fastener-confirmat-7x50',
    code: 'CF-7x50',
    vendor: 'Стандарт',
    category: 'fastener',
    name: 'Евровинт (конфирмат) 7×50 мм',
    defaultNote: 'шаг 32 мм / от базы',
    spec: { baseSpacingMm: 32 },
  },
];

export const HARDWARE_CATALOG_MAP: Record<string, HardwareCatalogEntry> = Object.fromEntries(
  HARDWARE_CATALOG.map((item) => [item.id, item]),
);

export interface ComputedHardwareItem {
  catalogId: string;
  code: string;
  name: string;
  category: HardwareCategory;
  quantity: number;
  note: string;
}

export interface ModuleHardwareCounts {
  hinges: number;
  runners: number;
  handles: number;
  legs: number;
  rods: number;
  sinks: number;
}

/**
 * Единые правила расчёта фурнитуры по данным справочника.
 */
export function computeModuleHardwareFromCatalog(
  mod: SceneModule,
  carcassD: number,
  doorH: number,
): { items: ComputedHardwareItem[]; counts: ModuleHardwareCounts } {
  const items: ComputedHardwareItem[] = [];
  const counts: ModuleHardwareCounts = {
    hinges: 0,
    runners: 0,
    handles: 0,
    legs: 0,
    rods: 0,
    sinks: 0,
  };

  const pushItem = (catalogId: string, quantity: number, noteOverride?: string) => {
    if (quantity <= 0) return;
    const def = HARDWARE_CATALOG_MAP[catalogId];
    if (!def) return;
    items.push({
      catalogId: def.id,
      code: def.code,
      name: def.name,
      category: def.category,
      quantity,
      note: noteOverride ?? def.defaultNote,
    });
  };

  if (mod.kind === 'panel' || mod.kind === 'shelf-board' || mod.kind === 'countertop-board') {
    return { items, counts };
  }

  // Направляющие и ручки для ящиков
  if (mod.drawerCount > 0) {
    const targetLen = Math.min(500, Math.max(300, Math.floor((carcassD - 50) / 50) * 50));
    const runnerId = `runner-${targetLen}`;
    pushItem(HARDWARE_CATALOG_MAP[runnerId] ? runnerId : 'runner-450', mod.drawerCount);
    counts.runners += mod.drawerCount;

    if (mod.kind !== 'wardrobe-sliding') {
      pushItem('handle-bar-chrome', mod.drawerCount);
      counts.handles += mod.drawerCount;
    }
  }

  // Петли / система купе и ручки для дверей
  if (mod.doorCount > 0 && !mod.hasOven) {
    if (mod.kind === 'wardrobe-sliding') {
      pushItem('sliding-system-alu', 1);
    } else {
      const hingesPerDoor = doorH > 1500 ? 4 : doorH > 950 ? 3 : 2;
      const hingeQty = mod.doorCount * hingesPerDoor;
      const hingeId = mod.kind === 'wall-glass' ? 'hinge-clip-110-glass' : 'hinge-clip-110-full';
      pushItem(hingeId, hingeQty);
      counts.hinges += hingeQty;

      pushItem('handle-bar-chrome', mod.doorCount);
      counts.handles += mod.doorCount;
    }
  }

  // Цокольные опоры
  if (mod.hasPlinth) {
    const legQty = mod.kind === 'corner-cabinet' ? 6 : mod.w >= 900 ? 6 : 4;
    pushItem('leg-adj-100', legQty);
    counts.legs += legQty;
  }

  // Штанга
  if (mod.hasRod) {
    pushItem('rod-oval-chrome', 1);
    counts.rods += 1;
  }

  // Мойка
  if (mod.hasSink) {
    pushItem('sink-inset-steel', 1);
    counts.sinks += 1;
  }

  // Стяжки корпуса (единый базовый подсчёт)
  if (mod.kind !== 'desk') {
    pushItem('fastener-confirmat-7x50', 8);
  } else {
    pushItem('fastener-confirmat-7x50', 6);
  }

  return { items, counts };
}
