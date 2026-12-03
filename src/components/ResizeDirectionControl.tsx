import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  MoveHorizontal,
  MoveVertical,
} from 'lucide-react';
import { ResizeDir, ResizeDirections } from '../utils/mathEval';

interface ResizeDirectionBarProps {
  axis: 'w' | 'h' | 'd';
  value: ResizeDir;
  onChange: (next: ResizeDir) => void;
  compact?: boolean;
}

const AXIS_OPTIONS: Record<
  'w' | 'h' | 'd',
  Array<{ dir: ResizeDir; title: string; icon: React.ReactNode }>
> = {
  w: [
    {
      dir: 'neg',
      title: 'Изменять влево (правый край остаётся на месте)',
      icon: <ArrowLeft className="h-3 w-3" />,
    },
    {
      dir: 'center',
      title: 'Симметрично по ширине (центр на месте)',
      icon: <MoveHorizontal className="h-3 w-3" />,
    },
    {
      dir: 'pos',
      title: 'Изменять вправо (левый край остаётся на месте)',
      icon: <ArrowRight className="h-3 w-3" />,
    },
  ],
  h: [
    {
      dir: 'pos',
      title: 'Изменять вверх (низ остаётся на месте)',
      icon: <ArrowUp className="h-3 w-3" />,
    },
    {
      dir: 'center',
      title: 'Симметрично по высоте (центр на месте)',
      icon: <MoveVertical className="h-3 w-3" />,
    },
    {
      dir: 'neg',
      title: 'Изменять вниз (верхний край остаётся на месте)',
      icon: <ArrowDown className="h-3 w-3" />,
    },
  ],
  d: [
    {
      dir: 'neg',
      title: 'Изменять вглубь к стене (фасад остаётся на месте)',
      icon: <ArrowUp className="h-3 w-3" />,
    },
    {
      dir: 'center',
      title: 'Симметрично по глубине (центр на месте)',
      icon: <MoveVertical className="h-3 w-3" />,
    },
    {
      dir: 'pos',
      title: 'Изменять вперёд от стены (задняя стенка на месте)',
      icon: <ArrowDown className="h-3 w-3" />,
    },
  ],
};

export const ResizeDirectionBar: React.FC<ResizeDirectionBarProps> = ({
  axis,
  value,
  onChange,
  compact = false,
}) => {
  const options = AXIS_OPTIONS[axis];
  return (
    <div
      className={`grid grid-cols-3 rounded border border-slate-200 bg-slate-100/90 p-0.5 ${
        compact ? 'mt-0.5' : 'mt-1'
      }`}
      role="group"
      aria-label={
        axis === 'w'
          ? 'Направление изменения ширины'
          : axis === 'h'
            ? 'Направление изменения высоты'
            : 'Направление изменения глубины'
      }
    >
      {options.map((opt) => {
        const active = value === opt.dir;
        return (
          <button
            key={opt.dir}
            type="button"
            tabIndex={-1}
            title={opt.title}
            onClick={() => onChange(opt.dir)}
            className={`flex items-center justify-center rounded-[3px] transition-colors ${
              compact ? 'py-0.5' : 'py-0.5'
            } ${
              active
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-500 hover:bg-white hover:text-slate-800'
            }`}
          >
            {opt.icon}
          </button>
        );
      })}
    </div>
  );
};

export const ResizeDirectionSummary: React.FC<{ dirs: ResizeDirections }> = ({ dirs }) => {
  const wLabel = dirs.w === 'neg' ? '← влево' : dirs.w === 'center' ? '↔ от центра' : 'вправо →';
  const hLabel = dirs.h === 'pos' ? '↑ вверх' : dirs.h === 'center' ? '↕ от центра' : '↓ вниз';
  const dLabel = dirs.d === 'neg' ? 'к стене' : dirs.d === 'center' ? 'от центра' : 'от стены';

  return (
    <div className="mt-1.5 flex items-center justify-between gap-2 rounded bg-slate-100/80 px-2 py-1 text-[10px] text-slate-500">
      <span className="font-medium text-slate-600 shrink-0">Направление:</span>
      <span className="truncate font-mono-num text-slate-700">
        Ш: {wLabel} · В: {hLabel} · Г: {dLabel}
      </span>
    </div>
  );
};
