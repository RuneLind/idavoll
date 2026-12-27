import type { Seat } from "../record/log.ts";
import type { Recorder } from "../record/recorder.ts";
import type { Sim } from "../sim/sim.ts";
import type { LlmCommander } from "./commander.ts";
import type { Form, TurnInfo, TurnResult } from "./schema.ts";

/** A conversation that has begun. */
export interface Talk { turn(report: string): Promise<TurnResult>; close(): void }
/** Which model, and what it can answer (see `FORMS`). */
export interface Asked { model: string; effort: string; form: Form }
/** The way to a model. What it throws can say more, as `Trouble`. `seat`: whose model it is. */
export type Open = (who: Asked, system: string, seat: Seat) => Promise<Talk>;
/** `gone`: the conversation is no more. `full`: there is no room for one. `unasked`: it says nothing of the answer of the model, which may never have got the report. */
export interface Trouble { turn?: Partial<TurnInfo>; gone?: boolean; full?: boolean; unasked?: boolean }

const send = (path: string, body: unknown, more: RequestInit = {}) => fetch(`/api/llm/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...more });
async function api<T>(path: string, body: unknown): Promise<T> {
  const lost = (why: string) => Object.assign(new Error(why), { unasked: true } satisfies Trouble);
  const r = await send(path, body).catch((e) => { throw lost(e instanceof Error ? e.message : String(e)); });
  const text = await r.text().catch(() => { throw lost("the connection to the server broke off in the middle of an answer"); });
  let d: T & { error?: string; turn?: Partial<TurnInfo> };
  try { d = JSON.parse(text); } catch { throw lost(`the server sent something that is no answer (HTTP ${r.status})`); }
  if (!r.ok) throw Object.assign(new Error(d.error ?? `HTTP ${r.status}`), { turn: d.turn, gone: r.status === 410, full: r.status === 429, unasked: r.status !== 502 } satisfies Trouble);
  return d;
}
/** Through the server that the page came from. */
export const throughServer: Open = async ({ model, effort, form }, system) => {
  const { id } = await api<{ id: string }>("open", { model, effort, system, form });
  return { turn: (report) => api("turn", { id, report }), close: () => void send("close", { id }, { keepalive: true }).catch(() => {}) };
};

/** One model in a match, for as long as that goes on: asks it, and writes down what is said for its seat. When to ask, and what to do with an answer, is for whoever extends it. */
export abstract class Conversation {
  busySince = 0;
  turns = 0;
  avgMs = 0;
  cost = 0;
  error = "";
  /** the last report to the model, word for word: all it knows of the match */
  report = "";
  /** an answer that has not been carried out yet */
  protected ready: TurnResult | null = null;
  protected closed = false;
  /** failures in a row */
  protected fails = 0;
  protected full = false;
  private talk: Talk | null = null;
  /** has it had a conversation that is gone? */
  private again = false;

  constructor(protected sim: Sim, readonly side: number, readonly role: string | undefined, readonly brain: LlmCommander, private who: Asked, protected rec: Recorder | null, private open: Open) {}

  get busy(): boolean { return this.busySince > 0; }
  /** What the model starts with. */
  protected abstract system(): string;
  /** Nothing came of asking. */
  protected abstract failed(why: string): void;

  protected async ask(): Promise<void> {
    this.busySince = performance.now();
    let turn: number | undefined;
    try {
      const fresh = this.again && !this.talk;
      if (!this.talk) {
        const system = this.system();
        this.rec?.brief(this, system);
        this.talk = await this.open(this.who, system, { side: this.side, role: this.role });
      }
      if (this.closed || this.sim.over) { this.end(); return; } // while it opened: there is nothing left to ask about
      this.report = this.brain.report();
      turn = this.brain.turn;
      if (fresh) this.rec?.conversation(this, turn, "the server had closed the last one");
      this.rec?.report(this, turn, this.report);
      const r = await this.talk.turn(this.report);
      this.rec?.answer(this, turn, r);
      this.turns++;
      this.avgMs += (r.ms - this.avgMs) / Math.min(this.turns, 10);
      this.cost += r.costUsd ?? 0;
      this.error = "";
      this.fails = 0;
      this.ready = r;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e), { gone, full, unasked, turn: info } = e as Trouble;
      if (gone) { this.talk = null; this.again = true; } // the server restarted or timed us out
      this.rec?.failed(this, turn, why, info);
      if (turn !== undefined) this.brain.fail(unasked ? undefined : `your last answer was not usable (${why.slice(0, 120)})`);
      this.full = !!full;
      if (++this.fails > 1) this.error = "no contact";
      this.failed(why);
    } finally {
      this.busySince = 0;
    }
  }
  private end(): void { this.talk?.close(); this.talk = null; }
  close(): void { this.closed = true; this.end(); }
}
