import { DimToolMode } from '../types/furniture';
import { RadialCommandItem } from '../components/drawing/RadialPieMenu';

export interface UnifiedDimToolDef {
  id: DimToolMode;
  drawingToolId:
    | 'dim-linear'
    | 'dim-reverse'
    | 'dim-chain'
    | 'dim-baseline'
    | 'dim-radial'
    | 'dim-diameter'
    | 'dim-rapid-overall'
    | 'dim-rapid-interior';
  label: string;
  short: string;
  sub: string;
  group: 'rapid' | 'classic';
  hint3D: string;
  hint2D: string;
}

export const UNIFIED_DIM_TOOLS: UnifiedDimToolDef[] = [
  {
    id: 'rapid-overall',
    drawingToolId: 'dim-rapid-overall',
    label: 'Быстрый габарит модуля (клик по модулю и протяжка)',
    short: 'Габарит',
    sub: 'быстро',
    group: 'rapid',
    hint3D: 'Зажмите ЛКМ на грани модуля и потяните наружу • ПКМ / 2×ЛКМ — выход',
    hint2D: 'Зажмите ЛКМ на модуле и потяните в сторону — Ш×В×Г (ПКМ / 2×ЛКМ — выход)',
  },
  {
    id: 'rapid-interior',
    drawingToolId: 'dim-rapid-interior',
    label: 'Авто-наполнение (протяжка линии внутри модуля)',
    short: 'Наполнение',
    sub: 'авто',
    group: 'rapid',
    hint3D: 'Протяните линию внутри модуля между полками/стойками • ПКМ / 2×ЛКМ — выход',
    hint2D: 'Протяните линию внутри модуля — проёмы проставятся каскадно (ПКМ / 2×ЛКМ — выход)',
  },
  {
    id: 'linear',
    drawingToolId: 'dim-linear',
    label: 'Линейный размер (3 шага)',
    short: 'Линейный',
    sub: '3 шага',
    group: 'classic',
    hint3D: 'Укажите 2 точки и вынос линии • ПКМ / 2×ЛКМ — выход',
    hint2D: 'Кликните 1-ю и 2-ю точки, затем вынос линии (ПКМ / 2×ЛКМ — выход)',
  },
  {
    id: 'reverse',
    drawingToolId: 'dim-reverse',
    label: 'Линейный наоборот (от линии к точкам)',
    short: 'Наоборот',
    sub: 'от линии',
    group: 'classic',
    hint3D: 'Точка отсчёта -> вынос линии -> следующие точки (ПКМ — завершить/выход)',
    hint2D: 'Шаг 1: точка -> Шаг 2: линия выноса -> Шаг 3: точки (ПКМ — завершить/выход)',
  },
  {
    id: 'chain',
    drawingToolId: 'dim-chain',
    label: 'Цепной размер (непрерывный ряд)',
    short: 'Цепной',
    sub: 'ряд',
    group: 'classic',
    hint3D: 'Указывайте точки подряд • ПКМ — завершить цепь / повторный ПКМ — выход',
    hint2D: 'Кликайте точки подряд • ПКМ — завершить цепь / повторный ПКМ — выход',
  },
  {
    id: 'baseline',
    drawingToolId: 'dim-baseline',
    label: 'Размер от общей базы (ГОСТ)',
    short: 'От базы',
    sub: 'ГОСТ',
    group: 'classic',
    hint3D: 'Базовая точка -> последующие точки • ПКМ — завершить / выход',
    hint2D: 'Базовая точка -> последующие точки • ПКМ — завершить / выход',
  },
  {
    id: 'radial',
    drawingToolId: 'dim-radial',
    label: 'Радиальный размер (R)',
    short: 'Радиус R',
    sub: 'радиус',
    group: 'classic',
    hint3D: 'Укажите центр и точку на дуге • ПКМ / 2×ЛКМ — выход',
    hint2D: 'Кликните центр окружности/узла и точку на контуре (ПКМ / 2×ЛКМ — выход)',
  },
  {
    id: 'diameter',
    drawingToolId: 'dim-diameter',
    label: 'Диаметральный размер (Ø)',
    short: 'Диаметр Ø',
    sub: 'диаметр',
    group: 'classic',
    hint3D: 'Укажите центр и контур • ПКМ / 2×ЛКМ — выход',
    hint2D: 'Кликните центр окружности/узла и точку на контуре (ПКМ / 2×ЛКМ — выход)',
  },
];

export const UNIFIED_DIM_TOOL_MAP: Record<DimToolMode, UnifiedDimToolDef> =
  Object.fromEntries(UNIFIED_DIM_TOOLS.map((t) => [t.id, t])) as Record<
    DimToolMode,
    UnifiedDimToolDef
  >;

export function dimToolModeToDrawingTool(
  mode: DimToolMode,
): UnifiedDimToolDef['drawingToolId'] {
  return UNIFIED_DIM_TOOL_MAP[mode]?.drawingToolId ?? 'dim-linear';
}

export function drawingToolToDimToolMode(tool: string): DimToolMode | null {
  const found = UNIFIED_DIM_TOOLS.find((t) => t.drawingToolId === tool);
  return found ? found.id : null;
}

/**
 * Unified 8-slice radial menu shared between 2D Drawing Studio and 3D Scene.
 * Core 6 dimension modes occupy identical clock positions in both 2D and 3D.
 */
export function getUnifiedRadialCommands(context: '2d' | '3d'): RadialCommandItem[] {
  const core: RadialCommandItem[] = [
    { id: 'dim:linear', label: 'Линейный', sub: '3 шага' },
    { id: 'dim:rapid-overall', label: 'Габарит', sub: 'быстро' },
    { id: 'dim:rapid-interior', label: 'Наполн.', sub: 'авто' },
    { id: 'dim:reverse', label: 'Наоборот', sub: 'от линии' },
    { id: 'dim:chain', label: 'Цепной', sub: 'ряд' },
    { id: 'dim:baseline', label: 'От базы', sub: 'ГОСТ' },
  ];
  if (context === '2d') {
    return [
      ...core,
      { id: 'callout', label: 'Выноска', sub: 'полка' },
      { id: 'fit', label: 'Вписать', sub: 'в лист' },
    ];
  }
  return [
    ...core,
    { id: 'sec:local', label: 'Сечение', sub: 'местное' },
    { id: 'sec:settings', label: 'Меню', sub: 'настройки' },
  ];
}
