import React from 'react';
import {
  DimEndStyle,
  DrawingCallout,
  DrawingConfig,
  DrawingDimension,
  DrawingLineSettings,
} from '../types/furniture';
import { pxToPaperMm } from '../utils/drawingDefaults';

/**
 * Draws a closed sharp GOST 2.307-2011 arrowhead pointing from tip along unit direction (ux, uy).
 */
export const GostArrowHead: React.FC<{
  x: number;
  y: number;
  ux: number;
  uy: number;
  color?: string;
  len?: number;
  halfW?: number;
}> = ({ x, y, ux, uy, color = '#1d4ed8', len = 2.2, halfW = 0.44 }) => {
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
 * Draws a 45° architectural/GOST dimension tick mark centered at (x, y).
 */
export const GostTickMark: React.FC<{
  x: number;
  y: number;
  ux: number;
  uy: number;
  color?: string;
  len?: number;
  strokeWidthMm?: number;
}> = ({ x, y, ux, uy, color = '#1d4ed8', len = 2.4, strokeWidthMm = 0.34 }) => {
  const tx = (ux + uy) * 0.70710678;
  const ty = (uy - ux) * 0.70710678;
  const half = Math.max(0.95, len * 0.56);
  return (
    <line
      x1={x - tx * half}
      y1={y - ty * half}
      x2={x + tx * half}
      y2={y + ty * half}
      stroke={color}
      strokeWidth={strokeWidthMm}
      strokeLinecap="round"
    />
  );
};

function normalizeGostTextAngleDeg(dy: number, dx: number): number {
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg > 90) deg -= 180;
  if (deg <= -90) deg += 180;
  if (Math.abs(Math.abs(deg) - 90) < 0.05) deg = -90;
  return deg;
}

/**
 * Renders a single GOST linear dimension with extension lines protruding 1.6mm past the dim line,
 * sharp closed arrowheads (or 45° ticks), and bold centered dimension text without white blobs.
 */
