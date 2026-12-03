export type ResizeDir = 'neg' | 'center' | 'pos';

export interface ResizeDirections {
  w: ResizeDir;
  h: ResizeDir;
  d: ResizeDir;
}

export const DEFAULT_RESIZE_DIRECTIONS: ResizeDirections = {
  w: 'pos', // По умолчанию: левый край на месте, изменение вправо
  h: 'pos', // По умолчанию: низ на месте, изменение вверх
  d: 'pos', // По умолчанию: задняя стенка на месте, изменение вперёд
};

/**
 * Безопасный рекурсивный парсер арифметических выражений без eval/Function.
 * Поддерживает +, -, *, /, скобки (), унарные +/-, пробелы, точку/запятую, ведущий '='.
 */
export function evaluateMathExpression(raw: string): number | null {
  if (!raw) return null;
  let expr = raw
    .trim()
    .replace(/^=+/, '')
    .replace(/,/g, '.')
    .replace(/[×хХ]/g, '*')
    .replace(/[÷:]/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/\s+/g, '');

  if (!expr) return null;

  let pos = 0;

  const peek = () => expr[pos] ?? '';
  const consume = () => expr[pos++];

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;

    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;

    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (Math.abs(right) < 1e-12) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    const ch = peek();
    if (ch === '+') {
      consume();
      return parseFactor();
    }
    if (ch === '-') {
      consume();
      const inner = parseFactor();
      return inner === null ? null : -inner;
    }
    if (ch === '(') {
      consume();
      const inner = parseExpression();
      if (inner === null || peek() !== ')') return null;
      consume();
      return inner;
    }

    const start = pos;
    let hasDigit = false;
    let hasDot = false;
    while (pos < expr.length) {
      const c = expr[pos];
      if (c >= '0' && c <= '9') {
        hasDigit = true;
        pos++;
      } else if (c === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (!hasDigit) return null;
    const num = Number(expr.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  };

  const result = parseExpression();
  if (result === null || pos !== expr.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

export function getDecimalsForStep(step?: number, precision?: number): number {
  if (typeof precision === 'number' && precision >= 0) return precision;
  if (!step || step >= 1) return 0;
  const str = step.toString();
  const dotIdx = str.indexOf('.');
  if (dotIdx === -1) return 0;
  return Math.min(4, str.length - dotIdx - 1);
}

export function clampAndRoundNumeric(
  rawValue: number,
  options: { min?: number; max?: number; step?: number; precision?: number },
): number {
  const { min, max, step, precision } = options;
  let next = rawValue;
  if (typeof min === 'number') next = Math.max(min, next);
  if (typeof max === 'number') next = Math.min(max, next);
  const decimals = getDecimalsForStep(step, precision);
  const factor = Math.pow(10, decimals);
  next = Math.round(next * factor) / factor;
  if (Object.is(next, -0)) next = 0;
  return next;
}

export function formatNumericDraft(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  return decimals > 0 ? String(Number(safe.toFixed(decimals))) : String(safe);
}

/**
 * Вычисляет патч габаритов и смещения центра в комнате с учётом выбранного направления изменения
 * и поворота модуля/элемента вокруг оси Y.
 */
export function computeDirectionalResizePatch<
  T extends { w: number; h: number; d: number; x: number; y: number; z: number; rotationY: number },
>(
  entity: T,
  axis: 'w' | 'h' | 'd',
  nextVal: number,
  dirs: ResizeDirections,
): { w?: number; h?: number; d?: number; x?: number; y?: number; z?: number } {
  const rad = ((entity.rotationY || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const roundHalf = (v: number) => Math.round(v * 2) / 2;

  if (axis === 'w') {
    const dw = nextVal - entity.w;
    if (dw === 0) return { w: nextVal };
    const localDx = dirs.w === 'pos' ? dw * 0.5 : dirs.w === 'neg' ? -dw * 0.5 : 0;
    const worldDx = localDx * cos;
    const worldDz = -localDx * sin;
    return {
      w: nextVal,
      x: roundHalf(entity.x + worldDx),
      z: roundHalf(entity.z + worldDz),
    };
  }

  if (axis === 'd') {
    const dd = nextVal - entity.d;
    if (dd === 0) return { d: nextVal };
    const localDz = dirs.d === 'pos' ? dd * 0.5 : dirs.d === 'neg' ? -dd * 0.5 : 0;
    const worldDx = localDz * sin;
    const worldDz = localDz * cos;
    return {
      d: nextVal,
      x: roundHalf(entity.x + worldDx),
      z: roundHalf(entity.z + worldDz),
    };
  }

  // axis === 'h' (y — нижняя грань)
  const dh = nextVal - entity.h;
  if (dh === 0) return { h: nextVal };
  const dy = dirs.h === 'neg' ? -dh : dirs.h === 'center' ? -dh * 0.5 : 0;
  return {
    h: nextVal,
    y: roundHalf(entity.y + dy),
  };
}
