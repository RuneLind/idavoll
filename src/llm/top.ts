/** A side that models lead: one model, a top general with others under it, or generals with nobody over them. Nothing here knows of a page. */
import type { GeneralInfo, Reached } from "../record/log.ts";
import type { Recorder } from "../record/recorder.ts";
import type { Sim } from "../sim/sim.ts";
import { modelName } from "./choices.ts";
import { LlmCommander } from "./commander.ts";
import { throughServer, type Conversation, type Open } from "./conversation.ts";
import { LlmDriver, type LlmConfig } from "./driver.ts";
import { Staff, upTo, type General, type News } from "./general.ts";
import { TOP, howToTell, toWhom, topBrief } from "./role.ts";
import type { LlmReply } from "./schema.ts";

/** Ticks between the reports on a side with generals when the match waits for them. Then they all go out at once, and it stands still once for all of them. */
const TOGETHER = 20;
/** Letters of an order in words. */
const LONGEST = 500;
const HOW: Record<string, string> = { done: "done", answered: "answered", pushedOut: "pushed out by a newer one", late: "came after its last report, so it never got it" };
/** The same words, whatever the letters and signs around them. */
const plain = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}#]+/gu) ?? []).join(" ");
const quoted = (s: string) => JSON.stringify(s.length > 60 ? `${s.slice(0, 60)}…` : s);

/** A model that leads generals with words, and by itself what none of them leads. */
export class TopGeneral extends LlmDriver {
  /** what its generals have said and which orders are over, for its next report */
  private news: News[] = [];
  /** the part of it that the report on its way has */
  private sent: News[] = [];

  constructor(sim: Sim, side: number, cfg: LlmConfig, private staff: Staff, rec: Recorder | null, open: Open) {
    super(sim, side, cfg, rec, open, new LlmCommander(sim, side, undefined, {
      bar: (u) => { const g = staff.owner(u), name = g?.post.name; return !g ? null : g.spent ? `${name} led it and has no turns left, so it stands still` : `${name} leads it: tell ${name}`; },
      leads: (u) => !staff.owner(u), fights: !staff.has("war") || !staff.has("scouting"), builds: !staff.has("economy"), more: () => this.more(), jarl: "JARL",
      ...(staff.generals.length === 3 && { none: 'only your generals give orders to units, so use "tell"' }),
    }), "top");
    staff.news = (n) => { if (!("how" in n) || n.how in HOW) this.news.push(n); }; // what it has called off itself is no news
    this.beat = staff.beat;
    if (cfg.wait) this.nextAt = 0;
  }

  private get posts() { return this.staff.generals.map((g) => g.post); }
  protected override system(): string { return topBrief(this.sim, this.side, this.posts, this.cfg.style); }
  private more(): string[] {
    const { sim, staff } = this, ago = (tick: number) => `${Math.round((sim.tick - tick) / 10)} s ago`;
    this.sent = [...this.sent, ...this.news.splice(0)];
    return ["YOUR GENERALS", ...staff.generals.map((g) => {
      const its = this.sent.filter((n) => n.from === g), over = its.flatMap((n) => ("how" in n ? [`${n.n} ${JSON.stringify(upTo(40, n.words))} ${HOW[n.how]}`] : [])), said = its.flatMap((n) => ("text" in n ? [`${JSON.stringify(n.text)} (${ago(n.tick)})`] : []));
      const now = g.spent ? "no turns left, so it takes no more orders, and what it led stands still" : `${g.plan ? `plan ${JSON.stringify(g.plan)}` : "no plan yet"}. Your orders in force: ${g.orders.map((o) => `${o.n} (${ago(o.tick)}${o.fresh ? ", not read yet" : ""}) ${JSON.stringify(o.text)}`).join("; ") || "none"}`;
      return `- ${g.post.name}, ${g.post.title}${g.error && !g.spent ? " (no contact)" : ""}: ${now}.${over.length ? ` Over since your last report: ${over.join(", ")}.` : ""}${said.length ? ` Says: ${said.join(" ")}` : ""}`;
    })];
  }

