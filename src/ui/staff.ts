import type { Controls } from "../input/controls.ts";
import { modelName } from "../llm/choices.ts";
import type { General, Staff, StaffLine } from "../llm/general.ts";
import { parsePlace, sectorOf } from "../llm/places.ts";
import { ROLES, type Leader, type RoleId } from "../llm/role.ts";
import type { GeneralInfo } from "../record/log.ts";
import type { Scene3D } from "../render/scene.ts";
import type { Sim } from "../sim/sim.ts";
import { $, el } from "./hud.ts";
import { load, save } from "./saved.ts";

/** The model that a player has chosen for each general, or "" for none. */
export type Chosen = Partial<Record<RoleId, string>>;
/** Those that can play. @param models that the server has now: a choice of another one counts as none */
export const generalsOf = (chosen: Chosen | undefined, models: string[]): GeneralInfo[] => ROLES.flatMap((r) => { const model = chosen?.[r.id]; return model && models.includes(model) ? [{ role: r.id, name: r.name, model, effort: "low" }] : []; });
/** The choices on the start screen, each made by `pick`. None without models. */
export function generalsForm(chosen: Chosen | undefined, models: string[], pick: (label: string, value: string, options: [string, string][], set: (v: string) => void) => Node, choose: (role: RoleId, model: string) => void): Node[] {
  if (!models.length) return [];
  const now = generalsOf(chosen, models), options: [string, string][] = [["", "Nobody: you do it"], ...models.map((m): [string, string] => [m, modelName(m)])];
  return [el("h3", { textContent: "Your generals" }), ...ROLES.map((r) => pick(`${r.name}, ${r.title}: ${r.leads}`, now.find((g) => g.role === r.id)?.model ?? "", options, (v) => choose(r.id, v)))];
}

/** What generals are told of a person who leads them. What `here` below adds to an order is explained in it. */
export const PERSON: Leader = {
  called: "your commander",
  about: 'Your commander is a person, and not the unit of type commander. An order can end in brackets with where the pointer or the middle of the view is, and which units are selected. That counts only when the order points at something ("here", "there", "these"). Else leave it out of account.',
};

/** Milliseconds that a press holds the panel still at most, however long it is: its end may never be heard. */
const STILL = 1000;

/** The panel of a match in which a person has generals: who they are, what they are at, which orders are in force, what is said, and a field to write to them. */
export class StaffPanel {
  private box = $("staff");
  private rows: { g: General; row: HTMLElement; st: HTMLElement; plan: HTMLElement; list: HTMLElement; sig: string; has: string }[];
  private all = el("button", { type: "button", className: "gen all", title: "Talk to all of them" }, el("b", { textContent: "All" }));
  private talk = el("div");
  private input = el("input", { type: "text", maxLength: 300, autocomplete: "off" }) as HTMLInputElement;
  private form: HTMLFormElement;
  private hand = el("button", { type: "button", className: "hand" });
  private meta = el("small");
  private fold = el("button", { type: "button", className: "fold" });
  private slowly: HTMLElement;
  /** the general one writes to, or "" for all */
  private to: string;
  private last: StaffLine | undefined;
  private here = "";
  /** has the field been left since `here` was taken? */
  private left = true;
  private sig = "";
  private over = false;
  /** Until then nothing moves: the click of a press on the panel must find what the press was on. */
  private still = 0;
  private off = new AbortController();
  private touch = matchMedia("(pointer: coarse)").matches;
  private prefs = load("staff", { slow: true, folded: this.touch });

