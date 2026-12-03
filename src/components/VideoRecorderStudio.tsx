import React, { useState } from 'react';
import {
  Camera,
  Captions,
  Check,
  Download,
  FileText,
  Film,
  Mic,
  MicOff,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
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
  VoiceEngineMode,
} from '../types/recording';
import {
  buildNarrationText,
  buildSrtSubtitles,
  formatShortClock,
} from '../utils/narrationScript';

interface VideoRecorderStudioProps {
  panelOpen: boolean;
  onTogglePanel: (open?: boolean) => void;
  config: RecorderConfig;
  onChangeConfig: (patch: Partial<RecorderConfig>) => void;
  status: RecordingStatus;
  elapsedSec: number;
  liveCue: RecordedCue | null;
  liveCueCount: number;
  moduleCount: number;
  projectName: string;
  timelapseProgress: { current: number; total: number } | null;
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
  moduleCount,
  projectName,
  timelapseProgress,
  completedRecording,
  onStartRecording,
  onPauseResume,
  onStopRecording,
  onDiscardCompleted,
  onUpdateCompletedCuePhrase,
}) => {
  const [copiedScript, setCopiedScript] = useState(false);

  const isRecordingOrPaused = status === 'recording' || status === 'paused' || status === 'finishing';
  const voiceEnabled =
    config.mode !== 'cinematic' &&
    (config.narrationOutput === 'voice-and-captions' || config.narrationOutput === 'voice-only');
  const captionsEnabled =
    config.narrationOutput === 'voice-and-captions' || config.narrationOutput === 'captions-only';

  const safeFileBase =
    projectName.trim().replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_') || 'pro100_video';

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

          <span className="whitespace-nowrap text-[11px] font-medium text-slate-300">
            {timelapseProgress
              ? `Сборка ${timelapseProgress.current}/${timelapseProgress.total}`
              : config.mode === 'tutorial'
                ? 'Обучающий'
                : config.mode === 'cinematic'
                  ? 'Кино-облёт'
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
          className="fixed top-14 right-3 sm:right-5 z-40 flex w-[calc(100vw-1.5rem)] max-w-[392px] flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-slate-900/95 text-slate-100 shadow-2xl"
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
                  Обучающие ролики, облёт камеры, озвучка и титры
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

          <div className="max-h-[76vh] overflow-y-auto cad-scroll p-3.5 space-y-3.5 text-xs">
            {/* Mode Selector (3 modes) */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">Режим ролика</div>
              <div className="grid grid-cols-3 gap-1.5">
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
                      className={`flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors disabled:opacity-60 ${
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

            {/* Camera Choreography Effects */}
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
                  disabled={config.mode === 'timelapse' && moduleCount === 0}
                  onClick={onStartRecording}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Film className="h-4 w-4" />
                  <span>
                    {config.mode === 'timelapse'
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
                <video
                  src={completedRecording.blobUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[60vh] w-full rounded-lg bg-black shadow-lg"
                />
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
