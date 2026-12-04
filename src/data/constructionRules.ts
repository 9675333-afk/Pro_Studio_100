import { FurnitureKind, SceneModule } from '../types/furniture';

/**
 * 8 базовых конструктивных схем корпуса (из справочника типов корпусов).
 * Определяют способ сопряжения горизонталей (дно/крыша) со стойками, наличие свесов и цоколя.
 */
export type CarcassConstructionTypeId =
  | 'overlay-top-inset-bottom' // 1. Накладная крыша, вкладное дно
  | 'inset-top-inset-bottom' // 2. Вкладные крыша и дно (между стоек)
  | 'overlay-top-overlay-bottom' // 3. Накладные крыша и дно
  | 'inset-top-overlay-bottom' // 4. Вкладная крыша, накладное дно
  | 'countertop-stretchers' // 5. Под столешницу (вкладное дно + 2 монтажные планки)
  | 'wall-hung-inset' // 6. Навесной корпус (вкладные дно и крыша, задник в паз)
  | 'corner-l-shaped' // 7. Угловой Г-образный корпус
  | 'desk-frame'; // 8. Каркасный стол со столешницей и царгой

export interface CarcassTypeSpec {
  id: CarcassConstructionTypeId;
  name: string;
  topJoin: 'overlay' | 'inset' | 'stretchers';
  bottomJoin: 'overlay' | 'inset';
  description: string;
}

export const CARCASS_CONSTRUCTION_TYPES: Record<CarcassConstructionTypeId, CarcassTypeSpec> = {
  'overlay-top-inset-bottom': {
    id: 'overlay-top-inset-bottom',
    name: 'Накладная крыша, вкладное дно',
    topJoin: 'overlay',
    bottomJoin: 'inset',
    description: 'Крыша ложится на стойки сверху; дно между стойками.',
  },
  'inset-top-inset-bottom': {
    id: 'inset-top-inset-bottom',
    name: 'Вкладные крыша и дно',
    topJoin: 'inset',
    bottomJoin: 'inset',
    description: 'Стойки на полную высоту корпуса; дно и крыша между стойками.',
  },
  'overlay-top-overlay-bottom': {
    id: 'overlay-top-overlay-bottom',
    name: 'Накладные крыша и дно',
    topJoin: 'overlay',
    bottomJoin: 'overlay',
    description: 'Стойки зажаты между накладными дном и крышей.',
  },
  'inset-top-overlay-bottom': {
    id: 'inset-top-overlay-bottom',
    name: 'Вкладная крыша, накладное дно',
    topJoin: 'inset',
    bottomJoin: 'overlay',
    description: 'Дно под стойками; крыша между стойками.',
  },
  'countertop-stretchers': {
    id: 'countertop-stretchers',
    name: 'Тумба под столешницу (царги)',
    topJoin: 'stretchers',
    bottomJoin: 'inset',
    description: 'Вкладное дно и две верхние монтажные планки под столешницу.',
  },
  'wall-hung-inset': {
    id: 'wall-hung-inset',
    name: 'Навесной шкаф (вкладной)',
    topJoin: 'inset',
    bottomJoin: 'inset',
    description: 'Навесной корпус без цоколя с вкладными горизонталями и пазом под ХДФ.',
  },
  'corner-l-shaped': {
    id: 'corner-l-shaped',
    name: 'Угловой Г-образный корпус',
    topJoin: 'stretchers',
    bottomJoin: 'inset',
    description: 'Г-образная база с двумя перпендикулярными крыльями и фасадами.',
  },
  'desk-frame': {
    id: 'desk-frame',
    name: 'Письменный стол (рамный)',
    topJoin: 'overlay',
    bottomJoin: 'inset',
    description: 'Толстая столешница на боковых опорах с царгой жесткости.',
  },
};

/**
 * Правила автора: все базовые допуски, толщины и отступы в одном месте.
 */
export const AUTHOR_CONSTRUCTION_RULES = {
  defaultBoardThicknessMm: 16,
  defaultFlatFacadeThicknessMm: 18,
  defaultCountertopThicknessMm: 38,
  defaultPlinthHeightMm: 100,
  /** Отступ вкладной детали по глубине (пример: глубина 300 -> вкладная 299) */
  insetDepthClearanceMm: 1,
  /** Зазор между фасадами (мм) */
  facadeGapMm: 3,
  /** Уменьшение высоты двери относительно высоты корпуса (мм) */
  doorHeightAllowanceMm: 4,
  /** Отступ глубины корпуса под столешницей (свес столешницы спереди/сзади) */
  countertopCarcassDepthOffsetMm: 35,
  countertopCarcassCenterZMm: -12,
  /** Смещение корпуса назад при наличии накладных фасадов */
  facadeCarcassDepthOffsetMm: 18,
  facadeCarcassCenterZMm: -9,
  /** Отступ полок от передней кромки корпуса */
  shelfDepthAllowanceMm: 36,
  /** Ширина верхней монтажной планки (царги) под столешницу */
  topStretcherWidthMm: 90,
  /** Порог ширины шкафа для добавления центральной перегородки */
  dividerWidthThresholdMm: 950,
  /** Отступ задней стенки ХДФ от габарита */
  hdfTrimMm: 6,
  hdfThicknessMm: 4,
  /** Глубина цокольной планки от глубины корпуса */
  plinthDepthOffsetMm: 55,
  plinthCenterZOffsetMm: -20,
} as const;

