import React from 'react';
import { BOMResult } from '../../types/furniture';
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
}) => {
  const x = frameX + 4;
  const w = frameW - 8;
  const maxY = frameY + frameH - stampH - 4;
  let curY = frameY + 13;

  // Header
  const allParts = moduleSpecs.flatMap((ms) =>
    ms.allRows.map((r) => ({ ...r, moduleLabel: `К${ms.moduleIndex}` })),
  );

  // 1. Material Summary Table
  const matRowH = 4.8;
  const matHeadH = 5.4;
  const matRows = materialSummaries.slice(0, 12);
  const matTblH = matHeadH + Math.max(1, matRows.length) * matRowH;
  const matCols = [w * 0.38, w * 0.14, w * 0.08, w * 0.1, w * 0.1, w * 0.1, w * 0.1];
  const matY = curY;
  curY += 5 + matTblH + 4;

  // 2. Hardware Table
  const hwRows = totalHardware.slice(0, 10);
  const hwRowH = 4.6;
  const hwHeadH = 5.2;
  const hwTblH = hwHeadH + Math.max(1, hwRows.length) * hwRowH;
  const hwY = curY;
  curY += 5 + hwTblH + 4;

  // 3. Detailed Cutlist Table (remaining vertical space)
  const availCutH = Math.max(24, maxY - curY - 6);
  const cutRowH = 4.4;
  const cutHeadH = 5.2;
  const maxCutRows = Math.max(1, Math.floor((availCutH - cutHeadH) / cutRowH));
  const cutRows = allParts.slice(0, maxCutRows);
  const cutTblH = cutHeadH + Math.max(1, cutRows.length) * cutRowH;

  return (
    <g>
      <text
        x={frameX + frameW * 0.5}
        y={frameY + 7.5}
        textAnchor="middle"
        fontSize={3.6}
        fontWeight={700}
        fill="#0f172a"
      >
        ВЕДОМОСТЬ МАТЕРИАЛОВ И ДЕТАЛИРОВКА · {projectName}
        {orderName ? ` (${orderName})` : ''}
      </text>

      {/* Section 1: Material & Edge Summary */}
      <text x={x} y={matY + 3.4} fontSize={2.7} fontWeight={700} fill="#1e3a8a">
        1. Сводная ведомость материалов и кромок
      </text>
      <rect x={x} y={matY + 4.8} width={w} height={matTblH} fill="#ffffff" stroke="#1e3a8a" strokeWidth={0.32} />
      <line x1={x} y1={matY + 4.8 + matHeadH} x2={x + w} y2={matY + 4.8 + matHeadH} stroke="#1e3a8a" strokeWidth={0.28} />
      {(() => {
        const headers = ['Материал', 'Тип', 'Толщ.', 'Деталей', 'Площадь м²', 'Кромка 2мм', 'Кромка 0.5'];
        let cx = x;
        return headers.map((h, i) => {
          const px = cx;
          cx += matCols[i];
          return (
            <g key={h}>
              {i > 0 && <line x1={px} y1={matY + 4.8} x2={px} y2={matY + 4.8 + matTblH} stroke="#1e3a8a" strokeWidth={0.2} />}
              <text x={px + 1.2} y={matY + 8.5} fontSize={2.0} fontWeight={700} fill="#1e3a8a">
                {h}
              </text>
            </g>
          );
        });
      })()}
      {matRows.map((m, idx) => {
        const ry = matY + 4.8 + matHeadH + idx * matRowH;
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
            {idx > 0 && <line x1={x} y1={ry} x2={x + w} y2={ry} stroke="#cbd5e1" strokeWidth={0.2} />}
            {vals.map((v, ci) => {
              const px = cx;
              cx += matCols[ci];
              return (
                <text
                  key={ci}
                  x={ci >= 2 ? px + matCols[ci] * 0.5 : px + 1.2}
                  y={ry + 3.4}
                  textAnchor={ci >= 2 ? 'middle' : 'start'}
                  fontSize={2.0}
                  fontFamily={ci >= 2 ? 'JetBrains Mono, monospace' : 'sans-serif'}
                  fill="#0f172a"
                >
                  {v.slice(0, ci === 0 ? 34 : 16)}
                </text>
              );
            })}
          </g>
        );
      })}

      {/* Section 2: Hardware Summary */}
      <text x={x} y={hwY + 3.4} fontSize={2.7} fontWeight={700} fill="#1e3a8a">
        2. Сводная ведомость фурнитуры (Итого по смете: {formatCurrency(bom.totalCost)})
      </text>
      <rect x={x} y={hwY + 4.8} width={w} height={hwTblH} fill="#ffffff" stroke="#1e3a8a" strokeWidth={0.32} />
      <line x1={x} y1={hwY + 4.8 + hwHeadH} x2={x + w} y2={hwY + 4.8 + hwHeadH} stroke="#1e3a8a" strokeWidth={0.28} />
      <text x={x + 1.5} y={hwY + 8.3} fontSize={2.0} fontWeight={700} fill="#1e3a8a">Наименование фурнитуры и комплектующих</text>
      <text x={x + w * 0.72} y={hwY + 8.3} textAnchor="middle" fontSize={2.0} fontWeight={700} fill="#1e3a8a">Кол-во</text>
      <text x={x + w * 0.8} y={hwY + 8.3} fontSize={2.0} fontWeight={700} fill="#1e3a8a">Примечание</text>
      <line x1={x + w * 0.66} y1={hwY + 4.8} x2={x + w * 0.66} y2={hwY + 4.8 + hwTblH} stroke="#1e3a8a" strokeWidth={0.2} />
      <line x1={x + w * 0.78} y1={hwY + 4.8} x2={x + w * 0.78} y2={hwY + 4.8 + hwTblH} stroke="#1e3a8a" strokeWidth={0.2} />
      {hwRows.map((hw, idx) => {
        const ry = hwY + 4.8 + hwHeadH + idx * hwRowH;
        return (
          <g key={`hw-sum-${idx}`}>
            {idx > 0 && <line x1={x} y1={ry} x2={x + w} y2={ry} stroke="#cbd5e1" strokeWidth={0.2} />}
            <text x={x + 1.5} y={ry + 3.2} fontSize={2.0} fill="#0f172a">
              {hw.name.slice(0, 65)}
            </text>
            <text x={x + w * 0.72} y={ry + 3.2} textAnchor="middle" fontSize={2.0} fontFamily="JetBrains Mono, monospace" fill="#0f172a">
              {hw.quantity} шт
            </text>
            <text x={x + w * 0.8} y={ry + 3.2} fontSize={1.95} fill="#475569">
              {hw.note.slice(0, 22)}
            </text>
          </g>
        );
      })}

      {/* Section 3: Full Project Part Cutlist */}
      {curY + 14 < maxY && (
        <g>
          <text x={x} y={curY + 3.4} fontSize={2.7} fontWeight={700} fill="#1e3a8a">
            3. Карта раскроя деталей проекта (показано {cutRows.length} из {allParts.length})
          </text>
          <rect x={x} y={curY + 4.8} width={w} height={cutTblH} fill="#ffffff" stroke="#1e3a8a" strokeWidth={0.32} />
          <line x1={x} y1={curY + 4.8 + cutHeadH} x2={x + w} y2={curY + 4.8 + cutHeadH} stroke="#1e3a8a" strokeWidth={0.28} />
          {(() => {
            const cw = [w * 0.06, w * 0.07, w * 0.25, w * 0.07, w * 0.16, w * 0.14, w * 0.25];
            const ch = ['Поз', 'Мод', 'Деталь', 'Шт', 'Д×Ш×Т (мм)', 'Кромка L/W', 'Материал'];
            let cx = x;
            return (
              <g>
                {ch.map((h, ci) => {
                  const px = cx;
                  cx += cw[ci];
                  return (
                    <g key={h}>
                      {ci > 0 && <line x1={px} y1={curY + 4.8} x2={px} y2={curY + 4.8 + cutTblH} stroke="#1e3a8a" strokeWidth={0.2} />}
                      <text x={px + 1.2} y={curY + 8.3} fontSize={1.95} fontWeight={700} fill="#1e3a8a">
                        {h}
                      </text>
                    </g>
                  );
                })}
                {cutRows.map((r, ri) => {
                  const ry = curY + 4.8 + cutHeadH + ri * cutRowH;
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
                      {ri > 0 && <line x1={x} y1={ry} x2={x + w} y2={ry} stroke="#cbd5e1" strokeWidth={0.18} />}
                      {vals.map((v, ci) => {
                        const px = rcx;
                        rcx += cw[ci];
                        return (
                          <text
                            key={ci}
                            x={ci === 0 || ci === 1 || ci === 3 ? px + cw[ci] * 0.5 : px + 1.2}
                            y={ry + 3.1}
                            textAnchor={ci === 0 || ci === 1 || ci === 3 ? 'middle' : 'start'}
                            fontSize={1.95}
                            fontFamily={ci === 0 || ci >= 3 && ci <= 4 ? 'JetBrains Mono, monospace' : 'sans-serif'}
                            fill="#0f172a"
                          >
                            {v.slice(0, ci === 6 ? 26 : 22)}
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
