export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

/** A small bar that fills up level by level, with what a full one gives at its end. */
export function nextJump(label: string): { root: HTMLElement; fill(part: number): void } {
  const root = document.createElement('span');
  root.className = 'next';
  root.role = 'img';
  const [bar, gives] = [document.createElement('span'), document.createElement('span')];
  bar.append(document.createElement('i'));
  gives.textContent = label;
  root.append(bar, gives);
  return {
    root,
    fill(part) {
      (bar.firstChild as HTMLElement).style.transform = `scaleX(${part})`;
    },
  };
}

/** Marks a jump. The button should take the class away when the animation ends. */
export function flash(button: HTMLElement): void {
  button.classList.remove('jumped');
  void button.offsetWidth; // starts it again
  button.classList.add('jumped');
}

/** Points at something with a short shake, such as a price that is too high. */
export function nudge(el: HTMLElement): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.animate(calm ? { opacity: [1, 0.3, 1] } : { translate: ['0', '-5px', '5px', '-5px', '5px', '0'] }, { duration: 400, id: 'nudge' });
}

/** Every button answers a tap: it changes while it is pressed (see the styles), and one that can't be used now shakes its price. */
export function setUpTaps(): void {
  // Without this, Safari on a phone never shows that a button is pressed.
  document.addEventListener('touchstart', () => {}, { passive: true });
  const off = (e: Event) => (e.target as Element).closest<HTMLElement>('button[aria-disabled=true]');
  // Before the button itself hears it: after buying something, the next one is often too expensive.
  let pressed: HTMLElement | null = null;
  document.addEventListener('pointerdown', (e) => { pressed = off(e); }, true);
  document.addEventListener('click', (e) => {
    const button = off(e);
    if (button && (e.detail === 0 || button === pressed)) nudge(button.querySelector<HTMLElement>('.price, .cost, #breaker-cost') ?? button);
  }, true);
}

const READ_MS = 800;

/**
 * For buttons that ask to tap again: a quick double tap must not count as a yes. Call `ask` at the
 * first tap. `tooSoon` says whether the next one came before the question could be read, and then asks again.
 */
export function secondTap(): { ask(): void; tooSoon(): boolean } {
  let asked = 0;
  const ask = () => { asked = performance.now(); };
  return {
    ask,
    tooSoon() {
      const soon = performance.now() - asked < READ_MS;
      if (soon) ask();
      return soon;
    },
  };
}

/**
 * Tap does it once; holding keeps doing it, until the action returns false.
 * `times` is how often this press has done it already.
 */
export function onTapOrHold(button: HTMLElement, action: (times: number) => boolean | void): void {
  let timer = 0;
  let times = 0;
  const release = () => window.clearTimeout(timer);
  const repeat = () => {
    const more = action(times);
    times += 1;
    if (more !== false) timer = window.setTimeout(repeat, 90);
  };
  button.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    release();
    times = 0;
    timer = window.setTimeout(repeat, 400);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, release);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  button.addEventListener('click', () => {
    if (times === 0) action(0);
    times = 0;
  });
}
