import React, { useState } from 'react';
import { Copy, Move, X } from 'lucide-react';
import { MathNumberInput } from './MathNumberInput';

interface MoveDialogProps {
  open: boolean;
  selected: { id: string; name: string } | null;
  canDuplicate?: boolean;
  onMove: (dx: number, dy: number, dz: number, duplicate: boolean) => void;
  onClose: () => void;
}

export const MoveDialog: React.FC<MoveDialogProps> = ({
  open,
  selected,
  canDuplicate = true,
  onMove,
  onClose,
}) => {
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('x');
  const [distance, setDistance] = useState(100);

  if (!open || !selected) return null;

  const trigger = (sign: 1 | -1, duplicate: boolean) => {
    const d = (Number(distance) || 0) * sign;
    onMove(axis === 'x' ? d : 0, axis === 'y' ? d : 0, axis === 'z' ? d : 0, duplicate);
  };

  return (
    <div className="fixed left-80 top-16 z-40 w-80 rounded-lg border border-slate-300 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 rounded-t-lg">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Move className="h-3.5 w-3.5 text-blue-600" />
          <span>Переместить</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-col gap-3 p-3 text-xs">
        <div className="text-[11px] text-slate-500 truncate">
          Элемент: <span className="font-medium text-slate-800">{selected.name}</span>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Направление</span>
          <select
            value={axis}
            onChange={(e) => setAxis(e.target.value as 'x' | 'y' | 'z')}
            className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
          >
            <option value="x">Ось X (слева направо)</option>
            <option value="y">Ось Y (вверх / вниз)</option>
            <option value="z">Ось Z (вперед / назад)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Расстояние (мм)</span>
          <MathNumberInput
            step={10}
            value={distance}
            onCommit={(val) => setDistance(val)}
            advanceOnEnter={false}
            className="rounded border border-slate-300 bg-slate-50 px-2 py-1.5 font-mono-num text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </label>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => trigger(-1, false)}
            className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            Сдвиг −
          </button>
          <button
            type="button"
            onClick={() => trigger(1, false)}
            className="flex-1 rounded bg-blue-600 px-2.5 py-1.5 font-medium text-white hover:bg-blue-700"
          >
            Переместить +
          </button>
        </div>

        {canDuplicate && (
          <button
            type="button"
            onClick={() => trigger(1, true)}
            className="flex items-center justify-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Копировать со сдвигом</span>
          </button>
        )}
      </div>
    </div>
  );
};
