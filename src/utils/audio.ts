export type AmbientMode = 'rain' | 'breeze' | 'chime';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private ambientInterval: number | null = null;
  private activeNodes: AudioNode[] = [];
  private activeSources: AudioScheduledSourceNode[] = [];
  private masterAmbientGain: GainNode | null = null;
  public ambientMode: AmbientMode | null = null;

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationSec = 6, warmth = 0.6): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      let brown = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
        b6 = white * 0.115926;

        brown = (brown + 0.02 * white) / 1.02;
        data[i] = pink * (1 - warmth) + brown * warmth * 1.4;
      }

      // Crossfade edges for seamless looping without audible clicks
      const fadeSamples = Math.min(Math.floor(sampleRate * 0.25), Math.floor(length / 4));
      for (let i = 0; i < fadeSamples; i++) {
        const ratio = i / fadeSamples;
        const tailIdx = length - fadeSamples + i;
        const blended = data[i] * ratio + data[tailIdx] * (1 - ratio);
        data[i] = blended;
        data[tailIdx] = blended;
      }
    }

    return buffer;
  }

  public playTone(
    soundEnabled: boolean,
    freq = 520,
    type: OscillatorType = 'sine',
    duration = 0.14,
    gainVal = 0.08
  ): void {
    if (!soundEnabled) return;
    try {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, ctx.currentTime + duration);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // Ignore audio errors if blocked by browser autoplay policy
    }
  }

  public playChime(soundEnabled: boolean): void {
    if (!soundEnabled) return;
    this.playTone(true, 620, 'triangle', 0.16, 0.08);
    window.setTimeout(() => {
      this.playTone(true, 780, 'sine', 0.18, 0.07);
    }, 80);
  }

  private playSoftRainDrop(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const baseFreq = 380 + Math.random() * 520;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.12);

    const peak = 0.008 + Math.random() * 0.012;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    pan.pan.setValueAtTime(Math.random() * 1.4 - 0.7, now);

    osc.connect(gain);
    gain.connect(pan);
    pan.connect(dest);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  private playMeditationBowl(ctx: AudioContext, dest: AudioNode, rootFreq = 256): void {
    const now = ctx.currentTime;
    const partials = [
      { mult: 1, amp: 0.026, dur: 6.2 },
      { mult: 2.756, amp: 0.007, dur: 3.4 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(rootFreq * p.mult, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(p.amp, now + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + p.dur + 0.05);
    }
  }

  public startAmbient(mode: AmbientMode): void {
    this.stopAmbient();
    this.ambientMode = mode;

    try {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(1, now + 1.8);
      master.connect(ctx.destination);
      this.masterAmbientGain = master;
      this.activeNodes.push(master);

      if (mode === 'rain') {
        // Realistic continuous rainfall bed (warm brown+pink rain + gentle leaf patter + subtle drops)
        const noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = this.createPinkNoiseBuffer(ctx, 6, 0.58);
        noiseSrc.loop = true;

        const rainLowpass = ctx.createBiquadFilter();
        rainLowpass.type = 'lowpass';
        rainLowpass.frequency.setValueAtTime(1150, now);
        rainLowpass.Q.setValueAtTime(0.5, now);

        const rainHighpass = ctx.createBiquadFilter();
        rainHighpass.type = 'highpass';
        rainHighpass.frequency.setValueAtTime(95, now);

        const bedGain = ctx.createGain();
        bedGain.gain.setValueAtTime(0.32, now);

        // Gentle slow lullaby swell so rainfall feels organic and deeply sleep-inducing
        const swellLfo = ctx.createOscillator();
        const swellDepth = ctx.createGain();
        swellLfo.type = 'sine';
        swellLfo.frequency.setValueAtTime(0.06, now);
        swellDepth.gain.setValueAtTime(0.045, now);
        swellLfo.connect(swellDepth);
        swellDepth.connect(bedGain.gain);

        // Soft distant warm thunder/patter body
        const deepSrc = ctx.createBufferSource();
        deepSrc.buffer = this.createPinkNoiseBuffer(ctx, 5, 0.88);
        deepSrc.loop = true;

        const deepFilter = ctx.createBiquadFilter();
        deepFilter.type = 'lowpass';
        deepFilter.frequency.setValueAtTime(340, now);

        const deepGain = ctx.createGain();
        deepGain.gain.setValueAtTime(0.18, now);

        noiseSrc.connect(rainHighpass);
        rainHighpass.connect(rainLowpass);
        rainLowpass.connect(bedGain);
        bedGain.connect(master);

        deepSrc.connect(deepFilter);
        deepFilter.connect(deepGain);
        deepGain.connect(master);

        noiseSrc.start(now);
        deepSrc.start(now);
        swellLfo.start(now);

        this.activeSources.push(noiseSrc, deepSrc, swellLfo);
        this.activeNodes.push(rainLowpass, rainHighpass, bedGain, swellDepth, deepFilter, deepGain);

        this.ambientInterval = window.setInterval(() => {
          try {
            if (!this.ctx || !this.masterAmbientGain) return;
            if (Math.random() < 0.72) {
              this.playSoftRainDrop(this.ctx, this.masterAmbientGain);
            }
          } catch {
            // Ignore audio scheduling error
          }
        }, 280);
      } else if (mode === 'breeze') {
        // 5-10 min forest meditation soundscape: breath-paced wind swell + warm harmonic drone + soft bowls
        const breezeSrc = ctx.createBufferSource();
        breezeSrc.buffer = this.createPinkNoiseBuffer(ctx, 7, 0.72);
        breezeSrc.loop = true;

        const breezeFilter = ctx.createBiquadFilter();
        breezeFilter.type = 'bandpass';
        breezeFilter.frequency.setValueAtTime(360, now);
        breezeFilter.Q.setValueAtTime(0.95, now);

        const breezeGain = ctx.createGain();
        breezeGain.gain.setValueAtTime(0.24, now);

        // Breath-paced LFO (~10s breathing wave) moving filter and air flow softly
        const breathLfo = ctx.createOscillator();
        breathLfo.type = 'sine';
        breathLfo.frequency.setValueAtTime(0.095, now);
        const filterSwing = ctx.createGain();
        filterSwing.gain.setValueAtTime(140, now);
        const gainSwing = ctx.createGain();
        gainSwing.gain.setValueAtTime(0.075, now);

        breathLfo.connect(filterSwing);
        filterSwing.connect(breezeFilter.frequency);
        breathLfo.connect(gainSwing);
        gainSwing.connect(breezeGain.gain);

        // Warm 432Hz-adjacent grounding meditation pad (174Hz + 261.63Hz)
        const padLow = ctx.createOscillator();
        const padFifth = ctx.createOscillator();
        const padFilter = ctx.createBiquadFilter();
        const padGain = ctx.createGain();

        padLow.type = 'sine';
        padLow.frequency.setValueAtTime(174, now);
        padFifth.type = 'triangle';
        padFifth.frequency.setValueAtTime(261.63, now);

        padFilter.type = 'lowpass';
        padFilter.frequency.setValueAtTime(420, now);
        padGain.gain.setValueAtTime(0.022, now);

        breezeSrc.connect(breezeFilter);
        breezeFilter.connect(breezeGain);
        breezeGain.connect(master);

        padLow.connect(padFilter);
        padFifth.connect(padFilter);
        padFilter.connect(padGain);
        padGain.connect(master);

        breezeSrc.start(now);
        breathLfo.start(now);
        padLow.start(now);
        padFifth.start(now);

        this.activeSources.push(breezeSrc, breathLfo, padLow, padFifth);
        this.activeNodes.push(breezeFilter, breezeGain, filterSwing, gainSwing, padFilter, padGain);

        const scaleNotes = [256, 288, 341.3, 384];
        let bowlStep = 0;
        this.playMeditationBowl(ctx, master, scaleNotes[0]);
        this.ambientInterval = window.setInterval(() => {
          try {
            if (!this.ctx || !this.masterAmbientGain) return;
            bowlStep = (bowlStep + 1) % scaleNotes.length;
            this.playMeditationBowl(this.ctx, this.masterAmbientGain, scaleNotes[bowlStep]);
          } catch {
            // Ignore audio scheduling error
          }
        }, 7200);
      } else {
        const triggerChime = () => {
          if (!this.ctx || !this.masterAmbientGain) return;
          this.playMeditationBowl(this.ctx, this.masterAmbientGain, 528);
        };
        triggerChime();
        this.ambientInterval = window.setInterval(triggerChime, 5200);
      }
    } catch {
      // Ignore audio errors
    }
  }

  public stopAmbient(): void {
    if (this.ambientInterval !== null) {
      window.clearInterval(this.ambientInterval);
      this.ambientInterval = null;
    }

    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    this.activeSources = [];

    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    }
    this.activeNodes = [];
    this.masterAmbientGain = null;
    this.ambientMode = null;
  }
}

export const soundEngine = new SoundEngine();
