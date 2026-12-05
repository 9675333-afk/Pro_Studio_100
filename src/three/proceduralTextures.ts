import * as THREE from 'three';
import { MATERIAL_MAP } from '../data/materials';
import { TEXTURE_PRESET_MAP } from '../data/texturePresets';
import {
  ConcreteGeneratorParams,
  GlassMirrorGeneratorParams,
  GlossGeneratorParams,
  MaterialDef,
  MaterialPhotoSheetMeta,
  MaterialSurfaceOverride,
  MetalGeneratorParams,
  PlasticGeneratorParams,
  SoftTouchGeneratorParams,
  StoneGeneratorParams,
  SurfaceGeneratorParams,
  TexturePresetDef,
  WoodGeneratorParams,
} from '../types/furniture';
import {
  getEffectivePhotoSheetMeta,
  loadPhotoSheetBlob,
} from '../utils/photoSheetStore';

const NORMALIZED_ROUGHNESS_CENTER = 230 / 255; // ~0.902

const textureCache = new Map<string, THREE.CanvasTexture>();
const materialCache = new Map<string, THREE.Material>();
const materialAnisotropyMap = new Map<string, number>();
let surfaceOverrides: Record<string, MaterialSurfaceOverride> = {};

interface RealisticPhotoEntry {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  meta: MaterialPhotoSheetMeta;
  vramMb: number;
}

