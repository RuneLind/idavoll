/** From the lines of a log to what the match page shows: turns, orders, units, totals and graphs. No browser here. */
import { modelName } from "../llm/choices.ts";
import { callings, numbers, requests } from "../llm/loose.ts";
import { sectorOf } from "../llm/places.ts";
import type { LlmOrder } from "../llm/schema.ts";
import type { DefId, Size } from "../sim/defs.ts";
import { shortOf } from "../sim/short.ts";
import type { Command, Player } from "../sim/sim.ts";
import { LEAD, seatKey, sizeOf, type Contestant, type Economy, type Fate, type Line, type MatchInfo, type Reached, type Seat, type TypeInfo, type readLog } from "./log.ts";

type Of<E extends Line["e"]> = Extract<Line, { e: E }>;
type Got = Fate["got"];
export type Kind = "taken" | "part" | "refused";

/**
 * One order in the list of all orders: a command anyone gave, or an order of a model that never became one. All commands
 * that come from one order of a model have the verdict and the reason of that order, as in its turn: the match can take a
 * command and yet nothing comes of it, such as calling off what is not on order.
 */
export interface OrderRow {
  /** its place in the log */ line: number; tick: number; side: number; who: Contestant["who"]; got: Got; why?: string;
  /** who was to do it, and who did when that is not all of them */ units: number[]; /** of this command, when the order was taken in part */ took?: number[];
  what: string; where: string; /** after what they have to do already */ queued?: boolean; /** what it is aimed at, or helps */ target?: number;
  /** the types it is about: those who do it, what they make or build, and whom it is aimed at */ types: DefId[];
  cmd?: Command; /** the answer it comes from, and its place there */ turn?: Turn; place?: number;
  /** the general who gave it, or whom the game gave it for */ role?: string; /** the game gave it by a rule of its own, and this is why */ rule?: string;
}
/** One order in an answer. */
export interface Asked { text: string; got: Got; why?: string; rows: OrderRow[] }
export interface Turn extends Seat {
  /** none: it got no report */ turn?: number;
  /** of the report, or of the failure when there was none */ tick: number; report?: string;
  /** when the answer came, or the turn failed */ back?: number;
  /** no answer: it was still thinking where the log stops */ state: "answered" | "failed" | "none"; why?: string;
  text?: string; ms?: number; inTokens?: number; outTokens?: number; costUsd?: number | null;
  /** when the orders were carried out */ done?: number; asked: Asked[]; /** why they were not */ unused?: string;
  /** why this turn began a new conversation */ fresh?: string;
  /** what was said to it since the report before */ heard: Said[];
  /** what became of its orders in words. None: it wrote none, or the recording does not say */ words?: Record<"tell" | "callOff", Reached[]>;
}
/** Something said to a model. `by`, `n`: as in the log. `over`: when that order stopped being in force, and how. */
export interface Said { tick: number; text: string; by?: string; n?: number; over?: { tick: number; how: string; /** before any report had it, in a recording that says what became of the orders of a top general */ unread?: true } }
interface Thing { id: number; type: DefId; side: number }
export interface Life {
  id: number; side: number; /** what it was, and what it was upgraded to since */ types: { tick: number; type: DefId }[];
  started?: number; /** it was there, finished, when the match began */ first?: boolean; /** it came with this wave */ came?: { tick: number; wave: number }; finished?: number; factory?: number;
  gone?: { tick: number; how: "lost" | "fell"; x: number; z: number; built: number; by?: Thing; blast?: true };
}
/** How what it was in went: destroyed, or down with its commander. */
interface Ends { lost: number; fell: number }
/** The numbers of one type on one side. Those of metal go with the numbers of the same name. */
export interface Count {
  finished: number; upgraded: number; lost: number; /** the part of `lost` that was never finished */ sites: number; fell: number;
  /** what these have destroyed of the enemy */ destroyed: number;
  metal: { finished: number; upgraded: number; lost: number; fell: number; destroyed: number };
  calledOff: number; /** half made in a factory that went */ inFactory: Ends; /** upgrades to it that ended with the building */ upgrading: Ends;
  /** what they were lost to */ to: Map<string, { type?: DefId; blast: boolean; n: number }>;
}
export interface Tally { types: Map<DefId, Count>; sum: Count; /** the last numbers the match itself had */ stats?: Player["stats"] }
export interface Spent { /** of the answers whose price is known. None: null */ cost: number | null; /** answers without one, and turns that failed after the model was asked */ unpriced: number }
/** What it cost is for all its models together. */
export interface Side extends Contestant, Spent { called: string; /** its generals, also one that only an order or a turn names */ roles: string[] }
/** One model: the only one of its side, its top general, or one of its generals. */
export interface Model extends Seat, Spent {
  brief?: string; /** all that was said to it */ said: Said[]; /** the part of it that came after its last report */ unheard: Said[];
  tokens: { in: number; out: number; /** some answers do not say */ more: boolean } | null;
}
/** How long a side was short of one of the two, from when, and the lowest `eff` it had then. Ticks. */
export interface Shortage { of: "metal" | "energy"; ticks: number; first: number; slowest: number }
/** The economy of one side over the whole match. Each line of it in the log stands for the second before, which was at most 12 seconds off in ten minutes. */
export interface Means {
  /** ticks it is known for, until its commander fell */ noted: number; /** the longest first */ short: Shortage[]; /** ticks with a full store of metal: what came in then and was not used was lost */ full: number;
  /** all the metal it gathered */ made?: number; /** about how much of that came from wrecks */ wrecks: number; fell?: number;
}
/** The economy of one side as it was last written down before a moment. `now`: not after its commander fell. */
export interface Moment { fell?: number; now?: Economy; short?: Shortage["of"]; /** until then */ stats?: Player["stats"] }
export interface Story {
  info: MatchInfo & { started: string; outset?: string; types: Record<string, Partial<TypeInfo>> };
  /** of the map */ size: Size;
  lines: Line[]; /** it has an end, and could be read to the last line */ whole: boolean; /** in ticks */ length: number; /** none: it has no end */ how?: Of<"end">["how"]; winner?: number; /** both as in `Glance` */ waves?: number; land?: string;
  sides: Side[]; /** those of the first side come first */ models: Model[]; turns: Turn[]; orders: OrderRow[]; units: Map<number, Life>;
  /** in the order they went. Those that fell with their commander are not here */ losses: Life[];
  tallies: Tally[]; graphs: { times: number[]; values: number[][][]; /** the last numbers are those of the end of the match */ ended: boolean };
  /** `graphs`: metal in store, energy in store and building speed in per cent. NaN where there is no number */
  economy: { sides: Means[]; notes: Of<"economy">[]; graphs: Story["graphs"] };
}

