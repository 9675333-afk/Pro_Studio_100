export type MaterialCategory = 'ldsp' | 'mdf' | 'countertop' | 'glass' | 'metal';

export type MaterialPattern = 'solid' | 'wood' | 'stone' | 'concrete' | 'metal' | 'glass';

export type SurfaceGeneratorType =
  | 'wood'
  | 'stone'
  | 'concrete'
  | 'plastic'
  | 'gloss'
  | 'soft-touch'
  | 'glass-mirror'
  | 'metal';

export type TexturePresetId =
  | 'wood-natural'
  | 'wood-walnut'
  | 'wood-ash'
  | 'wood-satin'
  | 'wood-feelwood-rift'
  | 'stone-polished'
  | 'concrete-matte'
  | 'plastic-matte'
  | 'plastic-gloss'
  | 'soft-touch'
  | 'glass-satin'
  | 'mirror-clear'
  | 'aluminum-matte'
  | 'stainless-brushed'
  | 'metal-chrome'
  | 'aluminum-anodized-dark';

export interface WoodGeneratorParams {
  kind: 'wood';
  fiberDensity: number;
  poreDepth: number;
  poreWidth: number;
  poreCount: number;
  poreLengthMin: number;
  poreLengthMax: number;
  bandWidth: number;
  bandContrast: number;
  waveCurvature: number;
  cathedralStrength: number;
  noiseStrength: number;
  roughnessSpread: number;
  plankCount?: number;
  brushedDepth?: number;
  cracksStrength?: number;
}

export interface StoneGeneratorParams {
  kind: 'stone';
  veinCount: number;
  veinContrast: number;
  veinWidth: number;
  speckleDensity: number;
  noiseStrength: number;
  roughnessSpread: number;
}

export interface ConcreteGeneratorParams {
  kind: 'concrete';
  grainDensity: number;
  pitDepth: number;
  patchScale: number;
  noiseStrength: number;
  roughnessSpread: number;
}

export interface PlasticGeneratorParams {
  kind: 'plastic';
  stippleDensity: number;
  stippleSize: number;
  noiseStrength: number;
  roughnessSpread: number;
}

export interface GlossGeneratorParams {
  kind: 'gloss';
  rippleStrength: number;
  microNoise: number;
  roughnessSpread: number;
}

export interface SoftTouchGeneratorParams {
  kind: 'soft-touch';
  microGrainDensity: number;
  noiseStrength: number;
  roughnessSpread: number;
}

export interface GlassMirrorGeneratorParams {
  kind: 'glass-mirror';
  frostDensity: number;
  microNoise: number;
  roughnessSpread: number;
}

export interface MetalGeneratorParams {
  kind: 'metal';
  scratchDensity: number;
  scratchContrast: number;
  streakWidth: number;
  noiseStrength: number;
  roughnessSpread: number;
  polished?: boolean;
}

export type SurfaceGeneratorParams =
  | WoodGeneratorParams
  | StoneGeneratorParams
  | ConcreteGeneratorParams
  | PlasticGeneratorParams
  | GlossGeneratorParams
  | SoftTouchGeneratorParams
  | GlassMirrorGeneratorParams
  | MetalGeneratorParams;

export type TexturePresetFolderId =
  | 'wood'
  | 'stone-concrete'
  | 'plastic'
  | 'soft-touch'
  | 'glass-mirror'
  | 'metal';

export interface TexturePresetFolderDef {
  id: TexturePresetFolderId;
  name: string;
}

export interface TexturePresetDef {
  id: TexturePresetId;
  name: string;
  folderId: TexturePresetFolderId;
  generator: SurfaceGeneratorType;
  baseBumpScale: number;
  baseRoughness: number;
  metalnessHint?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  anisotropy?: number;
  anisotropyRotation?: number;
  isGlass?: boolean;
  transmission?: number;
  ior?: number;
  thickness?: number;
  opacity?: number;
  generatorParams: SurfaceGeneratorParams;
}

export interface MaterialSurfaceOverride {
  texturePresetId?: TexturePresetId;
  bumpMultiplier?: number;
  roughnessMultiplier?: number;
}

export interface MaterialDef {
  id: string;
  name: string;
  category: MaterialCategory;
  categoryLabel: string;
  color: string;
  secondaryColor: string;
  pattern: MaterialPattern;
  texturePresetId: TexturePresetId;
  bumpMultiplier: number;
  roughnessMultiplier: number;
  metalness: number;
  defaultPricePerSqm: number;
  builtinPhotoUrl?: string;
  builtinPhotoLabel?: string;
  builtinPhotoSheetDims?: { lengthMm: number; widthMm: number };
  builtinPhotoImageSize?: { width: number; height: number };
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
  defaultFrontStyle?: FrontStyle;
  defaultBacklight?: boolean;
  description: string;
}