  protected override obeyed(r: LlmReply): void {
    const { staff, brain } = this, all = staff.generals, stranger = `there is no such general, "to" is ${toWhom(this.posts)}`, unnamed = `it does not say whom, "to" is ${toWhom(this.posts)}`;
    this.sent = []; // it has answered, so it has read them
    const callOff = (r.callOff ?? []).map(({ to, n }): Reached => {
      const { whom, nobody } = staff.whom(to), had = whom.filter((g) => g.orders.some((o) => o.n === n)), lost: string[] = [], no = (who: string, why: string) => { brain.warn(`callOff ${who} ${n}: ${why}`); lost.push(`${who}: ${why}`); };
      if (nobody.length) no(nobody.join(" and "), stranger);
      else if (!whom.length) { brain.warn(`callOff ${n}: ${unnamed}`); lost.push(unnamed); }
      if (whom.length && !had.length) no(to, whom.some((g) => g.had(n)) ? "it was over already" : "no such order in force");
      for (const g of had) g.callOff(n);
      return { got: had.map((g) => g.post.id), lost };
    });
    const tell = (r.tell ?? []).map(({ to, text }): Reached => {
      const order = text.trim().slice(0, LONGEST), { whom, nobody } = staff.whom(to), told: General[] = [], lost: string[] = [], no = (g: General, why: string) => { brain.warn(`tell ${g.post.name} ${quoted(order)}: ${why}`); lost.push(`${g.post.name}: ${why}`); };
      if (nobody.length) { brain.warn(`tell ${nobody.join(" and ")}: ${stranger}`); lost.push(`${nobody.join(" and ")}: ${stranger}`); }
      else if (!whom.length) { brain.warn(`tell ${quoted(order)}: ${unnamed}`); lost.push(unnamed); }
      for (const g of whom) {
        const old = g.orders.find((o) => plain(o.text) === plain(order));
        if (g.spent) no(g, "it has no turns left");
        else if (old) no(g, `your order ${old.n} says so already, and stands`);
        else told.push(g);
      }
      if (told.length) staff.write("me", told.length > 1 && told.length === all.length ? "all" : told.map((g) => g.post.name).join(" and "), order);
      for (const g of told) g.hear(order, order);
      return { got: told.map((g) => g.post.id), lost };
    });
    if (r.tell || r.callOff || r.lost?.tell || r.lost?.callOff) this.rec?.words(this, brain.turn, tell, callOff);
    const lost = (k: "tell" | "callOff", how: string) => { if (r.lost?.[k]) brain.warn(`${k} ${r.lost[k].map((v) => JSON.stringify(v).slice(0, 120)).join(", ")}: cannot be read, write it as ${how}`); };
    lost("tell", howToTell(this.posts, !!this.sim.waves)); lost("callOff", `"callOff":${JSON.stringify([{ to: all[0]!.post.name, n: 3 }])}`);
    if (r.say) staff.write("aloud", "", r.say.slice(0, 300));
  }
  protected override failed(why: string): void {
    super.failed(why);
    if (this.fails === 2) this.staff.write("note", modelName(this.cfg.model), `does not answer: ${why.slice(0, 200)}`, { open: true });
  }
  override hear(text: string): void { super.hear(text); this.staff.write("theirs", "", text); }
}

/** @param model none: nobody is over the generals */
export interface ModelSetup extends Omit<LlmConfig, "model"> { model?: string; generals: GeneralInfo[] }
/** All the models of one side. */
export class ModelSide {
  /** the only model of the side, or the one over its generals */
  readonly top: LlmDriver | null;
  readonly staff: Staff | null;

  constructor(sim: Sim, readonly side: number, { model, generals, ...cfg }: ModelSetup, rec: Recorder | null = null, open: Open = throughServer) {
    this.staff = generals.length ? new Staff(sim, side, generals, model === undefined ? null : TOP, rec, open, { beat: cfg.wait ? TOGETHER : 1, style: cfg.style }) : null;
    this.top = model === undefined ? null : this.staff ? new TopGeneral(sim, side, { ...cfg, model }, this.staff, rec, open) : new LlmDriver(sim, side, { ...cfg, model }, rec, open);
  }
  get models(): Conversation[] { return [...(this.top ? [this.top] : []), ...(this.staff?.generals ?? [])]; }
  /** Before every step of the match. */
  tick(): void { this.top?.tick(); this.staff?.tick(); }
  /** What the opponent writes to the side. */
  hear(text: string): void { if (this.top) this.top.hear(text); else this.staff?.hear(text); }
  close(): void { this.top?.close(); this.staff?.close(); }
}