export interface CarcassGeometryMetrics {
  carcassType: CarcassConstructionTypeId;
  W: number;
  H: number;
  D: number;
  t: number;
  plinthH: number;
  topThick: number;
  carcassH: number;
  carcassD: number;
  carcassCenterZ: number;
  carcassBaseY: number;
  innerW: number;
  sideH: number;
  sideCenterY: number;
  topW: number;
  topD: number;
  bottomW: number;
  bottomD: number;
  hasDivider: boolean;
}

export function resolveCarcassType(mod: SceneModule): CarcassConstructionTypeId {
  if (mod.kind === 'desk') return 'desk-frame';
  if (mod.kind === 'corner-cabinet') return 'corner-l-shaped';
  if (mod.hasCountertop && !mod.hasOven) return 'countertop-stretchers';
  if (mod.kind === 'wall-cabinet' || mod.kind === 'wall-glass' || mod.kind === 'hood-cabinet') {
    return 'wall-hung-inset';
  }
  return 'inset-top-inset-bottom';
}

export function resolveCarcassGeometryMetrics(mod: SceneModule): CarcassGeometryMetrics {
  const rules = AUTHOR_CONSTRUCTION_RULES;
  const carcassType = resolveCarcassType(mod);
  const spec = CARCASS_CONSTRUCTION_TYPES[carcassType];

  const W = mod.w;
  const H = mod.h;
  const D = mod.d;
  const t = mod.thickness || rules.defaultBoardThicknessMm;

  const plinthH = mod.hasPlinth ? rules.defaultPlinthHeightMm : 0;
  const topThick = mod.hasCountertop ? rules.defaultCountertopThicknessMm : 0;
  const carcassH = Math.max(120, H - plinthH - topThick);

  const hasFrontFaces = mod.doorCount > 0 || mod.drawerCount > 0;
  const carcassD = mod.hasCountertop
    ? Math.max(200, D - rules.countertopCarcassDepthOffsetMm)
    : D - (hasFrontFaces ? rules.facadeCarcassDepthOffsetMm : 0);

  const carcassCenterZ = mod.hasCountertop
    ? rules.countertopCarcassCenterZMm
    : hasFrontFaces
      ? rules.facadeCarcassCenterZMm
      : 0;

  const carcassBaseY = plinthH;
  const innerW = Math.max(40, W - t * 2);

  const overlayCount =
    (spec.topJoin === 'overlay' ? 1 : 0) + (spec.bottomJoin === 'overlay' ? 1 : 0);
  const sideH = Math.max(40, carcassH - t * overlayCount);
  const bottomOverlayShift = spec.bottomJoin === 'overlay' ? t : 0;
  const topOverlayShift = spec.topJoin === 'overlay' ? t : 0;
  const sideCenterY =
    carcassBaseY + bottomOverlayShift + (carcassH - bottomOverlayShift - topOverlayShift) * 0.5;

  const topW = spec.topJoin === 'overlay' ? W : innerW;
  const topD = spec.topJoin === 'overlay' ? carcassD : Math.max(40, carcassD - rules.insetDepthClearanceMm);
  const bottomW = spec.bottomJoin === 'overlay' ? W : innerW;
  const bottomD =
    spec.bottomJoin === 'overlay' ? carcassD : Math.max(40, carcassD - rules.insetDepthClearanceMm);

  const hasDivider =
    mod.kind === 'wardrobe-sliding' ||
    (W >= rules.dividerWidthThresholdMm && mod.kind !== 'desk' && mod.kind !== 'corner-cabinet');

  return {
    carcassType,
    W,
    H,
    D,
    t,
    plinthH,
    topThick,
    carcassH,
    carcassD,
    carcassCenterZ,
    carcassBaseY,
    innerW,
    sideH,
    sideCenterY,
    topW,
    topD,
    bottomW,
    bottomD,
    hasDivider,
  };
}

/**
 * Вспомогательная проверка формул по эталонной матрице (например 400×600×300 при t=16 -> 584, 400, 368, 299).
 */
export function computeStandardBoxPanelSizes(
  widthMm: number,
  heightMm: number,
  depthMm: number,
  thicknessMm = AUTHOR_CONSTRUCTION_RULES.defaultBoardThicknessMm,
  type: CarcassConstructionTypeId = 'overlay-top-inset-bottom',
) {
  const spec = CARCASS_CONSTRUCTION_TYPES[type];
  const overlayCount =
    (spec.topJoin === 'overlay' ? 1 : 0) + (spec.bottomJoin === 'overlay' ? 1 : 0);
  return {
    sideHeightMm: heightMm - thicknessMm * overlayCount,
    overlayWidthMm: widthMm,
    insetWidthMm: widthMm - thicknessMm * 2,
    insetDepthMm: depthMm - AUTHOR_CONSTRUCTION_RULES.insetDepthClearanceMm,
  };
}

export function isSingleBoardKind(kind: FurnitureKind): boolean {
  return kind === 'panel' || kind === 'shelf-board' || kind === 'countertop-board';
}
