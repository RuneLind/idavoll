import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { glance } from "../src/record/glance.ts";
import { readLog, type Contestant, type Line, type Seat, type Settled } from "../src/record/log.ts";
import { Recorder } from "../src/record/recorder.ts";
import { called, filterOrders, filterTurns, marksOf, memberName, saidIn, seatName, tell, turnKey, type Story } from "../src/record/story.ts";
import { Sim } from "../src/sim/sim.ts";
import { GENERALS, LED, MODEL, PERSON, UNLED, person, staffs, stage } from "./generals.ts";
import { Doc, El } from "./page.ts";
import { side as led } from "./sides.ts";
import { camp } from "./staff.ts";

const browser = { devicePixelRatio: 1, CSS: { escape: (t: string) => t }, HTMLInputElement: class {}, document: new Doc(), ResizeObserver: class { constructor(private seen: () => void) {} observe(e: El) { sized.push([e, this.seen]); } } }, sized: [El, () => void][] = [];
beforeAll(() => { Object.assign(globalThis, browser); });
afterAll(() => { for (const k of Object.keys(browser)) delete (globalThis as Record<string, unknown>)[k]; }); // other test files share this process

const PLAYED = person().log(), STAFFS = staffs().log(), read = (log: string) => tell(readLog(log)), S = read(PLAYED), T = read(STAFFS);
/** The log up to the last line of a tick, as it was while the match was played. */
const upTo = (log: string, tick: number) => log.split("\n").filter((l) => l && (JSON.parse(l) as Line).tick <= tick).join("\n") + "\n";
const turn = (s: Story, side: number, role: string | undefined, n: number) => s.turns.find((t) => t.side === side && t.role === role && t.turn === n)!;

describe("a log with several models on a side", () => {
  test("the same turn number of each stays its own, with its own answer and orders", () => {
    const plan = (t: Story["turns"][number]) => saidIn(t.text).plan;
    expect(S.turns.filter((t) => t.turn === 1).map((t) => [seatName(S, t), plan(t), t.asked.map((a) => `${a.text}: ${a.got}`)])).toEqual([
      ["Njord, Fjord (Sonnet 5.6)", "power first", ["build solar by #4 at home: taken", "build castle at home: refused"]], ["Bragi, Fjord (Haiku 5.5)", "look around", ["move by #5 at H8: taken"]],
      ["Tyr, Fjord (Opus 5.6)", "tanks", ["produce 2 tank by #3: taken", "attack by #6 at H8: taken"]], ["Ember (Opus 5.6)", "build up", ["build solar by #2 at home: taken"]],
    ]);
  });
  test("two turns of the same number and tick have keys of their own", () => { expect(S.turns.filter((t) => t.turn === 1).map(turnKey)).toEqual(["0 economy 1 10", "0 scouting 1 10", "0 war 1 10", "1 1 10"]); });
  test("each order has the one who gave it, and a general's is one of a model also on the side of a person", () => {
    expect(S.orders.map((r) => [memberName(S, r), r.who, r.what, r.turn?.turn])).toEqual([
      ["Njord", "model", "Build Solar array", 1], ["Njord", "model", "build castle at home", 1], ["Bragi", "model", "Move to", 1], ["Tyr", "model", "Make 2 Huskarl", 1], ["Tyr", "model", "Attack towards", 1],
      ["Opus 5.6", "model", "Build Solar array", 1], ["You", "person", "Stop", undefined], ["Njord", "model", "Move to", undefined],
    ]);
  });
  test("an order by a rule of the game has the reason", () => { expect(S.orders.filter((r) => r.rule !== undefined).map((r) => [r.role, r.rule, r.turn])).toEqual([["economy", "the Jarl may not go far from home", undefined]]); });
  test("what was said to a general stands with the report after it, with who said it and what became of an order", () => {
    expect(turn(S, 0, "war", 2).heard).toEqual([
      { tick: 20, by: "economy", text: "one engineer, please" }, { tick: 30, by: "lead", n: 1, text: "hold the line", over: { tick: 60, how: "calledOff" } }, { tick: 30, by: "lead", n: 2, text: "how many tanks have we?", over: { tick: 60, how: "answered" } },
    ]);
    expect([turn(S, 0, "economy", 1).heard, turn(S, 0, "scouting", 2).heard].flat().map((h) => [h.text, h.over])).toEqual([["take the north", { tick: 55, how: "done" }], ["find their base", { tick: 60, how: "pushedOut" }]]);
    expect(turn(S, 1, undefined, 2).heard).toEqual([{ tick: 30, text: "give up" }]);
    expect(S.models.find((m) => m.role === "economy")!.unheard.map((h) => h.text)).toEqual(["well done"]);
  });
  test("at the end each has what it was thinking about, or had answered too late", () => {
    expect(S.turns.filter((t) => t.why || t.unused).map((t) => [t.role, t.turn, t.why ?? t.unused])).toEqual([["scouting", 2, "the match was closed before it answered"], ["war", 2, "no answer within 90 s"], ["war", 3, "the match ended first"]]);
    expect(T.turns.filter((t) => t.why).map((t) => `${t.side} ${t.role}`)).toEqual(["0 undefined", "0 economy", "0 scouting", "0 war", "1 economy", "1 scouting", "1 war"]);
  });
  test("a new conversation is that of the general it was written for", () => {
    const at = PLAYED.split("\n").findIndex((l) => l.includes('"tick":40,"e":"report"')), lines = PLAYED.trim().split("\n"), s = read([...lines.slice(0, at), JSON.stringify({ tick: 40, e: "conversation", side: 0, role: "scouting", turn: 2, why: "it was long" }), ...lines.slice(at)].join("\n") + "\n");
    expect(s.turns.map((t) => t.fresh).filter(Boolean)).toEqual([]); // the report after it is that of Njord
    expect(read(PLAYED.replace('{"tick":40,"e":"report","side":0,"role":"war"', '{"tick":40,"e":"conversation","side":0,"role":"war","turn":2,"why":"it was long"}\n$&')).turns.filter((t) => t.fresh).map((t) => [t.role, t.turn, t.fresh])).toEqual([["war", 2, "it was long"]]);
  });
  test("the cost is for each model, and for a side the sum of its models", () => {
    const usd = (n: number | null) => n?.toFixed(3);
    expect(S.models.map((m) => [m.side, m.role, usd(m.cost), m.tokens!.in])).toEqual([[0, "economy", "0.020", 2000], [0, "scouting", "0.010", 1000], [0, "war", "0.022", 2000], [1, undefined, "0.020", 2000]]);
    expect(S.sides.map((p) => usd(p.cost))).toEqual(["0.052", "0.020"]);
    expect(usd(glance(PLAYED)!.cost)).toBe("0.072");
  });
  test("one can look for the orders of a side, of one general, or of the person alone, and for turns with something said before them", () => {
    const n = (role?: string | null) => filterOrders(S, { side: 0, role }).length;
    expect([n(), n("economy"), n("scouting"), n("war"), n(null)]).toEqual([7, 3, 1, 2, 1]);
    expect(filterTurns(S, { state: "told" }).map((t) => [t.side, t.role, t.turn])).toEqual([[0, "economy", 1], [0, "scouting", 2], [0, "war", 2], [1, undefined, 2]]);
    expect(filterTurns(T, { side: 0, role: null }).map((t) => t.role)).toEqual([undefined, undefined]);
  });
  test("a mark in the line of time names the general who was refused", () => { expect(marksOf(S).map((m) => m.text)).toEqual(["Njord of Fjord was refused “build castle at home”: no structure called \"castle\""]); });
  test("a mark for an order by a rule names whom the game gave it for", () => {
    const s = stage([PERSON, MODEL]), { tank } = s.units[0]; s.sim.issue(0, { c: "order", units: [tank.id], order: { t: "guard", target: tank.id } }, { rule: "stay", role: "war" }); s.rec.close();
    expect(marksOf(read(s.log())).map((m) => m.text.split(" “")[0])).toEqual(["The game, for Tyr of Fjord, was refused"]);
  });
  test("a side is called by who leads it, or by its own name when nobody does", () => {
    expect([PERSON, MODEL, LED, UNLED, { ...LED, generals: [] }].map(called)).toEqual(["You with generals", "Opus 5.6", "Opus 5.6 with generals", "Three generals", "Opus 5.6"]);
    expect(glance(STAFFS)!.players.map(called)).toEqual(["Opus 5.6 with generals", "Three generals"]);
  });
});

