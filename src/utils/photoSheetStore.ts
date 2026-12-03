import { MATERIAL_MAP } from '../data/materials';
import { MaterialPhotoSheetMeta } from '../types/furniture';

const DB_NAME = 'pro100_photoreal_sheets_v1';
const DB_VERSION = 1;
const STORE_NAME = 'sheets';
const MAX_TEXTURE_DIM = 2048;

interface StoredPhotoSheetRecord {
  meta: MaterialPhotoSheetMeta;
  blob: Blob;
}

let metasCache: Record<string, MaterialPhotoSheetMeta> = {};
let initPromise: Promise<Record<string, MaterialPhotoSheetMeta>> | null = null;
const listeners = new Set<() => void>();

function notifyPhotoSheetListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribePhotoSheets(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPhotoSheetMeta(materialId: string): MaterialPhotoSheetMeta | undefined {
  return metasCache[materialId];
}

export function getAllPhotoSheetMetas(): Record<string, MaterialPhotoSheetMeta> {
  return metasCache;
}

export function getEffectivePhotoSheetMeta(materialId: string): MaterialPhotoSheetMeta | undefined {
  const userMeta = metasCache[materialId];
  if (userMeta) return userMeta;

  const def = MATERIAL_MAP[materialId];
  if (!def?.builtinPhotoUrl) return undefined;

  const sheetLengthMm =
    def.builtinPhotoSheetDims?.lengthMm ?? (def.category === 'countertop' ? 4100 : 2800);
  const sheetWidthMm =
    def.builtinPhotoSheetDims?.widthMm ?? (def.category === 'countertop' ? 600 : 2070);
  const imageWidth = def.builtinPhotoImageSize?.width ?? 1152;
  const imageHeight = def.builtinPhotoImageSize?.height ?? 2048;

  const colorBytes = imageWidth * imageHeight * 4 * 1.333;
  const pbrScale = Math.min(1, 1024 / Math.max(imageWidth, imageHeight));
  const pbrW = Math.max(64, Math.round(imageWidth * pbrScale));
  const pbrH = Math.max(64, Math.round(imageHeight * pbrScale));
  const pbrBytes = pbrW * pbrH * 4 * 1.333 * 2;
  const approxVramMb = Number(((colorBytes + pbrBytes) / (1024 * 1024)).toFixed(1));

  return {
    materialId,
    fileName: def.builtinPhotoLabel ?? 'Встроенный фотоскан декора',
    sheetLengthMm,
    sheetWidthMm,
    imageWidth,
    imageHeight,
    approxVramMb,
    thumbnailUrl: def.builtinPhotoUrl,
    isBuiltin: true,
    updatedAt: 0,
  };
}

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступна в текущем браузере'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'meta.materialId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть базу фотолистов'));
  });
}

export async function initPhotoSheetStore(): Promise<Record<string, MaterialPhotoSheetMeta>> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const db = await openPhotoDb();
      const records = await new Promise<StoredPhotoSheetRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as StoredPhotoSheetRecord[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      const next: Record<string, MaterialPhotoSheetMeta> = {};
      for (const rec of records) {
        if (rec?.meta?.materialId) {
          next[rec.meta.materialId] = rec.meta;
        }
      }
      metasCache = next;
      notifyPhotoSheetListeners();
      return metasCache;
    } catch {
      return metasCache;
    }
  })();
  return initPromise;
}

export async function loadPhotoSheetBlob(materialId: string): Promise<Blob | null> {
  try {
    const db = await openPhotoDb();
    const rec = await new Promise<StoredPhotoSheetRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(materialId);
      req.onsuccess = () => resolve(req.result as StoredPhotoSheetRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

function loadImageElementFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось прочитать изображение'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Не удалось сжать изображение'));
      },
      mime,
      quality,
    );
  });
}

