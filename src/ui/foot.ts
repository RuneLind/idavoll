/** The lower row of the start screen stays at the edge only when the rest is higher than the window: a browser draws letters a shade differently in what can stick. */
export function keepFoot(menu: HTMLElement, foot: HTMLElement): void {
  /** Brings what has the focus whole into sight: a browser takes what lies under the row for seen. */
  const clear = () => {
    const e = document.activeElement; if (!e?.matches(".side *")) return;
    const { top, bottom } = e.getBoundingClientRect(), under = bottom - foot.getBoundingClientRect().top;
    if (under > 0) menu.scrollTop += under + 6; else if (top < 0) menu.scrollTop += top - 6;
  };
  const higher = new ResizeObserver(() => { menu.classList.toggle("high", menu.scrollHeight > menu.clientHeight); clear(); });
  for (const e of [menu, ...menu.children]) higher.observe(e);
  for (const kind of ["focusin", "input"]) menu.addEventListener(kind, clear);
}
