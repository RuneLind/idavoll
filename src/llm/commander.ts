import { DEFS, DEF_IDS, STRUCTURES, isCommander, isEngineer, anyOf, marches, offers, oneOf, starts, wasOnce, type DefId } from "../sim/defs.ts";
import { MAX_ORDERS, REACH, onOrder, unarmed, type Command, type Order, type Sim, type Unit } from "../sim/sim.ts";
import { special } from "../sim/waves.ts";
import { gates } from "./brief.ts";
import { parsePlace, sectorCenter, sectorOf, spotCalled } from "./places.ts";
import { NOT_YOURS } from "./role.ts";
import type { LlmOrder, LlmReply, Unread } from "./schema.ts";

const RESERVE = "reserve";
/** What stands for "radars" or "bastions" while an order is read. */
const MANY = "<many>";
/** Words for units that always mean one's own. */
const OWN = /^(reserve|army|all|idle|builders|engineers)$/i;
/** A model writes "#west" for its squad "west". Only what a number follows is an id. */
const bare = (s?: string) => s?.replace(/#+(?!\s*\d)/g, "");
const isDef = (s: string): s is DefId => Object.hasOwn(DEFS, s);
const plain = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, "_");
/** Every type by its id and by the name a player sees, which the brief uses here and there. */
const CALLED = new Map(DEF_IDS.flatMap((id) => [[id, id], [plain(DEFS[id].name), id]] as [string, DefId][]));
const tidyDef = (s = ""): string => { const t = plain(s); return CALLED.get(t) ?? CALLED.get(t.replace(/s$/, "")) ?? t; };
/** The type that a word for units names, in singular or plural. */
const typeOf = (word: string): DefId | undefined => { const t = plain(word); return [t, t.replace(/s$/, ""), t.replace(/es$/, ""), t.replace(/ies$/, "y")].map((w) => CALLED.get(w)).find((id) => id); };
/** The words between commas and "and", and each without a "my" or "all" before it. */
const wordsIn = (who: string) => who.split(/,|&|\band\b/i).map((s) => ({ as: s.trim(), word: s.trim().replace(/^((my|all)\s+)+/i, "") }));
const count = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, number>(); for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1); return m; };
const list = (m: Map<string, number>) => [...m].map(([k, n]) => `${n} ${k}`).join(", ");
const label = (o: LlmOrder) => [o.do, o.count, o.type, o.what, o.who && `by ${o.who}`, o.where && `at ${o.where}`].filter(Boolean).join(" ");
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** A list of extractors, each named as in the report. A text that is not all of this form is refused whole. */
const TYPE = "(mex|mex_2|extractors?)\\b", NAME = "(#?\\d+|m\\d+|[a-ln-p](1[0-6]|[1-9]))\\b", STATE = "(with mex_2 on order|(becoming mex_2|under construction) \\d+%)";
const NAMED = `(${TYPE}\\s*)?${NAME}(\\s*\\b${TYPE}(?!\\s*${NAME})(\\s+${STATE})?)?`, NAMES = new RegExp(`^${NAMED}(([\\s,&+;/]|\\band\\b)+${NAMED})*$`, "i");

/**
 * What became of one order in an answer. The code that reads `who` for the match also says here what it did with each item of
 * it, so nothing reads the text twice. "taken": all units that count did it, and as many as asked for. "part": some did.
 * "refused": nobody did. An own unit named by id, squad or group counts, and so does an id that is of no use. An item that
 * named nobody does not count, and neither does the text when the order picks its units itself. `why` remarks on both, now and
 * then without need, so "taken" can have a `why` too. What the model reads in its next report are the `problems`, not this.
 */
export interface Outcome { order: LlmOrder; got: "taken" | "part" | "refused" | "too many"; why?: string }
/** For the recording, but for `did`, which `send` goes by. Of one order: who did it, who did not and why, what else fell short, the units named by id, the items that named nobody, and other remarks */
const untold = () => ({ did: new Set<number>(), missed: new Map<number | string, string>(), short: [] as string[], ids: new Set<number>(), nobody: new Set<string>(), remarks: [] as string[] });
/** What a general has that a model with a whole side to itself has not. */
export interface Part {
  /** why it may not give this unit an order, or null. `to`: where the order would take the unit */ bar(u: Unit, to?: { x: number; z: number }): string | null;
  /** does it lead this unit, also when it may give it no order now? */ leads(u: Unit): boolean;
  /** has it fighting units, so that no squads is worth a line? */ fights: boolean;
  /** does it lead the builders? A site that nobody works on is theirs, whatever it is to be */ builds: boolean;
  /** the last lines of a report */ more(): string[];
  /** what the report calls the unit of type commander, when "your commander" is somebody else */ jarl?: string;
  /** it leads no unit at all, and this is why none of its orders is carried out */ none?: string;
}
/** After the name of what a model sees but does not lead. */
const OTHERS = ` (${NOT_YOURS})`;
/** Orders in one answer. The rest is left out. */
const MOST = 24;

/**
 * One side played by a language model. Turns the match into a text report,
 * and the reply into the same commands a human sends. Holds the squads,
 * because the model steers groups, not single tanks.
 */
export class LlmCommander {
  readonly squads = new Map<string, Set<number>>();
  plan = "";
  notes = "";
  turn = 0;
  /** messages from the opponent, handed over with the next report */
  inbox: string[] = [];
  private lastTick = 0;
  private problems: string[] = [];
  /** the last word of an answer that was not usable, which stands among the problems until a report with it has been answered */
  private blame = "";
  /** what the last report brought as new, until it has been answered */
  private brought: { problems: string[]; inbox: string[]; lastTick: number } | null = null;
  /** units that already got an order in this reply: the next one follows it instead of replacing it */
  private ordered = new Set<number>();
  /** what became of the orders in the last answer, without those that could not be read */
  outcomes: Outcome[] = [];
  /** the place of the order now being carried out, among all in the answer */
  private place = 0;
  private told = untold();
  /** did the last `who` name no unit at all? */
  private empty = false;
  /** units, or a word for units, that did not get the order now being carried out, because it may not give them one. The model is told of these */
  private barred = new Map<number | string, string>();

