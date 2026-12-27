/** Sides that models lead, in a real match, with answers that a test writes. */
import type { Asked, Open } from "../src/llm/conversation.ts";
import type { RoleId } from "../src/llm/role.ts";
import { parseReply, type Unread } from "../src/llm/schema.ts";
import { ModelSide } from "../src/llm/top.ts";
import type { Contestant } from "../src/record/log.ts";
import { GENERALS, LED, MODEL, UNLED, stage } from "./generals.ts";
import { settle } from "./staff.ts";

export type Seated = "top" | RoleId;
export const ALL: RoleId[] = ["economy", "scouting", "war"];
const NAMES: Record<string, Seated> = { the: "top", ...Object.fromEntries(GENERALS.map((g) => [g.name, g.role as RoleId])) };
/** Answers of one side. */
export function voices() {
  const one = () => ({ reports: [] as { tick: number; text: string }[], /** its next answers. With none left it does nothing. An error is one that the model never gave */ next: [] as (object | Error)[], hold: false, go: () => {}, closed: 0, system: "", asked: null as Asked | null });
  const models = { top: one(), economy: one(), scouting: one(), war: one() };
  const open = (now: () => number): Open => async (asked, system) => {
    const m = models[NAMES[/^You are (\w+)/.exec(system)?.[1] ?? "the"]!];
    Object.assign(m, { system, asked });
    return { close: () => void m.closed++, async turn(report) {
      m.reports.push({ tick: now(), text: report });
      if (m.hold) await new Promise<void>((ok) => { m.go = ok; });
      const a = m.next.shift() ?? {};
      if (a instanceof Error) throw a;
      const text = JSON.stringify({ plan: "", orders: [], ...a }), unread: Unread[] = [];
      return { reply: parseReply(text, unread), unread, text, ms: 1000, inTokens: 100, outTokens: 10, costUsd: 0.01 };
    } };
  };
  return { models, open };
}
/** A side with these generals under a model, or with nobody over them, against one model that a test does not hear of. */
export function side({ top = true, roles = ALL, gap = 10, wait = false, style = "" }: { top?: boolean; roles?: RoleId[]; gap?: number; wait?: boolean; style?: string } = {}) {
  const generals = GENERALS.filter((g) => roles.includes(g.role as RoleId)), me: Contestant = { ...(top ? LED : UNLED), generals, style };
  const s = stage([me, MODEL]), { sim, rec } = s, [mine] = s.units, { models, open } = voices();
  const all = new ModelSide(sim, 0, { model: top ? LED.model : undefined, effort: "low", style, gap, wait, generals }, rec, open(() => sim.tick)), staff = all.staff!;
  /** The match goes on. Whoever is asked has answered before the next tick. */
  const on = async (ticks: number) => { for (let i = 0; i < ticks; i++) { all.tick(); sim.step(); rec.note(); sim.fx.length = 0; await settle(); } };
  return { ...s, all, staff, models, mine, on, g: (role: RoleId) => staff.generals.find((v) => v.role === role)!, last: (who: Seated) => models[who].reports.at(-1)!.text, talk: (kind?: string) => staff.log.filter((l) => !kind || l.kind === kind).map((l) => `${l.who}: ${l.text}`), let: async (who: Seated) => { models[who].hold = false; models[who].go(); await settle(); },
    lines: (e: string) => s.log().trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.e === e) };
}