export const GostLinearDimSvg: React.FC<{
  dimKey?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  text: string;
  offsetMm?: number;
  extDir?: { ux: number; uy: number };
  color?: string;
  axisLock?: 'auto' | 'h' | 'v';
  thinStrokeMm?: number;
  fontSizeMm?: number;
  fontItalic?: boolean;
  arrowLenMm?: number;
  endStyle?: DimEndStyle;
  textFlip?: boolean;
  selected?: boolean;
  onSelectAndStartDrag?: (e: React.PointerEvent) => void;
  onDelete?: () => void;
}> = ({
  dimKey,
  x1,
  y1,
  x2,
  y2,
  text,
  offsetMm = 0,
  extDir,
  color = '#1d4ed8',
  axisLock = 'auto',
  thinStrokeMm = 0.16,
  fontSizeMm = 2.35,
  fontItalic = true,
  arrowLenMm = 2.2,
  endStyle = 'arrow',
  textFlip = false,
  selected = false,
  onSelectAndStartDrag,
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
  if (len < 0.55) return null;

  const ux = dx / len;
  const uy = dy / len;
  const nx = extDir && axisLock === 'auto' ? extDir.ux : -uy;
  const ny = extDir && axisLock === 'auto' ? extDir.uy : ux;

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

  const protrude = 1.6;
  const ex1 = extLen1 > 0.2 ? ax1 + (extDir1X / extLen1) * protrude : ax1;
  const ey1 = extLen1 > 0.2 ? ay1 + (extDir1Y / extLen1) * protrude : ay1;
  const ex2 = extLen2 > 0.2 ? ax2 + (extDir2X / extLen2) * protrude : ax2;
  const ey2 = extLen2 > 0.2 ? ay2 + (extDir2Y / extLen2) * protrude : ay2;

  const deg = normalizeGostTextAngleDeg(dy, dx);
  const mx = (ax1 + ax2) * 0.5;
  const my = (ay1 + ay2) * 0.5;
  const rad = (deg * Math.PI) / 180;
  const upX = Math.sin(rad);
  const upY = -Math.cos(rad);
  const outsideText = !textFlip && len < 7.5;
  const textSign = textFlip ? -1 : 1;
  const textDist = textFlip ? 1.05 + fontSizeMm * 0.78 : 1.05;
  const textPosX = outsideText
    ? ax2 + ux * 4.2 + upX * textDist
    : mx + upX * textDist * textSign;
  const textPosY = outsideText
    ? ay2 + uy * 4.2 + upY * textDist
    : my + upY * textDist * textSign;
  const renderColor = selected ? '#ea580c' : color;
  const tickStroke = Math.max(0.28, thinStrokeMm * 2.15);
  const compactInwardArrows = textFlip && len < arrowLenMm * 2.4;

  return (
    <g
      key={dimKey}
      className={
        onSelectAndStartDrag
          ? 'cursor-grab active:cursor-grabbing group'
          : onDelete
            ? 'cursor-pointer group'
            : undefined
      }
      onPointerDown={(e) => {
        if (onSelectAndStartDrag && e.button === 0) {
          e.stopPropagation();
          onSelectAndStartDrag(e);
        }
      }}
      onClick={(e) => {
        if (onSelectAndStartDrag) e.stopPropagation();
      }}
      onDoubleClick={onDelete}
    >
      {selected && (
        <line
          x1={ax1}
          y1={ay1}
          x2={ax2}
          y2={ay2}
          stroke="#fb923c"
          strokeWidth={Math.max(1.2, thinStrokeMm * 4)}
          opacity={0.35}
        />
      )}
      {extLen1 > 0.3 && (
        <line x1={x1} y1={y1} x2={ex1} y2={ey1} stroke={renderColor} strokeWidth={thinStrokeMm} opacity={0.85} />
      )}
      {extLen2 > 0.3 && (
        <line x1={x2} y1={y2} x2={ex2} y2={ey2} stroke={renderColor} strokeWidth={thinStrokeMm} opacity={0.85} />
      )}
      <line x1={ax1} y1={ay1} x2={ax2} y2={ay2} stroke={renderColor} strokeWidth={thinStrokeMm * 1.2} />
      {outsideText && (
        <line x1={ax2} y1={ay2} x2={ax2 + ux * 7.0} y2={ay2 + uy * 7.0} stroke={renderColor} strokeWidth={thinStrokeMm} />
      )}
      {endStyle === 'tick' ? (
        <>
          <GostTickMark x={ax1} y={ay1} ux={ux} uy={uy} color={renderColor} len={arrowLenMm} strokeWidthMm={tickStroke} />
          <GostTickMark x={ax2} y={ay2} ux={ux} uy={uy} color={renderColor} len={arrowLenMm} strokeWidthMm={tickStroke} />
        </>
      ) : compactInwardArrows ? (
        <>
          <GostArrowHead x={ax1} y={ay1} ux={ux} uy={uy} color={renderColor} len={Math.min(arrowLenMm, 1.75)} halfW={Math.min(arrowLenMm, 1.75) * 0.21} />
          <GostArrowHead x={ax2} y={ay2} ux={-ux} uy={-uy} color={renderColor} len={Math.min(arrowLenMm, 1.75)} halfW={Math.min(arrowLenMm, 1.75) * 0.21} />
        </>
      ) : (
        <>
          <GostArrowHead x={ax1} y={ay1} ux={-ux} uy={-uy} color={renderColor} len={arrowLenMm} halfW={arrowLenMm * 0.2} />
          <GostArrowHead x={ax2} y={ay2} ux={ux} uy={uy} color={renderColor} len={arrowLenMm} halfW={arrowLenMm * 0.2} />
        </>
      )}
      <g transform={`translate(${textPosX}, ${textPosY}) rotate(${deg})`}>
        <text
          x={0}
          y={0}
          textAnchor="middle"
          fill={renderColor}
          fontSize={fontSizeMm}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={800}
          fontStyle={fontItalic ? 'italic' : 'normal'}
        >
          {text}
        </text>
      </g>
      {(onSelectAndStartDrag || onDelete) && (
        <line
          x1={ax1}
          y1={ay1}
          x2={outsideText ? ax2 + ux * 7.0 : ax2}
          y2={outsideText ? ay2 + uy * 7.0 : ay2}
          stroke="transparent"
          strokeWidth={3.8}
        />
      )}
    </g>
  );
};

/**
 * Renders user-placed GOST dimension of any kind:
 * - linear
 * - reverse (линия разметки задается первой -> последовательные точки вдоль неё)
 * - chain (цепочка смежных размеров на одной линии)
 * - baseline (от общей базы с общей размерной линией по ГОСТ 2.307-2011)
 * - radial (R...)
 * - diameter (Ø...)
 */
export const GostUserDimensionSvg: React.FC<{
  dim: DrawingDimension;
  paperPerRealMm: number;
  lineSettings?: DrawingLineSettings;
  color?: string;
  selected?: boolean;
  onSelectAndStartDrag?: (e: React.PointerEvent) => void;
  onDelete?: () => void;
}> = ({
  dim,
  paperPerRealMm,
  lineSettings,
  color,
  selected = false,
  onSelectAndStartDrag,
  onDelete,
}) => {
  const pts = dim.points;
  if (pts.length < 2) return null;

  const baseColor = color || lineSettings?.dimColor || '#1d4ed8';
  const activeColor = selected ? '#ea580c' : baseColor;
  const thinMm = lineSettings ? pxToPaperMm(lineSettings.thinLinePx) : 0.16;
  const fontMm = lineSettings?.textFontSizeMm ?? 2.35;
  const fontItalic = lineSettings?.textItalic ?? true;
  const arrowLen = lineSettings?.arrowLenMm ?? 2.2;
  const endStyle: DimEndStyle = lineSettings?.dimEndStyle ?? 'arrow';
  const tickStroke = Math.max(0.28, thinMm * 2.15);
  const effScale = dim.paperPerRealMm ?? paperPerRealMm;

  const calcRealDistMm = (
    a: (typeof pts)[number],
    b: (typeof pts)[number],
    lock: 'auto' | 'h' | 'v' = 'auto',
  ) => {
    if (a.p3 && b.p3 && lock === 'auto') {
      return Math.round(Math.hypot(b.p3.x - a.p3.x, b.p3.y - a.p3.y, b.p3.z - a.p3.z));
    }
    const dxPaper = lock === 'v' ? 0 : b.sx - a.sx;
    const dyPaper = lock === 'h' ? 0 : b.sy - a.sy;
    return Math.round(Math.hypot(dxPaper, dyPaper) / Math.max(0.0001, effScale));
  };

  if (dim.kind === 'linear') {
    const label = dim.customText || `${calcRealDistMm(pts[0], pts[1], dim.axisLock ?? 'auto')}`;
    const isFlipped = Boolean(
      dim.textFlip || dim.interiorMeta?.role === 'thickness' || dim.interiorMeta?.role === 'callout',
    );
    return (
      <GostLinearDimSvg
        x1={pts[0].sx}
        y1={pts[0].sy}
        x2={pts[1].sx}
        y2={pts[1].sy}
        text={label}
        offsetMm={dim.offsetMm}
        extDir={dim.extDir}
        color={baseColor}
        axisLock={dim.axisLock}
        thinStrokeMm={thinMm}
        fontSizeMm={fontMm}
        fontItalic={fontItalic}
        arrowLenMm={arrowLen}
        endStyle={endStyle}
        textFlip={isFlipped}
        selected={selected}
        onSelectAndStartDrag={onSelectAndStartDrag}
        onDelete={onDelete}
      />
    );
  }

  const interactiveClass = onSelectAndStartDrag
    ? 'cursor-grab active:cursor-grabbing'
    : onDelete
      ? 'cursor-pointer'
      : undefined;

  const handlePointerDown = (e: React.PointerEvent) => {
    if (onSelectAndStartDrag && e.button === 0) {
      e.stopPropagation();
      onSelectAndStartDrag(e);
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    if (onSelectAndStartDrag) e.stopPropagation();
  };

  if (dim.kind === 'chain' || dim.kind === 'reverse') {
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
    } else if (dim.kind === 'reverse' && dim.extDir) {
      // Reference line is perpendicular to extDir
      ux = -dim.extDir.uy;
      uy = dim.extDir.ux;
      if ((pLast.sx - p0.sx) * ux + (pLast.sy - p0.sy) * uy < 0) {
        ux = -ux;
        uy = -uy;
      }
    } else {
      const dx = pLast.sx - p0.sx;
      const dy = pLast.sy - p0.sy;
      const d = Math.hypot(dx, dy) || 1;
      ux = dx / d;
      uy = dy / d;
    }
    const nx = dim.extDir && lock === 'auto' ? dim.extDir.ux : -uy;
    const ny = dim.extDir && lock === 'auto' ? dim.extDir.uy : ux;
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
      <g
        className={interactiveClass}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onDoubleClick={onDelete}
      >
        {projPts.map((pp, i) => {
          const ex = pp.lx - pp.orig.sx;
          const ey = pp.ly - pp.orig.sy;
          const el = Math.hypot(ex, ey);
          const extX = el > 0.2 ? pp.lx + (ex / el) * 1.6 : pp.lx;
          const extY = el > 0.2 ? pp.ly + (ey / el) * 1.6 : pp.ly;
          return (
            <line
              key={`ext-${i}`}
              x1={pp.orig.sx}
              y1={pp.orig.sy}
              x2={extX}
              y2={extY}
              stroke={activeColor}
              strokeWidth={thinMm}
              opacity={0.85}
            />
          );
        })}
        {projPts.slice(0, -1).map((a, i) => {
          const b = projPts[i + 1];
          const segDx = b.lx - a.lx;
          const segDy = b.ly - a.ly;
          const segLen = Math.hypot(segDx, segDy);
          if (segLen < 0.7) return null;
          const sux = segDx / segLen;
          const suy = segDy / segLen;
          const deg = normalizeGostTextAngleDeg(segDy, segDx);
          const rad = (deg * Math.PI) / 180;
          const mx = (a.lx + b.lx) * 0.5 + Math.sin(rad) * 1.05;
          const my = (a.ly + b.ly) * 0.5 - Math.cos(rad) * 1.05;
          const val = calcRealDistMm(a.orig, b.orig, lock);

          return (
            <g key={`seg-${i}`}>
              {selected && (
                <line
                  x1={a.lx}
                  y1={a.ly}
                  x2={b.lx}
                  y2={b.ly}
                  stroke="#fb923c"
                  strokeWidth={Math.max(1.2, thinMm * 4)}
                  opacity={0.35}
                />
              )}
              <line x1={a.lx} y1={a.ly} x2={b.lx} y2={b.ly} stroke={activeColor} strokeWidth={thinMm * 1.2} />
              {endStyle === 'tick' ? (
                <>
                  <GostTickMark x={a.lx} y={a.ly} ux={sux} uy={suy} color={activeColor} len={arrowLen} strokeWidthMm={tickStroke} />
                  <GostTickMark x={b.lx} y={b.ly} ux={sux} uy={suy} color={activeColor} len={arrowLen} strokeWidthMm={tickStroke} />
                </>
              ) : (
                <>
                  <GostArrowHead x={a.lx} y={a.ly} ux={-sux} uy={-suy} color={activeColor} len={arrowLen} halfW={arrowLen * 0.2} />
                  <GostArrowHead x={b.lx} y={b.ly} ux={sux} uy={suy} color={activeColor} len={arrowLen} halfW={arrowLen * 0.2} />
                </>
              )}
              <g transform={`translate(${mx}, ${my}) rotate(${deg})`}>
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  fill={activeColor}
                  fontSize={fontMm}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={800}
                  fontStyle={fontItalic ? 'italic' : 'normal'}
                >
                  {val}
                </text>
              </g>
              <line x1={a.lx} y1={a.ly} x2={b.lx} y2={b.ly} stroke="transparent" strokeWidth={3.8} />
            </g>
          );
        })}
      </g>
    );
  }

  if (dim.kind === 'baseline') {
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
    const nx = dim.extDir && lock === 'auto' ? dim.extDir.ux : -uy;
    const ny = dim.extDir && lock === 'auto' ? dim.extDir.uy : ux;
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
    const deg = normalizeGostTextAngleDeg(uy, ux);

    return (
      <g
        className={interactiveClass}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onDoubleClick={onDelete}
      >
        {selected && (
          <line
            x1={first.lx}
            y1={first.ly}
            x2={last.lx}
            y2={last.ly}
            stroke="#fb923c"
            strokeWidth={Math.max(1.2, thinMm * 4)}
            opacity={0.35}
          />
        )}
        {projPts.map((pp, i) => {
          const ex = pp.lx - pp.orig.sx;
          const ey = pp.ly - pp.orig.sy;
          const el = Math.hypot(ex, ey);
          const extX = el > 0.2 ? pp.lx + (ex / el) * 1.6 : pp.lx;
          const extY = el > 0.2 ? pp.ly + (ey / el) * 1.6 : pp.ly;
          return (
            <line
              key={`bext-${i}`}
              x1={pp.orig.sx}
              y1={pp.orig.sy}
              x2={extX}
              y2={extY}
              stroke={activeColor}
              strokeWidth={thinMm}
              opacity={0.85}
            />
          );
        })}
        <line x1={first.lx} y1={first.ly} x2={last.lx} y2={last.ly} stroke={activeColor} strokeWidth={thinMm * 1.2} />
        <circle cx={first.lx} cy={first.ly} r={0.75} fill="#ffffff" stroke={activeColor} strokeWidth={thinMm * 1.3} />
        <text
          x={first.lx}
          y={first.ly - 1.4}
          textAnchor="middle"
          fill={activeColor}
          fontSize={fontMm * 0.9}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={800}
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
              {endStyle === 'tick' ? (
                <GostTickMark x={pp.lx} y={pp.ly} ux={sux} uy={suy} color={activeColor} len={arrowLen} strokeWidthMm={tickStroke} />
              ) : (
                <GostArrowHead x={pp.lx} y={pp.ly} ux={sux} uy={suy} color={activeColor} len={arrowLen} halfW={arrowLen * 0.2} />
              )}
              <g transform={`translate(${pp.lx - sux * 2.0}, ${pp.ly - suy * 2.0 - 1.3}) rotate(${deg})`}>
                <text
                  x={0}
                  y={0}
                  textAnchor="end"
                  fill={activeColor}
                  fontSize={fontMm}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={800}
                  fontStyle={fontItalic ? 'italic' : 'normal'}
                >
                  {val}
                </text>
              </g>
            </g>
          );
        })}
        <line x1={first.lx} y1={first.ly} x2={last.lx} y2={last.ly} stroke="transparent" strokeWidth={3.8} />
      </g>
    );
  }

  if (dim.kind === 'radial') {
    const center = pts[0];
    const rim = pts[1];
    const dx = rim.sx - center.sx;
    const dy = rim.sy - center.sy;
    const rPaper = Math.hypot(dx, dy);
    if (rPaper < 0.7) return null;
    const ux = dx / rPaper;
    const uy = dy / rPaper;
    const rReal = dim.customText || `R${calcRealDistMm(center, rim, 'auto')}`;
    const extLen = rPaper < 7 ? 7 : 0;
    const tipEndX = rim.sx + ux * extLen;
    const tipEndY = rim.sy + uy * extLen;
    const shelfDir = ux >= 0 ? 1 : -1;
    const shelfEndX = tipEndX + shelfDir * 9;

    return (
      <g
        className={interactiveClass}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onDoubleClick={onDelete}
      >
        <circle cx={center.sx} cy={center.sy} r={0.42} fill={activeColor} />
        <line x1={center.sx} y1={center.sy} x2={tipEndX} y2={tipEndY} stroke={activeColor} strokeWidth={thinMm * 1.15} />
        <line x1={tipEndX} y1={tipEndY} x2={shelfEndX} y2={tipEndY} stroke={activeColor} strokeWidth={thinMm * 1.15} />
        <GostArrowHead x={rim.sx} y={rim.sy} ux={ux} uy={uy} color={activeColor} len={arrowLen} halfW={arrowLen * 0.2} />
        <text
          x={(tipEndX + shelfEndX) * 0.5}
          y={tipEndY - 0.9}
          textAnchor="middle"
          fill={activeColor}
          fontSize={fontMm}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={800}
          fontStyle={fontItalic ? 'italic' : 'normal'}
        >
          {rReal}
        </text>
        <line x1={center.sx} y1={center.sy} x2={tipEndX} y2={tipEndY} stroke="transparent" strokeWidth={3.8} />
        <line x1={tipEndX} y1={tipEndY} x2={shelfEndX} y2={tipEndY} stroke="transparent" strokeWidth={3.8} />
      </g>
    );
  }

  // diameter
  const center = pts[0];
  const rim = pts[1];
  const dx = rim.sx - center.sx;
  const dy = rim.sy - center.sy;
  const rPaper = Math.hypot(dx, dy);
  if (rPaper < 0.7) return null;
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
    <g
      className={interactiveClass}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onDoubleClick={onDelete}
    >
      <circle
        cx={center.sx}
        cy={center.sy}
        r={rPaper}
        fill="none"
        stroke={activeColor}
        strokeWidth={thinMm}
        strokeDasharray="1.2 1.0"
        opacity={0.45}
      />
      <line x1={oppX} y1={oppY} x2={leadX} y2={leadY} stroke={activeColor} strokeWidth={thinMm * 1.1} />
      <line x1={leadX} y1={leadY} x2={shelfEndX} y2={leadY} stroke={activeColor} strokeWidth={thinMm * 1.1} />
      <GostArrowHead x={rim.sx} y={rim.sy} ux={ux} uy={uy} color={activeColor} len={arrowLen} halfW={arrowLen * 0.2} />
      <GostArrowHead x={oppX} y={oppY} ux={-ux} uy={-uy} color={activeColor} len={arrowLen} halfW={arrowLen * 0.2} />
      <text
        x={(leadX + shelfEndX) * 0.5}
        y={leadY - 0.9}
        textAnchor="middle"
        fill={activeColor}
        fontSize={fontMm}
        fontFamily="JetBrains Mono, monospace"
        fontWeight={800}
        fontStyle={fontItalic ? 'italic' : 'normal'}
      >
        {dReal}
      </text>
      <line x1={oppX} y1={oppY} x2={leadX} y2={leadY} stroke="transparent" strokeWidth={3.8} />
      <line x1={leadX} y1={leadY} x2={shelfEndX} y2={leadY} stroke="transparent" strokeWidth={3.8} />
    </g>
  );
};