/** The two sides, as the menu names them. */
export const HOUSE = ["Fjord", "Ember"];
const VERBS: Record<string, string> = { move: "Move to", attackMove: "Attack towards", patrol: "Patrol to", attack: "Attack", overcharge: "Overcharge", guard: "Guard", repair: "Repair or help", reclaim: "Reclaim wreck", build: "Build", hold: "Hold the area around" };
const metalOf = (s: Pick<Story, "info">, type: string) => (Object.hasOwn(s.info.types, type) ? s.info.types[type]!.metal ?? 0 : 0);
export const typeName = (s: Pick<Story, "info">, type: string): string => (Object.hasOwn(s.info.types, type) && s.info.types[type]!.name) || type;
/** What it was at that time. */
export const typeAt = (l: Life, tick = Infinity): DefId => (l.types.findLast((t) => t.tick <= tick) ?? l.types[0]!).type;
/** "Huskarl #45". One without a number is what a model wrote with too many digits. */
export const unitName = (s: Story, id: number | null, tick?: number): string => { if (id === null) return "a unit that does not exist"; const l = s.units.get(id); return l ? `${typeName(s, typeAt(l, tick))} #${id}` : `#${id}`; };
/** "Huskarl #45", or "3 Huskarl, 2 Ulv" */
export function crowd(s: Story, ids: number[], tick?: number): string {
  if (ids.length < 2) return ids.map((id) => unitName(s, id, tick)).join();
  const n = new Map<string, number>();
  for (const id of ids) { const l = s.units.get(id), k = l ? typeName(s, typeAt(l, tick)) : "unknown"; n.set(k, (n.get(k) ?? 0) + 1); }
  return [...n].map(([k, v]) => `${v} ${k}`).join(", ");
}
/** An order as the model wrote it. */
const wrote = (f: Fate): string => {
  if (f.got === "unreadable") return typeof f.order === "string" ? f.order : JSON.stringify(f.order) ?? "";
  const o: Partial<LlmOrder> = f.order;
  return [o.do, o.count, o.type, o.what, o.who && `by ${o.who}`, o.where && `at ${o.where}`].filter((v) => v !== undefined && v !== "").join(" ") + (o.queue ? ", after what it has to do" : "");
};
export const kindOf = (r: { got: Got }): Kind => (r.got === "taken" || r.got === "part" ? r.got : "refused");

/** Who was given a command, what it says and where. */
function reading(s: Pick<Story, "info" | "size">, cmd: Command): Pick<OrderRow, "units" | "what" | "where" | "queued" | "target" | "types"> {
  if (cmd.c === "stop") return { units: cmd.units, what: "Stop", where: "", types: [] };
  if (cmd.c === "order") {
    const o = cmd.order, what = (VERBS[o.t] ?? o.t) + (o.t === "build" ? ` ${typeName(s, o.def)}` : "");
    return { units: cmd.units, what, where: "x" in o ? sectorOf(o.x, o.z, s.size) : "", queued: !!cmd.queue, types: o.t === "build" ? [o.def] : [], ...("target" in o && { target: o.target }) };
  }
  const units = [cmd.factory];
  if (cmd.c === "produce") return { units, what: s.info.types[cmd.def]?.from ? `${cmd.count < 0 ? "Call off upgrade" : "Upgrade"} to ${typeName(s, cmd.def)}` : `${cmd.count < 0 ? "Call off" : "Make"} ${Math.abs(cmd.count)} ${typeName(s, cmd.def)}`, where: "", types: [cmd.def] };
  return cmd.c === "rally" ? { units, what: cmd.patrol ? "Send new units on patrol to" : "Send new units to", where: sectorOf(cmd.x, cmd.z, s.size), types: [] } : { units, what: `Repeat ${cmd.on ? "on" : "off"}`, where: "", types: [] };
}

/** What the match said to a command. The log has no reason for one that nobody took, but there are only two: no room for more orders, or a unit was to help or guard itself. */
function ruling(l: Of<"command">, s: Pick<Story, "info" | "units">): Pick<OrderRow, "got" | "why" | "took"> {
  if (l.refused !== undefined) return { got: "refused", why: l.refused, took: [] };
  if (!l.took || l.took.length) return { got: l.took ? "part" : "taken", took: l.took };
  const { cmd } = l, self = cmd.c === "order" && "target" in cmd.order ? cmd.order.target : undefined;
  const could = (id: number) => { const u = s.units.get(id); return id !== self && !(u && (u.gone || s.info.types[typeAt(u)]?.cls === "building")); };
  return { got: "refused", why: self === undefined || (cmd.c === "order" && cmd.queue && cmd.units.some(could)) ? "no room for more orders" : "a unit cannot do that to itself", took: [] };
}

