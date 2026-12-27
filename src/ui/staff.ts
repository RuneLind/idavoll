import type { Controls } from "../input/controls.ts";
import { modelName } from "../llm/choices.ts";
import type { General, Staff, StaffLine } from "../llm/general.ts";
import { sectorOf } from "../llm/places.ts";
import { ROLES, type Leader, type RoleId } from "../llm/role.ts";
import type { GeneralInfo } from "../record/log.ts";
import type { Scene3D } from "../render/scene.ts";
import type { Sim } from "../sim/sim.ts";
import { Row, folds, placesIn, spent, talkOf } from "./generals.ts";
import { $, el } from "./hud.ts";
import { load, save } from "./saved.ts";

/** The model that a player has chosen for each general, or "" for none. */
export type Chosen = Partial<Record<RoleId, string>>;
/** Those that can play. @param models that the server has now: a choice of another one counts as none */
export const generalsOf = (chosen: Chosen | undefined, models: string[]): GeneralInfo[] => ROLES.flatMap((r) => { const model = chosen?.[r.id]; return model && models.includes(model) ? [{ role: r.id, name: r.name, model, effort: "low" }] : []; });
/** The same the other way round. */
export const chosenBy = (generals: GeneralInfo[]): Chosen => Object.fromEntries(generals.map((g) => [g.role, g.model]));
/** Makes one choice on the start screen. */
export type Choice = (label: string, value: string, options: [string, string][], set: (v: string) => void) => Node;
/** The choices on the start screen, each made by `pick`. None without models. @param none what it is called to have no general for that part. null: that cannot be chosen */
export function generalsForm(chosen: Chosen | undefined, models: string[], pick: Choice, choose: (role: RoleId, model: string) => void, heading = "Your generals", none: string | null = "Nobody: you do it"): Node[] {
  if (!models.length) return [];
  const now = generalsOf(chosen, models), options: [string, string][] = [...(none === null ? [] : [["", none] as [string, string]]), ...models.map((m): [string, string] => [m, modelName(m)])];
  return [el("h3", { textContent: heading }), ...ROLES.map((r) => pick(`${r.name}, ${r.title}: ${r.area}`, now.find((g) => g.role === r.id)?.model ?? "", options, (v) => choose(r.id, v)))];
}

/** What generals are told of a person who leads them. What `here` below adds to an order is explained in it. */
export const PERSON: Leader = {
  called: "your commander", takes: true,
  about: 'Your commander is a person, and not the unit of type commander. An order can end in brackets with where the pointer or the middle of the view is, and which units are selected. That counts only when the order points at something ("here", "there", "these"). Else leave it out of account.',
};

/** Milliseconds that a press holds the panel still at most, however long it is: its end may never be heard. */
const STILL = 1000;