/**
 * Renders a planar translucent target square in the detail's face plane
 * (visible = solid translucent fill; occluded/hidden behind panel = translucent dashed lines).
 */
export const PlanarTargetSquareSvg: React.FC<{
  cx: number;
  cy: number;
  axes?: { ux: number; uy: number; vx: number; vy: number };
  halfSize?: number;
  color?: string;
  isOccluded?: boolean;
}> = ({
  cx,
  cy,
  axes = { ux: 1, uy: 0, vx: 0, vy: 1 },
  halfSize = 1.15,
  color = '#1d4ed8',
  isOccluded = false,
}) => {
  const p1x = cx - axes.ux * halfSize - axes.vx * halfSize;
  const p1y = cy - axes.uy * halfSize - axes.vy * halfSize;
  const p2x = cx + axes.ux * halfSize - axes.vx * halfSize;
  const p2y = cy + axes.uy * halfSize - axes.vy * halfSize;
  const p3x = cx + axes.ux * halfSize + axes.vx * halfSize;
  const p3y = cy + axes.uy * halfSize + axes.vy * halfSize;
  const p4x = cx - axes.ux * halfSize + axes.vx * halfSize;
  const p4y = cy - axes.uy * halfSize + axes.vy * halfSize;

  return (
    <polygon
      points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`}
      fill={color}
      fillOpacity={isOccluded ? 0.08 : 0.22}
      stroke={color}
      strokeWidth={0.16}
      strokeOpacity={isOccluded ? 0.48 : 0.88}
      strokeDasharray={isOccluded ? '0.65 0.5' : undefined}
    />
  );
};

/**
 * Renders a GOST / PRO100 Leader Callout (Выноска) with planar translucent target square.
 */
export const GostCalloutSvg: React.FC<{
  callout: DrawingCallout;
  color?: string;
  thinStrokeMm?: number;
  fontSizeMm?: number;
  selected?: boolean;
  onSelectAndStartDragShelf?: (e: React.PointerEvent<SVGGElement>) => void;
  onStartDragAnchor?: (e: React.PointerEvent<SVGGElement>) => void;
  onEdit?: (e: React.MouseEvent<SVGGElement>) => void;
  onDelete?: () => void;
}> = ({
  callout,
  color = '#1d4ed8',
  thinStrokeMm = 0.16,
  fontSizeMm = 2.45,
  selected = false,
  onSelectAndStartDragShelf,
  onStartDragAnchor,
  onEdit,
}) => {
  const { anchorX, anchorY, shelfX, shelfY, shelfDir, text, isCircleBadge, planeAxes, isOccluded } =
    callout;
  const strokeColor = selected ? '#ea580c' : color;
  const interactive = Boolean(onSelectAndStartDragShelf || onStartDragAnchor || onEdit);

  const renderAnchor = () => (
    <g
      className={onStartDragAnchor ? 'cursor-crosshair' : undefined}
      onPointerDown={(e) => {
        if (!onStartDragAnchor || e.button !== 0) return;
        e.stopPropagation();
        onStartDragAnchor(e);
      }}
      onClick={(e) => {
        if (interactive) e.stopPropagation();
      }}
    >
      <PlanarTargetSquareSvg
        cx={anchorX}
        cy={anchorY}
        axes={planeAxes}
        color={strokeColor}
        isOccluded={isOccluded}
      />
      {selected && (
        <circle
          cx={anchorX}
          cy={anchorY}
          r={2.3}
          fill="rgba(234, 88, 12, 0.14)"
          stroke="#ea580c"
          strokeWidth={0.22}
        />
      )}
      {onStartDragAnchor && <circle cx={anchorX} cy={anchorY} r={3.2} fill="transparent" />}
    </g>
  );

  if (isCircleBadge) {
    const r = 3.0;
    const dx = shelfX - anchorX;
    const dy = shelfY - anchorY;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const lineEndX = shelfX - ux * r;
    const lineEndY = shelfY - uy * r;

    return (
      <g>
        <line
          x1={anchorX}
          y1={anchorY}
          x2={lineEndX}
          y2={lineEndY}
          stroke={strokeColor}
          strokeWidth={thinStrokeMm * (selected ? 1.55 : 1.15)}
        />
        {renderAnchor()}
        <g
          className={onSelectAndStartDragShelf ? 'cursor-move' : onEdit ? 'cursor-pointer' : undefined}
          onPointerDown={(e) => {
            if (!onSelectAndStartDragShelf || e.button !== 0) return;
            e.stopPropagation();
            onSelectAndStartDragShelf(e);
          }}
          onDoubleClick={(e) => {
            if (!onEdit) return;
            e.stopPropagation();
            onEdit(e);
          }}
          onClick={(e) => {
            if (interactive) e.stopPropagation();
          }}
        >
          <circle
            cx={shelfX}
            cy={shelfY}
            r={r + (onSelectAndStartDragShelf ? 1.4 : 0)}
            fill="transparent"
          />
          <circle
            cx={shelfX}
            cy={shelfY}
            r={r}
            fill="#ffffff"
            stroke={strokeColor}
            strokeWidth={thinStrokeMm * (selected ? 1.75 : 1.3)}
          />
          <text
            x={shelfX}
            y={shelfY + 0.9}
            textAnchor="middle"
            fill={strokeColor}
            fontSize={fontSizeMm * 1.05}
            fontFamily="JetBrains Mono, monospace"
            fontWeight={700}
            fontStyle="italic"
          >
            {text}
          </text>
        </g>
      </g>
    );
  }

  const shelfLen = Math.max(9, Math.min(72, text.length * (fontSizeMm * 0.58) + 3));
  const endX = shelfDir === 'right' ? shelfX + shelfLen : shelfX - shelfLen;
  const textX = (shelfX + endX) * 0.5;
  const hitMinX = Math.min(shelfX, endX) - 1;

  return (
    <g>
      <line
        x1={anchorX}
        y1={anchorY}
        x2={shelfX}
        y2={shelfY}
        stroke={strokeColor}
        strokeWidth={thinStrokeMm * (selected ? 1.55 : 1.15)}
      />
      {renderAnchor()}
      <g
        className={onSelectAndStartDragShelf ? 'cursor-move' : onEdit ? 'cursor-pointer' : undefined}
        onPointerDown={(e) => {
          if (!onSelectAndStartDragShelf || e.button !== 0) return;
          e.stopPropagation();
          onSelectAndStartDragShelf(e);
        }}
        onDoubleClick={(e) => {
          if (!onEdit) return;
          e.stopPropagation();
          onEdit(e);
        }}
        onClick={(e) => {
          if (interactive) e.stopPropagation();
        }}
      >
        <rect
          x={hitMinX}
          y={shelfY - fontSizeMm - 1.8}
          width={shelfLen + 2}
          height={fontSizeMm + 3.4}
          rx={0.8}
          fill={selected ? 'rgba(234, 88, 12, 0.08)' : 'transparent'}
          stroke={selected ? '#ea580c' : 'none'}
          strokeWidth={selected ? 0.16 : 0}
          strokeDasharray={selected ? '1.1 0.8' : undefined}
        />
        <line
          x1={shelfX}
          y1={shelfY}
          x2={endX}
          y2={shelfY}
          stroke={strokeColor}
          strokeWidth={thinStrokeMm * (selected ? 1.55 : 1.15)}
        />
        <text
          x={textX}
          y={shelfY - 0.85}
          textAnchor="middle"
          fill={strokeColor}
          fontSize={fontSizeMm}
          fontFamily="serif"
          fontStyle="italic"
          fontWeight={600}
        >
          {text}
        </text>
      </g>
    </g>
  );
};

/**
 * Renders a clean minimal drawing border without side inventory clutter.
 */
export const GostBorderAndRotatedHeader: React.FC<{
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  mainStrokeMm?: number;
  roomLabel?: string;
}> = ({ frameX, frameY, frameW, frameH, mainStrokeMm = 0.28, roomLabel }) => {
  const safeLabel = (roomLabel ?? '').trim();
  const maxBoxW = Math.max(44, frameW * 0.54);
  const titleBoxW = safeLabel
    ? Math.min(maxBoxW, Math.max(44, safeLabel.length * 2.25 + 8))
    : 44;
  const titleFontSize = safeLabel
    ? Math.max(2.15, Math.min(3.5, ((titleBoxW - 5) / Math.max(1, safeLabel.length)) * 1.65))
    : 3.5;
  const clipId = `gost-hdr-clip-${Math.round(frameW)}-${Math.round(frameH)}`;

  return (
    <g>
      <rect
        x={frameX}
        y={frameY}
        width={frameW}
        height={frameH}
        fill="none"
        stroke="#0f172a"
        strokeWidth={mainStrokeMm}
      />

      {safeLabel && (
        <g>
          <defs>
            <clipPath id={clipId}>
              <rect x={frameX + 1} y={frameY + 0.3} width={titleBoxW - 2} height={7} />
            </clipPath>
          </defs>
          <rect
            x={frameX}
            y={frameY}
            width={titleBoxW}
            height={7.5}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={mainStrokeMm * 0.85}
          />
          <text
            x={frameX + titleBoxW * 0.5}
            y={frameY + 5.1}
            textAnchor="middle"
            fontSize={titleFontSize}
            fontFamily="serif"
            fontStyle="italic"
            fontWeight={600}
            fill="#1e3a8a"
            clipPath={`url(#${clipId})`}
          >
            {safeLabel}
          </text>
        </g>
      )}
    </g>
  );
};

