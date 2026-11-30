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
  description: string;
}

export interface SceneModule {
  id: string;
  templateId: string;
  name: string;
  kind: FurnitureKind;
  x: number; // center X in mm
  y: number; // bottom Y in mm
  z: number; // center Z in mm
  w: number; // width in mm
  h: number; // height in mm
  d: number; // depth in mm
  rotationY: number; // degrees
  thickness: number; // mm (16 or 18)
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

export interface RoomPoint {
  x: number; // mm
  z: number; // mm
}

export interface RoomConfig {
  name?: string; // room label (e.g. Кухня, Спальня, Прихожая)
  width: number; // mm bounding width
  depth: number; // mm bounding depth
  height: number; // mm ceiling height
  polygon?: RoomPoint[]; // optional arbitrary polygon corners (non-orthogonal walls supported)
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
  kind: RoomFeatureKind;
  name: string;
  defaultDims: { w: number; h: number; d: number };
  defaultY: number;
  wallSnap: boolean;
  description: string;
}

export interface RoomFeature {
  id: string;
  templateId: string;
  kind: RoomFeatureKind;
  name: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotationY: number;
  wallSnap: boolean;
  visible: boolean;
  locked: boolean;
}

export interface CustomDimension {
  id: string;
  p1: { x: number; y: number; z: number };
  p2: { x: number; y: number; z: number };
  label?: string;
}

export type RenderMode =
  | 'wireframe'
  | 'sketch'
  | 'hidden-line'
  | 'color'
  | 'color-contours'
  | 'textured'
  | 'translucent'
  | 'realistic';

export type CameraViewMode =
  | 'perspective'
  | 'axonometry'
  | 'top'
  | 'front'
  | 'right'
  | 'back'
  | 'left';

export type GridStepMm = 0 | 10 | 50 | 100;

export interface SnapGuide {
  axis: 'x' | 'y' | 'z';
  valueMm: number;
  minA: number;
  maxA: number;
  constB: number;
  label?: string;
}

export interface PriceConfig {
  materialPrices: Record<string, number>; // RUB per m2
  hdfPricePerSqm: number;
  edge04PerM: number;
  edge20PerM: number;
  hingePrice: number;
  runnerPrice: number;
  handlePrice: number;
  legPrice: number;
  rodPrice: number;
  sinkPrice: number;
  cuttingPerSqm: number;
  edgingPerM: number;
  assemblyPercent: number;
  wastePercent: number;
}

export interface PartRow {
  moduleId: string;
  moduleName: string;
  partName: string;
  materialId: string;
  materialName: string;
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  quantity: number;
  areaSqm: number;
  edge04M: number;
  edge20M: number;
}

export interface CostCategorySummary {
  key: string;
  label: string;
  quantityLabel: string;
  cost: number;
}

export interface BOMResult {
  parts: PartRow[];
  summary: CostCategorySummary[];
  materialsCost: number;
  edgeCost: number;
  hardwareCost: number;
  laborCost: number;
  totalCost: number;
  totalAreaSqm: number;
  totalEdgeM: number;
  hardwareCounts: {
    hinges: number;
    runners: number;
    handles: number;
    legs: number;
    rods: number;
    sinks: number;
  };
}

export type DrawingViewType = 'top' | 'front' | 'right' | 'iso';

export type DrawingDocType = 'agreement' | 'assembly' | 'specification';

export type DrawingDimensionKind = 'linear' | 'chain' | 'baseline' | 'radial' | 'diameter';

export interface DrawingDimPoint {
  sx: number; // paper mm
  sy: number; // paper mm
  p3?: { x: number; y: number; z: number };
}

export interface DrawingDimension {
  id: string;
  docType: DrawingDocType;
  moduleId?: string; // scoped to specific module sheet on assembly tab
  kind: DrawingDimensionKind;
  view: DrawingViewType | 'sheet';
  points: DrawingDimPoint[];
  offsetMm: number;
  axisLock?: 'auto' | 'h' | 'v';
  customText?: string;
}

export type DrawingCalloutSource = 'partName' | 'position' | 'material' | 'custom';

export interface DrawingCallout {
  id: string;
  docType: DrawingDocType;
  moduleId?: string;
  anchorX: number; // paper mm
  anchorY: number; // paper mm
  shelfX: number; // paper mm
  shelfY: number; // paper mm
  shelfDir: 'left' | 'right';
  text: string;
  sourceKind: DrawingCalloutSource;
  isCircleBadge?: boolean;
  partPosition?: string;
  partName?: string;
  materialName?: string;
}

export interface DrawingConfig {
  paperFormat: 'A4' | 'A3';
  orientation: 'landscape' | 'portrait';
  scaleMode: 'auto' | '1:10' | '1:20' | '1:25' | '1:50';
  enabledViews: DrawingViewType[];
  specPosition: 'right' | 'bottom' | 'hidden';
  stampPosition: 'bottom-right' | 'bottom-full' | 'hidden';
  showModuleDims: boolean;
  showOverallDims: boolean;
  showCustomDims: boolean;
  showPositionNumbers: boolean;
  showGrid: boolean;
  showSectionDetail: boolean;
  detailScaleMode: 'auto' | '2:1' | '5:1' | '10:1';
  agreementNotes: string;
  viewOffsets: Record<DrawingViewType, { dx: number; dy: number }>;
  annotations: Array<{ id: string; xPct: number; yPct: number; text: string }>;
  stamp: {
    title: string;
    orderNumber: string;
    docSubtitle: string;
    author: string;
    checker: string;
    normControl: string;
    approver: string;
    company: string;
    sheetNumber: string;
    sheetsTotal: string;
  };
}

export type DrawingConfigsByDoc = Record<DrawingDocType, DrawingConfig>;

export type SectionMode = 'plane' | 'local';

export type LocalCutShape = 'sphere' | 'box' | 'cylinder';

export interface SectionConfig {
  enabled: boolean;
  mode: SectionMode;
  planeNormal: { x: number; y: number; z: number };
  planePoint: { x: number; y: number; z: number };
  planeOffsetMm: number;
  pickPlaneActive: boolean;
  localShape: LocalCutShape;
  localCenter: { x: number; y: number; z: number };
  localDiameterMm: number;
  pickCenterActive: boolean;
  showContours: boolean;
}

export interface SavedSection {
  id: string;
  name: string;
  createdAt: string;
  section: SectionConfig;
}

export interface ProjectData {
  name: string;
  orderName?: string;
  room: RoomConfig;
  modules: SceneModule[];
  roomFeatures?: RoomFeature[];
  customDimensions?: CustomDimension[];
  drawingDimensions?: DrawingDimension[];
  drawingCallouts?: DrawingCallout[];
  drawingConfigs?: DrawingConfigsByDoc;
  savedSections?: SavedSection[];
  activeSection?: SectionConfig;
  priceConfig: PriceConfig;
}