const none = (): Count => ({ finished: 0, upgraded: 0, lost: 0, sites: 0, fell: 0, destroyed: 0, metal: { finished: 0, upgraded: 0, lost: 0, fell: 0, destroyed: 0 }, calledOff: 0, inFactory: { lost: 0, fell: 0 }, upgrading: { lost: 0, fell: 0 }, to: new Map() });

/** Was it itself becoming what it was making? The log says "making" of an upgrade too. */
const becoming = (s: Pick<Story, "info">, l: Of<"lost" | "fell">): boolean => !!l.making && s.info.types[l.making.type]?.from === l.type;

/**
 * The totals of each side. They count as `Player.stats` in the match does, so that they agree with its last screen:
 * - built: each building that was finished, each upgrade, and each unit that left a factory. What one starts with is not built.
 * - lost: all that was destroyed, also the commander, and a site that was never finished. Not what was still inside a factory, nor an upgrade that was not finished.
 * - destroyed: what this side shot. What a blast took is to nobody's credit, though the log says what blew up.
 * - What went down with its commander is in none of these. The match does not count it, so it stands apart.
 * Metal is what the thing cost with all it was upgraded from, and for what is lost or destroyed only the part that was built.
 */
function count(s: Pick<Story, "info" | "units">, lines: Line[], sides: number): Tally[] {
  const all: Tally[] = Array.from({ length: sides }, () => ({ types: new Map(), sum: none() }));
  /** Adds to the type and to the sum. */
  const add = (side: number, type: DefId, f: (c: Count) => void) => { const t = all[side]; if (!t) return; let c = t.types.get(type); if (!c) t.types.set(type, (c = none())); f(c); f(t.sum); };
  for (const l of lines) switch (l.e) {
    case "finished": add(l.side, l.type, (c) => { c.finished++; c.metal.finished += metalOf(s, l.type); }); break;
    case "upgraded": add(l.side, l.type, (c) => { c.upgraded++; c.metal.upgraded += metalOf(s, l.type); }); break;
    case "calledOff": add(l.side, l.type, (c) => c.calledOff++); break;
    case "lost": case "fell": {
      const metal = l.built * (s.units.get(l.id)?.types ?? [l]).reduce((sum, t) => sum + metalOf(s, t.type), 0);
      if (l.making) add(l.side, l.making.type, (c) => c[becoming(s, l) ? "upgrading" : "inFactory"][l.e]++);
      if (l.e === "fell") { add(l.side, l.type, (c) => { c.fell++; c.metal.fell += metal; }); break; }
      const { by, blast = false } = l, key = `${blast} ${by?.type}`;
      add(l.side, l.type, (c) => { c.lost++; c.metal.lost += metal; if (l.built < 1) c.sites++; const to = c.to.get(key); if (to) to.n++; else c.to.set(key, { type: by?.type, blast, n: 1 }); });
      if (by && !blast && by.side !== l.side) add(by.side, by.type, (c) => { c.destroyed++; c.metal.destroyed += metal; });
      break;
    }
    case "economy": l.sides.forEach((e, i) => { if (all[i]) all[i].stats = e.stats; }); break;
    case "end": l.stats.forEach((e, i) => { if (all[i]) all[i].stats = e; }); break;
  }
  return all;
}

/** Ticks from one point of a graph to the next, as `History` in a match has it. */
const EVERY = 20;
/**
 * The four graphs of a match, with the numbers that `History` notes while it is played. That one stops when the match is
 * decided. This goes on to the end, where the last point is:
 * - metal: what came in over the last two seconds or a little more, as the end has all that was made.
 * - energy: as it was last written down, a second ago at most.
 * - both are 0 from the tick after a side's commander fell: nothing is left to make any, though the log goes on repeating the last number.
 * - army: what stands at the end. None, when the commander fell.
 * - destroyed: what the end says, so also a commander that fell in the last tick.
 */
function graph(s: Pick<Story, "info">, lines: Line[], sides: number): Story["graphs"] {
  const times: number[] = [], values: number[][][] = Array.from({ length: 4 }, () => Array.from({ length: sides }, () => [])), army = Array<number>(sides).fill(0), noted = [{ tick: 0, made: Array<number>(sides).fill(0) }];
  const fights = (type: DefId) => { const t = s.info.types[type] as (Partial<TypeInfo> & { range?: number }) | undefined; return !!t && t.cls !== "building" && !!(t.weapon ?? t.range) && !t.build && type !== "commander"; }; // the first recordings had the range alone, and did not say who builds
  let energy: number[] = [], over: Of<"over"> | undefined, ended = false;
  const point = (tick: number, stats: Player["stats"][]) => {
    const from = noted.findLast((n) => n.tick <= tick - EVERY) ?? noted[0]!, fallen = (i: number) => over && tick > over.tick && i !== over.winner;
    times.push(tick / 10);
    for (let i = 0; i < sides; i++) [fallen(i) ? 0 : ((stats[i]!.metalMade - from.made[i]!) * 10) / (tick - from.tick), fallen(i) ? 0 : energy[i]!, army[i]!, stats[i]!.metalKilled].forEach((v, m) => values[m]![i]!.push(v));
  };
  for (const l of lines) {
    if (l.e === "wave") { for (const u of l.units) if (fights(u.type)) army[l.side]! += metalOf(s, u.type); }
    else if ((l.e === "finished" || l.e === "lost" || l.e === "fell") && fights(l.type)) army[l.side]! += (l.e === "finished" ? 1 : -1) * metalOf(s, l.type);
    else if (l.e === "over") over = l;
    else if (l.e === "economy") {
      const stats = l.sides.map((e) => e.stats);
      energy = l.sides.map((e) => e.energyIn);
      if (l.tick % EVERY === 0) point(l.tick, stats);
      noted.push({ tick: l.tick, made: stats.map((e) => e.metalMade) });
    } else if (l.e === "end") {
      if (energy.length && times.at(-1) !== l.tick / 10) point(l.tick, l.stats); // one that was left in its first second has nothing to draw
      ended = true;
      break;
    }
  }
  return { times, values, ended };
}

