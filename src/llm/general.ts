/**
 * Models that each lead a part of a side. They take orders in words from whoever leads it, or have nobody over them. When each of them gets a
 * report, what it may say, what it asks of the others, and whose units are whose. Nothing here knows of a page.
 */
import { isCommander, wasOnce } from "../sim/defs.ts";
import type { Happening, Sim, Unit } from "../sim/sim.ts";
import { LEAD, type GeneralInfo, type Settled } from "../record/log.ts";
import type { Recorder } from "../record/recorder.ts";
import { LlmCommander } from "./commander.ts";
import { Conversation, type Open } from "./conversation.ts";
import { isNothing } from "./loose.ts";
import { LETTERS, placesIn, sectorSide } from "./places.ts";
import { NOT_YOURS, ROLES, fighting, howToAsk, roleBrief, type Leader, type Role, type RoleId } from "./role.ts";

/** An order in words, without the name it was for. `text`: as the general has it. `fresh`: no report that was answered has had it. */
export interface Kept { n: number; words: string; text: string; tick: number; fresh: boolean }
/** One line of the talk. "me": from their leader. "say": to their leader. "ask": to another general. "note": from the game. "aloud" and "theirs": to the opponent, and from it. `idle`: it answers a new order, and nobody has been given an order for that. */
export interface StaffLine { kind: "me" | "say" | "ask" | "note" | "aloud" | "theirs"; who: string; text: string; at: number; idle?: boolean; /** also for the opponent, who may see no other "note" */ open?: boolean }
interface Request { from: General; text: string }
/** What a leader that only gets reports has to be told: that an order is over, or what a general says. */
export type News = { from: General; tick: number } & ({ n: number; words: string; how: Settled | /** it came after its last report */ "late" } | { text: string });

/** Ticks. Between two reports: at least, and at most when nothing happens. */
const LEAST = 20, MOST = 120;
/** Ticks between two things said unasked or two questions that are the same, two about the same order or the Jarl under fire, and two requests that say the same. */
const QUIET = 200, ABOUT = 100, AGAIN = 300;
/** Ticks without work until a builder or a building goes back to its general. */
const BACK = 100;
/** Orders in words that one general can have. */
const ORDERS = 8;
/** Sectors from home: as far as a general may send the Jarl, and from where the game sends it back. */
const NEAR = 1.7, FAR = 2.2;
/** Stands for an order in what was said about each: that the Jarl is under fire. */
const FIRE = -1;

/** Any question mark: "？" and "؟" too. */
const MARK = "[?？؟]", hasMark = (s: string) => new RegExp(MARK).test(s), isQuestion = (o: Kept) => new RegExp(`${MARK}\\s*$`).test(o.words);
const words = (s: string) => new Set(s.toLowerCase().match(/\p{L}{3,}/gu) ?? []);
/** Do two lines say about the same, and of the same places? */
const alike = (a: string, b: string) => { if (placesIn(a) !== placesIn(b)) return false; const x = words(a), y = words(b); let n = 0; for (const w of x) n += +y.has(w); return a === b || n / Math.max(1, Math.min(x.size, y.size)) > 0.6; };
/** Are they the same question? They are when they name the same places and share more than two thirds of the words of the longer one. Here short words count too, as "go" can be all that it is about. */
const sameQuestion = (a: string, b: string) => { if (placesIn(a) !== placesIn(b)) return false; const [x, y] = [a, b].map((s) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !/\p{N}/u.test(w)))) as [Set<string>, Set<string>]; let n = 0; for (const w of x) n += +y.has(w); return a === b || n / Math.max(1, x.size, y.size) > 2 / 3; };
/** No letter or number comes next, so the word ends here. */
const END = "(?![\\p{L}\\p{N}])";
/** Is the first sentence of this a question? A sentence ends at a line, or at "." or "!" before a space, but "2.5" and "..." do not end one. */
const FIRST_ASKS = `(?:(?!(?<!\\.)[.!]\\s|\\n)[^?？؟])*${MARK}`;
/** What comes after a name when the sentence is about that general, and not for it, in English and Norwegian. It is for it before "you", as in "Tyr vil du angripe?", and in a question with "is" or "has": "Tyr is it safe at F7?" */
const ABOUT_ONE = new RegExp(`^\\s*(?:&|['’]s${END}|(?:and|or|needs|wants|asks|asked|says|said|got|lost|og|eller|trenger|vil|spør|ba|ber|sier|fikk|mistet|(?:is|was|has|had|er|var|har|hadde)(?!${FIRST_ASKS}))${END}(?!\\s+(?:you|du|dere)${END}))`, "iu");
/** The rest of a text that begins with this name. "Tyrs" and "Tyr-gutten" are other words. */
const afterName = (name: string, text: string): string | undefined => new RegExp(`^\\s*${name}(?!-?[\\p{L}\\p{N}])([^]*)`, "iu").exec(text)?.[1];
/** At most so many letters of it, up to a word. */
export const upTo = (most: number, s: string) => (s.length <= most ? s : `${s.slice(0, most).replace(/\s+\S*$|.$/s, "")}…`);
/** Types as a player reads them. */
const tidy = (s: string, most: number) => s.trim().slice(0, most).replaceAll("_", " ");

