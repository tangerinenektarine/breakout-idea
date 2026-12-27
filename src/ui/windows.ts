/** What all windows have in common: a cross that stays at the top right, and closing with a tap next to the window. */
import { $ } from './dom.ts';

/** A tap this soon after a window opened may be the second one of a double tap on what opened it. */
const JUST_OPENED_MS = 500;
/** And one this soon after it closed may be meant for the window, and not for what was behind it. */
const JUST_CLOSED_MS = 400;

const reasons = new Map<string, { holds: () => boolean; stayed?: () => void }>();
/** Keeps a window open after a tap next to it while this holds, because something in it must not be lost by accident. `stayed` can then say why. */
export function stayWhile(id: string, holds: () => boolean, stayed?: () => void): void {
  reasons.set(id, { holds, stayed });
}

/** Closes a window. For a moment nothing behind it can be tapped. */
function shut(dialog: HTMLDialogElement): void {
  dialog.close();
  $('app').inert = true;
  window.setTimeout(() => { $('app').inert = false; }, JUST_CLOSED_MS);
}

export function setUpWindows(): void {
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog')) {
    const cross = dialog.querySelector('.cross');
    if (!cross) continue; // this one cannot be closed
    cross.addEventListener('click', () => shut(dialog));
    let openedAt = 0;
    new MutationObserver(() => {
      if (!dialog.open) return;
      openedAt = performance.now();
      dialog.scrollTop = 0;
    }).observe(dialog, { attributeFilter: ['open'] });

    const nextTo = (e: MouseEvent): boolean => {
      const box = dialog.getBoundingClientRect();
      return e.target === dialog && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
    };
    // Both the finger down and up: a slider that is dragged out of the window does not close it.
    let down = false;
    dialog.addEventListener('pointerdown', (e) => { down = nextTo(e) && performance.now() - openedAt > JUST_OPENED_MS; });
    dialog.addEventListener('click', (e) => {
      if (down && nextTo(e)) {
        const reason = reasons.get(dialog.id);
        if (reason?.holds()) reason.stayed?.();
        else shut(dialog);
      }
      down = false;
    });
  }
}