/** Has it all its numbers? The recorder writes every one, but `readLog` asks only for what the other views need. */
const FIELDS = ["metal", "energy", "metalRoom", "energyRoom", "metalIn", "energyIn", "metalWanted", "energyWanted", "eff", "fromWrecks"] as const;
const kept = (e: Economy | undefined): e is Economy => !!e && FIELDS.every((k) => typeof e[k] === "number");
const shortIn = (e: Economy) => shortOf({ ...e, useM: e.metalWanted, useE: e.energyWanted });
/** Ticks from one `economy` to the next. */
const NOTED = 10;
/** The economy of each side. After its commander fell the log repeats the last numbers of a side, so they do not count. */
function means(lines: Line[], tallies: Tally[]): Story["economy"] {
  const over = lines.find((l) => l.e === "over"), end = lines.find((l) => l.e === "end"), notes = lines.filter((l) => l.e === "economy");
  const times: number[] = [], values: number[][][] = Array.from({ length: 3 }, () => tallies.map(() => []));
  const sides = tallies.map(({ stats }, i): Means => ({ noted: 0, short: [], full: 0, wrecks: 0, made: stats?.metalMade, fell: over && over.winner !== i ? over.tick : undefined }));
  const at = (l: Of<"economy">, i: number, tick = l.tick) => { const e = l.sides[i]; return kept(e) && !(tick > (sides[i]!.fell ?? Infinity)) ? e : undefined; };
  const point = (l: Of<"economy">, tick: number) => { times.push(tick / 10); sides.forEach((_, i) => { const e = at(l, i, tick); [e?.metal, e?.energy, e && e.eff * 100].forEach((v, m) => values[m]![i]!.push(v ?? NaN)); }); };
  for (const l of notes) {
    point(l, l.tick);
    sides.forEach((side, i) => {
      const e = at(l, i), out = e && shortIn(e);
      if (!e) return;
      side.noted += NOTED; side.wrecks += e.fromWrecks * (NOTED / 10);
      if (e.metal >= e.metalRoom) side.full += NOTED;
      if (!out) return;
      let s = side.short.find((v) => v.of === out);
      if (!s) side.short.push((s = { of: out, ticks: 0, first: l.tick, slowest: 1 }));
      s.ticks += NOTED; s.slowest = Math.min(s.slowest, e.eff);
    });
  }
  for (const { short } of sides) short.sort((a, b) => b.ticks - a.ticks);
  const last = notes.at(-1);
  if (end && last && last.tick < end.tick) point(last, end.tick); // as `graph` has it: what was last written down, a second ago at most
  return { sides, notes, graphs: { times, values, ended: !!end } };
}
/** Both sides at a moment. */
export function momentOf(s: Story, tick: number): Moment[] {
  const { notes, sides } = s.economy, last = notes[lastAt(notes, tick)], l = last && last.tick <= tick ? last : undefined, done = s.how !== undefined && tick >= s.length;
  return sides.map((side, i) => {
    const fell = side.fell !== undefined && tick > side.fell ? side.fell : undefined, e = l?.sides[i], now = fell === undefined && kept(e) ? e : undefined;
    return { fell, now, short: now && shortIn(now), stats: done ? s.tallies[i]!.stats : e?.stats };
  });
}