export type FrontStyle = 'flat' | 'profile-classic';

export type EdgeThicknessMm = 0 | 0.5 | 1 | 2;

export interface ModuleEdgeConfig {
  frontEdgeMm?: EdgeThicknessMm;
  bodyVisibleEdgeMm?: EdgeThicknessMm;
  bodyHiddenEdgeMm?: EdgeThicknessMm;
  topEdgeMm?: EdgeThicknessMm;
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
  frontStyle?: FrontStyle; // 'profile-classic' (22mm milled frame) or 'flat' (18mm smooth)
  frontProfileId?: string; // id from FACADE_PROFILES (e.g. 'fiesta-classic', 'provence', 'neo-classic', 'modern-line')
  edgeConfig?: ModuleEdgeConfig; // PVC/ABS edge thickness (mm) controlling edge bevel radius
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
  hasBacklight?: boolean;
  notes?: string;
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
  kind?: DrawingDimensionKind | 'callout';
  points?: Array<{ x: number; y: number; z: number }>;
  offsetVec?: { x: number; y: number; z: number };
  offsetMm?: number;
  moduleId?: string;
  isInterior?: boolean;
  customText?: string;
  label?: string;
}

export type RenderMode =
  | 'wireframe'
  | 'sketch'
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

export interface EstimateGap {
  kind: 'material' | 'hdf' | 'edge' | 'hardware';
  itemId: string;
  label: string;
  reason: 'missing-price' | 'zero-price';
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
  priceGaps?: EstimateGap[];
}

export type DrawingViewType = 'top' | 'front' | 'right' | 'iso';

export type DrawingDocType = 'agreement' | 'assembly' | 'specification';

export type DrawingDimensionKind =
  | 'linear'
  | 'reverse'
  | 'chain'
  | 'baseline'
  | 'radial'
  | 'diameter';

export type DimToolMode = DrawingDimensionKind | 'rapid-overall' | 'rapid-interior';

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
  viewPart?: 'carcass' | 'facades' | 'overview'; // assembly sub-view attachment
  anchorOffsetDx?: number; // view offset dx snapshot at placement
  anchorOffsetDy?: number; // view offset dy snapshot at placement
  points: DrawingDimPoint[];
  offsetMm: number;
  axisLock?: 'auto' | 'h' | 'v';
  paperPerRealMm?: number; // accurate scale override (e.g. inside magnified Node A)
  extDir?: { ux: number; uy: number }; // unit screen direction of extension lines (for neat iso alignment)
  isInterior?: boolean;
  textFlip?: boolean;
  interiorMeta?: { role?: 'gap' | 'thickness' | 'callout' | string; [key: string]: unknown };
  customText?: string;
}

export type DrawingCalloutSource = 'partName' | 'position' | 'material' | 'custom';

export interface DrawingCallout {
  id: string;
  docType: DrawingDocType;
  moduleId?: string;
  view?: DrawingViewType | 'sheet';
  viewPart?: 'carcass' | 'facades' | 'overview';
  anchorOffsetDx?: number;
  anchorOffsetDy?: number;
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
  planeAxes?: { ux: number; uy: number; vx: number; vy: number };
  isOccluded?: boolean;
}

export type AxonDisplayMode =
  | 'hidden-removed'
  | 'hidden-thin'
  | 'textured-lines'
  | 'textured-translucent';

export type GostLineTypeId =
  | 'solid-main'
  | 'solid-thin'
  | 'dashed'
  | 'dash-dot-thin'
  | 'dash-dot-thick'
  | 'wavy'
  | 'dash-two-dot-thin'
  | 'custom-width'
  | 'break-thin'
  | 'auxiliary';

export type DimEndStyle = 'arrow' | 'tick';

export interface DrawingLineSettings {
  thinLinePx: number;
  mainLinePx: number;
  customLineMm: number;
  activeLineType: GostLineTypeId;
  lineColors: Partial<Record<GostLineTypeId, string>>;
  inactiveViewColor: string;
  textFontSizeMm: number;
  textItalic: boolean;
  arrowLenMm: number;
  dimEndStyle?: DimEndStyle;
  dimColor: string;
  useRadialMenu: boolean;
  calloutFontSizeMm?: number;
  calloutZoomCoeff?: number;
  specFontSizeMm?: number;
}

