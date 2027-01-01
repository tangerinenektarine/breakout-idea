/** How to play, in the menu: three sentences, and the rest under headings. It explains only what the player has met. */
import { MAX_PERKS, NEW_RUN_ROOM, PERK_ROOMS, VAULT } from '../game/balance.ts';
import { GOALS } from '../game/goals.ts';
import { goldenEvery, goldenTimes } from '../game/golden.ts';
import { formatCount } from '../game/numbers.ts';
import { awayCap } from '../game/perks.ts';
import { starsEarned } from '../game/stars.ts';
import { furthestRoom, type GameState } from '../game/state.ts';
import { $, setText } from './dom.ts';
import { SAY_JUMP_FROM } from './hud.ts';
import { game } from './session.ts';

/** A paragraph with `data-met` waits for the one named there. The others are for everyone. */
const met: Record<string, (state: GameState) => boolean> = {
  steel: (s) => s.steelSeen,
  breaker: (s) => s.breakerSeen,
  vault: (s) => s.starsSeen && furthestRoom(s) >= VAULT.from,
  golden: (s) => s.goldenSeen,
  jump: (s) => s.levels.bounty >= SAY_JUMP_FROM || s.runs > 0,
  smash: (s) => s.boostHitsSeen,
  night: (s) => s.nightPaySeen,
  heavy: (s) => s.heavySeen,
  collector: (s) => s.collectorSeen,
  splitter: (s) => s.splitterSeen,
  levels: (s) => s.ballLevelsSeen,
  goals: (s) => s.goals.seen,
  gift: (s) => s.surpriseMet || s.surprise !== null,
  stars: (s) => s.starsSeen || (s.steelSeen && starsEarned(s) > 0),
  away: (s) => s.awaySeen,
  awayStars: (s) => s.awayMet && s.starsSeen,
  run: (s) => s.runs > 0 || furthestRoom(s) >= NEW_RUN_ROOM,
  later: (s) => s.runs > 0,
};

const parts = [...$('how-to').querySelectorAll<HTMLElement>('details')].map((root) => ({ root, texts: [...root.querySelectorAll('p')] }));

export function drawHelp(): void {
  const { state } = game;
  setText($('help-hours'), String(awayCap(state) / 3600));
  setText($('help-golden'), String(goldenEvery(state)));
  setText($('help-gold-pay'), formatCount(goldenTimes(state)));
  setText($('help-goal-count'), String(GOALS.length));
  setText($('help-perks'), String(PERK_ROOMS));
  setText($('help-perks-most'), String(MAX_PERKS));
  for (const { root, texts } of parts) {
    for (const text of texts) text.hidden = text.dataset.met !== undefined && !met[text.dataset.met]!(state);
    root.hidden = texts.every((text) => text.hidden);
  }
}
