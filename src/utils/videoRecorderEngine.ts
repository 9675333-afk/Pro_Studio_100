import {
  AssemblySfxKind,
  CompletedRecording,
  GeminiVoiceName,
  NarrationOutputMode,
  RecordedCue,
  RecordedCueCategory,
  RecordingMode,
  RecordingQuality,
  RecordingWorkspace,
  ScenarioTransitionState,
  VoiceEngineMode,
} from '../types/recording';
import { playAssemblySoundOnContext } from './assemblySfx';

export interface RecorderEngineCallbacks {
  onBeforeFrame?: () => void;
  onActiveCueChange?: (cue: RecordedCue | null) => void;
  onStatsTick?: (elapsedSec: number) => void;
  onTtsError?: (message: string) => void;
}

export interface StartRecorderOptions {
  mode: RecordingMode;
  narrationOutput: NarrationOutputMode;
  voiceEngine: VoiceEngineMode;
  geminiVoice: GeminiVoiceName;
  quality: RecordingQuality;
  micEnabled: boolean;
  showStepBanner: boolean;
  sfxEnabled?: boolean;
}

interface QueuedSpeechItem {
  id: string;
  text: string;
  voiceName: GeminiVoiceName;
  cueStartSec: number;
}

function chooseSupportedMimeType(hasAudio: boolean): string {
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ]
    : [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) {
      return c;
    }
  }
  return 'video/webm';
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,!?;:]+$/, '')}…`;
          return lines;
        }
      }
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawFittedImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  bgFill: string,
): void {
  ctx.fillStyle = bgFill;
  ctx.fillRect(0, 0, dstW, dstH);
  if (srcW <= 0 || srcH <= 0) return;

  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;
  let drawW = dstW;
  let drawH = dstH;
  let offsetX = 0;
  let offsetY = 0;

  if (srcAspect > dstAspect) {
    drawW = dstW;
    drawH = dstW / srcAspect;
    offsetY = (dstH - drawH) * 0.5;
  } else {
    drawH = dstH;
    drawW = dstH * srcAspect;
    offsetX = (dstW - drawW) * 0.5;
  }

  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

export class ProjectVideoRecorder {
  private callbacks: RecorderEngineCallbacks;
  private options: StartRecorderOptions | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private stream: MediaStream | null = null;

  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private keepAliveOsc: OscillatorNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private activeAudioSource: AudioBufferSourceNode | null = null;

  private timerId = 0;
  private statsTimerId = 0;
  private startPerfMs = 0;
  private pausedAccumMs = 0;
  private pauseStartMs = 0;
  private isPaused = false;
  private userPaused = false;
  private renderStallActive = false;
  private isStopping = false;
  private fadeOutAlpha = 0;
  private transitionState: ScenarioTransitionState = {
    effect: 'fade-black',
    alpha: 0,
    barsRatio: 0,
  };
  private drawInFlight = false;
  private lastDrawPerfMs = 0;
  private videoTrack: (MediaStreamTrack & { requestFrame?: () => void }) | null = null;
  private visibilityHandler: (() => void) | null = null;

  private cues: RecordedCue[] = [];
  private activeCue: RecordedCue | null = null;
  private cueHideAtPerf = 0;

  // 2D SVG Sheet rasterization cache
  private lastSvgMarkup = '';
  private lastSvgImage: HTMLImageElement | null = null;
  private lastSvgSnapshotMs = 0;
  private svgConverting = false;

  // TTS Queue + Cache
  private ttsQueue: QueuedSpeechItem[] = [];
  private ttsBusy = false;
  private ttsCache = new Map<string, AudioBuffer>();
  private ttsNotifiedError = false;
  private speechWaitResolvers: Array<() => void> = [];

  constructor(callbacks: RecorderEngineCallbacks) {
    this.callbacks = callbacks;
  }

  public getElapsedSec(): number {
    if (!this.startPerfMs) return 0;
    const now = this.isPaused ? this.pauseStartMs : performance.now();
    return Math.max(0, (now - this.startPerfMs - this.pausedAccumMs) / 1000);
  }

  public getCues(): RecordedCue[] {
    return [...this.cues];
  }

  public updateOptions(patch: Partial<StartRecorderOptions>): void {
    if (!this.options) return;
    this.options = { ...this.options, ...patch };
  }

  public setFadeOutAlpha(alpha: number): void {
    const a = Math.max(0, Math.min(1, alpha));
    this.fadeOutAlpha = a;
    this.transitionState = { ...this.transitionState, effect: 'fade-black', alpha: a };
  }

  public setTransitionState(state: ScenarioTransitionState): void {
    this.transitionState = {
      effect: state.effect,
      alpha: Math.max(0, Math.min(1, state.alpha)),
      barsRatio: Math.max(0, Math.min(1, state.barsRatio)),
    };
    this.fadeOutAlpha = state.effect === 'fade-black' ? this.transitionState.alpha : 0;
  }

  public setRenderStall(active: boolean): void {
    if (this.renderStallActive === active) return;
    this.renderStallActive = active;
    this.syncPauseState();
  }

  private syncPauseState(): void {
    if (!this.mediaRecorder || this.isStopping) return;
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const shouldPause = this.userPaused || this.renderStallActive || hidden;

    if (shouldPause && !this.isPaused) {
      this.isPaused = true;
      this.pauseStartMs = performance.now();
      if (this.mediaRecorder.state === 'recording') {
        this.mediaRecorder.pause();
      }
      if (this.userPaused && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.pause();
      }
    } else if (!shouldPause && this.isPaused) {
      const gap = Math.max(0, performance.now() - this.pauseStartMs);
      this.pausedAccumMs += gap;
      this.cueHideAtPerf += gap;
      this.lastDrawPerfMs = performance.now();
      this.isPaused = false;
      if (this.mediaRecorder.state === 'paused') {
        this.mediaRecorder.resume();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.resume();
      }
    }
  }

  public async start(options: StartRecorderOptions): Promise<void> {
    if (this.mediaRecorder) return;
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Браузер не поддерживает запись видео (MediaRecorder API).');
    }

    this.options = { ...options };
    this.chunks = [];
    this.cues = [];
    this.activeCue = null;
    this.cueHideAtPerf = 0;
    this.ttsQueue = [];
    this.ttsBusy = false;
    this.ttsNotifiedError = false;
    this.lastSvgMarkup = '';
    this.lastSvgImage = null;
    this.isPaused = false;
    this.userPaused = false;
    this.renderStallActive = false;
    this.isStopping = false;
    this.fadeOutAlpha = 0;
    this.transitionState = { effect: 'fade-black', alpha: 0, barsRatio: 0 };
    this.drawInFlight = false;
    this.lastDrawPerfMs = 0;
    this.videoTrack = null;

    const width = options.quality === '1080p' ? 1920 : 1280;
    const height = options.quality === '1080p' ? 1080 : 720;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось создать 2D-холст для записи видео.');
    }
    this.canvas = canvas;
    this.ctx = ctx;

    // Setup Web Audio pipeline so Gemini TTS / Microphone are baked directly into the recorded video track
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtxCtor) {
      try {
        this.audioCtx = new AudioCtxCtor();
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume();
        }
        this.audioDest = this.audioCtx.createMediaStreamDestination();
        // Keep an ultra-quiet keepalive oscillator so MediaRecorder always locks an active audio track cleanly
        const keepOsc = this.audioCtx.createOscillator();
        const keepGain = this.audioCtx.createGain();
        keepGain.gain.value = 0.00001;
        keepOsc.connect(keepGain);
        keepGain.connect(this.audioDest);
        keepOsc.start();
        this.keepAliveOsc = keepOsc;
      } catch {
        this.audioCtx = null;
        this.audioDest = null;
        this.keepAliveOsc = null;
      }
    }

    if (options.micEnabled && navigator.mediaDevices?.getUserMedia && this.audioCtx && this.audioDest) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.micSource = this.audioCtx.createMediaStreamSource(this.micStream);
        this.micSource.connect(this.audioDest);
      } catch {
        this.callbacks.onTtsError?.('Микрофон недоступен или доступ отклонён — пишем без микрофона.');
      }
    }

    // Use manual requestFrame() gating via captureStream(0) when supported so browser/GPU stalls never record frozen duplicate frames
    const probeStream = canvas.captureStream(0);
    const probeTrack = probeStream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;
    const supportsRequestFrame = Boolean(probeTrack && typeof probeTrack.requestFrame === 'function');
    const canvasStream = supportsRequestFrame ? probeStream : canvas.captureStream(30);
    if (!supportsRequestFrame) {
      probeStream.getTracks().forEach((t) => t.stop());
    } else if (probeTrack) {
      this.videoTrack = probeTrack;
    }

    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    const audioTracks = this.audioDest ? this.audioDest.stream.getAudioTracks() : [];
    if (audioTracks.length > 0) {
      tracks.push(...audioTracks);
    }
    this.stream = new MediaStream(tracks);

    const mimeType = chooseSupportedMimeType(audioTracks.length > 0);
    const videoBitsPerSecond = options.quality === '1080p' ? 6_500_000 : 3_500_000;
    this.mediaRecorder = new MediaRecorder(this.stream, {
      mimeType,
      videoBitsPerSecond,
    });

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => this.syncPauseState();
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    this.startPerfMs = performance.now();
    this.pausedAccumMs = 0;
    this.pauseStartMs = 0;

    // Render initial canvas frame, start MediaRecorder, and immediately push Frame #0 via requestFrame()
    this.drawCompositeFrame(true);
    this.mediaRecorder.start(400);
    this.drawCompositeFrame(true);

    // 30 FPS compositor loop (setInterval stays steady even during WebGL idle)
    this.timerId = window.setInterval(() => {
      if (!this.isPaused && !this.isStopping) {
        this.drawCompositeFrame(false);
      }
    }, 33);

    this.statsTimerId = window.setInterval(() => {
      if (!this.isPaused && !this.isStopping) {
        this.callbacks.onStatsTick?.(this.getElapsedSec());
      }
    }, 250);
  }

  public pause(): void {
    if (!this.mediaRecorder || this.userPaused) return;
    this.userPaused = true;
    this.syncPauseState();
  }

  public resume(): void {
    if (!this.mediaRecorder || !this.userPaused) return;
    this.userPaused = false;
    this.syncPauseState();
  }

  public playAssemblySfx(kind: AssemblySfxKind, variant = 0): void {
    if (!this.options || this.options.sfxEnabled === false || this.isPaused || this.isStopping) {
      return;
    }
    if (!this.audioCtx) return;
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    const outputs: AudioNode[] = [this.audioCtx.destination];
    if (this.audioDest) outputs.push(this.audioDest);
    playAssemblySoundOnContext(this.audioCtx, outputs, kind, variant);
  }

  public pushCue(
    title: string,
    phrase: string,
    category: RecordedCueCategory,
    workspace: RecordingWorkspace,
    speak = true,
  ): RecordedCue | null {
    if (!this.mediaRecorder || !this.options || this.isPaused || this.isStopping) return null;

    const cleanPhrase = phrase.trim();
    if (!cleanPhrase) return null;

    // Avoid duplicating the exact same cue within 1.5s
    const timeSec = this.getElapsedSec();
    if (
      this.activeCue &&
      this.activeCue.phrase === cleanPhrase &&
      timeSec - this.activeCue.timeSec < 1.8
    ) {
      return null;
    }

    const estDuration = Math.min(7.5, Math.max(2.6, cleanPhrase.length * 0.068));
    const cue: RecordedCue = {
      id: `cue_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timeSec,
      durationSec: estDuration,
      category,
      title,
      phrase: cleanPhrase,
      workspace,
    };

    this.cues.push(cue);
    this.activeCue = cue;
    this.cueHideAtPerf = performance.now() + estDuration * 1000;
    this.callbacks.onActiveCueChange?.(cue);

    const out = this.options.narrationOutput;
    const shouldSpeak = speak && (out === 'voice-and-captions' || out === 'voice-only');
    if (shouldSpeak && this.options.mode !== 'cinematic') {
      this.enqueueSpeech({
        id: cue.id,
        text: cleanPhrase,
        voiceName: this.options.geminiVoice,
        cueStartSec: timeSec,
      });
    }

    return cue;
  }

  public waitForSpeechIdle(timeoutMs = 12000): Promise<void> {
    if (!this.ttsBusy && this.ttsQueue.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve();
        }
      }, timeoutMs);
      this.speechWaitResolvers.push(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve();
        }
      });
    });
  }

  private flushSpeechWaiters(): void {
    if (this.ttsBusy || this.ttsQueue.length > 0) return;
    const list = this.speechWaitResolvers.splice(0, this.speechWaitResolvers.length);
    list.forEach((fn) => fn());
  }

  private enqueueSpeech(item: QueuedSpeechItem): void {
    // Keep queue bounded so rapid dragging never piles up 20 stale phrases
    if (this.ttsQueue.length >= 3) {
      this.ttsQueue.shift();
    }
    this.ttsQueue.push(item);
    void this.processSpeechQueue();
  }

  private async processSpeechQueue(): Promise<void> {
    if (this.ttsBusy || this.isStopping) return;
    this.ttsBusy = true;

    while (this.ttsQueue.length > 0 && !this.isStopping && this.options) {
      const next = this.ttsQueue.shift();
      if (!next) continue;

      if (this.options.voiceEngine === 'gemini-tts') {
        await this.playGeminiTtsItem(next);
      } else {
        await this.playBrowserSpeechItem(next.text);
      }
    }

    this.ttsBusy = false;
    this.flushSpeechWaiters();
  }

  private async playGeminiTtsItem(item: QueuedSpeechItem): Promise<void> {
    if (!this.audioCtx) return;
    try {
      const cacheKey = `${item.voiceName}::${item.text}`;
      let audioBuffer = this.ttsCache.get(cacheKey);

      if (!audioBuffer) {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: item.text,
            voiceName: item.voiceName,
          }),
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          const msg =
            typeof payload?.message === 'string'
              ? payload.message
              : `Ошибка озвучки (${res.status})`;
          if (!this.ttsNotifiedError) {
            this.ttsNotifiedError = true;
            this.callbacks.onTtsError?.(msg);
          }
          // Fallback to browser speech so user still hears narration live
          await this.playBrowserSpeechItem(item.text);
          return;
        }
        const data = (await res.json()) as { audioBase64?: string };
        if (!data.audioBase64 || this.isStopping) return;

        const arrayBuf = decodeBase64ToArrayBuffer(data.audioBase64);
        audioBuffer = await this.audioCtx.decodeAudioData(arrayBuf);
        if (this.ttsCache.size > 40) {
          const firstKey = this.ttsCache.keys().next().value;
          if (firstKey) this.ttsCache.delete(firstKey);
        }
        this.ttsCache.set(cacheKey, audioBuffer);
      }

      if (this.isStopping || !this.audioCtx) return;

      // Update caption visibility duration to cover actual speech length
      const spokenDur = audioBuffer.duration;
      const matchingCue = this.cues.find((c) => c.id === item.id);
      if (matchingCue) {
        matchingCue.durationSec = Math.max(matchingCue.durationSec, spokenDur + 0.4);
      }
      if (this.activeCue?.id === item.id) {
        this.cueHideAtPerf = Math.max(
          this.cueHideAtPerf,
          performance.now() + (spokenDur + 0.45) * 1000,
        );
      }

      await new Promise<void>((resolve) => {
        if (!this.audioCtx || this.isStopping) {
          resolve();
          return;
        }
        const src = this.audioCtx.createBufferSource();
        src.buffer = audioBuffer!;
        // Play to speakers AND bake directly into recorded video audio destination
        src.connect(this.audioCtx.destination);
        if (this.audioDest) {
          src.connect(this.audioDest);
        }
        this.activeAudioSource = src;
        src.onended = () => {
          if (this.activeAudioSource === src) {
            this.activeAudioSource = null;
          }
          resolve();
        };
        src.start();
      });
    } catch {
      await this.playBrowserSpeechItem(item.text);
    }
  }

  private playBrowserSpeechItem(text: string): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || this.isStopping) {
        resolve();
        return;
      }
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'ru-RU';
        utter.rate = 1.05;
        const voices = window.speechSynthesis.getVoices();
        const ruVoice =
          voices.find((v) => v.lang.toLowerCase().startsWith('ru') && /google|yandex|milena|irina|pavel/i.test(v.name)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('ru'));
        if (ruVoice) utter.voice = ruVoice;

        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        const safetyTimer = window.setTimeout(finish, 9500);
        utter.onend = () => {
          window.clearTimeout(safetyTimer);
          finish();
        };
        utter.onerror = () => {
          window.clearTimeout(safetyTimer);
          finish();
        };
        window.speechSynthesis.speak(utter);
      } catch {
        resolve();
      }
    });
  }

  public async stop(): Promise<CompletedRecording | null> {
    if (!this.mediaRecorder || !this.options) return null;
    const recorder = this.mediaRecorder;
    if (recorder.state === 'recording') {
      this.drawCompositeFrame(true);
    }
    this.isStopping = true;
    const savedMode = this.options.mode;
    const durationSec = this.getElapsedSec();

    window.clearInterval(this.timerId);
    window.clearInterval(this.statsTimerId);
    this.ttsQueue = [];
    this.flushSpeechWaiters();

    try {
      this.activeAudioSource?.stop();
    } catch {
      // ignore
    }
    this.activeAudioSource = null;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    const mimeType = recorder.mimeType || 'video/webm';

    const blob = await new Promise<Blob>((resolve) => {
      let settled = false;
      const finishStop = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(fallbackTimer);
        resolve(new Blob(this.chunks, { type: mimeType }));
      };
      const fallbackTimer = window.setTimeout(finishStop, 3000);
      recorder.onstop = finishStop;

      if (recorder.state !== 'inactive') {
        try {
          if (recorder.state === 'recording') {
            recorder.requestData();
          }
        } catch {
          // ignore requestData errors on browsers that disallow it
        }
        try {
          recorder.stop();
        } catch {
          finishStop();
        }
      } else {
        finishStop();
      }
    });

    this.cleanupStreams();

    const blobUrl = URL.createObjectURL(blob);
    this.callbacks.onActiveCueChange?.(null);

    return {
      id: `rec_${Date.now().toString(36)}`,
      blob,
      blobUrl,
      mimeType,
      durationSec,
      sizeBytes: blob.size,
      mode: savedMode,
      cues: [...this.cues],
      createdAt: new Date().toISOString(),
    };
  }

  private cleanupStreams(): void {
    this.mediaRecorder = null;
    if (typeof document !== 'undefined' && this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.videoTrack) {
      this.videoTrack = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.keepAliveOsc) {
      try {
        this.keepAliveOsc.stop();
        this.keepAliveOsc.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveOsc = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.audioDest = null;
    }
    this.canvas = null;
    this.ctx = null;
  }

  private refreshSvgSnapshotIfNeeded(svgEl: SVGSVGElement): void {
    const now = performance.now();
    if (this.svgConverting || now - this.lastSvgSnapshotMs < 220) return;

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    if (!clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    const vb = svgEl.viewBox.baseVal;
    const wAttr = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 1280;
    const hAttr = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 900;
    clone.setAttribute('width', String(wAttr));
    clone.setAttribute('height', String(hAttr));

    const serializer = new XMLSerializer();
    const rawSvg = serializer.serializeToString(clone);
    if (rawSvg === this.lastSvgMarkup) {
      this.lastSvgSnapshotMs = now;
      return;
    }

    this.lastSvgSnapshotMs = now;
    this.lastSvgMarkup = rawSvg;
    this.svgConverting = true;

    const svgBlob = new Blob([rawSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      this.lastSvgImage = img;
      URL.revokeObjectURL(url);
      this.svgConverting = false;
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      this.svgConverting = false;
    };
    img.src = url;
  }

  private drawCompositeFrame(force = false): void {
    if (this.drawInFlight || this.isStopping) return;
    if (!force && this.isPaused) return;
    const canvas = this.canvas;
    const ctx = this.ctx;
    const opts = this.options;
    if (!canvas || !ctx || !opts) return;

    const nowPerf = performance.now();
    if (!force && this.lastDrawPerfMs > 0 && nowPerf - this.lastDrawPerfMs < 20) {
      return;
    }

    this.drawInFlight = true;
    try {
      const W = canvas.width;
      const H = canvas.height;

      const sheetSvg = document.querySelector('svg[data-recorder-source="2d-sheet"]') as SVGSVGElement | null;
      const modalCanvas = document.querySelector('canvas[data-recorder-source="modal-3d"]') as HTMLCanvasElement | null;
      const mainCanvas = document.querySelector('canvas[data-recorder-source="3d"]') as HTMLCanvasElement | null;

      if (sheetSvg && sheetSvg.clientWidth > 0 && sheetSvg.clientHeight > 0) {
        this.refreshSvgSnapshotIfNeeded(sheetSvg);
        if (this.lastSvgImage) {
          drawFittedImage(
            ctx,
            this.lastSvgImage,
            this.lastSvgImage.naturalWidth || 1280,
            this.lastSvgImage.naturalHeight || 900,
            W,
            H,
            '#f1f5f9',
          );
        } else {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(0, 0, W, H);
        }
      } else if (modalCanvas && modalCanvas.width > 0 && modalCanvas.height > 0) {
        (modalCanvas as unknown as { __pro100RenderNow?: () => void }).__pro100RenderNow?.();
        drawFittedImage(ctx, modalCanvas, modalCanvas.width, modalCanvas.height, W, H, '#eef2f6');
      } else if (mainCanvas && mainCanvas.width > 0 && mainCanvas.height > 0) {
        this.callbacks.onBeforeFrame?.();
        drawFittedImage(ctx, mainCanvas, mainCanvas.width, mainCanvas.height, W, H, '#eef1f6');
      } else {
        ctx.fillStyle = '#eef1f6';
        ctx.fillRect(0, 0, W, H);
      }

      // Subtle cinematic letterbox framing when in cinematic showcase mode or scenario cinema-bars
      if (opts.mode === 'cinematic') {
        const barH = Math.round(H * 0.042);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(0, 0, W, barH);
        ctx.fillRect(0, H - barH, W, barH);
      } else if (this.transitionState.barsRatio > 0.004) {
        const barH = Math.round(H * 0.115 * this.transitionState.barsRatio);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.98)';
        ctx.fillRect(0, 0, W, barH);
        ctx.fillRect(0, H - barH, W, barH);
      }

      // Scene transition overlays (burned directly into the recorded .webm video)
      const tr = this.transitionState;
      const trAlpha = Math.max(tr.alpha, tr.effect === 'fade-black' ? this.fadeOutAlpha : 0);
      if (trAlpha > 0.004) {
        ctx.save();
        if (tr.effect === 'fade-black') {
          ctx.fillStyle = `rgba(2, 6, 23, ${trAlpha})`;
          ctx.fillRect(0, 0, W, H);
        } else if (tr.effect === 'fade-white') {
          ctx.fillStyle = `rgba(255, 251, 235, ${trAlpha})`;
          ctx.fillRect(0, 0, W, H);
        } else if (tr.effect === 'flash-glint') {
          const r = Math.hypot(W, H) * 0.52;
          const grad = ctx.createRadialGradient(W * 0.52, H * 0.45, 0, W * 0.52, H * 0.45, r);
          grad.addColorStop(0, `rgba(255, 252, 235, ${0.96 * trAlpha})`);
          grad.addColorStop(0.45, `rgba(255, 241, 196, ${0.55 * trAlpha})`);
          grad.addColorStop(1, 'rgba(255, 235, 180, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);
        } else if (tr.effect === 'iris') {
          const maxR = Math.hypot(W, H) * 0.55;
          const innerR = Math.max(0, (1 - trAlpha) * maxR);
          const grad = ctx.createRadialGradient(W * 0.5, H * 0.5, innerR * 0.78, W * 0.5, H * 0.5, Math.max(4, innerR));
          grad.addColorStop(0, 'rgba(2, 6, 23, 0)');
          grad.addColorStop(1, `rgba(2, 6, 23, ${Math.min(1, trAlpha * 1.15)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);
        } else if (tr.effect === 'curtain-wipe') {
          const halfW = W * 0.505 * trAlpha;
          ctx.fillStyle = '#020617';
          ctx.fillRect(0, 0, halfW, H);
          ctx.fillRect(W - halfW, 0, halfW, H);
        }
        ctx.restore();
      }

      // Expire subtitle smoothly
      const now = performance.now();
      if (this.activeCue && now > this.cueHideAtPerf) {
        this.activeCue = null;
        this.callbacks.onActiveCueChange?.(null);
      }

      const showCaptions =
        opts.narrationOutput === 'voice-and-captions' || opts.narrationOutput === 'captions-only';

      if (this.activeCue && (showCaptions || opts.showStepBanner)) {
        const remainingMs = this.cueHideAtPerf - now;
        const alpha = remainingMs < 350 ? Math.max(0, remainingMs / 350) : 1;
        ctx.save();
        ctx.globalAlpha = alpha;

        const scale = W / 1280;

        if (opts.showStepBanner && opts.mode !== 'cinematic') {
          const badgeFont = `${Math.round(14 * scale)}px "Plus Jakarta Sans", sans-serif`;
          ctx.font = `600 ${badgeFont}`;
          const label = this.activeCue.title;
          const padX = Math.round(14 * scale);
          const boxW = ctx.measureText(label).width + padX * 2;
          const boxH = Math.round(30 * scale);
          const bx = Math.round(28 * scale);
          const by = Math.round(24 * scale);

          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          drawRoundedRectPath(ctx, bx, by, boxW, boxH, 8 * scale);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = Math.max(1, scale);
          ctx.stroke();

          ctx.fillStyle = '#f8fafc';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + padX, by + boxH * 0.5);
        }

        if (showCaptions) {
          const fontSize = Math.round(23 * scale);
          const lineHeight = Math.round(31 * scale);
          ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
          const maxTextW = Math.round(W * 0.76);
          const lines = wrapCanvasText(ctx, this.activeCue.phrase, maxTextW, 3);

          let maxLineW = 0;
          for (const l of lines) {
            maxLineW = Math.max(maxLineW, ctx.measureText(l).width);
          }

          const padX = Math.round(24 * scale);
          const padY = Math.round(14 * scale);
          const boxW = Math.min(Math.round(W * 0.88), maxLineW + padX * 2);
          const boxH = lines.length * lineHeight + padY * 2;
          const bx = (W - boxW) * 0.5;
          const bottomMargin = opts.mode === 'cinematic' ? Math.round(H * 0.068) : Math.round(32 * scale);
          const by = H - bottomMargin - boxH;

          ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
          drawRoundedRectPath(ctx, bx, by, boxW, boxH, 12 * scale);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.lineWidth = Math.max(1, scale);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          lines.forEach((line, idx) => {
            ctx.fillText(line, W * 0.5, by + padY + lineHeight * (idx + 0.5));
          });
        }

        ctx.restore();
      }

      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        this.videoTrack?.requestFrame?.();
      }
      this.lastDrawPerfMs = performance.now();
    } finally {
      this.drawInFlight = false;
    }
  }
}