const NOTHING = { orders: [], calledOff: [], requests: [], word: false };

export class General extends Conversation {
  /** those in force, the oldest first */
  orders: Kept[] = [];
  plan = "";
  /** it has had its last turn, and leads nobody any more */
  spent = false;
  private calledOff: Kept[] = [];
  private requests: Request[] = [];
  /** what the report that is on its way brought as new */
  private sent: { orders: Kept[]; calledOff: Kept[]; requests: Request[]; /** the opponent has written */ word: boolean } = { ...NOTHING };
  private count = 0;
  /** from when the pause between two reports counts */
  private from = -LEAST;
  private seen = "";
  private spoke: number;
  private lately: string[] = [];
  /** its questions to whoever leads it, and when each was last shown */
  private questions = new Map<string, number>();
  private about = new Map<number, number>();

  constructor(sim: Sim, side: number, readonly post: Role, model: string, effort: string, private staff: Staff, rec: Recorder | null, open: Open) {
    super(sim, side, post.id, new LlmCommander(sim, side, post.id, { bar: (u, to) => staff.bar(post, u, to), leads: post.owns, fights: post.id !== "economy", builds: post.id === "economy", more: () => this.more(), jarl: "JARL" }), { model, effort, form: staff.leader ? "general" : "council" }, rec, open);
    this.spoke = sim.tick;
  }

  /** What it is at, when that is worth a word. */
  get state(): string { return this.spent ? "turn limit reached" : this.error ? (this.full ? "no room on the server" : this.error) : this.busy ? "thinking" : ""; }

  hear(said: string, text: string): void {
    const o: Kept = { n: ++this.count, words: said, text, tick: this.sim.tick, fresh: true };
    this.orders.push(o);
    this.rec?.said({ side: this.side, role: this.role }, text, { by: LEAD, n: o.n });
    if (this.orders.length <= ORDERS) return;
    const [old] = this.orders;
    this.settle(old!, "pushedOut");
    this.staff.write("note", this.post.name, `can keep ${ORDERS} orders, so this one is no longer in force: “${old!.words}”`);
  }
  /** The general is told, unless it never had that order. */
  callOff(n: number): void {
    const o = this.orders.find((v) => v.n === n);
    if (!o) return;
    this.settle(o, "calledOff");
    if (o.fresh && !this.sent.orders.includes(o)) return;
    this.calledOff.push(o);
  }
  private settle(o: Kept, how: Settled): void { this.orders = this.orders.filter((v) => v !== o); this.rec?.settled({ side: this.side, role: this.post.id }, o.n, how); this.staff.news?.({ from: this, tick: this.sim.tick, n: o.n, words: o.words, how }); }
  /** Was there ever an order to it with this number? */
  had(n: number): boolean { return n > 0 && n <= this.count; }
  /** Asks another general for something. */
  request(g: General, text: string): void { g.requests.push({ from: this, text }); this.rec?.said({ side: this.side, role: g.role }, text, { by: this.post.id }); }