test("the lines of a model with no role are as they were before there were any", () => {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), rec = new Recorder(sim, { version: "", seed: 7, wait: false, players: [MODEL, MODEL] }), from = rec.log.size, one = { side: 1 };
  rec.brief(one, "b"); rec.said(one, "hi"); rec.report(one, 1, "r"); rec.answer(one, 1, { text: "{}", ms: 1, inTokens: 2, outTokens: 3, costUsd: null, fresh: "it was long" });
  sim.issue(1, { c: "stop", units: [2] }, { turn: 1, order: 0 });
  rec.orders(one, 1, [], []); rec.report(one, 2, "r"); rec.failed(one, 2, "no", { ms: 4 }); rec.failed(one, undefined, "no server");
  expect(new TextDecoder().decode(rec.log.from(from)).trim().split("\n")).toEqual([
    '{"tick":0,"e":"brief","side":1,"text":"b"}', '{"tick":0,"e":"said","to":1,"text":"hi"}', '{"tick":0,"e":"report","side":1,"turn":1,"text":"r"}', '{"tick":0,"e":"conversation","side":1,"turn":1,"why":"it was long"}',
    '{"tick":0,"e":"answer","side":1,"turn":1,"text":"{}","ms":1,"inTokens":2,"outTokens":3,"costUsd":null}', '{"tick":0,"e":"command","side":1,"cmd":{"c":"stop","units":[2]},"from":{"turn":1,"order":0}}',
    '{"tick":0,"e":"orders","side":1,"turn":1,"orders":[]}', '{"tick":0,"e":"report","side":1,"turn":2,"text":"r"}', '{"tick":0,"e":"failed","side":1,"turn":2,"why":"no","ms":4}', '{"tick":0,"e":"failed","side":1,"why":"no server"}',
  ]);
});

test("what an answer asks and says is over is read as far as it can be, whatever the model wrote there", () => {
  const said = (o: object) => { const { ask, done } = saidIn(JSON.stringify(o)); return [ask, done]; };
  expect(said({ ask: [{ to: "Tyr", text: "a scout" }], done: [1, 2] })).toEqual([[{ to: "Tyr", text: "a scout" }], [1, 2]]);
  expect(said({ ask: { to: "Tyr", text: "a scout" }, done: 3 })).toEqual([[{ to: "Tyr", text: "a scout" }], [3]]);
  expect(said({ ask: "a scout", done: "#4" })).toEqual([[{ to: undefined, text: "a scout" }], [4]]);
  expect(said({ ask: [{ to: 7, text: ["x"] }, { please: 1 }, null, ""], done: [{ n: 1 }, "all", null, true] })).toEqual([[{ to: "7", text: '["x"]' }, { to: undefined, text: '{"please":1}' }], ['{"n":1}', "all", "true"]]);
  for (const ask of ['[{"to":"Tyr","text":"a"},{"x":1}]', [[{ to: "Tyr", text: "a" }, { x: 1 }]]]) expect(said({ ask })[0]).toEqual([{ to: "Tyr", text: "a" }, { to: undefined, text: '{"x":1}' }]);
  for (const ask of ["none", "[]", {}, [{ to: "", text: "" }], [{ to: "none", text: "Nothing." }]]) expect(said({ ask })[0] ?? []).toEqual([]);
  expect(said({ ask: [], done: null })).toEqual([undefined, undefined]);
  expect(said({ ask: "Tyr: a scout", done: "1, 2" })).toEqual([[{ to: "Tyr", text: "a scout" }], [1, 2]]);
  expect(said({ ask: '{"to":"Tyr","text":"a scout"}', done: ["order 3", 1.5] })).toEqual([[{ to: "Tyr", text: "a scout" }], [3, 1.5]]);
});

describe("a role that the match did not begin with", () => {
  const long = "the keeper of all the gates and walls", at = PLAYED.split("\n").findIndex((l) => l.includes('"tick":40,"e":"report"')), lines = PLAYED.trim().split("\n");
  const odd = [{ e: "said", to: 0, role: long, by: "ghost", text: "boo" }, { e: "report", side: 0, role: long, turn: 1, text: "r" }, { e: "command", side: 0, cmd: { c: "stop", units: [1] }, from: { turn: 1, order: 0, role: long } }, { e: "settled", side: 0, role: "nobody", n: 1, how: "sung" }, { e: "settled", side: 0, role: "economy", n: 1, how: "sung to sleep, and then forgotten by all" }].map((l) => JSON.stringify({ tick: 40, ...l }));
  const log = [...lines.slice(0, at), ...odd, ...lines.slice(at).filter((l) => !l.includes('"done"}'))].join("\n") + "\n", s = read(log);
  test("neither ends the log nor loses its turn", () => {
    expect([s.whole, s.turns.length, s.turns.filter((t) => t.role === long).map((t) => [t.state, t.heard.map((h) => h.text)])]).toEqual([true, S.turns.length + 1, [["none", ["boo"]]]]);
    expect(s.orders.find((r) => r.role === long)).toMatchObject({ who: "model", what: "Stop" });
  });
  test("is called by its own text, cut short", async () => {
    const v = await page(log);
    expect(seatName(s, { side: 0, role: long })).toBe("the keeper of all the gates an, Fjord");
    expect(v.options("turns")).toContain("Fjord: the keeper of all the gates an"); expect(v.options("orders")).toContain("Fjord: only the keeper of all the gates an");
    v.open(0, long, 1); expect(v.said()).toEqual(["From ghost at 0:04: “boo”"]);
    v.open(0, "economy", 1); expect(v.said()).toEqual(["Order 1 from you at 0:00: “take the north”. “sung to sleep, and then forgot” at 0:04"]);
  });
});

describe("something said to a side with no role", () => {
  const YOU = { ...PERSON, generals: undefined }, SCRIPT = { name: "normal", who: "script" as const, incomeMul: 1 }, seats = (s: Story) => s.models.map((m) => [m.side, m.role]), generals = (side: number) => GENERALS.map(({ role }) => [side, role]);
  /** What was said to both sides before and after a line that names the model of the second. */
  const said = (players: Contestant[], name: (rec: Recorder) => void = () => {}) => { const { rec, log } = stage(players), both = (text: string) => { for (const side of [0, 1]) rec.said({ side }, text, { by: "economy" }); }; both("before"); name(rec); both("after"); rec.close(); return log(); };
  test("is for the model that leads it", () => {
    const s = read(said([MODEL, LED]));
    expect(seats(s)).toEqual([[0, undefined], [1, undefined], ...generals(1)]);
    expect(s.models.map((m) => m.unheard.map((h) => h.text))).toEqual([["before", "after"], ["before", "after"], [], [], []]);
  });
  test("makes no model of a person, of a script, or of generals that nobody leads", () => {
    expect(seats(read(said([PERSON, UNLED])))).toEqual([...generals(0), ...generals(1)]);
    expect(seats(read(said([YOU, SCRIPT])))).toEqual([]);
  });
  test("is for a leader that the match did not begin with once a line of its own has named it", () => {
    const who = { side: 1 }, ways: ((rec: Recorder) => void)[] = [(rec) => rec.brief(who, "b"), (rec) => rec.report(who, 1, "r"), (rec) => rec.failed(who, undefined, "no server")];
    for (const way of ways) { const s = read(said([PERSON, UNLED], way)), lead = s.models.filter((m) => m.role === undefined); expect(lead.map((m) => [m.side, m.said.map((h) => h.text)])).toEqual([[1, ["after"]]]); }
    const late = said([PERSON, UNLED], (rec) => { rec.report(who, 1, "r"); rec.answer(who, 1, { text: "{}", ms: 1, inTokens: 1, outTokens: 1, costUsd: null }); }).replace(/.*"e":"report".*\n/, "");
    expect(read(late).models.find((m) => m.role === undefined)!.said.map((h) => h.text)).toEqual(["after"]);
  });
  test("is on no page when no model leads it", async () => {
    const p = await page(said([PERSON, UNLED])), none = (await page(said([YOU, SCRIPT]))).v["turns"].box as unknown as El;
    expect(p.options("turns")).toEqual(["All models", "Fjord: Njord", "Fjord: Bragi", "Fjord: Tyr", "Ember: Njord", "Ember: Bragi", "Ember: Tyr"]);
    expect(none.textContent).toContain("No model played in this match"); expect(none.textContent).not.toContain("before");
    const { Matches } = await import("../src/ui/matches.ts"), m = new Matches(new El("main") as unknown as HTMLElement, () => false, () => undefined, () => {});
    await m["open"]("a file", async () => ({ log: said([YOU, SCRIPT]) }));
    expect((m["facts"] as unknown as El).textContent).not.toContain("no answers");
  });
});

