/** Decides which of the many things that happen in the room are heard, and how loud. */
import { COLLECTOR } from '../game/balance.ts';
import { isHeavy } from '../game/kinds.ts';
import type { GameEvent } from '../game/sim.ts';
import type { SoundId } from './synth.ts';

export interface Heard { id: SoundId; loud: number; /** Times the normal pitch. */ pitch: number }

/** Seconds before the same sound may come again. A hit waits up to twice as long, so it never ticks like a clock. */
const GAP: Partial<Record<SoundId, number>> = { normal: 0.1, heavy: 0.13, coin: 0.13, jackpot: 0.3, break: 0.12, room: 0.4, milestone: 1, golden: 5 };
/** Every this many hits a second makes each one clearly quieter, but never quieter than this. */
const BUSY = 6;
const QUIETEST = 0.4;

export class SoundPicker {
  private free: Partial<Record<SoundId, number>> = {};
  private busy = 0;
  private last = 0;
  private random: () => number;
  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** `now` in seconds. */
  pick(events: readonly GameEvent[], now: number): Heard[] {
    // Hits in about the last second.
    this.busy = this.busy * Math.exp(-Math.max(0, now - this.last)) + events.filter((e) => e.type === 'hit').length;
    this.last = now;
    const heard: Heard[] = [];
    const add = (id: SoundId, loud = 1, pitch = 1, wait = 1) => {
      if (now < (this.free[id] ?? 0)) return;
      this.free[id] = now + GAP[id]! * wait;
      heard.push({ id, loud, pitch });
    };
    const quiet = Math.max(QUIETEST, 1 / Math.sqrt(1 + this.busy / BUSY));
    for (const e of events) {
      if (e.type !== 'hit') continue;
      if (e.special && e.paid > 0) add('jackpot', 0.8);
      else add(isHeavy(e.kind) ? 'heavy' : e.kind === COLLECTOR ? 'coin' : 'normal', 0.7 * quiet, 0.92 + 0.16 * this.random(), 1 + this.random());
    }
    // Only the biggest of what happens at the same moment. Gold is rare enough to be heard on top.
    if (events.some((e) => e.type === 'break' && e.golden)) add('golden');
    const rooms = events.filter((e) => e.type === 'room');
    if (rooms.some((e) => e.milestone || e.stars || e.prize)) add('milestone');
    else if (rooms.length > 0) add('room');
    else if (events.some((e) => e.type === 'break')) add('break', 0.9);
    return heard;
  }
}
