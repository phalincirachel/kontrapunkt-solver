/**
 * Built-in Web Audio Polyphonic Player for Immediate Browser Playback
 * Synthesizes warm, clear contrapuntal voices with subtle stereo panning (S/A/T/B)
 * and drives a real-time step cursor callback for score animation.
 */

const VOICE_PAN = { 0: -0.35, 1: -0.12, 2: 0.15, 3: 0.38 };

export class CounterpointAudioPlayer {
  constructor() {
    this.ctx = null;
    this.isPlaying = false;
    this.activeNodes = [];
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

  play(piece, bpm = 96, { onStepChange = null, onEnded = null, mutedVoices = new Set() } = {}) {
    this.stop();
    this.ensureContext();

    this.onStepChange = onStepChange;
    this.onEnded = onEnded;
    this.secondsPerStep = 60 / Math.max(40, Math.min(200, bpm)) / (piece.stepsPerQuarter ?? 1);
    this.totalSteps = piece.totalSteps;
    this.isPlaying = true;

    const now = this.ctx.currentTime + 0.06;
    this.startAudioTime = now;

    const master = this.ctx.createGain();
    master.gain.value = 0.24;
    master.connect(this.ctx.destination);
    this.activeNodes.push(master);

    for (const vId of piece.activeVoiceIds) {
      if (mutedVoices.has(vId)) continue;
      const track = piece.voices[vId];
      const isCf = track.role === 'cantus';

      const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = VOICE_PAN[vId] ?? 0;
        panner.connect(master);
      }
      const targetNode = panner || master;

      for (const span of track.notes) {
        const tStart = now + span.startStep * this.secondsPerStep;
        const durSec = Math.max(0.08, span.durationSteps * this.secondsPerStep - 0.025);
        const tEnd = tStart + durSec;
        const freq = this.midiToFreq(span.pitch);

        // Blend triangle + soft sine overtone for warm organ/choir clarity
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const env = this.ctx.createGain();

        osc1.type = isCf ? 'sawtooth' : 'triangle';
        osc1.frequency.setValueAtTime(freq, tStart);
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, tStart);

        const mix2 = this.ctx.createGain();
        mix2.gain.value = isCf ? 0.16 : 0.12;

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(isCf ? 1500 : 1850, tStart);

        const peak = isCf ? 0.42 : 0.34;
        const sustain = isCf ? 0.32 : 0.24;
        env.gain.setValueAtTime(0.0001, tStart);
        env.gain.linearRampToValueAtTime(peak, tStart + 0.022);
        env.gain.exponentialRampToValueAtTime(sustain, Math.min(tEnd - 0.02, tStart + 0.14));
        env.gain.setValueAtTime(sustain, Math.max(tStart + 0.03, tEnd - 0.035));
        env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

        osc1.connect(filter);
        osc2.connect(mix2);
        mix2.connect(filter);
        filter.connect(env);
        env.connect(targetNode);

        osc1.start(tStart);
        osc2.start(tStart);
        osc1.stop(tEnd + 0.02);
        osc2.stop(tEnd + 0.02);

        this.activeNodes.push(osc1, osc2, env);
      }
    }

    let prevStep = -1;
    const tick = () => {
      if (!this.isPlaying || !this.ctx) return;
      const elapsed = this.ctx.currentTime - this.startAudioTime;
      const curStep = Math.floor(elapsed / this.secondsPerStep);
      if (curStep >= this.totalSteps) {
        this.stop();
        if (this.onEnded) this.onEnded();
        return;
      }
      if (curStep >= 0 && curStep !== prevStep) {
        prevStep = curStep;
        if (this.onStepChange) this.onStepChange(curStep);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.isPlaying = false;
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
    if (this.onStepChange) this.onStepChange(-1);
  }
}
