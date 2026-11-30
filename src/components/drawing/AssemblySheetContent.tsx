import React from 'react';
import {
  DrawingConfig,
  RoomConfig,
  SceneModule,
  SectionConfig,
} from '../../types/furniture';
import { getRoomBounds, getRoomPolygon } from '../../utils/roomGeometry';
import { AssemblyPartSpecRow, ModuleAssemblySpec } from '../../utils/partSpecBuilder';
import { GostAssemblyStampSvg, GostLinearDimSvg } from '../GostSvgPrimitives';

export interface PartHitBox {
  id: string;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  partPosition: string;
  partName: string;
  materialName: string;
}

interface AssemblySheetContentProps {
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  room: RoomConfig;
  modules: SceneModule[];
  moduleSpecs: ModuleAssemblySpec[];
  selectedModuleId: string; // '__overview__' or module.id
  config: DrawingConfig;
  resolvedSection: SectionConfig | null;
  customLocalFocus?: { x: number; y: number; z: number } | null;
  onSelectLocalFocus?: (localPt: { x: number; y: number; z: number }) => void;
  hitBoxesRef: React.MutableRefObject<PartHitBox[]>;
  clipIdSuffix?: string;
}

function isoProj(
  p: { x: number; y: number; z: number },
  cx: number,
  cy: number,
  s: number,
) {
  const cos30 = 0.8660254;
  const sin30 = 0.5;
  return {
    sx: cx + (p.x - p.z) * cos30 * s,
    sy: cy + (p.x + p.z) * sin30 * s - p.y * s,
  };
}

function renderWireframeBoxSvg(
  key: string,
  box: { cx: number; cy: number; cz: number; w: number; h: number; d: number },
  cx: number,
  cy: number,
  s: number,
  stroke = '#0f172a',
  fill = '#ffffff',
  fillOpacity = 0.68,
) {
  const hx = box.w * 0.5;
  const hy = box.h * 0.5;
  const hz = box.d * 0.5;
  const pt = (lx: number, ly: number, lz: number) =>
    isoProj({ x: box.cx + lx, y: box.cy + ly, z: box.cz + lz }, cx, cy, s);
  const c0 = pt(-hx, -hy, -hz);
  const c1 = pt(hx, -hy, -hz);
  const c2 = pt(hx, -hy, hz);
  const c3 = pt(-hx, -hy, hz);
  const c4 = pt(-hx, hy, -hz);
  const c5 = pt(hx, hy, -hz);
  const c6 = pt(hx, hy, hz);
  const c7 = pt(-hx, hy, hz);

  return {
    el: (
      <g key={key}>
        {/* Back dashed hidden edges */}
        <line x1={c0.sx} y1={c0.sy} x2={c1.sx} y2={c1.sy} stroke="#64748b" strokeWidth={0.16} strokeDasharray="0.8 0.7" />
        <line x1={c0.sx} y1={c0.sy} x2={c3.sx} y2={c3.sy} stroke="#64748b" strokeWidth={0.16} strokeDasharray="0.8 0.7" />
        <line x1={c0.sx} y1={c0.sy} x2={c4.sx} y2={c4.sy} stroke="#64748b" strokeWidth={0.16} strokeDasharray="0.8 0.7" />
        {/* Top, front, right faces */}
        <polygon
          points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={stroke}
          strokeWidth={0.24}
        />
        <polygon
          points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={stroke}
          strokeWidth={0.26}
        />
        <polygon
          points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
          fill={fill}
          fillOpacity={fillOpacity * 0.9}
          stroke={stroke}
          strokeWidth={0.24}
        />
      </g>
    ),
    center: isoProj({ x: box.cx, y: box.cy, z: box.cz }, cx, cy, s),
    bounds: {
      minX: Math.min(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx),
      maxX: Math.max(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx),
      minY: Math.min(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy),
      maxY: Math.max(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy),
    },
  };
}

