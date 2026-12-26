/** Plays the sounds, and the button that turns them off. */
import type { GameEvent } from '../game/sim.ts';
import { deviceStore } from '../game/save.ts';
import { $, setText } from './dom.ts';
import { type Heard, SoundPicker } from './sound-picker.ts';
import { render, SOUND_IDS, type SoundId } from './synth.ts';

/** A choice for this device, so not part of the progress. */
const KEY = 'wall-after-wall/sound';
const VOLUME = 0.6;
const RATE = 24000; // numbers per second of sound; plenty for soft sounds

const store = deviceStore();
const picker = new SoundPicker();
let on = read() !== 'off';
let audio: { context: AudioContext; out: AudioNode; sounds: Map<SoundId, AudioBuffer> } | null = null;
const waves = new Map<SoundId, Float32Array<ArrayBuffer>>();
function wave(id: SoundId): Float32Array<ArrayBuffer> {
  if (!waves.has(id)) waves.set(id, render(id, RATE));
  return waves.get(id)!;
}

/** Makes the sounds one by one before the first tap, so that neither the game nor the tap stutters. */
function prepare(): void {
  const next = SOUND_IDS.find((id) => !waves.has(id));
  if (!next) return;
  wave(next);
  window.setTimeout(prepare, 50);
}

/** A tap that came just before the sound was ready. */
let early: { id: SoundId; at: number } | null = null;

function read(): string | null | undefined {
  try {
    return store?.getItem(KEY);
  } catch {
    return null;
  }
}

function start(): typeof audio {
  // Safari: play along with music from another app instead of stopping it.
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'ambient';
  const context = new AudioContext();
  const volume = context.createGain();
  volume.gain.value = VOLUME;
  // Holds many sounds at once together, so that they never crackle.
  const out = context.createDynamicsCompressor();
  volume.connect(out).connect(context.destination);
  const sounds = new Map(SOUND_IDS.map((id) => {
    const numbers = wave(id);
    const buffer = context.createBuffer(1, numbers.length, RATE);
    buffer.copyToChannel(numbers, 0);
    return [id, buffer];
  }));
  context.addEventListener('statechange', () => {
    if (context.state !== 'running') return;
    if (early && performance.now() - early.at < 400) play({ id: early.id, loud: 1, pitch: 1 });
    early = null;
  });
  return { context, out: volume, sounds };
}

/** Sound runs only while it is on and the game is on the screen. */
function update(): void {
  if (!audio) return;
  const change = on && !document.hidden ? audio.context.resume() : audio.context.suspend();
  change.catch(() => {}); // the next tap tries again
}

/** Phones allow sound only after a tap, and may stop it again, for example for a call. */
function wake(): void {
  if (!on || document.hidden || audio?.context.state === 'running') return;
  try {
    audio ??= start();
    update();
  } catch {
    // This browser has no sound. The game works without it.
  }
}

function play({ id, loud, pitch }: Heard): void {
  if (!audio) return;
  const { context, out, sounds } = audio;
  const source = context.createBufferSource();
  source.buffer = sounds.get(id)!;
  source.playbackRate.value = pitch;
  const gain = context.createGain();
  gain.gain.value = loud;
  source.connect(gain).connect(out);
  source.start();
}

/** The sounds of what happened in the room. */
export function hear(events: readonly GameEvent[]): void {
  if (!on || document.hidden || events.length === 0 || audio?.context.state !== 'running') return;
  for (const sound of picker.pick(events, performance.now() / 1000)) play(sound);
}

/** The sound of something the player did. */
export function hearTap(id: 'buy' | 'boost' | 'surprise' | 'milestone'): void {
  if (!on || !audio) return;
  if (audio.context.state === 'running') play({ id, loud: 1, pitch: 1 });
  else early = { id, at: performance.now() };
}

export function setUpSound(): void {
  const button = $('sound');
  const draw = () => {
    button.setAttribute('aria-pressed', String(on));
    setText(button.querySelector('.state')!, on ? 'On' : 'Off');
  };
  draw();
  if (on) window.setTimeout(prepare, 300);
  for (const type of ['pointerup', 'click', 'keydown']) window.addEventListener(type, wake, true);
  document.addEventListener('visibilitychange', update);
  button.addEventListener('click', () => {
    on = !on;
    draw();
    try {
      store?.setItem(KEY, on ? 'on' : 'off');
    } catch {
      // Not remembered, but it works for now.
    }
    if (!on) {
      update();
      return;
    }
    wake();
    hearTap('buy');
  });
}
