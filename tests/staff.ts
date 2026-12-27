/** Generals in a real match, with answers that a test writes. */
import type { Open, Trouble } from "../src/llm/conversation.ts";
import { Staff } from "../src/llm/general.ts";
import type { Leader, RoleId } from "../src/llm/role.ts";
import { parseReply, type Unread } from "../src/llm/schema.ts";
import type { Command, Unit } from "../src/sim/sim.ts";
import { GENERALS, PERSON, MODEL, stage } from "./generals.ts";

export const settle = () => new Promise((ok) => setImmediate(ok));
export const THEM: Leader = { called: "your commander", about: "Your commander is a person." };
const NAMES = Object.fromEntries(GENERALS.map((g) => [g.name, g.role])) as Record<string, RoleId>;

export function camp(roles: RoleId[] = ["economy", "scouting", "war"]) {
  const picks = GENERALS.filter((g) => roles.includes(g.role as RoleId)), s = stage([{ ...PERSON, generals: picks }, MODEL]), { sim, rec } = s, [mine] = s.units;
  const side = (role: RoleId) => ({ role, reports: [] as { tick: number; text: string }[], /** its next answers. With none left it does nothing. An error is one that the model never gave */ next: [] as (object | Error)[], hold: false, go: () => {}, opened: 0, closed: 0, system: "" });
  const models = { economy: side("economy"), scouting: side("scouting"), war: side("war") };
  let closed: Error | null = null, door: Promise<void> | null = null;
  const open: Open = async (_, system) => {
    if (closed) throw closed;
    await door;
    const m = models[NAMES[/^You are (\w+)/.exec(system)![1]!]!];
    m.opened++; m.system = system;
    return {
      close: () => void m.closed++,
      async turn(report) {
        m.reports.push({ tick: sim.tick, text: report });
        if (m.hold) await new Promise<void>((ok) => { m.go = ok; });
        const a = m.next.shift() ?? {};
        if (a instanceof Error) throw a;
        const text = JSON.stringify({ plan: "", orders: [], ...a }), unread: Unread[] = [];
        return { reply: parseReply(text, unread), unread, text, ms: 1000, inTokens: 100, outTokens: 10, costUsd: 0.01 };
      },
    };
  };
  const staff = new Staff(sim, 0, picks, THEM, rec, open), g = (role: RoleId) => staff.generals.find((v) => v.role === role)!;
  /** The match goes on. Whoever is asked has answered before the next tick. */
  const on = async (ticks: number) => { for (let i = 0; i < ticks; i++) { staff.tick(); sim.step(); rec.note(); sim.fx.length = 0; await settle(); } };
  /** So many frames in which it stands still. */
  const still = async (frames: number) => { for (let i = 0; i < frames; i++) { staff.inPause(); await settle(); } };
  return {
    ...s, staff, models, mine, g, on, still,
    /** Whoever was made to wait answers. */ let: async (role: RoleId) => { models[role].hold = false; models[role].go(); await settle(); },
    /** The server has no room, or takes conversations again. */ shut: (e: Error | null) => { closed = e; },
    /** A conversation takes its time to open, until what this gives back is called. */ slowly: () => { let go = () => {}; door = new Promise((ok) => { go = ok; }); return async () => { go(); await settle(); }; },
    last: (role: RoleId) => models[role].reports.at(-1)!.text,
    /** The person gives an order with the mouse. */
    hand: (cmd: Command) => sim.issue(0, cmd), move: (u: Unit, x = u.x + 30, z = u.z) => sim.issue(0, { c: "order", units: [u.id], order: { t: "move", x, z } }),
    talk: (kind?: string) => staff.log.filter((l) => !kind || l.kind === kind).map((l) => `${l.who}: ${l.text}${l.idle ? " (idle)" : ""}`),
    /** A match with nothing in it that would call for a report of its own. */
    async quiet() { await on(3); for (const m of Object.values(models)) m.reports.length = 0; },
  };
}
export const trouble = (text: string, more: Trouble = {}) => Object.assign(new Error(text), more);