export async function savePhotoSheet(
  materialId: string,
  file: File,
  sheetLengthMm = 2800,
  sheetWidthMm = 2070,
): Promise<MaterialPhotoSheetMeta> {
  await initPhotoSheetStore();
  const img = await loadImageElementFromFile(file);
  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);

  // If board length (grain) >= width (e.g. EGGER 2800x2070) and source photo is landscape,
  // rotate 90 deg so the grain aligns vertically along V (matching UV longest-edge mapping & ST bump/roughness).
  const rotate90 = sheetLengthMm >= sheetWidthMm && srcW > srcH;
  const orientedW = rotate90 ? srcH : srcW;
  const orientedH = rotate90 ? srcW : srcH;

  const scale = Math.min(1, MAX_TEXTURE_DIM / Math.max(orientedW, orientedH));
  const outW = Math.max(64, Math.round(orientedW * scale));
  const outH = Math.max(64, Math.round(orientedH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D контекст недоступен');

  ctx.save();
  if (rotate90) {
    ctx.translate(outW, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, 0, 0, outH, outW);
  } else {
    ctx.drawImage(img, 0, 0, outW, outH);
  }
  ctx.restore();

  let blob: Blob;
  try {
    blob = await canvasToBlob(canvas, 'image/webp', 0.9);
  } catch {
    blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
  }

  // Lightweight thumbnail for UI preview (zero full-res image kept in memory)
  const thumbMax = 180;
  const thumbScale = Math.min(1, thumbMax / Math.max(outW, outH));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(24, Math.round(outW * thumbScale));
  thumbCanvas.height = Math.max(24, Math.round(outH * thumbScale));
  const thumbCtx = thumbCanvas.getContext('2d');
  thumbCtx?.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);

  // RGBA 8-bit + mipmaps (~1.333x) for Color map + derived 1/2-res Normal & Roughness maps
  const colorBytes = outW * outH * 4 * 1.333;
  const pbrScale = Math.min(1, 1024 / Math.max(outW, outH));
  const pbrW = Math.max(64, Math.round(outW * pbrScale));
  const pbrH = Math.max(64, Math.round(outH * pbrScale));
  const pbrBytes = pbrW * pbrH * 4 * 1.333 * 2;
  const approxVramMb = Number(((colorBytes + pbrBytes) / (1024 * 1024)).toFixed(1));

  const meta: MaterialPhotoSheetMeta = {
    materialId,
    fileName: file.name,
    sheetLengthMm: Math.max(200, Math.min(6000, Math.round(sheetLengthMm))),
    sheetWidthMm: Math.max(200, Math.min(6000, Math.round(sheetWidthMm))),
    imageWidth: outW,
    imageHeight: outH,
    approxVramMb,
    thumbnailUrl,
    updatedAt: Date.now(),
  };

  const db = await openPhotoDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ meta, blob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  metasCache = { ...metasCache, [materialId]: meta };
  notifyPhotoSheetListeners();
  return meta;
}

export async function updatePhotoSheetDimensions(
  materialId: string,
  sheetLengthMm: number,
  sheetWidthMm: number,
): Promise<MaterialPhotoSheetMeta | null> {
  await initPhotoSheetStore();
  try {
    const db = await openPhotoDb();
    const rec = await new Promise<StoredPhotoSheetRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(materialId);
      req.onsuccess = () => resolve(req.result as StoredPhotoSheetRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!rec) return null;

    const updatedMeta: MaterialPhotoSheetMeta = {
      ...rec.meta,
      sheetLengthMm: Math.max(200, Math.min(6000, Math.round(sheetLengthMm))),
      sheetWidthMm: Math.max(200, Math.min(6000, Math.round(sheetWidthMm))),
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ meta: updatedMeta, blob: rec.blob });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    metasCache = { ...metasCache, [materialId]: updatedMeta };
    notifyPhotoSheetListeners();
    return updatedMeta;
  } catch {
    return null;
  }
}

export async function deletePhotoSheet(materialId: string): Promise<void> {
  await initPhotoSheetStore();
  try {
    const db = await openPhotoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(materialId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage delete error
  }
  if (metasCache[materialId]) {
    const next = { ...metasCache };
    delete next[materialId];
    metasCache = next;
    notifyPhotoSheetListeners();
  }
}
