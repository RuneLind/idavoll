import type { Sim } from "../sim/sim.ts";
import { buildBrief } from "./brief.ts";
import { LlmCommander } from "./commander.ts";
import { Conversation, throughServer } from "./conversation.ts";
import type { Recorder } from "../record/recorder.ts";

export interface LlmConfig { model: string; effort: string; style: string; /** game seconds between reports, at least */ gap: number; /** the match stands still while the model thinks */ wait: boolean }
export interface LogLine { kind: "say" | "plan" | "me" | "error"; text: string; at: number }

const MIN_TICKS_WAITING = 10; // with the clock stopped only the pause moves the match, so it cannot be 0

/** Runs the ask-and-obey loop for one LLM side while the match goes on. */
export class LlmDriver extends Conversation {
  readonly log: LogLine[] = [];
  private nextAt = 5;

  constructor(sim: Sim, side: number, readonly cfg: LlmConfig, rec: Recorder | null = null) { super(sim, side, undefined, new LlmCommander(sim, side), cfg, rec, throughServer); }

  get status(): string {
    if (this.error) return this.error;
    if (this.busy) return `thinking ${((performance.now() - this.busySince) / 1000).toFixed(1)} s`;
    if (this.turns >= this.sim.map.size.turns) return "turn limit reached";
    return `next report in ${Math.max(0, Math.ceil((this.nextAt - this.sim.tick) / 10))} s`;
  }

  hear(text: string): void { this.rec?.said(this, text.slice(0, 300)); this.brain.inbox.push(text.slice(0, 300)); this.log.push({ kind: "me", text, at: this.sim.time }); }

  /** Called before every sim step, so orders always land on a tick. */
  tick(): void {
    if (this.closed || this.sim.over) return;
    if (this.ready) {
      const { reply: r, unread } = this.ready;
      this.ready = null;
      this.brain.execute(r, unread);
      this.rec?.orders(this, this.brain.turn, this.brain.outcomes, unread);
      if (r.plan) this.log.push({ kind: "plan", text: r.plan, at: this.sim.time });
      if (r.say) this.log.push({ kind: "say", text: r.say.slice(0, 300), at: this.sim.time });
      if (this.log.length > 120) this.log.splice(0, 40);
      return; // the match must move a step, or the next report shows the factories as they were before these orders
    }
    if (this.busy || this.sim.tick < this.nextAt || this.turns >= this.sim.map.size.turns) return;
    this.nextAt = this.sim.tick + Math.max(this.cfg.gap * 10, this.cfg.wait ? MIN_TICKS_WAITING : 0);
    void this.ask();
  }

  protected system(): string { return buildBrief(this.sim, this.side, this.cfg.style); }
  protected failed(why: string): void {
    if (this.fails === 2) this.log.push({ kind: "error", text: why, at: this.sim.time });
    this.nextAt = this.sim.tick + Math.min(300, 20 * this.fails);
  }
}
