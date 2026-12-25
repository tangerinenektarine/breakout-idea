export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

/** Tap does it once; holding keeps doing it. `times` is how often this press has done it already. */
export function onTapOrHold(button: HTMLElement, action: (times: number) => void): void {
  let timer = 0;
  let times = 0;
  const release = () => window.clearTimeout(timer);
  const repeat = () => {
    action(times);
    times += 1;
    timer = window.setTimeout(repeat, 90);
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