  /** What would make a report worth while: when this changes there is something to think about. */
  private look(): string {
    const { sim, side } = this, p = sim.players[side]!, mine = sim.units.filter((u) => u.owner === side && !u.dead && u.progress >= 1), led = mine.filter((u) => !this.staff.bar(this.post, u)), idle = led.filter((u) => !u.orders.length), ids = (us: Unit[]) => us.map((u) => u.id);
    const foes = sim.units.filter((u) => u.owner !== side && !u.dead && u.def.cls !== "building" && sim.sees(side, u));
    switch (this.post.id) {
      case "economy": return [ids(idle.filter((u) => u.def.build && !u.job)), p.eff < 0.9, p.metal > p.capM * 0.95, mine.filter((u) => wasOnce(u.def, "mex")).length, led.length, this.underFire()].join("|");
      case "scouting": return [ids(led), ids(idle), [...new Set(foes.map((u) => u.def.id))].sort(), Math.round(foes.length / 4)].join("|");
      case "war": return [ids(led.filter((u) => u.def.build && !u.making && !u.queue.length)), Math.round(idle.filter(fighting).length / 4), Math.round(foes.length / 3), Math.round(led.filter(fighting).length / 4), this.underFire()].join("|");
    }
  }
  private underFire(): boolean { const jarl = this.sim.commander(this.side); return !!jarl && this.sim.tick - jarl.lastHit < 50; }

  /** Has its leader said something that no report has had? */
  private get told(): boolean { return this.calledOff.length > 0 || this.orders.some((o) => o.fresh); }

  /** Before every step of the match. */
  tick(): void {
    const { sim } = this, since = sim.tick - this.from, atOnce = this.told || this.requests.length > 0 || this.fails > 0;
    if (sim.over || this.spent) return;
    if (this.ready) return this.obey();
    if (!this.busy && sim.tick % this.staff.beat === 0 && ((atOnce && since >= 0) || since >= MOST || (since >= LEAST && sim.tick % 5 === 0 && this.look() !== this.seen))) void this.ask();
  }
  /** While the match stands still: only what its leader has said is heard and answered, or two generals could talk for as long as that lasts. */
  inPause(): void {
    if (this.sim.over || this.spent) return;
    if (this.ready) return this.obey();
    if (!this.busy && this.fails < 2 && this.told) void this.ask();
  }

  protected system(): string { return roleBrief(this.sim, this.side, this.post, this.staff.generals.map((g) => g.post), this.staff.leader, this.staff.style); }
  /** The last lines of its report. What changes from here on is for the next one, however long the conversation took to open. */
  private more(): string[] {
    const { orders, calledOff, requests, staff, sim } = this, from = staff.leader?.called.toUpperCase(), others = staff.generals.filter((g) => g !== this && g.plan);
    this.sent = { orders: orders.filter((o) => o.fresh), calledOff: [...calledOff], requests: [...requests], word: this.brain.inbox.length > 0 };
    this.from = sim.tick; this.seen = this.look();
    return [
      ...(this.post.id === "scouting" ? [staff.watch.line()] : []),
      ...(others.length ? [`THE OTHER GENERALS ${others.map((g) => `${g.post.name} (${g.post.title}): ${staff.leader ? g.plan.slice(0, 160) : g.plan}`).join(" | ")}`] : []),
      ...(requests.length ? [`REQUEST FROM ANOTHER GENERAL ${requests.map((r) => `${r.from.post.name}: ${JSON.stringify(r.text)}`).join(" ")}`] : []),
      ...(calledOff.length ? [`CALLED OFF BY ${from}, so stop what is done for it\n${calledOff.map((o) => `${o.n} ${JSON.stringify(o.text)}`).join("\n")}`] : []),
      ...(orders.length ? [`ORDERS FROM ${from}, newest last (one that is to last, like "no more…", "always…" or "tell me when…", is never done)\n${orders.map((o) => `${o.n} ${o.fresh ? "NEW" : `(${Math.round((sim.tick - o.tick) / 10)} s ago)`} ${JSON.stringify(o.text)}`).join("\n")}`] : []),
    ];
  }

