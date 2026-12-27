import { timeBounds } from '../theory/meter.js';
/**
 * Built-in Web Audio Polyphonic Player for Immediate Browser Playback
 * Synthesizes four related timbres with soft envelopes and subtle vibrato.
 * Drives a real-time step cursor callback for score animation.
 */

const VOICE_PATCHES = [
  { // Soprano
    harmonics: [1, 0.29, 0.10, 0.045, 0.021, 0.007],
    pan: -0.35, attack: 0.016, release: 0.045, vibratoHz: 5.2, vibratoCents: 3.5,
  },
  { // Alto
    harmonics: [1, 0.22, 0.17, 0.044, 0.032, 0.009],
    pan: -0.12, attack: 0.019, release: 0.048, vibratoHz: 4.8, vibratoCents: 2.8,
  },
  { // Tenor
    harmonics: [1, 0.33, 0.13, 0.061, 0.019, 0.010],
    pan: 0.15, attack: 0.018, release: 0.044, vibratoHz: 5.0, vibratoCents: 3.1,
  },
  { // Bass
    harmonics: [1, 0.39, 0.15, 0.058, 0.024, 0.011],
    pan: 0.38, attack: 0.021, release: 0.052, vibratoHz: 4.6, vibratoCents: 2.2,
  },
  { // Mezzo-Soprano
    harmonics: [1, 0.26, 0.14, 0.045, 0.026, 0.008],
    pan: -0.22, attack: 0.017, release: 0.046, vibratoHz: 5.0, vibratoCents: 3.1,
  },
];

const VIBRATO_DELAY = 0.13;
const VIBRATO_FADE = 0.17;

