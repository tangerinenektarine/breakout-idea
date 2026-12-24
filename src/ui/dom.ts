export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};