/** Throws when the lines are not those of a match, or its map has a size this game does not have. What is in them has been checked by `readLog`. */
export function tell({ lines, whole }: ReturnType<typeof readLog>): Story {
  const first = lines[0];
  if (first?.e !== "match") throw new Error("this is not the log of a match");
  const info = first, end = lines.find((l) => l.e === "end"), over = lines.find((l) => l.e === "over");
  const sides: Side[] = first.players.map((p) => ({ ...p, called: called(p), cost: null, unpriced: 0, roles: [] })), models: Model[] = [], units = new Map<number, Life>(), s = { info, size: sizeOf(first), units };
  const turns: Turn[] = [], losses: Life[] = [], open = new Map<string, Turn>(), keyOf = (of: Seat, turn?: number) => `${seatKey(of)} ${turn}`, turnOf = (of: Seat, turn: number) => open.get(keyOf(of, turn));
  /** `given`: the commands that came from an answer. Those of others can stand between them. `before`: what goes into the list in front of a row, once it is all there. */
  const given = new Map<Turn, OrderRow[]>(), before = new Map<OrderRow, OrderRow[]>();
  let orders: OrderRow[] = [];
  /** The role of whoever did it. One that the match did not begin with counts as well. */
  const roleOf = ({ side, role }: Seat) => { const { roles } = sides[side]!; if (role !== undefined && !roles.includes(role)) roles.push(role); return role; };
  const modelOf = ({ side, role }: Seat): Model => { let m = models.find((v) => v.side === side && v.role === role); if (!m) models.push((m = { side, role: roleOf({ side, role }), said: [], unheard: [], cost: null, unpriced: 0, tokens: null })); return m; };
  sides.forEach((p, side) => { if (p.who === "model" && hasLeader(p)) modelOf({ side }); for (const { role } of p.generals ?? []) modelOf({ side, role }); });
  const born = (l: Thing & { tick: number }) => { let u = units.get(l.id); if (!u) units.set(l.id, (u = { id: l.id, side: l.side, types: [{ tick: l.tick, type: l.type }] })); return u; };
  // The first recordings counted only the orders that could be read when they said which one a command came from. They also knew less of each type.
  const old = !Object.values(first.types).some((t) => t.role), after = (l: Of<"orders">, place: number) => (old ? l.orders.flatMap((o, i) => (o.got === "unreadable" ? [] : [i]))[place] : place);

  /** Sides whose recording says what became of orders in words. Of the others all is told as it was before there was such a line. */
  const worded = new Set(lines.flatMap((l) => (l.e === "words" ? [l.side] : [])));
  for (const [i, l] of lines.entries()) switch (l.e) {
    case "brief": modelOf(l).brief = l.text; break;
    case "said": {
      const m = l.role === undefined ? models.find((v) => v.side === l.to && v.role === undefined) : modelOf({ side: l.to, role: l.role }), said: Said = { tick: l.tick, text: l.text, by: l.by, n: l.n };
      m?.said.push(said); m?.unheard.push(said); // none: a person leads the side, or a script, or nobody
      break;
    }
    case "words": { const t = turnOf(l, l.turn); if (t) t.words = l; break; }
    case "settled": { const m = models.find((v) => v.side === l.side && v.role === l.role), said = orderedBy(m, l.n); if (said) said.over ??= { tick: l.tick, how: l.how, ...(worded.has(l.side) && m!.unheard.includes(said) && { unread: true as const }) }; break; }
    case "report": {
      const t: Turn = { side: l.side, role: l.role, turn: l.turn, tick: l.tick, report: l.text, state: "none", asked: [], heard: modelOf(l).unheard.splice(0) };
      turns.push(t); open.set(keyOf(l, l.turn), t);
      // the browser says it before the report, and otherwise it comes with the answer
      const c = lines[i - 1]; if (c?.e === "conversation" && c.side === l.side && c.role === l.role && c.turn === l.turn) t.fresh = c.why;
      break;
    }
    case "conversation": { const t = turnOf(l, l.turn); if (t) t.fresh = l.why; break; }
    case "answer": case "failed": {
      let t = l.turn === undefined ? undefined : turnOf(l, l.turn);
      if (!t) turns.push((t = { side: l.side, role: l.role, turn: l.turn, tick: l.tick, state: "none", asked: [], heard: [] }));
      const { text, ms, inTokens, outTokens, costUsd } = l, m = modelOf(l);
      Object.assign(t, { state: l.e === "answer" ? "answered" : "failed", back: l.tick, text, ms, inTokens, outTokens, costUsd }, l.e === "failed" && { why: l.why });
      if (l.e === "failed" && text === undefined && inTokens == null && costUsd == null && ms == null) break; // it never came to the model, or the match was closed while it was thinking, which is not counted. One with a time was asked, and may have cost something also when nothing came back
      for (const sum of [m, sides[l.side]!]) if (typeof costUsd === "number") sum.cost = (sum.cost ?? 0) + costUsd; else sum.unpriced++;
      const n = (m.tokens ??= { in: 0, out: 0, more: false });
      n.in += inTokens ?? 0; n.out += outTokens ?? 0; n.more ||= inTokens == null || outTokens == null;
      break;
    }
    case "unused": { const t = turnOf(l, l.turn); if (t) t.unused = l.why; break; }
    case "command": {
      const { from } = l, role = roleOf({ side: l.side, role: from?.role }), answer = from && "turn" in from ? from : undefined;
      const turn = answer && turnOf({ side: l.side, role }, answer.turn), row: OrderRow = { line: i, tick: l.tick, side: l.side, who: role === undefined ? sides[l.side]!.who : "model", ...ruling(l, s), ...reading(s, l.cmd), cmd: l.cmd, turn, place: answer?.order, role, rule: from && "rule" in from ? from.rule : undefined };
      orders.push(row);
      if (turn) { const own = given.get(turn); if (own) own.push(row); else given.set(turn, [row]); }
      break;
    }
    case "orders": {
      const t = turnOf(l, l.turn);
      if (!t) break;
      t.done = l.tick;
      const own = given.get(t) ?? [];
      for (const r of own) r.place = after(l, r.place!);
      l.orders.forEach((f, place) => {
        const rows = own.filter((r) => r.place === place), text = wrote(f), why = f.why ?? (f.got === "too many" ? "there are more orders in the answer than the game takes" : undefined);
        t.asked.push({ text, got: f.got, why, rows });
        for (const r of rows) Object.assign(r, { got: f.got, why });
        if (rows.length) return;
        // one that became no command still belongs among all orders: before the next of the answer that did, or last
        const row: OrderRow = { line: i, tick: l.tick, side: l.side, who: "model", got: f.got, why, units: [], what: text, where: "", types: [], turn: t, place, role: l.role }, next = own.find((r) => (r.place ?? Infinity) > place), list = next ? before.get(next) : orders;
        if (list) list.push(row); else before.set(next!, [row]);
      });
      break;
    }
    case "started": Object.assign(born(l), { started: l.tick, first: l.built >= 1 }); break;
    case "wave": for (const u of l.units) born({ ...u, side: l.side, tick: l.tick }).came = { tick: l.tick, wave: l.n }; break;
    case "finished": Object.assign(born(l), { finished: l.tick, factory: l.factory }); break;
    case "upgraded": born(l).types.push({ tick: l.tick, type: l.type }); break;
    case "lost": case "fell": {
      const u = born(l);
      u.gone = { tick: l.tick, how: l.e, x: l.x, z: l.z, built: l.built, ...(l.e === "lost" && { by: l.by, blast: l.blast }) };
      if (l.e === "lost") losses.push(u);
      break;
    }
  }
  orders = orders.flatMap((r) => [...(before.get(r) ?? []), r]);
  for (const r of orders) {
    if (r.got !== "part") r.took = undefined;
    r.types = [...new Set([...r.types, ...(r.target === undefined ? r.units : [...r.units, r.target]).flatMap((id) => { const u = units.get(id); return u ? [typeAt(u, r.tick)] : []; })])]; // now all units are known
  }
  models.sort((a, b) => a.side - b.side);
  const tallies = count(s, lines, sides.length);
  return {
    info, size: s.size, lines, whole, sides, models, units, turns, orders, losses, length: end?.tick ?? lines.reduce((m, l) => Math.max(m, l.tick), 0), how: end?.how, winner: end?.winner ?? over?.winner, ...(info.waves && { land: info.waves.land, waves: lines.reduce((n, l) => (l.e === "wave" ? l.n : n), 0) }),
    tallies, graphs: graph(s, lines, sides.length), economy: means(lines, tallies),
  };
}
/** The views of the page. */
export type Tab = "Turns" | "Orders" | "Units" | "Economy";
/** One loss or one refused order in the line of time. Each side has a lane for either. */
export type Mark = { tick: number; lane: number; text: string } & ({ loss: Life; order?: undefined } | { order: OrderRow; loss?: undefined });
export const marksOf = (s: Story): Mark[] => [
  ...s.losses.map((loss) => ({ tick: loss.gone!.tick, lane: loss.side * 2, loss, text: `${unitName(s, loss.id, loss.gone!.tick)} of ${HOUSE[loss.side]} was lost to ${lostTo(s, loss.gone!, loss.side)}` })),
  ...s.orders.filter((r) => kindOf(r) === "refused").map((order) => ({ tick: order.tick, lane: order.side * 2 + 1, order, text: `${order.role === undefined ? HOUSE[order.side] : order.rule === undefined ? `${generalName(s, order.side, order.role)} of ${HOUSE[order.side]}` : `The game, for ${generalName(s, order.side, order.role)} of ${HOUSE[order.side]},`} was refused “${orderText(s, order)}”: ${order.why ?? ""}` })),
];
/** The view a click on a mark leads to. It is the one that is open if that can show the thing itself, and else the one where the thing always is. */
export const leadsTo = ({ loss, order }: Mark, open: Tab): Tab => (loss ? "Units" : open === "Turns" && order.turn?.asked[order.place!] ? "Turns" : "Orders");