  /** The report has told nobody anything, so what was new in it still is. */
  protected failed(why: string): void {
    this.sent = { ...NOTHING };
    this.calledOff = this.calledOff.filter((o) => !o.fresh);
    this.from = this.sim.tick + Math.min(300, 20 * this.fails);
    if (this.fails === 2) this.staff.write("note", this.post.name, `does not answer: ${why.slice(0, 200)}`, { open: true });
  }

  private obey(): void {
    const { reply: r, unread } = this.ready!, { sent, brain, staff, sim } = this;
    this.ready = null;
    brain.execute(r, unread);
    this.rec?.orders(this, brain.turn, brain.outcomes, unread);
    for (const o of sent.orders) o.fresh = false;
    this.calledOff = this.calledOff.filter((o) => !sent.calledOff.includes(o));
    this.requests = this.requests.filter((q) => !sent.requests.includes(q));
    this.sent = { ...NOTHING };
    this.plan = staff.leader ? r.plan.slice(0, 200) : upTo(300, r.plan); // with nobody over them it is all that the others hear of what it has seen

    const say = tidy(r.say ?? "", 300), known = this.orders.filter((o) => !o.fresh), about = known.find((o) => o.n === r.re)?.n;
    const answers = say ? known.filter(isQuestion) : [];
    for (const o of answers) this.settle(o, "answered");
    for (const o of known) if (!isQuestion(o) && r.done?.includes(o.n)) this.settle(o, "done"); // a question is over with its answer, and not before
    const { leader } = staff;
    if (say && !leader) { if (this.speaks && (sent.word || (sim.tick >= this.spoke + QUIET && !this.lately.some((l) => alike(l, say))))) { this.lately = [...this.lately.slice(-4), say]; this.spoke = sim.tick; staff.write("aloud", this.post.name, say); } }
    else if (say) {
      const re = this.underFire() && /jarl|commander/i.test(say) ? FIRE : about, due = re === undefined ? this.spoke + QUIET : (this.about.get(re) ?? -ABOUT) + ABOUT, over = sim.tick >= due;
      const shown = !!sent.orders.length || !!answers.length || (over && re === FIRE) || ((over || hasMark(say)) && this.isNew(say));
      if (shown) { this.say(say, sent.orders.some((o) => this.orders.includes(o)) && !brain.outcomes.some((o) => o.got === "taken" || o.got === "part")); this.spoke = sim.tick; if (re !== undefined) this.about.set(re, sim.tick); }
    }
    if (r.lost?.ask) { const how = howToAsk(this.post, staff.generals.map((g) => g.post)); brain.warn(`ask ${r.lost.ask.map((v) => JSON.stringify(v).slice(0, 120)).join(", ")}: cannot be read, ${how ? `write it as ${how}` : 'and there is no other general: use "say"'}`); }
    for (const a of r.ask ?? []) staff.pass(this, a.to, a.text.slice(0, 200));
    if (this.turns < sim.map.size.turns) return;
    this.spent = true;
    for (const { from, text } of this.requests.splice(0)) staff.unheard(from, [this.post.name], text);
    const late = this.orders.filter((o) => o.fresh);
    this.orders = this.orders.filter((o) => !o.fresh);
    for (const { n, words } of late) { staff.write("note", this.post.name, `had its last turn before this order came, so it never got it: “${words}”`); staff.news?.({ from: this, tick: sim.tick, n, words, how: "late" }); }
  }
  /** A question waits only for the same one, and not for long: it may still need its answer. */
  private isNew(line: string): boolean { return hasMark(line) ? ![...this.questions].some(([q, at]) => this.sim.tick - at < QUIET && sameQuestion(q, line)) : !this.lately.some((l) => alike(l, line)); }
  /** @param to whom it was for, when that is not its leader. Whether it is new does not hang on that */
  private say(line: string, idle = false, to = ""): void {
    const said = to ? `for ${to}: ${line}` : line;
    this.lately = [...this.lately.slice(-4), line];
    if (hasMark(line)) this.questions.set(line, this.sim.tick);
    this.staff.write("say", this.post.name, said, { idle });
    this.rec?.said({ side: this.side }, said, { by: this.post.id });
    this.staff.news?.({ from: this, tick: this.sim.tick, text: said });
  }
  /** Does it speak for the side? One does, when nobody is over them. */
  get speaks(): boolean { return !this.staff.leader && this.post.id === "war"; }
  /** What nobody else can do for it, so its leader has to know. */
  tell(text: string, to: string): void { const line = tidy(text, 300); if (this.isNew(line)) this.say(line, false, to); }
}