let activeRealisticMode = false;
const realisticPhotoCache = new Map<string, RealisticPhotoEntry>();
const loadingPhotoIds = new Set<string>();

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function hashGeneratorParams(params: SurfaceGeneratorParams): string {
  const entries = Object.entries(params as unknown as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return hashString(JSON.stringify(entries)).toString(36);
}

function clampByte(v: number, min = 0, max = 255): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function darkenHexColor(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

function brightenWarmHex(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, c.r * factor);
  c.g = Math.min(1, c.g * (0.985 * factor + 0.015));
  c.b = Math.min(1, c.b * (0.955 * factor + 0.045));
  return `#${c.getHexString()}`;
}

interface PeriodicNoiseTable {
  gx: number;
  gy: number;
  data: Float32Array;
}

function createPeriodicNoiseTable(gridX: number, gridY: number, seed: number): PeriodicNoiseTable {
  const gx = Math.max(1, gridX);
  const gy = Math.max(1, gridY);
  const data = new Float32Array(gx * gy);
  const rand = seededRand(seed);
  for (let i = 0; i < data.length; i++) data[i] = rand();
  return { gx, gy, data };
}

function samplePeriodic(t: PeriodicNoiseTable, u: number, v: number): number {
  const gx = t.gx;
  const gy = t.gy;
  const fx = (u - Math.floor(u)) * gx;
  const fy = (v - Math.floor(v)) * gy;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = x0 + 1 < gx ? x0 + 1 : 0;
  const y1 = y0 + 1 < gy ? y0 + 1 : 0;
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const row0 = y0 * gx;
  const row1 = y1 * gx;
  const data = t.data;
  const a = data[row0 + x0];
  const b = data[row0 + x1];
  const c = data[row1 + x0];
  const d = data[row1 + x1];
  const ab = a + (b - a) * sx;
  const cd = c + (d - c) * sx;
  return ab + (cd - ab) * sy;
}

interface WoodFieldData {
  tone: Uint8Array;
  ray: Uint8Array;
  pore: Uint8Array;
  crack: Uint8Array;
  bump: Uint8Array;
  rough: Uint8Array;
}

const woodFieldCache = new Map<string, WoodFieldData>();
const TWO_PI = Math.PI * 2;

function getWoodField(size: number, p: WoodGeneratorParams): WoodFieldData {
  const paramHash = hashGeneratorParams(p);
  const cacheKey = `${size}__${paramHash}`;
  const existing = woodFieldCache.get(cacheKey);
  if (existing) return existing;

  const baseSeed = hashString(`${p.kind}__${paramHash}`);
  const rand = seededRand(baseSeed);

  const bandScale = Math.max(1.2, p.bandWidth);
  const tCloud = createPeriodicNoiseTable(Math.max(4, Math.round(10 / bandScale)), 1, baseSeed + 101);
  const tWarpLow = createPeriodicNoiseTable(4, 2, baseSeed + 202);
  const tWarpMid = createPeriodicNoiseTable(9, 4, baseSeed + 303);
  const tFineWarp = createPeriodicNoiseTable(22, 6, baseSeed + 404);
  const tFiber = createPeriodicNoiseTable(Math.max(76, Math.round(p.fiberDensity * 0.52)), 4, baseSeed + 505);
  const tHair = createPeriodicNoiseTable(Math.max(140, Math.round(p.fiberDensity * 0.96)), 7, baseSeed + 606);

  const plankCount = Math.max(0, Math.round(p.plankCount ?? 0));
  const countStaves = Math.max(1, plankCount);
  const staveOffsetsU = new Float32Array(countStaves);
  const staveOffsetsV = new Float32Array(countStaves);
  const staveToneShifts = new Float32Array(countStaves);
  const staveCrownCenter = new Float32Array(countStaves);
  const staveCrownAmp = new Float32Array(countStaves);
  const staveRingFreq = new Float32Array(countStaves);
  const staveArchPhase = new Float32Array(countStaves);
  const staveArchCycles = new Int32Array(countStaves);
  const staveButtV = new Float32Array(countStaves);

  const baseStaveFreq = 9 + 19 / bandScale;
  for (let s = 0; s < countStaves; s++) {
    staveOffsetsU[s] = rand();
    staveOffsetsV[s] = rand();
    staveToneShifts[s] = (rand() - 0.5) * 0.13;
    staveCrownCenter[s] = 0.22 + rand() * 0.56;
    // Mix straight rift staves (~60%) with slender cathedral heartwood staves (~40%)
    const isCathedralStave = rand() < 0.35 + p.cathedralStrength * 0.45;
    staveCrownAmp[s] = isCathedralStave
      ? (1.1 + rand() * 0.95) * (0.45 + p.cathedralStrength * 0.75)
      : 0.16 + rand() * 0.24;
    staveRingFreq[s] = baseStaveFreq * (0.82 + rand() * 0.36);
    staveArchPhase[s] = rand() * TWO_PI;
    staveArchCycles[s] = rand() > 0.45 ? 1 : 2;
    staveButtV[s] = 0.14 + rand() * 0.72;
  }

  const fullSheetCrownOffset = rand();
  const fullSheetArchPhase = rand() * TWO_PI;
  const fullSheetRingFreq = 26 / Math.max(1.1, bandScale * 0.48);

  const total = size * size;
  const tone = new Uint8Array(total);
  const ray = new Uint8Array(total);
  const pore = new Uint8Array(total);
  const crack = new Uint8Array(total);
  const bump = new Uint8Array(total);
  const rough = new Uint8Array(total);
  const earlywoodMask = new Uint8Array(total);

  const baseRough = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  const waveAmp = 0.015 + (p.waveCurvature / 100) * 0.095;
  const brushedDepth = Math.max(0, Math.min(1, p.brushedDepth ?? 0.35));
  const cracksStrength = Math.max(0, Math.min(1, p.cracksStrength ?? 0));
  const plateauBump = 150;
  const contrastMix = 0.32 + p.bandContrast * 0.68;
  const roughSpreadFactor = Math.max(0.28, p.roughnessSpread * 3.1);
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const rowOffset = y * size;

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = rowOffset + x;

      let su = u;
      let sv = v;
      let staveShift = 0;
      let staveSeamDip = 0;
      let ringCoord = 0;

      if (plankCount > 1) {
        const staveFloat = u * plankCount;
        const sIdx = Math.min(plankCount - 1, Math.floor(staveFloat));
        const localU = staveFloat - sIdx;
        const edgeDistPx = Math.min(localU, 1 - localU) * (size / plankCount);
        su = u + staveOffsetsU[sIdx];
        su -= Math.floor(su);
        sv = v + staveOffsetsV[sIdx];
        sv -= Math.floor(sv);
        staveShift = staveToneShifts[sIdx];

        if (edgeDistPx < 1.35) {
          staveSeamDip = Math.max(staveSeamDip, (1.35 - edgeDistPx) * 0.32);
        }
        // Subtle staggered butt-joint across plank stave
        const buttDistPx = Math.min(Math.abs(v - staveButtV[sIdx]), 1 - Math.abs(v - staveButtV[sIdx])) * size;
        if (buttDistPx < 1.1) {
          staveSeamDip = Math.max(staveSeamDip, (1.1 - buttDistPx) * 0.36);
        }

        const warpLow = samplePeriodic(tWarpLow, su, sv) - 0.5;
        const warpMid = samplePeriodic(tWarpMid, su, sv) - 0.5;
        const fineWarp = samplePeriodic(tFineWarp, su, sv) - 0.5;
        const uW = su + warpLow * waveAmp + warpMid * (waveAmp * 0.48) + fineWarp * 0.008;

        const du = localU - staveCrownCenter[sIdx] + warpLow * (waveAmp * 2.2) + warpMid * (waveAmp * 0.9);
        const radialDist = Math.hypot(du, 0.055);
        const phaseV = TWO_PI * sv * staveArchCycles[sIdx] + staveArchPhase[sIdx];
        const axialCurve =
          0.58 * (0.5 - 0.5 * Math.cos(phaseV)) +
          0.42 * (0.5 - 0.5 * Math.cos(TWO_PI * sv + staveArchPhase[sIdx] * 0.7));

        ringCoord =
          radialDist * staveRingFreq[sIdx] +
          staveCrownAmp[sIdx] * (1.2 + p.cathedralStrength * 1.3) * axialCurve +
          fineWarp * 0.45;

        const cloud = samplePeriodic(tCloud, uW, sv);
        const fiber = samplePeriodic(tFiber, uW, sv);
        const hair = samplePeriodic(tHair, uW, sv);

        const ringFrac = ringCoord - Math.floor(ringCoord);
        let ringProfile: number;
        if (ringFrac < 0.72) {
          ringProfile = 0.05 + (ringFrac / 0.72) * 0.36;
        } else if (ringFrac < 0.89) {
          const k = (ringFrac - 0.72) / 0.17;
          ringProfile = 0.41 + k * k * 0.59;
        } else {
          const k = (ringFrac - 0.89) / 0.11;
          ringProfile = 1.0 - k * k * (3 - 2 * k) * 0.95;
        }

        earlywoodMask[idx] = ringProfile < 0.44 ? 1 : 0;

        const rawTone =
          0.16 +
          cloud * 0.16 +
          ringProfile * 0.46 * contrastMix +
          (fiber - 0.5) * 0.24 +
          (hair - 0.5) * 0.12 +
          staveShift +
          staveSeamDip * 0.42;
        tone[idx] = clampByte(Math.max(0, Math.min(1, rawTone)) * 255);

        // Monochrome EGGER ST embossing: crisp linear brushed valleys & latewood ribs
        const grooveSignal = Math.max(0, 0.58 - fiber) * 1.45 + Math.max(0, 0.54 - hair) * 0.95;
        const ringRelief = (0.48 - ringProfile) * 12 * p.bandContrast;
        const microDelta = -grooveSignal * (13 + brushedDepth * 36) + ringRelief - staveSeamDip * 26;
        bump[idx] = clampByte(plateauBump + microDelta, 24, 224);

        // EGGER matt/satin interplay: latewood & fibers contrast subtly; deep grooves matte
        const silkyLift = (fiber - 0.5) * 34 + (ringProfile - 0.45) * 26;
        const brushedMatte = grooveSignal * (20 + brushedDepth * 42);
        const roughDelta = (brushedMatte - silkyLift) * roughSpreadFactor;
        rough[idx] = clampByte(baseRough * 0.91 + roughDelta, 146, 255);
      } else {
        // Full-width veneer (ST19 Walnut / ST22 Ash Shimo): strictly u-periodic and v-periodic
        const warpLow = samplePeriodic(tWarpLow, su, sv) - 0.5;
        const warpMid = samplePeriodic(tWarpMid, su, sv) - 0.5;
        const fineWarp = samplePeriodic(tFineWarp, su, sv) - 0.5;
        const warpSum = warpLow * waveAmp + warpMid * (waveAmp * 0.52) + fineWarp * 0.008;
        const uW = su + warpSum;

        // Smooth u-periodic cathedral heartwood envelope (period 1 in u -> zero vertical seam)
        const sinU = Math.sin(Math.PI * (uW + fullSheetCrownOffset));
        const radialU = Math.sqrt(sinU * sinU + 0.012);
        const axialCurve =
          0.62 * (0.5 - 0.5 * Math.cos(TWO_PI * sv + fullSheetArchPhase)) +
          0.38 * (0.5 - 0.5 * Math.cos(TWO_PI * 2 * sv + fullSheetArchPhase * 1.4));

        ringCoord =
          radialU * fullSheetRingFreq +
          (1.2 + p.cathedralStrength * 2.1) * axialCurve +
          warpLow * 1.6 +
          fineWarp * 0.5;

        const cloud = samplePeriodic(tCloud, uW, sv);
        const fiber = samplePeriodic(tFiber, uW, sv);
        const hair = samplePeriodic(tHair, uW, sv);

        const ringFrac = ringCoord - Math.floor(ringCoord);
        let ringProfile: number;
        if (ringFrac < 0.72) {
          ringProfile = 0.05 + (ringFrac / 0.72) * 0.36;
        } else if (ringFrac < 0.89) {
          const k = (ringFrac - 0.72) / 0.17;
          ringProfile = 0.41 + k * k * 0.59;
        } else {
          const k = (ringFrac - 0.89) / 0.11;
          ringProfile = 1.0 - k * k * (3 - 2 * k) * 0.95;
        }

        earlywoodMask[idx] = ringProfile < 0.44 ? 1 : 0;

        const rawTone =
          0.14 +
          cloud * 0.18 +
          ringProfile * 0.48 * contrastMix +
          (fiber - 0.5) * 0.24 +
          (hair - 0.5) * 0.12;
        tone[idx] = clampByte(Math.max(0, Math.min(1, rawTone)) * 255);

        const grooveSignal = Math.max(0, 0.58 - fiber) * 1.45 + Math.max(0, 0.54 - hair) * 0.95;
        const ringRelief = (0.48 - ringProfile) * 14 * p.bandContrast;
        const microDelta = -grooveSignal * (14 + brushedDepth * 38) + ringRelief;
        bump[idx] = clampByte(plateauBump + microDelta, 24, 224);

        const silkyLift = (fiber - 0.5) * 36 + (ringProfile - 0.45) * 30;
        const brushedMatte = grooveSignal * (22 + brushedDepth * 44);
        const roughDelta = (brushedMatte - silkyLift) * roughSpreadFactor;
        rough[idx] = clampByte(baseRough * 0.91 + roughDelta, 146, 255);
      }
    }
  }

  // Subtle oak medullary rays ("зеркальца") for quarter-sawn / oak structures
  if (p.poreDepth > 0.55) {
    const rayCount = Math.round(70 + p.poreDepth * 90);
    for (let m = 0; m < rayCount; m++) {
      const mx = Math.floor(rand() * size);
      const my = Math.floor(rand() * size);
      const rLen = Math.round(8 + rand() * 14);
      const rW = Math.max(1, Math.round(1.5 + rand() * 1.5));
      const rayAmp = 0.35 + rand() * 0.5;
      for (let dy = 0; dy < rLen; dy++) {
        const taper = Math.sin((dy / Math.max(1, rLen - 1)) * Math.PI);
        const yWrap = (my + dy) % size;
        const rowOffset = yWrap * size;
        for (let dx = 0; dx < rW; dx++) {
          const xWrap = (mx + dx) % size;
          const idx = rowOffset + xWrap;
          const val = clampByte(rayAmp * taper * 255);
          if (val > ray[idx]) ray[idx] = val;
        }
      }
    }
  }

  // Seamless tapered vascular open pores — biased onto earlywood growth bands
  const poreSpan = Math.max(2, p.poreLengthMax - p.poreLengthMin);
  for (let i = 0; i < p.poreCount; i++) {
    let px = Math.floor(rand() * size);
    let py = Math.floor(rand() * size);
    if (rand() < 0.68) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const tx = Math.floor(rand() * size);
        const ty = Math.floor(rand() * size);
        if (earlywoodMask[ty * size + tx] === 1) {
          px = tx;
          py = ty;
          break;
        }
      }
    }

    const len = Math.max(5, Math.round(p.poreLengthMin + rand() * poreSpan));
    const pw = Math.max(1, Math.round(p.poreWidth * (0.75 + rand() * 0.45)));
    const poreRand = rand();
    const wobbleAmp = (rand() - 0.5) * 0.9;
    const strength = Math.min(1, (0.4 + poreRand * 0.6) * (0.48 + p.poreDepth * 0.52));
    const bumpDrop = Math.round((38 + poreRand * 52) * p.poreDepth);
    const roughBoost = Math.round((26 + poreRand * 36) * p.poreDepth);

    for (let dy = 0; dy < len; dy++) {
      const tPos = dy / Math.max(1, len - 1);
      const tipFade = Math.sin(tPos * Math.PI) * 0.68 + 0.32;
      const yWrap = (py + dy) % size;
      const rowOffset = yWrap * size;
      const xShift = Math.round(Math.sin(tPos * Math.PI) * wobbleAmp);
      for (let dx = 0; dx < pw; dx++) {
        const xWrap = (((px + dx + xShift) % size) + size) % size;
        const pIdx = rowOffset + xWrap;
        const poreByte = clampByte(strength * tipFade * 255);
        if (poreByte > pore[pIdx]) pore[pIdx] = poreByte;
        bump[pIdx] = clampByte(bump[pIdx] - bumpDrop * tipFade, 14, 224);
        rough[pIdx] = clampByte(rough[pIdx] + roughBoost * tipFade, 146, 255);
      }
    }
  }

  // Synchronized Feelwood rift cracks & organic pin-knots (EGGER ST37 Halifax Oak / ST10 Hamilton Oak)
  if (cracksStrength > 0.05) {
    const crackCount = Math.max(1, Math.round(cracksStrength * 6));
    const lenScale = size / 512;
    for (let c = 0; c < crackCount; c++) {
      let cx = rand() * size;
      const startY = Math.floor(rand() * size);
      const len = Math.round((70 + rand() * 145 * cracksStrength) * lenScale);
      const maxWidth = (1.1 + rand() * 1.5 * cracksStrength) * lenScale;
      let drift = (rand() - 0.5) * 0.15;

      for (let dy = 0; dy < len; dy++) {
        const t = dy / Math.max(1, len - 1);
        const taper = Math.sin(t * Math.PI);
        if (dy % 14 === 0) drift = (rand() - 0.5) * 0.3;
        cx += drift;
        const yWrap = (startY + dy) % size;
        const rowOffset = yWrap * size;
        const halfW = Math.max(0.7, maxWidth * taper);
        const minDx = Math.floor(-halfW);
        const maxDx = Math.ceil(halfW);

        for (let dx = minDx; dx <= maxDx; dx++) {
          const xWrap = (((Math.round(cx) + dx) % size) + size) % size;
          const distRatio = Math.min(1, Math.abs(dx) / (halfW + 0.5));
          const intensity = (1 - distRatio * 0.55) * taper * cracksStrength;
          if (intensity <= 0.04) continue;
          const idx = rowOffset + xWrap;
          const cByte = clampByte(intensity * 255);
          if (cByte > crack[idx]) crack[idx] = cByte;
          bump[idx] = clampByte(bump[idx] - Math.round(96 * intensity), 8, 224);
          rough[idx] = clampByte(rough[idx] + Math.round(66 * intensity), 146, 255);
        }
      }
    }

    // Compact dark pin-knots elongated along the grain
    const knotCount = Math.max(1, Math.round(cracksStrength * 4));
    for (let k = 0; k < knotCount; k++) {
      const kx = Math.floor(rand() * size);
      const ky = Math.floor(rand() * size);
      const rx = (2.2 + rand() * 3.2) * lenScale;
      const ry = rx * (2.5 + rand() * 1.5);
      for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
        const yWrap = (((ky + dy) % size) + size) % size;
        const rowOffset = yWrap * size;
        for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
          const d = Math.hypot(dx / rx, dy / ry);
          if (d >= 1) continue;
          const xWrap = (((kx + dx) % size) + size) % size;
          const idx = rowOffset + xWrap;
          const falloff = Math.pow(1 - d, 1.3) * cracksStrength;
          const cByte = clampByte(falloff * 230);
          if (cByte > crack[idx]) crack[idx] = cByte;
          bump[idx] = clampByte(bump[idx] - Math.round(56 * falloff), 10, 224);
          rough[idx] = clampByte(rough[idx] + Math.round(52 * falloff), 146, 255);
        }
      }
    }
  }

  const field: WoodFieldData = { tone, ray, pore, crack, bump, rough };
  woodFieldCache.set(cacheKey, field);
  return field;
}