export const AssemblySheetContent: React.FC<AssemblySheetContentProps> = ({
  frameX,
  frameY,
  frameW,
  frameH,
  room,
  modules,
  moduleSpecs,
  selectedModuleId,
  config,
  resolvedSection,
  customLocalFocus,
  onSelectLocalFocus,
  hitBoxesRef,
  clipIdSuffix = 'main',
}) => {
  const roomCode = `${(room.name || 'Кухня').trim()}.000СБ`;

  // Overview Sheet: All modules in isometric with numbered circle callouts (PDF page 4)
  if (selectedModuleId === '__overview__' || moduleSpecs.length === 0) {
    const bounds = getRoomBounds(room);
    const poly = getRoomPolygon(room);
    const midX = (bounds.minX + bounds.maxX) * 0.5;
    const midY = room.height * 0.45;
    const midZ = (bounds.minZ + bounds.maxZ) * 0.5;
    const drawW = frameW - 28;
    const drawH = frameH - 36;
    const span = Math.max(bounds.width, bounds.depth, room.height, 1200);
    const s = Math.min(drawW / (span * 1.45), drawH / (span * 1.25));
    const cx = frameX + frameW * 0.5;
    const cy = frameY + frameH * 0.54;

    const proj = (p: { x: number; y: number; z: number }) =>
      isoProj({ x: p.x - midX, y: p.y - midY, z: p.z - midZ }, cx, cy, s);

    return (
      <g>
        {/* Subtle room floor contour */}
        <polygon
          points={poly
            .map((p) => {
              const pt = proj({ x: p.x, y: 0, z: p.z });
              return `${pt.sx},${pt.sy}`;
            })
            .join(' ')}
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth={0.3}
          strokeDasharray="1.8 1.2"
        />

        {/* Modules + Numbered Balloon Callouts (1), (2)... */}
        {moduleSpecs.map((spec) => {
          const m = spec.module;
          if (!m.visible) return null;
          const rad = (m.rotationY * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const hx = m.w * 0.5;
          const hz = m.d * 0.5;
          const corner = (lx: number, ly: number, lz: number) =>
            proj({
              x: m.x + lx * cos + lz * sin,
              y: m.y + ly,
              z: m.z - lx * sin + lz * cos,
            });
          const c0 = corner(-hx, 0, -hz);
          const c1 = corner(hx, 0, -hz);
          const c2 = corner(hx, 0, hz);
          const c3 = corner(-hx, 0, hz);
          const c4 = corner(-hx, m.h, -hz);
          const c5 = corner(hx, m.h, -hz);
          const c6 = corner(hx, m.h, hz);
          const c7 = corner(-hx, m.h, hz);

          const minSx = Math.min(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx);
          const maxSx = Math.max(c0.sx, c1.sx, c2.sx, c3.sx, c4.sx, c5.sx, c6.sx, c7.sx);
          const minSy = Math.min(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy);
          const maxSy = Math.max(c0.sy, c1.sy, c2.sy, c3.sy, c4.sy, c5.sy, c6.sy, c7.sy);

          hitBoxesRef.current.push({
            id: `ov-${m.id}`,
            sx: minSx,
            sy: minSy,
            sw: Math.max(2, maxSx - minSx),
            sh: Math.max(2, maxSy - minSy),
            partPosition: `${spec.moduleIndex}`,
            partName: m.name,
            materialName: spec.facadeRows[0]?.materialName || spec.carcassRows[0]?.materialName || 'ЛДСП 16 мм',
          });

          const anchor = proj({ x: m.x, y: m.y + m.h * 0.52, z: m.z });
          const isUpper = m.y > 900;
          const balloonY = isUpper ? minSy - 10 - (spec.moduleIndex % 2) * 4 : maxSy + 10 + (spec.moduleIndex % 2) * 4;
          const balloonX = anchor.sx + (isUpper ? -2 : 2);
          const dx = anchor.sx - balloonX;
          const dy = anchor.sy - balloonY;
          const dl = Math.hypot(dx, dy) || 1;
          const ux = dx / dl;
          const uy = dy / dl;

          return (
            <g key={`ov-mod-${m.id}`}>
              <polygon
                points={`${c4.sx},${c4.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth={0.28}
              />
              <polygon
                points={`${c3.sx},${c3.sy} ${c2.sx},${c2.sy} ${c6.sx},${c6.sy} ${c7.sx},${c7.sy}`}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth={0.32}
              />
              <polygon
                points={`${c2.sx},${c2.sy} ${c1.sx},${c1.sy} ${c5.sx},${c5.sy} ${c6.sx},${c6.sy}`}
                fill="#f1f5f9"
                stroke="#0f172a"
                strokeWidth={0.28}
              />
              {config.showPositionNumbers && (
                <g>
                  <line
                    x1={balloonX + ux * 3.1}
                    y1={balloonY + uy * 3.1}
                    x2={anchor.sx}
                    y2={anchor.sy}
                    stroke="#1d4ed8"
                    strokeWidth={0.26}
                  />
                  <circle cx={anchor.sx} cy={anchor.sy} r={0.55} fill="#1d4ed8" />
                  <circle
                    cx={balloonX}
                    cy={balloonY}
                    r={3.1}
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth={0.3}
                  />
                  <text
                    x={balloonX}
                    y={balloonY + 0.95}
                    textAnchor="middle"
                    fontSize={2.6}
                    fontFamily="serif"
                    fontStyle="italic"
                    fontWeight={700}
                    fill="#1e3a8a"
                  >
                    {spec.moduleIndex}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        <GostAssemblyStampSvg
          x={frameX + frameW - 56}
          y={frameY + 6}
          w={50}
          h={28}
          code={roomCode}
          corpusLabel="Общая схема"
          moduleName={`Всего модулей: ${modules.length}`}
          author={config.stamp.author}
        />
      </g>
    );
  }

  // Per-Module Assembly Sheet (PDF Pages 5-25)
  const spec = moduleSpecs.find((s) => s.module.id === selectedModuleId) ?? moduleSpecs[0];
  const mod = spec.module;
  const localMidY = mod.h * 0.5;
  const hasFacades = spec.facadeRows.length > 0;
  const showDetail =
    config.showSectionDetail || (resolvedSection?.enabled && resolvedSection.mode === 'local');

  // Allocate top visual zones neatly inside frame
  const topZoneH = Math.min(88, frameH * 0.44);
  const stampW = 48;
  const stampH = 26;
  const stampX = frameX + frameW - stampW - 4;
  const stampY = frameY + 5;

  const spanMod = Math.max(mod.w, mod.h, mod.d, 350);
  const modScale = Math.min(34 / (spanMod * 0.85), (topZoneH - 18) / (spanMod * 1.12));
  const carcassCx = frameX + 42;
  const carcassCy = frameY + topZoneH * 0.53;
  const facadeCx = frameX + (showDetail ? 104 : 114);
  const facadeCy = carcassCy;

  // Compute callout label offsets around carcass or facade wireframe
  const buildCalloutLabels = (
    rows: AssemblyPartSpecRow[],
    cx: number,
    cy: number,
    s: number,
    hitPrefix: string,
  ) => {
    const items = rows.map((r) => {
      const firstBox = r.localBoxes[0];
      const anchor = firstBox
        ? isoProj(
            { x: firstBox.cx, y: firstBox.cy - localMidY, z: firstBox.cz },
            cx,
            cy,
            s,
          )
        : { sx: cx, sy: cy };

      // Collect hitBoxes for every box of this row
      r.localBoxes.forEach((b, bi) => {
        const res = renderWireframeBoxSvg(
          'tmp',
          { ...b, cy: b.cy - localMidY },
          cx,
          cy,
          s,
        );
        hitBoxesRef.current.push({
          id: `${hitPrefix}-${r.position}-${bi}`,
          sx: res.bounds.minX,
          sy: res.bounds.minY,
          sw: Math.max(2.5, res.bounds.maxX - res.bounds.minX),
          sh: Math.max(2.5, res.bounds.maxY - res.bounds.minY),
          partPosition: `${r.position}`,
          partName: r.partName,
          materialName: r.materialName,
        });
      });

      return { row: r, anchor };
    });

    // Distribute callout shelves neatly left / right / top / bottom around center
    return items.map((item, idx) => {
      const dx = item.anchor.sx - cx;
      const dy = item.anchor.sy - cy;
      const angle = Math.atan2(dy, dx);
      const dist = 23 + (idx % 2) * 3.5;
      const labelX = cx + Math.cos(angle) * dist + (dx >= 0 ? 4 : -4);
      const labelY = cy + Math.sin(angle) * dist + (idx % 3 === 0 ? -2 : 2);
      const shelfDir = labelX >= cx ? 1 : -1;
      return {
        row: item.row,
        anchor: item.anchor,
        elbowX: labelX,
        elbowY: labelY,
        shelfEndX: labelX + shelfDir * 6.5,
      };
    });
  };

  const carcassCallouts = buildCalloutLabels(spec.carcassRows, carcassCx, carcassCy, modScale, 'carc');
  const facadeCallouts = hasFacades
    ? buildCalloutLabels(spec.facadeRows, facadeCx, facadeCy, modScale, 'fac')
    : [];

  // Determine Local Cutaway Focus in Module-Local coordinates
  const focusLocal = (() => {
    if (customLocalFocus) return customLocalFocus;
    if (resolvedSection?.enabled && resolvedSection.mode === 'local') {
      const dx = resolvedSection.localCenter.x - mod.x;
      const dy = resolvedSection.localCenter.y - mod.y;
      const dz = resolvedSection.localCenter.z - mod.z;
      const rad = (-mod.rotationY * Math.PI) / 180;
      const lx = dx * Math.cos(rad) + dz * Math.sin(rad);
      const lz = -dx * Math.sin(rad) + dz * Math.cos(rad);
      const rCut = resolvedSection.localDiameterMm * 0.5;
      if (
        Math.abs(lx) <= mod.w * 0.5 + rCut &&
        dy >= -rCut &&
        dy <= mod.h + rCut &&
        Math.abs(lz) <= mod.d * 0.5 + rCut
      ) {
        return {
          x: Math.max(-mod.w * 0.5, Math.min(mod.w * 0.5, lx)),
          y: Math.max(0, Math.min(mod.h, dy)),
          z: Math.max(-mod.d * 0.5, Math.min(mod.d * 0.5, lz)),
        };
      }
    }
    // Representative structural joint (left upright + bottom / shelf corner)
    return {
      x: -mod.w * 0.5 + 16,
      y: mod.hasPlinth ? 116 : 24,
      z: mod.d * 0.15,
    };
  })();

  const detailDiameterMm = resolvedSection?.enabled
    ? Math.max(120, Math.min(480, resolvedSection.localDiameterMm * 0.45))
    : 220;
  const detailPaperR = Math.min(24, (topZoneH - 14) * 0.44);
  const detailCenterX = stampX - detailPaperR - 14;
  const detailCenterY = frameY + topZoneH * 0.5;
  const detailScale = (() => {
    if (config.detailScaleMode === '2:1') return 0.35;
    if (config.detailScaleMode === '5:1') return 0.55;
    if (config.detailScaleMode === '10:1') return 0.8;
    return (detailPaperR * 1.72) / Math.max(90, detailDiameterMm);
  })();
  const detailScaleLabel =
    config.detailScaleMode !== 'auto'
      ? `М ${config.detailScaleMode}`
      : detailScale >= 0.45
        ? 'М 5:1'
        : 'М 2:1';

  const focusOnCarcass = isoProj(
    { x: focusLocal.x, y: focusLocal.y - localMidY, z: focusLocal.z },
    carcassCx,
    carcassCy,
    modScale,
  );
  const focusCircleR = Math.max(4.5, Math.min(11, (detailDiameterMm * 0.5) * modScale));
  const detailClipId = `detail-clip-${mod.id}-${clipIdSuffix}`;

  // Tables Layout in lower half of sheet
  const tableStartY = frameY + topZoneH + 4;
  const tableW = frameW - 8;
  const tableX = frameX + 4;

  // Helper to render GOST table inside SVG (matches PDF pages 5-25 cleanly)
  const renderPartSpecTable = (
    title: string,
    rows: AssemblyPartSpecRow[],
    startY: number,
  ): { el: React.ReactNode; endY: number } => {
    if (rows.length === 0) return { el: null, endY: startY };
    const cols = [
      { label: 'Поз.', w: 11, align: 'center' as const },
      { label: 'Наименование детали', w: 42, align: 'left' as const },
      { label: 'Кол-во', w: 12, align: 'center' as const },
      { label: 'Длина', w: 15, align: 'center' as const },
      { label: 'Ширина', w: 15, align: 'center' as const },
      { label: '[L1]', w: 12, align: 'center' as const },
      { label: '[L2]', w: 12, align: 'center' as const },
      { label: '[W1]', w: 12, align: 'center' as const },
      { label: '[W2]', w: 12, align: 'center' as const },
      { label: 'Наименование материала', w: tableW - 173, align: 'left' as const },
      { label: 'Паз / Примеч.', w: 30, align: 'left' as const },
    ];

    const colOffsets: number[] = [];
    let accX = tableX;
    cols.forEach((c) => {
      colOffsets.push(accX);
      accX += c.w;
    });

    const titleH = 5;
    const headH = 5.5;
    const rowH = 4.6;
    const totalH = headH + rows.length * rowH;

    return {
      endY: startY + titleH + totalH + 3.5,
      el: (
        <g key={`tbl-${title}-${startY}`}>
          <text
            x={tableX + tableW * 0.5}
            y={startY + 3.4}
            textAnchor="middle"
            fontSize={2.8}
            fontFamily="serif"
            fontStyle="italic"
            fontWeight={600}
            fill="#1e3a8a"
          >
            {title}
          </text>
          <rect
            x={tableX}
            y={startY + titleH}
            width={tableW}
            height={totalH}
            fill="#ffffff"
            stroke="#1e3a8a"
            strokeWidth={0.32}
          />
          {/* Header Row */}
          <line
            x1={tableX}
            y1={startY + titleH + headH}
            x2={tableX + tableW}
            y2={startY + titleH + headH}
            stroke="#1e3a8a"
            strokeWidth={0.28}
          />
          {cols.map((c, ci) => (
            <g key={`col-${ci}`}>
              {ci > 0 && (
                <line
                  x1={colOffsets[ci]}
                  y1={startY + titleH}
                  x2={colOffsets[ci]}
                  y2={startY + titleH + totalH}
                  stroke="#1e3a8a"
                  strokeWidth={0.2}
                />
              )}
              <text
                x={colOffsets[ci] + c.w * 0.5}
                y={startY + titleH + 3.8}
                textAnchor="middle"
                fontSize={2.0}
                fontFamily="serif"
                fontStyle="italic"
                fill="#1e3a8a"
              >
                {c.label}
              </text>
            </g>
          ))}

          {/* Data Rows */}
          {rows.map((r, ri) => {
            const ry = startY + titleH + headH + ri * rowH;
            const cells = [
              `${r.position}`,
              r.partName,
              `${r.quantity}`,
              `${r.lengthMm}`,
              `${r.widthMm}`,
              r.edgeL1,
              r.edgeL2,
              r.edgeW1,
              r.edgeW2,
              r.materialName,
              r.grooveOrNote,
            ];
            return (
              <g key={`r-${r.position}-${ri}`}>
                {ri > 0 && (
                  <line
                    x1={tableX}
                    y1={ry}
                    x2={tableX + tableW}
                    y2={ry}
                    stroke="#1e3a8a"
                    strokeWidth={0.18}
                    opacity={0.7}
                  />
                )}
                {cells.map((val, ci) => {
                  const col = cols[ci];
                  const tx =
                    col.align === 'center'
                      ? colOffsets[ci] + col.w * 0.5
                      : colOffsets[ci] + 1.4;
                  const maxChars = Math.max(4, Math.floor(col.w / 1.35));
                  const clipped = val.length > maxChars ? `${val.slice(0, maxChars - 1)}…` : val;
                  return (
                    <text
                      key={`c-${ci}`}
                      x={tx}
                      y={ry + 3.3}
                      textAnchor={col.align === 'center' ? 'middle' : 'start'}
                      fontSize={2.05}
                      fontFamily={ci >= 2 && ci <= 4 ? 'JetBrains Mono, monospace' : 'serif'}
                      fontStyle={ci >= 2 && ci <= 4 ? 'normal' : 'italic'}
                      fill="#1e3a8a"
                    >
                      {clipped}
                    </text>
                  );
                })}
              </g>
            );
          })}
        </g>
      ),
    };
  };

  let curTableY = tableStartY;
  const carcassTable = renderPartSpecTable('Спецификация на панели (Корпус)', spec.carcassRows, curTableY);
  curTableY = carcassTable.endY;

  const frontAndTopRows = [...spec.facadeRows, ...spec.countertopRows];
  const facadeTable = renderPartSpecTable('Спецификация на панели (Фасады / Столешница)', frontAndTopRows, curTableY);
  curTableY = facadeTable.endY;

  const hwRows = spec.hardwareRows;
  const hwTable = (() => {
    if (hwRows.length === 0 || curTableY + 14 > frameY + frameH) return null;
    const hwW = Math.min(tableW, 185);
    const colPos = 12;
    const colCode = 20;
    const colQty = 14;
    const colNote = 42;
    const colName = hwW - colPos - colCode - colQty - colNote;
    const rowH = 4.5;
    const headH = 5;
    const totalH = headH + hwRows.length * rowH;

    return (
      <g>
        <text
          x={tableX + hwW * 0.5}
          y={curTableY + 3.2}
          textAnchor="middle"
          fontSize={2.7}
          fontFamily="serif"
          fontStyle="italic"
          fontWeight={600}
          fill="#1e3a8a"
        >
          Спецификация на фурнитуру и покупные изделия
        </text>
        <rect
          x={tableX}
          y={curTableY + 4.5}
          width={hwW}
          height={totalH}
          fill="#ffffff"
          stroke="#1e3a8a"
          strokeWidth={0.3}
        />
        <line
          x1={tableX}
          y1={curTableY + 4.5 + headH}
          x2={tableX + hwW}
          y2={curTableY + 4.5 + headH}
          stroke="#1e3a8a"
          strokeWidth={0.25}
        />
        <text x={tableX + colPos * 0.5} y={curTableY + 8} textAnchor="middle" fontSize={1.95} fontStyle="italic" fill="#1e3a8a">Поз.</text>
        <text x={tableX + colPos + colCode * 0.5} y={curTableY + 8} textAnchor="middle" fontSize={1.95} fontStyle="italic" fill="#1e3a8a">Обозн.</text>
        <text x={tableX + colPos + colCode + 1.5} y={curTableY + 8} fontSize={1.95} fontStyle="italic" fill="#1e3a8a">Наименование</text>
        <text x={tableX + colPos + colCode + colName + colQty * 0.5} y={curTableY + 8} textAnchor="middle" fontSize={1.95} fontStyle="italic" fill="#1e3a8a">Кол-во</text>
        <text x={tableX + colPos + colCode + colName + colQty + 1.5} y={curTableY + 8} fontSize={1.95} fontStyle="italic" fill="#1e3a8a">Примечание</text>
        {hwRows.map((hw, hi) => {
          const ry = curTableY + 4.5 + headH + hi * rowH;
          if (ry + rowH > frameY + frameH - 1) return null;
          return (
            <g key={`hw-${hi}`}>
              {hi > 0 && (
                <line x1={tableX} y1={ry} x2={tableX + hwW} y2={ry} stroke="#1e3a8a" strokeWidth={0.18} opacity={0.6} />
              )}
              <text x={tableX + colPos + colCode + 1.5} y={ry + 3.2} fontSize={2.0} fontStyle="italic" fill="#1e3a8a">
                {hw.name.slice(0, 62)}
              </text>
              <text
                x={tableX + colPos + colCode + colName + colQty * 0.5}
                y={ry + 3.2}
                textAnchor="middle"
                fontSize={2.05}
                fontFamily="JetBrains Mono, monospace"
                fill="#1e3a8a"
              >
                {hw.quantity}
              </text>
              <text x={tableX + colPos + colCode + colName + colQty + 1.5} y={ry + 3.2} fontSize={1.9} fontStyle="italic" fill="#475569">
                {hw.note.slice(0, 26)}
              </text>
            </g>
          );
        })}
      </g>
    );
  })();

  const allLocalBoxes = [
    ...spec.carcassRows.flatMap((r) => r.localBoxes.map((b) => ({ ...b, partName: r.partName }))),
    ...spec.facadeRows.flatMap((r) => r.localBoxes.map((b) => ({ ...b, partName: r.partName }))),
    ...spec.countertopRows.flatMap((r) => r.localBoxes.map((b) => ({ ...b, partName: r.partName }))),
  ];

  return (
    <g>
      <defs>
        <clipPath id={detailClipId}>
          <circle cx={detailCenterX} cy={detailCenterY} r={detailPaperR} />
        </clipPath>
      </defs>

      {/* Module Header Caption */}
      <text x={frameX + 5} y={frameY + 5.5} fontSize={2.5} fontWeight={700} fill="#0f172a">
        Корпус {spec.moduleIndex}: {mod.name} ({mod.w}×{mod.h}×{mod.d} мм)
      </text>

      {/* Carcass Isometric Wireframe (click sets inspection node) */}
      <g
        className={showDetail && onSelectLocalFocus ? 'cursor-crosshair' : undefined}
        onClick={(e) => {
          if (!showDetail || !onSelectLocalFocus) return;
          e.stopPropagation();
          onSelectLocalFocus({
            x: ((e.clientX % 2 === 0 ? -1 : 1) * mod.w) * 0.25,
            y: mod.h * 0.5,
            z: 0,
          });
        }}
      >
        {spec.carcassRows.map((row) =>
          row.localBoxes.map((box, bi) =>
            renderWireframeBoxSvg(
              `carc-box-${row.position}-${bi}`,
              { ...box, cy: box.cy - localMidY },
              carcassCx,
              carcassCy,
              modScale,
              '#0f172a',
              '#ffffff',
              0.55,
            ).el,
          ),
        )}
        {config.showPositionNumbers &&
          carcassCallouts.map((c) => (
            <g key={`c-call-${c.row.position}`}>
              <line x1={c.anchor.sx} y1={c.anchor.sy} x2={c.elbowX} y2={c.elbowY} stroke="#1d4ed8" strokeWidth={0.25} />
              <line x1={c.elbowX} y1={c.elbowY} x2={c.shelfEndX} y2={c.elbowY} stroke="#1d4ed8" strokeWidth={0.25} />
              <circle cx={c.anchor.sx} cy={c.anchor.sy} r={0.5} fill="#1d4ed8" />
              <text
                x={(c.elbowX + c.shelfEndX) * 0.5}
                y={c.elbowY - 0.75}
                textAnchor="middle"
                fontSize={2.6}
                fontFamily="serif"
                fontStyle="italic"
                fontWeight={700}
                fill="#1d4ed8"
              >
                {c.row.position}
              </text>
            </g>
          ))}
      </g>

      {/* Separated Facades / Drawers Isometric */}
      {hasFacades && (
        <g>
          {spec.facadeRows.map((row) =>
            row.localBoxes.map((box, bi) =>
              renderWireframeBoxSvg(
                `fac-box-${row.position}-${bi}`,
                { ...box, cy: box.cy - localMidY },
                facadeCx,
                facadeCy,
                modScale,
                '#0f172a',
                '#f8fafc',
                0.78,
              ).el,
            ),
          )}
          {config.showPositionNumbers &&
            facadeCallouts.map((c) => (
              <g key={`f-call-${c.row.position}`}>
                <line x1={c.anchor.sx} y1={c.anchor.sy} x2={c.elbowX} y2={c.elbowY} stroke="#1d4ed8" strokeWidth={0.25} />
                <line x1={c.elbowX} y1={c.elbowY} x2={c.shelfEndX} y2={c.elbowY} stroke="#1d4ed8" strokeWidth={0.25} />
                <circle cx={c.anchor.sx} cy={c.anchor.sy} r={0.5} fill="#1d4ed8" />
                <text
                  x={(c.elbowX + c.shelfEndX) * 0.5}
                  y={c.elbowY - 0.75}
                  textAnchor="middle"
                  fontSize={2.6}
                  fontFamily="serif"
                  fontStyle="italic"
                  fontWeight={700}
                  fill="#1d4ed8"
                >
                  {c.row.position}
                </text>
              </g>
            ))}
        </g>
      )}

      {/* Magnified Local Cutaway Detail View ("Выносной элемент А, М 2:1 / 5:1") */}
      {showDetail && (
        <g>
          {/* Dotted circle А on module Carcass */}
          <circle
            cx={focusOnCarcass.sx}
            cy={focusOnCarcass.sy}
            r={focusCircleR}
            fill="rgba(2, 132, 199, 0.06)"
            stroke="#0284c7"
            strokeWidth={0.38}
            strokeDasharray="1.4 0.9"
          />
          <text
            x={focusOnCarcass.sx + focusCircleR + 1}
            y={focusOnCarcass.sy - focusCircleR * 0.5}
            fontSize={2.6}
            fontWeight={700}
            fill="#0284c7"
          >
            А
          </text>

          {/* Leader line to magnified inset */}
          <line
            x1={focusOnCarcass.sx + focusCircleR}
            y1={focusOnCarcass.sy}
            x2={detailCenterX - detailPaperR}
            y2={detailCenterY}
            stroke="#0f172a"
            strokeWidth={0.3}
          />

          {/* Magnified Inset Background + Clip */}
          <circle
            cx={detailCenterX}
            cy={detailCenterY}
            r={detailPaperR}
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth={0.45}
          />
          <g clipPath={`url(#${detailClipId})`}>
            {/* Render zoomed XY cross-section of boxes near focusLocal with GOST 45° hatching */}
            {allLocalBoxes.map((b, bi) => {
              const rx = detailCenterX + (b.cx - focusLocal.x) * detailScale;
              const ry = detailCenterY - (b.cy - focusLocal.y) * detailScale;
              const rw = Math.max(1.2, b.w * detailScale);
              const rh = Math.max(1.2, b.h * detailScale);
              const isCutThrough =
                Math.abs(b.cz - focusLocal.z) <= b.d * 0.5 + detailDiameterMm * 0.45;
              return (
                <g key={`det-b-${bi}`}>
                  <rect
                    x={rx - rw * 0.5}
                    y={ry - rh * 0.5}
                    width={rw}
                    height={rh}
                    fill={isCutThrough ? 'url(#gost-hatch)' : '#f8fafc'}
                    stroke="#0f172a"
                    strokeWidth={0.36}
                  />
                </g>
              );
            })}
            {/* Crosshair centerline */}
            <line
              x1={detailCenterX - detailPaperR}
              y1={detailCenterY}
              x2={detailCenterX + detailPaperR}
              y2={detailCenterY}
              stroke="#64748b"
              strokeWidth={0.18}
              strokeDasharray="2 1 0.5 1"
              opacity={0.5}
            />
            {/* Key thickness GOST dimension inside zoomed joint (side panel thickness) */}
            {spec.carcassRows[0] && (() => {
              const b = spec.carcassRows[0].localBoxes[0];
              if (!b) return null;
              const rx = detailCenterX + (b.cx - focusLocal.x) * detailScale;
              const ry = detailCenterY - (b.cy - focusLocal.y) * detailScale;
              const rw = b.w * detailScale;
              return (
                <GostLinearDimSvg
                  x1={rx - rw * 0.5}
                  y1={detailCenterY + 5}
                  x2={rx + rw * 0.5}
                  y2={detailCenterY + 5}
                  text={`${mod.thickness || 16}`}
                  offsetMm={3.2}
                  color="#1d4ed8"
                />
              );
            })()}
          </g>
          {/* Magnified Inset Caption */}
          <text
            x={detailCenterX}
            y={detailCenterY - detailPaperR - 1.6}
            textAnchor="middle"
            fontSize={2.6}
            fontFamily="serif"
            fontStyle="italic"
            fontWeight={700}
            fill="#0f172a"
          >
            А ({detailScaleLabel})
          </text>
        </g>
      )}

      {/* Compact Assembly Stamp Top-Right */}
      <GostAssemblyStampSvg
        x={stampX}
        y={stampY}
        w={stampW}
        h={stampH}
        code={roomCode}
        corpusLabel={`корпус ${spec.moduleIndex}`}
        moduleName={mod.name}
        author={config.stamp.author}
      />

      {/* Panel & Hardware Specification Tables */}
      {carcassTable.el}
      {facadeTable.el}
      {hwTable}
    </g>
  );
};
