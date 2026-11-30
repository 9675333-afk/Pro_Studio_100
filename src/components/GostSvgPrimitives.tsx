import React from 'react';
import { DrawingCallout, DrawingConfig, DrawingDimension } from '../types/furniture';

/**
 * Draws a closed sharp GOST 2.307-2011 arrowhead pointing from tip along unit direction (ux, uy).
 * Default arrow tip is at (x, y), tail extends backwards along (-ux, -uy).
 */
export const GostArrowHead: React.FC<{
  x: number;
  y: number;
  ux: number;
  uy: number;
  color?: string;
  len?: number;
  halfW?: number;
}> = ({ x, y, ux, uy, color = '#1d4ed8', len = 2.8, halfW = 0.55 }) => {
  const px = -uy;
  const py = ux;
  const bx = x - ux * len;
  const by = y - uy * len;
  return (
    <polygon
      points={`${x},${y} ${bx + px * halfW},${by + py * halfW} ${bx - px * halfW},${by - py * halfW}`}
      fill={color}
    />
  );
};

/**
 * Renders a single GOST linear dimension with extension lines protruding 1.8mm past the dim line,
 * sharp closed arrowheads, and centered dimension text placed above horizontal / left of vertical lines.
 */
export const GostLinearDimSvg: React.FC<{
  dimKey?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  text: string;
  offsetMm?: number;
  color?: string;
  axisLock?: 'auto' | 'h' | 'v';
  onDelete?: () => void;
}> = ({
  dimKey,
  x1,
  y1,
  x2,
  y2,
  text,
  offsetMm = 0,
  color = '#1d4ed8',
  axisLock = 'auto',
  onDelete,
}) => {
  let tx1 = x1;
  let ty1 = y1;
  let tx2 = x2;
  let ty2 = y2;

  if (axisLock === 'h') {
    const baseY = (y1 + y2) * 0.5 + offsetMm;
    ty1 = baseY;
    ty2 = baseY;
  } else if (axisLock === 'v') {
    const baseX = (x1 + x2) * 0.5 + offsetMm;
    tx1 = baseX;
    tx2 = baseX;
  }

  const dx = tx2 - tx1;
  const dy = ty2 - ty1;
  const len = Math.hypot(dx, dy);
  if (len < 1.0) return null;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const off = axisLock === 'auto' ? offsetMm : 0;
  const ax1 = tx1 + nx * off;
  const ay1 = ty1 + ny * off;
  const ax2 = tx2 + nx * off;
  const ay2 = ty2 + ny * off;

  const extDir1X = ax1 - x1;
  const extDir1Y = ay1 - y1;
  const extLen1 = Math.hypot(extDir1X, extDir1Y);
  const extDir2X = ax2 - x2;
  const extDir2Y = ay2 - y2;
  const extLen2 = Math.hypot(extDir2X, extDir2Y);

  const protrude = 1.8;
  const ex1 = extLen1 > 0.2 ? ax1 + (extDir1X / extLen1) * protrude : ax1;
  const ey1 = extLen1 > 0.2 ? ay1 + (extDir1Y / extLen1) * protrude : ay1;
  const ex2 = extLen2 > 0.2 ? ax2 + (extDir2X / extLen2) * protrude : ax2;
  const ey2 = extLen2 > 0.2 ? ay2 + (extDir2Y / extLen2) * protrude : ay2;

  // Text angle strictly follows GOST 2.307-2011: readable from bottom or right
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg > 90) deg -= 180;
  if (deg <= -90) deg += 180;

  const mx = (ax1 + ax2) * 0.5;
  const my = (ay1 + ay2) * 0.5;
  const rad = (deg * Math.PI) / 180;
  const upX = Math.sin(rad);
  const upY = -Math.cos(rad);
  const outsideText = len < 8;
  const textPosX = outsideText ? ax2 + ux * 4.5 + upX * 1.1 : mx + upX * 1.1;
  const textPosY = outsideText ? ay2 + uy * 4.5 + upY * 1.1 : my + upY * 1.1;

  return (
    <g key={dimKey} className={onDelete ? 'cursor-pointer group' : undefined} onDoubleClick={onDelete}>
      {extLen1 > 0.3 && (
        <line x1={x1} y1={y1} x2={ex1} y2={ey1} stroke={color} strokeWidth={0.2} opacity={0.85} />
      )}
      {extLen2 > 0.3 && (
        <line x1={x2} y1={y2} x2={ex2} y2={ey2} stroke={color} strokeWidth={0.2} opacity={0.85} />
      )}
      <line x1={ax1} y1={ay1} x2={ax2} y2={ay2} stroke={color} strokeWidth={0.26} />
      {outsideText && (
        <line x1={ax2} y1={ay2} x2={ax2 + ux * 7.5} y2={ay2 + uy * 7.5} stroke={color} strokeWidth={0.22} />
      )}
      <GostArrowHead x={ax1} y={ay1} ux={-ux} uy={-uy} color={color} len={2.4} halfW={0.48} />
      <GostArrowHead x={ax2} y={ay2} ux={ux} uy={uy} color={color} len={2.4} halfW={0.48} />
      <g transform={`translate(${textPosX}, ${textPosY}) rotate(${deg})`}>
        <text
          x={0}
          y={0}
          textAnchor="middle"
          fill={color}
          fontSize={2.45}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
          fontStyle="italic"
        >
          {text}
        </text>
      </g>
    </g>
  );
};