test("an order in words ends once: the first line that says so counts, and the same number of another general is another order", () => {
  const ends = (...hows: Settled[]) => { const { rec, until, log } = stage([PERSON, MODEL]), [war, economy] = ["war", "economy"].map((role) => ({ side: 0, role })) as [Required<Seat>, Required<Seat>]; for (const who of [war, economy]) rec.said(who, "go", { by: "lead", n: 1 }); hows.forEach((how, i) => { until(10 + i * 40); rec.settled(war, 1, how); }); rec.settled(economy, 1, "answered"); rec.close(); return read(log()).models.filter((m) => m.said.length).map((m) => m.said[0]!.over); };
  expect(ends("done", "calledOff")).toEqual([{ tick: 50, how: "answered" }, { tick: 10, how: "done" }]);
  expect(ends("calledOff", "done", "done")).toEqual([{ tick: 90, how: "answered" }, { tick: 10, how: "calledOff" }]);
});

describe("a command given while an answer is carried out", () => {
  /** The answer of Tyr, with something else after that many of its commands: all orders, and how many commands each order of the turn has. */
  const mixed = (after: number, orders: (u: ReturnType<typeof stage>["units"][0]) => object[], other: "rule" | "person" | "Bragi" | "none" = "rule") => {
    const s = stage([PERSON, MODEL]), { sim, rec } = s, u = s.units[0], tyr = s.model({ side: 0, role: "war" }), bragi = s.model({ side: 0, role: "scouting" }), issue = sim.issue.bind(sim);
    s.until(10); tyr.report(); bragi.report(); s.until(20);
    tyr.answers({ orders: orders(u) }); bragi.answers({ orders: [{ do: "stop", who: `#${u.scout.id}` }, { do: "build", what: "castle" }] });
    let n = -1;
    const then = () => { if (++n !== after || other === "none") return; if (other === "Bragi") bragi.obeys(); else issue(0, { c: "stop", units: [u.brokk.id] }, other === "rule" ? { rule: "stay", role: "economy" } : undefined); };
    sim.issue = (...a) => { const err = issue(...a); then(); return err; };
    then(); tyr.obeys(); rec.close();
    const log = s.log(), told = read(log), turn = told.turns.find((t) => t.role === "war")!;
    expect(told.orders.flatMap((r) => (r.cmd ? [r.line] : []))).toEqual(log.split("\n").flatMap((l, i) => (l.includes('"e":"command"') ? [i] : [])));
    for (const [place, a] of turn.asked.entries()) for (const r of a.rows) expect([r.turn, r.place, r.got, r.why]).toEqual([turn, place, a.got, a.why]);
    return [told.orders.map((r) => (r.rule ? "rule" : r.role === undefined ? "person" : `${r.role === "war" ? "" : "Bragi "}${r.place} ${r.what}: ${r.got}`)), turn.asked.map((a) => a.rows.length)];
  };
  const two = ({ tank, factory }: ReturnType<typeof stage>["units"][0]) => [{ do: "attack", who: `#${tank.id}`, where: "H8" }, { do: "produce", who: `#${factory.id}`, what: "tank", count: 1 }], A = "0 Attack towards: taken", B = "1 Make 1 Huskarl: taken";
  test("stands where it was given, before, between or after those of the answer", () => {
    for (const other of ["rule", "person"] as const) expect([0, 1, 2].map((n) => mixed(n, two, other))).toEqual([[[other, A, B], [1, 1]], [[A, other, B], [1, 1]], [[A, B, other], [1, 1]]]);
  });
  test("leaves each order all of its commands and its verdict, though the match said something else to them", () => {
    const orders = (u: Parameters<typeof two>[0]) => [{ do: "cancel", who: `#${u.factory.id}`, what: "tank", count: 1 }, { do: "produce", who: `#${u.factory.id},#${u.jarl.id}`, what: "tank", count: 2 }, { do: "move", who: `#${u.scout.id},#${u.tank.id}`, where: "H8" }];
    const own = ["0 Call off 1 Huskarl: refused", "1 Make 2 Huskarl: part", "1 Make 2 Huskarl: part", "2 Move to: taken"];
    for (const n of [0, 1, 2, 3, 4]) expect(mixed(n, orders)).toEqual([own.toSpliced(n, 0, "rule"), [1, 2, 1]]);
  });
  test("leaves an order that became no command at its place, before the next one that did", () => {
    const castle = { do: "build", what: "castle", where: "home" }, orders = (u: Parameters<typeof two>[0]) => [castle, two(u)[0]!, castle, two(u)[1]!, castle], no = (n: number) => `${n} build castle at home: refused`, A = "1 Attack towards: taken", B = "3 Make 1 Huskarl: taken", made = [0, 1, 0, 1, 0];
    expect(mixed(0, orders, "none")).toEqual([[no(0), A, no(2), B, no(4)], made]);
    expect([0, 1, 2].map((n) => mixed(n, orders))).toEqual([[["rule", no(0), A, no(2), B, no(4)], made], [[no(0), A, "rule", no(2), B, no(4)], made], [[no(0), A, no(2), B, "rule", no(4)], made]]);
    expect(mixed(1, orders, "Bragi")).toEqual([[no(0), A, "Bragi 0 Stop: taken", "Bragi 1 build castle: refused", no(2), B, no(4)], made]);
  });
  test("of the first recordings, which counted only the orders that could be read, still finds its order, and one that no order has stands last", () => {
    const cmd = (order: number, id: number) => ({ e: "command", side: 1, cmd: { c: "stop", units: [id] }, from: { turn: 1, order } }), odd = { order: "dance", got: "unreadable", why: "no" }, stop = { order: { do: "stop" }, got: "taken" };
    const [first] = readLog(PLAYED).lines as [Extract<Line, { e: "match" }>], old = { ...first, types: { tank: { name: "Huskarl" } } };
    const s = read([old, { e: "report", side: 1, turn: 1, text: "r" }, cmd(0, 1), cmd(1, 2), cmd(2, 3), { e: "orders", side: 1, turn: 1, orders: [odd, stop, stop, odd] }].map((l) => `${JSON.stringify({ tick: 0, ...l })}\n`).join(""));
    expect(s.orders.map((r) => [r.place, r.what, r.units[0]])).toEqual([[0, "dance", undefined], [1, "Stop", 1], [2, "Stop", 2], [3, "dance", undefined], [undefined, "Stop", 3]]);
  });
});

/** The page of a match, what one does there and what one reads. */
async function page(log: string) {
  const { MatchView } = await import("../src/ui/match.ts"), v = new MatchView(read(log)), turns = v["turns"], orders = v["orders"], one = turns["page"] as unknown as El, view = (of: "turns" | "orders") => (of === "turns" ? turns : orders) as unknown as Record<"sidePick" | "statePick", El> & { rows: { box: El; paint(): void } }, texts = (e: unknown, what: string) => (e as El).querySelectorAll(what).map((k) => k.textContent);
  /** Chooses by the text one reads. */
  const pick = (of: "turns" | "orders", text: string, which: "sidePick" | "statePick" = "sidePick") => { const box = view(of)[which]; box.value = box.children.find((o) => o.textContent === text)!.value; box.onchange!(); };
  const rows = (of: "turns" | "orders") => { const r = view(of).rows; r.box.clientHeight = 5000; r.paint(); return texts(r.box, "div").slice(1); };
  return {
    v, one, pick, rows, texts, options: (of: "turns" | "orders") => view(of).sidePick.children.map((o) => o.textContent),
    open: (side: number, role: string | undefined, n: number, place?: number) => { v["over"]("Turns", () => turns.open(turn(v.s, side, role, n), place)); },
    /** The page of what a model was told at the start. */
    start: (side: number, role?: string) => { turns["draw"](turns["items"].find((t) => "start" in t && t.side === side && t.role === role)); return [one.querySelector("h3")!.textContent, ...texts(one, ".facts"), one.querySelector("pre")!.textContent]; },
    head: () => one.querySelector("h3")!.textContent, said: () => texts(one, ".said"),
    /** The headings in an answer, and what stands under each. */
    answer: () => { const all: string[][] = []; for (const k of one.querySelector(".answer")!.children) if (k.tag === "h5") all.push([k.textContent]); else if (k.tag === "p") all.at(-1)!.push(k.textContent); return all; },
  };
}

