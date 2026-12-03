// Pleasant Web Audio synthesizer for CAD dimension cascade animations & tool feedback

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

// Gentle C-major pentatonic frequencies (C5..A6) for warm marimba-like overall dimension cascade
const CASCADE_FREQS = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
  1567.98, // G6
  1760.0, // A6
];

// Soft warm F-major9 / D-minor9 kalimba-wood notes for interior fill dimensions (distinct from overall)
const INTERIOR_FREQS = [
  587.33, // D5
  698.46, // F5
  880.0, // A5
  1046.5, // C6
  1318.51, // E6
  1567.98, // G6
  1760.0, // A6
  2093.0, // C7
];

export function playDimensionCascadeNote(stepIndex: number, totalSteps = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freqIdx = Math.min(
      CASCADE_FREQS.length - 1,
      totalSteps <= 1
        ? 2
        : Math.floor((stepIndex * (CASCADE_FREQS.length - 1)) / Math.max(1, totalSteps - 1)) %
            CASCADE_FREQS.length,
    );
    const freq = CASCADE_FREQS[Math.max(0, freqIdx)];

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.18, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc1.connect(gain);
    osc2.connect(osc2Gain);
    osc2Gain.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.24);
    osc2.stop(now + 0.24);
  } catch {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}

export function playDimensionCompleteChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [783.99, 1046.5]; // G5 -> C6
    notes.forEach((freq, i) => {
      const start = now + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // Ignore audio errors
  }
}

/**
 * Distinct, gentle kalimba/glass-felt pulse for Interior Fill dimensions.
 * Softer harmonic envelope and F-major9 intervals so it feels distinctly different from overall dims.
 */
export function playInteriorCascadeNote(stepIndex: number, totalSteps = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freqIdx = Math.min(
      INTERIOR_FREQS.length - 1,
      totalSteps <= 1
        ? 1
        : Math.floor((stepIndex * (INTERIOR_FREQS.length - 1)) / Math.max(1, totalSteps - 1)) %
            INTERIOR_FREQS.length,
    );
    const freq = INTERIOR_FREQS[Math.max(0, freqIdx)];

    // Pure soft bell fundamental + gentle fifth-overtone wood resonance
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 1.5, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.14, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.18);
    osc2.stop(now + 0.18);
  } catch {
    // Ignore
  }
}

/**
 * Subtle tactile live tick while dragging the interior probe across each new shelf/divider.
 */
export function playInteriorLiveTick(segmentIndex: number): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freq = INTERIOR_FREQS[Math.max(0, segmentIndex) % INTERIOR_FREQS.length];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.25, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  } catch {
    // Ignore
  }
}

export function playInteriorCompleteChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [880.0, 1046.5, 1318.51]; // A5 -> C6 -> E6 airy triad settle
    notes.forEach((freq, i) => {
      const start = now + i * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.038, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  } catch {
    // Ignore
  }
}

/**
 * Soft tactile click when exiting dimension placement mode back to Select.
 */
export function playToolExitClick(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.028, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  } catch {
    // Ignore
  }
}

/**
 * Мягкий эффект шуршания (фильтрованный тёплый шум без резких тонов)
 * при плавном изменении габаритов модуля в карточке.
 */
export function playDimensionRustleSound(isGrowing: boolean): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const durationSec = isGrowing ? 0.38 : 0.34;
    const sampleCount = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Плавный розовый шум (без резкого белого шипения и тональных бипов)
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < sampleCount; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.9965 * b0 + white * 0.055;
      b1 = 0.965 * b1 + white * 0.14;
      b2 = 0.78 * b2 + white * 0.25;
      data[i] = (b0 + b1 + b2) * 0.38;
    }

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.setValueAtTime(1.15, now);
    if (isGrowing) {
      bandpass.frequency.setValueAtTime(520, now);
      bandpass.frequency.exponentialRampToValueAtTime(1280, now + durationSec * 0.85);
    } else {
      bandpass.frequency.setValueAtTime(1180, now);
      bandpass.frequency.exponentialRampToValueAtTime(480, now + durationSec * 0.85);
    }

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(2100, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.03);
    gain.gain.linearRampToValueAtTime(0.075, now + durationSec * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(bandpass);
    bandpass.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + durationSec + 0.02);
  } catch {
    // Ignore audio errors if blocked
  }
}