type Named = Pick<Contestant, "name" | "who" | "level" | "model" | "generals">;
/** Is there a person or a model that leads the side? Not when it is generals with nobody over them. */
export const hasLeader = (p: Pick<Contestant, "who" | "model" | "generals">): boolean => p.who !== "model" || p.model !== undefined || !p.generals?.length;
/** A person, a script or a model without its generals. The script names itself in short. Generals that nobody leads have only the name of their side. */
const alone = (p: Named): string => (p.who === "script" ? `Script AI (${p.level ?? p.name})` : p.who === "model" && hasLeader(p) ? modelName(p.model ?? p.name) : p.name);
/** What a player is called on the page: "You", or "You with generals". */
export const called = (p: Named): string => alone(p) + (p.generals?.length && hasLeader(p) ? " with generals" : "");

type Sides = Pick<Story, "sides">;
const generalOf = (s: Sides, side: number, role: string) => s.sides[side]?.generals?.find((g) => g.role === role);
/** "Njord", or the role itself when the match does not say who has it. */
export const generalName = (s: Sides, side: number, role: string): string => generalOf(s, side, role)?.name ?? role.slice(0, 30);
/** "Njord", or "You" for whoever leads the side. */
export const memberName = (s: Sides, { side, role }: Seat): string => (role === undefined ? alone(s.sides[side]!) : generalName(s, side, role));
/** Which model it is: "claude-haiku-5-5". */
export const modelIn = (s: Sides, { side, role }: Seat): Pick<Contestant, "model" | "effort"> | undefined => (role === undefined ? s.sides[side] : generalOf(s, side, role));
/** "Fjord (Haiku 5.5)", as the same model can play both sides, or "Njord, Fjord (Haiku 5.5)". */
export function seatName(s: Sides, of: Seat): string {
  if (of.role === undefined) return `${HOUSE[of.side]} (${memberName(s, of)})`;
  const model = modelIn(s, of)?.model;
  return `${memberName(s, of)}, ${HOUSE[of.side]}${model === undefined ? "" : ` (${modelName(model)})`}`;
}
/** Has it anybody over it, or generals under it? Then it speaks with more than the other side. */
export const inStaff = (s: Sides, { side, role }: Seat): boolean => role !== undefined || !!s.sides[side]!.roles.length;
/** The order in words that has this number. */
export const orderedBy = (m: Model | undefined, n: number): Said | undefined => m?.said.findLast((v) => v.by === LEAD && v.n === n);

