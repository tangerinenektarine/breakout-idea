/** Makes the sounds: soft and round, like marbles on wood. Only numbers here, nothing is played. */

export type SoundId = 'normal' | 'heavy' | 'coin' | 'jackpot' | 'break' | 'golden' | 'room' | 'milestone' | 'buy' | 'boost' | 'surprise';

interface Note {
  /** Seconds after the start of the sound. */
  at: number;
  /** Pitch in hertz, and where it slides to. */
  pitch: number;
  to?: number;
  loud: number;
  /** Seconds until it has mostly died away. */
  ring: number;
  /** Overtones as [times the pitch, loudness, part of the ring]. */
  body: readonly (readonly [number, number, number])[];
}

// A struck wooden bar has its overtones far apart, and they die first.
const WOOD = [[1, 1, 1], [2.76, 0.25, 0.35], [5.4, 0.08, 0.15]] as const;
const COIN = [[1, 1, 1], [1.51, 0.5, 0.8], [2.43, 0.16, 0.4]] as const;
const SOFT = [[1, 1, 1], [2, 0.18, 0.6]] as const;

const tune = (pitches: number[], gap: number, loud: number, ring: number): Note[] =>
  pitches.map((pitch, i) => ({ at: i * gap, pitch, loud, ring, body: WOOD }));

const SOUNDS: Record<SoundId, readonly Note[]> = {
  normal: [{ at: 0, pitch: 620, loud: 0.5, ring: 0.09, body: WOOD }],
  heavy: [{ at: 0, pitch: 175, to: 140, loud: 0.8, ring: 0.2, body: WOOD }],
  coin: [{ at: 0, pitch: 1480, loud: 0.2, ring: 0.16, body: COIN }],
  jackpot: [
    { at: 0, pitch: 1320, loud: 0.22, ring: 0.2, body: COIN },
    { at: 0.07, pitch: 1760, loud: 0.26, ring: 0.4, body: COIN },
  ],
  break: [
    { at: 0, pitch: 220, to: 165, loud: 0.5, ring: 0.2, body: WOOD },
    { at: 0.03, pitch: 392, loud: 0.3, ring: 0.18, body: WOOD },
    { at: 0.075, pitch: 523, loud: 0.25, ring: 0.2, body: WOOD },
  ],
  golden: [988, 1319, 1661, 1976, 2637].map((pitch, i) => ({ at: i * 0.055, pitch, loud: 0.2, ring: 0.45, body: COIN })),
  room: tune([392, 523, 659], 0.085, 0.38, 0.35),
  milestone: tune([392, 523, 659, 784, 1047], 0.11, 0.38, 0.8),
  surprise: [659, 880, 1175, 1760].map((pitch, i) => ({ at: i * 0.075, pitch, loud: 0.26, ring: 0.45, body: SOFT })),
  buy: tune([440, 659], 0.05, 0.36, 0.13),
  boost: [
    { at: 0, pitch: 220, to: 660, loud: 0.4, ring: 0.5, body: SOFT },
    { at: 0.2, pitch: 784, loud: 0.3, ring: 0.4, body: WOOD },
  ],
};
export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];

const ATTACK = 0.003; // seconds; a start any sharper is a click
const FADE = 0.01;

/** The sound as numbers from -1 to 1, this many each second. */
export function render(id: SoundId, rate: number): Float32Array<ArrayBuffer> {
  const notes = SOUNDS[id];
  const length = Math.max(...notes.map((n) => n.at + n.ring * 1.6));
  const out = new Float32Array(Math.ceil(length * rate));
  for (const { at, pitch, to = pitch, loud, ring, body } of notes) {
    const start = Math.round(at * rate);
    for (const [times, part, lasts] of body) {
      let angle = 0;
      for (let i = start; i < out.length; i++) {
        const t = (i - start) / rate;
        const now = to + (pitch - to) * Math.exp((-4 * t) / ring);
        angle += (2 * Math.PI * now * times) / rate;
        out[i]! += Math.sin(angle) * loud * part * Math.min(1, t / ATTACK) * Math.exp((-5 * t) / (ring * lasts));
      }
    }
  }
  const fade = Math.round(FADE * rate);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= i / fade;
  return out;
}
