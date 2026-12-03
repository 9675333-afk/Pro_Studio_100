import { FurnitureKind, SceneModule } from '../types/furniture';

export type ComplectationOptionKey =
  | 'doors'
  | 'drawers'
  | 'shelves'
  | 'countertop'
  | 'plinth'
  | 'backlight'
  | 'rod'
  | 'sink'
  | 'oven';

export const ALL_COMPLECTATION_OPTIONS: ComplectationOptionKey[] = [
  'doors',
  'drawers',
  'shelves',
  'countertop',
  'plinth',
  'backlight',
  'rod',
  'sink',
  'oven',
];

export const COMPLECTATION_OPTION_LABELS: Record<ComplectationOptionKey, string> = {
  doors: 'Двери',
  drawers: 'Ящики',
  shelves: 'Полки',
  countertop: 'Столешница 38 мм',
  plinth: 'Цоколь 100 мм',
  backlight: 'Подсветка LED',
  rod: 'Штанга',
  sink: 'Мойка',
  oven: 'Ниша духовки',
};

/**
 * Релевантные по умолчанию опции наполнения для каждого назначения модуля.
 * Пользователь может принудительно добавлять/убирать опции через чекбокс «Показать неиспользуемые»,
 * и выбор запоминается отдельно для каждого назначения (FurnitureKind).
 */
export const DEFAULT_RELEVANT_OPTIONS_BY_KIND: Record<
  FurnitureKind,
  ComplectationOptionKey[]
> = {
  // Кухня: нижние тумбы (без штанги)
  'base-cabinet': ['doors', 'drawers', 'shelves', 'countertop', 'plinth', 'backlight', 'sink', 'oven'],
  'drawer-cabinet': ['drawers', 'shelves', 'countertop', 'plinth', 'backlight'],
  'sink-cabinet': ['doors', 'shelves', 'countertop', 'plinth', 'backlight', 'sink'],
  'oven-cabinet': ['drawers', 'countertop', 'plinth', 'backlight', 'oven'],
  'corner-cabinet': ['doors', 'shelves', 'countertop', 'plinth', 'backlight', 'sink'],

  // Кухня: верхние шкафы (без столешницы, цоколя, ящиков, штанги, мойки, духовки)
  'wall-cabinet': ['doors', 'shelves', 'backlight'],
  'wall-glass': ['doors', 'shelves', 'backlight'],
  'hood-cabinet': ['doors', 'shelves', 'backlight'],

  // Пеналы и шкафы (без мойки и духовки для платяных шкафов)
  'tall-pantry': ['doors', 'drawers', 'shelves', 'plinth', 'backlight', 'oven'],
  'wardrobe-hinged': ['doors', 'drawers', 'shelves', 'plinth', 'rod', 'backlight'],
  'wardrobe-sliding': ['doors', 'drawers', 'shelves', 'plinth', 'rod', 'backlight'],
  'open-shelf': ['shelves', 'plinth', 'backlight'],

  // Корпусная мебель
  dresser: ['drawers', 'doors', 'shelves', 'plinth', 'backlight'],
  'tv-stand': ['doors', 'drawers', 'shelves', 'plinth', 'backlight'],
  desk: ['drawers', 'doors', 'shelves', 'backlight'],

  // Отдельные панели и детали
  panel: [],
  'shelf-board': ['backlight'],
  'countertop-board': [],
};

const STORAGE_KEY = 'mebelcad_relevant_options_by_kind_v1';

export type RelevantOptionsMap = Record<FurnitureKind, ComplectationOptionKey[]>;

function cloneDefaultMap(): RelevantOptionsMap {
  const out = {} as RelevantOptionsMap;
  (Object.keys(DEFAULT_RELEVANT_OPTIONS_BY_KIND) as FurnitureKind[]).forEach((k) => {
    out[k] = [...DEFAULT_RELEVANT_OPTIONS_BY_KIND[k]];
  });
  return out;
}

export function loadRelevantOptionsByKind(): RelevantOptionsMap {
  const base = cloneDefaultMap();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Record<FurnitureKind, unknown>>;
    if (!parsed || typeof parsed !== 'object') return base;
    const validSet = new Set<string>(ALL_COMPLECTATION_OPTIONS);
    (Object.keys(base) as FurnitureKind[]).forEach((kind) => {
      const entry = parsed[kind];
      if (Array.isArray(entry)) {
        const filtered = entry.filter(
          (item): item is ComplectationOptionKey => typeof item === 'string' && validSet.has(item),
        );
        base[kind] = Array.from(new Set(filtered));
      }
    });
    return base;
  } catch {
    return base;
  }
}