function renderWoodChannels(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: WoodGeneratorParams,
  mode: 'color' | 'bump' | 'roughness',
  palette?: { baseColor: string; secondaryColor: string; poreColor: string },
): void {
  const field = getWoodField(size, p);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const total = size * size;

  if (mode === 'color') {
    const cHighlight = new THREE.Color(brightenWarmHex(palette!.baseColor, 1.09));
    const cMid = new THREE.Color(palette!.baseColor);
    const cLate = new THREE.Color(darkenHexColor(palette!.secondaryColor, 0.88));
    const cPore = new THREE.Color(palette!.poreColor);
    const cCrack = new THREE.Color('#211811');

    const rh = cHighlight.r * 255;
    const gh = cHighlight.g * 255;
    const bh = cHighlight.b * 255;
    const r0 = cMid.r * 255;
    const g0 = cMid.g * 255;
    const b0 = cMid.b * 255;
    const r1 = cLate.r * 255;
    const g1 = cLate.g * 255;
    const b1 = cLate.b * 255;
    const rp = cPore.r * 255;
    const gp = cPore.g * 255;
    const bp = cPore.b * 255;
    const rc = cCrack.r * 255;
    const gc = cCrack.g * 255;
    const bc = cCrack.b * 255;

    for (let i = 0; i < total; i++) {
      const tv = field.tone[i] / 255;
      let r: number;
      let g: number;
      let b: number;
      if (tv < 0.45) {
        const w = tv / 0.45;
        r = rh + (r0 - rh) * w;
        g = gh + (g0 - gh) * w;
        b = bh + (b0 - bh) * w;
      } else {
        const w = (tv - 0.45) / 0.55;
        r = r0 + (r1 - r0) * w;
        g = g0 + (g1 - g0) * w;
        b = b0 + (b1 - b0) * w;
      }

      const rayWeight = (field.ray[i] / 255) * 0.24;
      if (rayWeight > 0.005) {
        r = r + (rh - r) * rayWeight;
        g = g + (gh - g) * rayWeight;
        b = b + (bh - b) * rayWeight;
      }

      const pWeight = (field.pore[i] / 255) * 0.62;
      if (pWeight > 0.005) {
        r = r + (rp - r) * pWeight;
        g = g + (gp - g) * pWeight;
        b = b + (bp - b) * pWeight;
      }

      const cWeight = (field.crack[i] / 255) * 0.9;
      if (cWeight > 0.005) {
        r = r + (rc - r) * cWeight;
        g = g + (gc - g) * cWeight;
        b = b + (bc - b) * cWeight;
      }

      const o = i * 4;
      data[o] = clampByte(r);
      data[o + 1] = clampByte(g);
      data[o + 2] = clampByte(b);
      data[o + 3] = 255;
    }
  } else if (mode === 'bump') {
    for (let i = 0; i < total; i++) {
      const v = field.bump[i];
      const o = i * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  } else {
    for (let i = 0; i < total; i++) {
      const v = field.rough[i];
      const o = i * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

function paintColorTextureCanvas(
  def: MaterialDef,
  cfg: ResolvedSurfaceConfig,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const gen = cfg.preset.generator;
  const isWoodDecorOrNeutralPreview =
    def.pattern === 'wood' || def.id.startsWith('__preset_neutral_');
  const isWoodGen =
    gen === 'wood' && cfg.preset.generatorParams.kind === 'wood' && isWoodDecorOrNeutralPreview;
  const size = isWoodGen ? 1024 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(hashString(def.id));

  if (isWoodGen && cfg.preset.generatorParams.kind === 'wood') {
    renderWoodChannels(ctx, size, cfg.preset.generatorParams, 'color', {
      baseColor: def.color,
      secondaryColor: def.secondaryColor,
      poreColor: darkenHexColor(def.secondaryColor, 0.66),
    });
  } else {
    ctx.fillStyle = def.color;
    ctx.fillRect(0, 0, size, size);

    if (gen === 'stone' || def.pattern === 'stone') {
      // Organic marble veining
      for (let v = 0; v < 18; v++) {
        let cx = rand() * size;
        let cy = rand() * size;
        ctx.strokeStyle = def.secondaryColor;
        ctx.globalAlpha = 0.14 + rand() * 0.18;
        ctx.lineWidth = 0.8 + rand() * 2.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let s = 0; s < 14; s++) {
          cx += (rand() - 0.35) * 58;
          cy += (rand() - 0.35) * 58;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (gen === 'concrete' || def.pattern === 'concrete') {
      for (let i = 0; i < 3200; i++) {
        const px = rand() * size;
        const py = rand() * size;
        const r = 0.6 + rand() * 2.2;
        ctx.fillStyle = rand() > 0.5 ? def.secondaryColor : '#ffffff';
        ctx.globalAlpha = 0.05 + rand() * 0.09;
        ctx.fillRect(px, py, r, r);
      }
      ctx.globalAlpha = 1;
    } else if (def.pattern === 'solid') {
      // Subtle micro-matte variation so planes don't look plastic
      for (let i = 0; i < 900; i++) {
        const px = rand() * size;
        const py = rand() * size;
        ctx.fillStyle = def.secondaryColor;
        ctx.globalAlpha = 0.03;
        ctx.fillRect(px, py, 2, 2);
      }
      ctx.globalAlpha = 1;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createMaterialCanvasTexture(
  def: MaterialDef,
  cfg: ResolvedSurfaceConfig,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const isDefaultPreset = cfg.preset.id === def.texturePresetId;
  const cacheKey =
    cfg.preset.generator === 'wood' || !isDefaultPreset
      ? `${def.id}__color__${cfg.preset.id}`
      : def.id;
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  const tex = paintColorTextureCanvas(def, cfg, maxAnisotropy);
  textureCache.set(cacheKey, tex);
  return tex;
}

function finalizeLinearDataTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function applyPixelNoise(
  ctx: CanvasRenderingContext2D,
  size: number,
  amplitude: number,
  rand: () => number,
  minVal = 0,
  maxVal = 255,
): void {
  if (amplitude <= 0) return;
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const jitter = (rand() - 0.5) * amplitude;
    const v = clampByte(data[i] + jitter, minVal, maxVal);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
}

function paintWoodBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: WoodGeneratorParams,
  _rand: () => number,
): void {
  renderWoodChannels(ctx, size, p, 'bump');
}

function paintWoodNormal(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: WoodGeneratorParams,
): void {
  const field = getWoodField(size, p);
  const bump = field.bump;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const strength = 3.2;
  const inv255 = 1 / 255;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    const rowM = ym * size;
    const row0 = y * size;
    const rowP = yp * size;

    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hTL = bump[rowM + xm] * inv255;
      const hT = bump[rowM + x] * inv255;
      const hTR = bump[rowM + xp] * inv255;
      const hL = bump[row0 + xm] * inv255;
      const hR = bump[row0 + xp] * inv255;
      const hBL = bump[rowP + xm] * inv255;
      const hB = bump[rowP + x] * inv255;
      const hBR = bump[rowP + xp] * inv255;

      const dX = hTR + 2 * hR + hBR - (hTL + 2 * hL + hBL);
      const dY = hBL + 2 * hB + hBR - (hTL + 2 * hT + hTR);

      const nx = -(dX * 0.25) * strength;
      const ny = dY * 0.25 * strength;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const o = (row0 + x) * 4;
      data[o] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      data[o + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      data[o + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

function paintWoodRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: WoodGeneratorParams,
  _rand: () => number,
): void {
  renderWoodChannels(ctx, size, p, 'roughness');
}

function paintStoneBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: StoneGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  for (let v = 0; v < p.veinCount; v++) {
    let cx = rand() * size;
    let cy = rand() * size;
    const gray = clampByte(128 - (28 + rand() * 44) * p.veinContrast, 45, 124);
    ctx.strokeStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.18 + rand() * 0.22 * p.veinContrast;
    ctx.lineWidth = 0.7 + rand() * p.veinWidth;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 14; s++) {
      cx += (rand() - 0.35) * 58;
      cy += (rand() - 0.35) * 58;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  for (let i = 0; i < p.speckleDensity; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const gray = rand() > 0.5 ? 148 : 108;
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.08 + rand() * 0.1;
    ctx.fillRect(px, py, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 12, rand);
}

function paintStoneRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: StoneGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);

  for (let v = 0; v < p.veinCount; v++) {
    let cx = rand() * size;
    let cy = rand() * size;
    const delta = (rand() > 0.35 ? 1 : -1) * (40 + rand() * 45) * p.roughnessSpread;
    const gray = clampByte(baseVal + delta, 145, 255);
    ctx.strokeStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.2 + rand() * 0.2;
    ctx.lineWidth = 1.0 + rand() * p.veinWidth;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 12; s++) {
      cx += (rand() - 0.35) * 54;
      cy += (rand() - 0.35) * 54;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 60, rand, 145, 255);
}

function paintConcreteBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: ConcreteGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 65; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = p.patchScale * (0.6 + rand() * 1.1);
    const gray = rand() > 0.5 ? 142 : 114;
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.12;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < p.grainDensity; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const s = 0.7 + rand() * 2.1;
    const isPit = rand() < 0.22 * p.pitDepth;
    const gray = isPit ? clampByte(55 + rand() * 35) : rand() > 0.5 ? 156 : 102;
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = isPit ? 0.28 : 0.1 + rand() * 0.12;
    ctx.fillRect(px, py, s, s);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 42, rand);
}

function paintConcreteRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: ConcreteGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 80; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = p.patchScale * (0.7 + rand());
    const gray = clampByte(
      baseVal + (rand() - 0.45) * 90 * p.roughnessSpread,
      160,
      255,
    );
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 85, rand, 155, 255);
}

function paintPlasticBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: PlasticGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < p.stippleDensity; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const gray = rand() > 0.5 ? 142 : 114;
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.14;
    ctx.fillRect(px, py, p.stippleSize, p.stippleSize);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 18, rand);
}

function paintPlasticRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: PlasticGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < Math.round(p.stippleDensity * 0.7); i++) {
    const px = rand() * size;
    const py = rand() * size;
    const gray = clampByte(baseVal + (rand() - 0.5) * 70 * p.roughnessSpread, 175, 255);
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.15;
    ctx.fillRect(px, py, p.stippleSize, p.stippleSize);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 55, rand, 175, 255);
}

function paintGlossBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: GlossGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  const count = Math.round(35 * (p.rippleStrength * 10 + 1));
  for (let i = 0; i < count; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 18 + rand() * 34;
    const delta = Math.round(14 * p.rippleStrength * 8);
    const gray = clampByte(rand() > 0.5 ? 128 + delta : 128 - delta, 110, 146);
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.08;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.microNoise * 8, rand);
}

function paintGlossRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: GlossGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);
  applyPixelNoise(ctx, size, (p.microNoise + p.roughnessSpread) * 55, rand, 195, 255);
}

function paintSoftTouchBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: SoftTouchGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < p.microGrainDensity; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const gray = rand() > 0.5 ? 137 : 119;
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.1;
    ctx.fillRect(px, py, 1, 1);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 16, rand);
}

function paintSoftTouchRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: SoftTouchGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);
  applyPixelNoise(ctx, size, (p.noiseStrength + p.roughnessSpread) * 60, rand, 185, 255);
}

function paintGlassMirrorBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: GlassMirrorGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < p.frostDensity; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const gray = rand() > 0.5 ? 138 : 118;
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.12;
    ctx.fillRect(px, py, 1.4, 1.4);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.microNoise * 14, rand);
}

function paintGlassMirrorRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: GlassMirrorGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < Math.round(p.frostDensity * 0.6); i++) {
    const px = rand() * size;
    const py = rand() * size;
    const gray = clampByte(baseVal + (rand() - 0.5) * 80 * p.roughnessSpread, 175, 255);
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.globalAlpha = 0.14;
    ctx.fillRect(px, py, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, (p.microNoise + p.roughnessSpread) * 45, rand, 185, 255);
}

function paintMetalBump(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: MetalGeneratorParams,
  rand: () => number,
): void {
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  if (p.polished) return;

  // Fine longitudinal brushed scratches along V axis (matches longest-edge UV & anisotropyRotation: PI/2)
  for (let i = 0; i < p.scratchDensity; i++) {
    const x = rand() * size;
    const yStart = rand() * size;
    const len = size * (0.35 + rand() * 0.65);
    const delta = (32 + rand() * 48) * p.scratchContrast;
    const gray = clampByte(rand() > 0.5 ? 128 + delta : 128 - delta, 40, 216);
    ctx.strokeStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.lineWidth = p.streakWidth * (0.6 + rand() * 0.7);
    ctx.globalAlpha = 0.16 + rand() * 0.24 * p.scratchContrast;
    const dx = (rand() - 0.5) * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, yStart);
    ctx.lineTo(x + dx, yStart + len);
    ctx.stroke();
    if (yStart + len > size) {
      ctx.beginPath();
      ctx.moveTo(x, yStart - size);
      ctx.lineTo(x + dx, yStart + len - size);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 12, rand);
}

function paintMetalRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: MetalGeneratorParams,
  rand: () => number,
): void {
  const baseVal = Math.round(NORMALIZED_ROUGHNESS_CENTER * 255);
  ctx.fillStyle = `rgb(${baseVal}, ${baseVal}, ${baseVal})`;
  ctx.fillRect(0, 0, size, size);

  if (p.polished) return;

  for (let i = 0; i < Math.round(p.scratchDensity * 0.75); i++) {
    const x = rand() * size;
    const yStart = rand() * size;
    const len = size * (0.4 + rand() * 0.6);
    const shift = (rand() - 0.45) * 130 * p.roughnessSpread;
    const gray = clampByte(baseVal + shift, 155, 255);
    ctx.strokeStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.lineWidth = p.streakWidth * (0.7 + rand() * 0.8);
    ctx.globalAlpha = 0.18 + rand() * 0.2;
    ctx.beginPath();
    ctx.moveTo(x, yStart);
    ctx.lineTo(x, yStart + len);
    ctx.stroke();
    if (yStart + len > size) {
      ctx.beginPath();
      ctx.moveTo(x, yStart - size);
      ctx.lineTo(x, yStart + len - size);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  applyPixelNoise(ctx, size, p.noiseStrength * 45, rand, 165, 255);
}

export function createSurfaceBumpTexture(
  params: SurfaceGeneratorParams,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const paramHash = hashGeneratorParams(params);
  const key = `${params.kind}__bump__${paramHash}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = params.kind === 'wood' ? 1024 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(hashString(`${params.kind}__${paramHash}`));

  switch (params.kind) {
    case 'wood':
      paintWoodBump(ctx, size, params, rand);
      break;
    case 'stone':
      paintStoneBump(ctx, size, params, rand);
      break;
    case 'concrete':
      paintConcreteBump(ctx, size, params, rand);
      break;
    case 'plastic':
      paintPlasticBump(ctx, size, params, rand);
      break;
    case 'gloss':
      paintGlossBump(ctx, size, params, rand);
      break;
    case 'soft-touch':
      paintSoftTouchBump(ctx, size, params, rand);
      break;
    case 'glass-mirror':
      paintGlassMirrorBump(ctx, size, params, rand);
      break;
    case 'metal':
      paintMetalBump(ctx, size, params, rand);
      break;
  }

  const tex = finalizeLinearDataTexture(canvas, maxAnisotropy);
  textureCache.set(key, tex);
  return tex;
}

export function createSurfaceRoughnessTexture(
  params: SurfaceGeneratorParams,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const paramHash = hashGeneratorParams(params);
  const key = `${params.kind}__roughness__${paramHash}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = params.kind === 'wood' ? 1024 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(hashString(`${params.kind}__${paramHash}`));

  switch (params.kind) {
    case 'wood':
      paintWoodRoughness(ctx, size, params, rand);
      break;
    case 'stone':
      paintStoneRoughness(ctx, size, params, rand);
      break;
    case 'concrete':
      paintConcreteRoughness(ctx, size, params, rand);
      break;
    case 'plastic':
      paintPlasticRoughness(ctx, size, params, rand);
      break;
    case 'gloss':
      paintGlossRoughness(ctx, size, params, rand);
      break;
    case 'soft-touch':
      paintSoftTouchRoughness(ctx, size, params, rand);
      break;
    case 'glass-mirror':
      paintGlassMirrorRoughness(ctx, size, params, rand);
      break;
    case 'metal':
      paintMetalRoughness(ctx, size, params, rand);
      break;
  }

  const tex = finalizeLinearDataTexture(canvas, maxAnisotropy);
  textureCache.set(key, tex);
  return tex;
}

export function createSurfaceNormalTexture(
  params: WoodGeneratorParams,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const paramHash = hashGeneratorParams(params);
  const key = `${params.kind}__normal__${paramHash}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  paintWoodNormal(ctx, size, params);

  const tex = finalizeLinearDataTexture(canvas, maxAnisotropy);
  textureCache.set(key, tex);
  return tex;
}

function configurePhotoSheetTexture(
  tex: THREE.Texture,
  sheetWidthMm: number,
  sheetLengthMm: number,
  maxAnisotropy: number,
  isColor: boolean,
): void {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.MirroredRepeatWrapping;
  tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.repeat.set(
    800 / Math.max(1, sheetWidthMm),
    800 / Math.max(1, sheetLengthMm),
  );
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
}

function buildPhotoPbrBundle(
  source: ImageBitmap | HTMLImageElement,
  sheetLengthMm: number,
  sheetWidthMm: number,
  maxAnisotropy: number,
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  vramMb: number;
} {
  const srcW = Math.max(
    1,
    'naturalWidth' in source ? source.naturalWidth || source.width : source.width,
  );
  const srcH = Math.max(
    1,
    'naturalHeight' in source ? source.naturalHeight || source.height : source.height,
  );

  // Align grain along V (long sheet axis) when landscape photo is applied to portrait board sheet
  const rotate90 = sheetLengthMm >= sheetWidthMm && srcW > srcH;
  const orientedW = rotate90 ? srcH : srcW;
  const orientedH = rotate90 ? srcW : srcH;

  const MAX_COLOR_DIM = 2048;
  const colorScale = Math.min(1, MAX_COLOR_DIM / Math.max(orientedW, orientedH));
  const outW = Math.max(64, Math.round(orientedW * colorScale));
  const outH = Math.max(64, Math.round(orientedH * colorScale));

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = outW;
  colorCanvas.height = outH;
  const colorCtx = colorCanvas.getContext('2d');
  if (!colorCtx) {
    throw new Error('Canvas 2D контекст недоступен');
  }
  colorCtx.save();
  if (rotate90) {
    colorCtx.translate(outW, 0);
    colorCtx.rotate(Math.PI / 2);
    colorCtx.drawImage(source, 0, 0, outH, outW);
  } else {
    colorCtx.drawImage(source, 0, 0, outW, outH);
  }
  colorCtx.restore();

  // Compute synchronous normalMap & roughnessMap at max 1024px long side (~4x faster + 75% less PBR VRAM)
  const MAX_PBR_DIM = 1024;
  const pbrScale = Math.min(1, MAX_PBR_DIM / Math.max(outW, outH));
  const pbrW = Math.max(64, Math.round(outW * pbrScale));
  const pbrH = Math.max(64, Math.round(outH * pbrScale));

  const pbrSrcCanvas = document.createElement('canvas');
  pbrSrcCanvas.width = pbrW;
  pbrSrcCanvas.height = pbrH;
  const pbrSrcCtx = pbrSrcCanvas.getContext('2d')!;
  pbrSrcCtx.imageSmoothingEnabled = true;
  pbrSrcCtx.imageSmoothingQuality = 'high';
  pbrSrcCtx.drawImage(colorCanvas, 0, 0, pbrW, pbrH);
  const srcPixels = pbrSrcCtx.getImageData(0, 0, pbrW, pbrH).data;

  const total = pbrW * pbrH;
  const lum = new Float32Array(total);
  const inv255 = 1 / 255;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    lum[i] = (0.299 * srcPixels[o] + 0.587 * srcPixels[o + 1] + 0.114 * srcPixels[o + 2]) * inv255;
  }

  // O(N) separable box blur (clamped edges matching MirroredRepeatWrapping zero boundary slope)
  const radius = 6;
  const winSize = radius * 2 + 1;
  const tmpBlur = new Float32Array(total);
  for (let y = 0; y < pbrH; y++) {
    const row = y * pbrW;
    let sum = 0;
    for (let dx = -radius; dx <= radius; dx++) {
      sum += lum[row + Math.max(0, Math.min(pbrW - 1, dx))];
    }
    tmpBlur[row] = sum / winSize;
    for (let x = 1; x < pbrW; x++) {
      const addIdx = Math.min(pbrW - 1, x + radius);
      const subIdx = Math.max(0, x - radius - 1);
      sum += lum[row + addIdx] - lum[row + subIdx];
      tmpBlur[row + x] = sum / winSize;
    }
  }

  const localMean = new Float32Array(total);
  for (let x = 0; x < pbrW; x++) {
    let sum = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      sum += tmpBlur[Math.max(0, Math.min(pbrH - 1, dy)) * pbrW + x];
    }
    localMean[x] = sum / winSize;
    for (let y = 1; y < pbrH; y++) {
      const addIdx = Math.min(pbrH - 1, y + radius);
      const subIdx = Math.max(0, y - radius - 1);
      sum += tmpBlur[addIdx * pbrW + x] - tmpBlur[subIdx * pbrW + x];
      localMean[y * pbrW + x] = sum / winSize;
    }
  }

  const heightField = new Float32Array(total);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = pbrW;
  roughCanvas.height = pbrH;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(pbrW, pbrH);
  const roughData = roughImg.data;
  const baseRoughByte = NORMALIZED_ROUGHNESS_CENTER * 255;

  for (let i = 0; i < total; i++) {
    const l = lum[i];
    const m = localMean[i];
    const highPass = l - m;
    const poreDip = Math.max(0, m - l);
    const darkCrack = Math.max(0, 0.44 - l);
    const cavity = Math.max(poreDip * 1.35, darkCrack * 1.65);
    const ridge = Math.max(0, highPass) * 0.75;

    heightField[i] = Math.max(0, Math.min(1, 0.75 + ridge - cavity));

    // Matte deep pores/cracks, soft satin highlights on raised fiber ridges
    const rDelta = cavity * 62 - ridge * 190 - highPass * 42;
    const rByte = clampByte(baseRoughByte * 0.94 + rDelta, 155, 255);
    const o = i * 4;
    roughData[o] = rByte;
    roughData[o + 1] = rByte;
    roughData[o + 2] = rByte;
    roughData[o + 3] = 255;
  }
  roughCtx.putImageData(roughImg, 0, 0);

  // Tangent-space normalMap via clamped 3x3 Sobel
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = pbrW;
  normalCanvas.height = pbrH;
  const normalCtx = normalCanvas.getContext('2d')!;
  const normalImg = normalCtx.createImageData(pbrW, pbrH);
  const normalData = normalImg.data;
  const normalStrength = 2.75;

  for (let y = 0; y < pbrH; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(pbrH - 1, y + 1);
    const rowM = ym * pbrW;
    const row0 = y * pbrW;
    const rowP = yp * pbrW;

    for (let x = 0; x < pbrW; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(pbrW - 1, x + 1);

      const hTL = heightField[rowM + xm];
      const hT = heightField[rowM + x];
      const hTR = heightField[rowM + xp];
      const hL = heightField[row0 + xm];
      const hR = heightField[row0 + xp];
      const hBL = heightField[rowP + xm];
      const hB = heightField[rowP + x];
      const hBR = heightField[rowP + xp];

      const dX = hTR + 2 * hR + hBR - (hTL + 2 * hL + hBL);
      const dY = hBL + 2 * hB + hBR - (hTL + 2 * hT + hTR);

      const nx = -(dX * 0.25) * normalStrength;
      const ny = dY * 0.25 * normalStrength;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const o = (row0 + x) * 4;
      normalData[o] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      normalData[o + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      normalData[o + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      normalData[o + 3] = 255;
    }
  }
  normalCtx.putImageData(normalImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  configurePhotoSheetTexture(map, sheetWidthMm, sheetLengthMm, maxAnisotropy, true);
  configurePhotoSheetTexture(normalMap, sheetWidthMm, sheetLengthMm, maxAnisotropy, false);
  configurePhotoSheetTexture(roughnessMap, sheetWidthMm, sheetLengthMm, maxAnisotropy, false);

  const colorBytes = outW * outH * 4 * 1.333;
  const pbrBytes = pbrW * pbrH * 4 * 1.333 * 2;
  const vramMb = Number(((colorBytes + pbrBytes) / (1024 * 1024)).toFixed(1));

  return { map, normalMap, roughnessMap, vramMb };
}

export const sharedSectionClipPlanes: THREE.Plane[] = [
  new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6),
];

export const sectionShaderUniforms = {
  uSectionAnyEnabled: { value: 0 },
  uLocalCutEnabled: { value: 0 },
  uLocalCutShape: { value: 0 }, // 0: sphere, 1: box, 2: cylinder
  uLocalCutCenter: { value: new THREE.Vector3(0, 0, 0) },
  uLocalCutRadius: { value: 0.45 },
};

export function patchMaterialForSection<T extends THREE.Material>(mat: T): T {
  mat.clippingPlanes = sharedSectionClipPlanes;
  mat.clipShadows = true;
  if (!mat.transparent && !(mat instanceof THREE.LineBasicMaterial)) {
    mat.userData.isSectionPatchedOpaque = true;
    mat.side =
      sectionShaderUniforms.uSectionAnyEnabled.value > 0.5
        ? THREE.DoubleSide
        : THREE.FrontSide;
  }
  mat.customProgramCacheKey = () => 'pro100_section_v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSectionAnyEnabled = sectionShaderUniforms.uSectionAnyEnabled;
    shader.uniforms.uLocalCutEnabled = sectionShaderUniforms.uLocalCutEnabled;
    shader.uniforms.uLocalCutShape = sectionShaderUniforms.uLocalCutShape;
    shader.uniforms.uLocalCutCenter = sectionShaderUniforms.uLocalCutCenter;
    shader.uniforms.uLocalCutRadius = sectionShaderUniforms.uLocalCutRadius;

    shader.vertexShader =
      'varying vec3 vProWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvProWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );

    shader.fragmentShader =
      'uniform float uSectionAnyEnabled;\n' +
      'uniform float uLocalCutEnabled;\n' +
      'uniform float uLocalCutShape;\n' +
      'uniform vec3 uLocalCutCenter;\n' +
      'uniform float uLocalCutRadius;\n' +
      'varying vec3 vProWorldPos;\n' +
      shader.fragmentShader
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
        if (uLocalCutEnabled > 0.5) {
          vec3 dCut = vProWorldPos - uLocalCutCenter;
          bool insideCut = false;
          if (uLocalCutShape < 0.5) {
            insideCut = length(dCut) < uLocalCutRadius;
          } else if (uLocalCutShape < 1.5) {
            insideCut = max(max(abs(dCut.x), abs(dCut.y)), abs(dCut.z)) < uLocalCutRadius;
          } else {
            insideCut = (length(dCut.xz) < uLocalCutRadius) && (abs(dCut.y) < uLocalCutRadius);
          }
          if (insideCut) discard;
        }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        if (uSectionAnyEnabled > 0.5 && !gl_FrontFacing) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.78, 0.72), 0.36);
        }`,
        );
  };
  return mat;
}

