/** Copying progress as text, restoring it, and erasing it. */
import { format, formatCount } from '../game/numbers.ts';
import { fromText, toText } from '../game/save.ts';
import { type GameState, newGame, roomOf } from '../game/state.ts';
import { $, secondTap, setText } from './dom.ts';
import { refresh } from './hud.ts';
import { game, replaceGame, saveKey, testMode } from './session.ts';
import { stayWhile } from './windows.ts';

const backup = $<HTMLDialogElement>('backup');
const backupText = $<HTMLTextAreaElement>('backup-text');
const say = (text: string) => setText($('backup-note'), text);
let found: GameState | null = null; // read from the text, waiting for a second tap
const second = secondTap();
const forget = () => {
  found = null;
  setText($('restore'), 'Restore progress');
};

const ERASE = 'Erase all progress';
const restart = $('restart');
const secondErase = secondTap();

/** Erases everything, also the bonus. Not to be confused with a new run. */
export function startOver(): void {
  replaceGame(newGame(Date.now()));
  refresh();
}

export function setUpBackup(): void {
  $('backup-open').addEventListener('click', () => {
    $<HTMLDialogElement>('menu').close();
    backupText.value = '';
    say('');
    forget();
    setText(restart, ERASE);
    backup.showModal();
  });
  stayWhile('backup', () => backupText.value !== '');
  backupText.addEventListener('input', () => {
    forget();
    say('');
  });
  $('copy').addEventListener('click', async () => {
    const text = toText(game.state, saveKey);
    forget();
    try {
      await navigator.clipboard.writeText(text);
      say(`Copied. The text holds room ${formatCount(roomOf(game.state) + 1)}.`);
    } catch {
      // Some browsers refuse. Then the player can copy it by hand.
      backupText.value = text;
      backupText.focus();
      backupText.select();
      say('Your browser did not allow copying. Copy the selected text above yourself.');
    }
  });
  $('restore').addEventListener('click', () => {
    if (found) {
      if (second.tooSoon()) return;
      found.countedTo = Date.now();
      replaceGame(found);
      refresh();
      backup.close();
      return;
    }
    const result = fromText(backupText.value, Date.now(), saveKey);
    if ('problem' in result) {
      say({
        empty: 'Paste your progress in the box first.',
        damaged: 'This is not a complete progress text. Copy all of it and try again. Nothing has changed.',
        'other-mode': testMode ? 'This is from the real game, and you are in test mode. Nothing has changed.'
          : 'This is from test mode, not the real game. Nothing has changed.',
      }[result.problem]);
      return;
    }
    found = result.state;
    const [then, now] = [found, game.state].map((s) => `room ${formatCount(roomOf(s) + 1)} with ${format(s.tokens, s.unit)} tokens${s.bonus > 1 ? ` and a ×${s.bonus} bonus` : ''}`);
    say(`The text holds ${then}. It replaces what you have now: ${now}.`);
    second.ask();
    setText($('restore'), 'Tap again to replace');
  });
  restart.addEventListener('click', () => {
    if (restart.textContent === ERASE) {
      setText(restart, 'Tap again to erase everything');
      secondErase.ask();
      return;
    }
    if (secondErase.tooSoon()) return;
    startOver();
    backup.close();
  });
}