/**
 * Renders user-placed GOST dimension of any kind:
 * - linear
 * - chain (цепочка смежных размеров на одной линии)
 * - baseline (от общей базы с общей размерной линией по ГОСТ 2.307-2011)
 * - radial (R...)
 * - diameter (Ø...)
 */
export const GostUserDimensionSvg: React.FC<{
  dim: DrawingDimension;
  paperPerRealMm: number;
  color?: string;
  onDelete?: () => void;
}> = ({ dim, paperPerRealMm, color = '#1d4ed8', onDelete }) => {
  const pts = dim.points;
  if (pts.length < 2) return null;

  const calcRealDistMm = (a: (typeof pts)[number], b: (typeof pts)[number], lock: 'auto' | 'h' | 'v' = 'auto') => {
    if (a.p3 && b.p3 && lock === 'auto') {
      return Math.round(Math.hypot(b.p3.x - a.p3.x, b.p3.y - a.p3.y, b.p3.z - a.p3.z));
    }
    const dxPaper = lock === 'v' ? 0 : b.sx - a.sx;
    const dyPaper = lock === 'h' ? 0 : b.sy - a.sy;
    return Math.round(Math.hypot(dxPaper, dyPaper) / Math.max(0.001, paperPerRealMm));
  };

  if (dim.kind === 'linear') {
    const label = dim.customText || `${calcRealDistMm(pts[0], pts[1], dim.axisLock ?? 'auto')}`;
    return (
      <GostLinearDimSvg
        x1={pts[0].sx}
        y1={pts[0].sy}
        x2={pts[1].sx}
        y2={pts[1].sy}
        text={label}
        offsetMm={dim.offsetMm}
        color={color}
        axisLock={dim.axisLock}
        onDelete={onDelete}
      />
    );
  }

  if (dim.kind === 'chain') {
    // Collinear chain along direction of p0 -> p1 (or locked H/V)
    const p0 = pts[0];
    const pLast = pts[pts.length - 1];
    const lock = dim.axisLock ?? 'auto';
    let ux = 1;
    let uy = 0;
    if (lock === 'h') {
      ux = pLast.sx >= p0.sx ? 1 : -1;
      uy = 0;
    } else if (lock === 'v') {
      ux = 0;
      uy = pLast.sy >= p0.sy ? 1 : -1;
    } else {
      const dx = pLast.sx - p0.sx;
      const dy = pLast.sy - p0.sy;
      const d = Math.hypot(dx, dy) || 1;
      ux = dx / d;
      uy = dy / d;
    }
    const nx = -uy;
    const ny = ux;
    const lineOriginX = p0.sx + nx * dim.offsetMm;
    const lineOriginY = p0.sy + ny * dim.offsetMm;

    const projPts = pts.map((p) => {
      const t = (p.sx - p0.sx) * ux + (p.sy - p0.sy) * uy;
      return {
        orig: p,
        lx: lineOriginX + ux * t,
        ly: lineOriginY + uy * t,
      };
    });

    return (
      <g className={onDelete ? 'cursor-pointer' : undefined} onDoubleClick={onDelete}>
        {projPts.map((pp, i) => {
          const ex = pp.lx - pp.orig.sx;
          const ey = pp.ly - pp.orig.sy;
          const el = Math.hypot(ex, ey);
          const extX = el > 0.2 ? pp.lx + (ex / el) * 1.8 : pp.lx;
          const extY = el > 0.2 ? pp.ly + (ey / el) * 1.8 : pp.ly;
          return (
            <line
              key={`ext-${i}`}
              x1={pp.orig.sx}
              y1={pp.orig.sy}
              x2={extX}
              y2={extY}
              stroke={color}
              strokeWidth={0.2}
              opacity={0.85}
            />
          );
        })}
        {projPts.slice(0, -1).map((a, i) => {
          const b = projPts[i + 1];
          const segDx = b.lx - a.lx;
          const segDy = b.ly - a.ly;
          const segLen = Math.hypot(segDx, segDy);
          if (segLen < 0.8) return null;
          const sux = segDx / segLen;
          const suy = segDy / segLen;
          let deg = (Math.atan2(segDy, segDx) * 180) / Math.PI;
          if (deg > 90) deg -= 180;
          if (deg <= -90) deg += 180;
          const rad = (deg * Math.PI) / 180;
          const mx = (a.lx + b.lx) * 0.5 + Math.sin(rad) * 1.1;
          const my = (a.ly + b.ly) * 0.5 - Math.cos(rad) * 1.1;
          const val = calcRealDistMm(a.orig, b.orig, lock);

          return (
            <g key={`seg-${i}`}>
              <line x1={a.lx} y1={a.ly} x2={b.lx} y2={b.ly} stroke={color} strokeWidth={0.26} />
              <GostArrowHead x={a.lx} y={a.ly} ux={-sux} uy={-suy} color={color} len={2.2} halfW={0.44} />
              <GostArrowHead x={b.lx} y={b.ly} ux={sux} uy={suy} color={color} len={2.2} halfW={0.44} />
              <g transform={`translate(${mx}, ${my}) rotate(${deg})`}>
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  fill={color}
                  fontSize={2.35}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={600}
                  fontStyle="italic"
                >
                  {val}
                </text>
              </g>
            </g>
          );
        })}
      </g>
    );
  }

  if (dim.kind === 'baseline') {
    // GOST 2.307-2011 p.5.45: Common dimension line from origin dot with cumulative labels
    const p0 = pts[0];
    const pLast = pts[pts.length - 1];
    const lock = dim.axisLock ?? 'auto';
    let ux = 1;
    let uy = 0;
    if (lock === 'h') {
      ux = pLast.sx >= p0.sx ? 1 : -1;
      uy = 0;
    } else if (lock === 'v') {
      ux = 0;
      uy = pLast.sy >= p0.sy ? 1 : -1;
    } else {
      const dx = pLast.sx - p0.sx;
      const dy = pLast.sy - p0.sy;
      const d = Math.hypot(dx, dy) || 1;
      ux = dx / d;
      uy = dy / d;
    }
    const nx = -uy;
    const ny = ux;
    const lineOriginX = p0.sx + nx * dim.offsetMm;
    const lineOriginY = p0.sy + ny * dim.offsetMm;

    const projPts = pts.map((p) => {
      const t = (p.sx - p0.sx) * ux + (p.sy - p0.sy) * uy;
      return {
        orig: p,
        t,
        lx: lineOriginX + ux * t,
        ly: lineOriginY + uy * t,
      };
    });

    const first = projPts[0];
    const last = projPts[projPts.length - 1];
    let deg = (Math.atan2(uy, ux) * 180) / Math.PI;
    if (deg > 90) deg -= 180;
    if (deg <= -90) deg += 180;

    return (
      <g className={onDelete ? 'cursor-pointer' : undefined} onDoubleClick={onDelete}>
        {projPts.map((pp, i) => {
          const ex = pp.lx - pp.orig.sx;
          const ey = pp.ly - pp.orig.sy;
          const el = Math.hypot(ex, ey);
          const extX = el > 0.2 ? pp.lx + (ex / el) * 1.8 : pp.lx;
          const extY = el > 0.2 ? pp.ly + (ey / el) * 1.8 : pp.ly;
          return (
            <line
              key={`bext-${i}`}
              x1={pp.orig.sx}
              y1={pp.orig.sy}
              x2={extX}
              y2={extY}
              stroke={color}
              strokeWidth={0.2}
              opacity={0.85}
            />
          );
        })}
        {/* Single continuous common dimension line */}
        <line x1={first.lx} y1={first.ly} x2={last.lx} y2={last.ly} stroke={color} strokeWidth={0.26} />
        {/* Zero origin open circle per GOST */}
        <circle cx={first.lx} cy={first.ly} r={0.85} fill="#ffffff" stroke={color} strokeWidth={0.32} />
        <text
          x={first.lx}
          y={first.ly - 1.5}
          textAnchor="middle"
          fill={color}
          fontSize={2.1}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
        >
          0
        </text>
        {projPts.slice(1).map((pp, i) => {
          const sdx = pp.lx - first.lx;
          const sdy = pp.ly - first.ly;
          const sl = Math.hypot(sdx, sdy) || 1;
          const sux = sdx / sl;
          const suy = sdy / sl;
          const val = calcRealDistMm(first.orig, pp.orig, lock);
          return (
            <g key={`bstep-${i}`}>
              <GostArrowHead x={pp.lx} y={pp.ly} ux={sux} uy={suy} color={color} len={2.3} halfW={0.46} />
              <g transform={`translate(${pp.lx - sux * 2.2}, ${pp.ly - suy * 2.2 - 1.4}) rotate(${deg})`}>
                <text
                  x={0}
                  y={0}
                  textAnchor="end"
                  fill={color}
                  fontSize={2.3}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={600}
                  fontStyle="italic"
                >
                  {val}
                </text>
              </g>
            </g>
          );
        })}
      </g>
    );
  }

  if (dim.kind === 'radial') {
    const center = pts[0];
    const rim = pts[1];
    const dx = rim.sx - center.sx;
    const dy = rim.sy - center.sy;
    const rPaper = Math.hypot(dx, dy);
    if (rPaper < 0.8) return null;
    const ux = dx / rPaper;
    const uy = dy / rPaper;
    const rReal = dim.customText || `R${calcRealDistMm(center, rim, 'auto')}`;
    const extLen = rPaper < 7 ? 7 : 0;
    const tipEndX = rim.sx + ux * extLen;
    const tipEndY = rim.sy + uy * extLen;
    const shelfDir = ux >= 0 ? 1 : -1;
    const shelfEndX = tipEndX + shelfDir * 9;

    return (
      <g className={onDelete ? 'cursor-pointer' : undefined} onDoubleClick={onDelete}>
        <circle cx={center.sx} cy={center.sy} r={0.45} fill={color} />
        <line x1={center.sx} y1={center.sy} x2={tipEndX} y2={tipEndY} stroke={color} strokeWidth={0.25} />
        <line x1={tipEndX} y1={tipEndY} x2={shelfEndX} y2={tipEndY} stroke={color} strokeWidth={0.25} />
        <GostArrowHead x={rim.sx} y={rim.sy} ux={ux} uy={uy} color={color} len={2.4} halfW={0.48} />
        <text
          x={(tipEndX + shelfEndX) * 0.5}
          y={tipEndY - 0.9}
          textAnchor="middle"
          fill={color}
          fontSize={2.4}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
          fontStyle="italic"
        >
          {rReal}
        </text>
      </g>
    );
  }

  // diameter
  const center = pts[0];
  const rim = pts[1];
  const dx = rim.sx - center.sx;
  const dy = rim.sy - center.sy;
  const rPaper = Math.hypot(dx, dy);
  if (rPaper < 0.8) return null;
  const ux = dx / rPaper;
  const uy = dy / rPaper;
  const oppX = center.sx - dx;
  const oppY = center.sy - dy;
  const dReal = dim.customText || `Ø${calcRealDistMm(center, rim, 'auto') * 2}`;
  const shelfDir = ux >= 0 ? 1 : -1;
  const leadX = rim.sx + ux * 5.5;
  const leadY = rim.sy + uy * 5.5;
  const shelfEndX = leadX + shelfDir * 10;

  return (
    <g className={onDelete ? 'cursor-pointer' : undefined} onDoubleClick={onDelete}>
      <circle
        cx={center.sx}
        cy={center.sy}
        r={rPaper}
        fill="none"
        stroke={color}
        strokeWidth={0.18}
        strokeDasharray="1.2 1.0"
        opacity={0.45}
      />
      <line x1={oppX} y1={oppY} x2={leadX} y2={leadY} stroke={color} strokeWidth={0.25} />
      <line x1={leadX} y1={leadY} x2={shelfEndX} y2={leadY} stroke={color} strokeWidth={0.25} />
      <GostArrowHead x={rim.sx} y={rim.sy} ux={ux} uy={uy} color={color} len={2.4} halfW={0.48} />
      <GostArrowHead x={oppX} y={oppY} ux={-ux} uy={-uy} color={color} len={2.4} halfW={0.48} />
      <text
        x={(leadX + shelfEndX) * 0.5}
        y={leadY - 0.9}
        textAnchor="middle"
        fill={color}
        fontSize={2.4}
        fontFamily="JetBrains Mono, monospace"
        fontWeight={600}
        fontStyle="italic"
      >
        {dReal}
      </text>
    </g>
  );
};

