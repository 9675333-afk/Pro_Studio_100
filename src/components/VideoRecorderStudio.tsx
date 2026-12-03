import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Captions,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileCode2,
  FileText,
  Film,
  FolderOpen,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  RenderMode,
  RoomConfig,
  RoomFeature,
  SceneLuminaireType,
  SceneModule,
} from '../types/furniture';
import {
  CameraEffectPreset,
  CompletedRecording,
  GeminiVoiceName,
  NarrationDetailStyle,
  NarrationOutputMode,
  RecordedCue,
  RecorderConfig,
  RecordingMode,
  RecordingQuality,
  RecordingStatus,
  ScenarioCameraAnchor,
  ScenarioPlaybackProgress,
  ScenarioValidationResult,
  VoiceEngineMode,
} from '../types/recording';
import {
  buildNarrationText,
  buildSrtSubtitles,
  formatShortClock,
} from '../utils/narrationScript';
import {
  buildScenarioAiPrompt,
  buildScenarioFreeBrainstormPrompt,
  STARTER_SCENARIO_TEMPLATES,
} from '../utils/scenarioDsl';

interface VideoRecorderStudioProps {
  panelOpen: boolean;
  onTogglePanel: (open?: boolean) => void;
  config: RecorderConfig;
  onChangeConfig: (patch: Partial<RecorderConfig>) => void;
  status: RecordingStatus;
  elapsedSec: number;
  liveCue: RecordedCue | null;
  liveCueCount: number;
  modules: SceneModule[];
  moduleCount: number;
  room: RoomConfig;
  roomFeatures: RoomFeature[];
  cameraAnchors: ScenarioCameraAnchor[];
  onCaptureAnchor: (slotId?: number) => void;
  onPreviewAnchor: (anchor: ScenarioCameraAnchor) => void;
  onDeleteAnchor: (id: number) => void;
  onClearAnchors: () => void;
  projectName: string;
  renderMode: RenderMode;
  luminaireType: SceneLuminaireType;
  timelapseProgress: { current: number; total: number } | null;
  scenarioProgress: ScenarioPlaybackProgress | null;
  scenarioRawText: string;
  onChangeScenarioRawText: (rawText: string) => void;
  scenarioValidation: ScenarioValidationResult;
  completedRecording: CompletedRecording | null;
  onStartRecording: () => void;
  onPauseResume: () => void;
  onStopRecording: () => void;
  onDiscardCompleted: () => void;
  onUpdateCompletedCuePhrase: (cueId: string, phrase: string) => void;
}

const MODE_OPTIONS: Array<{
  id: RecordingMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'tutorial',
    label: 'Обучающий',
    desc: 'Фразы к действиям + титры или голос',
  },
  {
    id: 'cinematic',
    label: 'Кино-облёт',
    desc: 'Молчаливое видео с плавной камерой',
  },
  {
    id: 'timelapse',
    label: 'Авто-сборка',
    desc: 'Пошаговая сборка проекта в ролик',
  },
  {
    id: 'scenario',
    label: 'Сценарий JSON',
    desc: 'Проигрыватель сценариев от ИИ / с диска',
  },
];

const NARRATION_OPTIONS: Array<{
  id: NarrationOutputMode;
  label: string;
}> = [
  { id: 'voice-and-captions', label: 'Голос + Титры' },
  { id: 'voice-only', label: 'Только голос' },
  { id: 'captions-only', label: 'Только титры' },
  { id: 'silent', label: 'Без звука' },
];

const CAMERA_EFFECT_OPTIONS: Array<{
  id: CameraEffectPreset;
  label: string;
}> = [
  { id: 'none', label: 'Ручная камера' },
  { id: 'orbit-slow', label: 'Облёт 360°' },
  { id: 'pendulum', label: 'Кино-маятник' },
  { id: 'follow-active', label: 'Фокус на модуль' },
  { id: 'mode-reveal', label: 'Каркас → Фото' },
];

const GEMINI_VOICE_OPTIONS: Array<{
  id: GeminiVoiceName;
  label: string;
}> = [
  { id: 'Kore', label: 'Kore · Мягкий' },
  { id: 'Charon', label: 'Charon · Спокойный' },
  { id: 'Puck', label: 'Puck · Энергичный' },
];

