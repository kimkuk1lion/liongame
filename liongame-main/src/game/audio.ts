import { loadSoundSettings } from "./settings";

export type SoundEffect =
  | "launch"
  | "bounce"
  | "marbleHit"
  | "hole"
  | "capture"
  | "item"
  | "turn"
  | "gameOver"
  | "ui";

let audioContext: AudioContext | null = null;
let lastBounceTime = 0;
let musicGain: GainNode | null = null;
let sfxBus: AudioNode | null = null;
let musicLevel = 0;
let musicTimer: number | null = null;
let musicStep = 0;
let nextMusicTime = 0;

const MUSIC_BPM = 122;
const MUSIC_STEP_SECONDS = 60 / MUSIC_BPM / 2;
const MUSIC_STEPS_PER_LOOP = 32;
const MUSIC_CHORDS = [
  [60, 64, 67], // C major
  [55, 59, 62], // G major
  [57, 60, 64], // A minor
  [53, 57, 60], // F major
];
const MUSIC_MELODY: Array<number | null> = [
  76, 79, 84, 79, 76, 74, 72, 74,
  79, 83, 86, 83, 79, 76, 74, 76,
  81, 84, 88, 84, 81, 79, 76, 79,
  77, 81, 84, 81, 77, 76, 74, 72,
];

export function startBackgroundMusic() {
  const settings = loadSoundSettings();
  if (!settings.bgmEnabled || settings.bgmVolume <= 0) {
    stopBackgroundMusic();
    return;
  }

  const context = getAudioContext();
  if (!context) return;
  resumeAudioContext(context);
  if (!musicGain) {
    musicGain = context.createGain();
    musicGain.connect(context.destination);
  }
  setMusicVolume(settings.bgmVolume);
  if (musicTimer !== null) return;

  musicStep = 0;
  nextMusicTime = context.currentTime + 0.06;
  musicTimer = window.setInterval(() => scheduleMusic(context), 25);
}

export function updateBackgroundMusic() {
  const settings = loadSoundSettings();
  if (!settings.bgmEnabled || settings.bgmVolume <= 0) {
    stopBackgroundMusic();
    return;
  }
  if (musicTimer === null) {
    startBackgroundMusic();
    return;
  }
  setMusicVolume(settings.bgmVolume);
}

export function stopBackgroundMusic() {
  if (musicTimer !== null) {
    window.clearInterval(musicTimer);
    musicTimer = null;
  }
  musicStep = 0;
  if (audioContext && musicGain) {
    musicGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.025);
  }
}

export function playSoundEffect(effect: SoundEffect) {
  const context = getAudioContext();
  if (!context) return;
  resumeAudioContext(context);

  const settings = loadSoundSettings();
  if (!settings.sfxEnabled || settings.sfxVolume <= 0) {
    return;
  }
  vibrate(effect);

  const now = context.currentTime;
  if (effect === "bounce") {
    if (now - lastBounceTime < 0.075) return;
    lastBounceTime = now;
  }
  const volume = settings.sfxVolume / 100;

  switch (effect) {
    case "launch":
      tone(context, 250, 520, 0.12, "triangle", volume * 0.28);
      noise(context, 0.09, volume * 0.08, 900);
      break;
    case "bounce": {
      // Small random pitch so repeated bounces don't sound identical.
      const pitch = 0.9 + Math.random() * 0.2;
      tone(context, 230 * pitch, 125 * pitch, 0.055, "sine", volume * 0.24);
      noise(context, 0.025, volume * 0.05, 3200);
      break;
    }
    case "marbleHit":
      // Glassy "clack": a bright click on top of a short body tone.
      noise(context, 0.03, volume * 0.22, 6000);
      tone(context, 1250, 900, 0.05, "sine", volume * 0.16);
      tone(context, 420, 185, 0.11, "triangle", volume * 0.3, 0.004);
      break;
    case "hole":
      tone(context, 500, 95, 0.3, "sine", volume * 0.3);
      tone(context, 260, 70, 0.22, "triangle", volume * 0.12, 0.035);
      // Sparkle chime after the drop.
      [1319, 1568, 2093].forEach((frequency, index) => {
        tone(context, frequency, frequency, 0.22, "sine", volume * 0.11, 0.16 + index * 0.06);
      });
      break;
    case "capture":
      duckMusic(context, 0.7);
      // Heavy thump + glass shatter, then the victory arpeggio.
      tone(context, 160, 45, 0.22, "sine", volume * 0.45);
      noise(context, 0.28, volume * 0.32, 7000);
      noise(context, 0.12, volume * 0.2, 1800, 0.01);
      tone(context, 392, 392, 0.18, "triangle", volume * 0.22, 0.12);
      tone(context, 523, 523, 0.2, "triangle", volume * 0.2, 0.2);
      tone(context, 784, 784, 0.32, "sine", volume * 0.2, 0.28);
      break;
    case "item":
      tone(context, 620, 980, 0.16, "sine", volume * 0.24);
      tone(context, 880, 1240, 0.13, "triangle", volume * 0.13, 0.04);
      break;
    case "turn":
      tone(context, 560, 740, 0.09, "sine", volume * 0.16);
      break;
    case "gameOver":
      duckMusic(context, 1.4);
      tone(context, 440, 330, 0.22, "triangle", volume * 0.25);
      tone(context, 330, 220, 0.28, "triangle", volume * 0.22, 0.2);
      tone(context, 220, 165, 0.38, "sine", volume * 0.2, 0.4);
      break;
    case "ui":
      tone(context, 680, 520, 0.055, "sine", volume * 0.13);
      break;
  }
}