/**
 * Renders a GOST / PRO100 Leader Callout (Выноска):
 * - Anchor dot or arrow at panel/element
 * - Leader line to bend point
 * - Horizontal shelf with label (or circle position badge)
 */
export const GostCalloutSvg: React.FC<{
  callout: DrawingCallout;
  color?: string;
  onDelete?: () => void;
}> = ({ callout, color = '#1d4ed8', onDelete }) => {
  const { anchorX, anchorY, shelfX, shelfY, shelfDir, text, isCircleBadge } = callout;

  if (isCircleBadge) {
    const r = 3.2;
    const dx = shelfX - anchorX;
    const dy = shelfY - anchorY;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const lineEndX = shelfX - ux * r;
    const lineEndY = shelfY - uy * r;

    return (
      <g className={onDelete ? 'cursor-pointer' : undefined} onDoubleClick={onDelete}>
        <line x1={anchorX} y1={anchorY} x2={lineEndX} y2={lineEndY} stroke={color} strokeWidth={0.28} />
        <GostArrowHead x={anchorX} y={anchorY} ux={-ux} uy={-uy} color={color} len={2.2} halfW={0.45} />
        <circle cx={shelfX} cy={shelfY} r={r} fill="#ffffff" stroke={color} strokeWidth={0.32} />
        <text
          x={shelfX}
          y={shelfY + 0.95}
          textAnchor="middle"
          fill={color}
          fontSize={2.7}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={700}
          fontStyle="italic"
        >
          {text}
        </text>
      </g>
    );
  }

  const shelfLen = Math.max(10, Math.min(72, text.length * 1.48 + 3));
  const endX = shelfDir === 'right' ? shelfX + shelfLen : shelfX - shelfLen;
  const textX = (shelfX + endX) * 0.5;

  return (
    <g className={onDelete ? 'cursor-pointer' : undefined} onDoubleClick={onDelete}>
      <line x1={anchorX} y1={anchorY} x2={shelfX} y2={shelfY} stroke={color} strokeWidth={0.28} />
      <line x1={shelfX} y1={shelfY} x2={endX} y2={shelfY} stroke={color} strokeWidth={0.28} />
      <circle cx={anchorX} cy={anchorY} r={0.58} fill={color} />
      <text
        x={textX}
        y={shelfY - 0.9}
        textAnchor="middle"
        fill={color}
        fontSize={2.5}
        fontFamily="serif"
        fontStyle="italic"
        fontWeight={600}
      >
        {text}
      </text>
    </g>
  );
};

