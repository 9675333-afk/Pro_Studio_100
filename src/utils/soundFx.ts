// Pleasant Web Audio synthesizer for CAD dimension cascade animations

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

// Gentle C-major pentatonic frequencies (C5..A6) for warm marimba-like cascade notes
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

export function playDimensionCascadeNote(stepIndex: number, totalSteps = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freqIdx = Math.min(
      CASCADE_FREQS.length - 1,
      totalSteps <= 1 ? 2 : Math.floor((stepIndex * (CASCADE_FREQS.length - 1)) / Math.max(1, totalSteps - 1)) % CASCADE_FREQS.length,
    );
    const freq = CASCADE_FREQS[Math.max(0, freqIdx)];

    // Soft fundamental + gentle octave shimmer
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
    const notes = [783.99, 1046.5]; // G5 -> C6 soft settle chime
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

// Warm F-major9 / lydian kalimba-bell frequencies for interior filling cascade
const INTERIOR_CASCADE_FREQS = [
  349.23, // F4
  440.0, // A4
  523.25, // C5
  659.25, // E5
  698.46, // F5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
];

export function playInteriorCascadeNote(stepIndex: number, totalSteps = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freqIdx =
      totalSteps <= 1
        ? 2
        : Math.min(
            INTERIOR_CASCADE_FREQS.length - 1,
            Math.floor(
              (stepIndex * (INTERIOR_CASCADE_FREQS.length - 1)) / Math.max(1, totalSteps - 1),
            ),
          );
    const freq = INTERIOR_CASCADE_FREQS[Math.max(0, freqIdx)];

    // Glassy kalimba-harp timbre: warm sine body + soft 2x/3x harmonic shimmer through lowpass filter
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + 0.26);

    const oscBody = ctx.createOscillator();
    oscBody.type = 'sine';
    oscBody.frequency.setValueAtTime(freq, now);

    const oscBell = ctx.createOscillator();
    oscBell.type = 'sine';
    oscBell.frequency.setValueAtTime(freq * 2.5, now);

    const bellGain = ctx.createGain();
    bellGain.gain.setValueAtTime(0.14, now);
    bellGain.gain.exponentialRampToValueAtTime(0.01, now + 0.14);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.055, now + 0.009);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    oscBody.connect(filter);
    oscBell.connect(bellGain);
    bellGain.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);

    oscBody.start(now);
    oscBell.start(now);
    oscBody.stop(now + 0.3);
    oscBell.stop(now + 0.3);
  } catch {
    // Ignore audio errors
  }
}

export function playInteriorCompleteChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [698.46, 880.0, 1046.5]; // F5 -> A5 -> C6 warm triad bloom
    notes.forEach((freq, i) => {
      const start = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.045, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  } catch {
    // Ignore audio errors
  }
}