/** What has been in sight, by sector: a scout has to know where nobody has looked for long. */
class Watch {
  private seen = new Map<string, number>();
  private sectors: { name: string; cells: number[] }[] = [];
  constructor(private sim: Sim, private side: number) {
    const { cols } = sim.map.size, n = cols / 16;
    for (let r = 0; r < 16; r++) for (let c = 0; c < 16; c++) {
      const cells = Array.from({ length: n * n }, (_, i) => (r * n + Math.floor(i / n)) * cols + c * n + (i % n));
      if (cells.filter((i) => sim.map.blocked[i]).length <= cells.length / 2) this.sectors.push({ name: `${LETTERS[c]}${r + 1}`, cells }); // else it is water or cliff
    }
  }
  note(): void { const { visible } = this.sim.players[this.side]!; for (const { name, cells } of this.sectors) if (cells.filter((i) => visible[i]).length > cells.length / 4) this.seen.set(name, this.sim.tick); }
  line(): string {
    const ago = this.sectors.map(({ name }) => ({ name, t: this.sim.tick - (this.seen.get(name) ?? -Infinity) })), never = ago.filter((s) => s.t === Infinity), old = ago.filter((s) => s.t > 600 && s.t < Infinity).sort((a, b) => b.t - a.t).slice(0, 40);
    return `SECTORS NEVER SEEN ${never.map((s) => s.name).join(" ") || "none"}. NOT SEEN FOR OVER A MINUTE ${old.map((s) => `${s.name}(${Math.round(s.t / 10)}s)`).join(" ") || "none"}`;
  }
}

/** The generals of one side. */
export class Staff {
  readonly generals: General[];
  readonly log: StaffLine[] = [];
  readonly watch: Watch;
  /** units that their leader has given an order without them, and when each was last seen at work for that. They are the leader's own until they go back */
  private hand = new Map<number, number>();
  private passed: { key: string; text: string; tick: number; /** which of all requests it was */ n: number }[] = [];
  private asked = 0;

  /** Each time an order is over, or a general says something to its leader. */ news?: (n: News) => void;
  /** how the side is to play. Only generals with nobody over them are told */ readonly style: string;
  /** reports go out only at every so many ticks, so that a match that waits for its models waits for all of them at once */ readonly beat: number;

  /** @param leader none: nobody is over them */
  constructor(private sim: Sim, readonly side: number, picks: GeneralInfo[], readonly leader: Leader | null, private rec: Recorder | null, open: Open, { style = "", beat = 1 } = {}) {
    this.style = style; this.beat = beat;
    this.watch = new Watch(sim, side);
    this.generals = ROLES.flatMap((r) => picks.filter((p) => p.role === r.id).map((p) => new General(sim, side, r, p.model, p.effort ?? "low", this, rec, open)));
    const before = sim.watch; // the recorder's
    sim.watch = (h) => { before?.(h); this.heard(h); };
  }

