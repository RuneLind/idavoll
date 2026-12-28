/** The lower row of the start screen stays at the edge only when the rest is higher than the window: a browser draws letters a shade differently in what can stick. */
export function keepFoot(menu: HTMLElement, foot: HTMLElement): void {
  /** what a button of the mouse or a finger went down on, until that is over: the caret goes where one pressed only if nothing moves meanwhile */
  let down: EventTarget | null = null;
  /** Brings what has the focus whole into sight: a browser takes what lies under the row for seen. */
  const clear = () => {
    const e = document.activeElement; if (down || !e?.matches(".side *")) return;
    const { top, bottom } = e.getBoundingClientRect(), under = bottom - foot.getBoundingClientRect().top;
    if (under > 0) menu.scrollTop += under + 6; else if (top < 0) menu.scrollTop += top - 6;
  };
  const higher = new ResizeObserver(() => { menu.classList.toggle("high", menu.scrollHeight > menu.clientHeight); clear(); });
  for (const e of [menu, ...menu.children]) higher.observe(e);
  for (const kind of ["focusin", "input"]) menu.addEventListener(kind, clear);
  menu.addEventListener("pointerdown", (e) => { down = e.target; });
  const up = () => { const on = down as Node | null; down = null; if (on && document.activeElement?.contains(on)) clear(); }; // not for a press on something else, such as the scroll bar
  document.addEventListener("pointerup", (e) => { if (e.pointerType !== "touch") up(); }); // a finger is up before the field gets the focus
  document.addEventListener("click", up);
  for (const kind of ["pointercancel", "keydown"]) document.addEventListener(kind, () => { down = null; }); // the finger moved the page, or a menu of the system kept the release for itself
}