export function createSectionHatchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const key = '__pro100_section_hatch_45';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.2;
  const step = 16;
  for (let offset = -size; offset < size * 2; offset += step) {
    ctx.beginPath();
    ctx.moveTo(offset, size);
    ctx.lineTo(offset + size, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}

interface ResolvedSurfaceConfig {
  preset: TexturePresetDef;
  effectiveBumpScale: number;
  effectiveNormalScale: number;
  effectivePhotoNormalScale: number;
  effectiveRoughness: number;
  scalarRoughnessWithMap: number;
  metalness: number;
  usesPhysicalMaterial: boolean;
  usesNormalMap: boolean;
  hasBumpMap: boolean;
  hasRoughnessMap: boolean;
}

function resolveSurfaceConfig(
  def: MaterialDef,
  override?: MaterialSurfaceOverride,
): ResolvedSurfaceConfig {
  const presetId = override?.texturePresetId ?? def.texturePresetId;
  const preset = TEXTURE_PRESET_MAP[presetId] ?? TEXTURE_PRESET_MAP['plastic-matte'];
  const bumpMult = override?.bumpMultiplier ?? def.bumpMultiplier;
  const roughMult = override?.roughnessMultiplier ?? def.roughnessMultiplier;

  const effectiveBumpScale = Math.max(0, preset.baseBumpScale * bumpMult);
  const effectiveRoughness = Math.max(0.04, Math.min(0.98, preset.baseRoughness * roughMult));
  const isPolishedMirror =
    (preset.generator === 'metal' && preset.generatorParams.kind === 'metal' && preset.generatorParams.polished) ||
    preset.id === 'mirror-clear';
  const hasBumpMap = effectiveBumpScale > 0 && preset.baseBumpScale > 0;
  const usesNormalMap = preset.generatorParams.kind === 'wood';
  const effectiveNormalScale = hasBumpMap ? Math.max(0, effectiveBumpScale * 55) : 0;
  const effectivePhotoNormalScale = hasBumpMap
    ? Math.max(0.28, Math.min(2.8, effectiveBumpScale * 58))
    : 0;
  const hasRoughnessMap = !isPolishedMirror;
  const scalarRoughnessWithMap = hasRoughnessMap
    ? Math.max(0.04, Math.min(1.0, effectiveRoughness / NORMALIZED_ROUGHNESS_CENTER))
    : effectiveRoughness;

  const usesPhysicalMaterial =
    Boolean(preset.isGlass) ||
    preset.id === 'mirror-clear' ||
    preset.generator === 'gloss' ||
    (preset.anisotropy ?? 0) > 0;

  // Preserve meaningful explicit metalness from decor config; only use metalnessHint
  // when preset is metallic/mirror and decor config is non-metallic.
  const isMetallicPreset = preset.generator === 'metal' || preset.id === 'mirror-clear';
  const metalness =
    isMetallicPreset && def.metalness < 0.2 && preset.metalnessHint !== undefined
      ? preset.metalnessHint
      : def.metalness;

  return {
    preset,
    effectiveBumpScale,
    effectiveNormalScale,
    effectivePhotoNormalScale,
    effectiveRoughness,
    scalarRoughnessWithMap,
    metalness,
    usesPhysicalMaterial,
    usesNormalMap,
    hasBumpMap,
    hasRoughnessMap,
  };
}

function createMaterialFromSurface(
  colorHex: string,
  colorMap: THREE.Texture | null,
  cfg: ResolvedSurfaceConfig,
  maxAnisotropy: number,
  applySectionPatch = true,
  photoOverrideMaps?: { normalMap: THREE.Texture; roughnessMap: THREE.Texture } | null,
): THREE.Material {
  const { preset } = cfg;
  let normalTex: THREE.Texture | null = null;
  let normalScaleVal = 0;
  let bumpTex: THREE.Texture | null = null;
  let roughnessTex: THREE.Texture | null = null;

  if (photoOverrideMaps) {
    if (cfg.hasBumpMap) {
      normalTex = photoOverrideMaps.normalMap;
      normalScaleVal = cfg.effectivePhotoNormalScale;
    }
    if (cfg.hasRoughnessMap) {
      roughnessTex = photoOverrideMaps.roughnessMap;
    }
  } else {
    if (cfg.hasBumpMap) {
      if (cfg.usesNormalMap && preset.generatorParams.kind === 'wood') {
        normalTex = createSurfaceNormalTexture(preset.generatorParams, maxAnisotropy);
        normalScaleVal = cfg.effectiveNormalScale;
      } else {
        bumpTex = createSurfaceBumpTexture(preset.generatorParams, maxAnisotropy);
      }
    }
    if (cfg.hasRoughnessMap) {
      roughnessTex = createSurfaceRoughnessTexture(preset.generatorParams, maxAnisotropy);
    }
  }

  if (cfg.usesPhysicalMaterial) {
    const physParams: THREE.MeshPhysicalMaterialParameters = {
      ...(colorMap ? { map: colorMap } : { color: new THREE.Color(colorHex) }),
      ...(normalTex
        ? {
            normalMap: normalTex,
            normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
          }
        : {}),
      ...(bumpTex ? { bumpMap: bumpTex, bumpScale: cfg.effectiveBumpScale } : {}),
      ...(roughnessTex ? { roughnessMap: roughnessTex } : {}),
      roughness: cfg.scalarRoughnessWithMap,
      metalness: cfg.metalness,
      ...(preset.clearcoat !== undefined ? { clearcoat: preset.clearcoat } : {}),
      ...(preset.clearcoatRoughness !== undefined
        ? { clearcoatRoughness: preset.clearcoatRoughness }
        : {}),
      ...(preset.anisotropy !== undefined ? { anisotropy: preset.anisotropy } : {}),
      ...(preset.anisotropyRotation !== undefined
        ? { anisotropyRotation: preset.anisotropyRotation }
        : {}),
    };

    if (preset.isGlass) {
      physParams.color = new THREE.Color(colorHex);
      delete physParams.map;
      physParams.transmission = preset.transmission ?? 0.72;
      physParams.ior = preset.ior ?? 1.5;
      physParams.thickness = preset.thickness ?? 0.008;
      physParams.attenuationColor = new THREE.Color(colorHex);
      physParams.attenuationDistance = 0.35;
      physParams.transparent = true;
      physParams.opacity = preset.opacity ?? 0.88;
      physParams.depthWrite = false;
    }

    const rawMat = new THREE.MeshPhysicalMaterial(physParams);
    const mat = applySectionPatch ? patchMaterialForSection(rawMat) : rawMat;
    mat.userData.baseColorHex = colorHex;
    mat.userData.presetId = preset.id;
    return mat;
  }

  const stdParams: THREE.MeshStandardMaterialParameters = {
    ...(colorMap ? { map: colorMap } : { color: new THREE.Color(colorHex) }),
    ...(normalTex
      ? {
          normalMap: normalTex,
          normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
        }
      : {}),
    ...(bumpTex ? { bumpMap: bumpTex, bumpScale: cfg.effectiveBumpScale } : {}),
    ...(roughnessTex ? { roughnessMap: roughnessTex } : {}),
    roughness: cfg.scalarRoughnessWithMap,
    metalness: cfg.metalness,
  };
  const rawMat = new THREE.MeshStandardMaterial(stdParams);
  const mat = applySectionPatch ? patchMaterialForSection(rawMat) : rawMat;
  mat.userData.baseColorHex = colorHex;
  mat.userData.presetId = preset.id;
  return mat;
}

export function createPreviewSurfaceMaterial(
  def: MaterialDef,
  override?: MaterialSurfaceOverride,
  maxAnisotropy = 4,
): { material: THREE.Material; sharedColorMap: boolean; colorMap: THREE.CanvasTexture | null } {
  const cfg = resolveSurfaceConfig(def, override);
  const needsColorMap =
    !cfg.preset.isGlass && cfg.preset.id !== 'mirror-clear' && cfg.preset.generator !== 'metal';
  const colorMap = needsColorMap ? createMaterialCanvasTexture(def, cfg, maxAnisotropy) : null;
  const material = createMaterialFromSurface(def.color, colorMap, cfg, maxAnisotropy, false);
  return { material, sharedColorMap: Boolean(colorMap), colorMap };
}

export function createNeutralPresetPreviewMaterial(
  presetId: TexturePresetDef['id'],
  maxAnisotropy = 4,
): { material: THREE.Material; transientColorMap: THREE.CanvasTexture | null } {
  const preset = TEXTURE_PRESET_MAP[presetId] ?? TEXTURE_PRESET_MAP['plastic-matte'];
  const neutralPattern: MaterialDef['pattern'] =
    preset.generator === 'wood'
      ? 'wood'
      : preset.generator === 'stone'
        ? 'stone'
        : preset.generator === 'concrete'
          ? 'concrete'
          : preset.generator === 'metal'
            ? 'metal'
            : preset.isGlass
              ? 'glass'
              : 'solid';

  const neutralDef: MaterialDef = {
    id: `__preset_neutral_${preset.id}`,
    name: preset.name,
    category: 'ldsp',
    categoryLabel: '',
    color: '#A4A8AE',
    secondaryColor: '#828790',
    pattern: neutralPattern,
    texturePresetId: preset.id,
    bumpMultiplier: 1,
    roughnessMultiplier: 1,
    metalness: preset.metalnessHint ?? 0.04,
    defaultPricePerSqm: 0,
  };

  const cfg = resolveSurfaceConfig(neutralDef);
  const needsColorMap =
    !preset.isGlass && preset.id !== 'mirror-clear' && preset.generator !== 'metal';
  const transientColorMap = needsColorMap
    ? paintColorTextureCanvas(neutralDef, cfg, maxAnisotropy)
    : null;
  const material = createMaterialFromSurface(
    neutralDef.color,
    transientColorMap,
    cfg,
    maxAnisotropy,
    false,
  );
  return { material, transientColorMap };
}

export function setMaterialSurfaceOverrides(
  nextOverrides: Record<string, MaterialSurfaceOverride>,
): void {
  const prevOverrides = surfaceOverrides;
  surfaceOverrides = { ...nextOverrides };

  const affectedIds = new Set([...Object.keys(prevOverrides), ...Object.keys(nextOverrides)]);
  for (const materialId of affectedIds) {
    const cachedMat = materialCache.get(materialId);
    if (!cachedMat) continue;

    const def = MATERIAL_MAP[materialId];
    if (!def) continue;

    const prevCfg = resolveSurfaceConfig(def, prevOverrides[materialId]);
    const nextCfg = resolveSurfaceConfig(def, nextOverrides[materialId]);
    const maxAniso = materialAnisotropyMap.get(materialId) ?? 4;

    const samePreset = prevCfg.preset.id === nextCfg.preset.id;
    const sameClass = prevCfg.usesPhysicalMaterial === nextCfg.usesPhysicalMaterial;
    const sameBumpState =
      prevCfg.hasBumpMap === nextCfg.hasBumpMap &&
      prevCfg.usesNormalMap === nextCfg.usesNormalMap;

    if (samePreset && sameClass && sameBumpState) {
      const std = cachedMat as THREE.MeshStandardMaterial;
      std.roughness = nextCfg.scalarRoughnessWithMap;
      const photoActive = activeRealisticMode && realisticPhotoCache.has(materialId);
      if (nextCfg.hasBumpMap) {
        if (photoActive || nextCfg.usesNormalMap) {
          const ns = photoActive ? nextCfg.effectivePhotoNormalScale : nextCfg.effectiveNormalScale;
          std.normalScale?.set(ns, ns);
        } else {
          std.bumpScale = nextCfg.effectiveBumpScale;
        }
      }
      std.metalness = nextCfg.metalness;
      continue;
    }

    // Preset or material class or bump/normal attachment changed — rebuild material cleanly
    // while keeping shared procedural maps in textureCache untouched.
    cachedMat.dispose();
    materialCache.delete(materialId);
    materialAnisotropyMap.set(materialId, maxAniso);
  }
}

function disposePhotoEntry(entry: RealisticPhotoEntry): void {
  entry.map.dispose();
  entry.normalMap.dispose();
  entry.roughnessMap.dispose();
}

function applyMapToCachedMaterial(materialId: string, maxAnisotropy: number): void {
  const cachedMat = materialCache.get(materialId);
  if (!cachedMat) return;
  const def = MATERIAL_MAP[materialId];
  if (!def) return;
  const cfg = resolveSurfaceConfig(def, surfaceOverrides[def.id]);
  if (cfg.preset.isGlass || cfg.preset.id === 'mirror-clear') return;

  const std = cachedMat as THREE.MeshStandardMaterial;
  const photoEntry = activeRealisticMode ? realisticPhotoCache.get(materialId) : undefined;
  let dirty = false;

  if (photoEntry) {
    if (std.map !== photoEntry.map) {
      std.map = photoEntry.map;
      std.color.setHex(0xffffff);
      dirty = true;
    }
    const targetNormal = cfg.hasBumpMap ? photoEntry.normalMap : null;
    if (std.normalMap !== targetNormal) {
      std.normalMap = targetNormal;
      dirty = true;
    }
    if (targetNormal) {
      std.normalScale?.set(cfg.effectivePhotoNormalScale, cfg.effectivePhotoNormalScale);
    }
    if (std.bumpMap !== null) {
      std.bumpMap = null;
      std.bumpScale = 0;
      dirty = true;
    }
    const targetRough = cfg.hasRoughnessMap ? photoEntry.roughnessMap : null;
    if (std.roughnessMap !== targetRough) {
      std.roughnessMap = targetRough;
      dirty = true;
    }
  } else {
    const needsColorMap = cfg.preset.generator !== 'metal';
    const procTex = needsColorMap ? createMaterialCanvasTexture(def, cfg, maxAnisotropy) : null;
    if (std.map !== procTex) {
      std.map = procTex;
      if (needsColorMap) std.color.setHex(0xffffff);
      else std.color.set(def.color);
      dirty = true;
    }

    const wantNormal =
      cfg.hasBumpMap && cfg.usesNormalMap && cfg.preset.generatorParams.kind === 'wood'
        ? createSurfaceNormalTexture(cfg.preset.generatorParams, maxAnisotropy)
        : null;
    const wantBump =
      cfg.hasBumpMap && !cfg.usesNormalMap
        ? createSurfaceBumpTexture(cfg.preset.generatorParams, maxAnisotropy)
        : null;
    const wantRough = cfg.hasRoughnessMap
      ? createSurfaceRoughnessTexture(cfg.preset.generatorParams, maxAnisotropy)
      : null;

    if (std.normalMap !== wantNormal) {
      std.normalMap = wantNormal;
      dirty = true;
    }
    if (wantNormal) {
      std.normalScale?.set(cfg.effectiveNormalScale, cfg.effectiveNormalScale);
    }
    if (std.bumpMap !== wantBump) {
      std.bumpMap = wantBump;
      dirty = true;
    }
    std.bumpScale = wantBump ? cfg.effectiveBumpScale : 0;
    if (std.roughnessMap !== wantRough) {
      std.roughnessMap = wantRough;
      dirty = true;
    }
  }

  std.roughness = cfg.scalarRoughnessWithMap;
  if (dirty) {
    std.needsUpdate = true;
  }
}

export function getLoadedRealisticVramStats(): { loadedCount: number; totalMb: number } {
  let totalMb = 0;
  realisticPhotoCache.forEach((entry) => {
    totalMb += entry.vramMb || entry.meta.approxVramMb || 0;
  });
  return {
    loadedCount: realisticPhotoCache.size,
    totalMb: Number(totalMb.toFixed(1)),
  };
}

export function syncRealisticPhotoSheetsForScene(
  isRealistic: boolean,
  activeMaterialIds: string[],
  maxAnisotropy: number,
  onUpdated?: () => void,
): void {
  activeRealisticMode = isRealistic;

  if (!isRealistic) {
    if (realisticPhotoCache.size > 0 || loadingPhotoIds.size > 0) {
      const prevIds = Array.from(realisticPhotoCache.keys());
      realisticPhotoCache.forEach((entry) => disposePhotoEntry(entry));
      realisticPhotoCache.clear();
      loadingPhotoIds.clear();
      for (const id of prevIds) {
        applyMapToCachedMaterial(id, maxAnisotropy);
      }
      onUpdated?.();
    }
    return;
  }

  const activeSet = new Set(activeMaterialIds);
  let mutated = false;

  // Unload sheets no longer present in the scene or whose source file/type changed
  for (const [matId, entry] of Array.from(realisticPhotoCache.entries())) {
    const latestMeta = getEffectivePhotoSheetMeta(matId);
    if (
      !activeSet.has(matId) ||
      !latestMeta ||
      Boolean(latestMeta.isBuiltin) !== Boolean(entry.meta.isBuiltin) ||
      latestMeta.imageWidth !== entry.meta.imageWidth ||
      latestMeta.imageHeight !== entry.meta.imageHeight ||
      latestMeta.fileName !== entry.meta.fileName
    ) {
      disposePhotoEntry(entry);
      realisticPhotoCache.delete(matId);
      applyMapToCachedMaterial(matId, maxAnisotropy);
      mutated = true;
    } else if (
      latestMeta.sheetWidthMm !== entry.meta.sheetWidthMm ||
      latestMeta.sheetLengthMm !== entry.meta.sheetLengthMm
    ) {
      entry.meta = latestMeta;
      const repX = 800 / Math.max(1, latestMeta.sheetWidthMm);
      const repY = 800 / Math.max(1, latestMeta.sheetLengthMm);
      entry.map.repeat.set(repX, repY);
      entry.normalMap.repeat.set(repX, repY);
      entry.roughnessMap.repeat.set(repX, repY);
      entry.map.needsUpdate = true;
      entry.normalMap.needsUpdate = true;
      entry.roughnessMap.needsUpdate = true;
      mutated = true;
    } else {
      applyMapToCachedMaterial(matId, maxAnisotropy);
    }
  }

  if (mutated) {
    onUpdated?.();
  }

  // Lazy-load only materials actually visible in the scene that have a user or built-in photo sheet
  for (const matId of activeSet) {
    if (realisticPhotoCache.has(matId) || loadingPhotoIds.has(matId)) continue;
    const meta = getEffectivePhotoSheetMeta(matId);
    if (!meta) continue;

    loadingPhotoIds.add(matId);
    void (async () => {
      try {
        let blob: Blob | null = null;
        if (meta.isBuiltin) {
          const url = MATERIAL_MAP[matId]?.builtinPhotoUrl;
          if (!url) return;
          const response = await fetch(url);
          if (!response.ok) return;
          blob = await response.blob();
        } else {
          blob = await loadPhotoSheetBlob(matId);
        }
        if (!blob || !activeRealisticMode) return;

        const currentMeta = getEffectivePhotoSheetMeta(matId) ?? meta;
        let bundle: ReturnType<typeof buildPhotoPbrBundle>;

        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(blob);
          try {
            if (!activeRealisticMode) return;
            bundle = buildPhotoPbrBundle(
              bmp,
              currentMeta.sheetLengthMm,
              currentMeta.sheetWidthMm,
              maxAnisotropy,
            );
          } finally {
            bmp.close();
          }
        } else {
          const objUrl = URL.createObjectURL(blob);
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => {
              URL.revokeObjectURL(objUrl);
              resolve(el);
            };
            el.onerror = () => {
              URL.revokeObjectURL(objUrl);
              reject(new Error('Image decode failed'));
            };
            el.src = objUrl;
          });
          if (!activeRealisticMode) return;
          bundle = buildPhotoPbrBundle(
            img,
            currentMeta.sheetLengthMm,
            currentMeta.sheetWidthMm,
            maxAnisotropy,
          );
        }

        if (!activeRealisticMode) {
          bundle.map.dispose();
          bundle.normalMap.dispose();
          bundle.roughnessMap.dispose();
          return;
        }

        const old = realisticPhotoCache.get(matId);
        if (old) disposePhotoEntry(old);
        realisticPhotoCache.set(matId, {
          map: bundle.map,
          normalMap: bundle.normalMap,
          roughnessMap: bundle.roughnessMap,
          meta: currentMeta,
          vramMb: bundle.vramMb,
        });
        applyMapToCachedMaterial(matId, maxAnisotropy);
        onUpdated?.();
      } catch {
        // ignore decode/fetch errors silently and keep procedural fallback
      } finally {
        loadingPhotoIds.delete(matId);
      }
    })();
  }
}