const answerIn = (text: string) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
/** The orders in an answer that was not used, as the model wrote them. None: they cannot be read. `parseReply` checks them for a match, but it would make the page a third larger. */
export function ordersIn(text = ""): string[] | undefined {
  try {
    const { orders } = answerIn(text);
    return orders == null ? [] : !Array.isArray(orders) ? undefined : orders.map((order: unknown) => {
      const o = Object.fromEntries(Object.entries(order ?? {}).flatMap(([k, v]) => (v === null ? [] : [[k, Array.isArray(v) ? v.join(",") : v]]))), plain = typeof order === "object" && typeof o.do === "string" && Object.values(o).every((v) => typeof v !== "object");
      return wrote(plain ? { order: o as LlmOrder, got: "taken" } : { order, got: "unreadable", why: "" });
    });
  } catch { return undefined; }
}
/** What an answer says besides its orders, as far as it can be read. */
export function saidIn(text = ""): { plan?: string; notes?: string; say?: string; /** what it asks of others. No `to`: it does not say whom */ ask?: { to?: string; text: string }[]; /** the orders in words that a top general gives */ tell?: { to?: string; text: string; unread?: boolean }[]; /** the numbers of those that it calls off, and whose they are, or whatever it wrote in place of one */ callOff?: ({ to: string; n: number } | string)[]; /** the numbers of the orders that it says are over, or whatever it wrote in place of one */ done?: (number | string)[] } {
  try {
    const o = answerIn(text), read = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : typeof v === "string" ? v : JSON.stringify(v)), get = (k: string) => read(o[k]);
    const all = (k: string) => { const v = o[k] ?? [], items = (Array.isArray(v) ? v : [v]).filter((i) => read(i) !== undefined); return items.length ? items as unknown[] : undefined; };
    const inWords = (k: string, unread?: true) => all(k)?.flatMap((i) => { const lost: unknown[] = [], got = requests(i, lost); return [...got.map((a) => ({ to: a.to || undefined, text: a.text })), ...lost.map((l) => { const { to, text } = Object(l) as Record<string, unknown>; return { to: read(to), text: read(text) ?? read(l)!, unread }; })]; });
    const callOff = all("callOff")?.flatMap((i): ({ to: string; n: number } | string)[] => { const lost: unknown[] = [], got = callings(i, lost); return [...got, ...lost.map((l) => read(l)!)]; });
    return { plan: get("plan"), notes: get("notes"), say: get("say"), ask: inWords("ask"), tell: inWords("tell", true), callOff, done: all("done")?.flatMap((i): (number | string)[] => { const got = numbers(i); return got.length ? got : [typeof i === "number" ? i : read(i)!]; }) };
  } catch { return {}; }
}

/** Why an order in words that is over never got to its general. */
const UNREAD = new Map([["late", "it had its last turn before this came"], ["calledOff", "this was called off before its next report"], ["pushedOut", "newer orders pushed this out before its next report"]]);
/** What a top general told and called off in a turn, and with each, when somebody did not get it, `lost`: who and why. `got`: how many orders a report brought to somebody, `none`: how many reached nobody, and `waiting`: how many may still do. A recording that does not say which has all as they were written. */
export function inWords(s: Story, t: Turn) {
  const { tell = [], callOff = [] } = saidIn(t.text), { words } = t;
  if (!words) return { tell: tell.map((a) => ({ ...a, lost: undefined })), callOff: callOff.map((c) => ({ c, lost: undefined })), got: tell.length + callOff.length, none: 0, waiting: 0 };
  /** The orders that could be read have their place there, in the same order. */
  const next = (all: Reached[]) => { let i = 0; return (unread?: boolean): Reached => (unread ? undefined : all[i++]) ?? { got: [], lost: ["it cannot be read"] }; }, told = next(words.tell), off = next(words.callOff);
  const say = ({ got, lost }: Reached, nobody: string) => { const whys = lost.filter(Boolean); return got.length && !whys.length ? undefined : `${got.length ? "Not everybody got it" : nobody}. ${whys.map((l) => l[0]!.toUpperCase() + l.slice(1)).join(". ")}`.trim(); };
  /** What each general was told in this turn, in the order of the answer. */
  const each = new Map(words.tell.flatMap((r) => r.got).map((role) => { const m = s.models.find((v) => v.side === t.side && v.role === role); return [role, { said: m?.said.filter((v) => v.by === LEAD && v.tick === t.done) ?? [], unheard: m?.unheard ?? [] }]; }));
  let got = 0, waiting = 0;
  const orders = tell.map((a) => {
    const r = told(a.unread), had: string[] = [], lost = [...r.lost];
    let waits = false;
    for (const role of r.got) {
      const { said, unheard } = each.get(role)!, v = said.shift();
      if (!v || !(v.over ? v.over.unread : unheard.includes(v))) { had.push(role); continue; }
      waits ||= !v.over && !s.how;
      lost.push(`${generalName(s, t.side, role)}: ${v.over ? UNREAD.get(v.over.how) ?? "this was over before its next report" : s.how ? "the match ended before its next report" : "it had not read it yet, as far as the recording goes"}`);
    }
    if (had.length) got++; else if (waits) waiting++;
    return { ...a, lost: say({ got: had, lost }, "Nobody got it") };
  });
  return { tell: orders, callOff: callOff.map((c) => ({ c, lost: say(off(typeof c === "string"), "Nothing was called off") })), got, none: orders.length - got - waiting, waiting };
}

/** Did the game keep back what a general said in this turn to whoever leads it? It writes down what it shows, tidied up and cut. */
export const keptBack = (s: Story, t: Turn, say?: string): boolean => !!say && t.role !== undefined && t.done !== undefined && hasLeader(s.sides[t.side]!) && !s.lines.some((l) => l.e === "said" && l.tick === t.done && l.to === t.side && l.role === undefined && l.by === t.role && say.replaceAll("_", " ").trim().startsWith(l.text));

/** What tells a turn or an order from the others, also in a log that was read again when there was more of it. */
export const turnKey = (t: Pick<Turn, "side" | "role" | "turn" | "tick">): string => `${seatKey(t)} ${t.turn} ${t.tick}`;
export const orderKey = (r: OrderRow): string => (r.cmd ? `${r.line}` : `${r.line} ${r.place}`);