describe("the page of a match with generals", () => {
  test("the turns say whose they are, and each model has a start of its own", async () => {
    const p = await page(PLAYED);
    expect(p.options("turns")).toEqual(["All models", "Fjord: Njord", "Fjord: Bragi", "Fjord: Tyr", "Ember: Opus 5.6"]);
    expect(p.rows("turns").slice(0, 8)).toEqual(["StartFjord: NjordWhat it was told", "StartFjord: BragiWhat it was told", "StartFjord: TyrWhat it was told", "StartEmberWhat it was told", "0:01Fjord: Njord11 refused", "0:01Fjord: Bragi11 order", "0:01Fjord: Tyr12 orders", "0:01Ember11 order"]);
    p.pick("turns", "Fjord: Tyr"); expect(p.rows("turns")).toEqual(["StartFjord: TyrWhat it was told", "0:01Fjord: Tyr12 orders", "0:04Fjord: Tyr2failed", "0:07Fjord: Tyr3not used"]);
    p.pick("turns", "With something said to it", "statePick"); expect(p.rows("turns")).toEqual(["0:04Fjord: Tyr2failed"]);
  });
  test("the start of a general has its effort, tokens and price, and nothing of what only a leader is told", async () => {
    const p = await page(PLAYED);
    expect(p.start(0, "war")).toEqual(["What Tyr, Fjord (Opus 5.6), was told at the start", "Effort: medium", "In the whole match: at least 2,000 tokens in, 100 out, $0.0220", "You are war."]);
    expect(p.start(1)).toEqual(["What Ember (Opus 5.6) was told at the start", "Effort: low, reports every 5 seconds, with no orders about how to play", "In the whole match: 2,000 tokens in, 100 out, $0.0200", "You are the commander."]);
    expect((await page(STAFFS)).start(0, "war")[1]).toBe("Effort: medium"); // how often the top general gets a report is not told of its generals
  });
  test("a turn says who told the general what, and what became of each order in words", async () => {
    const p = await page(PLAYED);
    p.open(0, "economy", 1); expect([p.head(), ...p.said()]).toEqual(["Turn 1 of Njord, Fjord (Sonnet 5.6)", "Order 1 from you at 0:00: “take the north”. Done at 0:05"]);
    p.open(0, "war", 2); expect(p.said()).toEqual(["From Njord at 0:02: “one engineer, please”", "Order 1 from you at 0:03: “hold the line”. Called off at 0:06", "Order 2 from you at 0:03: “how many tanks have we?”. Answered at 0:06"]);
    p.open(0, "scouting", 2); expect(p.said()).toEqual(["Order 1 from you at 0:03: “find their base”. Pushed out by newer orders at 0:06"]);
    p.open(0, "economy", 2); expect(p.said()).toEqual(["Order 2 from you at 0:08, after its last report, so it never got it: “well done”"]);
    p.open(1, undefined, 2); expect([p.head(), ...p.said()]).toEqual(["Turn 2 of Ember (Opus 5.6)", "Said to it at 0:03: “give up”"]);
  });
  test("an answer says whom the general speaks to and asks, and which orders it says are over", async () => {
    const p = await page(PLAYED);
    p.open(0, "economy", 1); expect(p.answer()).toEqual([["Plan", "power first"], ["Says to you", "On my way north.", "(the game did not show it to you)"], ["Asks Tyr", "one engineer, please"], ["Asks Heimdall", "watch the gate"]]);
    p.open(0, "economy", 2); expect(p.answer().at(-1)).toEqual(["Orders that it says are over", "1: “take the north”", "7, which is no order of its own"]);
    p.open(0, "scouting", 1); expect(p.answer()).toEqual([["Plan", "look around"], ["Asks Tyr", "a scout"], ["Orders that it says are over", "none yet"]]);
    p.open(1, undefined, 1); expect(p.answer().at(-1)).toEqual(["Says to the opponent", "Hello there."]);
  });
  test("whoever leads the generals is named, and not called a commander, which is a unit", async () => {
    const orders = (log: string) => page(log).then((p) => { p.open(0, "war", 2); return p.said(); }), says = (log: string, side = 0) => page(log).then((p) => { p.open(side, "economy", 1); return p.answer().find(([h]) => h!.startsWith("Says"))![0]; });
    const plain = (log: string) => log.replaceAll('"by":"lead","n":1', '"by":"lead"'), named = PLAYED.replace('"name":"You"', '"name":"Astrid"');
    expect((await orders(plain(PLAYED)))[1]).toStartWith("From you at 0:03: “hold the line”");
    expect([(await orders(named))[1], (await orders(plain(named)))[1], await says(named)]).toEqual(["Order 1 from Astrid at 0:03: “hold the line”. Called off at 0:06", "From Astrid at 0:03: “hold the line”", "Says to Astrid"]);
    expect((await orders(STAFFS))[0]).toBe("Order 1 from Opus 5.6 at 0:02: “go for their extractors”"); expect((await orders(plain(STAFFS)))[0]).toStartWith("From Opus 5.6 at 0:02: ");
    expect([await says(PLAYED), await says(STAFFS), await says(STAFFS, 1)]).toEqual(["Says to you", "Says to Opus 5.6", "Says"]);
    const other = stage([LED, PERSON]); other.rec.said({ side: 1, role: "war" }, "hold", { by: "lead", n: 1 }); other.model({ side: 1, role: "war" }).report(); other.rec.close();
    const far = await page(other.log()); far.open(1, "war", 1); expect(far.said()).toEqual(["Order 1 from you at 0:00: “hold”"]);
    // a log can have an order from a leader in a side that has none
    const odd = await page(STAFFS.replace('"by":"scouting"', '"by":"lead"')); odd.open(1, "war", 2); expect(odd.said()).toEqual(["Said to it at 0:02: “cover me”"]);
    for (const log of [PLAYED, STAFFS]) { const p = await page(log); for (const t of p.v["turns"]["items"]) { p.v["turns"]["draw"](t); expect(p.one.textContent).not.toContain("its commander"); } }
  });
  test("each list of choices has a name that says what it chooses, and \"All models\" only where a side has generals", async () => {
    const names = (p: Awaited<ReturnType<typeof page>>) => (["turns", "orders"] as const).map((of) => [(p.v[of] as unknown as { sidePick: El }).sidePick.ariaLabel, p.options(of)[0]]);
    for (const log of [PLAYED, STAFFS]) expect(names(await page(log))).toEqual([["Which model", "All models"], ["Who gave the order", "Both sides"]]);
    const s = stage([MODEL, MODEL]); for (const side of [0, 1]) s.model({ side }).report(); const early = await page(s.log()); expect(names(early)).toEqual([["Which model", "Both sides"], ["Who gave the order", "Both sides"]]);
    // read again, with a general that only an order names, and that is no model to choose
    s.sim.issue(0, { c: "stop", units: [s.units[0].tank.id] }, { rule: "r", role: "war" }); s.rec.close(); early.v.renew(read(s.log())); expect([early.options("turns").length, names(early)[0]]).toEqual([3, ["Which model", "All models"]]);
  });
  test("what was said to it has a name, and takes the focus with the Tab key only when it scrolls", async () => {
    const p = await page(PLAYED), heard = () => p.one.querySelector(".heard")!, what = () => { const { role, ariaLabel, tabIndex } = heard() as unknown as HTMLElement; return [role, ariaLabel, tabIndex]; };
    p.open(0, "war", 2); expect([p.said().length, ...what()]).toEqual([3, "region", "What was said to it", 0]);
    p.open(0, "scouting", 2); expect([p.said().length, ...what()]).toEqual([1, "region", "What was said to it", -1]);
    // the window grows until all of it is in sight, and gets small again
    p.open(0, "war", 2); const grown = () => { for (const [e, seen] of sized) if (e === p.one) seen(); return heard().tabIndex; }, high = heard().clientHeight;
    heard().clientHeight = 500; expect(grown()).toBe(-1); heard().clientHeight = high; expect(grown()).toBe(0);
  });
  test("what somebody wrote gets to the page with its line breaks, without those at the ends", async () => {
    const [say, plan, notes, ask, order] = ["say", "plan", "notes", "ask", "order"].map((w) => `${w} one\n${w} two\n\n${w} three`) as [string, string, string, string, string], s = stage([PERSON, MODEL]), tyr = s.model({ side: 0, role: "war" });
    s.rec.said({ side: 0, role: "war" }, `\n${order} \n`, { by: "lead", n: 1 }); tyr.report(); tyr.answers({ say: `${say}\n`, plan: `\n${plan}`, notes: ` ${notes} `, ask: [{ to: "Njord", text: `${ask}\n\n` }], done: [1], orders: [] }); tyr.obeys(); s.rec.close();
    const p = await page(s.log()); p.open(0, "war", 1);
    expect(p.said()).toEqual([`Order 1 from you at 0:00: “${order}”`]);
    expect(p.answer()).toEqual([["Plan", plan], ["Notes to itself", notes], ["Says to you", say, "(the game did not show it to you)"], ["Asks Njord", ask], ["Orders that it says are over", `1: “${order}”`]]);
  });
  test("what the game kept back from the person says so, and what it showed does not", async () => {
    const s = stage([PERSON, MODEL]), at = { side: 0, role: "war" }, tyr = s.model(at), turn = (say: string) => { tyr.report(); tyr.answers({ plan: "x", say, orders: [] }); tyr.obeys(); };
    turn("A missile_tower is up. "); s.rec.said({ side: 0 }, "A missile tower is up.", { by: "war" }); s.until(10); turn("Still here."); s.rec.said({ side: 0 }, "Tyr, more tanks", { by: "war" }); s.until(20); s.rec.close();
    const p = await page(s.log()), says = (n: number) => { p.open(0, "war", n); return p.answer().at(-1); };
    expect([says(1), says(2)]).toEqual([["Says to you", "A missile_tower is up."], ["Says to you", "Still here.", "(the game did not show it to you)"]]);
  });
  test("against waves it speaks to whoever watches", async () => {
    const end = STAFFS.indexOf("\n"), p = await page(JSON.stringify({ ...JSON.parse(STAFFS.slice(0, end)), waves: { ways: 1 } }) + STAFFS.slice(end));
    p.open(1, "war", 1); expect(p.answer().at(-1)).toEqual(["Says to whoever watches", "All is well."]);
  });
  test("the story of a unit says for whom the game gave an order", async () => {
    const p = await page(PLAYED), { v } = p, { orders, units } = v["s"], jarl = [...units.values()].find((u) => u.id === orders[7]!.units[0])!; v["units"]["tell"](jarl);
    expect(p.texts(v["units"]["story"], "button")).toContain("The game, for Njord: Order");
  });
  test("a top general hears from its generals and from the opponent, and generals that nobody leads have no commander", async () => {
    const p = await page(STAFFS);
    expect(p.options("turns")).toEqual(["All models", "Fjord: Opus 5.6", "Fjord: Njord", "Fjord: Bragi", "Fjord: Tyr", "Ember: Njord", "Ember: Bragi", "Ember: Tyr"]);
    p.pick("turns", "Fjord: Opus 5.6"); expect(p.rows("turns")).toEqual(["StartFjord: Opus 5.6What it was told", "0:01Fjord: Opus 5.61no orders", "0:03Fjord: Opus 5.62failed"]);
    p.open(0, undefined, 2); expect(p.said()).toEqual(["From Tyr at 0:02: “All is well.”", "From the opponent at 0:02: “you will lose”"]);
    p.open(1, "war", 2); expect(p.said()).toEqual(["From Bragi at 0:02: “cover me”"]);
    p.open(1, "war", 1); expect(p.answer().at(-1)).toEqual(["Says to the opponent", "All is well."]); p.open(1, "economy", 1); expect(p.answer().at(-1)).toEqual(["Says", "All is well."]);
    p.open(0, "war", 1); expect(p.answer().at(-1)).toEqual(["Says to Opus 5.6", "All is well."]);
  });
  test("what a top general tells and calls off is read as its orders, with whom they are for", async () => {
    const lines = STAFFS.trim().split("\n").map((l) => JSON.parse(l)), one = lines.find((l) => l.e === "answer" && l.side === 0 && l.role === undefined);
    one.text = JSON.stringify({ plan: "two ways", tell: [{ to: "Tyr", text: "hold F7" }, { to: "all", text: "be quick" }], callOff: [{ to: "Njord", n: 9 }] });
    const p = await page(lines.map((l) => JSON.stringify(l)).join("\n") + "\n"); p.pick("turns", "Fjord: Opus 5.6"); expect(p.rows("turns")[1]).toBe("0:01Fjord: Opus 5.613 in words");
    p.open(0, undefined, 1); expect(p.answer()).toEqual([["Plan", "two ways"], ["Calls off", "Njord, order 9"], ["Tells Tyr", "hold F7"], ["Tells all", "be quick"]]);
    expect(p.texts(p.v["turns"]["page"], ".quiet")).toEqual(["Its orders are in words, to its generals. What it answered has them."]);
  });
  test("the list of orders says who gave each, and can be narrowed to one of them", async () => {
    const p = await page(PLAYED), by = () => { p.rows("orders"); return p.texts(p.v["orders"]["rows"].box, ".by"); };
    expect(by()).toEqual(["Fjord: Njord", "Fjord: Njord", "Fjord: Bragi", "Fjord: Tyr", "Fjord: Tyr", "Ember: Opus 5.6", "Fjord: You", "Fjord: the game, for Njord"]);
    expect(p.options("orders")).toEqual(["Both sides", "Fjord: You with generals", "Fjord: only You", "Fjord: only Njord", "Fjord: only Bragi", "Fjord: only Tyr", "Ember: Opus 5.6"]);
    p.pick("orders", "Fjord: only You"); expect(by()).toEqual(["Fjord: You"]);
    p.pick("orders", "Fjord: only Tyr"); expect(by()).toEqual(["Fjord: Tyr", "Fjord: Tyr"]);
    p.pick("orders", "Ember: Opus 5.6"); expect(by()).toEqual(["Ember: Opus 5.6"]);
    expect((await page(STAFFS)).options("orders")).toEqual(["Both sides", "Fjord: Opus 5.6 with generals", "Fjord: only Opus 5.6", "Fjord: only Njord", "Fjord: only Bragi", "Fjord: only Tyr", "Ember: Three generals", "Ember: only Njord", "Ember: only Bragi", "Ember: only Tyr"]);
  });
  test("an order by a rule of the game says so, for whom and why, and one of a general says who", async () => {
    const p = await page(PLAYED), { orders } = p.v["s"], more = (r: number) => { p.v["orders"].open(orders[r]!); return p.texts(p.v["orders"]["more"], "p").slice(0, 2); };
    expect(p.rows("orders").at(-1)).toEndWith("Taken. A rule of the game: the Jarl may not go far from home");
    expect(more(7)).toEqual(["0:04 · Move to N3, from Fjord: the game, for Njord. Taken", "The game gave this order by a rule of its own: the Jarl may not go far from home"]);
    expect(more(3)).toEqual(["0:02 · Make 2 Huskarl, from Fjord: Tyr. Taken", "The model wrote: produce 2 tank by #3"]);
    expect(more(5)[0]).toBe("0:02 · Build Solar array in C14, from Ember. Taken");
  });
  test("a mark opens the turn of the right general, and a filter that hides it goes", async () => {
    const p = await page(PLAYED);
    p.pick("turns", "Fjord: Bragi"); p.v["open"](p.v["time"]["marks"][0]!);
    expect([p.head(), p.one.querySelector(".asked .on .text")!.textContent, (p.v["turns"]["sidePick"] as unknown as El).value]).toEqual(["Turn 1 of Njord, Fjord (Sonnet 5.6)", "build castle at home", ""]);
  });
  test("read again with more of it, it keeps the general chosen, the open turn and the places, and tells what is new", async () => {
    const p = await page(upTo(PLAYED, 40)), { v } = p, heard = () => p.one.querySelector(".heard")!;
    p.pick("turns", "Fjord: Tyr"); p.pick("turns", "With something said to it", "statePick"); p.pick("orders", "Fjord: only Tyr"); p.open(0, "war", 2);
    expect(p.said()[1]).toBe("Order 1 from you at 0:03: “hold the line”"); heard().scrollTop = 30; p.one.querySelector("pre")!.scrollTop = 50;
    v.renew(S);
    expect([p.head(), p.said()[1], heard().scrollTop, p.one.querySelector("pre")!.scrollTop]).toEqual(["Turn 2 of Tyr, Fjord (Opus 5.6)", "Order 1 from you at 0:03: “hold the line”. Called off at 0:06", 30, 50]);
    expect([p.rows("turns"), v["turns"]["sidePick"].value, v["orders"]["sidePick"].value]).toEqual([["0:04Fjord: Tyr2failed"], "0 war", "0 war"]);
  });
  test("read again, the list of turns stays where one has scrolled to, away from the open one", async () => {
    const p = await page(upTo(PLAYED, 40)), box = p.v["turns"]["rows"].box as unknown as El; box.clientHeight = 60;
    p.open(0, "war", 2); expect(box.scrollTop).toBeGreaterThan(200); box.scrollTop = 30; p.v.renew(S); expect(box.scrollTop).toBe(30);
  });
  test("read again, the order that was chosen is not looked for in the turn that comes instead of the open one", async () => {
    const p = await page(PLAYED), chosen = () => p.one.querySelector(".asked .on .text")?.textContent;
    p.pick("turns", "Answered", "statePick"); p.open(0, "war", 1, 0); expect([p.head(), chosen()]).toEqual(["Turn 1 of Tyr, Fjord (Opus 5.6)", "produce 2 tank by #3"]);
    p.v.renew(read(PLAYED.replace(/.*"e":"answer","side":0,"role":"war","turn":1,.*\n/, "")));
    expect([p.head(), chosen()]).toEqual(["Turn 1 of Njord, Fjord (Sonnet 5.6)", undefined]);
  });
  test("the start of a general stays open when the match is read again", async () => {
    const p = await page(upTo(PLAYED, 40)); p.start(0, "scouting"); p.v.renew(S);
    expect(p.head()).toBe("What Bragi, Fjord (Haiku 5.5), was told at the start");
  });
  test("a text keeps its place also when something is said to the model above it", async () => {
    const p = await page(upTo(PLAYED, 79)); p.open(0, "economy", 2); p.one.querySelector("pre")!.scrollTop = 50;
    expect(p.said()).toEqual([]); p.v.renew(S);
    expect([p.said().length, p.one.querySelector("pre")!.scrollTop]).toEqual([1, 50]);
  });
  test("one who scrolls what was said with the keys is still there in the next turn", async () => {
    const p = await page(PLAYED), { document: d } = browser; d.body.replaceChildren(p.v.box as unknown as El);
    p.open(0, "economy", 2); p.one.querySelector(".heard")!.focus(); p.open(0, "war", 2);
    expect(d.focused).toBe(p.one.querySelector(".heard")!);
  });
  test("a model that only a later line names can be chosen once the match is read again", async () => {
    const plain = readLog(PLAYED).lines.map((l) => (l.e === "match" ? { ...l, players: [{ ...PERSON, generals: undefined }, { ...MODEL, who: "person" as const, model: undefined }] } : l)), write = (lines: object[]) => read(lines.map((l) => `${JSON.stringify(l)}\n`).join("")), none = write(plain.slice(0, 1));
    const { MatchView } = await import("../src/ui/match.ts"), v = new MatchView(none), text = () => (v["turns"].box as unknown as El).textContent;
    expect(text()).toContain("No model played in this match"); v.renew(write(plain));
    expect(text()).not.toContain("No model played in this match"); expect((v["turns"]["sidePick"] as unknown as El).children.map((o) => o.textContent)).toContain("Fjord: war");
  });
  describe("when no turn fits what is chosen", () => {
    /** Beside the list: the heading of the turn, or all there is when there is none. */
    const beside = (p: Awaited<ReturnType<typeof page>>) => p.one.querySelector("h3")?.textContent ?? [p.v["turns"]["count"].textContent, ...p.one.querySelectorAll("p, button, pre, h4").map((e) => `${e.tag} ${e.className}: ${e.textContent}`)];
    const NONE = ["0 turns", "p quiet: No turn to read here."], TYR2 = "Turn 2 of Tyr, Fjord (Opus 5.6)", chosen = (p: Awaited<ReturnType<typeof page>>) => { p.rows("turns"); return p.texts(p.v["turns"]["rows"].box, ".on"); };
    test("none is shown, whatever one does there, and the one that was open is back when a choice has it again", async () => {
      const p = await page(PLAYED), { v } = p; p.open(0, "war", 2);
      p.pick("turns", "Failed", "statePick"); p.pick("turns", "Fjord: Njord"); expect(beside(p)).toEqual(NONE);
      for (const act of [() => v["go"](45), () => v.step(1), () => v.step(-1), () => { v["show"]("Units"); v["show"]("Turns"); }, () => v.renew(read(PLAYED))]) { act(); expect(beside(p)).toEqual(NONE); }
      p.pick("turns", "All models"); expect([beside(p), chosen(p)]).toEqual([TYR2, ["0:04Fjord: Tyr2failed"]]);
      p.pick("turns", "Fjord: Njord"); p.pick("turns", "Fjord: Bragi"); expect([beside(p), chosen(p)]).toEqual(["Turn 2 of Bragi, Fjord (Haiku 5.5)", ["0:04Fjord: Bragi2failed"]]);
    });
    test("what a model was told at the start is back too", async () => {
      const p = await page(STAFFS); p.start(0, "scouting");
      p.pick("turns", "With refused orders", "statePick"); expect(beside(p)).toEqual(NONE);
      p.v.renew(read(STAFFS)); p.pick("turns", "All turns", "statePick"); expect([beside(p), chosen(p)]).toEqual(["What Bragi, Fjord (Haiku 5.5), was told at the start", ["StartFjord: BragiWhat it was told"]]);
    });
    test("reading what is new shows the first that fits, or the one that was open when it does", async () => {
      for (const open of [1, 2]) {
        const p = await page(upTo(PLAYED, 40)); p.open(0, "war", open); p.pick("turns", "Fjord: Tyr"); p.pick("turns", "Failed", "statePick"); expect(beside(p)).toEqual(NONE);
        p.v.renew(read(upTo(PLAYED, 54))); expect(beside(p)).toEqual(NONE);
        p.v.renew(S); expect([beside(p), chosen(p)]).toEqual([TYR2, ["0:04Fjord: Tyr2failed"]]);
        p.pick("turns", "All turns", "statePick"); expect(beside(p)).toBe(TYR2);
      }
    });
    test("the first that fits has no order marked that was marked in the one before", async () => {
      const p = await page(upTo(PLAYED, 19)); p.v["turns"].open(turn(p.v.s, 0, "war", 1), 0); p.pick("turns", "With refused orders", "statePick"); expect(beside(p)).toEqual(NONE);
      p.v.renew(S); expect([beside(p), p.one.querySelector("li") !== null, p.one.querySelector(".asked .on")]).toEqual(["Turn 1 of Njord, Fjord (Sonnet 5.6)", true, null]);
    });
    test("an order still leads to its turn", async () => {
      const p = await page(PLAYED); p.pick("turns", "Failed", "statePick"); p.pick("turns", "Fjord: Njord");
      const orders = p.v["orders"]; orders.open(p.v.s.orders[2]!); (orders["more"] as unknown as El).querySelector(".go")!.onclick!({});
      expect([beside(p), (p.v["turns"]["statePick"] as unknown as El).value, chosen(p)]).toEqual(["Turn 1 of Bragi, Fjord (Haiku 5.5)", "", ["0:01Fjord: Bragi11 order"]]);
    });
    test("the keys go on in the list for one who was in the turn", async () => {
      const p = await page(PLAYED), { document: d } = browser; d.body.replaceChildren(p.v.box as unknown as El);
      p.open(0, "war", 1); p.pick("turns", "Fjord: Njord"); p.one.querySelector("pre")!.focus(); p.pick("turns", "Failed", "statePick");
      expect(beside(p)).toEqual(NONE); expect(d.focused).toBe(p.v["turns"]["rows"].box as unknown as El);
    });
  });
  test("a model that is chosen stays chosen when the first general of its side turns up", async () => {
    const s = stage([MODEL, MODEL]), opus = s.model({ side: 0 }), foe = s.model({ side: 1 }), round = (at: number, ...all: (typeof opus)[]) => { s.until(at); for (const m of all) { m.report(); m.answers({ orders: [{ do: "stop", who: `#${s.units[0].tank.id}` }] }); m.obeys(); } };
    round(10, opus, foe); round(20, opus, foe); s.until(30); const tyr = s.model({ side: 0, role: "war" }); round(30, tyr); round(40, tyr); s.rec.close();
    for (const side of ["Fjord", "Ember"]) {
      const p = await page(upTo(s.log(), 29)), { v } = p, what = (of: "turns" | "orders") => { const { sidePick: box, count } = v[of] as unknown as Record<"sidePick" | "count", El>; return [box.children.find((o) => o.value === box.value)?.textContent, count.textContent]; };
      expect(p.options("turns")).toEqual(["Both sides", "Fjord: Opus 5.6", "Ember: Opus 5.6"]);
      p.pick("turns", `${side}: Opus 5.6`); p.pick("orders", `${side}: Opus 5.6`); p.open(side === "Fjord" ? 0 : 1, undefined, 2);
      const was = [p.head(), what("turns")]; expect(was).toEqual([`Turn 2 of ${side} (Opus 5.6)`, [`${side}: Opus 5.6`, "2 turns"]]);
      v.renew(read(s.log())); expect(p.options("turns")).toEqual(["All models", "Fjord: Opus 5.6", "Fjord: war", "Ember: Opus 5.6"]);
      expect([p.head(), what("turns")]).toEqual(was); expect(what("orders")).toEqual([`${side}: Opus 5.6`, side === "Fjord" ? "4 orders" : "2 orders"]); // the orders of the whole side
    }
  });
  test("the header has what the models of each side cost together, and the list who played", async () => {
    const { Matches } = await import("../src/ui/matches.ts"), root = new El("main"), m = new Matches(root as unknown as HTMLElement, () => false, () => undefined, () => {});
    await m["open"]("a file", async () => ({ log: PLAYED }));
    expect([(m["title"] as unknown as El).textContent, (m["facts"] as unknown as El).textContent.split(" · ").at(-1)]).toEqual(["Fjord: You with generals against Ember: Opus 5.6", "Fjord $0.0520, Ember $0.0200, $0.0720 together"]);
    // a long name is cut in a narrow list, so it can be read by pointing at it
    const names = (m["line"]({ name: "m", state: "ready", glance: glance(STAFFS)! }) as unknown as El[])[2]!;
    expect([names.textContent, ...names.querySelectorAll("b").map((b) => b.title)]).toEqual(["Opus 5.6 with generals against Three generals", "Fjord: Opus 5.6 with generals", "Ember: Three generals"]);
    expect(names.title).toBe("Fjord: Opus 5.6 with generals against Ember: Three generals"); // or the second name is cut away, and there is nothing of it to point at
  });
});