  /** What a person writes. @param who "economy" and so on, or "" for all. A general that the text begins with goes before that, unless the sentence is about it. @param here what "here" and "these" mean now. "All: …" is for all, whoever is chosen. @returns whom the text names when it is only a name: that is no order, and nothing is written */
  tell(who: string, text: string, here = ""): General | "all" | undefined {
    const every = /^\s*all(?:\s*[:,]\s*(.*)|\s*)$/is.exec(text);
    if (every) { if (!every[1]) return "all"; who = ""; text = every[1]; }
    const named = every ? undefined : this.generals.find((g) => { const rest = afterName(g.post.name, text); return rest !== undefined && !ABOUT_ONE.test(rest); }), words = named ? afterName(named.post.name, text)!.replace(/^[\s,.:;!?？؟…–—-]+/, "") : text;
    if (named && !words) return named;
    const whom = named ? [named] : this.generals.filter((g) => !who || g.role === who), able = whom.filter((g) => !g.spent), spent = whom.filter((g) => g.spent);
    this.write("me", whom.length === 1 ? whom[0]!.post.name : "all", words);
    if (spent.length) this.write("note", spent.map((g) => g.post.name).join(" and "), "can take no more orders: the turn limit is reached");
    for (const g of able) g.hear(words, here ? `${text} (${here})` : text);
  }
  /** The generals that a model means by this, each once, and what in it is nobody's name: "Tyr", "marshal", "war", "Njord and Tyr", "Njord, quartermaster" or "all". */
  whom(to: string): { whom: General[]; nobody: string[] } {
    const whom = new Set<General>(), nobody: string[] = [];
    for (const one of to.split(/,|&|\band\b/i).map((s) => s.trim())) {
      if (isNothing(one)) continue;
      const its = this.generals.filter((g) => ["all", g.post.name, g.post.title, g.post.id].some((n) => n.toLowerCase() === one.toLowerCase()));
      if (its.length) for (const g of its) whom.add(g); else nobody.push(one);
    }
    return { whom: [...whom], nobody };
  }
  /** Brings a request to each general it is for, and never to the one that asks. */
  pass(from: General, to: string, text: string): void {
    const { whom, nobody } = this.whom(to), others = whom.filter((g) => g !== from), able = others.filter((g) => !g.spent), lost = [...nobody, ...others.filter((g) => g.spent).map((g) => g.post.name)];
    for (const g of able) this.bring(from, g, text);
    if (lost.length || !able.length) this.unheard(from, lost.length ? lost : [to], text, whom.length + nobody.length > 1);
  }
  /** The same request again is left out, but not a "No." to something else that was asked since. */
  private bring(from: General, g: General, text: string): void {
    const { tick } = this.sim;
    this.passed = this.passed.filter((p) => tick - p.tick < AGAIN);
    const key = `${from.role} ${g.role}`, asked = isNothing(text) ? (this.passed.findLast((p) => p.key === `${g.role} ${from.role}`)?.n ?? 0) : 0;
    if (this.passed.some((p) => p.key === key && p.n > asked && alike(p.text, text))) return;
    this.passed.push({ key, text, tick, n: ++this.asked });
    this.write("ask", `${from.post.name} to ${g.post.name}`, tidy(text, 300));
    from.request(g, text);
  }
  /** A request that these cannot take: whoever leads hears it. The one that asked is told why with nobody over them, or when it named several. */
  unheard(from: General, to: string[], text: string, several = false): void {
    const { leader } = this, others = this.generals.filter((o) => o !== from).map((o) => o.post.name).join(" or "), instead = leader && `so ${leader.called} has it`;
    if (leader) from.tell(text, upTo(40, to.filter((one) => !/commander|top general/i.test(one) && !this.whom(one).whom.includes(from)).join(" and "))); // the leader itself, or the one that asks, needs no name
    if (!leader || several) for (const one of to) {
      const g = this.whom(one).whom.find((o) => o.spent);
      from.brain.warn(`ask ${one || JSON.stringify(text.slice(0, 60))}: ${g ? `${g.post.name} has no turns left and does nothing more, ${instead ?? "so do without"}` : `${instead ? `there is no such general, ${instead}. ` : ""}"to" is ${others}`}`);
    }
  }
  /** What the opponent writes to generals with nobody over them. */
  hear(text: string): void {
    const g = this.generals.find((o) => o.speaks);
    this.write("theirs", "", text);
    if (!g || g.spent) return;
    this.rec?.said(g, text.slice(0, 300));
    g.brain.inbox.push(text.slice(0, 300));
  }
  write(kind: StaffLine["kind"], who: string, text: string, more: Pick<StaffLine, "idle" | "open"> = {}): void { this.log.push({ kind, who, text, at: this.sim.time, ...more }); if (this.log.length > 200) this.log.splice(0, 60); }

