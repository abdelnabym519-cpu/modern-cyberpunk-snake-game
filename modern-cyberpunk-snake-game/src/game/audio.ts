// ---------------------------------------------------------------------------
// NEON SNAKE — synthesized audio engine (Web Audio API, zero assets)
// SFX + a 4-bar synthwave loop with lookahead scheduling.
// ---------------------------------------------------------------------------

import { loadSettings, saveSettings } from "./store";

function noteHz(note: string): number {
  // e.g. "A1", "F#2", "C3"
  const match = /^([A-G])(#|b)?(-?\d)$/.exec(note);
  if (!match) return 110;
  const semis: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let midi = semis[match[1]];
  if (match[2] === "#") midi += 1;
  if (match[2] === "b") midi -= 1;
  midi += (Number(match[3]) + 1) * 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicDuck: GainNode | null = null;
  private arpDelay: DelayNode | null = null;

  musicOn = true;
  sfxOn = true;

  private schedulerTimer: number | null = null;
  private nextNoteTime = 0;
  private step = 0; // 16th note counter across the loop
  private intensity = 1;
  private musicRunning = false;

  constructor() {
    if (typeof window === "undefined") return;
    const settings = loadSettings();
    this.musicOn = settings.music;
    this.sfxOn = settings.sfx;
  }

  // ------------------------------------------------------------- core setup
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxOn ? 0.85 : 0;
    this.sfxBus.connect(this.master);

    this.musicDuck = ctx.createGain();
    this.musicDuck.gain.value = 1;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.4 : 0;
    this.musicBus.connect(this.musicDuck);
    this.musicDuck.connect(this.master);

    // feedback delay for the arp lead — instant synthwave space
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.234; // dotted eighth @ ~102bpm
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(this.musicBus);
    this.arpDelay = delay;
  }

  private persist() {
    const settings = loadSettings();
    saveSettings({ ...settings, music: this.musicOn, sfx: this.sfxOn });
  }

  setMusicOn(on: boolean) {
    this.musicOn = on;
    this.ensure();
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(on ? 0.4 : 0, this.ctx.currentTime, 0.05);
    }
    if (on) this.startMusic();
    this.persist();
  }

  setSfxOn(on: boolean) {
    this.sfxOn = on;
    this.ensure();
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.02);
    }
    this.persist();
  }

  /** Ducks music while paused / in menus. */
  setMusicDucked(ducked: boolean) {
    if (this.musicDuck && this.ctx) {
      this.musicDuck.gain.setTargetAtTime(ducked ? 0.25 : 1, this.ctx.currentTime, 0.12);
    }
  }

  setIntensity(level: number) {
    this.intensity = Math.max(1, Math.min(5, level));
  }

  // ------------------------------------------------------------ some helpers
  private now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private createNoise(duration: number): AudioBufferSourceNode | null {
    if (!this.ctx) return null;
    const length = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    return source;
  }

  private blip(freqA: number, freqB: number, type: OscillatorType, dur: number, peak: number, when = 0) {
    if (!this.ctx || !this.sfxBus) return;
    const t0 = this.now() + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqB), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // ------------------------------------------------------------------- SFX
  playUIMove() {
    this.ensure();
    this.blip(1400, 1100, "square", 0.05, 0.06);
  }

  playUISelect() {
    this.ensure();
    this.blip(880, 1320, "square", 0.09, 0.1);
    this.blip(1320, 1760, "sine", 0.12, 0.08, 0.05);
  }

  playPause() {
    this.ensure();
    this.blip(520, 260, "triangle", 0.16, 0.12);
  }

  playResume() {
    this.ensure();
    this.blip(260, 620, "triangle", 0.16, 0.12);
  }

  playCountdown(final: boolean) {
    this.ensure();
    if (final) {
      this.blip(660, 990, "square", 0.24, 0.16);
      this.blip(990, 1485, "sine", 0.34, 0.14, 0.06);
    } else {
      this.blip(440, 440, "square", 0.1, 0.11);
    }
  }

  playEat(combo: number) {
    this.ensure();
    const step = Math.min(combo, 12);
    const base = 523.25 * Math.pow(1.059463, step); // C5 climbing semitones
    this.blip(base, base * 1.01, "square", 0.09, 0.16);
    this.blip(base * 1.5, base * 1.5, "sine", 0.14, 0.12, 0.03);
    this.blip(base * 2, base * 2.02, "triangle", 0.08, 0.07, 0.05);
  }

  playGolden() {
    this.ensure();
    const seq = [523.25, 659.25, 783.99, 1046.5];
    seq.forEach((f, i) => this.blip(f, f, "square", 0.12, 0.13, i * 0.055));
    this.blip(2093, 2093, "sine", 0.4, 0.06, 0.22);
  }

  playPowerUp() {
    this.ensure();
    this.blip(392, 1568, "sawtooth", 0.28, 0.08);
    this.blip(784, 1568, "sine", 0.3, 0.12, 0.08);
  }

  playShieldBreak() {
    this.ensure();
    if (!this.ctx || !this.sfxBus) return;
    const t0 = this.now();
    const noise = this.createNoise(0.4);
    if (noise) {
      const band = this.ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.setValueAtTime(2400, t0);
      band.frequency.exponentialRampToValueAtTime(300, t0 + 0.4);
      band.Q.value = 1.2;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.5, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);
      noise.connect(band); band.connect(gain); gain.connect(this.sfxBus);
      noise.start(t0);
    }
    this.blip(180, 60, "sawtooth", 0.4, 0.28);
  }

  playLevelUp() {
    this.ensure();
    const seq = [440, 554.37, 659.25, 880];
    seq.forEach((f, i) => this.blip(f, f, "triangle", 0.14, 0.16, i * 0.07));
  }

  playDeath() {
    this.ensure();
    if (!this.ctx || !this.sfxBus) return;
    const t0 = this.now();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(320, t0);
    osc.frequency.exponentialRampToValueAtTime(48, t0 + 0.9);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(3200, t0);
    filter.frequency.exponentialRampToValueAtTime(120, t0 + 0.9);
    gain.gain.setValueAtTime(0.34, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.95);
    osc.connect(filter); filter.connect(gain); gain.connect(this.sfxBus);
    osc.start(t0); osc.stop(t0 + 1.0);

    const noise = this.createNoise(0.7);
    if (noise) {
      const low = this.ctx.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 900;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.3, t0 + 0.1);
      nGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.8);
      noise.connect(low); low.connect(nGain); nGain.connect(this.sfxBus);
      noise.start(t0 + 0.08);
    }
  }

  playTimeExpired() {
    this.ensure();
    const seq = [880, 660, 440];
    seq.forEach((f, i) => this.blip(f, f, "square", 0.16, 0.14, i * 0.12));
  }

  // ------------------------------------------------------------------ MUSIC
  startMusic() {
    this.ensure();
    if (!this.ctx || this.musicRunning) return;
    this.musicRunning = true;
    this.step = 0;
    this.nextNoteTime = this.now() + 0.08;
    const tick = () => {
      if (!this.musicRunning || !this.ctx) return;
      const bpm = 102;
      const stepDur = 60 / bpm / 4; // 16ths
      while (this.nextNoteTime < this.ctx.currentTime + 0.18) {
        this.scheduleStep(this.step % 64, this.nextNoteTime, stepDur);
        this.nextNoteTime += stepDur;
        this.step += 1;
      }
    };
    this.schedulerTimer = window.setInterval(tick, 30);
  }

  stopMusic() {
    this.musicRunning = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private schedulePad(barStart: number, barDur: number, root: string, third: string, fifth: string) {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    [root, third, fifth].forEach((note) => {
      const freq = noteHz(note);
      [-6, 6].forEach((cents) => {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = freq;
        osc.detune.value = cents;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(300, barStart);
        filter.frequency.linearRampToValueAtTime(900, barStart + barDur * 0.5);
        filter.frequency.linearRampToValueAtTime(380, barStart + barDur);
        filter.Q.value = 6;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, barStart);
        gain.gain.linearRampToValueAtTime(0.022, barStart + 0.18);
        gain.gain.setValueAtTime(0.022, barStart + barDur - 0.25);
        gain.gain.linearRampToValueAtTime(0, barStart + barDur);
        osc.connect(filter); filter.connect(gain); gain.connect(this.musicBus!);
        osc.start(barStart); osc.stop(barStart + barDur + 0.05);
      });
    });
  }

  private scheduleStep(step: number, t: number, stepDur: number) {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const bar = Math.floor(step / 16); // 0..3
    const s = step % 16;
    const barDur = stepDur * 16;

    // --- pads: one chord per bar — Am, F, C, G
    const chords: [string, string, string][] = [
      ["A2", "C3", "E3"],
      ["F2", "A2", "C3"],
      ["C3", "E3", "G3"],
      ["G2", "B2", "D3"],
    ];
    if (s === 0) this.schedulePad(t, barDur, chords[bar][0], chords[bar][1], chords[bar][2]);

    // --- bass: driving 8ths on roots
    const bassLines: string[][] = [
      ["A1", "A1", "A2", "A1", "A1", "A1", "G1", "A1"],
      ["F1", "F1", "F2", "F1", "F1", "F1", "E1", "F1"],
      ["C2", "C2", "C2", "G1", "C2", "C2", "E2", "G2"],
      ["G1", "G1", "B1", "D2", "G1", "G1", "F2", "E2"],
    ];
    if (s % 2 === 0) {
      const bassNote = bassLines[bar][s / 2];
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = noteHz(bassNote);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1500, t);
      filter.frequency.exponentialRampToValueAtTime(320, t + stepDur * 1.7);
      filter.Q.value = 8;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.8);
      osc.connect(filter); filter.connect(gain); gain.connect(this.musicBus);
      osc.start(t); osc.stop(t + stepDur * 2);
    }

    // --- kick on quarters
    if (s % 4 === 0) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(130, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.22);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.5, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain); gain.connect(this.musicBus);
      osc.start(t); osc.stop(t + 0.26);
    }

    // --- snare on 2 & 4
    if (s === 4 || s === 12) {
      const noise = this.createNoise(0.12);
      if (noise) {
        const band = ctx.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.value = 1900;
        band.Q.value = 0.9;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.16, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        noise.connect(band); band.connect(gain); gain.connect(this.musicBus);
        noise.start(t);
      }
    }

    // --- hats on offbeat 8ths (+ extra 16ths at high intensity)
    const hatSteps = this.intensity >= 4 ? [2, 6, 10, 14, 0, 4, 8, 12, 3, 7, 11, 15] : [2, 6, 10, 14];
    if (hatSteps.includes(s)) {
      const noise = this.createNoise(0.03);
      if (noise) {
        const high = ctx.createBiquadFilter();
        high.type = "highpass";
        high.frequency.value = 7500;
        const gain = ctx.createGain();
        const onBeat = s % 4 === 0;
        gain.gain.setValueAtTime(onBeat ? 0.05 : 0.075, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
        noise.connect(high); high.connect(gain); gain.connect(this.musicBus);
        noise.start(t);
      }
    }

    // --- arp lead: sparse, delayed, louder with intensity
    const arpNotes: (string | null)[][] = [
      ["A4", null, "C5", null, "E5", null, "A5", null, null, "E5", null, "C5", null, null, null, null],
      ["F4", null, "A4", null, "C5", null, "F5", null, null, "C5", null, "A4", null, null, null, null],
      ["G4", null, "C5", null, "E5", null, "G5", null, "E5", null, "C5", null, "G4", null, null, null],
      ["D4", null, "G4", null, "B4", null, "D5", null, null, "B4", null, "G4", "E4", null, "D4", null],
    ];
    const arpNote = arpNotes[bar][s];
    if (arpNote) {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.value = noteHz(arpNote);
      const gain = ctx.createGain();
      const peak = 0.028 + this.intensity * 0.008;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(gain);
      gain.connect(this.musicBus);
      if (this.arpDelay) gain.connect(this.arpDelay);
      osc.start(t); osc.stop(t + 0.32);
    }
  }
}

// Singleton shared by the whole app
export const audio = new AudioEngine();