describe("an order in words that came after the last turn of a general", () => {
  /** Tyr is at its last turn, and meanwhile it is told something. */
  const last = async (c: { g: ReturnType<typeof camp>["g"]; sim: Sim; on(n: number): Promise<void>; models: { war: { hold: boolean } }; let(who: "war"): Promise<void> }, told: () => unknown) => { c.models.war.hold = true; c.g("war").turns = c.sim.map.size.turns - 1; await c.on(5); told(); await c.on(10); await c.let("war"); await c.on(3); };
  test("has its end in the recording, and the page says that it never got it, also while the match goes on", async () => {
    const c = camp(["war"]); await last(c, () => c.staff.tell("war", "attack H8"));
    const said = async () => { const p = await page(c.log()); p.open(0, "war", 1); return p.said(); }, want = ["Order 1 from you at 0:00, after its last report, so it never got it: “attack H8”. It had its last turn at 0:01"];
    expect(await said()).toEqual(want); c.rec.close(); expect(await said()).toEqual(want);
    expect(readLog(c.log()).lines.filter((l) => l.e === "settled")).toMatchObject([{ side: 0, role: "war", n: 1, how: "late" }]);
  });
  test("is one that nobody got in the turn of the top general that gave it", async () => {
    const c = led({ roles: ["war"] }); c.models.top.next.push({ tell: [{ to: "Tyr", text: "attack H8" }] }); await last(c, () => {}); c.rec.close();
    const p = await page(c.log()); p.open(0, undefined, 1); expect(p.answer()).toEqual([["Tells Tyr", "attack H8", "Nobody got it. Tyr: it had its last turn before this came"]]);
    p.pick("turns", "Fjord: Opus 5.6"); expect(p.rows("turns")[1]).toEndWith("11 reached nobody");
  });
});