export function getFurnitureMaterial(materialId: string, maxAnisotropy: number): THREE.Material {
  materialAnisotropyMap.set(materialId, maxAnisotropy);
  const cached = materialCache.get(materialId);
  if (cached) return cached;

  const def = MATERIAL_MAP[materialId] ?? MATERIAL_MAP['ldsp-white'];
  const cfg = resolveSurfaceConfig(def, surfaceOverrides[def.id]);
  const photoEntry = activeRealisticMode ? realisticPhotoCache.get(def.id) : undefined;
  const colorTex =
    cfg.preset.isGlass || cfg.preset.id === 'mirror-clear'
      ? null
      : photoEntry?.map ??
        (cfg.preset.generator === 'metal'
          ? null
          : createMaterialCanvasTexture(def, cfg, maxAnisotropy));

  const photoOverrideMaps =
    photoEntry && !cfg.preset.isGlass && cfg.preset.id !== 'mirror-clear'
      ? { normalMap: photoEntry.normalMap, roughnessMap: photoEntry.roughnessMap }
      : null;

  const mat = createMaterialFromSurface(
    def.color,
    colorTex,
    cfg,
    maxAnisotropy,
    true,
    photoOverrideMaps,
  );
  materialCache.set(materialId, mat);
  return mat;
}

