import { format, formatCount, formatDuration } from '../game/numbers.ts';
import type { AwayReport } from '../game/sim.ts';
import { $, setText } from './dom.ts';
import { starCount } from './stars-window.ts';

const AWAY_REPORT_SECONDS = 60; // shorter absences are counted without a pop-up

export function showAway(r: AwayReport): void {
  if (r.seconds < AWAY_REPORT_SECONDS || r.walls === 0) return;
  setText($('away-tokens'), `+${format(r.tokens)}`);
  const walls = `${formatCount(r.walls)} ${r.walls === 1 ? 'wall' : 'walls'} broken`;
  setText($('away-walls'), r.rooms > 0 ? `${walls}, ${formatCount(r.rooms)} ${r.rooms === 1 ? 'room' : 'rooms'} further in.` : `${walls}.`);
  const passed = r.milestones.map(formatCount);
  $('away-milestones').hidden = passed.length === 0;
  setText($('away-milestones'), passed.length > 4
    ? `${passed.length} milestones cleared, up to room ${passed[passed.length - 1]}.`
    : `${passed.length === 1 ? 'Milestone' : 'Milestones'} cleared: ${passed.join(', ')}.`);
  $('away-stars').hidden = r.stars === 0;
  setText($('away-stars'), `★ You got ${starCount(r.stars)} for clearing steel.`);
  setText($('away-time'), `Counted ${formatDuration(r.seconds)}${r.awayMix ? ' with your away mix' : ''}${r.capped ? ', the most for one absence' : ''}.${r.breakerUsed ? ' Your steel breaker is used up.' : ''}${r.longer ? ' Your longer time away is used up.' : ''}`);
  const dialog = $<HTMLDialogElement>('away');
  if (!dialog.open) dialog.showModal();
}

export function setUpAway(): void {
  $('away-close').addEventListener('click', () => {
    $<HTMLDialogElement>('away').close();
    // The second tap of a double tap must not press what was behind the window.
    $('app').inert = true;
    window.setTimeout(() => { $('app').inert = false; }, 400);
  });
}
