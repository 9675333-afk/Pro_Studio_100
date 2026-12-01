import React from 'react';
import { BOMResult, DrawingLineSettings } from '../../types/furniture';
import { formatCurrency } from '../../utils/costCalculator';
import {
  AssemblyHardwareRow,
  MaterialSummaryRow,
  ModuleAssemblySpec,
} from '../../utils/partSpecBuilder';

interface SpecificationSheetContentProps {
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  stampH: number;
  projectName: string;
  orderName: string;
  bom: BOMResult;
  moduleSpecs: ModuleAssemblySpec[];
  materialSummaries: MaterialSummaryRow[];
  totalHardware: AssemblyHardwareRow[];
  lineSettings?: DrawingLineSettings;
}

export const SpecificationSheetContent: React.FC<SpecificationSheetContentProps> = ({
  frameX,
  frameY,
  frameW,
  frameH,
  stampH,
  projectName,
  orderName,
  bom,
  moduleSpecs,
  materialSummaries,
  totalHardware,
  lineSettings,
}) => {
  const x = frameX + 4.5;
  const w = frameW - 9;
  const maxY = frameY + frameH - stampH - 4;
  let curY = frameY + 13.5;

  const specFont = Math.max(2.0, Math.min(5.5, lineSettings?.specFontSizeMm ?? 3.0));
  const headFont = Math.max(2.2, Number((specFont * 0.94).toFixed(2)));
  const titleFont = Math.max(2.8, Number((specFont * 1.15).toFixed(2)));

  const allParts = moduleSpecs.flatMap((ms) =>
    ms.allRows.map((r) => ({ ...r, moduleLabel: `К${ms.moduleIndex}` })),
  );

  // 1. Material Summary Table (configurable readable typography)
  const matRowH = Math.max(5.5, specFont * 2.05);
  const matHeadH = Math.max(6.2, specFont * 2.2);
  const matRows = materialSummaries.slice(0, 10);
  const matTblH = matHeadH + Math.max(1, matRows.length) * matRowH;
  const matCols = [w * 0.36, w * 0.14, w * 0.08, w * 0.09, w * 0.11, w * 0.11, w * 0.11];
  const matY = curY;
  curY += 6.2 + matTblH + 5;

  // 2. Hardware Table
  const hwRows = totalHardware.slice(0, 9);
  const hwRowH = Math.max(5.4, specFont * 2.0);
  const hwHeadH = Math.max(6.0, specFont * 2.15);
  const hwTblH = hwHeadH + Math.max(1, hwRows.length) * hwRowH;
  const hwY = curY;
  curY += 6.2 + hwTblH + 5;

  // 3. Detailed Cutlist Table (remaining vertical space)
  const availCutH = Math.max(24, maxY - curY - 7);
  const cutRowH = Math.max(5.2, specFont * 1.95);
  const cutHeadH = Math.max(6.0, specFont * 2.15);
  const maxCutRows = Math.max(1, Math.floor((availCutH - cutHeadH) / cutRowH));
  const cutRows = allParts.slice(0, maxCutRows);
  const cutTblH = cutHeadH + Math.max(1, cutRows.length) * cutRowH;
  const charScale = 2.75 / specFont;

  return (
    <g>
      <text
        x={frameX + frameW * 0.5}
        y={frameY + 8.5}
        textAnchor="middle"
        fontSize={Math.max(4.0, specFont * 1.45)}
        fontWeight={700}
        fill="#0f172a"
      >
        ВЕДОМОСТЬ МАТЕРИАЛОВ И ДЕТАЛИРОВКА · {projectName}
        {orderName ? ` (${orderName})` : ''}
      </text>

      {/* Section 1: Material & Edge Summary */}
      <text x={x} y={matY + 4.2} fontSize={titleFont} fontWeight={700} fill="#1e3a8a">
        1. Сводная ведомость материалов и кромок
      </text>
      <rect
        x={x}
        y={matY + 5.8}
        width={w}
        height={matTblH}
        fill="#ffffff"
        stroke="#1e3a8a"
        strokeWidth={0.36}
      />
      <line
        x1={x}
        y1={matY + 5.8 + matHeadH}
        x2={x + w}
        y2={matY + 5.8 + matHeadH}
        stroke="#1e3a8a"
        strokeWidth={0.32}
      />
      {(() => {
        const headers = [
          'Материал',
          'Тип',
          'Толщ.',
          'Деталей',
          'Площадь м²',
          'Кромка 2 мм',
          'Кромка 0.5',
        ];
        let cx = x;
        return headers.map((h, i) => {
          const px = cx;
          cx += matCols[i];
          return (
            <g key={h}>
              {i > 0 && (
                <line
                  x1={px}
                  y1={matY + 5.8}
                  x2={px}
                  y2={matY + 5.8 + matTblH}
                  stroke="#1e3a8a"
                  strokeWidth={0.22}
                />
              )}
              <text
                x={i >= 2 ? px + matCols[i] * 0.5 : px + 1.6}
                y={matY + 5.8 + matHeadH * 0.66}
                textAnchor={i >= 2 ? 'middle' : 'start'}
                fontSize={headFont}
                fontWeight={700}
                fill="#1e3a8a"
              >
                {h}
              </text>
            </g>
          );
        });
      })()}
      {matRows.map((m, idx) => {
        const ry = matY + 5.8 + matHeadH + idx * matRowH;
        const vals = [
          m.materialName,
          m.categoryLabel,
          `${m.thicknessMm}`,
          `${m.totalParts}`,
          m.totalAreaSqm.toFixed(2),
          `${m.edge20M.toFixed(1)} м`,
          `${m.edge04M.toFixed(1)} м`,
        ];
        let cx = x;
        return (
          <g key={`${m.materialId}-${idx}`}>
            {idx > 0 && (
              <line x1={x} y1={ry} x2={x + w} y2={ry} stroke="#cbd5e1" strokeWidth={0.22} />
            )}
            {vals.map((v, ci) => {
              const px = cx;
              cx += matCols[ci];
              return (
                <text
                  key={ci}
                  x={ci >= 2 ? px + matCols[ci] * 0.5 : px + 1.6}
                  y={ry + matRowH * 0.69}
                  textAnchor={ci >= 2 ? 'middle' : 'start'}
                  fontSize={specFont}
                  fontFamily={ci >= 2 ? 'JetBrains Mono, monospace' : 'sans-serif'}
                  fill="#0f172a"
                >
                  {v.slice(0, Math.max(5, Math.round((ci === 0 ? 28 : 14) * charScale)))}
                </text>
              );
            })}
          </g>
        );
      })}

      {/* Section 2: Hardware Summary */}
      {hwY + 18 < maxY && (
        <g>
          <text x={x} y={hwY + 4.2} fontSize={titleFont} fontWeight={700} fill="#1e3a8a">
            2. Сводная ведомость фурнитуры (Итого по смете: {formatCurrency(bom.totalCost)})
          </text>
          <rect
            x={x}
            y={hwY + 5.8}
            width={w}
            height={hwTblH}
            fill="#ffffff"
            stroke="#1e3a8a"
            strokeWidth={0.36}
          />
          <line
            x1={x}
            y1={hwY + 5.8 + hwHeadH}
            x2={x + w}
            y2={hwY + 5.8 + hwHeadH}
            stroke="#1e3a8a"
            strokeWidth={0.32}
          />
          <text x={x + 1.8} y={hwY + 5.8 + hwHeadH * 0.66} fontSize={headFont} fontWeight={700} fill="#1e3a8a">
            Наименование фурнитуры и комплектующих
          </text>
          <text
            x={x + w * 0.72}
            y={hwY + 5.8 + hwHeadH * 0.66}
            textAnchor="middle"
            fontSize={headFont}
            fontWeight={700}
            fill="#1e3a8a"
          >
            Кол-во
          </text>
          <text x={x + w * 0.8} y={hwY + 5.8 + hwHeadH * 0.66} fontSize={headFont} fontWeight={700} fill="#1e3a8a">
            Примечание
          </text>
          <line
            x1={x + w * 0.65}
            y1={hwY + 5.8}
            x2={x + w * 0.65}
            y2={hwY + 5.8 + hwTblH}
            stroke="#1e3a8a"
            strokeWidth={0.22}
          />
          <line
            x1={x + w * 0.78}
            y1={hwY + 5.8}
            x2={x + w * 0.78}
            y2={hwY + 5.8 + hwTblH}
            stroke="#1e3a8a"
            strokeWidth={0.22}
          />
          {hwRows.map((hw, idx) => {
            const ry = hwY + 5.8 + hwHeadH + idx * hwRowH;
            return (
              <g key={`hw-sum-${idx}`}>
                {idx > 0 && (
                  <line x1={x} y1={ry} x2={x + w} y2={ry} stroke="#cbd5e1" strokeWidth={0.22} />
                )}
                <text x={x + 1.8} y={ry + hwRowH * 0.69} fontSize={specFont} fill="#0f172a">
                  {hw.name.slice(0, Math.max(12, Math.round(50 * charScale)))}
                </text>
                <text
                  x={x + w * 0.72}
                  y={ry + hwRowH * 0.69}
                  textAnchor="middle"
                  fontSize={specFont}
                  fontFamily="JetBrains Mono, monospace"
                  fill="#0f172a"
                >
                  {hw.quantity} шт
                </text>
                <text x={x + w * 0.8} y={ry + hwRowH * 0.69} fontSize={Math.max(2.1, specFont * 0.92)} fill="#475569">
                  {hw.note.slice(0, Math.max(8, Math.round(18 * charScale)))}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* Section 3: Full Project Part Cutlist */}
      {curY + 18 < maxY && (
        <g>
          <text x={x} y={curY + 4.2} fontSize={titleFont} fontWeight={700} fill="#1e3a8a">
            3. Карта раскроя деталей проекта (показано {cutRows.length} из {allParts.length})
          </text>
          <rect
            x={x}
            y={curY + 5.8}
            width={w}
            height={cutTblH}
            fill="#ffffff"
            stroke="#1e3a8a"
            strokeWidth={0.36}
          />
          <line
            x1={x}
            y1={curY + 5.8 + cutHeadH}
            x2={x + w}
            y2={curY + 5.8 + cutHeadH}
            stroke="#1e3a8a"
            strokeWidth={0.32}
          />
          {(() => {
            const cw = [w * 0.06, w * 0.07, w * 0.25, w * 0.07, w * 0.17, w * 0.13, w * 0.25];
            const ch = ['Поз', 'Мод', 'Деталь', 'Шт', 'Д×Ш×Т (мм)', 'Кромка L/W', 'Материал'];
            let cx = x;
            return (
              <g>
                {ch.map((h, ci) => {
                  const px = cx;
                  cx += cw[ci];
                  return (
                    <g key={h}>
                      {ci > 0 && (
                        <line
                          x1={px}
                          y1={curY + 5.8}
                          x2={px}
                          y2={curY + 5.8 + cutTblH}
                          stroke="#1e3a8a"
                          strokeWidth={0.22}
                        />
                      )}
                      <text
                        x={ci === 0 || ci === 1 || ci === 3 ? px + cw[ci] * 0.5 : px + 1.5}
                        y={curY + 5.8 + cutHeadH * 0.66}
                        textAnchor={ci === 0 || ci === 1 || ci === 3 ? 'middle' : 'start'}
                        fontSize={headFont}
                        fontWeight={700}
                        fill="#1e3a8a"
                      >
                        {h}
                      </text>
                    </g>
                  );
                })}
                {cutRows.map((r, ri) => {
                  const ry = curY + 5.8 + cutHeadH + ri * cutRowH;
                  let rcx = x;
                  const vals = [
                    `${r.position}`,
                    r.moduleLabel,
                    r.partName,
                    `${r.quantity}`,
                    `${r.lengthMm}×${r.widthMm}×${r.thicknessMm}`,
                    `${r.edgeL1}/${r.edgeW1}`,
                    r.materialName,
                  ];
                  return (
                    <g key={`cut-${r.position}-${ri}`}>
                      {ri > 0 && (
                        <line x1={x} y1={ry} x2={x + w} y2={ry} stroke="#cbd5e1" strokeWidth={0.2} />
                      )}
                      {vals.map((v, ci) => {
                        const px = rcx;
                        rcx += cw[ci];
                        return (
                          <text
                            key={ci}
                            x={ci === 0 || ci === 1 || ci === 3 ? px + cw[ci] * 0.5 : px + 1.5}
                            y={ry + cutRowH * 0.69}
                            textAnchor={ci === 0 || ci === 1 || ci === 3 ? 'middle' : 'start'}
                            fontSize={specFont}
                            fontFamily={
                              ci === 0 || (ci >= 3 && ci <= 4)
                                ? 'JetBrains Mono, monospace'
                                : 'sans-serif'
                            }
                            fill="#0f172a"
                          >
                            {v.slice(0, Math.max(4, Math.round((ci === 6 ? 20 : 18) * charScale)))}
                          </text>
                        );
                      })}
                    </g>
                  );
                })}
              </g>
            );
          })()}
        </g>
      )}
    </g>
  );
};