/**
 * Compact minimal title block (Штамп) with essential fields only:
 * Project/Room, Order, Document subtitle, Author, Checker, Scale, Sheet.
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
  const leftW = Math.min(44, w * 0.31);
  const rightW = Math.min(32, w * 0.23);
  const midW = Math.max(24, w - leftW - rightW);
  const midRowY = y + h * 0.5;
  const mainTitle = `${roomLabel}${orderNumber ? ` · ${orderNumber}` : ''}`;
  const mainTitleFont = Math.max(
    1.95,
    Math.min(3.15, ((midW - 4) / Math.max(1, mainTitle.length)) * 1.65),
  );
  const subTitleFont = Math.max(
    1.75,
    Math.min(2.45, ((midW - 4) / Math.max(1, (subtitle || ' ').length)) * 1.7),
  );
  const leftTextFont = Math.max(1.65, Math.min(2.15, (leftW / 24) * 1.15));
  const stampId = `stamp-clip-${Math.round(x)}-${Math.round(y)}-${Math.round(w)}`;

  return (
    <g>
      <defs>
        <clipPath id={`${stampId}-l`}>
          <rect x={x + 0.8} y={y + 0.4} width={Math.max(8, leftW - 1.6)} height={h - 0.8} />
        </clipPath>
        <clipPath id={`${stampId}-m`}>
          <rect x={x + leftW + 0.8} y={y + 0.4} width={Math.max(8, midW - 1.6)} height={h - 0.8} />
        </clipPath>
        <clipPath id={`${stampId}-r`}>
          <rect
            x={x + leftW + midW + 0.8}
            y={y + 0.4}
            width={Math.max(8, rightW - 1.6)}
            height={h - 0.8}
          />
        </clipPath>
      </defs>
      <rect x={x} y={y} width={w} height={h} fill="#ffffff" stroke="#0f172a" strokeWidth={0.55} />
      <line x1={x + leftW} y1={y} x2={x + leftW} y2={y + h} stroke="#0f172a" strokeWidth={0.4} />
      <line x1={x + leftW + midW} y1={y} x2={x + leftW + midW} y2={y + h} stroke="#0f172a" strokeWidth={0.4} />
      <line x1={x} y1={midRowY} x2={x + w} y2={midRowY} stroke="#0f172a" strokeWidth={0.3} />

      {/* Left: Author & Checker */}
      <text x={x + 1.8} y={y + h * 0.34} fontSize={leftTextFont} fill="#334155" clipPath={`url(#${stampId}-l)`}>
        Разраб.: <tspan fill="#1e3a8a" fontStyle="italic">{config.stamp.author || '—'}</tspan>
      </text>
      <text x={x + 1.8} y={y + h * 0.82} fontSize={leftTextFont} fill="#334155" clipPath={`url(#${stampId}-l)`}>
        Пров.: <tspan fill="#1e3a8a" fontStyle="italic">{config.stamp.checker || '—'}</tspan>
      </text>

      {/* Center: Room / Project + Order & Subtitle */}
      <text
        x={x + leftW + midW * 0.5}
        y={y + h * 0.35}
        textAnchor="middle"
        fontSize={mainTitleFont}
        fontWeight={700}
        fill="#1e3a8a"
        clipPath={`url(#${stampId}-m)`}
      >
        {mainTitle}
      </text>
      <text
        x={x + leftW + midW * 0.5}
        y={y + h * 0.81}
        textAnchor="middle"
        fontSize={subTitleFont}
        fontStyle="italic"
        fill="#0f172a"
        clipPath={`url(#${stampId}-m)`}
      >
        {subtitle}
      </text>

      {/* Right: Scale & Sheet */}
      <text
        x={x + leftW + midW + rightW * 0.5}
        y={y + h * 0.34}
        textAnchor="middle"
        fontSize={2.15}
        fontFamily="JetBrains Mono, monospace"
        fill="#0f172a"
        clipPath={`url(#${stampId}-r)`}
      >
        М {scaleLabel}
      </text>
      <text
        x={x + leftW + midW + rightW * 0.5}
        y={y + h * 0.82}
        textAnchor="middle"
        fontSize={2.15}
        fontFamily="JetBrains Mono, monospace"
        fill="#1e3a8a"
        clipPath={`url(#${stampId}-r)`}
      >
        Л. {config.stamp.sheetNumber}/{config.stamp.sheetsTotal}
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