/** The panel of a match in which a person has generals: who they are, what they are at, which orders are in force, what is said, and a field to write to them. */
export class StaffPanel {
  private box = $("staff");
  private rows: { g: General; row: Row }[];
  private all = el("button", { type: "button", className: "gen all", title: "Write to all of them" }, el("b", { textContent: "All" }));
  private talk = el("div");
  private input = el("input", { type: "text", maxLength: 300, autocomplete: "off" }) as HTMLInputElement;
  private form: HTMLFormElement;
  private hand = el("button", { type: "button", className: "hand" });
  private meta = el("small");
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
    this.rows = generals.map((g) => ({ g, row: new Row(chooses(el("button", { type: "button", className: "gen", title: `Write to ${g.post.name}` }), g.role!), g.post.name, g.post.title) }));
    chooses(this.all, "").hidden = generals.length < 2;
    this.form = el("form", {}, this.input, el("button", { textContent: "Send" })) as HTMLFormElement;
    this.form.onsubmit = (e) => { e.preventDefault(); const text = sim.over ? "" : this.input.value.trim(), named = text ? staff.tell(this.to, text, this.here) : undefined; if (named) this.to = named.role!; this.input.value = ""; this.input.blur(); };
    this.input.onfocus = () => { if (this.left) this.here = this.where(); this.left = false; };
    this.input.onblur = () => { this.left = document.activeElement !== this.input; }; // when only the window loses the focus the field is still the active element
    this.input.onkeydown = (e) => { if (e.key !== "Escape" || e.isComposing) return; e.preventDefault(); e.stopPropagation(); this.input.blur(); };
    this.hand.onclick = () => staff.giveBack();
    const slow = el("input", { type: "checkbox", checked: this.prefs.slow }) as HTMLInputElement;
    slow.onchange = () => { this.prefs.slow = slow.checked; save("staff", this.prefs); };
    this.slowly = el("label", {}, slow, "The game slows down while you write");
    this.box.replaceChildren(el("header", {}, el("h3", { textContent: "Your generals" }), folds(this.box, this.prefs.folded, (folded) => { this.prefs.folded = folded; save("staff", this.prefs); })), el("div", { className: "gens" }, ...this.rows.flatMap((r) => r.row.nodes), this.all), el("div", { className: "talk" }, this.talk), this.form, this.slowly, this.hand, this.meta);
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

  /** Its height too, or the card of an opponent below would push it together when it grows. */
  private hold(): void { this.still = performance.now() + STILL; Object.assign(this.box.style, { flex: "none", height: `${this.box.getBoundingClientRect().height}px` }); }
  /** What "here" and "these" mean now. */
  private where(): string {
    const { ctl, scene, sim } = this, { world } = sim.map.size, p = ctl.pointed, on = p && p.x >= 0 && p.z >= 0 && p.x < world && p.z < world, at = on ? p : scene.cam, mine = ctl.selection.filter((u) => u.owner === ctl.side);
    return `${on ? "my pointer is at" : "I look at"} ${sectorOf(at.x, at.z, sim.map.size)}${mine.length ? `; I have selected ${mine.slice(0, 12).map((u) => `#${u.id} ${u.def.id}`).join(", ")}${mine.length > 12 ? ` and ${mine.length - 12} more` : ""}` : ""}`;
  }
  /** Call in every frame. Only what has changed is written on the page. */
  update(): void {
    const { staff, sim } = this, { generals } = staff;
    if (sim.over) this.over = true;
    if (performance.now() < this.still) return;
    if (this.box.style.height) this.box.style.flex = this.box.style.height = "";
    if (this.over && !this.slowly.hidden) this.slowly.hidden = true;
    if (this.over && !this.form.hidden && !this.writing) this.form.hidden = true;
    for (const { g, row } of this.rows) row.show({ state: g.state, plan: g.plan, bad: !!g.error || g.spent, on: this.to === g.role && !this.over }, g.orders, this.over ? undefined : (n) => g.callOff(n));
    const n = this.over ? 0 : staff.taken, sums = spent(generals), sig = [this.to, n, sums, this.over].join();
    if (sig !== this.sig) {
      this.sig = sig;
      this.all.classList.toggle("on", !this.to && !this.over);
      this.input.placeholder = `To ${generals.find((g) => g.role === this.to)?.post.name ?? "all"}${this.touch ? "" : ": press Enter"}`;
      this.hand.hidden = !n; this.hand.textContent = `${n} ${n === 1 ? "unit follows" : "units follow"} you. Give back`;
      this.meta.textContent = sums;
    }
    if (staff.log.at(-1) === this.last) return;
    this.last = staff.log.at(-1);
    this.talk.replaceChildren(...talkOf(staff.log, (l) => (l.kind === "me" ? `You to ${l.who}: ` : l.kind === "note" ? `${l.who} ` : `${l.who}: `), placesIn(sim, this.scene, staff.side)));
  }
  close(): void { this.off.abort(); this.box.hidden = $("enter").hidden = $("enter-does").hidden = true; this.box.replaceChildren(); }
}
