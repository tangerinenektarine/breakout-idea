/** The gift in the room. */
import { format } from '../game/numbers.ts';
import { openSurprise } from '../game/surprises.ts';
import { $ } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist, renderer } from './session.ts';
import { hearTap } from './sound.ts';

/** Called for every frame, together with the other numbers. */
export function drawSurprise(): void {
  const gift = $('surprise');
  const show = game.state.surprise !== null && !renderer.zoomedOut;
  if (show && gift.hidden) {
    // Somewhere around the middle, away from the buttons at the bottom of the room.
    gift.style.left = `${25 + 50 * Math.random()}%`;
    gift.style.top = `${26 + 26 * Math.random()}%`;
  }
  gift.hidden = !show;
}

export function setUpSurprise(): void {
  $('surprise').addEventListener('click', () => {
    const got = openSurprise(game.state);
    if (!got) return;
    renderer.announce(got.id === 'star' ? '★ You got a star' : `+${format(got.tokens, game.state.unit)} tokens`);
    hearTap('surprise');
    $('surprise').hidden = true; // the next one appears in another place
    persist();
    drawHud();
  });
}