export function getSharedAccentMaterial(
  key: 'chrome' | 'dark-steel' | 'oven-glass' | 'hdf' | 'aluminum' | 'sink-steel',
): THREE.Material {
  const cacheKey = `__shared_${key}`;
  const existing = materialCache.get(cacheKey);
  if (existing) return existing;

  const accentAnisotropy = 4;
  let mat: THREE.Material;

  switch (key) {
    case 'chrome': {
      const preset = TEXTURE_PRESET_MAP['metal-chrome'];
      const virtualDef: MaterialDef = {
        id: cacheKey,
        name: 'Chrome',
        category: 'metal',
        categoryLabel: 'Металл',
        color: '#D8DDE2',
        secondaryColor: '#D8DDE2',
        pattern: 'metal',
        texturePresetId: preset.id,
        bumpMultiplier: 1,
        roughnessMultiplier: 1,
        metalness: 0.92,
        defaultPricePerSqm: 0,
      };
      mat = createMaterialFromSurface(
        virtualDef.color,
        null,
        resolveSurfaceConfig(virtualDef),
        accentAnisotropy,
      );
      break;
    }
    case 'sink-steel': {
      const preset = TEXTURE_PRESET_MAP['stainless-brushed'];
      const virtualDef: MaterialDef = {
        id: cacheKey,
        name: 'Sink Steel',
        category: 'metal',
        categoryLabel: 'Металл',
        color: '#B8BFC6',
        secondaryColor: '#B8BFC6',
        pattern: 'metal',
        texturePresetId: preset.id,
        bumpMultiplier: 1,
        roughnessMultiplier: 1,
        metalness: 0.85,
        defaultPricePerSqm: 0,
      };
      mat = createMaterialFromSurface(
        virtualDef.color,
        null,
        resolveSurfaceConfig(virtualDef),
        accentAnisotropy,
      );
      break;
    }
    case 'aluminum': {
      const preset = TEXTURE_PRESET_MAP['aluminum-matte'];
      const virtualDef: MaterialDef = {
        id: cacheKey,
        name: 'Aluminum',
        category: 'metal',
        categoryLabel: 'Металл',
        color: '#C2C7CC',
        secondaryColor: '#C2C7CC',
        pattern: 'metal',
        texturePresetId: preset.id,
        bumpMultiplier: 1,
        roughnessMultiplier: 1,
        metalness: 0.78,
        defaultPricePerSqm: 0,
      };
      mat = createMaterialFromSurface(
        virtualDef.color,
        null,
        resolveSurfaceConfig(virtualDef),
        accentAnisotropy,
      );
      break;
    }
    case 'dark-steel': {
      const preset = TEXTURE_PRESET_MAP['aluminum-anodized-dark'];
      const virtualDef: MaterialDef = {
        id: cacheKey,
        name: 'Dark Anodized Steel',
        category: 'metal',
        categoryLabel: 'Металл',
        color: '#25282E',
        secondaryColor: '#25282E',
        pattern: 'metal',
        texturePresetId: preset.id,
        bumpMultiplier: 1,
        roughnessMultiplier: 1,
        metalness: 0.65,
        defaultPricePerSqm: 0,
      };
      mat = createMaterialFromSurface(
        virtualDef.color,
        null,
        resolveSurfaceConfig(virtualDef),
        accentAnisotropy,
      );
      break;
    }
    case 'oven-glass':
      mat = patchMaterialForSection(
        new THREE.MeshPhysicalMaterial({
          color: '#111418',
          metalness: 0.15,
          roughness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
        }),
      );
      break;
    case 'hdf':
    default:
      mat = patchMaterialForSection(
        new THREE.MeshStandardMaterial({
          color: '#F3F2EE',
          metalness: 0.0,
          roughness: 0.85,
        }),
      );
      break;
  }

  materialCache.set(cacheKey, mat);
  return mat;
}

/**
 * Generates a tileable 500mm x 500mm PRO100-style architectural grid texture
 * with 5 subdivisions (100mm minor lines + 500mm major lines).
 */
export function createPro100GridTexture(
  bgColor: string,
  minorLineColor: string,
  majorLineColor: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const key = `grid_${bgColor}_${minorLineColor}_${majorLineColor}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, size, size);

  const step = size / 5; // 5 x 100mm = 500mm per tile
  ctx.strokeStyle = minorLineColor;
  ctx.lineWidth = 1.25;
  for (let i = 1; i < 5; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major 500mm border
  ctx.strokeStyle = majorLineColor;
  ctx.lineWidth = 2.2;
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}

export function syncSectionMaterialsSide(
  doubleSide: boolean,
  root?: THREE.Object3D,
): void {
  const targetSide = doubleSide ? THREE.DoubleSide : THREE.FrontSide;
  materialCache.forEach((mat) => {
    if (mat.userData?.isSectionPatchedOpaque && mat.side !== targetSide) {
      mat.side = targetSide;
      mat.needsUpdate = true;
    }
  });
  if (root) {
    root.traverse((obj) => {
      const m = (obj as THREE.Mesh).material;
      if (!m) return;
      const mats = Array.isArray(m) ? m : [m];
      for (const mat of mats) {
        if (mat?.userData?.isSectionPatchedOpaque && mat.side !== targetSide) {
          mat.side = targetSide;
          mat.needsUpdate = true;
        }
      }
    });
  }
}

export function getLedStripTexture(
  density: 60 | 120 | 240,
  voltage: 12 | 24,
): THREE.CanvasTexture {
  const key = `led_strip_${density}_${voltage}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 16;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  // Diode count across the normalized strip preview (models relative visual dot pitch)
  const cycles = density === 60 ? 18 : density === 120 ? 36 : 0;

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    // Slight diffuser recess falloff at top/bottom aluminum edges
    const vMask = Math.pow(Math.sin(v * Math.PI), 0.35);

    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      // 12V exhibits voltage drop along the run; 24V stays uniform end-to-end
      const voltFactor =
        voltage === 12 ? 1.0 - 0.44 * Math.pow(u, 1.3) : 1.0 - 0.03 * u;

      let diodeFactor = 1.0;
      if (density === 60) {
        const wave = 0.5 + 0.5 * Math.cos(u * cycles * Math.PI * 2);
        const bead = Math.pow(wave, 5.2);
        diodeFactor = 0.14 + 0.86 * bead;
      } else if (density === 120) {
        const wave = 0.5 + 0.5 * Math.cos(u * cycles * Math.PI * 2);
        const bead = Math.pow(wave, 1.85);
        diodeFactor = 0.54 + 0.46 * bead;
      } else {
        // 240 COB: seamless continuous phosphor ribbon
        diodeFactor = 0.98;
      }

      const lum = Math.max(0.05, Math.min(1.0, diodeFactor * voltFactor * vMask));
      const byte = Math.round(lum * 255);
      const o = (y * w + x) * 4;
      data[o] = byte;
      data[o + 1] = byte;
      data[o + 2] = byte;
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}

export function disposeCachedTexturesAndMaterials(): void {
  textureCache.forEach((t) => t.dispose());
  textureCache.clear();
  realisticPhotoCache.forEach((entry) => disposePhotoEntry(entry));
  realisticPhotoCache.clear();
  loadingPhotoIds.clear();
  woodFieldCache.clear();
  materialCache.forEach((m) => m.dispose());
  materialCache.clear();
  materialAnisotropyMap.clear();
}
