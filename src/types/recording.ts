import type { RenderMode, SceneLuminaireType } from './furniture';

export type RecordingMode = 'tutorial' | 'cinematic' | 'timelapse' | 'scenario';

export type NarrationOutputMode =
  | 'voice-and-captions'
  | 'voice-only'
  | 'captions-only'
  | 'silent';

export type VoiceEngineMode = 'gemini-tts' | 'browser-speech';

export type GeminiVoiceName = 'Kore' | 'Charon' | 'Puck';

export type NarrationDetailStyle = 'detailed' | 'concise';

export type CameraEffectPreset =
  | 'none'
  | 'orbit-slow'
  | 'follow-active'
  | 'pendulum'
  | 'mode-reveal';

export type RecordingQuality = '720p' | '1080p';

export type RecordingWorkspace = '3d' | '2d-ortho' | '2d-drawing' | 'module-card';

export type RecordedCueCategory =
  | 'module'
  | 'move'
  | 'material'
  | 'dimension'
  | 'camera'
  | 'drawing'
  | 'room'
  | 'section';

export interface RecordedCue {
  id: string;
  timeSec: number;
  durationSec: number;
  category: RecordedCueCategory;
  title: string;
  phrase: string;
  workspace: RecordingWorkspace;
}

export type TimelapseOrderMode = 'left-to-right' | 'by-number';

export type TimelapseScenario = 'kitchen-pro' | 'classic-center';

export type AssemblyVisualPhase =
  | 'approach-carcass'
  | 'lock-carcass'
  | 'screw-left'
  | 'screw-right'
  | 'back-panel'
  | 'interior'
  | 'facades'
  | 'dock-module';

export type AssemblySfxKind =
  | 'part-slide'
  | 'carcass-lock'
  | 'euro-screw'
  | 'hammer-nail'
  | 'shelf-slide'
  | 'facade-hinge'
  | 'module-install'
  | 'dowel-insert'
  | 'wall-rail'
  | 'leg-attach'
  | 'router-cut'
  | 'door-open'
  | 'door-close'
  | 'light-switch'
  | 'decor-swap';

export interface RecorderConfig {
  mode: RecordingMode;
  narrationOutput: NarrationOutputMode;
  voiceEngine: VoiceEngineMode;
  geminiVoice: GeminiVoiceName;
  detailStyle: NarrationDetailStyle;
  cameraEffect: CameraEffectPreset;
  quality: RecordingQuality;
  micEnabled: boolean;
  showStepBanner: boolean;
  timelapseOrder: TimelapseOrderMode;
  timelapseScenario: TimelapseScenario;
  sfxEnabled: boolean;
}

export interface CompletedRecording {
  id: string;
  blob: Blob;
  blobUrl: string;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  mode: RecordingMode;
  cues: RecordedCue[];
  createdAt: string;
}

export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'finishing';

// ── Universal JSON Scenario Player DSL (v1.0) ────────────────────────────────

export type ScenarioRole =
  | 'all'
  | 'lower'
  | 'upper'
  | 'tall'
  | 'countertops'
  | 'with-facades'
  | 'sink'
  | 'oven'
  | 'wardrobe'
  | 'selected';

export type ScenarioOrder = 'left-to-right' | 'right-to-left' | 'by-number' | 'center-out';

export type ScenarioPartStageGroup =
  | 'carcass'
  | 'back'
  | 'interior'
  | 'facade'
  | 'countertop'
  | 'plinth'
  | 'handles';

export interface TargetSelector {
  role: ScenarioRole;
  order?: ScenarioOrder;
  index?: number;
  slice?: { start?: number; count?: number };
}

export interface ScenarioDefaults {
  renderMode?: RenderMode;
  luminaireType?: SceneLuminaireType;
  detailStyle?: NarrationDetailStyle;
  stepGapMs?: number;
}