/** All sound effects go through one gentle compressor so stacked hits punch without clipping. */
function getSfxBus(context: AudioContext) {
  if (!sfxBus) {
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;
    compressor.connect(context.destination);
    sfxBus = compressor;
  }
  return sfxBus;
}

/** Briefly lower the music under a big moment so the effect reads clearly. */
function duckMusic(context: AudioContext, seconds: number) {
  if (!musicGain || musicLevel <= 0) return;
  const now = context.currentTime;
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setTargetAtTime(musicLevel * 0.35, now, 0.02);
  musicGain.gain.setTargetAtTime(musicLevel, now + seconds, 0.25);
}

const VIBRATION: Partial<Record<SoundEffect, number | number[]>> = {
  launch: 12,
  marbleHit: 18,
  hole: [20, 40, 30],
  capture: [35, 30, 70],
  item: 15,
  gameOver: [60, 60, 120],
};

function vibrate(effect: SoundEffect) {
  const pattern = VIBRATION[effect];
  if (pattern === undefined || typeof navigator === "undefined" || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Some browsers block vibration without a user gesture; ignore.
  }
}

function getAudioContext() {
  const Context = window.AudioContext;
  if (!Context) return null;
  audioContext ??= new Context();
  return audioContext;
}

function resumeAudioContext(context: AudioContext) {
  if (context.state === "suspended") {
    void context.resume().catch(() => undefined);
  }
}

function setMusicVolume(volume: number) {
  if (!audioContext || !musicGain) return;
  musicLevel = (volume / 100) * 0.36;
  musicGain.gain.setTargetAtTime(musicLevel, audioContext.currentTime, 0.08);
}

function scheduleMusic(context: AudioContext) {
  if (!musicGain) return;
  const scheduleUntil = context.currentTime + 0.12;
  while (nextMusicTime < scheduleUntil) {
    scheduleMusicStep(context, musicStep, nextMusicTime);
    musicStep = (musicStep + 1) % MUSIC_STEPS_PER_LOOP;
    nextMusicTime += MUSIC_STEP_SECONDS;
  }
}

function scheduleMusicStep(context: AudioContext, step: number, startTime: number) {
  if (!musicGain) return;
  const output = musicGain;
  const delay = Math.max(0, startTime - context.currentTime);
  const beatInBar = step % 8;
  const chord = MUSIC_CHORDS[Math.floor(step / 8)];

  if (step % 2 === 0) {
    const bassRoot = chord[0] - 24;
    const bassFrequency = midiToFrequency(bassRoot);
    tone(context, bassFrequency, bassFrequency * 0.92, 0.21, "triangle", 0.24, delay, output);
    if (beatInBar === 0 || beatInBar === 4) {
      tone(context, 112, 42, 0.13, "sine", 0.2, delay, output);
    } else {
      noise(context, 0.065, 0.09, 2400, delay, output);
    }
  }

  if (beatInBar === 0 || beatInBar === 4) {
    chord.forEach((note, index) => {
      const frequency = midiToFrequency(note + 12);
      tone(context, frequency, frequency * 0.995, 0.24, "triangle", 0.055, delay + index * 0.006, output);
    });
  }

  const melodyNote = MUSIC_MELODY[step];
  if (melodyNote !== null) {
    const frequency = midiToFrequency(melodyNote);
    tone(context, frequency, frequency * 0.97, 0.16, "sine", 0.1, delay, output);
  }
}

function midiToFrequency(note: number) {
  return 440 * 2 ** ((note - 69) / 12);
}

function tone(
  context: AudioContext,
  startFrequency: number,
  endFrequency: number,
  duration: number,
  type: OscillatorType,
  volume: number,
  delay = 0,
  output: AudioNode = getSfxBus(context),
) {
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(startFrequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.012, duration / 3));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(output);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.01);
}

function noise(
  context: AudioContext,
  duration: number,
  volume: number,
  cutoff: number,
  delay = 0,
  output: AudioNode = getSfxBus(context),
) {
  const sampleCount = Math.ceil(context.sampleRate * duration);
  const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    samples[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
  }

  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  filter.type = "lowpass";
  filter.frequency.value = cutoff;
  const start = context.currentTime + delay;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.buffer = buffer;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(output);
  source.start(start);
}