/**
 * Renders the GOST 2.104-2006 / ESKD Left-Edge Inventory Border + Top-Left Rotated Room Badge
 * matching the uploaded 330 PDF template.
 */
export const GostBorderAndRotatedHeader: React.FC<{
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  roomLabel?: string;
}> = ({ frameX, frameY, frameW, frameH, roomLabel }) => {
  const invX = 8;
  const invW = 12;
  const invTop = frameY + frameH - 145;

  return (
    <g>
      {/* Main Drawing Border */}
      <rect
        x={frameX}
        y={frameY}
        width={frameW}
        height={frameH}
        fill="none"
        stroke="#0f172a"
        strokeWidth={0.65}
      />

      {/* Left Inventory Strip (ГОСТ 2.104 Графы 19-23) */}
      <rect
        x={invX}
        y={invTop}
        width={invW}
        height={145}
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth={0.45}
      />
      <line x1={invX + 5} y1={invTop} x2={invX + 5} y2={invTop + 145} stroke="#0f172a" strokeWidth={0.3} />
      {[
        { y: invTop + 25, label: 'Инв. № подл.' },
        { y: invTop + 60, label: 'Подп. и дата' },
        { y: invTop + 85, label: 'Взам. инв. №' },
        { y: invTop + 110, label: 'Инв. № дубл.' },
      ].map((row, idx) => (
        <g key={idx}>
          <line x1={invX} y1={row.y} x2={invX + invW} y2={row.y} stroke="#0f172a" strokeWidth={0.3} />
          <text
            x={invX + 3.5}
            y={row.y - 12}
            textAnchor="middle"
            fontSize={1.7}
            fill="#1e293b"
            transform={`rotate(-90 ${invX + 3.5} ${row.y - 12})`}
          >
            {row.label}
          </text>
        </g>
      ))}
      <text
        x={invX + 3.5}
        y={invTop + 128}
        textAnchor="middle"
        fontSize={1.7}
        fill="#1e293b"
        transform={`rotate(-90 ${invX + 3.5} ${invTop + 128})`}
      >
        Подп. и дата
      </text>

      {/* Top-Left Rotated Room / Designation Box (like 330 PDF) */}
      {roomLabel && (
        <g>
          <rect
            x={frameX}
            y={frameY}
            width={58}
            height={11}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={0.45}
          />
          <text
            x={frameX + 29}
            y={frameY + 7.2}
            textAnchor="middle"
            fontSize={4.8}
            fontFamily="serif"
            fontStyle="italic"
            fontWeight={600}
            fill="#1e3a8a"
            transform={`rotate(180 ${frameX + 29} ${frameY + 5.6})`}
          >
            {roomLabel}
          </text>
        </g>
      )}
    </g>
  );
};