/** One side, or with `role` one of its generals, or null for whoever leads it. */
export interface Whose { side?: number; role?: string | null }
export const ofWhom = ({ side, role }: Whose, r: Seat) => (side === undefined || r.side === side) && (role === undefined || r.role === (role ?? undefined));
/** What to look for in the orders. `unit`: an id, or part of the name of a type. */
export interface Filter extends Whose { unit?: string; kind?: "taken" | "refused"; turn?: Turn; place?: number }
export function filterOrders(s: Story, { side, role, unit = "", kind, turn, place }: Filter): OrderRow[] {
  const text = unit.trim().toLowerCase(), id = /^#?(\d+)$/.exec(text)?.[1], types = new Set(Object.keys(s.info.types).filter((t) => t.includes(text) || typeName(s, t).toLowerCase().includes(text)));
  const fits = (r: OrderRow) => (id ? r.units.includes(+id) || r.target === +id || (!r.cmd && new RegExp(`(^|[^\\w])#?${id}\\b`).test(r.what)) : r.types.some((t) => types.has(t)) || (!r.cmd && [text, ...types].some((t) => r.what.toLowerCase().includes(t))));
  return s.orders.filter((r) => ofWhom({ side, role }, r) && (!kind || (kind === "taken") === (r.got === "taken")) && (!turn || (r.turn === turn && (place === undefined || r.place === place))) && (!text || fits(r)));
}
/** What to look for in the turns. */
export interface TurnFilter extends Whose { /** "told": something had been said to the model */ state?: "answered" | "failed" | "refused" | "told" }
export const hasRefused = (t: Turn): boolean => t.asked.some((a) => a.got !== "taken");
export const filterTurns = (s: Story, { side, role, state }: TurnFilter): Turn[] => s.turns.filter((t) => ofWhom({ side, role }, t) && (!state || (state === "refused" ? hasRefused(t) : state === "told" ? !!t.heard.length : t.state === state)));
/** The place of the last one at or before a time, or of the first one. The list is in order of time. */
export function lastAt(list: { tick: number }[], tick: number): number {
  let a = 0, b = list.length;
  while (a < b) { const m = (a + b) >> 1; if (list[m]!.tick <= tick) a = m + 1; else b = m; }
  return Math.max(0, a - 1);
}

/** One thing that happened to a unit. `unit`: the other one in it. `row`: the order. */
export interface Event { tick: number; text: string; unit?: number; row?: OrderRow; bad?: boolean }
/** All that is known of one unit, from first to last. */
export function lifeOf(s: Story, id: number): Event[] {
  const out: (Event & { at: number })[] = [], u = s.units.get(id), part = (v: number) => `${Math.floor(v * 100)}%`;
  s.lines.forEach((l, at) => {
    const put = (text: string, more: Partial<Event> = {}) => out.push({ at, tick: l.tick, text, ...more }), where = "x" in l && "z" in l ? ` in ${sectorOf(l.x, l.z, s.size)}` : "", name = "type" in l ? typeName(s, l.type) : "";
    if (l.e === "started" && l.id === id) put(l.built >= 1 ? `Was there from the start${where}` : `Building began${where}`);
    else if (l.e === "wave") { const v = l.units.find((q) => q.id === id); if (v) put(`Came with wave ${l.n} in ${sectorOf(v.x, v.z, s.size)}`); }
    else if (l.e === "finished" && l.id === id) put(l.factory === undefined ? "Finished" : `Left ${unitName(s, l.factory, l.tick)}${where}`, { unit: l.factory });
    else if (l.e === "finished" && l.factory === id) put(`Made ${name} #${l.id}`, { unit: l.id });
    else if (l.e === "making" && l.factory === id) put(s.info.types[l.type]?.from ? `Began to become ${name}` : `Began to make ${name}`);
    else if (l.e === "calledOff" && l.factory === id) put(`${name} was called off at ${part(l.built)}${l.metal || l.energy ? `, and ${Math.round(l.metal)} metal and ${Math.round(l.energy)} energy came back` : ""}`);
    else if (l.e === "upgraded" && l.id === id) put(`Became ${name}`);
    else if (l.e === "saw" && l.id === id) put(`Seen by ${HOUSE[l.by]}${where}`);
    else if (l.e === "lost" && l.by?.id === id) put(`${l.blast ? "Its blast took" : "Destroyed"} ${name} #${l.id}${where}`, { unit: l.id });
    if ((l.e === "lost" || l.e === "fell") && l.id === id) put(`${l.e === "fell" ? "Fell with its commander" : `Lost to ${lostTo(s, { ...l, how: "lost" }, u?.side)}`}${where}${l.built < 1 ? `, ${part(l.built)} built` : ""}${!l.making ? "" : becoming(s, l) ? `, ${part(l.making.built)} through the upgrade to ${typeName(s, l.making.type)}` : `, with ${typeName(s, l.making.type)} ${part(l.making.built)} made`}`, { unit: l.e === "lost" ? l.by?.id : undefined, bad: true });
  });
  for (const r of s.orders) if (r.cmd && r.units.includes(id)) out.push({ at: r.line, tick: r.tick, text: orderText(s, r), row: r });
  return out.sort((a, b) => a.tick - b.tick || a.at - b.at); // within a tick as the log has it: an order is given after the step, so it stands after what happened in that
}
/** "the blast of Jarl #1", "Huskarl #45 of Ember" */
export function lostTo(s: Story, { by, blast }: Pick<NonNullable<Life["gone"]>, "by" | "blast" | "how">, own?: number): string {
  if (!by) return "something unknown";
  const name = `${typeName(s, by.type)} #${by.id}`;
  return blast ? `the blast of ${name}` : by.side === own ? name : `${name} of ${HOUSE[by.side]}`;
}
/** "Attack towards K7", "Build Extractor in K7", "Guard Jarl #1, after the rest" */
export const orderText = (s: Story, r: OrderRow): string => [r.what, r.where && (/ (to|towards)$/.test(r.what) ? r.where : `in ${r.where}`), r.target !== undefined && unitName(s, r.target, r.tick)].filter(Boolean).join(" ") + (r.queued ? ", after the rest" : "");
