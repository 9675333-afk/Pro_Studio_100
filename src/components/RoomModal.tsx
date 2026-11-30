import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { RoomConfig, RoomPoint } from '../types/furniture';
import {
  ROOM_SHAPE_PRESETS,
  getDefaultRectPolygon,
  getRoomBounds,
  getRoomPolygon,
  getRoomWalls,
} from '../utils/roomGeometry';

interface RoomModalProps {
  open: boolean;
  room: RoomConfig;
  orderName: string;
  recentOrders: string[];
  onSave: (nextRoom: RoomConfig, nextOrderName: string) => void;
  onClose: () => void;
}

const ROOM_NAME_PRESETS = ['Кухня', 'Гостиная', 'Прихожая', 'Спальня', 'Гардеробная', 'Санузел'];

export const RoomModal: React.FC<RoomModalProps> = ({
  open,
  room,
  orderName,
  recentOrders,
  onSave,
  onClose,
}) => {
  const [poly, setPoly] = useState<RoomPoint[]>(() => getRoomPolygon(room));
  const [height, setHeight] = useState(room.height);
  const [roomName, setRoomName] = useState(room.name ?? '');
  const [orderDraft, setOrderDraft] = useState(orderName);
  const [ordersDropdownOpen, setOrdersDropdownOpen] = useState(false);
  const [baseW, setBaseW] = useState(room.width);
  const [baseD, setBaseD] = useState(room.depth);
  const [selectedVertex, setSelectedVertex] = useState<number>(0);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (open) {
      const p = getRoomPolygon(room).map((pt) => ({ ...pt }));
      setPoly(p);
      setHeight(room.height);
      setRoomName(room.name ?? '');
      setOrderDraft(orderName);
      setOrdersDropdownOpen(false);
      setBaseW(room.width);
      setBaseD(room.depth);
      setSelectedVertex(0);
    }
  }, [open, room, orderName]);

  const draftRoom: RoomConfig = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const pt of poly) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
    return {
      width: Math.max(500, Math.round(maxX - minX)),
      depth: Math.max(500, Math.round(maxZ - minZ)),
      height: Math.max(1800, Math.min(5000, Number(height) || 2700)),
      polygon: poly,
    };
  }, [poly, height]);

  const bounds = useMemo(() => getRoomBounds(draftRoom), [draftRoom]);
  const walls = useMemo(() => getRoomWalls(draftRoom), [draftRoom]);

  const viewBox = useMemo(() => {
    const pad = 750;
    const minX = Math.min(-400, bounds.minX - pad);
    const minZ = Math.min(-400, bounds.minZ - pad);
    const spanX = Math.max(3600, bounds.width + pad * 2);
    const spanZ = Math.max(2800, bounds.depth + pad * 2);
    return { minX, minZ, spanX, spanZ };
  }, [bounds]);

  if (!open) return null;

  const clientToRoomCoords = (clientX: number, clientY: number, fine: boolean): RoomPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;

    // SVG preserveAspectRatio="xMidYMid meet"
    const scale = Math.min(rect.width / viewBox.spanX, rect.height / viewBox.spanZ);
    const drawnW = viewBox.spanX * scale;
    const drawnH = viewBox.spanZ * scale;
    const offsetX = rect.left + (rect.width - drawnW) / 2;
    const offsetY = rect.top + (rect.height - drawnH) / 2;

    const rawX = viewBox.minX + (clientX - offsetX) / scale;
    const rawZ = viewBox.minZ + (clientY - offsetY) / scale;
    const step = fine ? 10 : 50;
    return {
      x: Math.round(rawX / step) * step,
      z: Math.round(rawZ / step) * step,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx === null) return;
    const pt = clientToRoomCoords(e.clientX, e.clientY, e.shiftKey);
    if (!pt) return;
    setPoly((prev) => prev.map((v, i) => (i === draggingIdx ? pt : v)));
  };

  const handleSvgPointerUp = () => {
    setDraggingIdx(null);
  };

  const insertVertexAtWall = (wallIdx: number) => {
    const p1 = poly[wallIdx];
    const p2 = poly[(wallIdx + 1) % poly.length];
    const mid: RoomPoint = {
      x: Math.round((p1.x + p2.x) * 0.5),
      z: Math.round((p1.z + p2.z) * 0.5),
    };
    const next = [...poly];
    next.splice(wallIdx + 1, 0, mid);
    setPoly(next);
    setSelectedVertex(wallIdx + 1);
  };

  const removeVertex = (idx: number) => {
    if (poly.length <= 3) return;
    const next = poly.filter((_, i) => i !== idx);
    setPoly(next);
    setSelectedVertex(Math.max(0, Math.min(next.length - 1, idx)));
  };

  const roundTenth = (v: number) => Math.round(v * 10) / 10;

  const updateWallPolar = (wallIdx: number, newLenMm: number, newAngleDeg: number) => {
    if (!Number.isFinite(newLenMm) || !Number.isFinite(newAngleDeg)) return;
    const len = Math.max(200, Math.min(15000, newLenMm));
    const rad = (newAngleDeg * Math.PI) / 180;
    const p1 = poly[wallIdx];
    const nextIdx = (wallIdx + 1) % poly.length;
    const nx = roundTenth(p1.x + Math.cos(rad) * len);
    const nz = roundTenth(p1.z + Math.sin(rad) * len);
    setPoly((prev) => prev.map((pt, i) => (i === nextIdx ? { x: nx, z: nz } : pt)));
  };

  const normalizeOrigin = () => {
    const b = getRoomBounds(draftRoom);
    setPoly((prev) =>
      prev.map((pt) => ({
        x: roundTenth(pt.x - b.minX),
        z: roundTenth(pt.z - b.minZ),
      })),
    );
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = ROOM_SHAPE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const w = Math.max(1500, Math.min(12000, Number(baseW) || 4000));
    const d = Math.max(1500, Math.min(12000, Number(baseD) || 3000));
    setPoly(preset.build(w, d));
    setSelectedVertex(0);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Normalize polygon so minX=0, minZ=0 cleanly fits camera & snap bounds while preserving 0.1° precision
    const b = getRoomBounds(draftRoom);
    const normalizedPoly = poly.map((pt) => ({
      x: roundTenth(pt.x - b.minX),
      z: roundTenth(pt.z - b.minZ),
    }));
    const cleanedRoomName = roomName.trim();
    const cleanedOrder = orderDraft.trim();
    onSave(
      {
        name: cleanedRoomName || undefined,
        width: Math.max(1000, Math.round(b.width)),
        depth: Math.max(1000, Math.round(b.depth)),
        height: Math.max(1800, Math.min(5000, Number(height) || 2700)),
        polygon: normalizedPoly,
      },
      cleanedOrder,
    );
    onClose();
  };

  // Compute grid lines for SVG
  const gridLinesX: number[] = [];
  const startGX = Math.floor(viewBox.minX / 500) * 500;
  for (let x = startGX; x <= viewBox.minX + viewBox.spanX; x += 500) gridLinesX.push(x);
  const gridLinesZ: number[] = [];
  const startGZ = Math.floor(viewBox.minZ / 500) * 500;
  for (let z = startGZ; z <= viewBox.minZ + viewBox.spanZ; z += 500) gridLinesZ.push(z);

  const selPt = poly[selectedVertex] ?? poly[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <form
        onSubmit={handleSubmit}
        className="flex h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Конструктор помещения (стены, непрямые углы и высота)
            </h2>
            <p className="text-[11px] text-slate-500">
              Перетаскивайте вершины на плане (шаг 50 мм, Shift — 10 мм) или нажмите «+» на стене, чтобы добавить новый угол.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Presets Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">Форма комнаты:</span>
            {ROOM_SHAPE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleApplyPreset(p.id)}
                title={p.description}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 transition-colors"
              >
                {p.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-[11px] text-slate-600">
              <span>Ш:</span>
              <input
                type="number"
                min={1500}
                max={12000}
                step={100}
                value={baseW}
                onChange={(e) => setBaseW(Number(e.target.value))}
                className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs"
              />
            </label>
            <label className="flex items-center gap-1 text-[11px] text-slate-600">
              <span>Г:</span>
              <input
                type="number"
                min={1500}
                max={12000}
                step={100}
                value={baseD}
                onChange={(e) => setBaseD(Number(e.target.value))}
                className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs"
              />
            </label>
            <button
              type="button"
              onClick={() => setPoly(getDefaultRectPolygon(baseW || 4000, baseD || 3000))}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Прямоуг. Ш×Г
            </button>
          </div>
        </div>

        {/* Main Content: Interactive 2D Plan + Right Parameters */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Interactive 2D Plan SVG */}
          <div className="relative flex-1 bg-[#f8f6f2] overflow-hidden select-none">
            <svg
              ref={svgRef}
              viewBox={`${viewBox.minX} ${viewBox.minZ} ${viewBox.spanX} ${viewBox.spanZ}`}
              className="h-full w-full touch-none"
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerLeave={handleSvgPointerUp}
            >
              {/* 500mm PRO100 Grid */}
              {gridLinesX.map((gx) => (
                <line
                  key={`gx-${gx}`}
                  x1={gx}
                  y1={viewBox.minZ}
                  x2={gx}
                  y2={viewBox.minZ + viewBox.spanZ}
                  stroke={gx === 0 ? '#d97706' : '#eadbc8'}
                  strokeWidth={gx === 0 ? 10 : 6}
                  opacity={gx === 0 ? 0.45 : 0.7}
                />
              ))}
              {gridLinesZ.map((gz) => (
                <line
                  key={`gz-${gz}`}
                  x1={viewBox.minX}
                  y1={gz}
                  x2={viewBox.minX + viewBox.spanX}
                  y2={gz}
                  stroke={gz === 0 ? '#d97706' : '#eadbc8'}
                  strokeWidth={gz === 0 ? 10 : 6}
                  opacity={gz === 0 ? 0.45 : 0.7}
                />
              ))}

              {/* Room Polygon Floor */}
              <polygon
                points={poly.map((p) => `${p.x},${p.z}`).join(' ')}
                fill="#ffffff"
                fillOpacity={0.85}
                stroke="#1e293b"
                strokeWidth={28}
                strokeLinejoin="round"
              />

              {/* Wall Segments + Labels + Midpoint "+" Handles */}
              {walls.map((w) => {
                const mx = (w.x1 + w.x2) * 0.5;
                const mz = (w.z1 + w.z2) * 0.5;
                const labelX = mx - w.nx * 190;
                const labelZ = mz - w.nz * 190;

                return (
                  <g key={`wall-${w.index}`}>
                    {/* Length & Angle Tag */}
                    <g transform={`translate(${labelX}, ${labelZ})`}>
                      <rect
                        x={-295}
                        y={-75}
                        width={590}
                        height={145}
                        rx={28}
                        fill="#1e293b"
                        fillOpacity={0.9}
                      />
                      <text
                        x={0}
                        y={16}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize={84}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={600}
                      >
                        {w.lengthMm} мм ({w.angleDeg.toFixed(1)}°)
                      </text>
                    </g>

                    {/* Midpoint Add Vertex Button */}
                    <g
                      transform={`translate(${mx}, ${mz})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        insertVertexAtWall(w.index);
                      }}
                    >
                      <circle r={85} fill="#eff6ff" stroke="#2563eb" strokeWidth={14} />
                      <line x1={-36} y1={0} x2={36} y2={0} stroke="#2563eb" strokeWidth={16} />
                      <line x1={0} y1={-36} x2={0} y2={36} stroke="#2563eb" strokeWidth={16} />
                    </g>
                  </g>
                );
              })}

              {/* Draggable Corner Vertices */}
              {poly.map((pt, idx) => {
                const isSel = idx === selectedVertex;
                return (
                  <g
                    key={`v-${idx}`}
                    transform={`translate(${pt.x}, ${pt.z})`}
                    className="cursor-move"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedVertex(idx);
                      setDraggingIdx(idx);
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                    }}
                  >
                    <circle
                      r={isSel ? 125 : 100}
                      fill={isSel ? '#2563eb' : '#ffffff'}
                      stroke={isSel ? '#1e40af' : '#0f172a'}
                      strokeWidth={22}
                    />
                    <text
                      x={0}
                      y={32}
                      textAnchor="middle"
                      fill={isSel ? '#ffffff' : '#0f172a'}
                      fontSize={92}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] text-slate-600 shadow-xs">
              Синий «+» на стене — добавить угол · Перетаскивайте номера углов 1..{poly.length}
            </div>
          </div>

          {/* Right Numeric Inspector */}
          <div className="cad-scroll flex w-84 shrink-0 flex-col gap-3.5 overflow-y-auto border-l border-slate-200 bg-white p-4 text-xs">
            {/* Order & Room Naming for Multi-Room Apartment Projects */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
              <div className="relative">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Заказ / Квартира
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={orderDraft}
                    onChange={(e) => setOrderDraft(e.target.value)}
                    placeholder="Напр.: Кв. 42, ЖК Сокол"
                    className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setOrdersDropdownOpen((v) => !v)}
                    title="Выбрать из последних 5 заказов"
                    className="flex items-center justify-center rounded border border-slate-300 bg-white px-2 text-slate-600 hover:bg-slate-100"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
                {ordersDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setOrdersDropdownOpen(false)}
                    />
                    <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                      <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400">
                        Последние 5 заказов
                      </div>
                      {recentOrders.length === 0 ? (
                        <div className="px-2.5 py-1.5 text-[11px] text-slate-400">
                          Список пуст — введите название заказа выше
                        </div>
                      ) : (
                        recentOrders.slice(0, 5).map((ord) => (
                          <button
                            key={ord}
                            type="button"
                            onClick={() => {
                              setOrderDraft(ord);
                              setOrdersDropdownOpen(false);
                            }}
                            className={`flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-blue-50 ${
                              ord === orderDraft ? 'bg-blue-50 font-semibold text-blue-700' : 'text-slate-700'
                            }`}
                          >
                            <span className="truncate">{ord}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Название комнаты
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Напр.: Кухня, Прихожая, Спальня"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {ROOM_NAME_PRESETS.map((presetLabel) => (
                    <button
                      key={presetLabel}
                      type="button"
                      onClick={() => setRoomName(presetLabel)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                        roomName === presetLabel
                          ? 'border-blue-500 bg-blue-50 font-semibold text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {presetLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <span className="text-[11px] font-semibold text-slate-700">Высота потолка (ось Y, мм)</span>
              <input
                type="number"
                min={1800}
                max={5000}
                step={50}
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono-num text-sm text-slate-900"
              />
            </div>

            {selPt && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-blue-950">Угол #{selectedVertex + 1}</span>
                  {poly.length > 3 && (
                    <button
                      type="button"
                      onClick={() => removeVertex(selectedVertex)}
                      className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-red-600 hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-slate-600">X (мм)</span>
                    <input
                      type="number"
                      step={50}
                      value={selPt.x}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) {
                          setPoly((prev) =>
                            prev.map((p, i) => (i === selectedVertex ? { ...p, x: val } : p)),
                          );
                        }
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-slate-600">Z (мм)</span>
                    <input
                      type="number"
                      step={50}
                      value={selPt.z}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) {
                          setPoly((prev) =>
                            prev.map((p, i) => (i === selectedVertex ? { ...p, z: val } : p)),
                          );
                        }
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs"
                    />
                  </label>
                </div>
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700">
                  Стены ({walls.length}) — длина и угол
                </span>
                <button
                  type="button"
                  onClick={normalizeOrigin}
                  title="Привязать левый верхний габарит к (0,0)"
                  className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>К началу 0,0</span>
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                {walls.map((w) => (
                  <div
                    key={w.index}
                    className="grid grid-cols-[54px_1fr_72px_26px] items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1.5"
                  >
                    <span className="font-mono-num text-[11px] font-semibold text-slate-700">
                      Стена {w.index + 1}
                    </span>
                    <input
                      type="number"
                      min={200}
                      max={15000}
                      step={50}
                      value={w.lengthMm}
                      onChange={(e) =>
                        updateWallPolar(w.index, Number(e.target.value), w.angleDeg)
                      }
                      title="Длина стены (мм)"
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono-num text-xs"
                    />
                    <input
                      type="number"
                      min={-180}
                      max={180}
                      step={0.1}
                      value={Number(w.angleDeg.toFixed(1))}
                      onChange={(e) =>
                        updateWallPolar(w.index, w.lengthMm, Number(e.target.value))
                      }
                      title="Угол стены в плане (° с шагом 0.1°)"
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono-num text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => insertVertexAtWall(w.index)}
                      title="Разбить стену (добавить угол)"
                      className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-blue-600 hover:bg-blue-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 font-mono-num">
              Габариты: {bounds.width} × {bounds.depth} × {height} мм
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="rounded-md bg-blue-600 px-5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Применить планировку
          </button>
        </div>
      </form>
    </div>
  );
};
