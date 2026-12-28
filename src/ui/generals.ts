/** What the panel of your own generals and the card of a side that models lead both show: who they are, the orders in force, and what is said. */
import type { Conversation } from "../llm/conversation.ts";
import type { Kept, StaffLine } from "../llm/general.ts";
import { parsePlace } from "../llm/places.ts";
import type { Scene3D } from "../render/scene.ts";
import type { Sim } from "../sim/sim.ts";
import { el } from "./hud.ts";

/** One model: its name, what it is at, its plan, and below it the orders that it has. */
export class Row {
  private st = el("span", { className: "st" });
  private plan = el("span", { className: "plan" });
  private list = el("ul");
  readonly nodes: HTMLElement[];
  private sig = "";
  private has = "";
  /** @param head what its name stands on: a button that chooses it, or nothing but a box */
  constructor(readonly head: HTMLElement, name: string, title: string) {
    head.append(el("b", { textContent: name }), el("span", { textContent: ` ${title}` }), this.st, this.plan);
    this.nodes = [head, this.list];
  }
  /** @param off calls an order off. Without it there is no button for that. */
  show({ state, plan, bad, on = false }: { state: string; plan: string; bad: boolean; on?: boolean }, orders: readonly Kept[], off?: (n: number) => void): void {
    const has = JSON.stringify([!off, orders.map((o) => o.n)]), sig = JSON.stringify([state, plan, bad, on]);
    if (has !== this.has) { // only then, or a click on × is lost when the button goes while it is down
      this.has = has;
      this.list.replaceChildren(...orders.map((o) => el("li", {}, el("span", { textContent: o.words, title: o.words }), ...(off ? [el("button", { type: "button", textContent: "×", title: "Call this order off", onclick: () => off(o.n) })] : []))));
    }
    if (sig === this.sig) return;
    this.sig = sig;
    this.st.textContent = state; this.st.classList.toggle("err", bad); this.st.classList.toggle("busy", state.startsWith("thinking"));
    this.plan.textContent = plan || "Getting ready";
    this.head.classList.toggle("on", on);
  }
}

/** The last lines of the talk. The one that is left when it is folded is the last that is not between two generals. @param who what stands before the text */
export function talkOf(lines: readonly StaffLine[], who: (l: StaffLine) => string, places: (text: string) => (string | Node)[]): HTMLElement[] {
  const last = lines.findLastIndex((l) => l.kind !== "ask"), from = Math.max(0, lines.length - 40);
  return lines.slice(last < 0 ? from : Math.min(from, last)).map((l) => el("p", { className: `${l.kind}${l === lines[last] ? " last" : ""}` }, el("b", { textContent: who(l) }), ...places(l.text), ...(l.idle ? [el("i", { textContent: " No order given yet." })] : [])));
}
/** The map shows no name of a sector, a metal spot or a unit, so each in a text takes you there. @param side whose eyes find it */
export const placesIn = (sim: Sim, { cam }: Pick<Scene3D, "cam">, side: number) => (text: string): (string | Node)[] => {
  const go = (t: string) => parsePlace(sim, side, t);
  return text.split(/(\b[A-P](?:1[0-6]|[1-9])\b|\bm\d{1,2}\b|#\d+)/).map((t, i) => (i % 2 && go(t) ? el("button", { type: "button", className: "place", textContent: t, title: "Go there", onclick: () => { const p = go(t); if (p) cam.flyTo(p.x, p.z, 420); } }) : t));
};
type Spent = Pick<Conversation, "turns" | "avgMs" | "cost">;
/** What these models have done and cost together. */
export function spent(models: readonly Spent[]): string {
  const sum = (f: (m: Spent) => number) => models.reduce((s, m) => s + f(m), 0), turns = sum((m) => m.turns), cost = sum((m) => m.cost);
  return turns ? `${turns} turns, ${(sum((m) => m.avgMs * m.turns) / turns / 1000).toFixed(1)} s each${cost ? `, about $${cost.toFixed(2)} at API prices` : ""}` : "";
}
/** Esc leaves a field, and what is in it stays. */
export function escapes(input: HTMLInputElement): void { input.onkeydown = (e) => { if (e.key !== "Escape" || e.isComposing) return; e.preventDefault(); e.stopPropagation(); input.blur(); }; }
/** The button that folds a panel. */
export function folds(box: HTMLElement, folded: boolean, keep: (folded: boolean) => void): HTMLElement {
  const b = el("button", { type: "button", className: "fold" });
  const show = () => { box.classList.toggle("folded", folded); Object.assign(b, { textContent: folded ? "+" : "−", title: folded ? "Show all" : "Show only the names and what was said last", ariaLabel: folded ? "Unfold" : "Fold" }); };
  b.onclick = () => { folded = !folded; show(); keep(folded); };
  show();
  return b;
}
