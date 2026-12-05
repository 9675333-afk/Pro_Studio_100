import React, { useEffect, useState } from 'react';

export interface RadialCommandItem {
  id: string;
  label: string;
  sub?: string;
}

interface RadialPieMenuProps {
  x: number;
  y: number;
  items: RadialCommandItem[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export const RadialPieMenu: React.FC<RadialPieMenuProps> = ({
  x,
  y,
  items,
  activeId,
  onSelect,
  onClose,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (
        e.key === 'Escape' ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'KeyQ' || key === 'q' || key === 'й'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);
  const size = items.length > 9 ? 284 : 236;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rInner = items.length > 9 ? 36 : 34;
  const rOuter = items.length > 9 ? 134 : 108;
  const count = items.length;
  const sliceAngle = (Math.PI * 2) / count;
  const clampedLeft =
    typeof window !== 'undefined'
      ? Math.max(8, Math.min(window.innerWidth - size - 8, x - cx))
      : x - cx;
  const clampedTop =
    typeof window !== 'undefined'
      ? Math.max(8, Math.min(window.innerHeight - size - 8, y - cy))
      : y - cy;

  const describeSector = (idx: number) => {
    const startA = -Math.PI * 0.5 + idx * sliceAngle - sliceAngle * 0.5;
    const endA = startA + sliceAngle;
    const x1 = cx + Math.cos(startA) * rOuter;
    const y1 = cy + Math.sin(startA) * rOuter;
    const x2 = cx + Math.cos(endA) * rOuter;
    const y2 = cy + Math.sin(endA) * rOuter;
    const x3 = cx + Math.cos(endA) * rInner;
    const y3 = cy + Math.sin(endA) * rInner;
    const x4 = cx + Math.cos(startA) * rInner;
    const y4 = cy + Math.sin(startA) * rInner;
    const largeArc = sliceAngle > Math.PI ? 1 : 0;
    return [
      `M ${x1} ${y1}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2} ${y2}`,
      `L ${x3} ${y3}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4} ${y4}`,
      'Z',
    ].join(' ');
  };

  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="absolute drop-shadow-2xl"
        style={{
          left: clampedLeft,
          top: clampedTop,
          width: size,
          height: size,
        }}
      >
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full select-none">
          <circle cx={cx} cy={cy} r={rOuter + 2} fill="rgba(15, 23, 42, 0.08)" />
          {items.map((item, idx) => {
            const midA = -Math.PI * 0.5 + idx * sliceAngle;
            const rLabel = (rInner + rOuter) * (items.length > 9 ? 0.545 : 0.52);
            const lx = cx + Math.cos(midA) * rLabel;
            const ly = cy + Math.sin(midA) * rLabel;
            const isActive = item.id === activeId;
            const isHovered = hoverIdx === idx;
            return (
              <g
                key={item.id}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(item.id);
                }}
              >
                <path
                  d={describeSector(idx)}
                  fill={isHovered ? '#2563eb' : isActive ? '#dbeafe' : '#ffffff'}
                  stroke="#cbd5e1"
                  strokeWidth={1.2}
                />
                <text
                  x={lx}
                  y={ly + (item.sub ? -1.5 : 3)}
                  textAnchor="middle"
                  fontSize={items.length > 9 ? 9.5 : 10.5}
                  fontWeight={700}
                  fill={isHovered ? '#ffffff' : isActive ? '#1d4ed8' : '#0f172a'}
                >
                  {item.label}
                </text>
                {item.sub && (
                  <text
                    x={lx}
                    y={ly + 8.5}
                    textAnchor="middle"
                    fontSize={items.length > 9 ? 7.8 : 8.5}
                    fill={isHovered ? '#dbeafe' : '#64748b'}
                  >
                    {item.sub}
                  </text>
                )}
              </g>
            );
          })}

          {/* Center hub: Выбор / Отмена */}
          <g
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onSelect('select');
            }}
          >
            <circle
              cx={cx}
              cy={cy}
              r={rInner - 3}
              fill={activeId === 'select' ? '#0f172a' : '#f8fafc'}
              stroke="#94a3b8"
              strokeWidth={1.5}
            />
            <text
              x={cx}
              y={cy + 3.5}
              textAnchor="middle"
              fontSize={10}
              fontWeight={700}
              fill={activeId === 'select' ? '#ffffff' : '#0f172a'}
            >
              Выбор
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
};
