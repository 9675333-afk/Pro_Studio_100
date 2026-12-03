export type RecordingMode = 'tutorial' | 'cinematic' | 'timelapse';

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
