import type { FireworkType } from '../types/firework';

interface AmbienceNodes {
  surfSource: AudioBufferSourceNode;
  windSource: AudioBufferSourceNode;
  lfo: OscillatorNode;
  masterGain: GainNode;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private soundEnabled = true;
  private hapticEnabled = true;
  private ambience: AmbienceNodes | null = null;
  private lastWrapTickTime = 0;

  private ensureContext(): AudioContext | null {
    if (!this.soundEnabled) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer && this.ctx) {
      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 3);
      this.brownNoiseBuffer = this.createBrownNoiseBuffer(this.ctx, 6);
    }

    return this.ctx;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 3.2;
      }
    }
    return buffer;
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    if (!enabled) {
      this.stopBeachAmbience();
    }
  }

  public setHapticEnabled(enabled: boolean): void {
    this.hapticEnabled = enabled;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 3);
      this.brownNoiseBuffer = this.createBrownNoiseBuffer(this.ctx, 6);
    }
  }

  public vibrate(pattern: number | number[]): void {
    if (!this.hapticEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore unsupported vibration errors
      }
    }
  }

  public playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playPaperUnfold(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(3600, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(1800, now + 0.34);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.38);
  }

  public playPaperWrapTick(progress: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - this.lastWrapTickTime < 0.065) return;
    this.lastWrapTickTime = now;

    const clamped = Math.max(0, Math.min(1, progress));
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600 + clamped * 2200, now);
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 1.5, 0.1);

    if (clamped >= 0.98) {
      this.playInspectComplete();
      this.vibrate([12, 24, 18]);
    } else {
      this.vibrate(6);
    }
  }

  public playWoodPlace(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.11);

    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.22, now + 0.008);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    // Subtle wooden knock harmonic
    const knock = ctx.createOscillator();
    const knockGain = ctx.createGain();
    knock.type = 'sine';
    knock.frequency.setValueAtTime(420, now);
    knock.frequency.exponentialRampToValueAtTime(210, now + 0.045);

    knockGain.gain.setValueAtTime(0.001, now);
    knockGain.gain.linearRampToValueAtTime(0.09, now + 0.004);
    knockGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    knock.connect(knockGain);
    knockGain.connect(ctx.destination);
    knock.start(now);
    knock.stop(now + 0.06);

    this.vibrate(14);
  }

  public playMaterialChime(pitchIndex: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Warm pentatonic crystal scale (C5, D5, E5, G5, A5, C6)
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const baseFreq = pentatonic[((pitchIndex % pentatonic.length) + pentatonic.length) % pentatonic.length];

    const partials = [1, 2.0, 3.01];
    const amps = [0.1, 0.045, 0.022];

    partials.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * ratio, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(amps[idx], now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55 - idx * 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.6);
    });

    this.vibrate(10);
  }

  public playStickerPop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.075);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    this.vibrate(8);
  }

  public playInspectComplete(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Warm Cmaj9 arpeggiated shimmer
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((freq, i) => {
      const start = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.72);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.75);
    });
  }

  public startBeachAmbience(): void {
    if (this.ambience) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.brownNoiseBuffer || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(0.28, now + 1.8);
    masterGain.connect(ctx.destination);

    // Ocean surf waves: brown noise -> modulated lowpass filter
    const surfSource = ctx.createBufferSource();
    surfSource.buffer = this.brownNoiseBuffer;
    surfSource.loop = true;

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.setValueAtTime(340, now);
    surfFilter.Q.value = 0.7;

    const surfGain = ctx.createGain();
    surfGain.gain.setValueAtTime(0.24, now);

    // Slow natural wave breathing LFO (~0.13 Hz = ~7.7s per wave)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.13, now);

    const lfoFreqGain = ctx.createGain();
    lfoFreqGain.gain.setValueAtTime(210, now);
    lfo.connect(lfoFreqGain);
    lfoFreqGain.connect(surfFilter.frequency);

    const lfoAmpGain = ctx.createGain();
    lfoAmpGain.gain.setValueAtTime(0.09, now);
    lfo.connect(lfoAmpGain);
    lfoAmpGain.connect(surfGain.gain);

    surfSource.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(masterGain);

    // Gentle night coastal breeze
    const windSource = ctx.createBufferSource();
    windSource.buffer = this.noiseBuffer;
    windSource.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(920, now);
    windFilter.Q.value = 1.6;

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.018, now);

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    surfSource.start(now);
    windSource.start(now);
    lfo.start(now);

    this.ambience = { surfSource, windSource, lfo, masterGain };
  }

  public stopBeachAmbience(): void {
    if (!this.ambience || !this.ctx) return;
    const { surfSource, windSource, lfo, masterGain } = this.ambience;
    this.ambience = null;

    const now = this.ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      window.setTimeout(() => {
        try {
          surfSource.stop();
          windSource.stop();
          lfo.stop();
          masterGain.disconnect();
        } catch {
          // Already stopped
        }
      }, 650);
    } catch {
      // Ignore cleanup errors
    }
  }

  public playCountdownBeep(final = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(final ? 1046.5 : 587.33, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(final ? 0.14 : 0.085, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (final ? 0.36 : 0.18));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (final ? 0.38 : 0.2));

    this.vibrate(final ? [20, 30, 35] : 12);
  }

  public playLaunchWhoosh(type: FireworkType): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const duration = {
      rocket: 1.25,
      fountain: 0.7,
      grand: 1.45,
      shell: 1.35,
      candle: 0.55,
      sparkler: 0.5,
    }[type];
    const isHeavy = type === 'grand' || type === 'shell';

    // Pressurized air whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isHeavy ? 420 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(2900, now + duration * 0.55);
    filter.frequency.exponentialRampToValueAtTime(950, now + duration);
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isHeavy ? 0.24 : type === 'candle' ? 0.12 : 0.18, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration + 0.05);

    // Subtle rising rocket whistle for rocket/grand
    if (type === 'rocket' || type === 'grand' || type === 'candle') {
      const whistle = ctx.createOscillator();
      const wGain = ctx.createGain();
      whistle.type = 'sine';
      whistle.frequency.setValueAtTime(480, now);
      whistle.frequency.exponentialRampToValueAtTime(1420, now + duration * 0.72);
      whistle.frequency.exponentialRampToValueAtTime(1180, now + duration);

      wGain.gain.setValueAtTime(0.0001, now);
      wGain.gain.linearRampToValueAtTime(0.035, now + 0.14);
      wGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.92);

      whistle.connect(wGain);
      wGain.connect(ctx.destination);
      whistle.start(now);
      whistle.stop(now + duration);
    }

    this.vibrate(isHeavy ? [30, 40, 30] : 22);
    if (type === 'sparkler') return;

    // Launch thump at tube exit (deepest for the shell leaving its mortar)
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(125, now);
    thump.frequency.exponentialRampToValueAtTime(40, now + 0.18);

    tGain.gain.setValueAtTime(0.001, now);
    tGain.gain.linearRampToValueAtTime(type === 'shell' ? 0.46 : isHeavy ? 0.28 : type === 'candle' ? 0.14 : 0.2, now + 0.01);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    thump.connect(tGain);
    tGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.24);
  }

  public playAerialBurst(intensity = 1.0, distanceSec = 0.08): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.brownNoiseBuffer) return;

    const clampedIntensity = Math.max(0.35, Math.min(1.6, intensity));
    const start = ctx.currentTime + Math.max(0, distanceSec);

    // 1. Deep atmospheric chest boom
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, start);
    sub.frequency.exponentialRampToValueAtTime(28, start + 0.42);

    subGain.gain.setValueAtTime(0.0001, start);
    subGain.gain.linearRampToValueAtTime(0.38 * clampedIntensity, start + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(start);
    sub.stop(start + 0.7);

    // 2. Reverberant sky roar
    const roar = ctx.createBufferSource();
    roar.buffer = this.brownNoiseBuffer;

    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.setValueAtTime(1100, start);
    roarFilter.frequency.exponentialRampToValueAtTime(180, start + 1.45);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.0001, start);
    roarGain.gain.linearRampToValueAtTime(0.34 * clampedIntensity, start + 0.025);
    roarGain.gain.exponentialRampToValueAtTime(0.0001, start + 1.55);

    roar.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(ctx.destination);
    roar.start(start, Math.random() * 2, 1.65);

    // 3. Initial crisp burst crack
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;

    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.setValueAtTime(900, start);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.0001, start);
    crackGain.gain.linearRampToValueAtTime(0.24 * clampedIntensity, start + 0.008);
    crackGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);

    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(ctx.destination);
    crack.start(start, Math.random() * 1.5, 0.26);

    // 4. Trailing sparkling crackle pops
    const popCount = Math.floor(8 + clampedIntensity * 10);
    for (let i = 0; i < popCount; i++) {
      const popTime = start + 0.18 + Math.random() * 1.35;
      const popSrc = ctx.createBufferSource();
      popSrc.buffer = this.noiseBuffer;

      const popFilter = ctx.createBiquadFilter();
      popFilter.type = 'bandpass';
      popFilter.frequency.setValueAtTime(2200 + Math.random() * 3400, popTime);
      popFilter.Q.value = 3.2;

      const popGain = ctx.createGain();
      const popAmp = (0.04 + Math.random() * 0.08) * clampedIntensity;
      popGain.gain.setValueAtTime(0.0001, popTime);
      popGain.gain.linearRampToValueAtTime(popAmp, popTime + 0.004);
      popGain.gain.exponentialRampToValueAtTime(0.0001, popTime + 0.045);

      popSrc.connect(popFilter);
      popFilter.connect(popGain);
      popGain.connect(ctx.destination);
      popSrc.start(popTime, Math.random() * 2.2, 0.055);
    }

    if (distanceSec <= 0.15) {
      this.vibrate([35, 30, 20]);
    } else {
      window.setTimeout(() => this.vibrate([35, 25, 18]), distanceSec * 1000);
    }
  }

  public playFountainFizz(durationSec = 6.2): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.linearRampToValueAtTime(3800, now + durationSec * 0.45);
    filter.frequency.linearRampToValueAtTime(4600, now + durationSec * 0.78);
    filter.frequency.linearRampToValueAtTime(1900, now + durationSec);
    filter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.35);
    gain.gain.linearRampToValueAtTime(0.21, now + durationSec * 0.55);
    gain.gain.linearRampToValueAtTime(0.25, now + durationSec * 0.78);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.05);

    // Fountain crackle sprinkles throughout eruption
    const crackleCount = 26;
    for (let i = 0; i < crackleCount; i++) {
      const t = now + 0.4 + Math.random() * (durationSec - 0.8);
      const pop = ctx.createBufferSource();
      pop.buffer = this.noiseBuffer;

      const pFilter = ctx.createBiquadFilter();
      pFilter.type = 'bandpass';
      pFilter.frequency.setValueAtTime(3200 + Math.random() * 3500, t);
      pFilter.Q.value = 4.0;

      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.0001, t);
      pGain.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.06, t + 0.003);
      pGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);

      pop.connect(pFilter);
      pFilter.connect(pGain);
      pGain.connect(ctx.destination);
      pop.start(t, Math.random() * 2, 0.04);
    }

    this.vibrate([18, 40, 22, 40, 26]);
  }
}

export const soundEngine = new SoundEngine();
