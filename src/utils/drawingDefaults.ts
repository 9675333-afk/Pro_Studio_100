import { DrawingLineSettings, GostLineTypeId } from '../types/furniture';

export interface GostLineTypeDef {
  id: GostLineTypeId;
  label: string;
  defaultColor: string;
  strokeWidthKind: 'main' | 'thin' | 'thick' | 'custom';
  dashArray?: string;
  wavy?: boolean;
  zigzag?: boolean;
}

export const GOST_LINE_TYPES: GostLineTypeDef[] = [
  {
    id: 'solid-main',
    label: 'Сплошная толстая основная',
    defaultColor: '#0f172a',
    strokeWidthKind: 'main',
  },
  {
    id: 'solid-thin',
    label: 'Сплошная тонкая',
    defaultColor: '#1d4ed8',
    strokeWidthKind: 'thin',
  },
  {
    id: 'dashed',
    label: 'Штриховая',
    defaultColor: '#475569',
    strokeWidthKind: 'thin',
    dashArray: '2.2 1.2',
  },
  {
    id: 'dash-dot-thin',
    label: 'Штрихпунктирная тонкая',
    defaultColor: '#475569',
    strokeWidthKind: 'thin',
    dashArray: '4.5 1.1 0.6 1.1',
  },
  {
    id: 'dash-dot-thick',
    label: 'Штрихпунктирная утолщенная',
    defaultColor: '#0f172a',
    strokeWidthKind: 'thick',
    dashArray: '4.5 1.2 0.8 1.2',
  },
  {
    id: 'wavy',
    label: 'Сплошная волнистая',
    defaultColor: '#0f172a',
    strokeWidthKind: 'thin',
    wavy: true,
  },
  {
    id: 'dash-two-dot-thin',
    label: 'Штрихпунктирная с двумя точками тонкая',
    defaultColor: '#475569',
    strokeWidthKind: 'thin',
    dashArray: '4.5 1.0 0.5 0.9 0.5 1.0',
  },
  {
    id: 'custom-width',
    label: 'Заданной толщины',
    defaultColor: '#0f172a',
    strokeWidthKind: 'custom',
  },
  {
    id: 'break-thin',
    label: 'Сплошная тонкая с изломами',
    defaultColor: '#0f172a',
    strokeWidthKind: 'thin',
    zigzag: true,
  },
  {
    id: 'auxiliary',
    label: 'Вспомогательная',
    defaultColor: '#16a34a',
    strokeWidthKind: 'thin',
  },
];

export const DEFAULT_DRAWING_LINE_SETTINGS: DrawingLineSettings = {
  thinLinePx: 1,
  mainLinePx: 2,
  customLineMm: 1.5,
  activeLineType: 'solid-main',
  lineColors: {
    'solid-main': '#0f172a',
    'solid-thin': '#1d4ed8',
    dashed: '#64748b',
    'dash-dot-thin': '#475569',
    'dash-dot-thick': '#0f172a',
    wavy: '#0f172a',
    'dash-two-dot-thin': '#475569',
    'custom-width': '#0f172a',
    'break-thin': '#0f172a',
    auxiliary: '#16a34a',
  },
  inactiveViewColor: '#94a3b8',
  textFontSizeMm: 2.35,
  textItalic: true,
  arrowLenMm: 2.2,
  dimEndStyle: 'arrow',
  dimColor: '#1d4ed8',
  useRadialMenu: true,
  calloutFontSizeMm: 4.3,
  calloutZoomCoeff: 0.35,
  specFontSizeMm: 3.0,
};

export function mergeLineSettings(
  saved?: Partial<DrawingLineSettings>,
): DrawingLineSettings {
  if (!saved) return DEFAULT_DRAWING_LINE_SETTINGS;
  return {
    ...DEFAULT_DRAWING_LINE_SETTINGS,
    ...saved,
    lineColors: {
      ...DEFAULT_DRAWING_LINE_SETTINGS.lineColors,
      ...(saved.lineColors ?? {}),
    },
  };
}

/**
 * Converts crisp UI pixel thickness (1px, 2px) into fine paper mm for SVG/print
 * so lines never look chunky (1px -> 0.14mm, 2px -> 0.28mm).
 */
export function pxToPaperMm(px: number): number {
  return Math.max(0.07, px * 0.14);
}