describe("the orders in words of a top general, as the match took them", () => {
  /** Its turn on the page, its row in the list, and the line in the log. */
  const turnOf = async (c: ReturnType<typeof led>, n: number, change = (log: string) => log) => { const log = change(c.log()), p = await page(log); p.pick("turns", "Fjord: Opus 5.6"); const row = p.rows("turns").find((r) => r.includes(`Opus 5.6${n}`))!.split(`Opus 5.6${n}`)[1]; p.open(0, undefined, n); return { row, answer: p.answer(), log }; };
  const TO = 'there is no such general, "to" is Njord, Tyr or "all"';
  test("say whom they did not reach and why, and only those that somebody got are counted", async () => {
    const c = led({ roles: ["economy", "war"] });
    c.models.top.next.push({ tell: [{ to: "Heimdall", text: "watch" }, { to: "Tyr" }, { to: "Tyr", text: "hold F7" }, { to: "Tyr", text: "Hold F7!" }, { to: "Njord and Odin", text: "take m4" }, "attack"], callOff: [{ to: "Tyr", n: 9 }, { to: "Tyr", n: "soon" }, { to: "nobody", n: 1 }] }, { callOff: [{ to: "Tyr", n: 1 }] }, { callOff: { to: "Tyr", n: 1 } });
    await c.on(320); c.rec.close(); const one = await turnOf(c, 1);
    expect(one.answer).toEqual([
      ["Calls off", "Tyr, order 9", "Nothing was called off. Tyr: no such order in force"], ["Calls off", '{"to":"Tyr","n":"soon"}', "Nothing was called off. It cannot be read"], ["Calls off", "nobody, order 1", 'Nothing was called off. It does not say whom, "to" is Njord, Tyr or "all"'],
      ["Tells Heimdall", "watch", `Nobody got it. Heimdall: ${TO}`], ["Tells Tyr", '{"to":"Tyr"}', "Nobody got it. It cannot be read"], ["Tells Tyr", "hold F7"], ["Tells Tyr", "Hold F7!", "Nobody got it. Tyr: your order 1 says so already, and stands"],
      ["Tells Njord and Odin", "take m4", `Not everybody got it. Odin: ${TO}`], ["Tells another general", "attack", 'Nobody got it. It does not say whom, "to" is Njord, Tyr or "all"'],
    ]);
    expect(one.row).toBe("2 in words"); const [two, three] = [await turnOf(c, 2), await turnOf(c, 3)];
    expect([two.row, two.answer, three.row, three.answer]).toEqual(["no orders", [["Calls off", "Tyr, order 1: “hold F7”"]], "no orders", [["Calls off", "Tyr, order 1: “hold F7”", "Nothing was called off. Tyr: it was over already"]]]);
  });
  test("say which of all has no turns left, and one that only such a general would get is not counted", async () => {
    const c = led({ roles: ["economy", "war"] }); c.g("war").turns = c.sim.map.size.turns - 1; await c.on(5); expect(c.g("war").spent).toBe(true);
    c.models.top.next.push({ tell: { to: "all", text: "come home" } }, { tell: "Tyr: attack" }); await c.on(215); c.rec.close();
    const turns = readLog(c.log()).lines.flatMap((l) => (l.e === "answer" && l.role === undefined && l.text.includes("tell") ? [l.turn] : [])), [all, tyr] = [await turnOf(c, turns[0]!), await turnOf(c, turns[1]!)];
    expect([all.row, all.answer]).toEqual(["1 in words", [["Tells all", "come home", "Not everybody got it. Tyr: it has no turns left"]]]); expect([tyr.row, tyr.answer]).toEqual(["1 reached nobody", [["Tells Tyr", "attack", "Nobody got it. Tyr: it has no turns left"]]]);
  });
  test("are in the log only for a top general that wrote some, and a recording without them reads as it did", async () => {
    const c = led({ roles: ["economy", "war"] }); c.models.top.next.push({ tell: [{ to: "Heimdall", text: "watch" }, { to: "Tyr", text: "hold F7" }], callOff: [{ to: "Tyr", n: 9 }] }); await c.on(230); c.rec.close();
    expect(c.lines("orders").filter((l) => !l.role).length).toBeGreaterThan(1); expect(c.lines("words")).toHaveLength(1);
    const old = await turnOf(c, 1, (log) => log.replace(/.*"e":"words".*\n/g, "")); expect([old.row, old.answer]).toEqual(["3 in words", [["Calls off", "Tyr, order 9"], ["Tells Heimdall", "watch"], ["Tells Tyr", "hold F7"]]]);
  });
  test("that cannot be read, or that only call something off, are not counted as orders", async () => {
    const c = led({ roles: ["war"] }); c.models.top.next.push({ tell: [{ to: "Tyr" }, { to: "Tyr", please: 1 }] }, { callOff: { to: "Tyr", n: 9 } }); await c.on(215); c.rec.close();
    expect((await turnOf(c, 1)).row).toBe("2 reached nobody"); expect((await turnOf(c, 2)).row).toBe("no orders");
    const p = await page(c.log()); p.open(0, undefined, 2); expect(p.texts(p.v["turns"]["page"], ".quiet")).toEqual(["It gave no orders."]);
  });
  test("in the same words as before are marked only where they came too late", async () => {
    const c = led({ roles: ["war"] }), again = { tell: { to: "Tyr", text: "attack H8" } }; c.models.top.next.push(again, again); c.models.war.next.push({}, { done: [1] });
    await c.on(20); expect(c.g("war").orders).toEqual([]); c.models.war.hold = true; c.g("war").turns = c.sim.map.size.turns - 1; c.staff.tell("war", "wait"); await c.on(200); await c.let("war"); await c.on(3); c.rec.close();
    expect([(await turnOf(c, 1)).answer, (await turnOf(c, 2)).answer]).toEqual([[["Tells Tyr", "attack H8"]], [["Tells Tyr", "attack H8", "Nobody got it. Tyr: it had its last turn before this came"]]]);
  });
  const PUSHED = "newer orders pushed this out before its next report", LAST = "it had its last turn before this came", nobody = (why: string) => `Nobody got it. Tyr: ${why}`;
  test("ten in the last turn of a general reached nobody, also those that the others pushed out", async () => {
    const c = led({ roles: ["war"] }), orders = Array.from({ length: 10 }, (_, i) => `hold A${i + 1}`); c.models.war.hold = true; c.g("war").turns = c.sim.map.size.turns - 1; c.models.top.next.push({ tell: orders.map((text) => ({ to: "Tyr", text })) });
    await c.on(12); await c.let("war"); await c.on(3); c.rec.close(); const { row, answer, log } = await turnOf(c, 1);
    expect(row).toBe("10 reached nobody"); expect(answer).toEqual(orders.map((text, i) => ["Tells Tyr", text, nobody(i < 2 ? PUSHED : LAST)]));
    const p = await page(log); p.open(0, "war", 1); expect([p.said().length, ...p.said().slice(1, 3)]).toEqual([10, "Order 2 from Opus 5.6 at 0:00, and it never got it: “hold A2”. Pushed out by newer orders at 0:00", "Order 3 from Opus 5.6 at 0:00, after its last report, so it never got it: “hold A3”. It had its last turn at 0:01"]);
  });
  test("are told apart when one begins as another does", async () => {
    const c = led({ roles: ["war"] }), orders = ["hold", "hold F7", ...Array.from({ length: 7 }, (_, i) => `take m${i + 1}`)]; c.models.war.hold = true; c.models.top.next.push({ tell: orders.map((text) => ({ to: "Tyr", text })) });
    await c.on(12); await c.let("war"); await c.on(10); c.rec.close(); expect(c.last("war")).toContain('2 NEW "hold F7"');
    const { row, answer } = await turnOf(c, 1); expect([row, answer]).toEqual(["8 in words", orders.map((text, i) => ["Tells Tyr", text, ...(i ? [] : [nobody(PUSHED)])])]);
  });
  test("one that only one of two had read when it was called off says who had not", async () => {
    const c = led({ roles: ["economy", "war"] }); await c.on(3); c.models.war.hold = true; c.staff.tell("war", "wait"); await c.on(3); c.models.top.next.push({ tell: { to: "all", text: "come home" } }, { callOff: { to: "all", n: 1 } }, { callOff: { to: "Tyr", n: 2 } });
    await c.on(330); await c.let("war"); await c.on(5); c.rec.close(); expect(c.last("war")).not.toContain("come home");
    const turns = c.lines("answer").filter((l) => l.role === undefined && l.text.includes("tell")).map((l) => l.turn), { row, answer } = await turnOf(c, turns[0]); expect([row, answer]).toEqual(["1 in words", [["Tells all", "come home", "Not everybody got it. Tyr: this was called off before its next report"]]]);
  });
  describe("count as given only when a report to that general had them, however they ended", () => {
    const WHY: Record<Settled, string> = { done: "this was over before its next report", answered: "this was over before its next report", calledOff: "this was called off before its next report", pushedOut: PUSHED, late: LAST }, HOW: Record<Settled, string> = { done: "Done", answered: "Answered", calledOff: "Called off", pushedOut: "Pushed out by newer orders", late: "It had its last turn" }, ENDS = Object.keys(WHY) as Settled[], war = { side: 0, role: "war" };
    /** Told at 0:02. The next report of Tyr is at 0:04, when there is one, and the order ends then or two seconds around it. */
    const run = async (how: Settled | undefined, when: "before" | "just before" | "just after" | "after" | "no report", closed = true, words = true): Promise<(string | undefined)[]> => {
      const s = stage([LED, MODEL]), top = s.model({ side: 0 }), tyr = s.model(war), over = () => { if (how) s.rec.settled(war, 1, how); }, report = () => { if (when !== "no report") tyr.report(); };
      s.until(10); top.report(); tyr.report(); s.until(20); top.answers({ plan: "", orders: [], tell: { to: "Tyr", text: "hold F7" } }); top.obeys(); s.rec.said(war, "hold F7", { by: "lead", n: 1 }); if (words) s.rec.words({ side: 0 }, 1, [{ got: ["war"], lost: [] }], []);
      if (when === "before" || when === "no report") { s.until(30); over(); } s.until(40); if (when === "just before") over(); report(); if (when === "just after") over(); s.until(50); if (when === "after") over(); if (closed) s.rec.close();
      const p = await page(s.log()); p.pick("turns", "Fjord: Opus 5.6"); const row = p.rows("turns")[1]!.replace("0:01Fjord: Opus 5.61", ""); p.open(0, undefined, 1); const [, , lost] = p.answer()[0]!; p.open(0, "war", when === "no report" ? 1 : 2); return [row, lost, p.said()[0]];
    };
    const order = (but = "", end = "") => `Order 1 from Opus 5.6 at 0:02${but}: “hold F7”${end}`;
    test("before the next report, or in its tick before it", async () => {
      for (const how of ENDS) for (const [when, at] of [["before", "0:03"], ["just before", "0:04"], ["no report", "0:03"]] as const) for (const closed of [true, false])
        expect([how, when, closed, ...await run(how, when, closed)]).toEqual([how, when, closed, "1 reached nobody", nobody(WHY[how]), order(how === "late" ? ", after its last report, so it never got it" : ", and it never got it", `. ${HOW[how]} at ${at}`)]);
    });
    test("in the tick of the next report after it, or later", async () => {
      for (const how of ENDS) if (how !== "late") for (const [when, at] of [["just after", "0:04"], ["after", "0:05"]] as const) for (const closed of [true, false]) expect([how, when, closed, ...await run(how, when, closed)]).toEqual([how, when, closed, "1 in words", undefined, order("", `. ${HOW[how]} at ${at}`)]);
    });
    test("not at all: with a report, without one when the match is over, and without one so far", async () => {
      for (const closed of [true, false]) expect(await run(undefined, "after", closed)).toEqual(["1 in words", undefined, order()]);
      expect(await run(undefined, "no report")).toEqual(["1 reached nobody", nobody("the match ended before its next report"), order(", after its last report, so it never got it")]);
      expect(await run(undefined, "no report", false)).toEqual(["1 not read yet", nobody("it had not read it yet, as far as the recording goes"), order(". It had not got it yet, as far as the recording goes")]);
    });
    test("by one of two while the match goes on, though the other has not read them yet", async () => {
      const s = stage([LED, MODEL]), top = s.model({ side: 0 }), njord = s.model({ side: 0, role: "economy" }); s.until(10); top.report(); s.until(20); top.answers({ plan: "", orders: [], tell: { to: "all", text: "come home" } }); top.obeys();
      for (const role of ["economy", "war"]) s.rec.said({ side: 0, role }, "come home", { by: "lead", n: 1 }); s.rec.words({ side: 0 }, 1, [{ got: ["economy", "war"], lost: [] }], []); s.until(40); njord.report();
      const p = await page(s.log()); p.pick("turns", "Fjord: Opus 5.6"); expect(p.rows("turns")[1]).toEndWith("1 in words"); p.open(0, undefined, 1); expect(p.answer()).toEqual([["Tells all", "come home", "Not everybody got it. Tyr: it had not read it yet, as far as the recording goes"]]);
    });
    test("on the side of the top general that gave them, and an order of a person on the other side reads as it did", async () => {
      const s = stage([LED, PERSON]), top = s.model({ side: 0 }), theirs = { side: 1, role: "war" }, tyr = s.model(theirs); s.until(10); top.report(); tyr.report(); s.until(20); top.answers({ plan: "", orders: [], tell: { to: "Tyr", text: "hold F7" } }); top.obeys(); s.rec.said(war, "hold F7", { by: "lead", n: 1 }); s.rec.words({ side: 0 }, 1, [{ got: ["war"], lost: [] }], []);
      s.rec.said(theirs, "take m4", { by: "lead", n: 1 }); s.until(30); s.rec.settled(theirs, 1, "pushedOut"); s.until(40); tyr.report(); s.rec.close(); const p = await page(s.log()); p.open(1, "war", 2); expect(p.said()).toEqual(["Order 1 from you at 0:02: “take m4”. Pushed out by newer orders at 0:03"]);
    });
    test("in a recording that does not say what became of them it reads as it did", async () => {
      for (const how of ["calledOff", "pushedOut"] as const) expect(await run(how, "before", true, false)).toEqual(["1 in words", undefined, order("", `. ${HOW[how]} at 0:03`)]);
      expect(await run("calledOff", "no report", true, false)).toEqual(["1 in words", undefined, order(", after its last report, so it never got it", ". Called off at 0:03")]);
      expect(await run("calledOff", "no report", false, false)).toEqual(["1 in words", undefined, order(". It had not got it yet, as far as the recording goes", ". Called off at 0:03")]);
    });
  });
});
