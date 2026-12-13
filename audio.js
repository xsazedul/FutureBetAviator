/**
 * Procedural Web Audio synthesizer for Aviator Demo.
 * Generates realistic tactile UI clicks, propeller hum, cashout chimes, and fly-away whoosh
 * with zero external audio file dependencies.
 */
(function (global) {
  class AviatorAudio {
    constructor() {
      this.ctx = null;
      this.soundEnabled = true;
      this.engineEnabled = true;
      this.engineOsc = null;
      this.engineGain = null;
      this.engineLfo = null;
    }

    ensureContext() {
      if (!this.soundEnabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setSoundEnabled(enabled) {
      this.soundEnabled = Boolean(enabled);
      if (!this.soundEnabled) {
        this.stopEngine();
      }
    }

    setEngineEnabled(enabled) {
      this.engineEnabled = Boolean(enabled);
      if (!this.engineEnabled) {
        this.stopEngine();
      }
    }

    playClick() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.045);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    playTakeoff() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.25);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);

      this.startEngine();
    }

    startEngine() {
      if (!this.soundEnabled || !this.engineEnabled) return;
      const ctx = this.ensureContext();
      if (!ctx || this.engineOsc) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(68, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(210, now);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(18, now);
      lfoGain.gain.setValueAtTime(0.008, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.025, now + 0.3);

      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      lfo.start(now);

      this.engineOsc = osc;
      this.engineGain = gain;
      this.engineLfo = lfo;
    }

    updateEnginePitch(multiplier) {
      if (!this.engineOsc || !this.ctx) return;
      const clamped = Math.min(multiplier, 25);
      const targetFreq = 68 + Math.log(1 + clamped) * 26;
      this.engineOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
    }

    stopEngine() {
      if (!this.engineOsc || !this.ctx) return;
      const now = this.ctx.currentTime;
      try {
        this.engineGain.gain.setTargetAtTime(0.0001, now, 0.04);
        this.engineOsc.stop(now + 0.12);
        this.engineLfo.stop(now + 0.12);
      } catch (_) {
        // Ignore already-stopped oscillator
      }
      this.engineOsc = null;
      this.engineGain = null;
      this.engineLfo = null;
    }

    playCashout() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const notes = [659.25, 880, 1174.66]; // E5 -> A5 -> D6 crisp reward triad
      notes.forEach((freq, idx) => {
        const t = now + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.09, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    }

    playFlyAway() {
      this.stopEngine();
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      // Filtered noise whoosh + descending pitch tail
      const bufferSize = Math.floor(ctx.sampleRate * 0.35);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.35);
      filter.Q.value = 1.4;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
    }
  }

  global.AviatorAudio = AviatorAudio;
})(window);
