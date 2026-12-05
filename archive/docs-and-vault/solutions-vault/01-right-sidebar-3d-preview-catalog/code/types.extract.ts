// Точная выжимка типов из src/types/furniture.ts, используемых RightSidebar,
// ModulePreviewModal, MillingPreviewModal и Drag-and-Drop интеграцией.

export type MaterialCategory = 'ldsp' | 'mdf' | 'countertop' | 'glass' | 'metal';

export type MaterialPattern = 'solid' | 'wood' | 'stone' | 'concrete' | 'metal' | 'glass';

export interface MaterialDef {
  id: string;
  name: string;
  category: MaterialCategory;
  categoryLabel: string;
  color: string;
  secondaryColor: string;
  pattern: MaterialPattern;
  roughness: number;
  metalness: number;
  defaultPricePerSqm: number;
}

export type ModuleCategory =
  | 'kitchen-base'
  | 'kitchen-wall'
  | 'tall-wardrobe'
  | 'living-cabinet'
  | 'parts';

export type FurnitureKind =
  | 'base-cabinet'
  | 'drawer-cabinet'
  | 'sink-cabinet'
  | 'oven-cabinet'
  | 'corner-cabinet'
  | 'wall-cabinet'
  | 'wall-glass'
  | 'hood-cabinet'
  | 'tall-pantry'
  | 'wardrobe-hinged'
  | 'wardrobe-sliding'
  | 'open-shelf'
  | 'dresser'
  | 'tv-stand'
  | 'desk'
  | 'panel'
  | 'shelf-board'
  | 'countertop-board';

export type FrontStyle = 'flat' | 'profile-classic';

export interface ModuleTemplate {
  id: string;
  name: string;
  shortName: string;
  category: ModuleCategory;
  kind: FurnitureKind;
  defaultDims: { w: number; h: number; d: number };
  defaultY: number;
  doorCount: number;
  drawerCount: number;
  shelfCount: number;
  hasCountertop: boolean;
  hasPlinth: boolean;
  hasRod: boolean;
  hasSink: boolean;
  hasOven: boolean;
  defaultBodyMaterialId: string;
  defaultFrontMaterialId: string;
  defaultTopMaterialId: string;
  defaultFrontStyle?: FrontStyle;
  description: string;
}

export interface SceneModule {
  id: string;
  templateId: string;
  name: string;
  kind: FurnitureKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotationY: number;
  thickness: number;
  frontStyle?: FrontStyle;
  frontProfileId?: string;
  bodyMaterialId: string;
  frontMaterialId: string;
  topMaterialId: string;
  doorCount: number;
  drawerCount: number;
  shelfCount: number;
  hasCountertop: boolean;
  hasPlinth: boolean;
  hasRod: boolean;
  hasSink: boolean;
  hasOven: boolean;
  visible: boolean;
  locked: boolean;
}

export type RoomFeatureKind =
  | 'window'
  | 'door'
  | 'radiator'
  | 'pipe'
  | 'vent'
  | 'outlet'
  | 'column';

export interface RoomFeatureTemplate {
  id: string;
  name: string;
  kind: RoomFeatureKind;
  defaultDims: { w: number; h: number; d: number };
  defaultY: number;
  description: string;
}

export interface PriceConfig {
  materialPrices: Record<string, number>;
  edgePricePerMeter: number;
  hingePrice: number;
  runnerPrice: number;
  handlePrice: number;
  legPrice: number;
  rodPrice: number;
  sinkPrice: number;
  workPercent: number;
  markupPercent: number;
}
