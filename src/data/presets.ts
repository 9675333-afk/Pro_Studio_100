import { RoomConfig, SceneModule } from '../types/furniture';
import { TEMPLATE_MAP } from './catalog';

export interface ProjectPreset {
  id: string;
  name: string;
  description: string;
  room: RoomConfig;
  modules: SceneModule[];
}

function makeModule(
  id: string,
  templateId: string,
  overrides: Partial<SceneModule>,
): SceneModule {
  const tpl = TEMPLATE_MAP[templateId];
  return {
    id,
    templateId,
    name: tpl.name,
    kind: tpl.kind,
    x: 500,
    y: tpl.defaultY,
    z: tpl.defaultDims.d / 2,
    w: tpl.defaultDims.w,
    h: tpl.defaultDims.h,
    d: tpl.defaultDims.d,
    rotationY: 0,
    thickness: 16,
    frontStyle: 'profile-classic',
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
    visible: true,
    locked: false,
    ...overrides,
  };
}

export const PROJECT_PRESETS: ProjectPreset[] = [
  {
    id: 'kitchen-line',
    name: 'Прямая кухня 3.2 м (Fiesta 22 мм)',
    description: 'Пенал, мойка, ящики, духовка и навесной ярус с фрезеровкой Fiesta 22 мм',
    room: { width: 4000, depth: 3000, height: 2700 },
    modules: [
      makeModule('m-1', 'w-pantry', { x: 400, z: 300, y: 0, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-2', 'k-base-sink', { x: 1100, z: 300, y: 0, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-3', 'k-base-3dr', { x: 1800, z: 300, y: 0, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-4', 'k-base-oven', { x: 2400, z: 300, y: 0, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-5', 'k-base-1d', { x: 3000, z: 300, y: 0, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-6', 'k-wall-2d', { x: 1100, z: 160, y: 1450, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-7', 'k-wall-glass', { x: 1800, z: 160, y: 1450, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-8', 'k-wall-hood', { x: 2400, z: 160, y: 1650, frontMaterialId: 'mdf-fiesta-teal' }),
      makeModule('m-9', 'k-wall-1d', { x: 3000, z: 160, y: 1450, w: 600, frontMaterialId: 'mdf-fiesta-teal' }),
    ],
  },
  {
    id: 'wardrobe-zone',
    name: 'Гардеробная и комод',
    description: 'Шкаф-купе, открытый стеллаж и комод у стены',
    room: { width: 3800, depth: 2800, height: 2700 },
    modules: [
      makeModule('w-1', 'w-sliding-2d', { x: 900, z: 325, y: 0 }),
      makeModule('w-2', 'w-open-shelf', { x: 2100, z: 175, y: 0 }),
      makeModule('w-3', 'l-dresser', { x: 2950, z: 225, y: 0 }),
    ],
  },
  {
    id: 'empty-room',
    name: 'Пустая комната',
    description: 'Чистая сетка помещения 4000 × 3000 × 2700 мм',
    room: { width: 4000, depth: 3000, height: 2700 },
    modules: [],
  },
];
