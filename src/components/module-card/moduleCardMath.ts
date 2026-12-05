import { ModuleTemplate, SceneModule } from '../../types/furniture';
import { ResizeDirections } from '../../utils/mathEval';

export type CardPreviewRenderMode = 'wireframe' | 'textured' | 'sketch' | 'realistic';

export interface BoxBoundsMm {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface ResizeAnimationState {
  active: boolean;
  startTime: number;
  isGrowing: boolean;
  oldBox: BoxBoundsMm;
  newBox: BoxBoundsMm;
  newW: number;
  newH: number;
  newD: number;
  currentModBox: BoxBoundsMm;
}

export const MM = 0.001;

export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function lerpBox(a: BoxBoundsMm, b: BoxBoundsMm, t: number): BoxBoundsMm {
  return {
    minX: a.minX + (b.minX - a.minX) * t,
    maxX: a.maxX + (b.maxX - a.maxX) * t,
    minY: a.minY + (b.minY - a.minY) * t,
    maxY: a.maxY + (b.maxY - a.maxY) * t,
    minZ: a.minZ + (b.minZ - a.minZ) * t,
    maxZ: a.maxZ + (b.maxZ - a.maxZ) * t,
  };
}

export function computeAnchoredBoxes(
  oldW: number,
  oldH: number,
  oldD: number,
  newW: number,
  newH: number,
  newD: number,
  dirs: ResizeDirections,
): { oldBox: BoxBoundsMm; newBox: BoxBoundsMm } {
  const oldBox: BoxBoundsMm = {
    minX: -oldW * 0.5,
    maxX: oldW * 0.5,
    minY: 0,
    maxY: oldH,
    minZ: -oldD * 0.5,
    maxZ: oldD * 0.5,
  };

  let minX = -newW * 0.5;
  let maxX = newW * 0.5;
  if (dirs.w === 'pos') {
    minX = oldBox.minX;
    maxX = minX + newW;
  } else if (dirs.w === 'neg') {
    maxX = oldBox.maxX;
    minX = maxX - newW;
  }

  let minY = 0;
  let maxY = newH;
  if (dirs.h === 'pos') {
    minY = oldBox.minY;
    maxY = minY + newH;
  } else if (dirs.h === 'neg') {
    maxY = oldBox.maxY;
    minY = maxY - newH;
  } else {
    const midY = (oldBox.minY + oldBox.maxY) * 0.5;
    minY = midY - newH * 0.5;
    maxY = midY + newH * 0.5;
  }

  let minZ = -newD * 0.5;
  let maxZ = newD * 0.5;
  if (dirs.d === 'pos') {
    minZ = oldBox.minZ;
    maxZ = minZ + newD;
  } else if (dirs.d === 'neg') {
    maxZ = oldBox.maxZ;
    minZ = maxZ - newD;
  }

  return { oldBox, newBox: { minX, maxX, minY, maxY, minZ, maxZ } };
}

export function createDraftModuleFromTemplate(tpl: ModuleTemplate): SceneModule {
  return {
    id: `preview_${tpl.id}`,
    templateId: tpl.id,
    name: tpl.name,
    kind: tpl.kind,
    x: 0,
    y: tpl.defaultY,
    z: 0,
    w: tpl.defaultDims.w,
    h: tpl.defaultDims.h,
    d: tpl.defaultDims.d,
    rotationY: 0,
    thickness: 16,
    frontStyle: tpl.defaultFrontStyle ?? 'profile-classic',
    frontProfileId: 'fiesta-classic',
    bodyMaterialId: tpl.defaultBodyMaterialId,
    frontMaterialId: tpl.defaultFrontMaterialId,
    topMaterialId: tpl.defaultTopMaterialId,
    doorCount: tpl.doorCount,
    drawerCount: tpl.drawerCount,
    shelfCount: tpl.shelfCount,
    hasCountertop: tpl.hasCountertop,
    hasPlinth: tpl.hasPlinth,
    hasRod: tpl.hasRod,
    hasSink: tpl.hasSink,
    hasOven: tpl.hasOven,
    hasBacklight: tpl.defaultBacklight ?? false,
    notes: '',
    visible: true,
    locked: false,
  };
}
