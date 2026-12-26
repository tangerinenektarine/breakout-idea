import { LONG_AWAY_FROM, LONG_AWAY_SECONDS, STAR_COST } from '../game/balance.ts';
import { format, formatCount, formatDuration } from '../game/numbers.ts';
import { AWAY_NOTICED, type AwayReport } from '../game/sim.ts';
import { starsEarned } from '../game/stars.ts';
import { $, setText } from './dom.ts';
import { drawHud, sayHold } from './hud.ts';
import { game } from './session.ts';
import { starCount } from './stars-window.ts';

/** `gifts`: how many the heavy balls brought. */
export function showAway(r: AwayReport, gifts: number): void {
  if (r.seconds < AWAY_NOTICED || (r.walls === 0 && r.tokens <= 0)) return;
  setText($('away-tokens'), `+${format(r.tokens, game.state.unit)}`);
  const walls = `${formatCount(r.walls)} ${r.walls === 1 ? 'wall' : 'walls'} broken`;
  setText($('away-walls'), r.walls === 0 ? 'No wall broke yet, but they are wearing down.' : r.rooms > 0 ? `${walls}, ${formatCount(r.rooms)} ${r.rooms === 1 ? 'room' : 'rooms'} further in.` : `${walls}.`);
  const passed = r.milestones.map(formatCount);
  $('away-milestones').hidden = passed.length === 0;
  setText($('away-milestones'), passed.length > 4
    ? `${passed.length} milestones cleared, up to room ${passed[passed.length - 1]}.`
    : `${passed.length === 1 ? 'Milestone' : 'Milestones'} cleared: ${passed.join(', ')}.`);
  $('away-stars').hidden = r.stars === 0;
  setText($('away-stars'), `★ You got ${starCount(r.stars)} for clearing steel.`);
  $('away-gifts').hidden = gifts === 0;
  setText($('away-gifts'), `Your heavy balls found ${gifts === 1 ? 'a gift. It waits' : `${gifts} gifts. They wait`} in the room.`);
  $('away-bought').hidden = r.nightBought === 0;
  setText($('away-bought'), `Your Night buyer bought ${formatCount(r.nightBought)} ${r.nightBought === 1 ? 'upgrade' : 'upgrades'}.`);
  $('away-golden').hidden = r.golden === 0;
  setText($('away-golden'), `${formatCount(r.golden)} golden ${r.golden === 1 ? 'wall' : 'walls'} broken.`);
  const lost = r.away - r.seconds >= 60;
  setText($('away-time'), `Counted ${formatDuration(r.seconds)}${lost ? ` of the ${formatDuration(r.away)} you were away` : ''}${r.awayMix && game.state.awaySeen ? ', with your away mix' : ''}.${lost ? ` ${formatDuration(r.seconds)} is the most.` : ''}${r.breakerUsed ? ' Your steel breaker is used up.' : ''}${r.longer ? ' Your longer time away is used up.' : ''}`);
  // Only for who has seen a star, and only when the treat would have worked.
  $('away-tip').hidden = !lost || r.longer || r.away < LONG_AWAY_FROM || starsEarned(game.state) === 0;
  setText($('away-tip'), `For ${starCount(STAR_COST.longer)}, the next long time away counts for up to ${formatDuration(LONG_AWAY_SECONDS)}.`);
  const dialog = $<HTMLDialogElement>('away');
  if (!dialog.open) dialog.showModal();
}

export function setUpAway(): void {
  $('away').addEventListener('close', () => {
    sayHold();
    drawHud();
  });
  $('away-close').addEventListener('click', () => {
    $<HTMLDialogElement>('away').close();
    // The second tap of a double tap must not press what was behind the window.
    $('app').inert = true;
    window.setTimeout(() => { $('app').inert = false; }, 400);
  });
}
