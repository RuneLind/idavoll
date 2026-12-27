import { afterEach, describe, expect, test } from "bun:test";
import { DEFS, DEF_IDS, SIZES } from "../src/sim/defs.ts";
import { Sim, type Order, type Unit } from "../src/sim/sim.ts";
import { sectorCenter, sectorOf, sectorSide } from "../src/llm/places.ts";
import { buildBrief } from "../src/llm/brief.ts";
import { throughServer } from "../src/llm/conversation.ts";
import { LlmDriver } from "../src/llm/driver.ts";
import { Staff } from "../src/llm/general.ts";
import { ROLES, roleBrief } from "../src/llm/role.ts";
import { readLog, type Line } from "../src/record/log.ts";
import { tell } from "../src/record/story.ts";
import { GENERALS } from "./generals.ts";
import { camp, settle, THEM, trouble } from "./staff.ts";

const lines = <E extends Line["e"]>(c: { log(): string }, e: E) => readLog(c.log()).lines.filter((l): l is Extract<Line, { e: E }> => l.e === e);
const settled = (c: { log(): string }) => lines(c, "settled").map((l) => `${l.role} ${l.n} ${l.how}`);
/** The numbers in the list of orders of a report. */
const listed = (report: string) => (report.split(/^ORDERS FROM YOUR COMMANDER, .*\n/m)[1] ?? "").split("\n").filter(Boolean).map((l) => l.replace(/ "[^]*/, ""));

describe("1: the game keeps the orders", () => {
  test("an order stands word for word in every report until the general says that it is done, and each general counts its own", async () => {
    const c = camp(["economy", "war"]), text = 'ta "metallet" i nord!';
    c.staff.tell("economy", text); c.staff.tell("war", "hold"); c.staff.tell("economy", "more power");
    await c.on(140);
    const all = c.models.economy.reports.map((r) => listed(r.text));
    expect(all[0]).toEqual(["1 NEW", "2 NEW"]); expect(all.length).toBeGreaterThan(1);
    for (const l of all.slice(1)) expect(l.map((o) => o.replace(/\d+ s/, "s"))).toEqual(["1 (s ago)", "2 (s ago)"]);
    for (const r of c.models.economy.reports) expect(r.text).toContain(JSON.stringify(text));
    expect(listed(c.last("war")).map((l) => l[0])).toEqual(["1"]);
    c.models.economy.next.push({ done: [1, 1, 7] });
    await c.on(140);
    expect(c.g("economy").orders.map((o) => o.n)).toEqual([2]);
    expect(settled(c)).toEqual(["economy 1 done"]); // 7 was never one, and 1 only once
    c.staff.tell("economy", "again"); expect(c.g("economy").orders.map((o) => o.n)).toEqual([2, 3]);
  });
  test("one that it has not read yet cannot be done", async () => {
    const c = camp(["war"]); await c.quiet(); c.models.war.hold = true; c.staff.tell("war", "one"); await c.on(1);
    c.staff.tell("war", "two"); c.models.war.next.push({ done: [1, 2] }); await c.let("war"); await c.on(2);
    expect(settled(c)).toEqual(["war 1 done"]); expect(listed(c.last("war"))).toEqual(["2 NEW"]);
  });
  test("every report says at the orders that one that is to last is never done", async () => {
    const c = camp(["war"]); c.staff.tell("war", "no more engineers"); await c.on(130); expect(c.models.war.reports.length).toBeGreaterThan(1);
    for (const r of c.models.war.reports) expect(r.text).toMatch(/\nORDERS FROM YOUR COMMANDER, newest last \(one that is to last, like "no more…", "always…" or "tell me when…", is never done\)\n1 (NEW|\(\d+ s ago\)) "no more engineers"$/);
  });
  test("the brief says that an order is done when it has been carried out, and a question with its answer", () => {
    const { sim } = camp();
    for (const role of ROLES) for (const all of [ROLES, [role]]) {
      const brief = roleBrief(sim, 0, role, all, THEM);
      expect(brief).toContain('when the report shows that it has been carried out, or when a newer order takes its place. To have begun is not enough: "build a factory" is done when the factory stands.');
      expect(brief).toContain('answer it in "say": a question is over with that.');
      expect(brief).toContain('"done":[numbers of orders that have been carried out to the end]');
      expect(brief).toContain(`\nLeave out "say", "done", "re"${all.length > 1 ? ' and "ask"' : ""} when there is nothing for them, as in most answers.\n`);
    }
  });
  test("a ninth pushes out the oldest, and the talk says so", async () => {
    const c = camp(["war"]); for (let i = 1; i <= 8; i++) c.staff.tell("war", `order ${i}`);
    expect(c.talk("note")).toEqual([]);
    c.staff.tell("war", "order 9"); await c.on(2);
    expect(c.g("war").orders.map((o) => o.n)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(settled(c)).toEqual(["war 1 pushedOut"]);
    expect(c.talk("note")).toEqual(["Tyr: can keep 8 orders, so this one is no longer in force: “order 1”"]);
  });
  test("a question stays until something is said, which is always shown, and is over then", async () => {
    const c = camp(["war"]), { war } = c.models;
    c.staff.tell("war", "count them"); war.next.push({ say: "We have twelve tanks.", done: [1] }); await c.on(3);
    c.staff.tell("war", "how many tanks have we?", "my pointer is at F7"); war.next.push({ done: [2] }); await c.on(3);
    expect([c.g("war").orders.length, settled(c)]).toEqual([1, ["war 1 done"]]);
    war.next.push({ say: "We have twelve tanks." }); await c.on(130);
    expect(c.talk("say")).toEqual(["Tyr: We have twelve tanks.", "Tyr: We have twelve tanks."]);
    expect([c.g("war").orders.length, settled(c)]).toEqual([0, ["war 1 done", "war 2 answered"]]);
  });
});

test("2: what 'here' and 'these' mean goes to the general after the words, and to nobody else", async () => {
  const c = camp(["war"]); c.staff.tell("war", "go there", "my pointer is at F7"); await c.on(2);
  expect(c.last("war")).toContain('1 NEW "go there (my pointer is at F7)"');
  expect(c.talk()).toEqual(["Tyr: go there"]); expect(c.g("war").orders[0]!.words).toBe("go there");
  expect(lines(c, "said")).toMatchObject([{ to: 0, role: "war", by: "lead", n: 1, text: "go there (my pointer is at F7)" }]);
});

describe("3: calling off", () => {
  test("is told once, at once", async () => {
    const c = camp(["war"]); await c.quiet(); c.staff.tell("war", "take F7"); await c.on(30); const n = c.models.war.reports.length;
    c.g("war").callOff(1); await c.on(1);
    expect(c.models.war.reports.length).toBe(n + 1);
    expect(c.last("war")).toContain('CALLED OFF BY YOUR COMMANDER, so stop what is done for it\n1 "take F7"'); expect(listed(c.last("war"))).toEqual([]);
    await c.on(125); expect(c.models.war.reports.length).toBeGreaterThan(n + 1);
    for (const r of c.models.war.reports.slice(n + 1)) expect(r.text).not.toContain("CALLED OFF");
    expect(settled(c)).toEqual(["war 1 calledOff"]);
  });
  test("one that no report has had just goes, and one that is on its way is told", async () => {
    const c = camp(["war"]), { war } = c.models; await c.quiet(); war.hold = true; c.staff.tell("war", "one"); await c.on(1); c.staff.tell("war", "two");
    c.g("war").callOff(2); c.g("war").callOff(1); await c.let("war"); await c.on(3);
    expect(c.last("war")).toContain('CALLED OFF BY YOUR COMMANDER, so stop what is done for it\n1 "one"'); expect(c.last("war")).not.toContain("two");
  });
});

describe("4: a unit that you order is yours", () => {
  test("only those that took the order, and a factory for what it is told to make, repeat or send on", async () => {
    const c = camp(), { jarl, factory, brokk, scout, tank } = c.mine, who = () => [jarl, factory, brokk, scout, tank].map((u) => c.staff.leads(u));
    expect(who()).toEqual(["Njord", "Tyr", "Njord", "Bragi", "Tyr"]); expect(c.staff.taken).toBe(0);
    expect(c.hand({ c: "order", units: [tank.id], order: { t: "attack", target: 99999 } })).not.toBeNull(); expect(c.staff.taken).toBe(0); // refused
    c.hand({ c: "order", units: [tank.id, scout.id], order: { t: "guard", target: tank.id } }); expect(who()[4]).toBe("Tyr"); c.staff.giveBack(); // not itself
    for (const cmd of [{ c: "produce", factory: factory.id, def: "tank", count: 1 }, { c: "repeat", factory: factory.id, on: true }, { c: "rally", factory: factory.id, x: 500, z: 500 }] as const) { c.staff.giveBack(); expect(c.hand(cmd)).toBeNull(); expect(who()).toEqual(["Njord", "you", "Njord", "Bragi", "Tyr"]); }
    c.move(tank); c.move(scout); expect([who(), c.staff.taken]).toEqual([["Njord", "you", "Njord", "you", "you"], 3]);
  });
  test("what a general orders stays with it", async () => { const c = camp(); c.models.war.next.push({ orders: [{ do: "move", who: `#${c.mine.tank.id}`, where: "H8" }] }); await c.on(3); expect(c.mine.tank.orders.length).toBe(1); expect(c.staff.taken).toBe(0); });
  test("builders and buildings go back when they have had nothing to do for 100 ticks, the army and the scouts when you say so", async () => {
    const c = camp(), { brokk, tank, scout, factory } = c.mine, who = () => [brokk, factory, tank, scout].map((u) => c.staff.leads(u));
    c.move(brokk, brokk.x + 40); c.move(tank); c.move(scout); c.hand({ c: "rally", factory: factory.id, x: 500, z: 500 });
    await c.on(5); expect(who()).toEqual(["you", "you", "you", "you"]);
    while (brokk.orders.length) await c.on(1);
    await c.on(95); expect(who()[0]).toBe("you"); await c.on(20); expect(who()).toEqual(["Njord", "Tyr", "you", "you"]);
    await c.on(300); expect([who()[2], who()[3]]).toEqual(["you", "you"]);
    c.staff.giveBack(); expect(who()).toEqual(["Njord", "Tyr", "Tyr", "Bragi"]);
  });
  test("a general that orders it is told whom it follows, by id, by name of the squad and in a group", async () => {
    const c = camp(["economy", "war"]), { tank, factory, brokk, scout } = c.mine, two = c.sim.spawn("tank", 0, tank.x + 20, tank.z, 1);
    c.models.war.next.push({ orders: [{ do: "squad", who: "reserve", what: "alpha" }] }); await c.on(3);
    c.move(tank); c.move(two); c.hand({ c: "rally", factory: factory.id, x: 500, z: 500 });
    c.models.war.next.push({ orders: [{ do: "move", who: `#${tank.id}`, where: "H8" }, { do: "attack", who: "alpha", where: "H8" }, { do: "attack", who: "army", where: "H8" }, { do: "produce", who: `#${factory.id}`, what: "tank" }, { do: "produce", what: "tank" }, { do: "move", who: `#${brokk.id}`, where: "H8" }, { do: "move", who: `#${scout.id}`, where: "H8" }] });
    await c.on(130);
    const failed = c.models.war.reports.map((r) => /ORDERS THAT FAILED (.*)/.exec(r.text)?.[1]).find((t) => t?.includes("alpha"))!.split("; "), mine = "follows your commander now", other = "not under your command", id = (...us: { id: number }[]) => us.map((u) => `#${u.id}`).join(", ");
    expect(failed.map((f) => f.slice(f.indexOf(": refused by ") + 13))).toEqual([`${id(tank)}: ${mine}`, `${id(tank, two)}: ${mine}`, `${id(scout)}: ${other}, refused by ${id(tank, two)}: ${mine}`, `${id(factory)}: ${mine}`, `${id(factory)}: ${mine}`, `${id(brokk)}: ${other}`, `${id(scout)}: ${other}`]);
    expect(tank.orders.length + two.orders.length + factory.queue.length).toBe(0);
  });
  test("an order for all, or that names nobody, goes only to those that the general leads", async () => {
    const c = camp(), { jarl, factory } = c.mine, { war, economy } = c.models, other = c.sim.spawn("land_factory", 0, factory.x, factory.z + 90, 1), foe = c.sim.spawn("tank", 1, jarl.x + 60, jarl.z, 1), refused = (role: "war" | "economy") => c.models[role].reports.map((r) => /ORDERS THAT FAILED (.*)/.exec(r.text)?.[1]).find(Boolean);
    c.hand({ c: "rally", factory: factory.id, x: 500, z: 500 }); await c.quiet(); c.sim.players[0]!.energy = 1000; c.sim.players[0]!.visible.fill(1);
    war.next.push({ orders: [{ do: "rally", who: "all", where: "H8" }, { do: "produce", what: "tank" }, { do: "overcharge", what: `#${foe.id}` }, { do: "overcharge" }] }); economy.next.push({ orders: [{ do: "rally", who: "all", where: "C3" }, { do: "produce", what: "tank" }] });
    c.staff.tell("", "go"); await c.on(130);
    expect([factory, other].map((f) => [f.rally?.x === 500, !!f.making || f.queue.length > 0])).toEqual([[true, false], [false, true]]); expect(other.rally).toEqual(sectorCenter("H8", c.sim.map.size)); expect(jarl.orders).toEqual([]);
    const jarls = `refused by #${jarl.id}: not under your command`; expect(refused("war")).toBe(`overcharge #${foe.id}: ${jarls}; overcharge: ${jarls}`); expect(refused("economy")!.split("not under your command").length - 1).toBe(2);
  });
  test("one named with others does not get it, the others do, and the general is told", async () => {
    const c = camp(["war"]), { tank } = c.mine, two = c.sim.spawn("tank", 0, tank.x + 20, tank.z, 1); c.move(tank, tank.x, tank.z);
    await c.quiet(); c.models.war.next.push({ orders: [{ do: "move", who: `#${tank.id},#${two.id}`, where: "H8" }] }); c.staff.tell("war", "go"); await c.on(130);
    expect([two.orders.length, tank.orders.length]).toEqual([1, 0]);
    expect(c.models.war.reports.map((r) => r.text).join()).toContain(`ORDERS THAT FAILED move by #${tank.id},#${two.id} at H8: refused by #${tank.id}: follows your commander now`);
    expect(lines(c, "orders").find((l) => l.orders.length)!.orders).toMatchObject([{ got: "part", why: `not taken by #${tank.id}: follows your commander now` }]);
  });
  test("a Vor is Tyr's. Without the others it does not go to attack, and he is told, and one that you have taken stays yours", async () => {
    const c = camp(["war"]), { tank } = c.mine, vor = c.sim.spawn("mobile_radar", 0, tank.x + 20, tank.z, 1); for (const u of c.sim.units) if (u.owner === 0 && u.def.id === "scout") u.dead = true;
    await c.quiet(); c.models.war.next.push({ orders: [{ do: "attack", who: "army", where: "H8" }] }); c.staff.tell("war", "go"); await c.on(130);
    expect([vor, tank].map((u) => [c.staff.leads(u), u.orders[0]?.t])).toEqual([["Tyr", "attackMove"], ["Tyr", "attackMove"]]); expect((vor.orders[0] as { with?: [Unit, Order][] }).with?.map(([u]) => u.id)).toEqual([tank.id]);
    c.move(tank); await c.on(3); expect(vor.orders).toEqual([]); c.models.war.next.push({ orders: [{ do: "attack", who: "army", where: "H8" }] }); c.staff.tell("war", "again"); await c.on(130);
    expect(vor.orders).toEqual([]); expect(c.models.war.reports.map((r) => r.text).join()).toContain("ORDERS THAT FAILED attack by army at H8: those units cannot attack");
    c.move(vor); await c.on(300); expect([vor.orders.length, c.staff.leads(vor)]).toEqual([0, "you"]);
  });
  test("the report says what is not the general's to order", async () => {
    const c = camp(["economy", "war"]); await c.on(2);
    const line = (role: "economy" | "war", start: string) => c.last(role).split("\n").find((l) => l.startsWith(start))!;
    expect(line("war", "COMMANDER")).toContain("COMMANDER (not yours to order)"); expect(line("economy", "COMMANDER")).toContain("COMMANDER #");
    expect(line("war", "ENGINEERS")).toBe("ENGINEERS none; 1 (not yours to order)"); expect(line("economy", "FACTORIES")).toContain("land_factory (not yours to order)");
    expect(line("economy", "FIGHTING")).toContain("FIGHTING UNITS (not yours to order) "); expect(line("economy", "SQUADS")).toBeUndefined(); expect(line("war", "FIGHTING")).toContain("1 scout"); expect(line("war", "- reserve")).toContain("1 tank");
  });
  test("the same for extractors, radars and abandoned sites, which are for whoever leads the builders", async () => {
    const c = camp(), { jarl } = c.mine, put = (def: "mex" | "radar" | "land_factory", dx: number, progress: number) => c.sim.spawn(def, 0, jarl.x + dx, jarl.z - 80, progress), mex = put("mex", 0, 1), other = put("mex", 60, 1), radar = put("radar", 120, 1), site = put("land_factory", 200, 0.3);
    c.hand({ c: "produce", factory: other.id, def: "mex_2", count: 1 }); await c.on(2);
    const lines = (role: "economy" | "scouting" | "war") => c.last(role).split("\n").filter((l) => /^(EXTRACTORS|RADARS|ABANDONED)/.test(l)).map((l) => [/^(EXTRACTORS|RADARS|ABANDONED SITES)( \(not yours to order\))?/.exec(l)![0], ...[mex, other, radar, site].filter((u) => l.includes(`#${u.id} `)).map((u) => u.id)]), not = "(not yours to order)";
    expect(lines("economy")).toEqual([["EXTRACTORS", mex.id], [`EXTRACTORS ${not}`, other.id], ["RADARS", radar.id], ["ABANDONED SITES", site.id]]);
    for (const role of ["scouting", "war"] as const) expect(lines(role)).toEqual([[`EXTRACTORS ${not}`, mex.id, other.id], [`RADARS ${not}`, radar.id], [`ABANDONED SITES ${not}`, site.id]]);
  });
});

describe("what each leads", () => {
  test("whatever can be given an order is led by exactly one of the three", () => {
    const able = DEF_IDS.map((id) => DEFS[id]).filter((d) => d.build || d.grows || d.speed);
    expect(able.map((def) => [def.id, ROLES.filter((r) => r.owns({ def } as Unit)).length])).toEqual(able.map((def) => [def.id, 1]));
  });
  test("Njord has a radar upgraded, and nobody else can", async () => {
    const c = camp(), { jarl } = c.mine, radar = c.sim.spawn("radar", 0, jarl.x + 120, jarl.z - 80, 1), upgrade = { orders: [{ do: "produce", who: `#${radar.id}`, what: "radar_2" }] };
    c.models.war.next.push(upgrade); await c.on(2); expect([radar.making, radar.queue]).toEqual([null, []]);
    c.models.economy.next.push(upgrade); c.staff.tell("economy", "a better radar"); await c.on(3); expect(radar.making?.def ?? radar.queue[0]?.def).toBe("radar_2"); expect([radar, c.sim.spawn("radar_2", 0, jarl.x - 120, jarl.z - 80, 1)].map((u) => c.staff.leads(u))).toEqual(["Njord", "Njord"]);
    const brief = c.models.economy.system; expect(brief).toContain("a radar (240 M and 2800 E, to see 1000 instead of 620) when there is energy to spare"); expect(c.models.war.system).toContain("who leads the builders, the extractors, the radars and the Jarl near home");
  });
  test("a brief never calls the Jarl a commander where that could be whoever leads the general", () => {
    const part = (text: string) => text.slice(text.indexOf("HOW TO ORDER")), type = /\bcommanders?\b/g;
    for (const outset of ["bare", "economy"] as const) for (const role of ROLES) {
      const sim = new Sim(7, [{ name: "A" }, { name: "B" }], "normal", outset);
      expect(part(buildBrief(sim, 0, ""))).toContain("your commander fires its"); // which is the unit, for a player with a whole side
      const text = part(roleBrief(sim, 0, role, ROLES, { ...THEM, called: "your leader" })); expect(text).toContain('overcharge: what="#id": the Jarl fires its'); expect([role.id, text.match(type)]).toEqual([role.id, null]);
    }
  });
});

describe("5: when a report goes out", () => {
  const at = async (go: (c: ReturnType<typeof camp>) => void, ticks: number) => { const c = camp(["war"]); await c.on(33); c.models.war.reports.length = 0; const from = c.sim.tick; go(c); await c.on(ticks); return c.models.war.reports.map((r) => r.tick - from); };
  test("at once after an order and after a request", async () => {
    expect((await at((c) => c.staff.tell("war", "go"), 2))[0]).toBe(0);
    const c = camp(["economy", "war"]); await c.on(33); c.models.war.reports.length = 0; c.models.economy.next.push({ ask: [{ to: "Tyr", text: "a scout" }] }); c.staff.tell("economy", "scout"); await c.on(3);
    expect(c.models.war.reports.length).toBe(1); expect(c.last("war")).toContain('REQUEST FROM ANOTHER GENERAL Njord: "a scout"');
  });
  test("not again for what was written or asked while the conversation opened: the first report has it", async () => {
    const c = camp(["economy", "war"]), { war } = c.models, open = c.slowly(); await c.on(2); c.staff.tell("war", "hold"); c.g("economy").asks(c.g("war"), "a scout"); await c.on(3); await open(); await c.on(10);
    expect(war.reports.length).toBe(1); expect(listed(c.last("war"))).toEqual(["1 NEW"]); expect(c.last("war")).toContain('Njord: "a scout"');
  });
  test("not again for what changed while the conversation opened, and again for what changes while it thinks", async () => {
    const c = camp(["scouting"]), { scouting } = c.models, open = c.slowly(); await c.on(30); c.move(c.mine.scout); await c.on(20); await open(); await c.on(125);
    expect(scouting.reports.map((r) => r.tick)).toEqual([50, 170]); // the next one only because 120 ticks are over
    const d = camp(["scouting"]), late = d.models.scouting; late.hold = true; await d.on(3); d.move(d.mine.scout); await d.on(30); await d.let("scouting"); await d.on(3); expect(late.reports.length).toBe(2);
  });
  test("not for an order that was called off before any report had it", async () => {
    const c = camp(["war"]), { war } = c.models; await c.quiet(); war.hold = true; c.staff.tell("war", "one"); await c.on(1); c.staff.tell("war", "two"); c.g("war").callOff(2); await c.let("war"); await c.on(10); expect(war.reports.length).toBe(1);
  });
  test("again after a failed turn when its wait is over, also with nothing new", async () => {
    const c = camp(["war"]), { war } = c.models; await c.quiet(); war.next.push(trouble("x")); c.g("war")["from"] = c.sim.tick - 120; await c.on(19); expect(war.reports.length).toBe(1); await c.on(3); expect(war.reports.length).toBe(2);
  });
  test("when what it leads has changed, but not within 20 ticks, and in any case after 120", async () => {
    const c = camp(["war"]), { war } = c.models; for (let i = 0; i < 3; i++) await c.on(1);
    c.hand({ c: "produce", factory: c.mine.factory.id, def: "tank", count: 1 }); c.staff.giveBack(); await c.on(16); expect(war.reports.length).toBe(1);
    await c.on(8); expect(war.reports.map((r) => r.tick)).toEqual([1, 25]); // the first a tick late: the conversation had to open, and the pause counts from the report
    await c.on(119); const [, , third] = war.reports.map((r) => r.tick); expect(third! - 25).toBeLessThanOrEqual(120);
    const quiet = camp(["scouting"]); await quiet.on(250); expect(quiet.models.scouting.reports.map((r) => r.tick)).toEqual([1, 121, 241]);
  });
});

describe("6: how much they say", () => {
  /** What it says at these ticks, in which it is asked for nothing. */
  const says = async (all: [number, object][], before?: (c: ReturnType<typeof camp>) => void) => {
    const c = camp(["war"]); await c.on(1); before?.(c); await c.on(2);
    for (const [tick, a] of all) { while (c.sim.tick < tick) { c.g("war")["from"] = c.sim.tick; await c.on(1); } c.g("war")["from"] = c.sim.tick - 120; c.models.war.next.push(a); await c.on(2); }
    return c.talk("say").map((l) => l.slice(5));
  };
  test("unasked at most every 200 ticks, and about an order at most every 100", async () => {
    expect(await says([[10, { say: "Alpha moves north" }], [150, { say: "Bravo guards home" }], [205, { say: "Charlie waits here" }], [300, { say: "Delta scouts south" }], [420, { say: "Echo flies west" }]])).toEqual(["Charlie waits here", "Echo flies west"]);
    expect(await says([[10, { say: "Alpha moves north", re: 1 }], [60, { say: "Bravo guards home", re: 1 }], [115, { say: "Charlie waits here", re: 1 }], [130, { say: "Delta scouts south", re: 5 }]], (c) => c.staff.tell("war", "tell me what happens"))).toEqual(["Alpha moves north", "Charlie waits here"]);
  });
  test("an answer to a new order, a question and that the Jarl is under fire come through", async () => {
    expect(await says([[10, { say: "Shall I attack now?" }], [20, { say: "Where do you want them?" }]])).toEqual(["Shall I attack now?", "Where do you want them?"]);
    const fire = (tick: number, say: string): [number, object] => [tick, { say }], hit = (c: ReturnType<typeof camp>) => { Object.defineProperty(c.mine.jarl, "lastHit", { get: () => c.sim.tick, set() {} }); };
    expect(await says([fire(10, "The Jarl is under fire!"), fire(60, "The Jarl has lost half his health"), fire(120, "Tanks shoot at the Jarl from F7")], hit)).toEqual(["The Jarl is under fire!", "Tanks shoot at the Jarl from F7"]);
    expect(await says([fire(10, "The Jarl is under fire!")])).toEqual([]);
    expect(await says([fire(10, "The Jarl is under fire!"), fire(60, "The Jarl is under fire!"), fire(115, "The Jarl is under fire!"), fire(220, "The Jarl is under fire!")], hit)).toEqual(Array(3).fill("The Jarl is under fire!"));
    const c = camp(["war"]); await c.on(2); for (const say of ["On our way.", "On our way."]) { c.staff.tell("war", "go"); c.models.war.next.push({ say }); await c.on(2); }
    expect(c.talk("say")).toEqual(["Tyr: On our way. (idle)", "Tyr: On our way. (idle)"]);
  });
  test("only the same question again is held back, and only for 200 ticks", async () => {
    const ask = (tick: number, say: string): [number, object] => [tick, { say }];
    expect(await says([ask(10, "Shall I attack now?"), ask(60, "Shall I attack now?"), ask(100, "Where do you want them?"), ask(150, "Shall I attack now, commander?"), ask(215, "Shall I attack now?"), ask(300, "Shall I attack now?")])).toEqual(["Shall I attack now?", "Where do you want them?", "Shall I attack now?"]);
    const c = camp(["economy"]), please = async () => { c.models.economy.next.push({ ask: [{ to: "commander", text: "Shall I build a radar?" }] }); c.staff.tell("economy", "go"); await c.on(2); };
    await please(); await please(); expect(c.talk("say").length).toBe(1); await c.on(200); await please(); expect(c.talk("say").length).toBe(2);
  });
  test("two questions are the same when most of the words of the longer one are in the other", async () => {
    const shown = async (...two: string[]) => (await says(two.map((say, i) => [10 + 50 * i, { say }]))).length;
    for (const [a, b] of [["Shall I go?", "Shall I build a radar?"], ["What now?", "What should the new factory make now?"], ["Shall I attack?", "Shall I retreat?"], ["Shall I attack A7?", "Shall I guard A7?"], ["Shall I go to A1?", "Shall I go to A12?"]] as const) expect([a, b, await shown(a, b), await shown(b, a)]).toEqual([a, b, 2, 2]);
    for (const [a, b] of [["Shall I go?", "Shall I go now?"], ["6 tanks at A7, shall I go?", "7 tanks at A7, shall I go?"]] as const) expect([a, b, await shown(a, b), await shown(b, a)]).toEqual([a, b, 1, 1]);
  });
  test("two lines about different places are not alike", async () => {
    const at = async (...places: string[]) => (await says(places.map((p, i) => [210 * (i + 1), { say: `Enemy tanks at ${p}` }]))).map((l) => l.slice(15));
    expect(await at("F7", "C3", "F7", "f7", "C3 and F7", "F7 and C3")).toEqual(["F7", "C3", "C3 and F7"]);
    expect(await at("m12", "m13", "m12", "m21", "m22", "M21")).toEqual(["m12", "m13", "m21", "m22"]);
    expect(await at("A1", "A12", "A13", "A1")).toEqual(["A1", "A12", "A13"]);
    expect(await at("m7", "M7", "m7")).toEqual(["m7", "M7"]); // a metal spot, and a sector
  });
  test("nothing like one of the last five lines", async () => {
    expect(await says([[210, { say: "The enemy has nine tanks at F7" }], [420, { say: "At F7 the enemy has nine tanks" }], [440, { say: "The enemy has nine tanks at F7, shall I go?" }], [650, { say: "Our own army stands ready" }]])).toEqual(["The enemy has nine tanks at F7", "The enemy has nine tanks at F7, shall I go?", "Our own army stands ready"]);
    expect(await says([[210, { say: "Enemy tanks" }], [420, { say: "Enemy tanks are coming over the northern hills" }]])).toEqual(["Enemy tanks"]);
  });
  test("an answer to a new order without any order that was taken says so", async () => {
    const c = camp(["war"]), order = { do: "move", who: `#${c.mine.tank.id}`, where: "H8" }; await c.on(2);
    for (const [text, a] of [["attack", { say: "I shall." }], ["attack", { say: "Going now.", orders: [order] }], ["attack", { say: "Not possible.", orders: [{ ...order, who: "#999" }] }], ["ready?", { say: "Yes." }], ["guard F7", { say: "Done already.", done: [5] }]] as [string, object][]) { c.staff.tell("war", text); c.models.war.next.push(a); await c.on(2); }
    expect(c.talk("say").map((l) => l.slice(5))).toEqual(["I shall. (idle)", "Going now.", "Not possible. (idle)", "Yes.", "Done already."]);
  });
});

describe("7: they ask each other", () => {
  test("a request is passed on, but not one like it within 300 ticks", async () => {
    const c = camp(["economy", "war"]), ask = async (text: string, to = "Tyr") => { c.models.economy.next.push({ ask: [{ to, text }] }); c.staff.tell("economy", "ask"); await c.on(2); };
    await ask("one engineer please"); await ask("please, one more engineer", "war"); await ask("four heavy tanks", "marshal"); await c.on(300); await ask("one engineer please", "tyr");
    expect(c.talk("ask")).toEqual(["Njord to Tyr: one engineer please", "Njord to Tyr: four heavy tanks", "Njord to Tyr: one engineer please"]);
    expect(lines(c, "said").filter((l) => l.by === "economy")).toMatchObject(["one engineer please", "four heavy tanks", "one engineer please"].map((text) => ({ to: 0, role: "war", text })));
    expect(c.models.war.reports.filter((r) => r.text.includes("REQUEST")).length).toBe(3); // each in one report only
  });
  test("a short one is like a longer one with the same words", async () => {
    const c = camp(["economy", "war"]); for (const text of ["one engineer", "one engineer for the metal in the north, please"]) { c.models.economy.next.push({ ask: [{ to: "Tyr", text }] }); c.staff.tell("economy", "ask"); await c.on(2); }
    expect(c.talk("ask")).toEqual(["Njord to Tyr: one engineer"]);
  });
  test("one for another place is another request", async () => {
    const c = camp(["economy", "war"]); for (const at of ["F7", "C3", "F7"]) { c.models.war.next.push({ ask: [{ to: "Njord", text: `a laser tower at ${at}, please` }] }); c.staff.tell("war", "ask"); await c.on(2); }
    expect(c.talk("ask")).toEqual(["Tyr to Njord: a laser tower at F7, please", "Tyr to Njord: a laser tower at C3, please"]);
  });
  test("the brief shows how to ask, twice the same, with something that one who is there can do", () => {
    const { sim } = camp(), of = (...ids: string[]) => ROLES.filter((r) => ids.includes(r.id));
    const shown = (id: string, ...rest: string[]) => { const text = roleBrief(sim, 0, of(id)[0]!, of(id, ...rest), THEM), all = [/goes in "ask", never in "say": (.*?\])\. /, /^\{"say":.*,("ask":.*)\}$/m].map((r) => r.exec(text)?.[1]); expect(all[0]).toBe(all[1]); return all[0] && JSON.parse(`{${all[0]}}`).ask; };
    const to = (to: string, text: string) => [{ to, text }];
    expect([shown("economy", "scouting", "war"), shown("economy", "scouting")]).toEqual([to("Tyr", "two more engineers, please"), to("Bragi", "is the metal in the south free?")]);
    expect([shown("scouting", "economy", "war"), shown("scouting", "economy")]).toEqual([to("Tyr", "one scout, please"), to("Njord", "a radar at C8, please")]);
    expect([shown("war", "economy", "scouting"), shown("war", "scouting")]).toEqual([to("Njord", "a second land_factory at home, please"), to("Bragi", "look at F7, please")]);
    for (const { id } of ROLES) expect(roleBrief(sim, 0, of(id)[0]!, of(id), THEM)).not.toContain('"ask"');
  });
  test("a request is read in whatever form it comes", async () => {
    const c = camp(), scout = { to: "Tyr", text: "one scout, please" };
    for (const ask of ["Tyr: one scout, please", JSON.stringify(scout), JSON.stringify([scout])]) { c.models.war.reports.length = 0; c.models.scouting.next.push({ ask }); c.staff.tell("scouting", "go"); await c.on(302); expect(c.models.war.reports.filter((r) => r.text.includes('REQUEST FROM ANOTHER GENERAL Bragi: "one scout, please"')).length).toBe(1); }
    c.models.scouting.next.push({ ask: "one scout, please" }); c.staff.tell("scouting", "go"); await c.on(2); expect(c.talk("say")).toEqual(["Bragi: one scout, please"]);
  });
  test("a word for nothing is no request: nobody hears of it", async () => {
    for (const ask of ["none", [{ to: "", text: "" }], [{ to: "none", text: "Nothing." }]]) {
      const c = camp(); c.models.scouting.next.push({ ask }); await c.on(130);
      expect([ask, c.talk()]).toEqual([ask, []]); expect(c.models.scouting.reports.length).toBeGreaterThan(1); for (const m of Object.values(c.models)) for (const r of m.reports) expect(r.text).not.toMatch(/cannot be read|REQUEST FROM/);
    }
  });
  test("what cannot be read is told with its first 120 characters", async () => {
    const c = camp(["scouting", "war"]), long = { please: "x".repeat(200) }; c.models.scouting.next.push({ ask: long }); await c.on(130);
    expect(c.models.scouting.reports[1]!.text).toContain(`ask ${JSON.stringify(long).slice(0, 120)}: cannot be read`);
  });
  test("one that cannot be read is told to the general, with how to write it", async () => {
    const c = camp(["scouting", "war"]), { scouting } = c.models;
    scouting.next.push({ ask: [{ to: "Tyr", text: "one scout, please" }, { please: "more" }] }); await c.on(130);
    expect(c.models.war.reports.some((r) => r.text.includes("one scout, please"))).toBe(true); expect(scouting.reports[1]!.text).toContain('ask {"please":"more"}: cannot be read, write it as "ask":[{"to":"Tyr","text":"one scout, please"}]');
    for (const r of [scouting.reports[0]!, ...scouting.reports.slice(2)]) expect(r.text).not.toContain("cannot be read");
    const alone = camp(["war"]); alone.models.war.next.push({ ask: 5 }); await alone.on(130); expect(alone.models.war.reports[1]!.text).toContain('ask 5: cannot be read, and there is no other general: use "say"');
  });
  test("what is asked of nobody there is said to you, once", async () => {
    const c = camp(["economy"]); for (let i = 0; i < 2; i++) { c.models.economy.next.push({ ask: [{ to: "Tyr", text: "make a heavy_tank" }] }); c.staff.tell("economy", "go"); await c.on(2); }
    expect(c.talk("say")).toEqual(["Njord: make a heavy tank"]); expect(lines(c, "said").filter((l) => l.by === "economy")).toMatchObject([{ to: 0, text: "make a heavy tank" }]); expect(lines(c, "said").at(-1)!.role).toBe("economy");
  });
  test("what a general only says that it asks is passed on for it", async () => {
    const c = camp(["economy", "war"]); c.staff.tell("economy", "scout"); c.models.economy.next.push({ say: "I ask Tyr for a scout" }); await c.on(3);
    expect(c.last("war")).toContain('REQUEST FROM ANOTHER GENERAL Njord: "I ask Tyr for a scout"'); expect(c.talk("ask")).toEqual([]);
    c.staff.tell("economy", "scout"); c.models.economy.next.push({ say: "Tyr is asked for engineers", ask: [{ to: "Tyr", text: "two more engineers" }] }); await c.on(3);
    expect(lines(c, "said").filter((l) => l.by === "economy" && l.role === "war").map((l) => l.text)).toEqual(["I ask Tyr for a scout", "two more engineers"]);
  });
});

describe("8: in a pause", () => {
  test("an order and a calling off are heard, answered and carried out, and nothing else is", async () => {
    const c = camp(["economy", "war"]), { war, economy } = c.models; await c.quiet(); await c.still(10); expect(war.reports.length + economy.reports.length).toBe(0);
    war.next.push({ say: "Going.", orders: [{ do: "move", who: `#${c.mine.tank.id}`, where: "H8" }], ask: [{ to: "Njord", text: "more metal" }] });
    c.staff.tell("war", "go"); await c.still(10);
    expect([war.reports.length, economy.reports.length, c.mine.tank.orders.length, c.talk("say")]).toEqual([1, 0, 1, ["Tyr: Going."]]);
    c.g("war").callOff(1); await c.still(10); expect(war.reports.length).toBe(2); expect(c.last("war")).toContain("CALLED OFF");
    await c.on(1); expect(c.last("economy")).toContain("more metal"); // the request, once the match goes on
  });
  test("after two failures in a row it waits for the match", async () => {
    const c = camp(["war"]), { war } = c.models; await c.quiet(); war.next.push(trouble("a"), trouble("b")); c.staff.tell("war", "go"); await c.still(10); expect(war.reports.length).toBe(2);
    await c.on(39); expect(war.reports.length).toBe(2); await c.on(3); expect(war.reports.length).toBe(3); expect(c.g("war").orders[0]!.fresh).toBe(false);
  });
});

for (const type of ["commander", "commander_2"] as const) describe(`9: the ${DEFS[type].name} stays near home`, () => {
  const setup = async (roles: Parameters<typeof camp>[0] = ["economy"]) => { const c = camp(roles); c.mine.jarl.def = DEFS[type]; const side = sectorSide(c.sim.map.size), home = c.sim.map.starts[0]!, to = home.x < c.sim.map.size.world / 2 ? 1 : -1; return { ...c, home, out: (n: number) => ({ x: home.x + to * n * side, z: home.z }), far: () => Math.hypot(c.mine.jarl.x - home.x, c.mine.jarl.z - home.z) / side, put: (n: number) => { c.mine.jarl.x = home.x + to * n * side; c.mine.jarl.z = home.z; c.mine.jarl.orders = []; } }; };
  const told = "the Jarl stays within two sectors of home: send an engineer";
  test("an order that would take it further is refused for it alone, and the general reads why", async () => {
    const c = await setup(), { jarl, brokk } = c.mine, at = (n: number) => { const p = c.out(n); return `${Math.round(p.x)},${Math.round(p.z)}`; }, foe = c.sim.spawn("tank", 1, c.out(3).x, c.out(3).z, 1);
    c.models.economy.next.push({ orders: [{ do: "move", who: `#${jarl.id},#${brokk.id}`, where: at(3) }] }); await c.on(2);
    expect([jarl.orders.length, brokk.orders.length]).toEqual([0, 1]); expect(lines(c, "command").map((l) => (l.cmd as { units: number[] }).units)).toEqual([[brokk.id]]);
    c.sim.players[0]!.visible.fill(1);
    c.models.economy.next.push({ orders: [{ do: "build", who: "commander", what: "solar", where: at(3) }, { do: "focus", who: "commander", what: `#${foe.id}` }, { do: "overcharge", what: `#${foe.id}` }, { do: "assist", who: "commander", what: `#${foe.id}` }, { do: "patrol", who: "commander", where: at(1.75) }, { do: "move", who: "commander", where: at(1.6) }] });
    c.staff.tell("economy", "x"); await c.on(1); c.sim.players[0]!.visible.fill(1); await c.on(1); await c.on(30);
    const failed = c.models.economy.reports.map((r) => /ORDERS THAT FAILED (.*)/.exec(r.text)?.[1] ?? "");
    expect(failed[1]).toContain(`refused by #${jarl.id}: ${told}`); expect(failed.join().split(told).length - 1).toBe(6);
    expect(lines(c, "command").filter((l) => (l.cmd as { units: number[] }).units.includes(jarl.id)).map((l) => (l.cmd as { order: { t: string } }).order.t)).toEqual(["move"]);
  });
  test("nor to a building that is only remembered, also when it is gone, nor to a wreck", async () => {
    const c = await setup(), { jarl } = c.mine, p = c.out(3), side = c.sim.players[0]!, put = (dz: number) => c.sim.spawn("mex", 1, p.x, p.z + dz, 1), stands = put(0), gone = put(100); for (const u of [stands, gone]) side.ghosts.set(u.id, { id: u.id, owner: 1, def: u.def, x: u.x, z: u.z }); gone.dead = true;
    c.sim.wrecks.set(9999, { id: 9999, def: DEFS.tank, x: p.x, z: p.z + 200, heading: 0, metal: 50, full: 50 }); side.explored.fill(1);
    c.models.economy.next.push({ orders: [stands, gone].map((u): object => ({ do: "focus", who: "commander", what: `#${u.id}` })).concat({ do: "reclaim", who: "commander", where: `${Math.round(p.x)},${Math.round(p.z + 200)}` }) }); await c.on(130);
    expect(lines(c, "orders").find((l) => l.orders.length)!.orders.map((o) => o.why)).toEqual(Array(3).fill(`refused by #${jarl.id}: ${told}`)); expect(jarl.orders).toEqual([]);
  });
  test("what it can hit from where it stands takes it nowhere", async () => {
    const c = await setup(), { jarl } = c.mine; c.put(1.5); c.sim.players[0]!.energy = 1000; const p = c.out(2), foe = c.sim.spawn("bastion", 1, p.x, p.z, 1); c.sim.players[0]!.visible.fill(1);
    c.models.economy.next.push({ orders: [{ do: "overcharge", what: `#${foe.id}` }] }); c.staff.tick(); await c.on(0); await new Promise((ok) => setImmediate(ok)); c.sim.players[0]!.visible.fill(1); c.staff.tick();
    expect(jarl.orders.map((o) => o.t)).toEqual(["overcharge"]);
  });
  test("where you have taken it, it stays yours, also with nothing to do", async () => {
    const c = await setup(); c.put(1.9); c.hand({ c: "stop", units: [c.mine.jarl.id] }); await c.on(250); expect(c.staff.leads(c.mine.jarl)).toBe("you"); expect(c.far()).toBeGreaterThan(1.8);
    c.put(1); await c.on(20); expect(c.staff.leads(c.mine.jarl)).toBe("Njord");
  });
  test("given back too far out it is sent home by the game, once, and the general reads it", async () => {
    const c = await setup(["economy", "war"]); c.put(2.4); c.hand({ c: "stop", units: [c.mine.jarl.id] }); await c.on(12); expect(lines(c, "command").length).toBe(1);
    c.staff.giveBack(); await c.on(40);
    expect(lines(c, "command").slice(1)).toMatchObject([{ side: 0, from: { rule: "the Jarl stays near home", role: "economy" }, cmd: { units: [c.mine.jarl.id], order: { t: "move", ...c.home } } }]);
    expect(c.staff.leads(c.mine.jarl)).toBe("Njord"); expect(c.models.economy.reports.map((r) => r.text).join()).toContain("the game has sent it home");
    for (let i = 0; i < 80 && c.far() > 1.7; i++) await c.on(10); expect(c.far()).toBeLessThan(1.7);
    const near = await setup(); near.put(2.1); await near.on(12); expect(lines(near, "command")).toEqual([]);
    const alone = await setup(["war"]); alone.put(3); await alone.on(12); expect(lines(alone, "command")).toEqual([]); // nobody leads it but you
  });
});

test("10: after its last turn what a general led is yours, and so are the requests to it", async () => {
  const c = camp(["economy", "war"]), { war, economy } = c.models, tyr = c.g("war"); tyr.turns = c.sim.map.size.turns - 1; expect(c.sim.map.size.turns).toBe(SIZES.normal.turns);
  c.staff.tell("war", "go"); war.next.push({ orders: [{ do: "move", who: `#${c.mine.tank.id}`, where: "H8" }] }); await c.on(3);
  expect(c.mine.tank.orders.length).toBe(1); // the last one still counts
  expect([tyr.state, c.staff.leads(c.mine.tank), c.staff.taken]).toEqual(["turn limit reached", "", 0]); c.move(c.mine.tank); expect(c.staff.taken).toBe(0);
  economy.next.push({ ask: [{ to: "Tyr", text: "a scout please" }] }); c.staff.tell("economy", "scout"); await c.on(300);
  expect(war.reports.length).toBe(1); expect(c.talk("say")).toEqual(["Njord: a scout please"]);
  c.staff.tell("war", "go on"); expect(c.talk("note")).toEqual(["Tyr: can take no more orders: the turn limit is reached"]); expect(tyr.orders.length).toBe(1);
  c.staff.tell("", "all of you"); expect(c.g("economy").orders.length).toBe(2);
});

describe("12: a turn that failed has told nobody anything", () => {
  test("orders, callings-off, requests and what the game refused come again, with growing waits, and no word of blame when the model was not asked", async () => {
    const c = camp(["economy", "war"]), { war, economy } = c.models; c.staff.tell("war", "old"); war.next.push({ orders: [{ do: "produce", what: "castle" }] }); await c.on(2);
    war.reports.length = 0; c.g("war").callOff(1); c.staff.tell("war", "new"); economy.next.push({ ask: [{ to: "Tyr", text: "a scout" }] }); c.staff.tell("economy", "scout");
    war.hold = true; await c.on(3); await c.let("war"); await c.on(1);
    c.staff.tell("war", "newer"); war.next.push(trouble("down", { unasked: true }), trouble("unreadable"), trouble("unreadable"), {}); await c.on(200);
    const said = war.reports.slice(1, 5).map((r) => r.text);
    for (const r of said) { expect(r).toContain('REQUEST FROM ANOTHER GENERAL Njord: "a scout"'); expect(listed(r).at(-1)).toBe("3 NEW"); }
    expect(said.map((r) => r.includes("your last answer was not usable (unreadable)"))).toEqual([false, false, true, true]);
    const at = war.reports.slice(1, 5).map((r) => r.tick), waits = at.slice(1).map((t, i) => t - at[i]!); for (const [i, w] of waits.entries()) { expect(w).toBeGreaterThanOrEqual(20 * (i + 1)); expect(w).toBeLessThanOrEqual(20 * (i + 1) + 2); }
    await c.on(125); expect(c.last("war")).not.toContain("REQUEST"); expect(listed(c.last("war")).every((l) => l.includes("ago"))).toBe(true);
  });
  test("a calling off comes again, and what was refused, but an order that no turn has told of just goes", async () => {
    const c = camp(["war"]), { war } = c.models; c.staff.tell("war", "old"); war.next.push({ orders: [{ do: "produce", what: "castle" }] }); await c.on(2);
    c.g("war").callOff(1); war.next.push(trouble("x")); await c.on(1); c.staff.tell("war", "never read"); war.next.push(trouble("x")); await c.on(24); c.g("war").callOff(2); await c.on(60);
    const [, a, b, d] = war.reports.map((r) => r.text); for (const r of [a, b, d]) { expect(r).toContain('1 "old"'); expect(r).toContain('no unit called "castle"'); } expect(b).toContain("never read"); expect(d).not.toContain("never read");
  });
  test("contact is lost after two failures in a row, and a good turn between them begins the count again", async () => {
    const c = camp(["war"]), { war } = c.models, states: string[] = []; await c.quiet(); war.next.push(trouble("x"), {}, trouble("x")); c.staff.tell("war", "go");
    for (let i = 0; i < 100 && war.next.length; i++) { await c.on(1); states.push(c.g("war").state); if (war.reports.length === 2) c.staff.tell("war", "go on"); }
    expect([war.reports.length, new Set(states), c.talk("note")]).toEqual([3, new Set([""]), []]);
    war.next.push(trouble("y")); await c.on(25); expect([c.g("war").state, c.talk("note")]).toEqual(["no contact", ["Tyr: does not answer: y"]]);
  });
  test("a server with no room is not the model's fault, and the row says it", async () => {
    const c = camp(["war"]); c.shut(trouble("This server is full.", { full: true, unasked: true })); c.staff.tell("war", "go"); await c.on(30);
    expect([c.g("war").state, c.models.war.reports.length]).toEqual(["no room on the server", 0]); expect(c.talk("note")).toEqual(["Tyr: does not answer: This server is full."]);
    c.shut(null); await c.on(60); expect(c.g("war").state).toBe(""); expect(c.last("war")).not.toContain("not usable"); expect(listed(c.last("war")).at(-1)).toContain("1 "); expect(c.models.war.reports[0]!.text).toContain('1 NEW "go"');
  });
});

describe("over the server that the page came from", () => {
  const real = globalThis.fetch; afterEach(() => { globalThis.fetch = real; });
  test("a general asks for answers that can say what a general says, and an LLM player does not", async () => {
    const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), asked: unknown[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => { if (url.endsWith("/open")) asked.push(JSON.parse(String(init.body)).general); return Response.json({ id: "x" }); }) as unknown as typeof fetch;
    const staff = new Staff(sim, 0, GENERALS, THEM, null, throughServer), player = new LlmDriver(sim, 1, { model: "m", effort: "low", style: "", gap: 0, wait: false });
    staff.tick(); await settle(); while (sim.tick < 5) sim.step(); player.tick(); await settle(); staff.close(); player.close();
    expect(asked).toEqual([true, true, true, undefined]);
  });
  test("a server with no room is called that, and not a loss of contact", async () => {
    const sim = new Sim(7, [{ name: "A" }, { name: "B" }]); globalThis.fetch = (async () => Response.json({ error: "This server is full." }, { status: 429 })) as unknown as typeof fetch;
    const staff = new Staff(sim, 0, [GENERALS[2]!], THEM, null, throughServer); for (let i = 0; i < 30; i++) { staff.tick(); sim.step(); await settle(); }
    expect(staff.generals[0]!.state).toBe("no room on the server"); staff.close();
  });
});

test("whoever is still being connected when the match is left has its conversation ended", async () => {
  const c = camp(["war"]); c.staff.tick(); c.staff.close(); await new Promise((ok) => setImmediate(ok)); expect([c.models.war.opened, c.models.war.closed, c.models.war.reports.length]).toEqual([1, 1, 0]);
});

test("a text that begins with a name goes to that one, whoever is chosen, and one to all goes to each", async () => {
  const c = camp(); c.staff.tell("war", "bragi, look at F7"); c.staff.tell("", "come home"); await c.on(1);
  expect(c.staff.generals.map((g) => g.orders.map((o) => o.words))).toEqual([["come home"], ["look at F7", "come home"], ["come home"]]);
  expect(c.talk("me")).toEqual(["Bragi: look at F7", "all: come home"]); expect(c.last("scouting")).toContain('1 NEW "bragi, look at F7"'); // word for word
});

describe("a name at the beginning of a text", () => {
  /** Who has it, and as what, when Njord is chosen. */
  const told = (text: string) => { const c = camp(["economy", "war"]); c.staff.tell("economy", text); return [c.staff.generals.flatMap((g) => g.orders.map((o) => `${g.duty.name}: ${o.words}`)), c.talk("me")].flat(); };
  test("is not whom it is for when the sentence is about that general", () => {
    for (const next of ["'s", "’s", " and Njord,", " or Njord,", " & Njord,", "& Njord,", " needs", " wants", " has", " had", " is", " was", " asks", " asked", " says", " said", " got", " lost", " NEEDS"]) { const text = `Tyr${next} two engineers`; expect(told(text)).toEqual(Array(2).fill(`Njord: ${text}`)); }
  });
  test("the same in Norwegian", () => {
    for (const next of ["og Njord", "eller Njord", "trenger", "vil ha", "fikk", "mistet", "sier", "spør om", "ba om", "ber om", "er", "var", "har", "hadde", "SPØR"]) { const text = `Tyr ${next} to ingeniører`; expect(told(text)).toEqual(Array(2).fill(`Njord: ${text}`)); }
    for (const text of ["Tyr needs two engineers?", "Tyr trenger to ingeniører?"]) expect(told(text)).toEqual(Array(2).fill(`Njord: ${text}`));
  });
  test("is whom a question is for that begins with is, was, has or had, in both languages", () => {
    for (const text of ["is it safe at F7?", "was that a tank?", "has the enemy Jarl been seen? ", "had they a radar?", "er det trygt ved F7?", "var det en tank?", "har du sett Jarlen?", "hadde de en radar?"]) expect(told(`Tyr ${text}`)).toEqual(Array(2).fill(`Tyr: ${text}`));
  });
  test("is whom it is for before any other word, and always before , : . and !", () => {
    for (const text of ["Tyr attack F7", "Tyr, needs must", "Tyr: is it safe", "Tyr. Has it begun", "Tyr, er det trygt", "Tyr: trenger du noe", "Tyr bare vent", "Tyr hardt mot F7", "Tyr village first", "Tyr! And hurry", "tyr , and hurry", "Tyr order the tanks home", "Tyr island first", "Tyr isär", "Tyr 'stop' them"]) expect(told(text)).toEqual(Array(2).fill(`Tyr: ${text.replace(/^tyr[ ,:.!]*/i, "")}`));
  });
});

test("a scout master reads which sectors nobody has seen", async () => {
  const c = camp(["scouting"]); await c.on(130); const line = c.last("scouting").split("\n").find((l) => l.startsWith("SECTORS NEVER SEEN"))!, { jarl } = c.mine, home = sectorOf(jarl.x, jarl.z, c.sim.map.size), foe = sectorOf(c.units[1].jarl.x, c.units[1].jarl.z, c.sim.map.size);
  expect(line.split(".")[0]!.split(" ")).not.toContain(home); expect(line.split(".")[0]!.split(" ")).toContain(foe);
});

test("what `tell` reads back from such a match", async () => {
  const c = camp(), { economy, war } = c.models; await c.on(5);
  c.staff.tell("economy", "take the north", "my pointer is at F7"); economy.next.push({ say: "On my way.", orders: [{ do: "build", who: `#${c.mine.brokk.id}`, what: "solar", where: "home" }], ask: [{ to: "Tyr", text: "one scout" }] }); await c.on(3);
  c.staff.tell("war", "hold"); c.staff.tell("war", "ready?"); war.next.push({ say: "Yes, ready." }); await c.on(3); c.g("war").callOff(1); economy.next.push({ done: [1] }); await c.on(125); c.move(c.mine.tank); c.rec.close();
  const s = tell(readLog(c.log())), m = (role: string) => s.models.find((v) => v.side === 0 && v.role === role)!;
  expect(readLog(c.log()).whole).toBe(true);
  expect(m("economy").said).toMatchObject([{ by: "lead", n: 1, text: "take the north (my pointer is at F7)", over: { how: "done" } }]);
  expect(m("war").said.map((h) => [h.by, h.n, h.text, h.over?.how])).toEqual([["economy", undefined, "one scout", undefined], ["lead", 1, "hold", "calledOff"], ["lead", 2, "ready?", "answered"]]);
  expect(m("economy").brief).toStartWith("You are Njord, quartermaster"); expect(m("war").cost).toBeGreaterThan(0);
  expect(s.orders.filter((r) => r.side === 0).map((r) => [r.role, r.what])).toEqual([["economy", "Build Solar array"], [undefined, "Move to"]].map(([a, b]) => [a, b === "Build Solar array" ? expect.stringContaining("Build") : b]));
});