export interface ScenarioCueStep {
  type: 'cue';
  title?: string;
  phrase: string;
  concisePhrase?: string;
  category?: RecordedCueCategory;
  speak?: boolean;
  waitForSpeech?: boolean;
  durationMs?: number;
}

export interface ScenarioSfxStep {
  type: 'sfx';
  sound: AssemblySfxKind;
  variant?: number;
  count?: number;
  staggerMs?: number;
  durationMs?: number;
}

export type ScenarioCameraPreset =
  | 'focus'
  | 'room-overview'
  | 'orbit'
  | 'orbit-360'
  | 'pendulum'
  | 'glide'
  | 'dolly'
  | 'crane'
  | 'close-up'
  | 'macro-texture'
  | 'bevel-glint'
  | 'window-breeze';

export type ScenarioDecorTargetProp =
  | 'furniture'
  | 'window'
  | 'countertop-props'
  | 'plant'
  | 'rug';

export interface ScenarioCameraAnchor {
  id: number;
  label: string;
  lookX: number;
  lookY: number;
  lookZ: number;
  azimuthDeg: number;
  elevationM: number;
  radiusM: number;
  fovDeg: number;
  rollDeg?: number;
}

export interface ScenarioCameraStep {
  type: 'camera';
  preset: ScenarioCameraPreset;
  anchorId?: number;
  endAnchorId?: number;
  target?: TargetSelector;
  endTarget?: TargetSelector;
  targetProp?: ScenarioDecorTargetProp;
  focusYFrac?: number;
  azimuthDeg?: number;
  endAzimuthDeg?: number;
  elevationM?: number;
  endElevationM?: number;
  distanceFactor?: number;
  endDistanceFactor?: number;
  fovDeg?: number;
  endFovDeg?: number;
  rollDeg?: number;
  endRollDeg?: number;
  orbitSweepDeg?: number;
  oscillateCycles?: number;
  handheld?: number;
  easing?: 'ease-in-out' | 'linear' | 'ease-out' | 'ease-in';
  durationMs?: number;
  blocking?: boolean;
}

export interface ScenarioVisibilityStep {
  type: 'visibility';
  target: TargetSelector;
  visible: boolean;
  stages?: ScenarioPartStageGroup[];
  staggerMs?: number;
  durationMs?: number;
}

export interface ScenarioAssembleStep {
  type: 'assemble';
  target: TargetSelector;
  mode?: 'part-by-part' | 'tier-cascade' | 'instant';
  withFasteners?: boolean;
  withWallRail?: boolean;
  withPlinth?: boolean;
  stages?: ScenarioPartStageGroup[];
  staggerMs?: number;
  stepDurationMs?: number;
}

export interface ScenarioFacadesMotionStep {
  type: 'facades-motion';
  target: TargetSelector;
  action: 'wave' | 'open' | 'close';
  angleDeg?: number;
  drawerPullMm?: number;
  staggerMs?: number;
  durationMs?: number;
}

export interface ScenarioSetMaterialStep {
  type: 'set-material';
  target: TargetSelector;
  slot: 'body' | 'front' | 'top';
  materialId: string;
  sfx?: AssemblySfxKind | false;
  durationMs?: number;
}

export interface ScenarioSetFacadeProfileStep {
  type: 'set-facade-profile';
  target: TargetSelector;
  frontStyle: 'flat' | 'profile-classic';
  frontProfileId?: string;
  sfx?: AssemblySfxKind | false;
  durationMs?: number;
}

export interface ScenarioSetRenderModeStep {
  type: 'set-render-mode';
  mode: RenderMode;
  durationMs?: number;
}

export type ScenarioLightingMood =
  | 'studio'
  | 'golden-hour'
  | 'morning'
  | 'evening'
  | 'noir';

