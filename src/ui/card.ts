import type { Controls } from "../input/controls.ts";
import { modelName } from "../llm/choices.ts";
import type { LlmDriver } from "../llm/driver.ts";
import type { StaffLine } from "../llm/general.ts";
import type { ModelSide } from "../llm/top.ts";
import { TEAM, type Scene3D } from "../render/scene.ts";
import type { Sim } from "../sim/sim.ts";
import { Row, escapes, folds, placesIn, spent, talkOf } from "./generals.ts";
import { el } from "./hud.ts";
import { load, save } from "./saved.ts";

/** Milliseconds that a press keeps the talk as it is at most, so that its click finds the place that it was on. */
const STILL = 1000;
/** Whether any of the text in there is marked, perhaps to be copied. New text would undo that. */
const marked = (e: HTMLElement) => {
  const s = getSelection(), t = e.firstChild as Text | null, r = s && !s.isCollapsed ? s.getRangeAt(0) : null;
  return !!r && !!t?.length && r.comparePoint(t, 1) < 1 && r.comparePoint(t, t.length - 1) > -1; // it ends after the first letter and starts before the last. What only touches the text marks none of it
};

/** A side that models lead, for whoever watches it or plays against it: what they are at, and what they say. */
export class Card {
  readonly box: HTMLElement;
  private st = el("span", { className: "st" });
  private meta = el("small");
  private talk = el("div", { className: "talk" });
  /** the generals and whoever is over them, or none when one model leads alone */
  private rows: { row: Row; at: () => Parameters<Row["show"]> }[] = [];
  private gens = el("div", { className: "gens" });
  private lines = el("div");
  private report = el("pre");
  private told: HTMLDetailsElement;
  private ask: HTMLElement;
  private reveal: HTMLInputElement;
  private form: HTMLElement | null = null;
  private input: HTMLInputElement | null = null;
  private sig = "";
  private last: StaffLine | undefined;
  private still = 0;

  constructor(private sim: Sim, private scene: Pick<Scene3D, "cam">, private ctl: Pick<Controls, "side" | "me">, private side: ModelSide, name: string) {
    const { top, staff } = side, human = ctl.side >= 0;
    this.reveal = el("input", { type: "checkbox", checked: !human }) as HTMLInputElement;
    this.told = el("details", { className: "told", hidden: true }, el("summary", { textContent: staff ? "The last reports they got" : "The last report it got" }), this.report) as HTMLDetailsElement;
    this.box = el("section", { className: "llm", ariaLabel: name });
    this.box.style.setProperty("--c", TEAM[side.side]!);
    const head = el("header", {}, el("h3", { textContent: name }), this.st);
    this.box.append(head);
    if (staff) {
      this.box.classList.add("staffed");
      const kept = load<{ folded: Partial<Record<number, boolean>> }>("cards", { folded: {} }), row = (who: string, title: string, at: () => Parameters<Row["show"]>) => { const r = new Row(el("div", { className: "gen" }), who, title); this.rows.push({ row: r, at }); return r.nodes; };
      head.append(folds(this.box, kept.folded[side.side] ?? matchMedia("(pointer: coarse)").matches, (folded) => { const now = load("cards", { folded: {} }); save("cards", { folded: { ...now.folded, [side.side]: folded } }); }));
      this.gens.append(...(top ? row(modelName(top.cfg.model), "top general", () => [{ state: top.status, plan: top.brain.plan, bad: !!top.error || top.spent }, []]) : []), ...staff.generals.flatMap((g) => row(g.post.name, g.post.title, () => [{ state: g.state, plan: g.plan, bad: !!g.error || g.spent }, g.orders])));
      this.box.append(this.gens);
      this.box.onpointerdown = () => { this.still = performance.now() + STILL; };
      this.box.onclick = () => { this.still = 0; };
    }
    this.talk.append(el("div", {}, this.lines));
    this.box.append(this.talk);
    if (human) {
      const input = (this.input = el("input", { type: "text", maxLength: 300, placeholder: staff && !top ? "Say something to them" : "Say something to it" }) as HTMLInputElement);
      const form = (this.form = el("form", {}, input, el("button", { textContent: "Send" })) as HTMLFormElement);
      form.onsubmit = (e) => { e.preventDefault(); if (input.value.trim() && !sim.over) side.hear(input.value.trim()); input.value = ""; input.blur(); };
      escapes(input);
      this.box.append(form);
    }
    this.ask = el("label", {}, this.reveal, `Show ${top ? "its" : "their"} plans${human ? " (spoils the surprise)" : ""}`);
    this.box.append(this.ask, this.told, this.meta);
  }

  /** Is it being pressed, so that nothing on it may move? */
  get held(): boolean { return performance.now() < this.still; }
  /** Only what has changed is written on the page. */
  update(): void {
    const { side, ctl } = this, { top, staff, models } = side;
    const secret = ctl.me >= 0, all = ctl.side >= 0 && !secret, show = this.reveal.checked || all; // secret: as long as one plays against it and looks through one's own eyes. all: its plans stand on the map too, so there is nothing to choose
    const err = models.some((m) => m.error), busy = models.some((m) => m.busy);
    if (this.sim.over && this.form && !this.form.hidden && document.activeElement !== this.input) this.form.hidden = true;
    this.st.textContent = top ? top.status : err ? "no contact" : busy ? "thinking" : "";
    this.st.className = `st${(top ? top.error : err) ? " err" : (top ? top.busy : busy) ? " busy" : ""}`;
    this.meta.textContent = spent(models);
    this.ask.hidden = all;
    const report = !staff ? top!.report : [...(top ? [[modelName(top.cfg.model), top.report]] : []), ...staff.generals.map((g) => [g.post.name, g.report])].filter(([, r]) => r).map(([who, r]) => `${who!.toUpperCase()}\n${r}`).join("\n\n");
    this.told.hidden = secret || !report;
    if (!this.told.hidden && this.report.textContent !== report && !(this.told.open && marked(this.report))) this.report.textContent = report;
    if (!staff) return this.alone(top!, show);
    this.st.hidden = show;
    this.gens.hidden = !show;
    this.box.classList.toggle("open", show);
    this.meta.title = models.map((m) => `${m === top ? modelName(top!.cfg.model) : staff.generals.find((g) => g === m)!.post.name}: ${spent([m]) || "no turns yet"}`).join("\n");
    if (show) for (const { row, at } of this.rows) row.show(...at());
    const lines = staff.log.filter((l) => show || l.kind === "aloud" || l.kind === "theirs" || l.open), last = lines.at(-1), sig = `${show} ${all || !secret}`;
    if ((last === this.last && sig === this.sig) || this.held) return;
    this.last = last; this.sig = sig;
    const over = top ? modelName(top.cfg.model) : "", them = this.sim.waves ? "whoever watches" : ctl.side < 0 ? "the opponent" : "you";
    this.lines.replaceChildren(...talkOf(lines, (l) => (l.kind === "me" ? `${over} to ${l.who}: ` : l.kind === "aloud" ? `${l.who || over} to ${them}: ` : l.kind === "theirs" ? "You: " : l.kind === "note" ? `${l.who} ` : `${l.who}: `), placesIn(this.sim, this.scene, secret ? ctl.side : side.side)));
  }
  private alone({ log }: LlmDriver, show: boolean): void {
    const sig = `${log.length ? log[log.length - 1]!.at + log.length : 0} ${show}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.lines.replaceChildren(...log.filter((l) => show || l.kind !== "plan").slice(-14).map((l) => el("p", { className: l.kind, textContent: l.kind === "me" ? `You: ${l.text}` : l.text })));
  }
}