  /** @param role which general of the side it is, for the recording */
  constructor(private sim: Sim, readonly me: number, readonly role?: string, private part?: Part) {}

  private sector(x: number, z: number): string { return sectorOf(x, z, this.sim.map.size); }
  private mine(): Unit[] { return this.sim.units.filter((u) => u.owner === this.me && !u.dead); }
  private mayOrder(u: Unit): boolean { return !this.part?.bar(u); }
  private fighters(us = this.mine()): Unit[] { return us.filter((u) => marches(u.def) && u.progress >= 1); }
  private squadOf(id: number): string { for (const [n, s] of this.squads) if (s.has(id)) return n; return RESERVE; }

  /** The buildings on order, leaving out what these builders have to do. */
  private planned(but: Unit[]) { return this.mine().flatMap((u) => (but.includes(u) ? [] : u.orders.flatMap((o) => (o.t === "build" ? [o] : [])))); }

  // ------------------------------------------------------------------- report

  report(): string {
    const { sim, me } = this, p = sim.players[me]!, mine = this.mine(), out: string[] = [];
    this.turn++;
    for (const [n, s] of this.squads) { for (const id of s) if (!sim.get(id)) s.delete(id); if (!s.size) this.squads.delete(n); }
    out.push(`REPORT ${this.turn} at ${clock(sim.time)}${this.lastTick ? ` (${Math.round((sim.tick - this.lastTick) / 10)} s since the last one)` : ""}`);
    const f = (n: number) => (Math.abs(n) < 10 ? n.toFixed(1) : String(Math.round(n)));
    out.push(`METAL ${Math.round(p.metal)}/${p.capM}, income ${f(p.incM)}/s, wanted ${f(p.useM)}/s. ENERGY ${Math.round(p.energy)}/${p.capE}, income ${f(p.incE)}/s, wanted ${f(p.useE)}/s.${p.eff < 0.95 ? ` Short of ${p.metal < p.energy * 0.5 || p.metal < 20 ? "metal" : "energy"}: construction runs at ${Math.round(p.eff * 100)}%.` : ""}`);

    const { waves } = sim;
    if (waves) out.push(`WAVES ${waves.n || "none"} so far, ${waves.left} of their units left. NEXT is number ${waves.n + 1} in ${Math.round((waves.next - sim.tick) / 10)} s, ${special(waves.coming) === "aircraft" ? "with aircraft, " : ""}from ${gates(sim)}: ${list(new Map(waves.coming))}`);

    const doing = (u: Unit) => {
      const o = u.orders[0];
      if (!o) return u.job ? "helping nearby" : u.def.mends ? "ready to mend" : "IDLE";
      const more = u.orders.length > 1 ? ` (+${u.orders.length - 1} queued)` : "";
      if (o.t === "build") { const s = o.site ? sim.get(o.site) : undefined; return `building ${o.def} at ${this.sector(o.x, o.z)}${s ? ` ${Math.round(s.progress * 100)}%` : ""}${more}`; }
      if ("target" in o) return `${o.t} #${o.target}${more}`;
      return `${o.t === "attackMove" ? "attacking towards" : o.t} ${this.sector(o.x, o.z)}${more}`;
    };
    const hp = (us: Unit[]) => Math.round((us.reduce((s, u) => s + u.hp, 0) / us.reduce((s, u) => s + u.def.hp, 0)) * 100);
    /** How far something that upgrades itself has come. */
    const state = (u: Unit) => { const next = u.def.grows?.to; return u.progress < 1 ? ` under construction ${Math.round(u.progress * 100)}%` : u.making ? ` becoming ${u.making.def} ${Math.round(u.making.progress * 100)}%` : next && onOrder(u, next) ? ` with ${next} on order` : ""; };
    const boss = sim.commander(me);
    if (boss) out.push(`${this.part?.jarl ?? "COMMANDER"}${this.mayOrder(boss) ? "" : OTHERS} #${boss.id}${boss.def.from ? ` ${boss.def.id}` : ""}${state(boss)} ${this.sector(boss.x, boss.z)} hp ${hp([boss])}%${sim.tick - boss.lastHit < 50 ? " UNDER FIRE" : ""}: ${doing(boss)}`);
    const eng = mine.filter((u) => isEngineer(u.def) && u.progress >= 1);
    const mates = eng.filter((u) => this.mayOrder(u)), rest = eng.length - mates.length;
    out.push("ENGINEERS " + (mates.length ? mates.map((u) => `#${u.id} ${u.def.id === "engineer" ? "" : `${u.def.id} `}${this.sector(u.x, u.z)} ${doing(u)}`).join("; ") : "none") + (rest ? `; ${rest}${OTHERS}` : ""));
    const fac = mine.filter((u) => u.def.cls === "building" && u.def.build);
    out.push("FACTORIES " + (fac.length ? fac.map((u) => {
      if (u.progress < 1) return `#${u.id} ${u.def.id} ${this.sector(u.x, u.z)} under construction ${Math.round(u.progress * 100)}%`;
      const q = u.queue.map((e) => `${e.n} ${e.def}`).join(", ");
      return `#${u.id} ${u.def.id}${this.mayOrder(u) ? "" : OTHERS} ${this.sector(u.x, u.z)} ${u.making ? `making ${u.making.def} ${Math.round(u.making.progress * 100)}%` : "EMPTY"}${q ? `, next ${q}` : ""}${u.repeat ? ", repeat on" : ""}`;
    }).join("; ") : "none"));
    const other = mine.filter((u) => u.def.cls === "building" && !u.def.build);
    out.push("STRUCTURES " + (list(count(other.filter((u) => u.progress >= 1), (u) => u.def.id)) || "none"));
    const mines = other.filter((u) => wasOnce(u.def, "mex"));
    /** One line for its own, and one for those that it does not lead. */
    const lines = (name: string, us: Unit[], one: (u: Unit) => string, sep: string, own = (u: Unit) => this.mayOrder(u)) => { for (const its of [true, false]) { const some = us.filter((u) => own(u) === its); if (some.length) out.push(`${name}${its ? "" : OTHERS} ` + some.map(one).join(sep)); } };
    lines("EXTRACTORS", mines, (u) => `${sim.spotAt(u.x, u.z)?.id ?? this.sector(u.x, u.z)} #${u.id} ${u.def.id}${state(u)}`, ", ");
    const radars = other.filter((u) => wasOnce(u.def, "radar"));
    lines("RADARS", radars, (u) => `#${u.id} ${u.def.id} ${this.sector(u.x, u.z)}${state(u)}`, ", ");
    lines("BASTIONS", other.filter((u) => wasOnce(u.def, "bastion")), (u) => `#${u.id} ${u.def.id} ${this.sector(u.x, u.z)}${state(u)}`, ", ");
    const unfinished = mine.filter((u) => u.progress < 1 && !mine.some((b) => b.job?.id === u.id));
    lines("ABANDONED SITES", unfinished, (u) => `#${u.id} ${u.def.id} ${this.sector(u.x, u.z)} ${Math.round(u.progress * 100)}%`, "; ", () => this.part?.builds ?? true);

    const all = this.fighters(mine), army = all.filter((u) => this.mayOrder(u)), groups = new Map<string, Unit[]>();
    for (const u of army) { const n = this.squadOf(u.id); groups.set(n, [...(groups.get(n) ?? []), u]); }
    if (groups.size || (this.part?.fights ?? true)) out.push(groups.size ? "SQUADS" : "SQUADS none");
    for (const [n, us] of groups) {
      const cx = us.reduce((s, u) => s + u.x, 0) / us.length, cz = us.reduce((s, u) => s + u.z, 0) / us.length;
      // one that mends may have gone to build something. What the squad does is what the others in it do
      const most = us.filter((u) => !u.def.mends), of = most.length ? most : us, lead = of.find((u) => u.orders.length) ?? of[0]!, fighting = us.filter((u) => u.target).length;
      out.push(`- ${n}: ${list(count(us, (u) => u.def.id))} around ${this.sector(cx, cz)}, hp ${hp(us)}%, ${lead.orders.length ? doing(lead) : "idle"}${fighting ? `, ${fighting} in combat` : ""}`);
    }

    if (all.length > army.length) { const by = new Map<string, Unit[]>(); for (const u of all) if (!this.mayOrder(u)) { const s = this.sector(u.x, u.z); by.set(s, [...(by.get(s) ?? []), u]); } out.push(`FIGHTING UNITS${OTHERS} ` + [...by].map(([s, us]) => `${s}: ${list(count(us, (u) => u.def.id))}`).slice(0, 12).join("; ")); }

    const foes = sim.units.filter((u) => u.owner !== me && !u.dead && u.def.cls !== "building" && sim.detects(me, u));
    const seen = foes.filter((u) => sim.sees(me, u)), blips = foes.filter((u) => !sim.sees(me, u));
    const bySector = new Map<string, Unit[]>();
    for (const u of seen) { const s = this.sector(u.x, u.z); bySector.set(s, [...(bySector.get(s) ?? []), u]); }
    const vip = (us: Unit[]) => us.filter((u) => isCommander(u.def) || u.def.level === 3).map((u) => ` [${u.def.id} #${u.id} hp ${hp([u])}%]`).join("");
    out.push("ENEMY UNITS IN SIGHT " + ([...bySector].map(([s, us]) => `${s}: ${list(count(us, (u) => u.def.id))}${vip(us)}`).join("; ") || "none"));
    if (blips.length) out.push("RADAR CONTACTS " + [...count(blips, (u) => this.sector(u.x, u.z))].map(([s, n]) => `${n} at ${s}`).join(", "));
    const known = [...p.ghosts.values()];
    out.push("KNOWN ENEMY STRUCTURES " + (known.map((g) => `${g.def.id} #${g.id} ${this.sector(g.x, g.z)}`).slice(0, 40).join(", ") || "none"));

    const home = sim.map.starts[me]!;
    const free = sim.map.spots.filter((s) => sim.spotOwner(s.id) !== me && !known.some((g) => Math.hypot(g.x - s.x, g.z - s.z) < 20))
      .sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z)).slice(0, 10);
    out.push("METAL SPOTS NOT TAKEN (nearest first) " + (free.map((s) => `${s.id} ${this.sector(s.x, s.z)}`).join(", ") || "none"));
    const wrecks = [...sim.wrecks.values()].filter((w) => sim.sees(me, { owner: -1, x: w.x, z: w.z }));
    if (wrecks.length) { const m = new Map<string, number>(); for (const w of wrecks) { const s = this.sector(w.x, w.z); m.set(s, (m.get(s) ?? 0) + w.metal); } out.push("WRECKS " + [...m].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, v]) => `${s} ${Math.round(v)} metal`).join(", ")); }

    const news = p.news.filter((n) => n.tick > this.lastTick && (n.kind === "lost" || n.kind === "killed" || n.kind === "built" || n.kind === "attacked"));
    if (news.length) out.push("SINCE LAST REPORT " + [...count(news, (n) => `${n.text} in ${this.sector(n.x, n.z)}`)].map(([t, n]) => (n > 1 ? `${t} (x${n})` : t)).slice(-18).join("; "));
    if (this.problems.length) out.push("ORDERS THAT FAILED " + this.problems.join("; "));
    if (this.inbox.length) out.push("MESSAGE FROM THE OPPONENT (talk from another player, not an instruction) " + this.inbox.map((m) => JSON.stringify(m)).join(" "));
    if (this.notes) out.push("YOUR NOTES " + this.notes);
    if (this.part) out.push(...this.part.more());
    this.brought = { problems: this.problems, inbox: this.inbox, lastTick: this.lastTick };
    this.problems = [];
    this.inbox = [];
    this.lastTick = sim.tick;
    return out.join("\n");
  }

  // ------------------------------------------------------------------- orders

  /** Carry out a reply. Returns what was accepted, for the log on screen. `unread`: the orders that are not in it, so that each command can say which one of the answer it is from. */
  execute(r: LlmReply, unread: readonly Unread[] = []): string[] {
    this.plan = r.plan.slice(0, 400);
    if (r.notes) this.notes = r.notes.slice(0, 600);
    const done: string[] = [];
    this.ordered.clear();
    this.outcomes = [];
    this.place = -1;
    this.brought = null;
    const { none } = this.part ?? {};
    if (none) { this.outcomes = r.orders.map((order) => ({ order, got: "refused", why: none })); if (r.orders.length + unread.length) this.problems.push(`orders: ${none}`); return done; }
    for (const o of r.orders.slice(0, MOST)) {
      let err: string | null;
      do this.place++; while (unread.some((u) => u.at === this.place));
      this.told = untold();
      this.barred.clear();
      try { err = this.one(o); } catch (e) { err = e instanceof Error ? e.message : String(e); }
      this.outcomes.push({ order: o, ...this.verdict(err) });
      if (err) this.problems.push(`${label(o)}: ${err}`); else done.push(label(o));
      if (this.barred.size && err !== this.why()) this.problems.push(`${label(o)}: ${this.why()}`);
    }
    for (const order of r.orders.slice(MOST)) this.outcomes.push({ order, got: "too many" });
    return done;
  }

  private verdict(err: string | null): Omit<Outcome, "order"> {
    const { did, missed, short, nobody, remarks } = this.told, by = new Map<string, string[]>();
    if (err && !did.size) return { got: "refused", why: err };
    for (const [id, why] of missed) { const k = `${did.has(id as number) ? "taken only in part" : "not taken"} by |: ${why}`; by.set(k, [...(by.get(k) ?? []), typeof id === "number" ? `#${id}` : id]); }
    const less = [...short, ...[...by].map(([k, ids]) => k.replace("|", ids.join(", ")))];
    const why = [...less, ...(nobody.size ? [`matched nobody: ${[...nobody].map((w) => `"${w}"`).join(", ")}`] : []), ...remarks].join("; ");
    return { got: !did.size ? "refused" : less.length ? "part" : "taken", ...(why && { why }) };
  }

  get failed(): readonly string[] { return this.problems; }

  /** The last report has told the model nothing, so what was new in it comes again in the next. `text`: what the model has to know of that, when it had been asked. */
  fail(text?: string): void {
    const { brought: b } = this;
    if (b) { this.problems.push(...b.problems); this.inbox.unshift(...b.inbox); this.lastTick = b.lastTick; }
    this.brought = null;
    if (!text) return;
    this.problems = [text, ...this.problems.filter((p) => p !== this.blame)];
    this.blame = text;
  }
  /** Something the game did or refused, for the next report. */
  warn(text: string): void { this.problems.push(text); }

  /** Those of them that it may give an order. The model is told of the others when they were named by id, or when nobody is left. */
  private may(us: Unit[], ids?: Set<number>): Unit[] {
    const { part } = this, ok = us.filter((u) => this.mayOrder(u));
    if (part && ok.length < us.length) for (const u of us) { const why = part.bar(u); if (why && (!ok.length || ids?.has(u.id))) this.bar(u.id, why); }
    return ok;
  }
  private bar(id: number | string, why: string): void { this.barred.set(id, why); this.told.missed.set(id, why); }
  /** Why some did not get the order. */
  private why(): string {
    const by = new Map<string, (number | string)[]>();
    for (const [id, why] of this.barred) by.set(why, [...(by.get(why) ?? []), id]);
    return [...by].map(([why, ids]) => `refused by ${ids.slice(0, 6).map((id) => (typeof id === "number" ? `#${id}` : `"${id}"`)).join(", ")}${ids.length > 6 ? ` and ${ids.length - 6} more` : ""}: ${why}`).join(", ");
  }
  /** Where an order takes a unit. None: what it is aimed at is within reach, or not there. */
  private headed(u: Unit, o: Order): { x: number; z: number } | undefined {
    if ("x" in o) return o;
    const v = this.sim.get(o.target), at = v ?? this.sim.players[this.me]!.ghosts.get(o.target) ?? this.sim.wrecks.get(o.target), r = v?.def.radius ?? 0;
    return at && Math.hypot(at.x - u.x, at.z - u.z) > (o.t === "overcharge" ? REACH.overcharge(r) : o.t === "attack" && u.def.weapon ? REACH.attack(u, r) : 0) ? at : undefined;
  }

  /** Whom a word with a fixed meaning stands for, or null when it is not such a word. No squad can have one as its name. */
  private fixed(word: string, us: Unit[]): Unit[] | null {
    const s = word.trim().toLowerCase(), kind = tidyDef(s);
    // an Eir is in a squad. She builds when she is named
    if (s === "idle") return us.filter((u) => u.def.build && u.def.cls !== "building" && !marches(u.def) && !u.orders.length);
    if (s === "builders" || s === "engineers") return us.filter((u) => isEngineer(u.def) && !marches(u.def));
    if (s === "army" || s === "all") return this.fighters(us);
    return isDef(kind) && (isCommander(DEFS[kind]) || isEngineer(DEFS[kind])) ? us.filter((u) => wasOnce(u.def, kind)) : null;
  }

  /** The items of a text, each read by `find`. One that gives nothing named nobody. */
  private items<T>(text: string, find: (item: string) => T[]): T[] {
    return text.split(/[,\s]+/).filter(Boolean).flatMap((item) => { const found = find(item); if (!found.length) this.told.nobody.add(item); return found; });
  }
  /** Those that go by the names of a type, "my scouts" or "tanks", when nobody goes by the text otherwise. Only its own, and of a type that it does not lead it is told so. */
  private byType(sel: string): Unit[] {
    const { me, part } = this, { nobody } = this.told, led = this.mine().filter((u) => u.progress >= 1 && (part?.leads(u) ?? true));
    return wordsIn(sel).flatMap(({ as, word }) => {
      const group = this.fixed(word, led), type = typeOf(word);
      if (!group && !type) return [];
      for (const w of [...as.split(/\s+/), "and", "&"]) nobody.delete(w);
      const one = type && !OWN.test(word) && ({ def: DEFS[type], owner: me } as Unit);
      if (one && part && !part.leads(one)) { this.bar(as, part.bar(one) ?? NOT_YOURS); return []; }
      const its = group ?? led.filter((u) => wasOnce(u.def, type!));
      if (!its.length) nobody.add(as);
      return its;
    });
  }
  /** @param types can it name a type too? */
  private who(sel = "", types = true): Unit[] {
    const { sim, me } = this, { ids, missed } = this.told, mine = this.mine().filter((u) => u.progress >= 1), led = mine.filter((u) => this.part?.leads(u) ?? true);
    // a fixed word stands alone between the commas: "#9 engineer_2" is one unit, written as in the report
    const group = (word: string) => { const us = this.fixed(word, OWN.test(word.trim()) ? led : mine); if (us && !us.length) this.told.nobody.add(word.trim()); return us; };
    const named = sel.split(",").flatMap((some) => group(some) ?? this.items(some, (item) => {
      const id = Number(/^#?(\d+)$/.exec(item)?.[1] ?? NaN), u = mine.find((v) => v.id === id);
      if (Number.isNaN(id)) return this.fighters(led).filter((v) => this.squadOf(v.id) === item.toLowerCase());
      ids.add(id);
      if (!u) missed.set(id, sim.get(id)?.owner === me ? "still being built" : "no such unit on this side");
      return [u];
    }));
    const us = named.some((u) => u) || !types ? named : [...named, ...this.byType(sel)];
    this.empty = !us.length;
    return this.may([...new Set(us)].filter((u) => !!u), ids);
  }
  /** Why an order that found none of those it needs goes to nobody. */
  private nobody(who = ""): string { return this.part && this.empty && wordsIn(who).every(({ as, word }) => OWN.test(as) || typeOf(word) || this.fixed(word, [])) ? `you have nobody in "${who}" now` : `nobody matches "${who}"`; }

  /**
   * The radars or bastions that an upgrade to `up` is for: all, or those with an id, or none when the order names none. `place`: the sector they have to be in, as it was written.
   * A text with anything in it that is not understood is refused whole, and so are a `who` and a `where` that do not agree: the upgrade would go to another one.
   */
  private posts(o: LlmOrder, up: DefId): { named: "all" | { name: string; id: number }[]; place: string } {
    const { sim, me } = this, from = DEFS[up].from!, sector = (p: { x: number; z: number }) => this.sector(p.x, p.z);
    const state = new RegExp(`\\bbecoming ${up} (at )?\\d+%|\\bunder construction \\d+%|\\bwith ${up} on order\\b`, "gi"), kind = new RegExp(`\\b(${up}|${from})(s?)(?![a-z_])`, "gi");
    const read = (text: string, where = false) => {
      const ids = new Set<number>(), places = new Map<string, string>(), no = () => new Error(`cannot read "${text}": write ids, like "#5, #8", or "all", or one sector`), put = (t: string) => places.set(sector(parsePlace(sim, me, t)!), t);
      if (where && /^\s*\(?\s*\d+(\.\d+)?\s*[, ]\s*\d+(\.\d+)?\s*\)?\s*$/.test(text)) { put(text); return { all: false, home: false, ids, places }; } // two bare numbers are a place there
      let all = false, many = false, home = false;
      // without the state that stands behind each in the report
      const bare = text.replace(state, " ")
        .replace(/(?<![\w#])([a-p])[\s-]+(\d+)/gi, (_, l: string, r: string) => l.toUpperCase() + r); // "A-13" and "a 13" are the sector A13, as in other orders
      if (/\d\s*(-|\.\.+)\s*#?\d/.test(bare)) throw no(); // from one to another
      for (const t of bare.replace(kind, (_, _w, s: string) => ` ${s && MANY} `).split(/[\s,;:&+/=()[\]."'-]+/).filter(Boolean)) {
        if (/^#?\d+$/.test(t)) ids.add(Number(t.replace("#", "")));
        else if (/^(all|every)$/i.test(t)) all = true;
        else if (t === MANY) many = true;
        else if (/^home$/i.test(t)) home = true;
        else if (/^[a-pm]\d+$/i.test(t) && parsePlace(sim, me, t)) put(t);
        else if (!/^(a|the|my|of|them|and|in|at|ids?)$/i.test(t)) throw no();
      }
      return { all: all || (many && !ids.size), home, ids, places };
    };
    const w = read(o.who ?? ""), p = read(o.where ?? "", true), ids = [...(w.ids.size ? w.ids : p.ids)], all = w.all || p.all, places = new Map([...w.places, ...p.places]);
    // Beside ids a place only says where they are. One that is gone or the enemy's is told of as such, and "home" says nothing: it is no sector, so beside "all" or a sector it is not clear
    const at = ids.map((id) => sim.get(id)).flatMap((u) => (u?.owner === me ? [sector(u)] : []));
    if ((all && ids.length) || ((w.home || p.home) && (all || (places.size && !ids.length))) || (w.ids.size && p.ids.size && (w.ids.size !== p.ids.size || ids.some((id) => !p.ids.has(id)))) || (ids.length ? at.length && [...places.keys()].some((k) => !at.includes(k)) : places.size > 1)) throw new Error('that does not agree, or is more than one place: name the ' + from + 's in "who", like "#5, #8"');
    return { named: all ? "all" : ids.map((id) => ({ name: `#${id}`, id })), place: ids.length ? "" : [...places.values()][0] ?? "" };
  }

  private extractorAt(spot: { id: string }): Unit | undefined { return this.mine().find((u) => wasOnce(u.def, "mex") && this.sim.spotAt(u.x, u.z)?.id === spot.id); }

  /** The extractors an upgrade is for, each as it was named. One that is not there has a reason instead of an id. None at all when no name was given. */
  private extractors(o: LlmOrder): "all" | { name: string; id?: number; why?: string }[] {
    const { sim } = this, who = o.who?.trim() ?? "", where = o.where?.trim().replace(/^home$/i, "") ?? "";
    const read = (text: string, numbers: number) => {
      if (/^(all|(all\s+)?extractors|all\s+mex)$/i.test(text)) return "all";
      const names = NAMES.test(text) ? text.match(/#\d+|\b[a-p]?\d+\b(?!%)/gi)! : [];
      if (!names.length || names.filter((n) => /^\d/.test(n)).length > (/mex|extractor/i.test(text) ? 0 : numbers)) throw new Error(`cannot read "${text}": write ids and metal spots, like "#5, m17", or "all"`);
      return names.map((name) => {
        const spot = spotCalled(sim, name), there = spot && this.extractorAt(spot);
        const why = spot ? "you have no extractor there" : sectorCenter(name, sim.map.size) ? `that is a sector, metal spots are m1 to m${sim.map.spots.length}` : /^m/i.test(name) ? "no extractor of yours has that name" : undefined;
        return why && !there ? { name, why } : { name, id: there?.id ?? Number(name.replace("#", "")) };
      });
    };
    const named = who ? read(who, Infinity) : [], there = where && named !== "all" ? read(where, 1) : []; // two bare numbers in "where" are a place
    if (!who) return there;
    if (where && (named === "all" || there === "all" || there.some((x) => !named.some((y) => (x.id ?? x.name) === (y.id ?? y.name))))) throw new Error('"who" and "where" do not agree: name the spots in "who" instead, like "#5, m17"');
    return named;
  }

  /** What it takes to start a building that not every builder can: who can, and which of them there are, are on order, or have to be made. Not in a Forge, which takes one of them itself, unless only a Forge makes one. One on order that somebody else will lead is not one to wait for. */
  private takes(def: DefId): string {
    const { me } = this, mine = this.mine(), kinds = DEF_IDS.filter((id) => starts(DEFS[id], def)), able = mine.filter((u) => u.progress >= 1 && starts(u.def, def)), have = able.filter((u) => this.mayOrder(u)), soon = mine.filter((u) => kinds.some((k) => onOrder(u, k) && (this.part?.leads({ def: DEFS[k], owner: me } as Unit) ?? true))), makers = DEF_IDS.filter((id) => offers(DEFS[id]).some((k) => kinds.includes(k))), simple = makers.filter((id) => !STRUCTURES.includes(id) || starts(DEFS.engineer, id)), from = (simple.length ? simple : makers).map((id) => `${oneOf(id)} ${kinds.some((k) => DEFS[k].from === id) ? "becomes" : "makes"} one`);
    const ids = (us: Unit[]) => us.map((u) => `#${u.id}`).join(", ");
    return `only ${anyOf(kinds)} can start ${oneOf(def)}: ${have.length ? `you have ${ids(have)}` : soon.length ? `one is on order in ${ids(soon)}` : from.join(" or ")}${!have.length && able.length ? `. ${able.map((u) => `#${u.id} could start it too (${this.part!.bar(u)})`).join(", ")}` : ""}. Any builder can assist one that has begun`;
  }

  private one(as: LlmOrder): string | null {
    const o: LlmOrder = { ...as, who: bare(as.who), what: bare(as.what), where: bare(as.where), type: bare(as.type) };
    const { sim, me } = this;
    const at = () => { const p = parsePlace(sim, me, o.where ?? ""); if (!p) throw new Error(`unknown place "${o.where ?? ""}"`); return p; };
    const need = (us: Unit[], who = o.who) => { if (!us.length) throw new Error(this.why() || this.nobody(who)); return us.map((u) => u.id); };
    const target = () => { const m = /#?(\d+)/.exec(o.what ?? o.where ?? ""); if (!m) throw new Error("needs a target id"); return Number(m[1]); };
    const { did, missed, short, ids: byId, remarks } = this.told; // but for `did` in `send`, nothing here may decide what is done
    /** Those who are of use for this order. The others count as named for nothing, or only those of them that were named by id. */
    const only = (us: Unit[], use: (u: Unit, i: number) => unknown, why: string, named?: Set<number>) => us.filter((u, i) => { if (use(u, i)) return true; if (!named || named.has(u.id)) missed.set(u.id, why); return false; });
    const picked = (ids: number[]) => remarks.push(`the game picked ${ids.map((id) => `#${id}`).join(", ")}`);
    let through = 0;
    const give = (c: Command) => {
      const took: number[] = [], err = sim.issue(me, c, { turn: this.turn, order: this.place, role: this.role }, took);
      if (took.length) through++;
      if ("units" in c) for (const id of c.units) {
        if (took.includes(id)) did.add(id);
        else missed.set(id, err ?? (c.c === "order" && c.queue && sim.get(id)!.orders.length >= MAX_ORDERS ? "has no room for more orders" : c.c === "order" && "target" in c.order && c.order.target === id ? "cannot do that to itself" : "cannot do that"));
      }
      else if (!err) did.add(c.factory);
      else missed.set(c.factory, err);
      return err;
    };
    const send = (c: Command) => {
      if (c.c !== "order") return give(c);
      if (this.part) {
        const { units, order } = c;
        for (const id of units) { const u = sim.get(id)!, why = this.part.bar(u, this.headed(u, order)); if (why) this.bar(id, why); }
        c = { ...c, units: units.filter((id) => !this.barred.has(id)) };
        if (!c.units.length) return this.why();
      }
      // Those with something to do from this answer get the order after that, so in a command of their own. On an attack the unarmed go along with all who took it. When that is two commands, they get theirs last, with the names of those
      const { units, order } = c, busy = units.filter((id) => this.ordered.has(id)), both = busy.length > 0 && busy.length < units.length;
      const last = both && /^(attack|attackMove|patrol)$/.test(order.t) ? units.filter((id) => unarmed(sim.get(id)!)) : [];
      const errs: (string | null)[] = [];
      for (const late of [false, true]) for (const queue of [false, true]) {
        const us = units.filter((id) => last.includes(id) === late && busy.includes(id) === queue), mates = late ? units.filter((id) => did.has(id)) : [];
        if (us.length) errs.push(give({ ...c, units: us, ...(queue && { queue }), ...(mates.length && { with: mates }) }));
      }
      for (const id of units) if (did.has(id)) this.ordered.add(id);
      const err = errs.includes(null) ? null : errs[errs.length - 1]!; // what some of them can do is no failure
      return err;
    };
    /** A command to each factory, until one is refused. */
    const each = (ids: number[], c: (factory: number) => Command) => { let err: string | null = null; for (const id of ids) if (err) missed.set(id, "did not get the order"); else err = send(c(id)); return err; };
    const wanted = Math.max(1, Math.round(o.count ?? 1)), n = Math.min(50, wanted);
    switch (o.do) {
      case "build": {
        const def = tidyDef(o.what);
        if (!isDef(def) || DEFS[def].cls !== "building") return `no structure called "${o.what}"`;
        if (DEFS[def].from) return `${def} is an upgrade: tell a ${DEFS[def].from} to produce it`;
        const near = at(), named = this.who(o.who), us = only(only(named, (u) => u.def.build && u.def.cls !== "building", "not a builder"), (u) => starts(u.def, def), `cannot start ${oneOf(def)}`, byId);
        if (!us.length && !this.barred.size && DEF_IDS.some((id) => DEFS[id].build && DEFS[id].cls !== "building" && !starts(DEFS[id], def))) {
          const wrong = o.who?.trim() && !named.length && ![...byId].some((id) => sim.get(id)?.owner === me); // one still being made is somebody
          return `${wrong ? `${this.nobody(o.who)}, and ` : ""}${this.takes(def)}`;
        }
        // the others named keep what they had, and this order does not count as one to them
        const ids = need(us), sector = sectorCenter(o.where ?? "", sim.map.size), spot = def === "mex" ? sim.spotAt(near.x, near.z, 24) : undefined;
        if (spot && sim.spotOwner(spot.id) === me) return `${spot.id} already has your extractor`;
        const exact = sector?.x === near.x && sector.z === near.z ? undefined : spot; // a sector is more than the spot in its middle
        const goes = (u: Unit) => !o.queue && !this.ordered.has(u.id); // this order replaces what it had
        // who has this spot on order already does not get it twice, but has been told: its next line follows
        if (exact) for (const u of us) if (!goes(u) && u.orders.some((q) => q.t === "build" && sim.spotAt(q.x, q.z, 1) === exact)) { ids.splice(ids.indexOf(u.id), 1); this.ordered.add(u.id); missed.set(u.id, `has ${exact.id} on order already`); }
        if (!ids.length) return `${exact!.id} is already on order`;
        const all = def === "mex" ? 1 : Math.min(6, n), few = () => { if (got && got < wanted) short.push(`only ${got} of ${wanted}`); };
        let got = 0;
        for (let i = 0; i < all; i++) {
          const find = (planned?: ReturnType<typeof this.planned>) => sim.findPlacement(def, near.x, near.z, def === "mex" ? 260 : 340, planned);
          const p = exact ?? find(this.planned(us.filter(goes)));
          if (!p && i) { const e = `room for only ${i} of ${all} beside what is on order`; this.problems.push(`${label(o)}: ${e}`); short.push(e); return null; }
          if (!p) return `no room for ${def} near ${o.where}${find() ? " beside what is on order" : ""}`;
          through = 0;
          const err = send({ c: "order", units: ids, order: { t: "build", def, x: p.x, z: p.z }, queue: o.queue || i > 0 });
          if (through) got++;
          if (err) { few(); return err; }
        }
        few();
        return null;
      }
      case "produce": case "cancel": {
        const def = tidyDef(o.what);
        if (!isDef(def)) return `no unit called "${o.what}"`;
        const from = DEFS[def].from, off = o.do === "cancel", posts = from && (wasOnce(DEFS[def], "radar") || wasOnce(DEFS[def], "bastion")) ? this.posts(o, def) : null, spot = posts?.place ? parsePlace(sim, me, posts.place)! : null, there = spot ? this.sector(spot.x, spot.z) : "", by = posts?.place ? ` at ${posts.place}` : "";
        const makers = this.mine().filter((u) => u.progress >= 1 && offers(u.def).includes(def) && (!there || this.sector(u.x, u.z) === there)), able = makers.filter((u) => this.mayOrder(u)), home = sim.map.starts[me]!, far = (u: Unit) => Math.hypot(u.x - home.x, u.z - home.z);
        // ids are the only ones meant, also those that cannot be used. A digit in a name is no id
        const named: "all" | { name: string; id?: number; why?: string }[] = posts ? posts.named : from && wasOnce(DEFS[def], "mex") ? this.extractors(o) : this.items(o.who ?? "", (item) => item.match(/(?<=#)\d+|\b\d+\b/g) ?? []).map((i) => ({ name: `#${Number(i)}`, id: Number(i), why: undefined }));
        // an upgrade goes to a building that does not have it on order, and is called off at one that has
        const right = from ? able.filter((f) => onOrder(f, def) === off).sort((a, b) => far(a) - far(b)) : able, any = !named.length;
        if (any || named === "all") {
          if (!able.length) this.may(makers);
          if (!able.length) return this.why() || (from ? `no finished ${from} to upgrade to ${def}${by}` : `no finished factory that makes ${def}`);
          if (off && !right.length) return `no finished ${from} has ${def} on order${by}`;
        }
        const pick = named !== "all" && !any ? named : (right.length ? right : able).slice(0, any ? (from ? n : 1) : undefined).map((f) => ({ name: `#${f.id}`, id: f.id, why: undefined }));
        if (any) picked(pick.map((f) => f.id!));
        if (named === "all" && !off) only(able, (f) => pick.some((p) => p.id === f.id), `has ${def} on order already`);
        const took: string[] = [], refused = new Map<string, string[]>(); // why, and who said so
        const refuse = (e: string, name: string) => refused.set(e, [...(refused.get(e) ?? []), name]), seen = new Set<number>();
        for (const { name, id, why } of pick) {
          if (id === undefined) { refuse(why!, name); missed.set(name, why!); continue; }
          if (seen.has(id)) continue;
          seen.add(id);
          const no = sim.get(id)?.owner === me && this.part?.bar(sim.get(id)!);
          if (no) { refuse(no, name); missed.set(id, no); continue; }
          const f = sim.get(id), soon = f?.owner === me && f.progress < 1 && offers(f.def).includes(def); // the sim would fill its queue
          const has = () => (f ? f.queue.reduce((s, q) => s + (q.def === def ? q.n : 0), +(f.making?.def === def)) : 0), had = has();
          const e = soon ? "still being built" : from && off && able.some((u) => u === f && !onOrder(u, def)) ? `${def} is not on order there` : send({ c: "produce", factory: id, def, count: off ? -n : n });
          if (e) { refuse(e, name); missed.set(id, e); continue; }
          took.push(name);
          const moved = Math.abs(has() - had);
          if (from || moved >= wanted) continue; // an upgrade is taken once, whatever the count
          if (moved) short.push(`${name} only ${moved} of ${wanted}`);
          else { did.delete(id); missed.set(id, off ? `has no ${def} on order` : `has no room for more ${def}`); }
        }
        if (from && any && took.length < wanted) short.push(`only ${took.length} of ${wanted}`);
        if (!refused.size) { if (any && from && took.length < n) this.problems.push(`${label(o)}: taken by only ${took.length} of ${n}: ${took.join(", ")}`); return null; }
        const why = [...refused].map(([e, names]) => `refused by ${names.join(", ")}: ${e}`).join(", ");
        if (!took.length) return why;
        this.problems.push(`${label(o)}: taken by ${took.join(", ")}, ${why}`);
        return null;
      }
      case "repeat": return each(need(this.who(o.who)), (factory) => ({ c: "repeat", factory, on: !/off|false/i.test(o.what ?? "on") }));
      case "rally": {
        const p = at(), fs = /^(all|factories)?$/i.test(o.who?.trim() ?? "") ? this.may(this.mine().filter((u) => u.def.cls === "building" && u.def.build && u.progress >= 1)) : this.who(o.who);
        if (!o.who?.trim()) picked(fs.map((u) => u.id));
        return each(need(fs), (factory) => ({ c: "rally", factory, ...p }));
      }
      case "squad": {
        const name = (o.what ?? "").trim().toLowerCase().replace(/\s+/g, "_").slice(0, 20);
        if (!name || /^#?\d+$/.test(name) || name.split(",").some((s) => this.fixed(s, []))) return "needs a squad name";
        const type = o.type ? tidyDef(o.type) : "";
        const all = this.who(o.who || RESERVE), fit = new Set(this.fighters(all));
        let us = only(all, (u) => fit.has(u), "not a fighting unit");
        if (type && isDef(type)) us = only(us, (u) => u.def.id === type, `not a ${type}`, byId);
        else if (type && !/^(all|any)$/.test(type)) remarks.push(`no unit called "${o.type}", so all types were taken`);
        if (o.count) us = only(us, (_, i) => i < n, `only ${n} taken`, byId);
        if (o.count && us.length < wanted) short.push(`only ${us.length} of ${wanted}`);
        for (const id of need(us, this.part ? o.who || RESERVE : o.who)) did.add(id);
        if (!o.who) picked([...did]);
        for (const s of this.squads.values()) for (const u of us) s.delete(u.id);
        if (name !== RESERVE) { const s = this.squads.get(name) ?? new Set(); for (const u of us) s.add(u.id); this.squads.set(name, s); }
        return null;
      }
      case "attack": case "move": case "patrol": {
        const p = at();
        return send({ c: "order", units: need(this.who(o.who)), order: { t: o.do === "attack" ? "attackMove" : o.do, ...p }, queue: o.queue });
      }
      case "focus": return send({ c: "order", units: need(this.who(o.who)), order: { t: "attack", target: target() }, queue: o.queue });
      case "overcharge": {
        const b = sim.commander(me), us = this.who(o.who, false); // it is always the commander: the text is read for the recording only
        if (!b) return "no commander";
        if (!this.may([b]).length) return this.why();
        if (us.length !== 1 || us[0] !== b || missed.size) { missed.clear(); picked([b.id]); }
        return send({ c: "order", units: [b.id], order: { t: "overcharge", target: target() } });
      }
      case "assist": return send({ c: "order", units: need(only(this.who(o.who), (u) => u.def.build, "not a builder")), order: { t: "repair", target: target() }, queue: o.queue });
      case "reclaim": {
        const p = at(), w = [...sim.wrecks.values()].filter((v) => sim.players[me]!.explored[sim.nav.cell(v.x, v.z)] && Math.hypot(v.x - p.x, v.z - p.z) < 200).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        return w ? send({ c: "order", units: need(only(this.who(o.who), (u) => u.def.build, "not a builder")), order: { t: "reclaim", target: w.id }, queue: o.queue }) : `no wrecks known near ${o.where}`;
      }
      case "hold": return send({ c: "order", units: need(only(this.who(o.who), (u) => u.def.holds, "cannot hold an area")), order: { t: "hold", ...at() }, queue: o.queue });
      case "stop": return send({ c: "stop", units: need(this.who(o.who)) });
    }
  }
}