  constructor(private sim: Sim, private scene: Pick<Scene3D, "cam">, private ctl: Pick<Controls, "selection" | "side" | "pointed">, private staff: Staff) {
    const { signal } = this.off, { generals } = staff;
    this.to = generals[0]!.role!;
    // the page takes the focus from what lies here when a button is clicked, but this click gives it to the field, or leaves it there
    const chooses = (b: HTMLElement, to: string) => { b.onmousedown = (e) => { if (!this.over) e.preventDefault(); }; b.onclick = (e) => { e.stopPropagation(); if (this.over) return; this.to = to; this.input.focus(); }; return b; };
    this.rows = generals.map((g) => {
      const st = el("span", { className: "st" }), plan = el("span", { className: "plan" }), { name, title } = g.duty;
      return { g, st, plan, list: el("ul"), sig: "", has: "", row: chooses(el("button", { type: "button", className: "gen", title: `Talk to ${name}` }, el("b", { textContent: name }), el("span", { textContent: ` ${title}` }), st, plan), g.role!) };
    });
    chooses(this.all, "").hidden = generals.length < 2;
    this.form = el("form", {}, this.input, el("button", { textContent: "Send" })) as HTMLFormElement;
    this.form.onsubmit = (e) => { e.preventDefault(); const text = sim.over ? "" : this.input.value.trim(), named = text ? staff.tell(this.to, text, this.here) : undefined; if (named) this.to = named.role!; this.input.value = ""; this.input.blur(); };
    this.input.onfocus = () => { if (this.left) this.here = this.where(); this.left = false; };
    this.input.onblur = () => { this.left = document.activeElement !== this.input; }; // when only the window loses the focus the field is still the active element
    this.input.onkeydown = (e) => { if (e.key !== "Escape" || e.isComposing) return; e.preventDefault(); e.stopPropagation(); this.input.blur(); };
    this.fold.onclick = () => this.set({ folded: !this.prefs.folded });
    this.hand.onclick = () => staff.giveBack();
    const slow = el("input", { type: "checkbox", checked: this.prefs.slow }) as HTMLInputElement;
    slow.onchange = () => this.set({ slow: slow.checked });
    this.slowly = el("label", {}, slow, "The game slows down while you write");
    this.box.replaceChildren(el("header", {}, el("h3", { textContent: "Your generals" }), this.fold), el("div", { className: "gens" }, ...this.rows.flatMap((r) => [r.row, r.list]), this.all), el("div", { className: "talk" }, this.talk), this.form, this.slowly, this.hand, this.meta);
    this.set({});
    this.box.hidden = false;
    $("enter").hidden = $("enter-does").hidden = false;
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.repeat || this.over || document.querySelector("dialog[open]") || (e.target as HTMLElement).closest?.("input[type=text], textarea, select")) return;
      e.preventDefault(); this.input.focus();
    }, { signal });
    const here = (e: Event) => this.box.contains(e.target as Node);
    window.addEventListener("pointerdown", (e) => { if (here(e)) this.hold(); else this.input.blur(); }, { signal }); // a tap on the map does not take the focus everywhere
    window.addEventListener("click", () => { this.still = 0; }, { signal, capture: true }); // with a finger this comes later than the release
    window.addEventListener("pointercancel", (e) => { if (here(e)) this.still = 0; }, { signal });
  }

  /** Is one in the field? Then it has the keys, also when the match is over. */
  get writing(): boolean { return document.activeElement === this.input; }
  /** Is an order being written, for which the match goes slowly? */
  get slow(): boolean { return this.prefs.slow && !this.sim.over && this.writing; }

  private set(to: Partial<StaffPanel["prefs"]>): void {
    Object.assign(this.prefs, to);
    if (Object.keys(to).length) save("staff", this.prefs);
    this.box.classList.toggle("folded", this.prefs.folded);
    Object.assign(this.fold, { textContent: this.prefs.folded ? "+" : "−", title: this.prefs.folded ? "Show all" : "Show only the names and what was said last", ariaLabel: this.prefs.folded ? "Unfold" : "Fold" });
  }
  /** Its height too, or the card of an opponent below would push it together when it grows. */
  private hold(): void { this.still = performance.now() + STILL; Object.assign(this.box.style, { flex: "none", height: `${this.box.getBoundingClientRect().height}px` }); }
  /** What "here" and "these" mean now. */
  private where(): string {
    const { ctl, scene, sim } = this, { world } = sim.map.size, p = ctl.pointed, on = p && p.x >= 0 && p.z >= 0 && p.x < world && p.z < world, at = on ? p : scene.cam, mine = ctl.selection.filter((u) => u.owner === ctl.side);
    return `${on ? "my pointer is at" : "I look at"} ${sectorOf(at.x, at.z, sim.map.size)}${mine.length ? `; I have selected ${mine.slice(0, 12).map((u) => `#${u.id} ${u.def.id}`).join(", ")}${mine.length > 12 ? ` and ${mine.length - 12} more` : ""}` : ""}`;
  }
  /** The map shows no name of a sector, a metal spot or a unit, so each in a text takes you there. */
  private places(text: string): (string | Node)[] {
    const go = (t: string) => parsePlace(this.sim, this.staff.side, t);
    return text.split(/(\b[A-P](?:1[0-6]|[1-9])\b|\bm\d{1,2}\b|#\d+)/).map((t, i) => (i % 2 && go(t) ? el("button", { type: "button", className: "place", textContent: t, title: "Go there", onclick: () => { const p = go(t); if (p) this.scene.cam.flyTo(p.x, p.z, 420); } }) : t));
  }

  /** Call in every frame. Only what has changed is written on the page. */
  update(): void {
    const { staff, sim } = this, { generals } = staff;
    if (sim.over) this.over = true;
    if (performance.now() < this.still) return;
    if (this.box.style.height) this.box.style.flex = this.box.style.height = "";
    if (this.over && !this.slowly.hidden) this.slowly.hidden = true;
    if (this.over && !this.form.hidden && !this.writing) this.form.hidden = true;
    for (const r of this.rows) {
      const { g } = r, sig = JSON.stringify([g.state, g.plan, this.to === g.role, this.over]), has = JSON.stringify([this.over, g.orders.map((o) => o.n)]);
      if (has !== r.has) { // only then, or a click on × is lost when the button goes while it is down
        r.has = has;
        r.list.replaceChildren(...g.orders.map((o) => el("li", {}, el("span", { textContent: o.words, title: o.words }), ...(this.over ? [] : [el("button", { type: "button", textContent: "×", title: "Call this order off", onclick: () => g.callOff(o.n) })]))));
      }
      if (sig === r.sig) continue;
      r.sig = sig;
      r.st.textContent = g.state; r.st.classList.toggle("err", !!g.error || g.spent); r.st.classList.toggle("busy", g.state === "thinking");
      r.plan.textContent = g.plan || "Getting ready";
      r.row.classList.toggle("on", this.to === g.role && !this.over);
    }
    const n = this.over ? 0 : staff.taken, sum = (f: (g: General) => number) => generals.reduce((s, g) => s + f(g), 0), turns = sum((g) => g.turns), cost = sum((g) => g.cost), sig = [this.to, n, turns, this.over].join();
    if (sig !== this.sig) {
      this.sig = sig;
      this.all.classList.toggle("on", !this.to && !this.over);
      this.input.placeholder = `To ${generals.find((g) => g.role === this.to)?.duty.name ?? "all"}${this.touch ? "" : ": press Enter"}`;
      this.hand.hidden = !n; this.hand.textContent = `${n} ${n === 1 ? "unit follows" : "units follow"} you. Give back`;
      this.meta.textContent = turns ? `${turns} turns, ${(sum((g) => g.avgMs * g.turns) / turns / 1000).toFixed(1)} s each${cost ? `, about $${cost.toFixed(2)} at API prices` : ""}` : "";
    }
    if (staff.log.at(-1) === this.last) return;
    this.last = staff.log.at(-1);
    const yours = staff.log.findLastIndex((l) => l.kind !== "ask"), from = Math.max(0, staff.log.length - 40); // the one line that is left when the panel is folded
    this.talk.replaceChildren(...staff.log.slice(yours < 0 ? from : Math.min(from, yours)).map((l) => el("p", { className: `${l.kind}${l === staff.log[yours] ? " last" : ""}` }, el("b", { textContent: l.kind === "me" ? `You to ${l.who}: ` : l.kind === "note" ? `${l.who} ` : `${l.who}: ` }), ...this.places(l.text), ...(l.idle ? [el("i", { textContent: " No order given yet." })] : []))));
  }
  close(): void { this.off.abort(); this.box.hidden = $("enter").hidden = $("enter-does").hidden = true; this.box.replaceChildren(); }
}