export interface ScenarioSetLightingStep {
  type: 'set-lighting';
  mood?: ScenarioLightingMood;
  luminaireType?: SceneLuminaireType;
  lightIntensity?: number;
  colorTempK?: number;
  exposure?: number;
  envIntensity?: number;
  sunIntensity?: number;
  sunAzimuthDeg?: number;
  sunElevationDeg?: number;
  sunColorTempK?: number;
  rakingIntensity?: number;
  rakingAzimuthDeg?: number;
  rimIntensity?: number;
  backlightEnabled?: boolean;
  backlightIntensity?: number;
  backlightColorTempK?: number;
  backlightSpread?: number;
  windowLightEnabled?: boolean;
  windowLightIntensity?: number;
  windowLightTempK?: number;
  shadowSoftness?: number;
  shadowsEnabled?: boolean;
  animate?: boolean;
  blocking?: boolean;
  sfx?: AssemblySfxKind | false;
  durationMs?: number;
}

export interface ScenarioExplodeStep {
  type: 'explode';
  target?: TargetSelector;
  factor?: number;
  distanceMm?: number;
  collapseAtEnd?: boolean;
  holdMs?: number;
  durationMs?: number;
  sfx?: AssemblySfxKind | false;
}

export interface ScenarioDecorStep {
  type: 'decor';
  windowBreeze?: boolean;
  windowOpenAngleDeg?: number;
  windStrength?: number;
  curtainColor?: string;
  countertopProps?: boolean;
  steam?: boolean;
  plant?: boolean;
  rug?: boolean;
  pendantLamps?: boolean;
  sunbeams?: boolean;
  dustMotes?: boolean;
  clearAll?: boolean;
  durationMs?: number;
  blocking?: boolean;
}

export type ScenarioTransitionEffect =
  | 'fade-black'
  | 'fade-white'
  | 'cinema-bars'
  | 'iris'
  | 'curtain-wipe'
  | 'flash-glint';

export interface ScenarioTransitionState {
  effect: ScenarioTransitionEffect;
  alpha: number; // 0..1 intensity
  barsRatio: number; // 0..1 anamorphic letterbox bars
}

export interface ScenarioTransitionStep {
  type: 'transition';
  effect: ScenarioTransitionEffect;
  fromAlpha?: number;
  toAlpha?: number;
  barsRatio?: number;
  durationMs?: number;
  blocking?: boolean;
}

export interface ScenarioFadeStep {
  type: 'fade';
  fromAlpha?: number;
  toAlpha: number;
  durationMs?: number;
}

export interface ScenarioWaitStep {
  type: 'wait';
  durationMs: number;
}

export interface ScenarioParallelStep {
  type: 'parallel';
  label?: string;
  steps: ScenarioStep[];
}

export type ScenarioStep =
  | ScenarioCueStep
  | ScenarioSfxStep
  | ScenarioCameraStep
  | ScenarioVisibilityStep
  | ScenarioAssembleStep
  | ScenarioFacadesMotionStep
  | ScenarioSetMaterialStep
  | ScenarioSetFacadeProfileStep
  | ScenarioSetRenderModeStep
  | ScenarioSetLightingStep
  | ScenarioExplodeStep
  | ScenarioDecorStep
  | ScenarioTransitionStep
  | ScenarioFadeStep
  | ScenarioWaitStep
  | ScenarioParallelStep;

export interface ScenarioScriptV1 {
  version: '1.0';
  id: string;
  title: string;
  description?: string;
  author?: string;
  defaults?: ScenarioDefaults;
  anchors?: ScenarioCameraAnchor[];
  steps: ScenarioStep[];
}

export interface ScenarioStepPreviewItem {
  index: number;
  type: ScenarioStep['type'];
  label: string;
  estimatedDurationMs: number;
  targetSummary?: string;
  matchedCount?: number;
  warnings: string[];
}

export interface ScenarioValidationResult {
  valid: boolean;
  script: ScenarioScriptV1 | null;
  errors: string[];
  warnings: string[];
  totalEstimatedMs: number;
  stepPreviews: ScenarioStepPreviewItem[];
}

export interface ScenarioPlaybackProgress {
  current: number;
  total: number;
  stepLabel?: string;
}