  // -------------------------------------------------------------------- units

  /** An order that comes from no model and no rule takes the units it is given to. The upgrade of one that can walk does not: it goes on with its work meanwhile, so its general goes on leading it. */
  private heard(h: Happening): void {
    if (h.e !== "command" || h.player !== this.side || h.from || h.answer !== null) return;
    if ("factory" in h.cmd && this.sim.get(h.cmd.factory)?.def.cls !== "building") return;
    for (const id of h.took ?? ("units" in h.cmd ? h.cmd.units : [h.cmd.factory])) this.hand.set(id, this.sim.tick);
  }
  /** The general whose part of the side it is, also when that one leads nobody any more. */
  owner(u: Unit): General | undefined { return u.owner === this.side ? this.generals.find((g) => g.post.owns(u)) : undefined; }
  /** Does one of them lead that part of the side? */
  has(role: RoleId): boolean { return this.generals.some((g) => g.role === role); }
  /** Who would lead it, if nobody had taken it. */
  private of(u: Unit): General | undefined { const g = this.owner(u); return g?.spent ? undefined : g; }
  /** The general who leads it, "you" when it has been taken from one, or "" when none would. */
  whose(u: Unit): string { const g = this.of(u); return !g ? "" : this.hand.has(u.id) ? "you" : g.post.name; }
  /** How many have been taken from a general. */
  get taken(): number { let n = 0; for (const id of this.hand.keys()) { const u = this.sim.get(id); if (u && this.of(u)) n++; } return n; }
  giveBack(): void { this.hand.clear(); }
  private fromHome(p: { x: number; z: number }): number { const { starts, size } = this.sim.map, home = starts[this.side]!; return Math.hypot(p.x - home.x, p.z - home.z) / sectorSide(size); }
  /** Why a general may not give a unit an order (see `Part`). */
  bar(role: Role, u: Unit, to?: { x: number; z: number }): string | null {
    if (!role.owns(u)) return NOT_YOURS;
    if (this.hand.has(u.id)) return `follows ${this.leader!.called} now`;
    return to && isCommander(u.def) && this.fromHome(to) > NEAR ? "the Jarl stays within two sectors of home: send an engineer" : null;
  }

  tick(): void {
    const { sim } = this;
    if (sim.tick % 10 === 0) this.watch.note();
    for (const [id, at] of this.hand) {
      const u = sim.get(id);
      if (!u || u.dead) this.hand.delete(id);
      else if (u.orders.length || (u.def.cls === "building" && (u.making || u.queue.length))) this.hand.set(id, sim.tick);
      else if (!fighting(u) && sim.tick - at >= BACK && !(isCommander(u.def) && this.fromHome(u) > NEAR)) this.hand.delete(id);
    }
    if (!sim.over) this.sendHome();
    for (const g of this.generals) g.tick();
  }
  /** The match is lost with the Jarl, so a general's stays near home: also one that was given back too far out, or has followed something. */
  private sendHome(): void {
    const { sim, side } = this, jarl = sim.commander(side), g = jarl && this.of(jarl), home = sim.map.starts[side]!, way = jarl?.orders[0];
    if (!jarl || !g || this.hand.has(jarl.id) || this.fromHome(jarl) <= FAR || (way?.t === "move" && way.x === home.x && way.z === home.z)) return;
    sim.issue(side, { c: "order", units: [jarl.id], order: { t: "move", ...home } }, { rule: "the Jarl stays near home", role: g.role });
    g.brain.warn("the Jarl was too far out, so the game has sent it home: it stays within two sectors of home, send an engineer");
  }
  /** In every frame in which the match stands still, for generals under a person. */
  inPause(): void { for (const g of this.generals) g.inPause(); }
  close(): void { for (const g of this.generals) g.close(); }
}