export function saveRelevantOptionsByKind(map: RelevantOptionsMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.round(n)) % 100;
  const n1 = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (n1 > 1 && n1 < 5) return few;
  if (n1 === 1) return one;
  return many;
}

/**
 * Динамически собирает шаблонное название модуля из его назначения и активного наполнения.
 */
export function buildDynamicModuleName(mod: Pick<
  SceneModule,
  | 'kind'
  | 'doorCount'
  | 'drawerCount'
  | 'shelfCount'
  | 'hasCountertop'
  | 'hasPlinth'
  | 'hasRod'
  | 'hasSink'
  | 'hasOven'
  | 'hasBacklight'
>): string {
  let baseTitle = 'Модуль';
  let baseIncludesSink = false;
  let baseIncludesOven = false;

  switch (mod.kind) {
    case 'base-cabinet':
    case 'drawer-cabinet':
    case 'sink-cabinet':
    case 'oven-cabinet':
      if (mod.hasSink) {
        baseTitle = 'Тумба под мойку';
        baseIncludesSink = true;
      } else if (mod.hasOven) {
        baseTitle = 'Тумба под духовку';
        baseIncludesOven = true;
      } else {
        baseTitle = 'Тумба нижняя';
      }
      break;
    case 'corner-cabinet':
      if (mod.hasSink) {
        baseTitle = 'Тумба угловая под мойку';
        baseIncludesSink = true;
      } else {
        baseTitle = 'Тумба угловая';
      }
      break;
    case 'wall-cabinet':
      baseTitle = 'Шкаф навесной';
      break;
    case 'wall-glass':
      baseTitle = 'Шкаф-витрина';
      break;
    case 'hood-cabinet':
      baseTitle = 'Шкаф над вытяжкой';
      break;
    case 'tall-pantry':
      if (mod.hasOven) {
        baseTitle = 'Пенал под духовку';
        baseIncludesOven = true;
      } else {
        baseTitle = 'Пенал высокий';
      }
      break;
    case 'wardrobe-hinged':
      baseTitle = 'Шкаф распашной';
      break;
    case 'wardrobe-sliding':
      baseTitle = 'Шкаф-купе';
      break;
    case 'open-shelf':
      baseTitle = 'Стеллаж открытый';
      break;
    case 'dresser':
      baseTitle = 'Комод';
      break;
    case 'tv-stand':
      baseTitle = 'Тумба ТВ';
      break;
    case 'desk':
      baseTitle = 'Стол письменный';
      break;
    case 'panel':
      baseTitle = 'Панель ЛДСП';
      break;
    case 'shelf-board':
      baseTitle = 'Полка навесная';
      break;
    case 'countertop-board':
      baseTitle = 'Столешница';
      break;
  }

  const parts: string[] = [];

  if (mod.doorCount > 0 && !mod.hasOven) {
    parts.push(`${mod.doorCount} ${pluralRu(mod.doorCount, 'дверь', 'двери', 'дверей')}`);
  }
  if (mod.drawerCount > 0) {
    parts.push(`${mod.drawerCount} ${pluralRu(mod.drawerCount, 'ящик', 'ящика', 'ящиков')}`);
  }
  if (mod.shelfCount > 0) {
    parts.push(`${mod.shelfCount} ${pluralRu(mod.shelfCount, 'полка', 'полки', 'полок')}`);
  }
  if (mod.hasSink && !baseIncludesSink) {
    parts.push('мойка');
  }
  if (mod.hasOven && !baseIncludesOven) {
    parts.push('духовка');
  }
  if (mod.hasRod) {
    parts.push('штанга');
  }
  if (mod.hasCountertop) {
    parts.push('столешница');
  }
  if (mod.hasPlinth) {
    parts.push('цоколь');
  }
  if (mod.hasBacklight) {
    parts.push('подсветка LED');
  }

  return parts.length > 0 ? `${baseTitle} · ${parts.join(', ')}` : baseTitle;
}