export interface DrawingConfig {
  paperFormat: 'A4' | 'A3';
  orientation: 'landscape' | 'portrait';
  scaleMode: 'auto' | '1:10' | '1:20' | '1:25' | '1:50';
  enabledViews: DrawingViewType[];
  axonDisplayMode?: AxonDisplayMode;
  calloutBoxPadMm?: number;
  showCalloutBounds?: boolean;
  specPosition: 'right' | 'bottom' | 'hidden';
  stampPosition: 'bottom-right' | 'bottom-full' | 'hidden';
  showModuleDims: boolean;
  showOverallDims: boolean;
  showCustomDims: boolean;
  hideAllDims?: boolean;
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

export interface SheetNodeState {
  enabled: boolean;
  diameterMm: number;
  focusLocal?: { x: number; y: number; z: number };
  insetPos?: { x: number; y: number }; // paper mm center of magnified detail circle
  carcassOffset?: { dx: number; dy: number };
  facadesOffset?: { dx: number; dy: number };
  overviewOffset?: { dx: number; dy: number };
  calloutContourPos?: Record<string, number>;
}

export type SceneLuminaireType =
  | 'track-spots'
  | 'grazing-raking'
  | 'studio-softbox'
  | 'evening-gallery';

export type LedBacklightDensity = 60 | 120 | 240;
export type LedBacklightVoltage = 12 | 24;

export interface SceneVisualizationSettings {
  luminaireType: SceneLuminaireType;
  lightIntensity: number;
  colorTempK: number;
  envIntensity: number;
  exposure: number;
  shadowsEnabled: boolean;
  showCeilingFixtures: boolean;
  backlightEnabled: boolean;
  backlightIntensity: number;
  backlightColorTempK: number;
  backlightSpread: number;
  backlightDensity?: LedBacklightDensity;
  backlightVoltage?: LedBacklightVoltage;
  windowLightEnabled: boolean;
  windowLightIntensity: number;
  windowLightTempK: number;
  sunIntensity: number;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  sunColorTempK?: number;
  rakingIntensity?: number;
  rakingAzimuthDeg?: number;
  rimIntensity?: number;
  shadowSoftness: number;
  antialiasScale: number;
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
  drawingLineSettings?: DrawingLineSettings;
  sheetNodeStates?: Record<string, SheetNodeState>;
  deletedSheetKeys?: string[];
  savedSections?: SavedSection[];
  activeSection?: SectionConfig;
  visualizationSettings?: SceneVisualizationSettings;
  priceConfig: PriceConfig;
}

export interface MaterialPhotoSheetMeta {
  materialId: string;
  fileName: string;
  sheetLengthMm: number; // grain direction (V), e.g. 2800 mm for EGGER sheet
  sheetWidthMm: number;  // cross-grain direction (U), e.g. 2070 mm for EGGER sheet
  imageWidth: number;    // normalized pixel width (cross-grain U)
  imageHeight: number;   // normalized pixel height (along-grain V)
  approxVramMb: number;  // estimated RGBA + mipmaps VRAM footprint in realistic mode
  thumbnailUrl?: string; // lightweight preview thumbnail for UI
  isBuiltin?: boolean;   // true when served from bundled decor scan instead of user upload
  updatedAt: number;
}

export type AssemblyStageTag =
  | 'side-left'
  | 'side-right'
  | 'bottom'
  | 'roof'
  | 'back'
  | 'plinth'
  | 'interior'
  | 'facade'
  | 'countertop';

export type PanelBevelPreset =
  | 'front'
  | 'body-side'
  | 'body-horiz'
  | 'body-stretcher'
  | 'body-plinth'
  | 'top'
  | 'single'
  | 'desk-top'
  | 'none';

export interface FacadeBoxMeta {
  kind: 'door' | 'drawer' | 'sliding';
  hingeSide?: 'left' | 'right';
  hingeXMm?: number;
  hingeZMm?: number;
  doorW?: number;
  doorH?: number;
  wMm?: number;
  hMm?: number;
  cxMm?: number;
  cyMm?: number;
  czMm?: number;
}

export interface StructuralBox {
  cx: number;
  cy: number;
  cz: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  role: 'body' | 'front' | 'top';
  frontProfileId?: string;
  partRole3d?: 'body' | 'front' | 'top' | 'hardware';
  assemblyStage?: AssemblyStageTag;
  assemblySubIndex?: number;
  bevelPreset?: PanelBevelPreset;
  materialIdOverride?: string;
  withEdges?: boolean;
  isPlinthBoard?: boolean;
  facadeMeta?: FacadeBoxMeta;
}