/**
 * Renders the GOST 2.104-2006 Form 1 Title Block (Штамп) matching pages 1-3 of the 330 PDF.
 */
export const GostForm1StampSvg: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  roomLabel: string;
  orderNumber: string;
  subtitle: string;
  config: DrawingConfig;
  scaleLabel: string;
}> = ({ x, y, w, h, roomLabel, orderNumber, subtitle, config, scaleLabel }) => {
  const leftW = Math.min(62, w * 0.36);
  const rightW = Math.min(48, w * 0.28);
  const midW = w - leftW - rightW;
  const rowH = h / 7;

  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#ffffff" stroke="#0f172a" strokeWidth={0.6} />

      {/* Left 7 rows (Изм / Лист / № докум / Подп / Дата + Разраб / Пров / Н.контр / Утв) */}
      <line x1={x + leftW} y1={y} x2={x + leftW} y2={y + h} stroke="#0f172a" strokeWidth={0.45} />
      {[1, 2, 3, 4, 5, 6].map((r) => (
        <line
          key={`lr-${r}`}
          x1={x}
          y1={y + rowH * r}
          x2={x + leftW}
          y2={y + rowH * r}
          stroke="#0f172a"
          strokeWidth={r === 2 ? 0.45 : 0.25}
        />
      ))}
      {[10, 20, 38, 50].map((cx, idx) => {
        const px = x + Math.min(leftW - 4, (cx / 62) * leftW);
        return (
          <line
            key={`lc-${idx}`}
            x1={px}
            y1={y}
            x2={px}
            y2={y + h}
            stroke="#0f172a"
            strokeWidth={idx === 1 ? 0.4 : 0.25}
          />
        );
      })}

      {/* Column headers at row 2 */}
      <text x={x + 1.5} y={y + rowH * 1.72} fontSize={1.75} fill="#334155">Изм.</text>
      <text x={x + leftW * 0.18} y={y + rowH * 1.72} fontSize={1.75} fill="#334155">Лист</text>
      <text x={x + leftW * 0.36} y={y + rowH * 1.72} fontSize={1.75} fill="#334155">№ докум.</text>
      <text x={x + leftW * 0.65} y={y + rowH * 1.72} fontSize={1.75} fill="#334155">Подп.</text>
      <text x={x + leftW * 0.84} y={y + rowH * 1.72} fontSize={1.75} fill="#334155">Дата</text>

      {[
        { r: 3, label: 'Разраб.', val: config.stamp.author },
        { r: 4, label: 'Пров.', val: config.stamp.checker },
        { r: 6, label: 'Н.контр.', val: config.stamp.normControl },
        { r: 7, label: 'Утв.', val: config.stamp.approver },
      ].map((item) => (
        <g key={item.label}>
          <text x={x + 1.5} y={y + rowH * (item.r - 0.25)} fontSize={1.9} fill="#1e293b">
            {item.label}
          </text>
          <text x={x + leftW * 0.35} y={y + rowH * (item.r - 0.25)} fontSize={2.0} fontStyle="italic" fill="#1e3a8a">
            {item.val}
          </text>
        </g>
      ))}

      {/* Center Section: Room / Designation (top), Order (mid), Subtitle (bottom) */}
      <line x1={x + leftW + midW} y1={y} x2={x + leftW + midW} y2={y + h} stroke="#0f172a" strokeWidth={0.45} />
      <line x1={x + leftW} y1={y + rowH * 2.5} x2={x + w} y2={y + rowH * 2.5} stroke="#0f172a" strokeWidth={0.4} />
      <line x1={x + leftW} y1={y + rowH * 5.2} x2={x + w} y2={y + rowH * 5.2} stroke="#0f172a" strokeWidth={0.35} />

      <text
        x={x + leftW + midW * 0.5}
        y={y + rowH * 1.7}
        textAnchor="middle"
        fontSize={4.4}
        fontFamily="serif"
        fontStyle="italic"
        fontWeight={600}
        fill="#1e3a8a"
      >
        {roomLabel}
      </text>
      <text
        x={x + leftW + midW * 0.5}
        y={y + rowH * 4.25}
        textAnchor="middle"
        fontSize={3.6}
        fontFamily="serif"
        fontStyle="italic"
        fontWeight={600}
        fill="#1e3a8a"
      >
        {orderNumber}
      </text>
      <text
        x={x + leftW + midW * 0.5}
        y={y + rowH * 6.45}
        textAnchor="middle"
        fontSize={2.7}
        fontFamily="serif"
        fontStyle="italic"
        fill="#1e3a8a"
      >
        {subtitle}
      </text>

      {/* Right Box: Лит., Масса, Масштаб, Лист, Листов, Компания */}
      <line x1={x + leftW + midW} y1={y + rowH * 3.5} x2={x + w} y2={y + rowH * 3.5} stroke="#0f172a" strokeWidth={0.25} />
      <line x1={x + leftW + midW + rightW * 0.34} y1={y + rowH * 2.5} x2={x + leftW + midW + rightW * 0.34} y2={y + rowH * 5.2} stroke="#0f172a" strokeWidth={0.25} />
      <line x1={x + leftW + midW + rightW * 0.67} y1={y + rowH * 2.5} x2={x + leftW + midW + rightW * 0.67} y2={y + rowH * 5.2} stroke="#0f172a" strokeWidth={0.25} />

      <text x={x + leftW + midW + 1.5} y={y + rowH * 3.2} fontSize={1.75} fill="#334155">Лит.</text>
      <text x={x + leftW + midW + rightW * 0.36} y={y + rowH * 3.2} fontSize={1.75} fill="#334155">Масса</text>
      <text x={x + leftW + midW + rightW * 0.69} y={y + rowH * 3.2} fontSize={1.75} fill="#334155">Масштаб</text>
      <text
        x={x + leftW + midW + rightW * 0.83}
        y={y + rowH * 4.6}
        textAnchor="middle"
        fontSize={2.0}
        fontFamily="JetBrains Mono, monospace"
        fill="#1e3a8a"
      >
        {scaleLabel}
      </text>

      <text x={x + leftW + midW + 2} y={y + rowH * 4.8} fontSize={1.9} fill="#1e293b">
        Лист {config.stamp.sheetNumber}
      </text>
      <text x={x + leftW + midW + rightW * 0.52} y={y + rowH * 4.8} fontSize={1.9} fill="#1e293b">
        Листов {config.stamp.sheetsTotal}
      </text>
      <text
        x={x + leftW + midW + rightW * 0.5}
        y={y + rowH * 6.45}
        textAnchor="middle"
        fontSize={2.1}
        fontStyle="italic"
        fill="#1e3a8a"
      >
        {config.stamp.company || `Формат ${config.paperFormat}`}
      </text>
    </g>
  );
};

