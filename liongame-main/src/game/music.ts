/*
 * Background music for 사자 구슬, played live with Web Audio (no audio files).
 * Savanna feel: marimba and kalimba over hand drums and a shaker.
 * Each track is a loop of steps; audio.ts schedules one step at a time just ahead of the clock.
 */

export type MusicTrackId = "lobby" | "game";

type Chord = readonly [number, number, number];

type MusicTrack = {
  bpm: number;
  /** Steps per beat: 2 = eighth notes, 4 = sixteenth notes. */
  stepsPerBeat: number;
  stepsPerBar: number;
  chords: readonly Chord[];
  /** One entry per lead step (null = rest); the lead plays on every `leadEvery` steps. */
  lead: ReadonlyArray<number | null>;
  leadEvery: number;
  leadVoice: "kalimba" | "marimba";
  play: (ctx: AudioContext, out: AudioNode, step: number, time: number, track: MusicTrack, intense: boolean) => void;
};

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "A5", "Bb3", "F#4" → MIDI number. */
function n(name: string) {
  const match = /^([A-G])([b#]?)(-?\d)$/.exec(name);
  if (!match) throw new Error(`bad note ${name}`);
  const accidental = match[2] === "b" ? -1 : match[2] === "#" ? 1 : 0;
  return NOTE_INDEX[match[1]] + accidental + (Number(match[3]) + 1) * 12;
}

/** Space-separated notes, "." for a rest. */
function line(text: string) {
  return text.trim().split(/\s+/).map((token) => (token === "." ? null : n(token)));
}

function chord(a: string, b: string, c: string): Chord {
  return [n(a), n(b), n(c)];
}

const F = chord("F3", "A3", "C4");
const Dm = chord("D3", "F3", "A3");
const Bb = chord("Bb2", "D3", "F3");
const C = chord("C3", "E3", "G3");
const Am = chord("A2", "C3", "E3");
const G = chord("G2", "B2", "D3");

/* ------------------------------------------------------------------ lobby */
// Calm and sunny: 92 BPM in F, I–vi–IV–V twice, a kalimba tune on top.
const LOBBY: MusicTrack = {
  bpm: 92,
  stepsPerBeat: 2,
  stepsPerBar: 8,
  chords: [F, Dm, Bb, C, F, Dm, Bb, C],
  leadEvery: 1,
  leadVoice: "kalimba",
  lead: line(`
    A5 .  C6 .  A5 G5 F5 .
    D5 .  F5 .  A5 .  .  .
    D6 .  C6 .  A5 .  F5 G5
    G5 .  A5 G5 E5 .  .  .
    A5 .  C6 .  D6 .  C6 A5
    F5 .  A5 .  D5 .  .  .
    F5 G5 A5 .  D6 .  C6 .
    G5 .  E5 .  C5 .  .  .
  `),
  play(ctx, out, step, time, track) {
    const inBar = step % track.stepsPerBar;
    const bar = Math.floor(step / track.stepsPerBar);
    const ch = track.chords[bar];
    // Bass: root on 1, a lift on the "and" of 2.
    if (inBar === 0) bass(ctx, out, ch[0] - 12, time, 0.5, 0.22);
    if (inBar === 3) bass(ctx, out, ch[2] - 12, time, 0.3, 0.14);
    // Soft marimba arpeggio under the tune.
    const arp = [0, 2, 1, 2, 0, 2, 1, 2][inBar];
    marimba(ctx, out, ch[arp] + 12, time, inBar % 2 === 0 ? 0.07 : 0.045);
    // Hand drums and shaker.
    if (inBar === 0 || inBar === 3) drumLow(ctx, out, time, inBar === 0 ? 0.22 : 0.13);
    if (inBar === 6 && bar % 2 === 1) drumSlap(ctx, out, time, 0.07);
    if (inBar % 2 === 1) shaker(ctx, out, time, 0.035);
  },
};

/* ------------------------------------------------------------------- game */
// Upbeat: 118 BPM in A minor, sixteenth-note groove, marimba lead. Speeds up when a lion appears.
const GAME: MusicTrack = {
  bpm: 118,
  stepsPerBeat: 4,
  stepsPerBar: 16,
  chords: [Am, F, C, G, Am, F, G, G],
  leadEvery: 2,
  leadVoice: "marimba",
  lead: line(`
    A5 .  C6 .  E6 .  D6 C6
    A5 .  .  .  C6 .  A5 G5
    E5 .  G5 .  C6 .  D6 E6
    D6 .  .  .  B5 .  G5 .
    A5 .  E6 .  D6 C6 A5 .
    A5 .  C6 .  D6 .  C6 .
    D6 .  G6 .  E6 .  D6 .
    B5 .  D6 .  G5 .  .  .
  `),
  play(ctx, out, step, time, track, intense) {
    const inBar = step % track.stepsPerBar;
    const bar = Math.floor(step / track.stepsPerBar);
    const ch = track.chords[bar];
    // Syncopated bass.
    if (inBar === 0 || inBar === 8) bass(ctx, out, ch[0] - 12, time, 0.28, 0.24);
    if (inBar === 6 || inBar === 14) bass(ctx, out, ch[0] - 12, time, 0.14, 0.15);
    if (inBar === 10) bass(ctx, out, ch[2] - 12, time, 0.2, 0.17);
    if (intense && inBar % 4 === 2) bass(ctx, out, ch[0], time, 0.1, 0.1);
    // Marimba ostinato on the eighths.
    if (inBar % 2 === 0) {
      const arp = [0, 1, 2, 1, 0, 2, 1, 2][inBar / 2];
      marimba(ctx, out, ch[arp] + 12, time, inBar % 4 === 0 ? 0.06 : 0.04);
    }
    // Djembe: low tones, backbeat slaps; four-on-the-floor when a lion is loose.
    if (inBar === 0 || inBar === 7 || inBar === 10) drumLow(ctx, out, time, 0.24);
    if (intense && (inBar === 4 || inBar === 12)) drumLow(ctx, out, time, 0.2);
    if (inBar === 4 || inBar === 12) drumSlap(ctx, out, time, 0.12);
    if (inBar === 15 && bar % 2 === 1) drumSlap(ctx, out, time, 0.07);
    shaker(ctx, out, time, inBar % 2 === 0 ? 0.04 : 0.022);
  },
};

export const MUSIC_TRACKS: Record<MusicTrackId, MusicTrack> = { lobby: LOBBY, game: GAME };

/** Tempo boost while a lion marble is on the board. */
export const INTENSE_TEMPO = 1.12;

export function trackLength(track: MusicTrack) {
  return track.stepsPerBar * track.chords.length;
}

export function stepSeconds(track: MusicTrack, intense: boolean) {
  return 60 / (track.bpm * (intense ? INTENSE_TEMPO : 1)) / track.stepsPerBeat;
}

/** Plays everything on one step of the loop at `time` (AudioContext seconds). */
export function playTrackStep(ctx: AudioContext, out: AudioNode, track: MusicTrack, step: number, time: number, intense: boolean) {
  track.play(ctx, out, step, time, track, intense);
  if (step % track.leadEvery === 0) {
    const note = track.lead[step / track.leadEvery];
    if (note != null) {
      if (track.leadVoice === "kalimba") kalimba(ctx, out, note, time, 0.11);
      else marimba(ctx, out, note, time, intense ? 0.12 : 0.1);
    }
  }
}

/* ----------------------------------------------------------------- voices */

/** Overall loudness of the music mix (the settings volume still scales it). */
const MIX_LEVEL = 1.5;

function freq(midi: number) {
  return 440 * 2 ** ((midi - 69) / 12);
}

function envOsc(
  ctx: AudioContext, out: AudioNode, type: OscillatorType, frequency: number,
  time: number, volume: number, attack: number, decay: number, endFrequency?: number,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, time);
  if (endFrequency) osc.frequency.exponentialRampToValueAtTime(endFrequency, time + decay);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(volume * MIX_LEVEL, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
  osc.connect(gain).connect(out);
  osc.start(time);
  osc.stop(time + attack + decay + 0.02);
}

/** Wooden bar: warm fundamental plus a short bright mallet partial. */
function marimba(ctx: AudioContext, out: AudioNode, midi: number, time: number, volume: number) {
  const f = freq(midi);
  envOsc(ctx, out, "sine", f, time, volume, 0.004, 0.42);
  envOsc(ctx, out, "sine", f * 3.93, time, volume * 0.22, 0.002, 0.07);
}

/** Thumb piano: bell-like tine with a quick metallic ping. */
function kalimba(ctx: AudioContext, out: AudioNode, midi: number, time: number, volume: number) {
  const f = freq(midi);
  envOsc(ctx, out, "sine", f, time, volume, 0.003, 0.9);
  envOsc(ctx, out, "sine", f * 5.4, time, volume * 0.12, 0.001, 0.06);
  envOsc(ctx, out, "triangle", f * 2, time, volume * 0.08, 0.002, 0.18);
}

function bass(ctx: AudioContext, out: AudioNode, midi: number, time: number, length: number, volume: number) {
  const f = freq(midi);
  envOsc(ctx, out, "triangle", f, time, volume, 0.008, length, f * 0.985);
}

function drumLow(ctx: AudioContext, out: AudioNode, time: number, volume: number) {
  envOsc(ctx, out, "sine", 135, time, volume, 0.003, 0.2, 62);
}

function drumSlap(ctx: AudioContext, out: AudioNode, time: number, volume: number) {
  noiseHit(ctx, out, time, volume, 0.07, "bandpass", 1900);
  envOsc(ctx, out, "sine", 340, time, volume * 0.6, 0.002, 0.05, 210);
}

function shaker(ctx: AudioContext, out: AudioNode, time: number, volume: number) {
  noiseHit(ctx, out, time, volume, 0.045, "highpass", 6500);
}

let noiseBuffer: AudioBuffer | null = null;

/** One shared second of white noise; each hit plays a random slice of it. */
function noiseHit(
  ctx: AudioContext, out: AudioNode, time: number, volume: number, length: number,
  filterType: BiquadFilterType, cutoff: number,
) {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = noiseBuffer;
  filter.type = filterType;
  filter.frequency.value = cutoff;
  gain.gain.setValueAtTime(volume * MIX_LEVEL, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  source.connect(filter).connect(gain).connect(out);
  source.start(time, Math.random() * 0.9, length + 0.02);
}