export class CounterpointAudioPlayer {
  constructor() {
    this.ctx = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.pausedStep = 0;
    this.currentStep = 0;
    this.startStep = 0;
    this.lastPiece = null;
    this.lastBpm = 96;
    this.lastOpts = null;
    this.activeNodes = [];
    this.voiceGains = new Map();
    this.rafId = null;
    this.startAudioTime = 0;
    this.secondsPerStep = 0.5;
    this.totalSteps = 0;
    this.onStepChange = null;
    this.onEnded = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  _teardownAudio() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const node of this.activeNodes) {
      try {
        if (typeof node.stop === 'function') node.stop();
        node.disconnect();
      } catch {}
    }
    this.activeNodes = [];
    this.voiceGains.clear();
  }

  setVoiceGain(id, value) {
    const gain = this.voiceGains.get(id);
    if (gain && this.ctx) {
      gain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, value)), this.ctx.currentTime, 0.01);
    }
  }

  setVoiceMuted(id, muted) {
    this.setVoiceGain(id, muted ? 0 : 1);
  }

  _clampStep(step) {
    return Math.max(this.rangeStart, Math.min(this.totalSteps - 1, Math.floor(step)));
  }

  play(piece, bpm = 96, opts = {}) {
    const { startStep = 0, onStepChange = null, onEnded = null, mutedVoices = new Set(), getVoiceGain = null } = opts;
    const { start, end } = timeBounds(piece);
    const rangeStart = Math.max(start, opts.rangeStart ?? start);
    const endStep = Math.min(piece.finalSteps ? end : piece.totalSteps, opts.endStep ?? Infinity);
    if (!Number.isInteger(rangeStart) || !Number.isInteger(endStep) || endStep <= rangeStart) {
      throw new RangeError('Ungültiger Hörbereich.');
    }
    this._teardownAudio();
    this.ensureContext();

    this.lastPiece = piece;
    this.lastBpm = bpm;
    this.lastOpts = { onStepChange, onEnded, mutedVoices, getVoiceGain, rangeStart, endStep };
    this.onStepChange = onStepChange;
    this.onEnded = onEnded;
    this.secondsPerStep = 60 / Math.max(40, Math.min(200, bpm)) / (piece.stepsPerQuarter ?? 1);
    this.rangeStart = rangeStart;
    this.totalSteps = endStep;
    const clampedStart = this._clampStep(startStep);
    this.startStep = clampedStart;
    this.currentStep = clampedStart;
    this.pausedStep = clampedStart;
    this.isPaused = false;
    this.isPlaying = true;

    const now = this.ctx.currentTime + 0.06;
    this.startAudioTime = now;
    const remainingDuration = Math.max(0.05, (this.totalSteps - clampedStart) * this.secondsPerStep);

    const master = this.ctx.createGain();
    master.gain.value = 0.24;
    master.connect(this.ctx.destination);
    this.activeNodes.push(master);

    for (const vId of piece.activeVoiceIds) {
      const level = this.ctx.createGain();
      level.gain.value = getVoiceGain ? Math.max(0, Math.min(1.5, getVoiceGain(vId))) : (mutedVoices.has(vId) ? 0 : 1);
      level.connect(master);
      this.voiceGains.set(vId,level);
      this.activeNodes.push(level);
      const track = piece.voices[vId];
      const patch = VOICE_PATCHES[vId] || VOICE_PATCHES[1];
      const sineCoefficients = Float32Array.of(0, ...patch.harmonics);
      const wave = this.ctx.createPeriodicWave(new Float32Array(sineCoefficients.length), sineCoefficients);
      const peak = track.role === 'cantus' ? 0.37 : 0.33;
      const sustain = peak * 0.84;

      const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = patch.pan;
        panner.connect(level);
        this.activeNodes.push(panner);
      }
      const targetNode = panner || level;

      const vibrato = this.ctx.createOscillator();
      vibrato.frequency.value = patch.vibratoHz;
      vibrato.start(now);
      vibrato.stop(now + remainingDuration);
      this.activeNodes.push(vibrato);

      for (const span of track.notes) {
        if (span.startStep >= endStep) break;
        const spanEnd = Math.min(endStep, span.endStep ?? (span.startStep + span.durationSteps));
        if (spanEnd <= clampedStart) continue;
        const effStart = Math.max(span.startStep, clampedStart);
        const tStart = now + (effStart - clampedStart) * this.secondsPerStep;
        const duration = Math.max(0.02, (spanEnd - effStart) * this.secondsPerStep);
        const tEnd = tStart + duration;
        const attack = Math.min(patch.attack, duration * 0.18);
        const decay = Math.min(0.09, duration * 0.30);
        const release = Math.min(patch.release, duration * 0.26);
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();

        osc.setPeriodicWave(wave);
        osc.frequency.setValueAtTime(this.midiToFreq(span.pitch), tStart);
        env.gain.setValueAtTime(0, tStart);
        env.gain.linearRampToValueAtTime(peak, tStart + attack);
        env.gain.linearRampToValueAtTime(sustain, tStart + attack + decay);
        env.gain.setValueAtTime(sustain, tEnd - release);
        env.gain.linearRampToValueAtTime(0, tEnd);

        if (duration >= VIBRATO_DELAY + VIBRATO_FADE) {
          const depth = this.ctx.createGain();
          depth.gain.value = 0;
          depth.gain.setValueAtTime(0, tStart + VIBRATO_DELAY);
          depth.gain.linearRampToValueAtTime(patch.vibratoCents, tStart + VIBRATO_DELAY + VIBRATO_FADE);
          vibrato.connect(depth).connect(osc.detune);
          this.activeNodes.push(depth);
        }

        osc.connect(env).connect(targetNode);
        osc.start(tStart);
        osc.stop(tEnd);
        this.activeNodes.push(osc, env);
      }
    }

    let prevStep = -1;
    if (this.onStepChange) {
      this.onStepChange(clampedStart);
      prevStep = clampedStart;
    }
    const tick = () => {
      if (!this.isPlaying || !this.ctx) return;
      const elapsed = Math.max(0, this.ctx.currentTime - this.startAudioTime);
      const curStep = clampedStart + Math.floor(elapsed / this.secondsPerStep);
      if (curStep >= this.totalSteps) {
        this.stop();
        if (this.onEnded) this.onEnded();
        return;
      }
      this.currentStep = curStep;
      if (curStep !== prevStep) {
        prevStep = curStep;
        if (this.onStepChange) this.onStepChange(curStep);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  pause() {
    if (!this.isPlaying) return;
    const step = this.ctx && this.secondsPerStep > 0
      ? this.startStep + Math.floor(Math.max(0, this.ctx.currentTime - this.startAudioTime) / this.secondsPerStep)
      : this.currentStep;
    this.pausedStep = this._clampStep(step);
    this.currentStep = this.pausedStep;
    this.isPlaying = false;
    this.isPaused = true;
    this._teardownAudio();
    if (this.onStepChange) this.onStepChange(this.pausedStep);
  }

  resume() {
    if (!this.isPaused || !this.lastPiece) return;
    this.play(this.lastPiece, this.lastBpm, { ...(this.lastOpts || {}), startStep: this.pausedStep });
  }

  seek(step) {
    if (!this.lastPiece) return;
    const clamped = this._clampStep(step);
    this.pausedStep = clamped;
    this.currentStep = clamped;
    if (this.isPlaying && this.lastPiece) {
      this.play(this.lastPiece, this.lastBpm, { ...(this.lastOpts || {}), startStep: clamped });
    } else if (this.isPaused) {
      if (this.onStepChange) this.onStepChange(clamped);
    }
  }

  stop() {
    this.isPlaying = false;
    this.isPaused = false;
    this.pausedStep = 0;
    this.currentStep = 0;
    this.startStep = 0;
    this._teardownAudio();
    if (this.onStepChange) this.onStepChange(-1);
  }
}
