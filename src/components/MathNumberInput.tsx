import React, { useEffect, useRef, useState } from 'react';
import {
  clampAndRoundNumeric,
  evaluateMathExpression,
  formatNumericDraft,
  getDecimalsForStep,
} from '../utils/mathEval';

export interface MathNumberInputProps {
  value: number;
  onCommit: (nextValue: number) => void;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  className?: string;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Если true, Enter после расчёта переводит фокус к следующему полю формы (по умолчанию true) */
  advanceOnEnter?: boolean;
}

const isElementFocusableInput = (el: HTMLElement): boolean => {
  if ((el as HTMLInputElement).disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.getClientRects().length === 0) return false;
  if (el instanceof HTMLInputElement) {
    const t = el.type.toLowerCase();
    if (t === 'hidden' || t === 'checkbox' || t === 'radio' || t === 'range' || t === 'color' || t === 'file') {
      return false;
    }
  }
  return true;
};

const moveFocusToSiblingField = (currentEl: HTMLInputElement, backwards: boolean): void => {
  const scope =
    currentEl.closest('[data-math-scope], form, [role="dialog"], aside, main') ?? document.body;
  const candidates = Array.from(
    scope.querySelectorAll<HTMLElement>(
      'input[data-math-input="true"], input[type="text"], select, textarea',
    ),
  ).filter(isElementFocusableInput);

  const idx = candidates.indexOf(currentEl);
  if (idx === -1) {
    currentEl.blur();
    return;
  }

  const nextIdx = backwards ? idx - 1 : idx + 1;
  if (nextIdx >= 0 && nextIdx < candidates.length) {
    candidates[nextIdx].focus();
  } else {
    currentEl.blur();
  }
};

export const MathNumberInput: React.FC<MathNumberInputProps> = ({
  value,
  onCommit,
  min,
  max,
  step = 1,
  precision,
  className = '',
  title,
  placeholder,
  disabled = false,
  autoFocus = false,
  advanceOnEnter = true,
}) => {
  const decimals = getDecimalsForStep(step, precision);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pointerInitiatedRef = useRef(false);
  const isFocusedRef = useRef(false);
  const suppressBlurCommitRef = useRef(false);

  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => formatNumericDraft(value, decimals));

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(formatNumericDraft(value, decimals));
    }
  }, [value, decimals]);

  const commitValueFromDraft = (rawDraft: string): number | null => {
    const parsed = evaluateMathExpression(rawDraft);
    if (parsed === null) {
      setDraft(formatNumericDraft(value, decimals));
      return null;
    }
    const normalized = clampAndRoundNumeric(parsed, { min, max, step, precision });
    setDraft(formatNumericDraft(normalized, decimals));
    if (Math.abs(normalized - value) > 1e-9 || rawDraft.trim() !== formatNumericDraft(value, decimals)) {
      onCommit(normalized);
    }
    return normalized;
  };

  const handlePointerDown = () => {
    pointerInitiatedRef.current = true;
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    isFocusedRef.current = true;
    setIsFocused(true);
    setDraft(formatNumericDraft(value, decimals));

    const fromPointer = pointerInitiatedRef.current;
    pointerInitiatedRef.current = false;

    if (!fromPointer) {
      // Переход с клавиатуры (Tab / Enter / программный фокус): выделяем всё значение, чтобы ввод сразу перетирал его
      requestAnimationFrame(() => {
        if (inputRef.current && document.activeElement === inputRef.current) {
          inputRef.current.select();
        }
      });
    } else {
      // Явный клик мышью: сохраняем позицию курсора там, куда кликнул пользователь
      el.dataset.manualCaret = '1';
    }
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    setIsFocused(false);
    pointerInitiatedRef.current = false;
    if (suppressBlurCommitRef.current) {
      suppressBlurCommitRef.current = false;
      return;
    }
    commitValueFromDraft(draft);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'NumpadEnter') {
      e.preventDefault();
      e.stopPropagation();
      commitValueFromDraft(draft);
      if (advanceOnEnter) {
        suppressBlurCommitRef.current = true;
        isFocusedRef.current = false;
        setIsFocused(false);
        moveFocusToSiblingField(e.currentTarget, e.shiftKey);
      }
      return;
    }

    if (e.key === 'Tab') {
      // Фиксируем расчёт перед нативным переходом Tab/Shift+Tab
      commitValueFromDraft(draft);
      suppressBlurCommitRef.current = true;
      isFocusedRef.current = false;
      setIsFocused(false);
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      suppressBlurCommitRef.current = true;
      isFocusedRef.current = false;
      setIsFocused(false);
      setDraft(formatNumericDraft(value, decimals));
      e.currentTarget.blur();
      return;
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const evaluated = evaluateMathExpression(draft);
      if (evaluated !== null) {
        e.preventDefault();
        const delta = (step || 1) * (e.key === 'ArrowUp' ? 1 : -1);
        const next = clampAndRoundNumeric(evaluated + delta, { min, max, step, precision });
        setDraft(formatNumericDraft(next, decimals));
        onCommit(next);
      }
    }
  };

  const hintTitle = title
    ? `${title} · Поддерживаются формулы (+ - * /), Enter/Tab`
    : 'Поддерживаются формулы (+ - * /), Enter или Tab для расчёта и перехода дальше';

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      data-math-input="true"
      value={isFocused ? draft : formatNumericDraft(value, decimals)}
      onPointerDown={handlePointerDown}
      onMouseDown={handlePointerDown}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={placeholder}
      title={hintTitle}
      className={className}
    />
  );
};