function triggerTextDownload(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatFileSizeMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

export const VideoRecorderStudio: React.FC<VideoRecorderStudioProps> = ({
  panelOpen,
  onTogglePanel,
  config,
  onChangeConfig,
  status,
  elapsedSec,
  liveCue,
  liveCueCount,
  modules,
  moduleCount,
  room,
  roomFeatures,
  cameraAnchors,
  onCaptureAnchor,
  onPreviewAnchor,
  onDeleteAnchor,
  onClearAnchors,
  projectName,
  renderMode,
  luminaireType,
  timelapseProgress,
  scenarioProgress,
  scenarioRawText,
  onChangeScenarioRawText,
  scenarioValidation,
  completedRecording,
  onStartRecording,
  onPauseResume,
  onStopRecording,
  onDiscardCompleted,
  onUpdateCompletedCuePhrase,
}) => {
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedMode, setCopiedMode] = useState<'brainstorm' | 'tools' | null>(null);
  const [activePromptTab, setActivePromptTab] = useState<'brainstorm' | 'tools'>('brainstorm');
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [showJsonEditor, setShowJsonEditor] = useState(false);
  const [showExampleTemplates, setShowExampleTemplates] = useState(false);
  const [dragOverJson, setDragOverJson] = useState(false);
  const [videoErrorId, setVideoErrorId] = useState<string | null>(null);
  const scenarioFileInputRef = useRef<HTMLInputElement | null>(null);

  const isRecordingOrPaused = status === 'recording' || status === 'paused' || status === 'finishing';
  const hasScenarioText = scenarioRawText.trim().length > 0;
  const voiceEnabled =
    config.mode !== 'cinematic' &&
    (config.narrationOutput === 'voice-and-captions' || config.narrationOutput === 'voice-only');
  const captionsEnabled =
    config.narrationOutput === 'voice-and-captions' || config.narrationOutput === 'captions-only';

  const safeFileBase =
    projectName.trim().replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_') || 'pro100_video';

  const handleLoadJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChangeScenarioRawText(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleClearScenario = () => {
    onChangeScenarioRawText('');
  };

  const handleCopyBrainstormPrompt = () => {
    const promptText = buildScenarioFreeBrainstormPrompt({
      projectName,
      modules,
      room,
      roomFeatures,
      renderMode,
      luminaireType,
      anchors: cameraAnchors,
    });
    setActivePromptTab('brainstorm');
    navigator.clipboard?.writeText(promptText).then(() => {
      setCopiedMode('brainstorm');
      window.setTimeout(() => setCopiedMode((prev) => (prev === 'brainstorm' ? null : prev)), 2200);
    });
  };

  const handleCopyAiPrompt = () => {
    const promptText = buildScenarioAiPrompt({
      projectName,
      modules,
      room,
      roomFeatures,
      renderMode,
      luminaireType,
      anchors: cameraAnchors,
    });
    setActivePromptTab('tools');
    navigator.clipboard?.writeText(promptText).then(() => {
      setCopiedMode('tools');
      window.setTimeout(() => setCopiedMode((prev) => (prev === 'tools' ? null : prev)), 2200);
    });
  };

  const handlePasteFromClipboard = async () => {
    try {
      const txt = await navigator.clipboard?.readText();
      if (txt && txt.trim()) {
        onChangeScenarioRawText(txt);
        setShowJsonEditor(true);
        return;
      }
    } catch {
      // Fallback: clear stale scenario and open empty editor ready for Ctrl+V
    }
    onChangeScenarioRawText('');
    setShowJsonEditor(true);
  };

  const handleSaveScenarioToDisk = () => {
    if (!hasScenarioText) return;
    const scriptObj = scenarioValidation.script
      ? {
          ...scenarioValidation.script,
          ...(cameraAnchors.length > 0 && !scenarioValidation.script.anchors?.length
            ? { anchors: cameraAnchors }
            : {}),
        }
      : null;
    const payload = scriptObj ? JSON.stringify(scriptObj, null, 2) : scenarioRawText;
    const baseName =
      (scenarioValidation.script?.id || 'scenario').replace(/[^a-zA-Z0-9_-]/g, '_') || 'scenario';
    triggerTextDownload(payload, `${baseName}.json`, 'application/json;charset=utf-8');
  };

  const estScenarioSec = Math.max(1, Math.round(scenarioValidation.totalEstimatedMs / 1000));

  return (
    <>
      {/* 1. Floating Compact REC Control Bar (non-blocking during recording) */}
      {isRecordingOrPaused && (
        <div
          className="fixed top-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-slate-700/90 bg-slate-900/92 px-3 py-1.5 text-xs text-white shadow-xl backdrop-blur-sm"
          role="region"
          aria-label="Управление записью видео"
        >
          <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                status === 'recording'
                  ? 'bg-red-500 animate-pulse'
                  : status === 'paused'
                    ? 'bg-amber-400'
                    : 'bg-slate-400'
              }`}
            />
            <span className="font-mono-num font-bold text-slate-100">
              {formatShortClock(elapsedSec)}
            </span>
          </div>

          <span className="text-slate-500" aria-hidden="true">
            ·
          </span>

          <span className="whitespace-nowrap text-[11px] font-medium text-slate-300 max-w-[210px] truncate">
            {scenarioProgress
              ? `Шаг ${scenarioProgress.current}/${scenarioProgress.total}${scenarioProgress.stepLabel ? ` · ${scenarioProgress.stepLabel}` : ''}`
              : timelapseProgress
                ? `Сборка ${timelapseProgress.current}/${timelapseProgress.total}`
                : config.mode === 'tutorial'
                  ? 'Обучающий'
                  : config.mode === 'cinematic'
                    ? 'Кино-облёт'
                    : config.mode === 'scenario'
                      ? 'Сценарий JSON'
                      : 'Авто-сборка'}
          </span>

          {liveCueCount > 0 && (
            <>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span className="font-mono-num whitespace-nowrap text-[11px] text-slate-300">
                Реплик: {liveCueCount}
              </span>
            </>
          )}

          <div className="mx-0.5 h-4 w-px bg-slate-700" />

          {status !== 'finishing' && (
            <button
              type="button"
              onClick={onPauseResume}
              title={status === 'paused' ? 'Продолжить запись' : 'Пауза'}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap"
            >
              {status === 'paused' ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              <span>{status === 'paused' ? 'Пуск' : 'Пауза'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={status === 'finishing'}
            onClick={onStopRecording}
            title="Остановить запись и открыть предпросмотр"
            className="flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500 disabled:opacity-50 whitespace-nowrap"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>{status === 'finishing' ? 'Сохранение…' : 'Стоп'}</span>
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel(!panelOpen)}
            title="Настройки камеры и озвучки"
            className={`rounded-md p-1 transition-colors ${
              panelOpen ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 2. Live Subtitle Overlay over Scene during Recording */}
      {isRecordingOrPaused && liveCue && captionsEnabled && (
        <div className="pointer-events-none fixed bottom-14 left-1/2 z-30 max-w-2xl -translate-x-1/2 px-4">
          <div className="rounded-xl border border-white/15 bg-slate-900/85 px-4 py-2 text-center shadow-lg backdrop-blur-xs">
            {config.showStepBanner && (
              <div className="mb-0.5 text-[10px] font-medium text-teal-300">{liveCue.title}</div>
            )}
            <div className="text-xs sm:text-sm font-semibold leading-snug text-white">
              {liveCue.phrase}
            </div>
          </div>
        </div>
      )}

      {/* 3. Studio Configuration Popover Panel */}
      {panelOpen && (
        <div
          role="dialog"
          aria-label="Студия видеозаписи сцены"
          className="fixed top-14 right-3 sm:right-5 z-40 flex w-[calc(100vw-1.5rem)] max-w-[420px] flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-slate-900/95 text-slate-100 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-3.5 py-2.5 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-red-500/35 bg-red-500/15 text-red-400">
                <Video className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-xs font-bold text-white leading-tight">
                  Видеозапись 3D / 2D сцены
                </h2>
                <p className="truncate text-[10px] text-slate-400">
                  Озвучка, титры и универсальный плеер сценариев
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onTogglePanel(false)}
              title="Свернуть панель"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-[78vh] overflow-y-auto cad-scroll p-3.5 space-y-3.5 text-xs">
            {/* Mode Selector (4 modes in crisp 2x2 grid) */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">Режим ролика</div>
              <div className="grid grid-cols-2 gap-1.5">
                {MODE_OPTIONS.map((m) => {
                  const active = config.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isRecordingOrPaused}
                      onClick={() => {
                        if (m.id === 'cinematic') {
                          onChangeConfig({
                            mode: m.id,
                            narrationOutput: 'silent',
                            cameraEffect:
                              config.cameraEffect === 'none' ? 'pendulum' : config.cameraEffect,
                          });
                        } else if (m.id === 'timelapse') {
                          onChangeConfig({
                            mode: m.id,
                            narrationOutput:
                              config.narrationOutput === 'silent'
                                ? 'voice-and-captions'
                                : config.narrationOutput,
                            cameraEffect:
                              config.cameraEffect === 'none' ? 'follow-active' : config.cameraEffect,
                          });
                        } else if (m.id === 'scenario') {
                          onChangeConfig({
                            mode: m.id,
                            narrationOutput:
                              config.narrationOutput === 'silent'
                                ? 'voice-and-captions'
                                : config.narrationOutput,
                          });
                        } else {
                          onChangeConfig({
                            mode: m.id,
                            narrationOutput:
                              config.narrationOutput === 'silent'
                                ? 'voice-and-captions'
                                : config.narrationOutput,
                          });
                        }
                      }}
                      className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-blue-500 bg-blue-600/20 text-white'
                          : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-600 hover:bg-slate-800'
                      }`}
                    >
                      <span className="font-semibold text-[11px] whitespace-nowrap">{m.label}</span>
                      <span className="mt-0.5 text-[10px] leading-tight text-slate-400">
                        {m.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Universal JSON Scenario Player Section */}
            {config.mode === 'scenario' && (
              <div className="space-y-2.5 border-t border-slate-800 pt-3">
                {/* 0. Interactive Camera Anchors Capture (Keys 1..9) */}
                <div className="rounded-lg border border-slate-800 bg-slate-950/65 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-[10px] font-semibold text-slate-200">
                      <Camera className="h-3 w-3 text-teal-300" />
                      <span>Опорные ракурсы (клавиши 1–9)</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {cameraAnchors.length > 0 && (
                        <button
                          type="button"
                          disabled={isRecordingOrPaused}
                          onClick={onClearAnchors}
                          className="text-[10px] text-slate-400 hover:text-rose-300 disabled:opacity-50"
                        >
                          Сбросить
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isRecordingOrPaused}
                        onClick={() => onCaptureAnchor()}
                        title="Запомнить текущее положение 3D-камеры как следующий опорный ракурс"
                        className="flex items-center gap-0.5 rounded border border-teal-500/50 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-200 hover:bg-teal-500/25 disabled:opacity-50"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        <span>Кадр</span>
                      </button>
                    </div>
                  </div>

                  {cameraAnchors.length === 0 ? (
                    <div className="text-[10px] leading-snug text-slate-400">
                      Крутите сцену и жмите <span className="font-mono-num text-slate-200">1</span>,{' '}
                      <span className="font-mono-num text-slate-200">2</span>,{' '}
                      <span className="font-mono-num text-slate-200">3</span>… — ракурсы и габариты{' '}
                      <span className="font-mono-num text-slate-300">
                        {(room.width / 1000).toFixed(1)}×{(room.depth / 1000).toFixed(1)}м
                      </span>{' '}
                      передадутся в промпт ИИ.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {cameraAnchors.map((a) => (
                        <div
                          key={a.id}
                          className="inline-flex items-center rounded-md border border-teal-500/45 bg-slate-900 text-[10px] text-slate-100 overflow-hidden"
                        >
                          <button
                            type="button"
                            disabled={isRecordingOrPaused}
                            onClick={() => onPreviewAnchor(a)}
                            title={`Перелететь к Ракурсу #${a.id} (дист. ${a.radiusM.toFixed(2)}м, FOV ${Math.round(a.fovDeg)}°). Повторно нажмите клавишу ${a.id}, чтобы перезаписать.`}
                            className="px-1.5 py-0.5 hover:bg-teal-500/20 disabled:opacity-50"
                          >
                            <span className="font-mono-num font-bold text-teal-300">#{a.id}</span>
                            <span className="ml-1 text-slate-300 font-mono-num">
                              {a.radiusM.toFixed(1)}м
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isRecordingOrPaused}
                            onClick={() => onDeleteAnchor(a.id)}
                            title={`Удалить ракурс #${a.id}`}
                            className="px-1 py-0.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-50"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 1. Two-Stage AI Prompt Workflow */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Режиссура с ИИ (2 шага) + JSON
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPromptPreview((v) => !v)}
                    className="text-[10px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    {showPromptPreview ? 'Скрыть промпт' : 'Посмотреть текст'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyBrainstormPrompt}
                    title="Шаг 1: даёт ИИ полную творческую свободу без ограничений JSON"
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[10px] font-semibold transition-colors ${
                      copiedMode === 'brainstorm'
                        ? 'border-emerald-500 bg-emerald-600/25 text-emerald-200'
                        : 'border-amber-500/55 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                    }`}
                  >
                    {copiedMode === 'brainstorm' ? (
                      <>
                        <Check className="h-3 w-3 shrink-0" />
                        <span>Скопировано!</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3 w-3 shrink-0 text-amber-300" />
                        <span className="truncate">1. Идея без рамок</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyAiPrompt}
                    title="Шаг 2: передаёт ИИ паспорт всех 3D-инструментов для перевода идеи в JSON"
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[10px] font-semibold transition-colors ${
                      copiedMode === 'tools'
                        ? 'border-emerald-500 bg-emerald-600/25 text-emerald-200'
                        : 'border-sky-500/60 bg-sky-600/20 text-sky-100 hover:bg-sky-600/30'
                    }`}
                  >
                    {copiedMode === 'tools' ? (
                      <>
                        <Check className="h-3 w-3 shrink-0" />
                        <span>Скопировано!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 shrink-0 text-sky-300" />
                        <span className="truncate">2. Паспорт → JSON</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[10px] leading-snug text-slate-400">
                  Сначала отправьте ИИ «1. Идея без рамок» и опишите задумку своими словами; когда
                  сценарий готов — скопируйте «2. Паспорт → JSON», чтобы ИИ адаптировал его под 3D-плеер.
                </p>

                {showPromptPreview && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setActivePromptTab('brainstorm')}
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                          activePromptTab === 'brainstorm'
                            ? 'border-amber-500/70 bg-amber-500/20 text-amber-100'
                            : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        1. Свободная идея
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivePromptTab('tools')}
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                          activePromptTab === 'tools'
                            ? 'border-sky-500/70 bg-sky-500/20 text-sky-100'
                            : 'border-slate-700 bg-slate-800/70 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        2. Паспорт инструментов (JSON)
                      </button>
                    </div>
                    <textarea
                      readOnly
                      rows={6}
                      value={
                        activePromptTab === 'brainstorm'
                          ? buildScenarioFreeBrainstormPrompt({
                              projectName,
                              modules,
                              room,
                              roomFeatures,
                              renderMode,
                              luminaireType,
                              anchors: cameraAnchors,
                            })
                          : buildScenarioAiPrompt({
                              projectName,
                              modules,
                              room,
                              roomFeatures,
                              renderMode,
                              luminaireType,
                              anchors: cameraAnchors,
                            })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-[10px] leading-relaxed text-slate-300 focus:outline-none"
                    />
                  </div>
                )}

                {/* 2. File Dropzone + Load / Paste / Save Actions */}
                <input
                  ref={scenarioFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleLoadJsonFile(file);
                    e.target.value = '';
                  }}
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverJson(true);
                  }}
                  onDragLeave={() => setDragOverJson(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverJson(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleLoadJsonFile(file);
                  }}
                  className={`rounded-lg border border-dashed p-2.5 transition-colors ${
                    dragOverJson
                      ? 'border-blue-400 bg-blue-500/15'
                      : 'border-slate-700 bg-slate-950/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRecordingOrPaused}
                      onClick={() => scenarioFileInputRef.current?.click()}
                      className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
                    >
                      <FolderOpen className="h-3 w-3 text-amber-300" />
                      <span>Открыть .json</span>
                    </button>

                    <button
                      type="button"
                      disabled={isRecordingOrPaused}
                      onClick={handlePasteFromClipboard}
                      title="Очистить старый сценарий и вставить новый из буфера обмена"
                      className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                    >
                      <ClipboardPaste className="h-3 w-3 text-teal-300" />
                      <span>{hasScenarioText ? 'Заменить из буфера' : 'Вставить из буфера'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowJsonEditor((v) => !v)}
                      className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-300 hover:bg-slate-700"
                    >
                      <FileCode2 className="h-3 w-3" />
                      <span>{showJsonEditor ? 'Скрыть код' : 'Код JSON'}</span>
                    </button>

                    {hasScenarioText && (
                      <>
                        <button
                          type="button"
                          disabled={isRecordingOrPaused}
                          onClick={handleClearScenario}
                          title="Очистить текущий сценарий"
                          className="flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Очистить</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleSaveScenarioToDisk}
                          title="Сохранить сценарий как .json файл в папку"
                          className="ml-auto flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-blue-300 hover:bg-slate-700"
                        >
                          <Download className="h-3 w-3" />
                          <span>Сохранить .json</span>
                        </button>
                      </>
                    )}
                  </div>
                  <div className="mt-1.5 text-[10px] text-slate-400">
                    {hasScenarioText
                      ? 'Новый файл или вставка из буфера автоматически заменит текущий сценарий.'
                      : 'Перетащите .json файл сюда или вставьте ответ от ИИ.'}
                  </div>
                </div>

                {/* Optional Collapsible Starter Examples (off by default) */}
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setShowExampleTemplates((v) => !v)}
                    className="text-[10px] font-medium text-slate-400 hover:text-slate-200"
                  >
                    {showExampleTemplates
                      ? 'Скрыть эталонные примеры'
                      : 'Показать эталонные примеры (для проверки)'}
                  </button>
                  {showExampleTemplates && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {STARTER_SCENARIO_TEMPLATES.map((tpl) => {
                        const active = scenarioValidation.script?.id === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            disabled={isRecordingOrPaused}
                            onClick={() =>
                              onChangeScenarioRawText(
                                active ? '' : JSON.stringify(tpl, null, 2),
                              )
                            }
                            className={`rounded-md border px-2 py-1 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                              active
                                ? 'border-blue-500 bg-blue-600/25 text-white'
                                : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {tpl.title}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {showJsonEditor && (
                  <textarea
                    rows={7}
                    disabled={isRecordingOrPaused}
                    value={scenarioRawText}
                    onChange={(e) => onChangeScenarioRawText(e.target.value)}
                    placeholder='Вставьте JSON сценария от ИИ ({ "version": "1.0", "steps": [...] })'
                    spellCheck={false}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-[10px] leading-relaxed text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-60"
                  />
                )}

                {/* 3. Validation Status & Step Preview Timeline */}
                {!hasScenarioText ? (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[10px] text-slate-400">
                    Плеер ждёт внешний сценарий — откройте <span className="text-slate-200">.json</span>{' '}
                    файл с диска или вставьте ответ от ИИ.
                  </div>
                ) : scenarioValidation.errors.length > 0 ? (
                  <div className="rounded-lg border border-rose-500/45 bg-rose-950/50 p-2.5 text-[11px] text-rose-200 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Ошибки в сценарии</span>
                    </div>
                    {scenarioValidation.errors.slice(0, 4).map((err, i) => (
                      <div key={i} className="text-[10px] leading-snug text-rose-200/90">
                        • {err}
                      </div>
                    ))}
                  </div>
                ) : scenarioValidation.script ? (
                  <div className="space-y-1.5 border-t border-slate-800/80 pt-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[11px] font-semibold text-white">
                        {scenarioValidation.script.title}
                      </span>
                      <span className="font-mono-num shrink-0 text-[10px] text-slate-400">
                        ~{estScenarioSec} с · {scenarioValidation.stepPreviews.length} шаг.
                      </span>
                    </div>

                    {scenarioValidation.warnings.length > 0 && (
                      <div className="text-[10px] leading-snug text-amber-300/90">
                        {scenarioValidation.warnings[0]}
                      </div>
                    )}

                    <div className="max-h-36 overflow-y-auto cad-scroll divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1">
                      {scenarioValidation.stepPreviews.map((st) => (
                        <div
                          key={st.index}
                          className="flex items-center justify-between gap-2 py-1 text-[10px]"
                        >
                          <div className="min-w-0 truncate text-slate-200">
                            <span className="font-mono-num mr-1.5 text-slate-500">
                              {st.index}.
                            </span>
                            <span>{st.label}</span>
                            {st.targetSummary && (
                              <span className="ml-1.5 text-slate-400">
                                · {st.targetSummary}
                                {st.matchedCount !== undefined ? ` (${st.matchedCount})` : ''}
                              </span>
                            )}
                          </div>
                          <span className="font-mono-num shrink-0 text-slate-400">
                            {(st.estimatedDurationMs / 1000).toFixed(1)}с
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] text-slate-400">
                    Звуки сборки, фасадов и света
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeConfig({ sfxEnabled: !config.sfxEnabled })}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                      config.sfxEnabled
                        ? 'border-teal-500 bg-teal-500/20 text-teal-200'
                        : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:bg-slate-800'
                    }`}
                  >
                    {config.sfxEnabled ? (
                      <Volume2 className="h-3 w-3" />
                    ) : (
                      <VolumeX className="h-3 w-3" />
                    )}
                    <span>{config.sfxEnabled ? 'Вкл' : 'Выкл'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Narration & Captions */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-300">
                  Комментарии к действиям
                </span>
                {config.mode !== 'cinematic' && (
                  <div className="flex items-center rounded-md border border-slate-700 bg-slate-800 p-0.5">
                    {(['detailed', 'concise'] as NarrationDetailStyle[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => onChangeConfig({ detailStyle: st })}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                          config.detailStyle === st
                            ? 'bg-slate-700 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {st === 'detailed' ? 'Подробно' : 'Кратко'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {NARRATION_OPTIONS.map((opt) => {
                  const active = config.narrationOutput === opt.id;
                  const disabled = config.mode === 'cinematic' && opt.id !== 'silent' && opt.id !== 'captions-only';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => onChangeConfig({ narrationOutput: opt.id })}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-35 ${
                        active
                          ? 'border-teal-500 bg-teal-500/20 text-teal-200'
                          : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {opt.id === 'silent' ? (
                        <VolumeX className="h-3.5 w-3.5 shrink-0" />
                      ) : opt.id === 'captions-only' ? (
                        <Captions className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {voiceEnabled && (
                <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-medium text-slate-400">Озвучка</span>
                    <div className="flex items-center rounded-md border border-slate-700 bg-slate-800 p-0.5">
                      {(
                        [
                          { id: 'gemini-tts', label: 'ИИ-диктор в файл' },
                          { id: 'browser-speech', label: 'Голос браузера' },
                        ] as Array<{ id: VoiceEngineMode; label: string }>
                      ).map((eng) => (
                        <button
                          key={eng.id}
                          type="button"
                          onClick={() => onChangeConfig({ voiceEngine: eng.id })}
                          className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                            config.voiceEngine === eng.id
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {eng.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {config.voiceEngine === 'gemini-tts' ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {GEMINI_VOICE_OPTIONS.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => onChangeConfig({ geminiVoice: v.id })}
                          className={`rounded-md border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                            config.geminiVoice === v.id
                              ? 'border-blue-500 bg-blue-600/25 text-white'
                              : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] leading-snug text-slate-400">
                      Системный голос озвучивает шаги в реальном времени (в сам .webm-файл вшивается
                      при выборе «ИИ-диктор в файл» или при записи с микрофоном).
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={isRecordingOrPaused}
                  onClick={() => onChangeConfig({ micEnabled: !config.micEnabled })}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                    config.micEnabled
                      ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {config.micEnabled ? (
                    <Mic className="h-3.5 w-3.5" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  <span>{config.micEnabled ? 'Микрофон ВКЛ' : 'Микрофон ВЫКЛ'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onChangeConfig({ showStepBanner: !config.showStepBanner })}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    config.showStepBanner
                      ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                      : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  <span>Плашка шага</span>
                </button>
              </div>
            </div>

            {/* Auto-Assembly Specific Options */}
            {config.mode === 'timelapse' && (
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">Сценарий сборки</span>
                  <div className="flex items-center rounded-md border border-slate-700 bg-slate-800 p-0.5">
                    {(
                      [
                        { id: 'kitchen-pro', label: 'Кухня + Шоурум' },
                        { id: 'classic-center', label: 'Подетальная' },
                      ] as const
                    ).map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        disabled={isRecordingOrPaused}
                        onClick={() => onChangeConfig({ timelapseScenario: sc.id })}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                          config.timelapseScenario === sc.id
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {config.timelapseScenario === 'classic-center' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-300">Порядок сборки</span>
                    <div className="flex items-center rounded-md border border-slate-700 bg-slate-800 p-0.5">
                      {(
                        [
                          { id: 'left-to-right', label: 'Слева направо' },
                          { id: 'by-number', label: 'По нумерации' },
                        ] as const
                      ).map((ord) => (
                        <button
                          key={ord.id}
                          type="button"
                          disabled={isRecordingOrPaused}
                          onClick={() => onChangeConfig({ timelapseOrder: ord.id })}
                          className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                            config.timelapseOrder === ord.id
                              ? 'bg-slate-700 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {ord.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-400">
                    Звуки сборки (евровинты, молоток, петли)
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeConfig({ sfxEnabled: !config.sfxEnabled })}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                      config.sfxEnabled
                        ? 'border-teal-500 bg-teal-500/20 text-teal-200'
                        : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:bg-slate-800'
                    }`}
                  >
                    {config.sfxEnabled ? (
                      <Volume2 className="h-3 w-3" />
                    ) : (
                      <VolumeX className="h-3 w-3" />
                    )}
                    <span>{config.sfxEnabled ? 'Вкл' : 'Выкл'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Camera Choreography Effects (for tutorial / cinematic / classic-center) */}
            {config.mode !== 'scenario' && (
              <div className="space-y-1.5 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                    <Camera className="h-3.5 w-3.5 text-slate-400" />
                    Эффект камеры (3D)
                  </span>
                  <span className="text-[10px] text-slate-400">Пауза при вращении мышью</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CAMERA_EFFECT_OPTIONS.map((fx) => {
                    const active = config.cameraEffect === fx.id;
                    return (
                      <button
                        key={fx.id}
                        type="button"
                        onClick={() => onChangeConfig({ cameraEffect: fx.id })}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-blue-500 bg-blue-600/25 text-white'
                            : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {fx.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quality Selector */}
            <div className="flex items-center justify-between border-t border-slate-800 pt-3">
              <span className="text-[11px] font-semibold text-slate-300">Качество (.webm)</span>
              <div className="flex items-center rounded-md border border-slate-700 bg-slate-800 p-0.5">
                {(['720p', '1080p'] as RecordingQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isRecordingOrPaused}
                    onClick={() => onChangeConfig({ quality: q })}
                    className={`rounded px-2 py-0.5 font-mono-num text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                      config.quality === q
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {q === '720p' ? '720p HD' : '1080p FHD'}
                  </button>
                ))}
              </div>
            </div>

            {/* Start / Stop CTA */}
            <div className="border-t border-slate-800 pt-3">
              {!isRecordingOrPaused ? (
                <button
                  type="button"
                  disabled={
                    (config.mode === 'timelapse' && moduleCount === 0) ||
                    (config.mode === 'scenario' && !scenarioValidation.valid)
                  }
                  onClick={onStartRecording}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Film className="h-4 w-4" />
                  <span>
                    {config.mode === 'scenario'
                      ? !scenarioValidation.valid
                        ? 'Загрузите корректный JSON сценарий'
                        : `Записать по сценарию (~${estScenarioSec} с)`
                      : config.mode === 'timelapse'
                        ? moduleCount === 0
                          ? 'Добавьте хотя бы 1 модуль для сборки'
                          : `Снять авто-сборку (${moduleCount} мод.)`
                        : 'Начать запись 3D / 2D сцены'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={status === 'finishing'}
                  onClick={onStopRecording}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{status === 'finishing' ? 'Сохраняем ролик…' : 'Остановить и сохранить'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. Completed Recording Preview & Export Modal */}
      {completedRecording && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-5 backdrop-blur-xs"
          onClick={onDiscardCompleted}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-3 text-white shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Film className="h-4 w-4 shrink-0 text-red-400" />
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold">Видеозапись готова</h2>
                  <div className="flex items-center gap-2 text-[11px] text-slate-300 font-mono-num">
                    <span>Длительность {formatShortClock(completedRecording.durationSec)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFileSizeMb(completedRecording.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Реплик: {completedRecording.cues.length}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onDiscardCompleted}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body: Video Player + Editable Narration Timeline */}
            <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12 overflow-hidden">
              <div className="flex flex-col items-center justify-center bg-slate-950 p-3 lg:col-span-7">
                {completedRecording.sizeBytes === 0 || videoErrorId === completedRecording.id ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-6 text-center text-xs text-slate-300">
                    <AlertCircle className="h-6 w-6 text-amber-400" />
                    <span>
                      Не удалось воспроизвести ролик во встроенном плеере ({completedRecording.mimeType},{' '}
                      {formatFileSizeMb(completedRecording.sizeBytes)}). Попробуйте скачать файл `.webm`.
                    </span>
                  </div>
                ) : (
                  <video
                    key={completedRecording.id}
                    src={completedRecording.blobUrl}
                    controls
                    autoPlay
                    playsInline
                    preload="auto"
                    onError={() => setVideoErrorId(completedRecording.id)}
                    className="max-h-[60vh] w-full rounded-lg bg-black shadow-lg"
                  />
                )}
              </div>

              <div className="flex min-h-0 flex-col border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50 lg:col-span-5">
                <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 shrink-0">
                  <span className="text-xs font-bold text-slate-800">
                    Сценарий и титры (можно править)
                  </span>
                  {completedRecording.cues.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const txt = buildNarrationText(completedRecording.cues, projectName);
                        navigator.clipboard?.writeText(txt).then(() => {
                          setCopiedScript(true);
                          window.setTimeout(() => setCopiedScript(false), 1800);
                        });
                      }}
                      className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline"
                    >
                      {copiedScript ? <Check className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                      <span>{copiedScript ? 'Скопировано' : 'Копировать текст'}</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto cad-scroll p-3 space-y-2">
                  {completedRecording.cues.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                      Видео записано без реплик (тихий режим). Можно скачать готовый ролик в `.webm`.
                    </div>
                  ) : (
                    completedRecording.cues.map((cue, idx) => (
                      <div
                        key={cue.id}
                        className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700 truncate">
                            {idx + 1}. {cue.title}
                          </span>
                          <span className="font-mono-num shrink-0">
                            {formatShortClock(cue.timeSec)} ·{' '}
                            {cue.workspace === '2d-drawing'
                              ? '2D Чертёж'
                              : cue.workspace === '2d-ortho'
                                ? '2D Вид'
                                : cue.workspace === 'module-card'
                                  ? 'Карточка'
                                  : '3D'}
                          </span>
                        </div>
                        <textarea
                          rows={2}
                          value={cue.phrase}
                          onChange={(e) => onUpdateCompletedCuePhrase(cue.id, e.target.value)}
                          className="w-full resize-none rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Footer Export Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={completedRecording.blobUrl}
                  download={`${safeFileBase}.webm`}
                  className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Скачать видео (.webm)</span>
                </a>

                {completedRecording.cues.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        triggerTextDownload(
                          buildSrtSubtitles(completedRecording.cues),
                          `${safeFileBase}.srt`,
                        )
                      }
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Captions className="h-3.5 w-3.5" />
                      <span>Субтитры (.srt)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        triggerTextDownload(
                          buildNarrationText(completedRecording.cues, projectName),
                          `${safeFileBase}_script.txt`,
                        )
                      }
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Сценарий (.txt)</span>
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onDiscardCompleted}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
