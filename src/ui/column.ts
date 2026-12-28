/** The column at the right edge: your own panel, the cards of the sides that models lead, and the graphs. */
import { $ } from "./hud.ts";

/** What can scroll in the column. `one`: how high the first general with its orders is, in a list. */
export interface Part { kind: "talk" | "report" | "list"; want: number; one?: number }
/** Pixels of the last four lines of a talk, of a short list, and of a single line. */
const LINES = 92, LIST = 96, LINE = 24;
/** Who gives way first, and down to what. The last four count only where the others are not enough. */
const WAY: [Part["kind"], (p: Part) => number][] = [["talk", () => LINES], ["report", () => LINES], ["list", (p) => p.one ?? LIST], ["list", () => LIST], ["talk", () => LINE], ["report", () => LINE], ["list", () => LINE]];
/** Shares the room among the parts of one column. @param parts in the order in which they give way: those of the opponent, or of the higher card, first @returns how high each of them is */
export function share(room: number, parts: readonly Part[]): number[] {
  const high = parts.map((p) => p.want); let over = high.reduce((a, b) => a + b, 0) - room;
  for (const [kind, least] of WAY) parts.forEach((p, i) => { if (p.kind !== kind) return; const gives = Math.max(0, Math.min(over, high[i]! - Math.max(0, least(p)))); high[i]! -= gives; over -= gives; });
  return high;
}
/** Is there too little room, so that one looks for more elsewhere? A talk that is cut down to its last lines is none of that. */
export const lacks = (room: number, parts: readonly Part[], high = share(room, parts)): boolean => high.reduce((a, b) => a + b, 0) > room || parts.some((p, i) => high[i]! < (p.kind === "list" ? p.want : Math.min(p.want, LINES)));

/** Where they are in a panel or a card, and how high each is at most. */
const PARTS: [Part["kind"], string, number][] = [["talk", ".talk > div", 210], ["report", ".told[open] > pre", 300], ["list", ".gens", Infinity]];
const box = (e: Element) => e.getBoundingClientRect(), shown = (e: Element) => e.getClientRects().length > 0;

export class Column {
  private state = "";
  /** where the column ends instead, as long as the panel of what is selected reaches up into it, or 0. And was it `tight` before that? */
  private low = 0;
  private was = false;
  /**
   * Shares the room anew. The style sheet says where the column stands and ends, and that is above most panels of what is selected.
   * Above a higher one it gives way until something else is selected. When all does not fit in one, the cards go
   * beside your panel and the graphs elsewhere (`tight`), and stay there until something is folded or shown or the window
   * changes, so that nothing goes back and forth. While somebody writes, only such a change moves them. Call in every frame,
   * but not while a button of the mouse or a finger is down on it.
   */
  arrange(): void {
    const hud = $("hud"), right = $("right"), own = $("staff"), graphs = $("graphs"), bar = $("touch"), cards = [...$("llms").children].filter(shown), mine = shown(own);
    const open = [own, ...cards].filter((e) => shown(e) && !e.classList.contains("folded") && (e === own || e.classList.contains("open"))).length > 0;
    const state = [innerWidth, innerHeight, open, shown(bar), shown(graphs), mine && own.className, ...cards.map((c) => c.className)].join();
    const panel = $("panel"), p = shown(panel) ? box(panel) : null, tell = (name: string, px: number) => { const to = `${Math.round(px)}px`; if (hud.style.getPropertyValue(name) !== to) hud.style.setProperty(name, to); };
    tell("--below", box($("clock")).bottom); if (p) tell("--picked", innerHeight - p.top);
    const other = state !== this.state;
    if (other) { this.state = state; hud.classList.toggle("atop", open); hud.classList.remove("tight"); }
    // The lowest edge of the column has nothing to press, so a few pixels there move nothing. A column that goes down to the edge of the window lies over the panel
    const foot = box(right).bottom, low = p && foot < innerHeight - 10 && p.top < foot - 12 ? Math.round(p.top) - 8 : 0, gives = low !== this.low;
    if (other) this.was = false; else if (gives && !this.low) this.was = hud.classList.contains("tight"); else if (gives && !low) hud.classList.toggle("tight", this.was);
    this.low = low;
    const free = shown(bar) && !open ? box(bar) : null; // the buttons for a finger, unless one lies over them
    /** @returns whether the room is too small */
    const fill = (boxes: Element[], ...also: Element[]): boolean => {
      if (!boxes.length) return false;
      const top = Math.min(...boxes.map((b) => box(b).top)), left = box(boxes[0]!).left, end = Math.min(low && p!.right > left ? low : foot, free && box(boxes[0]!).right > free.left ? free.top - 8 : Infinity);
      const all: (Part & { e: HTMLElement; now: number })[] = [];
      for (const b of boxes) for (const [kind, path, most] of PARTS) for (const e of [...b.querySelectorAll<HTMLElement>(path)].filter(shown)) {
        if (b.classList.contains("folded")) e.style.maxHeight = ""; // it is as high as it is, and gives nothing
        else all.push({ e, kind, want: Math.min(kind === "talk" && !b.classList.contains("staffed") ? 150 : most, e.scrollHeight + 1), one: kind === "list" ? first(e) : undefined, now: box(e).height });
      }
      const rest = [...boxes, ...also].reduce((s, b) => s + box(b).height + 8, -8) - all.reduce((s, p) => s + p.now, 0), room = end - top - rest, high = share(room, all);
      all.forEach(({ e }, i) => { const to = `${Math.floor(high[i]!)}px`; if (e.style.maxHeight !== to) e.style.maxHeight = to; });
      return lacks(room, all, high);
    };
    if (!hud.classList.contains("tight")) {
      const lies = shown(graphs), lack = fill([...cards, ...(mine ? [own] : [])], ...(lies ? [graphs] : []));
      if (!lack || !(lies || (cards.length && (mine || free))) || (!other && !gives && document.activeElement?.matches("#right input[type=text]"))) return;
      hud.classList.add("tight");
    }
    if (mine) fill([own]);
    if (cards.length) fill(cards);
  }
}
/** How high a list is when it ends below the first general that has orders. */
function first(list: HTMLElement): number {
  const all = [...list.querySelectorAll("ul")], ul = all.find((u) => u.children.length), last = ul ?? list.querySelector(".gen");
  return last ? box(last).bottom - box(list).top + list.scrollTop + 1 : 0;
}
