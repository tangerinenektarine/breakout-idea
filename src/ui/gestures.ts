/** Pinch, scroll wheel and keyboard, turned into "multiply the zoom by this much". */
export function watchZoom(area: HTMLElement, zoomBy: (factor: number) => void): void {
  const fingers = new Map<number, { x: number; y: number }>();
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  area.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || fingers.size >= 2) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  // On the window, so a finger may slide off the room without the pinch breaking.
  window.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const before = spread();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = spread();
    // Squared, because the range is large: one good pinch goes a long way.
    if (before > 10 && after > 10) zoomBy((after / before) ** 2);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, (e) => fingers.delete(e.pointerId));
  }
  area.addEventListener('wheel', (e) => {
    e.preventDefault();
    const pixels = e.deltaMode === 0 ? e.deltaY : e.deltaY * 30;
    zoomBy(Math.exp(-Math.max(-150, Math.min(150, pixels)) * 0.003));
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '-') zoomBy(1 / 1.5);
    if (e.key === '+' || e.key === '=') zoomBy(1.5);
  });
  // Older iPhones zoom the whole page on a pinch unless told not to.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}
