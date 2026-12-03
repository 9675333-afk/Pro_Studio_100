import { AssemblySfxKind } from '../types/recording';

// Cache short noise buffer per AudioContext to avoid per-hit allocations
const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>();

function getPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const existing = noiseBufferCache.get(ctx);
  if (existing) return existing;

  const durationSec = 0.65;
  const len = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.996 * b0 + w * 0.06;
    b1 = 0.96 * b1 + w * 0.16;
    b2 = 0.74 * b2 + w * 0.28;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2) * 0.38));
  }
  noiseBufferCache.set(ctx, buf);
  return buf;
}

function connectToOutputs(node: AudioNode, outputs: AudioNode[]): void {
  for (const out of outputs) {
    try {
      node.connect(out);
    } catch {
      // ignore closed/incompatible node
    }
  }
}

/**
 * Synthesizes realistic, tactile woodworking & furniture hardware assembly SFX
 * onto any target AudioContext and one or more AudioNode destinations (e.g., live speakers + .webm recorder stream).
 */
export function playAssemblySoundOnContext(
  ctx: AudioContext,
  outputs: AudioNode[],
  kind: AssemblySfxKind,
  variant = 0,
): void {
  if (!ctx || outputs.length === 0) return;

  try {
    const now = ctx.currentTime;
    const pitchJit = 1 + (((variant % 5) - 2) * 0.032);
    const noiseBuf = getPinkNoiseBuffer(ctx);

    if (kind === 'part-slide') {
      // Soft wooden whoosh + gentle set-down knock
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(1.4, now);
      bp.frequency.setValueAtTime(420 * pitchJit, now);
      bp.frequency.exponentialRampToValueAtTime(860 * pitchJit, now + 0.18);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      src.connect(bp);
      bp.connect(gain);
      connectToOutputs(gain, outputs);
      src.start(now);
      src.stop(now + 0.26);
      return;
    }

    if (kind === 'carcass-lock') {
      // Solid chipboard frame join thud + crisp mechanical latch click
      const thump = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(155 * pitchJit, now);
      thump.frequency.exponentialRampToValueAtTime(48, now + 0.13);

      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(0.24, now + 0.006);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      thump.connect(thumpGain);
      connectToOutputs(thumpGain, outputs);
      thump.start(now);
      thump.stop(now + 0.18);

      // Sharp crisp wooden snap overtone
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'sine';
      clickOsc.frequency.setValueAtTime(620 * pitchJit, now + 0.01);
      clickOsc.frequency.exponentialRampToValueAtTime(240, now + 0.06);

      clickGain.gain.setValueAtTime(0.0001, now + 0.01);
      clickGain.gain.linearRampToValueAtTime(0.11, now + 0.014);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

      clickOsc.connect(clickGain);
      connectToOutputs(clickGain, outputs);
      clickOsc.start(now + 0.01);
      clickOsc.stop(now + 0.08);
      return;
    }

    if (kind === 'euro-screw') {
      // Cordless screwdriver motor whine ("vzzz-trr-click!") tightening a confirmat screw
      const motorDur = 0.24;
      const motor = ctx.createOscillator();
      const subMotor = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      const mainGain = ctx.createGain();

      motor.type = 'sawtooth';
      motor.frequency.setValueAtTime(175 * pitchJit, now);
      motor.frequency.linearRampToValueAtTime(255 * pitchJit, now + motorDur * 0.65);
      motor.frequency.linearRampToValueAtTime(140 * pitchJit, now + motorDur);

      subMotor.type = 'triangle';
      subMotor.frequency.setValueAtTime(350 * pitchJit, now);
      subMotor.frequency.linearRampToValueAtTime(490 * pitchJit, now + motorDur * 0.65);
      subMotor.frequency.linearRampToValueAtTime(280 * pitchJit, now + motorDur);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(28, now);
      lfoGain.gain.setValueAtTime(0.035, now);

      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(920, now);
      bp.Q.setValueAtTime(1.8, now);

      mainGain.gain.setValueAtTime(0.0001, now);
      mainGain.gain.linearRampToValueAtTime(0.095, now + 0.025);
      mainGain.gain.setValueAtTime(0.085, now + motorDur * 0.72);
      mainGain.gain.exponentialRampToValueAtTime(0.0001, now + motorDur);

      lfo.connect(lfoGain);
      lfoGain.connect(mainGain.gain);
      motor.connect(bp);
      subMotor.connect(bp);
      bp.connect(mainGain);
      connectToOutputs(mainGain, outputs);

      motor.start(now);
      subMotor.start(now);
      lfo.start(now);
      motor.stop(now + motorDur + 0.02);
      subMotor.stop(now + motorDur + 0.02);
      lfo.stop(now + motorDur + 0.02);

      // Torque-limiter ratchet clicks ("trrr-click") right at screw seat
      for (let c = 0; c < 3; c++) {
        const t = now + motorDur - 0.05 + c * 0.026;
        const cl = ctx.createOscillator();
        const cg = ctx.createGain();
        cl.type = 'square';
        cl.frequency.setValueAtTime(1450 + c * 220, t);
        cl.frequency.exponentialRampToValueAtTime(620, t + 0.015);
        cg.gain.setValueAtTime(0.0001, t);
        cg.gain.linearRampToValueAtTime(0.065, t + 0.002);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
        cl.connect(cg);
        connectToOutputs(cg, outputs);
        cl.start(t);
        cl.stop(t + 0.02);
      }
      return;
    }

    if (kind === 'hammer-nail') {
      // Crisp wooden hammer impact + brief metallic nail ring
      const thud = ctx.createOscillator();
      const thudG = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(220 * pitchJit, now);
      thud.frequency.exponentialRampToValueAtTime(75, now + 0.055);
      thudG.gain.setValueAtTime(0.0001, now);
      thudG.gain.linearRampToValueAtTime(0.18, now + 0.003);
      thudG.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      thud.connect(thudG);
      connectToOutputs(thudG, outputs);
      thud.start(now);
      thud.stop(now + 0.08);

      const ping = ctx.createOscillator();
      const pingG = ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(1680 * pitchJit, now);
      ping.frequency.exponentialRampToValueAtTime(980 * pitchJit, now + 0.045);
      pingG.gain.setValueAtTime(0.0001, now);
      pingG.gain.linearRampToValueAtTime(0.08, now + 0.002);
      pingG.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      ping.connect(pingG);
      connectToOutputs(pingG, outputs);
      ping.start(now);
      ping.stop(now + 0.06);
      return;
    }

    if (kind === 'shelf-slide') {
      // Gentle glide + crisp shelf-pin seating tap (staggered upward pitch per shelf)
      const scaleStep = 1 + (variant % 6) * 0.075;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900 * scaleStep, now);
      bp.Q.setValueAtTime(2.0, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.linearRampToValueAtTime(0.05, now + 0.02);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      src.connect(bp);
      bp.connect(sg);
      connectToOutputs(sg, outputs);
      src.start(now);
      src.stop(now + 0.15);

      const pin = ctx.createOscillator();
      const pg = ctx.createGain();
      pin.type = 'sine';
      pin.frequency.setValueAtTime(540 * scaleStep, now + 0.085);
      pin.frequency.exponentialRampToValueAtTime(380 * scaleStep, now + 0.15);
      pg.gain.setValueAtTime(0.0001, now + 0.085);
      pg.gain.linearRampToValueAtTime(0.07, now + 0.09);
      pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      pin.connect(pg);
      connectToOutputs(pg, outputs);
      pin.start(now + 0.085);
      pin.stop(now + 0.18);
      return;
    }

    if (kind === 'facade-hinge') {
      // Soft-close furniture hinge click + damped door cushion thud
      const clack = ctx.createOscillator();
      const cg = ctx.createGain();
      clack.type = 'triangle';
      clack.frequency.setValueAtTime(840 * pitchJit, now);
      clack.frequency.exponentialRampToValueAtTime(210, now + 0.045);
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.095, now + 0.004);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      clack.connect(cg);
      connectToOutputs(cg, outputs);
      clack.start(now);
      clack.stop(now + 0.065);

      const damp = ctx.createOscillator();
      const dg = ctx.createGain();
      damp.type = 'sine';
      damp.frequency.setValueAtTime(125 * pitchJit, now + 0.04);
      damp.frequency.exponentialRampToValueAtTime(52, now + 0.13);
      dg.gain.setValueAtTime(0.0001, now + 0.04);
      dg.gain.linearRampToValueAtTime(0.14, now + 0.052);
      dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.145);
      damp.connect(dg);
      connectToOutputs(dg, outputs);
      damp.start(now + 0.04);
      damp.stop(now + 0.155);
      return;
    }

    if (kind === 'dowel-insert') {
      const tap = ctx.createOscillator();
      const tg = ctx.createGain();
      tap.type = 'triangle';
      tap.frequency.setValueAtTime(520 * pitchJit, now);
      tap.frequency.exponentialRampToValueAtTime(210 * pitchJit, now + 0.045);
      tg.gain.setValueAtTime(0.0001, now);
      tg.gain.linearRampToValueAtTime(0.11, now + 0.003);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      tap.connect(tg);
      connectToOutputs(tg, outputs);
      tap.start(now);
      tap.stop(now + 0.065);
      return;
    }

    if (kind === 'wall-rail') {
      const clink = ctx.createOscillator();
      const cg = ctx.createGain();
      clink.type = 'triangle';
      clink.frequency.setValueAtTime(1240 * pitchJit, now);
      clink.frequency.exponentialRampToValueAtTime(640, now + 0.09);
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.11, now + 0.004);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      clink.connect(cg);
      connectToOutputs(cg, outputs);
      clink.start(now);
      clink.stop(now + 0.12);

      const drv = ctx.createOscillator();
      const dg = ctx.createGain();
      drv.type = 'sawtooth';
      drv.frequency.setValueAtTime(210 * pitchJit, now + 0.04);
      drv.frequency.linearRampToValueAtTime(310, now + 0.19);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(880, now);
      dg.gain.setValueAtTime(0.0001, now + 0.04);
      dg.gain.linearRampToValueAtTime(0.065, now + 0.06);
      dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      drv.connect(bp);
      bp.connect(dg);
      connectToOutputs(dg, outputs);
      drv.start(now + 0.04);
      drv.stop(now + 0.24);
      return;
    }

    if (kind === 'leg-attach') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340 * pitchJit, now);
      osc.frequency.exponentialRampToValueAtTime(590 * pitchJit, now + 0.05);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.095, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      osc.connect(g);
      connectToOutputs(g, outputs);
      osc.start(now);
      osc.stop(now + 0.09);
      return;
    }

    if (kind === 'router-cut') {
      const dur = 0.55;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, now);
      bp.frequency.linearRampToValueAtTime(2150, now + dur * 0.6);
      bp.frequency.linearRampToValueAtTime(1100, now + dur);
      bp.Q.setValueAtTime(2.6, now);

      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.setValueAtTime(390 * pitchJit, now);
      saw.frequency.linearRampToValueAtTime(480 * pitchJit, now + dur * 0.55);
      saw.frequency.linearRampToValueAtTime(320, now + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.065, now + 0.04);
      g.gain.setValueAtTime(0.06, now + dur * 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(bp);
      saw.connect(bp);
      bp.connect(g);
      connectToOutputs(g, outputs);
      src.start(now);
      saw.start(now);
      src.stop(now + dur + 0.02);
      saw.stop(now + dur + 0.02);
      return;
    }

    if (kind === 'door-open' || kind === 'door-close') {
      const isOpen = kind === 'door-open';
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isOpen ? 680 * pitchJit : 520 * pitchJit, now);
      bp.Q.setValueAtTime(2.2, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.linearRampToValueAtTime(0.038, now + 0.02);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      src.connect(bp);
      bp.connect(sg);
      connectToOutputs(sg, outputs);
      src.start(now);
      src.stop(now + 0.16);

      if (!isOpen) {
        const thud = ctx.createOscillator();
        const tg = ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(120 * pitchJit, now + 0.05);
        thud.frequency.exponentialRampToValueAtTime(50, now + 0.14);
        tg.gain.setValueAtTime(0.0001, now + 0.05);
        tg.gain.linearRampToValueAtTime(0.11, now + 0.062);
        tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        thud.connect(tg);
        connectToOutputs(tg, outputs);
        thud.start(now + 0.05);
        thud.stop(now + 0.17);
      }
      return;
    }

    if (kind === 'light-switch') {
      const click = ctx.createOscillator();
      const cg = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(1800, now);
      click.frequency.exponentialRampToValueAtTime(420, now + 0.028);
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.09, now + 0.002);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
      click.connect(cg);
      connectToOutputs(cg, outputs);
      click.start(now);
      click.stop(now + 0.04);
      return;
    }

    if (kind === 'decor-swap') {
      const f = 440 * (1 + (variant % 5) * 0.08);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.25, now + 0.16);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(g);
      connectToOutputs(g, outputs);
      osc.start(now);
      osc.stop(now + 0.24);
      return;
    }

    // 'module-install': Solid final placement dock sound + warm completion chord
    const dock = ctx.createOscillator();
    const dg = ctx.createGain();
    dock.type = 'triangle';
    dock.frequency.setValueAtTime(132, now);
    dock.frequency.exponentialRampToValueAtTime(44, now + 0.18);
    dg.gain.setValueAtTime(0.0001, now);
    dg.gain.linearRampToValueAtTime(0.22, now + 0.01);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
    dock.connect(dg);
    connectToOutputs(dg, outputs);
    dock.start(now);
    dock.stop(now + 0.22);

    const chime = ctx.createOscillator();
    const chG = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(523.25 * (1 + (variant % 4) * 0.06), now + 0.04);
    chG.gain.setValueAtTime(0.0001, now + 0.04);
    chG.gain.linearRampToValueAtTime(0.048, now + 0.055);
    chG.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    chime.connect(chG);
    connectToOutputs(chime, outputs);
    chime.start(now + 0.04);
    chime.stop(now + 0.3);
  } catch {
    // Ignore audio context autoplay errors
  }
}
