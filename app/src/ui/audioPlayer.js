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
const MASTER_GAIN = 0.24;
const TEMPO_XFADE = 0.014;

export class CounterpointAudioPlayer {
  constructor() {
    this.ctx = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.pausedStep = 0;
    this.currentStep = 0;
    this.startStep = 0;
    this.startPosition = 0;
    this.lastPiece = null;
    this.lastBpm = 96;
    this.lastOpts = null;
    this.masterNode = null;
    this.activeNodes = [];
    this.retiringGroups = new Set();
    this.voiceGains = new Map();
    this.rafId = null;
    this.startAudioTime = 0;
    this.secondsPerStep = 0.5;
    this.rangeStart = 0;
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

  _disposeNodes(nodes) {
    for (const node of nodes) {
      try {
        if (typeof node.stop === 'function') node.stop();
        node.disconnect();
      } catch {}
    }
  }

  _teardownAudio() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const group of this.retiringGroups) {
      clearTimeout(group.timer);
      this._disposeNodes(group.nodes);
    }
    this.retiringGroups.clear();
    this._disposeNodes(this.activeNodes);
    this.activeNodes = [];
    this.masterNode = null;
    this.voiceGains.clear();
  }

  _retireCurrentAudio(fadeStart, lookahead) {
    const oldMaster = this.masterNode;
    const oldNodes = this.activeNodes;
    this.masterNode = null;
    this.activeNodes = [];
    this.voiceGains.clear();
    if (!oldNodes.length) return;
    if (oldMaster?.gain) {
      const g = oldMaster.gain;
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(fadeStart);
      const currentVal = Number.isFinite(g.value) ? g.value : MASTER_GAIN;
      g.setValueAtTime(currentVal, fadeStart);
      g.linearRampToValueAtTime(0, fadeStart + TEMPO_XFADE);
    }
    const group = { nodes: oldNodes, timer: 0 };
    const cleanupDelayMs = Math.ceil((lookahead + TEMPO_XFADE + 0.03) * 1000);
    group.timer = setTimeout(() => {
      this.retiringGroups.delete(group);
      this._disposeNodes(group.nodes);
    }, cleanupDelayMs);
    group.timer?.unref?.();
    this.retiringGroups.add(group);
  }

  setVoiceGain(id, value) {
    const gain = this.voiceGains.get(id);
    if (gain && this.ctx) {
      const clamped = Math.max(0, Math.min(1.5, value));
      if (typeof gain.gain.setTargetAtTime === 'function') {
        gain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.01);
      } else {
        gain.gain.value = clamped;
      }
    }
  }

  setVoiceMuted(id, muted) {
    this.setVoiceGain(id, muted ? 0 : 1);
  }

  _clampBpm(bpm) {
    const num = Number(bpm);
    return Math.max(40, Math.min(200, Number.isFinite(num) ? num : 96));
  }

  _clampStep(step) {
    return Math.max(this.rangeStart, Math.min(this.totalSteps - 1, Math.floor(step + 1e-9)));
  }

  _currentPosition() {
    if (!this.ctx || !(this.secondsPerStep > 0)) return this.startPosition;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startAudioTime);
    return Math.min(this.totalSteps, this.startPosition + elapsed / this.secondsPerStep);
  }

  _scheduleFrom(startPosition, { crossfade = false, emitInitialStep = false, savedGains = null } = {}) {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const piece = this.lastPiece;
    const { mutedVoices = new Set(), getVoiceGain = null } = this.lastOpts || {};
    const lookahead = crossfade ? 0.005 : 0.06;
    const now = this.ctx.currentTime + lookahead;
    if (crossfade && this.masterNode) {
      if (this.ctx.currentTime >= this.startAudioTime) {
        this._retireCurrentAudio(now, lookahead);
      } else {
        this._disposeNodes(this.activeNodes);
        this.activeNodes = [];
        this.masterNode = null;
        this.voiceGains.clear();
      }
    } else {
      this._teardownAudio();
    }

    this.startAudioTime = now;
    const remainingDuration = Math.max(0.05, (this.totalSteps - startPosition) * this.secondsPerStep);

    const master = this.ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(this.ctx.destination);
    this.masterNode = master;
    this.activeNodes.push(master);

    for (const vId of piece.activeVoiceIds) {
      const level = this.ctx.createGain();
      const gainVal = getVoiceGain
        ? Math.max(0, Math.min(1.5, getVoiceGain(vId)))
        : savedGains?.has(vId)
          ? Math.max(0, Math.min(1.5, savedGains.get(vId)))
          : (mutedVoices.has(vId) ? 0 : 1);
      level.gain.value = gainVal;
      level.connect(master);
      this.voiceGains.set(vId, level);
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
        if (span.startStep >= this.totalSteps) break;
        const spanEnd = Math.min(this.totalSteps, span.endStep ?? (span.startStep + span.durationSteps));
        if (spanEnd <= startPosition) continue;
        const continuing = crossfade && span.startStep < startPosition;
        const effStart = Math.max(span.startStep, startPosition);
        const rawDuration = (spanEnd - effStart) * this.secondsPerStep;
        if (continuing && rawDuration < 0.012) continue;
        const tStart = now + (effStart - startPosition) * this.secondsPerStep;
        const duration = Math.max(0.02, rawDuration);
        const tEnd = tStart + duration;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();

        osc.setPeriodicWave(wave);
        osc.frequency.setValueAtTime(this.midiToFreq(span.pitch), tStart);

        if (continuing) {
          const fadeIn = Math.min(TEMPO_XFADE, duration * 0.35);
          const release = Math.min(patch.release, duration * 0.35);
          env.gain.setValueAtTime(0, tStart);
          env.gain.linearRampToValueAtTime(sustain, tStart + fadeIn);
          env.gain.setValueAtTime(sustain, tEnd - release);
          env.gain.linearRampToValueAtTime(0, tEnd);

          const elapsedNote = (startPosition - span.startStep) * this.secondsPerStep;
          if (elapsedNote >= VIBRATO_DELAY + VIBRATO_FADE) {
            const depth = this.ctx.createGain();
            depth.gain.value = patch.vibratoCents;
            depth.gain.setValueAtTime(patch.vibratoCents, tStart);
            vibrato.connect(depth).connect(osc.detune);
            this.activeNodes.push(depth);
          } else {
            const delayLeft = Math.max(0, VIBRATO_DELAY - elapsedNote);
            if (duration >= delayLeft + 0.05) {
              const fadeLeft = Math.min(VIBRATO_FADE, duration - delayLeft);
              const startDepth = elapsedNote > VIBRATO_DELAY
                ? patch.vibratoCents * ((elapsedNote - VIBRATO_DELAY) / VIBRATO_FADE)
                : 0;
              const depth = this.ctx.createGain();
              depth.gain.value = startDepth;
              depth.gain.setValueAtTime(startDepth, tStart);
              depth.gain.setValueAtTime(startDepth, tStart + delayLeft);
              depth.gain.linearRampToValueAtTime(patch.vibratoCents, tStart + delayLeft + fadeLeft);
              vibrato.connect(depth).connect(osc.detune);
              this.activeNodes.push(depth);
            }
          }
        } else {
          const attack = Math.min(patch.attack, duration * 0.18);
          const decay = Math.min(0.09, duration * 0.30);
          const release = Math.min(patch.release, duration * 0.26);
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
        }

        osc.connect(env).connect(targetNode);
        osc.start(tStart);
        osc.stop(tEnd);
        this.activeNodes.push(osc, env);
      }
    }

    let prevStep = emitInitialStep ? -1 : this.currentStep;
    if (emitInitialStep && this.onStepChange) {
      this.onStepChange(this.startStep);
      prevStep = this.startStep;
    }
    const tick = () => {
      if (!this.isPlaying || !this.ctx) return;
      const pos = this._currentPosition();
      const curStep = Math.floor(pos + 1e-9);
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

    const clampedBpm = this._clampBpm(bpm);
    this.lastPiece = piece;
    this.lastBpm = clampedBpm;
    this.lastOpts = { onStepChange, onEnded, mutedVoices, getVoiceGain, rangeStart, endStep };
    this.onStepChange = onStepChange;
    this.onEnded = onEnded;
    this.secondsPerStep = 60 / clampedBpm / (piece.stepsPerQuarter ?? 1);
    this.rangeStart = rangeStart;
    this.totalSteps = endStep;
    const clampedStart = this._clampStep(startStep);
    this.startStep = clampedStart;
    this.startPosition = clampedStart;
    this.currentStep = clampedStart;
    this.pausedStep = clampedStart;
    this.isPaused = false;
    this.isPlaying = true;

    this._scheduleFrom(clampedStart, { crossfade: false, emitInitialStep: true });
  }

  setTempo(bpm) {
    const nextBpm = this._clampBpm(bpm);
    if (nextBpm === this.lastBpm) return;
    this.lastBpm = nextBpm;
    if (!this.lastPiece) return;
    const nextSecondsPerStep = 60 / nextBpm / (this.lastPiece.stepsPerQuarter ?? 1);
    if (!this.isPlaying || !this.ctx) {
      this.secondsPerStep = nextSecondsPerStep;
      return;
    }
    const pos = this._currentPosition();
    if (pos >= this.totalSteps - 1e-6) {
      this.stop();
      if (this.onEnded) this.onEnded();
      return;
    }
    const savedGains = new Map();
    for (const [id, gainNode] of this.voiceGains) {
      if (Number.isFinite(gainNode?.gain?.value)) savedGains.set(id, gainNode.gain.value);
    }
    this.secondsPerStep = nextSecondsPerStep;
    this.startPosition = pos;
    this.startStep = this._clampStep(pos);
    this.currentStep = this.startStep;
    this._scheduleFrom(pos, { crossfade: true, emitInitialStep: false, savedGains });
  }

  pause() {
    if (!this.isPlaying) return;
    const pos = this._currentPosition();
    this.pausedStep = this._clampStep(pos);
    this.currentStep = this.pausedStep;
    this.startPosition = this.pausedStep;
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
    this.startPosition = clamped;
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
    this.startPosition = 0;
    this._teardownAudio();
    if (this.onStepChange) this.onStepChange(-1);
  }
}