/**
 * Compact Assembly Stamp (Штамп сборочного чертежа как на страницах 5-25 PDF: Кухня.000СБ / корпус N).
 */
export const GostAssemblyStampSvg: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  code: string;
  corpusLabel: string;
  moduleName: string;
  author: string;
}> = ({ x, y, w, h, code, corpusLabel, moduleName, author }) => {
  const rows = [
    h * 0.2,
    h * 0.44,
    h * 0.6,
    h * 0.73,
    h * 0.86,
  ];
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#ffffff" stroke="#0f172a" strokeWidth={0.55} />
      {rows.map((ry, i) => (
        <line key={i} x1={x} y1={y + ry} x2={x + w} y2={y + ry} stroke="#0f172a" strokeWidth={0.3} />
      ))}
      <text x={x + w * 0.5} y={y + h * 0.14} textAnchor="middle" fontSize={3.6} fontStyle="italic" fontWeight={700} fill="#1e293b">
        {code}
      </text>
      <text x={x + w * 0.5} y={y + h * 0.3} textAnchor="middle" fontSize={2.7} fontStyle="italic" fontWeight={600} fill="#334155">
        {corpusLabel}
      </text>
      <text x={x + w * 0.5} y={y + h * 0.4} textAnchor="middle" fontSize={2.0} fill="#475569">
        {moduleName.slice(0, 26)}
      </text>
      <text x={x + w * 0.5} y={y + h * 0.54} textAnchor="middle" fontSize={2.6} fontStyle="italic" fill="#1e293b">
        Сборочный чертёж
      </text>
      <line x1={x + w * 0.72} y1={y + rows[2]} x2={x + w * 0.72} y2={y + rows[4]} stroke="#0f172a" strokeWidth={0.25} />
      <text x={x + 2} y={y + h * 0.685} fontSize={1.85} fill="#334155">Количество в изделии, шт.</text>
      <text x={x + w * 0.86} y={y + h * 0.685} textAnchor="middle" fontSize={2.0} fontFamily="JetBrains Mono, monospace" fill="#0f172a">1</text>
      <text x={x + 2} y={y + h * 0.815} fontSize={1.85} fill="#334155">Изготовить, шт.</text>
      <text x={x + w * 0.86} y={y + h * 0.815} textAnchor="middle" fontSize={2.0} fontFamily="JetBrains Mono, monospace" fill="#0f172a">1</text>
      <line x1={x + w * 0.42} y1={y + rows[4]} x2={x + w * 0.42} y2={y + h} stroke="#0f172a" strokeWidth={0.25} />
      <text x={x + 2} y={y + h * 0.945} fontSize={1.9} fill="#334155">Разработал</text>
      <text x={x + w * 0.71} y={y + h * 0.945} textAnchor="middle" fontSize={2.0} fontStyle="italic" fill="#1e3a8a">
        {author || 'Конструктор'}
      </text>
    </g>
  );
};
